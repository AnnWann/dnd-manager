import { sendVisibilityFiltered, broadcastVisibilityFiltered } from "../../session/visibilityDelivery";
import { getPartyDepots, setPartyDepotItems, updatePartyDepot, createPartyDepot, getDailyDepotSupplies, applyDailyDepotSupplies, DEFAULT_PARTY_DEPOT_ID, type PartyDepot } from "../../../../../web/src/models/items/PartyDepot";
import { planPartyDailySupplies } from "../../../../../web/src/models/supplies/partyDailySupplies";
import { readRuntimeConfig } from "../../session/runtimeConfigAccess";
import type { SessionCharacterLifecycleState } from "../../session/characterLifecycleProtocol";
import { CharacterTemplate, type CharacterTemplateProps } from "../../../../../web/src/models/characters/CharacterTemplate";
import { consumeCharacterInventoryItem } from "../../../../../web/src/models/characters/characterConsumables";
import { equipInventoryItemWithRules, type EquipmentDestination } from "../../../../../web/src/models/characters/characterEquipmentInteractions";
import { equipInventoryStackWithRules } from "../../../../../web/src/models/characters/characterInventoryStacks";
import { toggleInventoryItemAttunement } from "../../../../../web/src/models/characters/characterInventory";
import { removeEquippedItem, type EquippedItemReference } from "../../../../../web/src/models/characters/characterEquippedItemMovement";
import { getCharacterConditions, withCharacterConditions } from "../../../../../web/src/models/characters/characterConditionStorage";
import { getCurrentMaxHp } from "../../../../../web/src/models/characters/characterHp";
import { getItemContainerId, isCompartment, isInsideCompartment, releaseCompartmentContents, validateInventoryCompartments } from "../../../../../web/src/models/items/itemCompartments";
import { getUsedPocketSlots, MAX_POCKET_SLOTS } from "../../../../../web/src/models/items/itemPocketability";
import { areAllCurrenciesInBagOfHolding, setCurrenciesInsideBagOfHolding } from "../../../../../web/src/models/items/Currency";
import type { Itemmable } from "../../../../../web/src/models/items/item";
import { normalizeItemText } from "../../../../../web/src/lib/textNormalization";
import { SessionActor as EquipmentSessionActor } from "../equipment/EquipmentSessionActor";
import { parseInventoryClientMessage, type SessionInventoryOperation } from "./inventoryProtocol";
import { MAX_CHARACTER_STATE_LOG_RECORDS } from "../sheet/characterState";
import type { SessionAbilityState } from "../abilities/abilityProtocol";
import type { SessionConditionsState, SessionConnection, SessionHpState } from "../../session/protocol";
import {
  SHARED_INVENTORY_SCOPE,
  characterScope,
  commitSessionMutation,
  createSessionLogRecord,
  readSessionLog,
} from "../../session/sessionLog";
import { buildAuthoritativeSupplyProjection, reconcileSessionSupplyProjection } from "../../session/supplyProjection";

const ABILITIES_STATE_KEY = "abilities-state";
const HP_STATE_KEY = "hp-state";
const CONDITIONS_STATE_KEY = "conditions-state";
const INVENTORY_STATE_KEY = "inventory-state";

type SharedInventoryState = {
  initialized: boolean;
  revision: number;
  partyInventory: Itemmable[];
  partyDepots?: PartyDepot[];
  groundInventory: Itemmable[];
  pendingConditionalLoot?: Array<{ id: string; creatureName: string; item: Itemmable; dmHint?: string }>;
  carryCapacity?: number;
  additionalSupplyConsumption?: number;
  partyInventoryAccessible?: boolean;
  supplyConsumers?: Array<{ characterId: string; name: string }>;
  supplyPerLongRest?: number;
  foodPerLongRest?: number;
  drinkPerLongRest?: number;
};

type TransferRequest = Extract<SessionInventoryOperation, { type: "inventory.item.transfer" }>["request"];
type InventoryLocation = TransferRequest["from"];

export class SessionActor extends EquipmentSessionActor {
  override async fetch(request: Request): Promise<Response> {
    const response = await super.fetch(request);
    if (response.status !== 101) return response;
    const clientId = request.headers.get("x-session-client-id")?.trim();
    if (!clientId) return response;
    const socket = this.ctx.getWebSockets().find((candidate) => readConnection(candidate)?.clientId === clientId);
    if (socket) await this.sendInventorySnapshot(socket);
    return response;
  }

