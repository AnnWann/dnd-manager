import { CharacterTemplate, type CharacterTemplateProps } from "../../../../web/src/models/characters/CharacterTemplate";
import { getSelectedAmmunitionKeys, planWeaponAmmunitionSpend } from "../../../../web/src/models/items/Ammunition";
import { hasWeaponProperty, isWeaponImprovisedGrip } from "../../../../web/src/models/items/equipment/Weapon";
import type { Itemmable } from "../../../../web/src/models/items/item";
import type { SessionActionRollResult, SessionDiceRollResult } from "../../../../../packages/session-protocol/src/diceRoll";
import type { SessionAbilityState } from "../characters/abilities/abilityProtocol";
import { MAX_CHARACTER_STATE_LOG_RECORDS } from "../characters/sheet/characterState";
import type { SessionConditionsState, SessionConnection, SessionHpState } from "./protocol";
import { characterScope, commitSessionMutation, createSessionLogRecord, readSessionLog, SHARED_INVENTORY_SCOPE } from "./sessionLog";
import { broadcastVisibilityFiltered } from "./visibilityDelivery";

type RollMessage = { type: "session.action.result"; result: SessionActionRollResult } | { type: "session.dice.result"; result: SessionDiceRollResult };
type InventoryState = { initialized: boolean; revision: number; groundInventory: Itemmable[]; [key: string]: unknown };
type Receipt = { key: string; roll: RollMessage };
const RECEIPTS_KEY = "ammunition-roll-receipts";

/** Shared by manual spending and both authoritative weapon-attack roll paths. */
export async function spendWeaponAmmunition(
  storage: DurableObjectStorage, sockets: WebSocket[], connection: SessionConnection & { canWriteAnyCharacter?: boolean },
  input: { characterId: string; weaponId: string; quantity: number; ammunitionKeys?: string[]; roll?: RollMessage },
): Promise<{ ok: true; roll?: RollMessage } | { ok: false; code: string; message: string }> {
  const [abilities, hp, conditions, inventory, log, receipts] = await Promise.all([
    storage.get<Record<string, SessionAbilityState>>("abilities-state").then(value => value ?? {}),
    storage.get<Record<string, SessionHpState>>("hp-state").then(value => value ?? {}),
    storage.get<Record<string, SessionConditionsState>>("conditions-state").then(value => value ?? {}),
    storage.get<InventoryState>("inventory-state"),
    readSessionLog(storage),
    input.roll ? storage.get<Receipt[]>(RECEIPTS_KEY).then(value => value ?? []) : Promise.resolve([] as Receipt[]),
  ]);
  const ability = abilities[input.characterId], health = hp[input.characterId], condition = conditions[input.characterId];
  if (!ability?.initialized || !health || !condition?.initialized) {
    return { ok: false, code: "INVENTORY_CHARACTER_NOT_INITIALIZED", message: "O inventário deste personagem ainda não foi inicializado." };
  }
  if (connection.role !== "MASTER" && !connection.canWriteAnyCharacter && health.ownerUserId !== connection.userId) {
    return { ok: false, code: "CHARACTER_ACCESS_DENIED", message: "Você não pode gastar munição deste personagem." };
  }
  const receiptKey = input.roll ? JSON.stringify([connection.userId, input.characterId, input.roll.type, input.roll.result.requestId]) : undefined;
  const previous = receipts.find(receipt => receipt.key === receiptKey);
  if (previous) return { ok: true, roll: previous.roll };

  const character = CharacterTemplate.fromJSON(ability.character as Partial<CharacterTemplateProps>);
  const weapon = character.get("equipment").weapons.find(candidate => candidate.id === input.weaponId);
  if (!weapon) return { ok: false, code: "AMMUNITION_WEAPON_INVALID", message: "A arma selecionada não está equipada." };
  // Non-ammunition weapons and improvised melee grips do not fire ammunition.
  if (input.roll && (!hasWeaponProperty(weapon, "ammunition") || isWeaponImprovisedGrip(weapon))) return { ok: true, roll: input.roll };
  if (!hasWeaponProperty(weapon, "ammunition")) return { ok: false, code: "AMMUNITION_WEAPON_INVALID", message: "Esta arma não usa munição." };
  if (!inventory?.initialized) return { ok: false, code: "INVENTORY_STATE_NOT_INITIALIZED", message: "O inventário da sessão ainda não foi inicializado pelo mestre." };

  const selected = getSelectedAmmunitionKeys(weapon);
  if (input.ammunitionKeys && (selected.length !== input.ammunitionKeys.length || input.ammunitionKeys.some(key => !selected.includes(key)))) {
    return { ok: false, code: "AMMUNITION_SELECTION_INVALID", message: "As munições da arma mudaram. Confira a seleção antes de gastar." };
  }
  const plan = planWeaponAmmunitionSpend(character.get("inventory") ?? [], weapon, input.quantity,
    () => crypto.getRandomValues(new Uint32Array(1))[0] / 0x100000000, character.get("equipment").pockets);
  if (!plan.ok) return plan;
  if (input.roll?.type === "session.action.result") {
    input.roll.result.details = [...(input.roll.result.details ?? []), ...plan.outcomes.map(outcome =>
      `${outcome.name}: ${outcome.spent} usada(s), ${outcome.destroyed} destruída(s), ${outcome.recoverable} recuperável(is).`)];
  }
  const beforeAbility = structuredClone(ability), beforeInventory = structuredClone(inventory);
  abilities[input.characterId] = {
    ...ability,
    character: character.withPatch({
      inventory: plan.inventory,
      equipment: { ...character.get("equipment"), pockets: plan.pockets },
    }).toJSON() as unknown as Record<string, unknown>,
    revision: ability.revision + 1,
  };
  inventory.groundInventory.push(...plan.recoverable);
  inventory.revision += 1;
  const affectedScopes = [characterScope(input.characterId), SHARED_INVENTORY_SCOPE];
  const record = createSessionLogRecord({
    actorId: connection.userId,
    operation: {
      type: "character.ammunition.spend", characterId: input.characterId, weaponId: input.weaponId,
      ammunitionKeys: plan.keys, ammunitionName: plan.name, ammunitionOutcomes: plan.outcomes, quantity: input.quantity, affectedScopes,
      ...(input.roll ? { rollRequestId: input.roll.result.requestId } : {}),
    },
    reverseOperation: {
      type: "session.inventory.restore", characterId: input.characterId, affectedScopes,
      snapshot: {
        abilities: { [input.characterId]: beforeAbility }, hp: { [input.characterId]: structuredClone(health) },
        conditions: { [input.characterId]: structuredClone(condition) }, inventory: beforeInventory,
      },
    },
  });
  await commitSessionMutation(storage, sockets, {
    writes: {
      "abilities-state": abilities, "inventory-state": inventory,
      ...(input.roll ? { [RECEIPTS_KEY]: [...receipts, { key: receiptKey!, roll: input.roll }].slice(-100) } : {}),
    }, record, currentLog: log, maxRecords: MAX_CHARACTER_STATE_LOG_RECORDS,
  });
  broadcastVisibilityFiltered(sockets, { type: "session.abilities.updated", character: abilities[input.characterId] });
  broadcastVisibilityFiltered(sockets, { type: "session.inventory.updated", state: inventory });
  return { ok: true, roll: input.roll };
}