  override async webSocketMessage(webSocket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
    const parsed = parseInventoryClientMessage(raw);
    if (!parsed) {
      await super.webSocketMessage(webSocket, message);
      return;
    }

    const connection = readConnection(webSocket);
    if (!connection) {
      webSocket.close(1011, "Missing connection attachment");
      return;
    }
    connection.lastHeartbeatAt = Date.now();
    webSocket.serializeAttachment(connection);

    if (parsed.type === "session.inventory.initialize") {
      if (connection.role !== "MASTER") return sendError(webSocket, "MASTER_REQUIRED", "Only the MASTER can initialize inventory state.");
      const current = await this.readInventoryState();
      if (!current.initialized) {
        const state: SharedInventoryState = {
          initialized: true,
          revision: 0,
          partyInventory: parsed.partyInventory as Itemmable[],
          partyDepots: parsed.partyDepots,
          groundInventory: parsed.groundInventory as Itemmable[],
          ...(parsed.carryCapacity !== undefined
            ? { carryCapacity: parsed.carryCapacity }
            : {}),
          ...(parsed.additionalSupplyConsumption !== undefined
            ? { additionalSupplyConsumption: parsed.additionalSupplyConsumption }
            : {}),
          partyInventoryAccessible:
            parsed.partyInventoryAccessible !== false,
        };
        await this.ctx.storage.put(INVENTORY_STATE_KEY, state);
        const projection = await reconcileSessionSupplyProjection(this.ctx.storage);
        broadcast(this.ctx.getWebSockets(), {
          type: "session.inventory.snapshot",
          state: projection.state ?? state,
        });
      } else {
        const next: SharedInventoryState = {
          ...current,
          ...(current.carryCapacity === undefined && parsed.carryCapacity !== undefined
            ? { carryCapacity: parsed.carryCapacity }
            : {}),
          ...(current.additionalSupplyConsumption === undefined && parsed.additionalSupplyConsumption !== undefined
            ? { additionalSupplyConsumption: parsed.additionalSupplyConsumption }
            : {}),
          ...(current.partyInventoryAccessible === undefined
            ? {
                partyInventoryAccessible:
                  parsed.partyInventoryAccessible !== false,
              }
            : {}),
        };
        const migrated =
          next.carryCapacity !== current.carryCapacity ||
          next.additionalSupplyConsumption !== current.additionalSupplyConsumption ||
          next.partyInventoryAccessible !== current.partyInventoryAccessible;
        if (migrated) await this.ctx.storage.put(INVENTORY_STATE_KEY, next);
        const projection = await reconcileSessionSupplyProjection(this.ctx.storage);
        const authoritativeState = projection.state ?? next;
        if (migrated || projection.changed) {
          broadcast(this.ctx.getWebSockets(), {
            type: "session.inventory.snapshot",
            state: authoritativeState,
          });
        }
        // A repeated initialize against an already initialized, unchanged
        // inventory is a no-op. Do not answer with another snapshot: a client
        // feedback bug would otherwise turn initialize -> snapshot into an
        // unbounded websocket loop.
      }
      return;
    }

    await this.handleInventoryOperation(webSocket, connection, parsed.operation);
  }

  private async handleInventoryOperation(
    webSocket: WebSocket,
    connection: SessionConnection,
    operation: SessionInventoryOperation,
  ): Promise<void> {
    const [abilities, hp, conditions, inventory, log] = await Promise.all([
      this.ctx.storage.get<Record<string, SessionAbilityState>>(ABILITIES_STATE_KEY).then((v) => v ?? {}),
      this.ctx.storage.get<Record<string, SessionHpState>>(HP_STATE_KEY).then((v) => v ?? {}),
      this.ctx.storage.get<Record<string, SessionConditionsState>>(CONDITIONS_STATE_KEY).then((v) => v ?? {}),
      this.readInventoryState(),
      readSessionLog(this.ctx.storage),
    ]);
    if (!inventory.initialized) return sendError(webSocket, "INVENTORY_STATE_NOT_INITIALIZED", "Inventory state has not been initialized by the MASTER.");

    const touchedIds = touchedCharacterIds(operation);
    for (const id of touchedIds) {
      const characterHp = hp[id];
      if (!abilities[id]?.initialized || !characterHp || !conditions[id]?.initialized) {
        return sendError(webSocket, "INVENTORY_CHARACTER_NOT_INITIALIZED", "A character required by this inventory operation is not initialized.");
      }
    }
    if (!canPerform(connection, operation, hp, inventory)) {
      return sendError(
        webSocket,
        "CHARACTER_ACCESS_DENIED",
        inventory.partyInventoryAccessible === false
          ? "The shared party inventory is currently inaccessible to players."
          : "You cannot perform this inventory operation.",
      );
    }

    let dailyPlan: ReturnType<typeof planPartyDailySupplies> | undefined;
    if (operation.type === "party.supplies.day.consume") {
      if (operation.expectedRevision !== inventory.revision) {
        return sendError(webSocket, "SUPPLIES_STALE", "O estoque foi alterado. Confira os valores atualizados antes de consumir novamente.");
      }
      const [config, lifecycle] = await Promise.all([
        readRuntimeConfig(this.ctx.storage),
        this.ctx.storage.get<Record<string, SessionCharacterLifecycleState>>("characters-state"),
      ]);
      const projected = buildAuthoritativeSupplyProjection(abilities, lifecycle ?? {});
      dailyPlan = planPartyDailySupplies(getDailyDepotSupplies(inventory), {
        count: projected.consumers.length, food: projected.foodPerLongRest, drink: projected.drinkPerLongRest,
      }, inventory.additionalSupplyConsumption ?? 0, config?.config.longRestSupplies);
      if (dailyPlan.error) return sendError(webSocket, "SUPPLIES_CONSUMPTION_REJECTED", dailyPlan.error);
    }

    const snapshotsAllCharacters = isPartySettingsOperation(operation);
    const beforeAbilities = snapshotsAllCharacters ? structuredClone(abilities) : pick(abilities, touchedIds);
    const beforeHp = snapshotsAllCharacters ? structuredClone(hp) : pick(hp, touchedIds);
    const beforeConditions = snapshotsAllCharacters ? structuredClone(conditions) : pick(conditions, touchedIds);
    const beforeInventory = structuredClone(inventory);

    let result: ApplyResult | null = null;
    try { result = applyInventoryOperation(operation, abilities, hp, conditions, inventory, dailyPlan); }
    catch { result = null; }
    if (!result || !result.changed) return sendError(webSocket, "INVENTORY_OPERATION_REJECTED", "The requested inventory operation is invalid for the current state.");

    const capacityViolation = findCompartmentViolation(touchedIds, beforeAbilities, abilities, beforeInventory, inventory);
    if (capacityViolation) {
      return sendError(webSocket, "COMPARTMENT_CAPACITY_EXCEEDED", capacityViolation);
    }

    const affectedScopes = snapshotsAllCharacters
      ? [SHARED_INVENTORY_SCOPE, ...Object.keys(abilities).map(characterScope)]
      : inventoryOperationScopes(operation);
    const record = createSessionLogRecord({
      actorId: connection.userId,
      operation,
      affectedScopes,
      reverseOperation: {
        type: "session.inventory.restore",
        characterId: operation.characterId,
        snapshot: {
          abilities: beforeAbilities,
          hp: beforeHp,
          conditions: beforeConditions,
          inventory: beforeInventory,
        },
      },
    });

    await commitSessionMutation(this.ctx.storage, this.ctx.getWebSockets(), {
      writes: {
        [ABILITIES_STATE_KEY]: abilities,
        [HP_STATE_KEY]: hp,
        [CONDITIONS_STATE_KEY]: conditions,
        [INVENTORY_STATE_KEY]: inventory,
      },
      record,
      currentLog: log,
      maxRecords: MAX_CHARACTER_STATE_LOG_RECORDS,
    });

    for (const id of result.changedCharacters) {
      broadcast(this.ctx.getWebSockets(), { type: "session.abilities.updated", character: abilities[id] });
      if (result.hpChanged.has(id)) broadcast(this.ctx.getWebSockets(), { type: "session.hp.updated", character: hp[id] });
      if (result.conditionsChanged.has(id)) broadcast(this.ctx.getWebSockets(), { type: "session.conditions.updated", character: conditions[id] });
    }
    if (result.sharedChanged) {
      // commitSessionMutation may have refreshed the authoritative supply
      // projection. Re-read it instead of broadcasting the pre-projection
      // local object and accidentally erasing supplyConsumers/supplyPerLongRest.
      broadcast(this.ctx.getWebSockets(), {
        type: "session.inventory.updated",
        state: await this.readInventoryState(),
      });
    }
  }

  private async readInventoryState(): Promise<SharedInventoryState> {
    return (await this.ctx.storage.get<SharedInventoryState>(INVENTORY_STATE_KEY)) ?? {
      initialized: false,
      revision: 0,
      partyInventory: [],
      groundInventory: [],
    };
  }

  private async sendInventorySnapshot(socket: WebSocket): Promise<void> {
    const projection = await reconcileSessionSupplyProjection(this.ctx.storage);
    send(socket, {
      type: "session.inventory.snapshot",
      state: projection.state ?? await this.readInventoryState(),
    });
  }
}

type ApplyResult = {
  changed: boolean;
  changedCharacters: Set<string>;
  hpChanged: Set<string>;
  conditionsChanged: Set<string>;
  sharedChanged: boolean;
};

function applyInventoryOperation(
  operation: SessionInventoryOperation,
  abilities: Record<string, SessionAbilityState>,
  hp: Record<string, SessionHpState>,
  conditions: Record<string, SessionConditionsState>,
  inventory: SharedInventoryState,
  dailyPlan?: ReturnType<typeof planPartyDailySupplies>,
): ApplyResult {
  if ((operation.type === "party.item.add" || operation.type === "party.item.update" || operation.type === "party.item.remove") && operation.depotId && operation.depotId !== DEFAULT_PARTY_DEPOT_ID) {
    const depot = getPartyDepots(inventory).find(depot => depot.id === operation.depotId);
    if (!depot) return { changed: false, changedCharacters: new Set(), hpChanged: new Set(), conditionsChanged: new Set(), sharedChanged: false };
    const scoped = { ...inventory, partyInventory: [...depot.items] };
    const result = applyInventoryOperation({ ...operation, depotId: undefined }, abilities, hp, conditions, scoped);
    if (result.changed) { setPartyDepotItems(inventory, depot.id, scoped.partyInventory); inventory.revision = scoped.revision; }
    return result;
  }
  const changedCharacters = new Set<string>();
  const hpChanged = new Set<string>();
  const conditionsChanged = new Set<string>();
  let sharedChanged = false;

  const updateCharacter = (id: string, updater: (c: CharacterTemplate) => CharacterTemplate | null) => {
    const beforeState = abilities[id];
    const beforeHp = hp[id];
    const beforeConditions = conditions[id];
    if (!beforeState || !beforeHp || !beforeConditions) return false;
    const before = hydrate(beforeState, beforeHp, beforeConditions);
    const after = updater(before);
    if (!after || JSON.stringify(before.toJSON()) === JSON.stringify(after.toJSON())) return false;

    abilities[id] = {
      characterId: id,
      character: after.toJSON() as unknown as Record<string, unknown>,
      initialized: true,
      revision: beforeState.revision + 1,
    };
    const nextHp = extractHp(after, beforeHp);
    const nextConditions = extractConditions(after, beforeConditions);
    if (!sameHp(beforeHp, nextHp)) {
      hp[id] = nextHp;
      hpChanged.add(id);
    }
    if (JSON.stringify(beforeConditions.conditions) !== JSON.stringify(nextConditions.conditions)) {
      conditions[id] = nextConditions;
      conditionsChanged.add(id);
    }
    changedCharacters.add(id);
    return true;
  };

  switch (operation.type) {
    case "party.depot.create":
    case "party.depot.update": {
      if (operation.type === "party.depot.create" && getPartyDepots(inventory).length >= 100) return result(false);
      const changed = operation.type === "party.depot.create"
        ? createPartyDepot(inventory, operation.depotId, operation.name, operation.visibility)
        : updatePartyDepot(inventory, operation.depotId, operation.patch);
      if (!changed) return result(false);
      inventory.revision += 1;
      sharedChanged = true;
      return result(true);
    }
    case "party.supplies.day.consume": {
      if (!dailyPlan || dailyPlan.error || !dailyPlan.consumption.valid) return result(false);
      applyDailyDepotSupplies(inventory, dailyPlan.consumption.items);
      inventory.revision += 1;
      sharedChanged = true;
      return result(true);
    }
    case "character.inventory.item.add":
      return result(updateCharacter(operation.characterId, (c) => c.addInventoryItem(operation.item as Itemmable)));
    case "character.inventory.item.update":
      return result(updateCharacter(operation.characterId, (c) => c.updateInventoryItem(operation.itemId, () => operation.item as Itemmable)));
    case "character.inventory.item.remove":
      return result(updateCharacter(operation.characterId, (c) => c.removeInventoryItem(operation.itemId)));
    case "character.inventory.item.consume":
      return result(updateCharacter(operation.characterId, (c) => consumeCharacterInventoryItem(c, operation.itemId)));
    case "character.inventory.item.equip":
      return result(updateCharacter(operation.characterId, (c) =>
        equipInventoryStackWithRules(c, operation.itemId, operation.destination as EquipmentDestination) ??
        equipInventoryItemWithRules(c, operation.itemId, operation.destination as EquipmentDestination),
      ));
    case "character.inventory.bag.toggle":
      return result(updateCharacter(operation.characterId, (c) => c.toggleInventoryItemBagOfHolding(operation.itemId)));
    case "character.inventory.currenciesBag.set":
      return result(updateCharacter(operation.characterId, (c) =>
        c.with("inventory", setCurrenciesInsideBagOfHolding(c.get("inventory"), operation.insideBagOfHolding)),
      ));
    case "character.inventory.attunement.toggle":
      return result(updateCharacter(operation.characterId, (c) => toggleInventoryItemAttunement(c, operation.itemId)));
    case "character.ammunition.spend":
      // Handled by AmmunitionSessionActor before this base actor is reached.
      return result(false);
    case "character.equipment.move.ground": {
      const did = updateCharacter(operation.characterId, (c) => {
        const removed = removeEquippedItem(c, operation.reference as EquippedItemReference);
        if (!removed.item) return c;
        inventory.groundInventory.push({ ...removed.item, heldHands: undefined, insideBagOfHolding: false });
        sharedChanged = true;
        inventory.revision += 1;
        return removed.character;
      });
      return result(did);
    }
    case "party.item.add":
      inventory.partyInventory.push(operation.item as Itemmable);
      sharedChanged = true;
      inventory.revision += 1;
      return result(true);
    case "party.item.update": {
      const index = inventory.partyInventory.findIndex((item) => item.id === operation.itemId);
      if (index < 0) return result(false);
      inventory.partyInventory[index] = operation.item as Itemmable;
      sharedChanged = true;
      inventory.revision += 1;
      return result(true);
    }
    case "party.item.remove": {
      const next = inventory.partyInventory.filter((item) => item.id !== operation.itemId);
      if (next.length === inventory.partyInventory.length) return result(false);
      inventory.partyInventory = releaseCompartmentContents(inventory.partyInventory, operation.itemId);
      sharedChanged = true;
      inventory.revision += 1;
      return result(true);
    }
    case "party.settings.carryCapacity.set": {
      const value = Math.max(0, operation.value);
      if (inventory.carryCapacity === value) return result(false);
      inventory.carryCapacity = value;
      inventory.revision += 1;
      sharedChanged = true;
      return result(true);
    }
    case "party.settings.additionalSupplyConsumption.set": {
      const value = Math.max(0, operation.value);
      if (inventory.additionalSupplyConsumption === value) return result(false);
      inventory.additionalSupplyConsumption = value;
      inventory.revision += 1;
      sharedChanged = true;
      return result(true);
    }
    case "party.settings.accessible.set": {
      if (inventory.partyInventoryAccessible === operation.value) {
        return result(false);
      }
      inventory.partyInventoryAccessible = operation.value;
      inventory.revision += 1;
      sharedChanged = true;
      return result(true);
    }
    case "ground.item.add":
      inventory.groundInventory.push(operation.item as Itemmable);
      sharedChanged = true;
      inventory.revision += 1;
      return result(true);
    case "ground.item.update": {
      const index = inventory.groundInventory.findIndex((item) => item.id === operation.itemId);
      if (index < 0) return result(false);
      inventory.groundInventory[index] = operation.item as Itemmable;
      sharedChanged = true;
      inventory.revision += 1;
      return result(true);
    }
    case "conditional.loot.resolve": {
      const pending = inventory.pendingConditionalLoot ?? [];
      const entry = pending.find((candidate) => candidate.id === operation.pendingId);
      if (!entry) return result(false);
      inventory.pendingConditionalLoot = pending.filter((candidate) => candidate.id !== operation.pendingId);
      if (operation.drop) inventory.groundInventory.push(entry.item);
      sharedChanged = true;
      inventory.revision += 1;
      return result(true);
    }
    case "ground.item.remove": {
      const next = inventory.groundInventory.filter((item) => item.id !== operation.itemId);
      if (next.length === inventory.groundInventory.length) return result(false);
      inventory.groundInventory = releaseCompartmentContents(inventory.groundInventory, operation.itemId);
      sharedChanged = true;
      inventory.revision += 1;
      return result(true);
    }
    case "inventory.item.transfer": {
      const transferred = transferInventoryItem(abilities, inventory, operation.request);
      if (!transferred) return result(false);
      for (const id of transferred) changedCharacters.add(id);
      inventory.revision += 1;
      sharedChanged = operation.request.from.type !== "character" || operation.request.to.type !== "character";
      return result(true);
    }
  }

  function result(changed: boolean): ApplyResult {
    return { changed, changedCharacters, hpChanged, conditionsChanged, sharedChanged };
  }
}

function transferInventoryItem(
  abilities: Record<string, SessionAbilityState>,
  shared: SharedInventoryState,
  request: TransferRequest,
): Set<string> | null {
  if (locationKey(request.from) === locationKey(request.to)) return null;

  const partyInventory = [...shared.partyInventory];
  const depotInventories = new Map(getPartyDepots(shared).filter(depot => depot.id !== DEFAULT_PARTY_DEPOT_ID).map(depot => [depot.id, [...depot.items]]));
  const groundInventory = [...shared.groundInventory];
  const inventoryByCharacterId = new Map<string, Itemmable[]>();

  for (const state of Object.values(abilities)) {
    if (!state.initialized) continue;
    const raw = state.character as unknown as CharacterTemplateProps;
    inventoryByCharacterId.set(raw.id, [...(raw.inventory ?? [])]);
  }

  const sourceInventory = getLocationInventory(request.from, partyInventory, groundInventory, inventoryByCharacterId, depotInventories);
  const destinationInventory = getLocationInventory(request.to, partyInventory, groundInventory, inventoryByCharacterId, depotInventories);
  if (!sourceInventory || !destinationInventory) return null;

  const itemIndex = sourceInventory.findIndex((item) => item.id === request.itemId);
  if (itemIndex < 0) return null;

  const sourceItem = sourceInventory[itemIndex];
  const availableQuantity = Math.max(0, Number(sourceItem.quantity) || 0);
  if (availableQuantity <= 0) return null;

  const requestedQuantity = Math.max(1, Math.trunc(Number(request.quantity) || availableQuantity));
  const movedQuantity = Math.min(availableQuantity, requestedQuantity);

  const completeTransfer = movedQuantity >= availableQuantity;
  const descendants = completeTransfer && isCompartment(sourceItem)
    ? sourceInventory.filter(item => isInsideCompartment(item, sourceItem.id, sourceInventory))
    : [];
  const transferIds = new Map<string, string>([
    [sourceItem.id, request.destinationItemId ?? crypto.randomUUID()],
    ...descendants.map(item => [item.id, crypto.randomUUID()] as [string, string]),
  ]);
  const descendantItems = descendants.map(item => {
    const parent = getItemContainerId(item, sourceInventory);
    return normalizeItemText({
      ...item,
      id: transferIds.get(item.id)!,
      containerId: parent ? transferIds.get(parent) : undefined,
      insideBagOfHolding: Boolean(parent && sourceInventory.find(entry => entry.id === parent && entry.category === "bagOfHolding")),
      heldHands: undefined,
    });
  });

  if (completeTransfer) {
    const leavingIds = new Set([sourceItem.id, ...descendants.map(item => item.id)]);
    for (let index = sourceInventory.length - 1; index >= 0; index--) {
      if (leavingIds.has(sourceInventory[index].id)) sourceInventory.splice(index, 1);
    }
  } else {
    sourceInventory[itemIndex] = normalizeItemText({
      ...sourceItem,
      quantity: availableQuantity - movedQuantity,
    });
  }

  const destinationKeepsCurrencyInBag =
    request.to.type === "character" &&
    sourceItem.kind === "currency" &&
    areAllCurrenciesInBagOfHolding(destinationInventory);

  const movedItem = normalizeItemText({
    ...sourceItem,
    id: transferIds.get(sourceItem.id)!,
    quantity: movedQuantity,
    heldHands: undefined,
    wieldedTwoHanded: undefined,
    containerSectionId: undefined,
    containerId: destinationKeepsCurrencyInBag
      ? destinationInventory.find(entry => entry.category === "bagOfHolding")?.id
      : undefined,
    insideBagOfHolding: destinationKeepsCurrencyInBag,
  });
  addOrMergeStack(destinationInventory, movedItem);
  destinationInventory.push(...descendantItems);

  const changedCharacters = new Set<string>();
  for (const [characterId, nextInventory] of inventoryByCharacterId) {
    const state = abilities[characterId];
    if (!state) continue;
    const raw = state.character as unknown as CharacterTemplateProps;
    if (JSON.stringify(raw.inventory ?? []) === JSON.stringify(nextInventory)) continue;
    abilities[characterId] = {
      ...state,
      character: { ...raw, inventory: nextInventory } as unknown as Record<string, unknown>,
      revision: state.revision + 1,
    };
    changedCharacters.add(characterId);
  }

  shared.partyInventory = partyInventory;
  for (const [id, items] of depotInventories) setPartyDepotItems(shared, id, items);
  shared.groundInventory = groundInventory;
  return changedCharacters;
}

function getLocationInventory(
  location: InventoryLocation,
  partyInventory: Itemmable[],
  groundInventory: Itemmable[],
  inventoryByCharacterId: Map<string, Itemmable[]>,
  depotInventories: Map<string, Itemmable[]>,
): Itemmable[] | null {
  if (location.type === "party") return location.depotId && location.depotId !== DEFAULT_PARTY_DEPOT_ID ? depotInventories.get(location.depotId) ?? null : partyInventory;
  if (location.type === "ground") return groundInventory;
  return inventoryByCharacterId.get(location.characterId) ?? null;
}

function locationKey(location: InventoryLocation): string {
  return location.type === "character" ? `character:${location.characterId}` : location.type === "party" ? `party:${location.depotId || DEFAULT_PARTY_DEPOT_ID}` : location.type;
}

function addOrMergeStack(inventory: Itemmable[], movedItem: Itemmable): void {
  const existingIndex = inventory.findIndex((item) => areItemsStackCompatible(item, movedItem));
  if (existingIndex < 0) {
    inventory.push(movedItem);
    return;
  }
  const existing = inventory[existingIndex];
  inventory[existingIndex] = normalizeItemText({
    ...existing,
    quantity: Math.max(0, Number(existing.quantity) || 0) + Math.max(0, Number(movedItem.quantity) || 0),
    insideBagOfHolding: movedItem.insideBagOfHolding === true,
    containerId: movedItem.containerId,
    containerSectionId: movedItem.containerSectionId,
  });
}

function areItemsStackCompatible(first: Itemmable, second: Itemmable): boolean {
  if (first.kind !== second.kind) return false;
  if (isCompartment(first) || isCompartment(second)) return false;
  if (first.containerId !== second.containerId) return false;
  if (first.containerSectionId !== second.containerSectionId) return false;
  if (first.kind === "currency" && first.insideBagOfHolding !== second.insideBagOfHolding) return false;
  if (first.name.trim().toLocaleLowerCase("pt-BR") !== second.name.trim().toLocaleLowerCase("pt-BR")) return false;
  return stableStringify(stackComparableItem(first)) === stableStringify(stackComparableItem(second));
}

function stackComparableItem(item: Itemmable): Record<string, unknown> {
  const {
    id: _id,
    containerSectionId: _containerSectionId,
    quantity: _quantity,
    version: _version,
    updatedAt: _updatedAt,
    updatedBy: _updatedBy,
    insideBagOfHolding: _insideBagOfHolding,
    heldHands: _heldHands,
    wieldedTwoHanded: _wieldedTwoHanded,
    ...comparable
  } = item as Itemmable & {
    version?: number;
    updatedAt?: string;
    updatedBy?: string;
    heldHands?: unknown;
    wieldedTwoHanded?: unknown;
  };
  return comparable;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function findCompartmentViolation(
  characterIds: string[],
  before: Record<string, SessionAbilityState>,
  after: Record<string, SessionAbilityState>,
  beforeShared: SharedInventoryState,
  afterShared: SharedInventoryState,
): string | null {
  const changed = (prior: Itemmable[], next: Itemmable[]): string | null => {
    const error = validateInventoryCompartments(next)
    if (!error || error === validateInventoryCompartments(prior)) return null
    return error
  }
  for (const characterId of characterIds) {
    const priorPockets = (before[characterId]?.character as unknown as CharacterTemplateProps | undefined)?.equipment?.pockets ?? []
    const nextPockets = (after[characterId]?.character as unknown as CharacterTemplateProps | undefined)?.equipment?.pockets ?? []
    const priorSlots = getUsedPocketSlots(priorPockets), nextSlots = getUsedPocketSlots(nextPockets)
    if (!Number.isFinite(nextSlots) || (nextSlots > MAX_POCKET_SLOTS + 0.000001 && nextSlots > priorSlots + 0.000001)) return "Os bolsos excedem a capacidade de 8 slots."
    const beforeInventory = (before[characterId]?.character as unknown as CharacterTemplateProps | undefined)?.inventory ?? []
    const afterInventory = (after[characterId]?.character as unknown as CharacterTemplateProps | undefined)?.inventory ?? []
    const error = changed(beforeInventory, afterInventory)
    if (error) return error
  }
  for (const depot of getPartyDepots(afterShared).filter(depot => depot.id !== DEFAULT_PARTY_DEPOT_ID)) {
    const error = changed(getPartyDepots(beforeShared).find(previous => previous.id === depot.id)?.items ?? [], depot.items);
    if (error) return error;
  }
  return changed(beforeShared.partyInventory, afterShared.partyInventory)
    ?? changed(beforeShared.groundInventory, afterShared.groundInventory)
}

function inventoryOperationScopes(operation: SessionInventoryOperation): string[] {
  const scopes = new Set<string>();
  for (const characterId of touchedCharacterIds(operation)) {
    scopes.add(characterScope(characterId));
  }

  if (
    operation.type.startsWith("party.") ||
    operation.type.startsWith("ground.") ||
    operation.type === "character.equipment.move.ground" ||
    (operation.type === "inventory.item.transfer" &&
      (operation.request.from.type !== "character" || operation.request.to.type !== "character"))
  ) {
    scopes.add(SHARED_INVENTORY_SCOPE);
  }

  return [...scopes];
}

function isPartySettingsOperation(operation: SessionInventoryOperation): boolean {
  return operation.type === "party.settings.carryCapacity.set"
    || operation.type === "party.settings.additionalSupplyConsumption.set"
    || operation.type === "party.settings.accessible.set";
}

function hydrate(
  state: SessionAbilityState,
  hp: SessionHpState,
  conditions: SessionConditionsState,
): CharacterTemplate {
  let character = CharacterTemplate.fromJSON(state.character as Partial<CharacterTemplateProps>);
  const sheet = character.get("sheet");
  character = character.withPatch({
    sheet: {
      ...sheet,
      attributes: hp.attributesInitialized ? { ...hp.attributes } : sheet.attributes,
      savingThrowProficiencies: hp.savingThrowsInitialized ? { ...hp.savingThrows } : sheet.savingThrowProficiencies,
      skills: hp.skillsInitialized ? { ...hp.skills } : sheet.skills,
      HP: {
        ...sheet.HP,
        current: hp.current,
        temporary: hp.temporary,
        max: hp.max,
        currentMax: hp.currentMax,
      },
    },
  });
  return withCharacterConditions(character, conditions.conditions as any);
}

function extractHp(character: CharacterTemplate, previous: SessionHpState): SessionHpState {
  const value = character.get("sheet").HP;
  const currentMax = getCurrentMaxHp(character);
  return {
    ...previous,
    current: value.current,
    temporary: value.temporary,
    max: value.max,
    currentMax,
    maxHpBonus: character.getEffectiveMaxHp() - currentMax,
    revision: previous.revision + 1,
  };
}

function extractConditions(character: CharacterTemplate, previous: SessionConditionsState): SessionConditionsState {
  return {
    ...previous,
    conditions: getCharacterConditions(character) as any,
    revision: previous.revision + 1,
  };
}

function sameHp(first: SessionHpState, second: SessionHpState): boolean {
  return first.current === second.current &&
    first.temporary === second.temporary &&
    first.max === second.max &&
    first.currentMax === second.currentMax &&
    first.maxHpBonus === second.maxHpBonus;
}

function touchedCharacterIds(operation: SessionInventoryOperation): string[] {
  if (operation.type !== "inventory.item.transfer") {
    return operation.characterId && operation.characterId !== "session" ? [operation.characterId] : [];
  }

  const ids = new Set<string>();
  if (operation.request.from.type === "character") ids.add(operation.request.from.characterId);
  if (operation.request.to.type === "character") ids.add(operation.request.to.characterId);
  return [...ids];
}

function canPerform(
  connection: SessionConnection,
  operation: SessionInventoryOperation,
  hp: Record<string, SessionHpState>,
  inventory: SharedInventoryState,
): boolean {
  if (connection.role === "MASTER") return true;
  if (operation.type === "conditional.loot.resolve" || operation.type.startsWith("party.depot.") || operation.type === "party.supplies.day.consume") return false;
  if (isPartySettingsOperation(operation)) return false;

  const partyAccessible = inventory.partyInventoryAccessible !== false;

  if (
    operation.type === "party.item.add" ||
    operation.type === "party.item.update" ||
    operation.type === "party.item.remove"
  ) {
    return getPartyDepots(inventory).some(depot => depot.id === (operation.depotId || DEFAULT_PARTY_DEPOT_ID) && depot.visibility !== "master" && depot.accessible);
  }

  if (operation.type.startsWith("ground.")) return false;

  if (operation.type === "inventory.item.transfer") {
    for (const location of [operation.request.from, operation.request.to]) {
      if (location.type === "party" && !getPartyDepots(inventory).some(depot => depot.id === (location.depotId || DEFAULT_PARTY_DEPOT_ID) && depot.visibility !== "master" && depot.accessible)) return false;
    }
    if (
      !partyAccessible
      && (
        (operation.request.from.type === "party" && (!operation.request.from.depotId || operation.request.from.depotId === DEFAULT_PARTY_DEPOT_ID))
        || (operation.request.to.type === "party" && (!operation.request.to.depotId || operation.request.to.depotId === DEFAULT_PARTY_DEPOT_ID))
      )
    ) {
      return false;
    }

    return operation.request.from.type !== "character" ||
      hp[operation.request.from.characterId]?.ownerUserId === connection.userId;
  }

  return hp[operation.characterId]?.ownerUserId === connection.userId;
}

function pick<T>(source: Record<string, T>, ids: string[]): Record<string, T> {
  return Object.fromEntries(ids.flatMap((id) => source[id] ? [[id, structuredClone(source[id])]] : []));
}

function readConnection(webSocket: WebSocket): SessionConnection | null {
  try { return webSocket.deserializeAttachment() as SessionConnection; }
  catch { return null; }
}

function send(webSocket: WebSocket, value: unknown): void {
  sendVisibilityFiltered(webSocket, value);
}

function sendError(webSocket: WebSocket, code: string, message: string): void {
  send(webSocket, { type: "session.error", code, message });
}

function broadcast(sockets: WebSocket[], value: unknown): void {
  broadcastVisibilityFiltered(sockets, value);
}
