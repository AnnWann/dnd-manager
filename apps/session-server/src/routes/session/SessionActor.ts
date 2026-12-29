import { skillProficiencyBonus } from "../../../../web/src/models/sheet/Skills";
import { getShortRestHealingBounds, normalizeCampaignRestRules, rollShortRestHealing } from "../../../../web/src/shared/rest/campaignRestRules";
import { getPartyDepots, getDailyDepotSupplies, applyDailyDepotSupplies, type PartyDepot } from "../../../../web/src/models/items/PartyDepot";
import { handleRollAdjustment, broadcastRollResult } from "./rollAdjustment";
import { publishPublicTableRoll } from "./preparationTableRoll";
import { spendWeaponAmmunition } from "./weaponAmmunition";
import { canControlCompanion, hasPersistentCompanionState } from "../../../../web/src/shared/session-runtime/companionRuntime";
import type { HiddenSpellCommitment } from "../../../../../packages/session-protocol/src/hiddenSpellcasting";
import { applyCriticalDamageRule, type CriticalDamageSettings } from "../../../../web/src/shared/session-runtime/criticalDamage";
import { resolveMacroRoll } from "./macroRoll";
import type { SessionRuntimeConfigSnapshot } from "../../../../web/src/shared/session-runtime/sessionRuntimeConfig";
import { DurableObject } from "cloudflare:workers";
import {
  applyConditionOperation,
  normalizeConditionsSeed,
} from "../characters/sheet/conditionState";
import {
  applyConcentrationOperation,
  isConcentrationCondition,
} from "../characters/sheet/concentrationState";
import {
  applyCharacterStateOperation,
  defaultAttributes,
  defaultSavingThrows,
  defaultSkills,
  defaultStats,
  MAX_CHARACTER_STATE_LOG_RECORDS,
  normalizeAttributesSeed,
  normalizeCharacterStateSeed,
  normalizeSavingThrowsSeed,
  normalizeSkillsSeed,
  normalizeStatsSeed,
} from "../characters/sheet/characterState";
import type { SessionAbilityState } from "../characters/abilities/abilityProtocol";
import {
  applySessionPanelOperation,
  EMPTY_SESSION_PANELS,
  parseSessionPanelOperation,
  projectSessionPanels,
  type SessionPanelsState,
  type SessionPanelOperation,
} from "../../../../../packages/session-protocol/src/sessionPanels";
import {
  CharacterTemplate,
  type CharacterTemplateProps,
} from "../../../../web/src/models/characters/CharacterTemplate";
import { getCurrentMaxHp } from "../../../../web/src/models/characters/characterHp";
import { getEffectiveDamageAffinities } from "../../../../web/src/models/characters/characterDamageAffinities";
import { getEffectiveArmorClassWithShield } from "../../../../web/src/models/items/equipment/Shield";
import { projectInitiativeSessionFromCharacterState } from "../initiative/initiativeCharacterProjection";
import { areSelectedTargetsDistinct, applyHpToReferences, validateAbilityTargets, type MutableHpTargets } from "../characters/abilities/abilityTargeting";
import { getEffectiveSkillProficiency, setManualSkillProficiency } from "../../../../web/src/models/characters/characterProficiencies";
import { getUnarmedAttackProfile } from "../../../../web/src/models/characters/unarmedAttack";
import type { Ability } from "../../../../web/src/models/abilities/Ability";
import type { AbilityRollDefinition } from "../../../../web/src/models/abilities/AbilityRoll";
import { validateAbilityRoll, resolveAbilityDamageFormula } from "../../../../web/src/models/abilities/AbilityRoll";
import { applyBonuses, getEffectiveDamageBonus, getCharacterBonuses, getEquippedItems, getScopedCharacterBonuses, getStatAdjustment } from "../../../../web/src/models/characters/characterStats";
import { getCustomNativeStatOverrideWithResolver } from "../../../../web/src/lib/customSystems/CustomNativeStatOverrides";
import { getActiveAttackRiders, getCharacterWeaponAttackAttribute, getWeaponRiderTransformation, parseAttackRiderDice } from "../../../../web/src/models/combat/AttackRider";
import { rollAttackRiderDamages } from "./attackRiderDice";
import {
  getWeaponDamageDie,
  isWeaponImprovisedGrip,
  type Weapon,
} from "../../../../web/src/models/items/equipment/Weapon";
import type { Attribute } from "../../../../web/src/models/sheet/Attribute";
import { abilityShortPtBr } from "../../../../web/src/i18n/ptBR";
import type { Skill } from "../../../../web/src/models/sheet/Skills";
import {
  initiativeEntryDisplayName,
  addInitiativeEntries,
  createInitiativeEntry,
  createInitiativeSession,
  normalizeInitiativeSession,
  sortInitiativeEntries,
  synchronizeSharedCombatantState,
  updateInitiativeEntry,
  type InitiativeEntry,
  type InitiativeSession,
} from "../../../../web/src/models/initiative/Initiative";
import { CREATURE_ATTRIBUTE_LABELS, CREATURE_SKILL_OPTIONS, findCreatureSave, parseCreatureDamageFormula } from "../../../../web/src/models/creatures/CreatureRolls";
import { createCreatureCombatCharacter, getCreatureEffectiveAbilityCheckBonus, getCreatureEffectiveAbilityModifier, getCreatureEffectiveInitiative, getCreatureEffectiveSaveBonus, getCreatureEffectiveSkillBonus, getCreatureSkills, getCreatureFeatureEffectiveAttackBonus, getCreatureFeatureEffectiveContestBonus, getCreatureFeatureEffectiveDamageBonus } from "../../../../web/src/models/creatures/CreatureCombatRuntime";
import type { CompendiumCreature, CreatureFeature } from "../../../../web/src/models/creatures/CompendiumCreature";
import {
  getCharacterConditions,
  withCharacterConditions,
} from "../../../../web/src/models/characters/characterConditionStorage";
import { takeShortRest } from "../../../../web/src/models/characters/characterRest";
import {
  takeLongRest,
  takePartialLongRest,
} from "../../../../web/src/models/characters/characterRestWithSorcery";
import { runCustomSystemAutomations } from "../../../../web/src/lib/customSystems/CustomAutomationRuntime";
import type { CustomSystemDefinition } from "../../../../web/src/models/customSystems/CustomSystemDefinition";
import type { Itemmable } from "../../../../web/src/models/items/item";
import {
  consumeSelectedSupplies,
  getLongRestSupplyRequirements,
  getSupplySelectionTotals,
  hasEnoughLongRestSupplies,
  type LongRestSupplySelection,
} from "../../../../web/src/models/supplies/partySupply";
import { normalizeLongRestSupplySettings } from "../../../../web/src/shared/rest/longRestSupplySettings";
import {
  encodeServerSessionMessage,
  parseClientSessionMessage,
  type ServerSessionMessage,
  type SessionConditionOperation,
  type SessionConditionSeed,
  type SessionConcentrationOperation,
  type SessionConditionsState,
  type SessionConnection,
  type SessionDieSides,
  type SessionHpLogRecord,
  type SessionHpSeed,
  type SessionHpState,
  type SessionPresenceUser,
  type SessionRestOperation,
} from "./protocol";
import {
  SHARED_INVENTORY_SCOPE,
  characterScope,
  commitSessionMutation,
  createSessionLogRecord,
  readSessionLog,
  type SessionLogRecord,
} from "./sessionLog";
import {
  findRuntimeSpell,
  isDigitalDiceRollingEnabled,
  readRuntimeConfig,
} from "./runtimeConfigAccess";
import type { SessionActionRollRequest, SessionActionRollResult, SessionCreatureRollRequest, SessionDiceRollRequest, SessionDiceRollResult, SessionResolvedD20Roll, SessionResolvedDamageRoll } from "../../../../web/src/shared/session-runtime/diceRollProtocol";
import { parseManualDiceExpression } from "../../../../web/src/shared/session-runtime/manualDiceExpression";
import {
  broadcastVisibilityFiltered,
  refreshConnectionVisibility,
  sendVisibilityFiltered,
} from "./visibilityDelivery";
import { resolveCreatureSpellCastAction } from "./creatureSpellCastResolution";
import type { SessionInitiativeState } from "../../../../web/src/features/session-runtime/initiativeSessionProtocol";
import { allCreatureFeatures, reconcileCompanionState, type CompanionOperation, type CompanionState } from "../../../../web/src/shared/session-runtime/companionRuntime";
import { applyHitPointDamage } from "../../../../../packages/game-core/src/hitPoints";
import { resolveDamage } from "../../../../web/src/models/combat/Damage";

const CONNECTION_TIMEOUT_MS = 90_000;
const CLOSE_CODE_TIMEOUT = 4000;
const CLOSE_CODE_REPLACED = 4001;
const COMPANIONS_STATE_KEY = "companions-state";
const HP_STATE_KEY = "hp-state";
const CONDITIONS_STATE_KEY = "conditions-state";
const ABILITIES_STATE_KEY = "abilities-state";
const INVENTORY_STATE_KEY = "inventory-state";
const PANELS_STATE_KEY = "session-panels-v1";
const HIDDEN_SPELL_STATE_KEY = "hidden-spell-commitments-v1";

type StoredSessionHpState = SessionHpState & {
  /** Distinguishes an old HP-only state from an intentionally empty hit-dice state. */
  hitDiceInitialized?: boolean;
};

type SharedInventoryState = {
  initialized: boolean;
  revision: number;
  partyInventory: Itemmable[];
  partyDepots?: PartyDepot[];
  carryCapacity?: number;
  groundInventory: unknown[];
  partyInventoryAccessible?: boolean;
};

export class SessionActor extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    if (request.method === "POST" && new URL(request.url).pathname === "/table-roll") {
      const connection = this.readConnectionHeaders(request);
      if (!connection) return new Response("Invalid session connection metadata.", { status: 400 });
      return publishPublicTableRoll(request, connection, this.ctx.storage, this.activeSockets());
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade.", { status: 426 });
    }
    const connection = this.readConnectionHeaders(request);
    if (!connection) return new Response("Invalid session connection metadata.", { status: 400 });

    this.replaceExistingClientConnection(connection.clientId);
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.serializeAttachment(connection);
    this.ctx.acceptWebSocket(server);
    refreshConnectionVisibility(server, await readRuntimeConfig(this.ctx.storage));

    this.send(server, { type: "session.ready", sessionId: connection.sessionId, clientId: connection.clientId, serverTime: Date.now(), trackedMutations: true });
    await Promise.all([this.sendHpSnapshot(server), this.sendConditionsSnapshot(server), this.sendCompanionsSnapshot(server)]);
    if (connection.role === "MASTER") await this.sendHpLog(server);
    await this.sendPanelSnapshot(server, connection.role === "MASTER");
    this.broadcastPresence();
    await this.scheduleNextAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(webSocket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
    const panelOperation = parseSessionPanelOperation(raw);
    const parsed = panelOperation ? null : parseClientSessionMessage(raw);
    if (!parsed && !panelOperation) {
      this.sendError(webSocket, "INVALID_MESSAGE", "Unsupported or malformed session message.");
      return;
    }

    const connection = this.getConnection(webSocket);
    if (!connection) {
      webSocket.close(1011, "Missing connection attachment");
      return;
    }
    if (parsed?.type === "session.heartbeat" && parsed.clientId !== connection.clientId) {
      this.sendError(webSocket, "CLIENT_ID_MISMATCH", "Heartbeat clientId does not match this connection.");
      return;
    }

    connection.lastHeartbeatAt = Date.now();
    webSocket.serializeAttachment(connection);

    if (panelOperation) {
      await this.handlePanelOperation(webSocket, connection.role === "MASTER", panelOperation);
      await this.scheduleNextAlarm();
      return;
    }
    if (!parsed) return;

    switch (parsed.type) {
      case "session.heartbeat":
        this.send(webSocket, { type: "session.heartbeat.ack", serverTime: Date.now() });
        break;
      case "session.ping":
        this.send(webSocket, { type: "session.pong", serverTime: Date.now() });
        break;
      case "session.hp.initialize":
        await this.initializeHp(webSocket, connection, parsed.characters);
        break;
      case "session.hp.operation":
        await this.handleHpOperation(webSocket, connection, parsed.operation);
        break;
      case "session.conditions.initialize":
        await this.initializeConditions(webSocket, connection, parsed.characters);
        break;
      case "session.conditions.operation":
        await this.handleConditionOperation(webSocket, connection, parsed.operation);
        break;
      case "session.sheet.operation":
        if (
          parsed.operation.type.startsWith("character.condition.") ||
          parsed.operation.type.startsWith("character.concentration.")
        ) {
          await this.handleConditionOperation(
            webSocket,
            connection,
            parsed.operation as SessionConditionOperation | SessionConcentrationOperation,
          );
        } else {
          await this.handleHpOperation(
            webSocket,
            connection,
            parsed.operation as Parameters<typeof applyCharacterStateOperation>[1],
          );
        }
        break;
      case "session.roll.adjust":
        try {
          const config = await readRuntimeConfig(this.ctx.storage);
          await handleRollAdjustment(this.ctx.storage, this.activeSockets(), connection, parsed.request, config?.config.criticalDamage);
        } catch (error) {
          this.sendError(webSocket, "ROLL_ADJUST_FAILED", error instanceof Error ? error.message : "Não foi possível ajustar a rolagem.");
        }
        break;
      case "session.dice.roll":
        await this.handleDiceRoll(webSocket, connection, parsed.request);
        break;
      case "session.action.roll":
        await this.handleActionRoll(webSocket, connection, parsed.request);
        break;
      case "session.creature.roll":
        await this.handleCreatureRoll(webSocket, connection, parsed.request);
        break;
      case "session.companions.operation":
        await this.handleCompanionOperation(webSocket, connection, parsed.operation);
        break;
      case "session.log.undo":
        this.sendError(webSocket, "UNDO_ROUTING_ERROR", "Session undo must be handled by the composed session actor.");
        break;
    }
    await this.scheduleNextAlarm();
  }

  private async sendPanelSnapshot(webSocket: WebSocket, isMaster: boolean): Promise<void> {
    const state = (await this.ctx.storage.get<SessionPanelsState>(PANELS_STATE_KEY)) ?? EMPTY_SESSION_PANELS;
    this.send(webSocket, { type: "session.panels.snapshot", state: projectSessionPanels(state, isMaster) });
  }

  private async handlePanelOperation(
    webSocket: WebSocket,
    isMaster: boolean,
    operation: SessionPanelOperation,
  ): Promise<void> {
    const previous = (await this.ctx.storage.get<SessionPanelsState>(PANELS_STATE_KEY)) ?? EMPTY_SESSION_PANELS;
    const next = applySessionPanelOperation(previous, operation, isMaster);
    if (!next) {
      this.sendError(webSocket, "SESSION_PANEL_FORBIDDEN", "Painel inexistente, operação inválida ou sem permissão.");
      return;
    }
    await this.ctx.storage.put(PANELS_STATE_KEY, next);
    // Send individual role projections. Never put private HTML/storage on the public socket.
    for (const socket of this.ctx.getWebSockets()) {
      const recipient = this.getConnection(socket);
      if (!recipient) continue;
      this.send(socket, {
        type: "session.panels.snapshot",
        state: projectSessionPanels(next, recipient.role === "MASTER"),
      });
    }
  }

  async webSocketClose(): Promise<void> {
    this.broadcastPresence();
    await this.scheduleNextAlarm();
  }

  async webSocketError(webSocket: WebSocket): Promise<void> {
    try { webSocket.close(1011, "WebSocket error"); }
    finally {
      this.broadcastPresence();
      await this.scheduleNextAlarm();
    }
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    for (const webSocket of this.ctx.getWebSockets()) {
      const connection = this.getConnection(webSocket);
      if (!connection) {
        webSocket.close(1011, "Missing connection attachment");
        continue;
      }
      if (now - connection.lastHeartbeatAt >= CONNECTION_TIMEOUT_MS) {
        webSocket.close(CLOSE_CODE_TIMEOUT, "Session heartbeat timeout");
      }
    }
    this.broadcastPresence(now);
    await this.scheduleNextAlarm(now);
  }

  protected async sendCompanionsSnapshot(webSocket: WebSocket): Promise<void> {
    const connection = this.getConnection(webSocket);
    if (!connection) return;
    const [config, saved] = await Promise.all([
      readRuntimeConfig(this.ctx.storage),
      this.ctx.storage.get<Record<string, CompanionState>>(COMPANIONS_STATE_KEY),
    ]);
    const states = { ...saved };
    let reconciled = false;
    for (const creature of config?.config.creatureCompendium ?? []) {
      if (!states[creature.id]) continue;
      const next = reconcileCompanionState(creature, states[creature.id]);
      if (next !== states[creature.id]) { states[creature.id] = next; reconciled = true; }
    }
    if (reconciled) await this.ctx.storage.put(COMPANIONS_STATE_KEY, states);
    const companions = (config?.config.creatureCompendium ?? [])
      .filter(creature => hasPersistentCompanionState(creature) && canControlCompanion(creature, connection.role, connection.userId))
      .map(creature => reconcileCompanionState(creature, states[creature.id]));
    this.send(webSocket, { type: "session.companions.snapshot", companions });
  }

  private broadcastCompanionState(companion: CompanionState, creature: CompendiumCreature): void {
    for (const socket of this.ctx.getWebSockets()) {
      const connection = this.getConnection(socket);
      if (!connection || !canControlCompanion(creature, connection.role, connection.userId)) continue;
      this.send(socket, { type: "session.companions.updated", companion });
    }
  }

  private async persistCompanionResources(creature: CompendiumCreature, entry: InitiativeEntry): Promise<void> {
    if (!hasPersistentCompanionState(creature)) return;
    const stored = (await this.ctx.storage.get<Record<string, CompanionState>>(COMPANIONS_STATE_KEY)) ?? {};
    const previous = reconcileCompanionState(creature, stored[creature.id]);
    const featureUses = Object.fromEntries(Object.entries(entry.creatureFeatureResources ?? {})
      .map(([id, resource]) => [id, resource.used]));
    const spellSlots = Object.fromEntries(Object.entries(entry.creatureSpellResources?.slots ?? {})
      .map(([level, resource]) => [level, resource?.current ?? 0]));
    const spellPerDay = Object.fromEntries(Object.entries(entry.creatureSpellResources?.perDay ?? {})
      .map(([index, resource]) => [index, resource?.used ?? 0]));
    const next: CompanionState = {
      ...previous, featureUses: { ...previous.featureUses, ...featureUses },
      spellSlots: { ...previous.spellSlots, ...spellSlots },
      spellPerDay: { ...previous.spellPerDay, ...spellPerDay },
      revision: previous.revision + 1,
    };
    stored[creature.id] = next;
    await this.ctx.storage.put(COMPANIONS_STATE_KEY, stored);
    this.broadcastCompanionState(next, creature);
  }

  private async handleCompanionOperation(
    webSocket: WebSocket,
    connection: SessionConnection,
    operation: CompanionOperation,
  ): Promise<void> {
    const config = await readRuntimeConfig(this.ctx.storage);
    const creature = config?.config.creatureCompendium.find(item => item.id === operation.creatureId);
    if (!creature || !hasPersistentCompanionState(creature)) {
      this.sendError(webSocket, "COMPANION_NOT_FOUND", "Este acompanhante não está disponível na sessão.");
      return;
    }
    if (!canControlCompanion(creature, connection.role, connection.userId)) {
      this.sendError(webSocket, "COMPANION_ACCESS_DENIED", "Você não controla este acompanhante.");
      return;
    }
    const states = (await this.ctx.storage.get<Record<string, CompanionState>>(COMPANIONS_STATE_KEY)) ?? {};
    const current = reconcileCompanionState(creature, states[creature.id]);
    let next: CompanionState = { ...current, revision: current.revision + 1 };
    if (operation.type === "hp") {
      const amount = operation.amount;
      if (operation.mode === "set") {
        next = { ...next, currentHp: Math.min(current.maxHp, amount) };
      } else if (operation.mode === "heal") {
        next = { ...next, currentHp: Math.min(current.maxHp, current.currentHp + amount) };
      } else if (operation.mode === "temporary") {
        next = { ...next, temporaryHp: Math.max(current.temporaryHp, amount) };
      } else {
        const applied = resolveDamage(amount, operation.damageType, creature.damageAffinities).applied;
        const hp = applyHitPointDamage({ current: current.currentHp, temporary: current.temporaryHp }, applied);
        next = { ...next, currentHp: hp.current, temporaryHp: hp.temporary };
      }
    } else if (operation.type === "feature") {
      const feature = allCreatureFeatures(creature).find(entry => entry.id === operation.featureId);
      if (!feature?.usage) {
        this.sendError(webSocket, "COMPANION_FEATURE_INVALID", "Habilidade sem contador de usos.");
        return;
      }
      const max = Math.max(0, feature.usage.max);
      const used = current.featureUses[feature.id] ?? 0;
      const updated = used - operation.delta;
      if (updated < 0 || updated > max) {
        this.sendError(webSocket, "COMPANION_FEATURE_LIMIT", "Limite de usos da habilidade atingido.");
        return;
      }
      next = { ...next, featureUses: { ...current.featureUses, [feature.id]: updated } };
    } else {
      const maximum = creature.spellcasting?.slots[operation.level as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9] ?? 0;
      const available = current.spellSlots[String(operation.level)] ?? maximum;
      const updated = available + operation.delta;
      if (updated < 0 || updated > maximum) {
        this.sendError(webSocket, "COMPANION_SLOT_LIMIT", "Espaços de magia insuficientes.");
        return;
      }
      next = { ...next, spellSlots: { ...current.spellSlots, [String(operation.level)]: updated } };
    }
    states[creature.id] = next;
    const initiativeState = await this.ctx.storage.get<SessionInitiativeState>("initiative-state");
    if (initiativeState?.initialized) {
      const initiative = normalizeInitiativeSession(initiativeState.session as Partial<InitiativeSession>);
      if (initiative.entries.some(entry => entry.sourceId === `compendium:${creature.id}`)) {
        const entries = initiative.entries.map(entry => {
          if (entry.sourceId !== `compendium:${creature.id}`) return entry;
          return {
            ...entry,
            currentHp: next.currentHp,
            maxHp: next.maxHp,
            temporaryHp: next.temporaryHp,
            creatureFeatureResources: Object.fromEntries(allCreatureFeatures(creature)
              .filter(feature => feature.usage)
              .map(feature => [feature.id, { used: next.featureUses[feature.id] ?? 0, max: feature.usage!.max }])),
            creatureSpellResources: {
              ...entry.creatureSpellResources,
              slots: Object.fromEntries(Object.entries(creature.spellcasting?.slots ?? {})
                .map(([level, max]) => [level, { current: next.spellSlots[level] ?? max ?? 0, max: max ?? 0 }])),
              perDay: entry.creatureSpellResources?.perDay ?? {},
            },
          };
        });
        const updated = { ...initiativeState,
          session: { ...initiative, entries, updatedAt: Date.now() } as unknown as Record<string, unknown>,
          revision: initiativeState.revision + 1 };
        await this.ctx.storage.put("initiative-state", updated);
        broadcastVisibilityFiltered(this.ctx.getWebSockets(), { type: "session.initiative.updated", state: updated });
      }
    }
    await this.ctx.storage.put(COMPANIONS_STATE_KEY, states);
    this.broadcastCompanionState(next, creature);
  }

  private async handleCreatureRoll(
    webSocket: WebSocket,
    connection: SessionConnection,
    request: SessionCreatureRollRequest,
  ): Promise<void> {
    const [runtimeConfig, initiativeState] = await Promise.all([
      readRuntimeConfig(this.ctx.storage),
      this.ctx.storage.get<SessionInitiativeState>("initiative-state"),
    ]);
    const creature = runtimeConfig?.config.creatureCompendium.find(
      (candidate) => candidate.id === request.creatureId,
    );
    if (!creature) {
      this.sendError(webSocket, "CREATURE_NOT_FOUND", "The requested creature is not available in the authoritative compendium.");
      return;
    }
    if (
      !canControlCompanion(creature, connection.role, connection.userId)
    ) {
      this.sendError(
        webSocket,
        "CREATURE_ACCESS_DENIED",
        "You cannot roll a creature controlled by another player.",
      );
      return;
    }

    let entry: InitiativeEntry | undefined;
    if (request.initiativeEntryId) {
      const initiative = initiativeState?.session
        ? normalizeInitiativeSession(
            initiativeState.session as Partial<InitiativeSession>,
          )
        : undefined;
      entry = initiative?.entries.find(
        (candidate) => candidate.id === request.initiativeEntryId,
      );
      if (!entry || entry.sourceId !== `compendium:${creature.id}`) {
        this.sendError(webSocket, "CREATURE_ENTRY_NOT_FOUND", "The requested initiative combatant does not match this creature.");
        return;
      }
    }

    if (!entry && !request.initiativeEntryId && hasPersistentCompanionState(creature)) {
      const saved = (await this.ctx.storage.get<Record<string, CompanionState>>(COMPANIONS_STATE_KEY)) ?? {};
      const state = reconcileCompanionState(creature, saved[creature.id]);
      entry = createInitiativeEntry({
        sourceId: `compendium:${creature.id}`,
        sourceType: "monster", name: creature.name,
        initiative: 0, initiativeBonus: creature.initiativeBonus,
        side: "ally", armorClass: creature.armorClass, currentHp: state.currentHp,
        maxHp: state.maxHp, temporaryHp: state.temporaryHp,
        creatureFeatureResources: Object.fromEntries(allCreatureFeatures(creature)
          .filter(feature => feature.usage)
          .map(feature => [feature.id, { used: state.featureUses[feature.id] ?? 0, max: feature.usage!.max }])),
        creatureSpellResources: {
          slots: Object.fromEntries(Object.entries(creature.spellcasting?.slots ?? {})
            .map(([level, max]) => [level, { current: state.spellSlots[level] ?? max ?? 0, max: max ?? 0 }])),
          perDay: Object.fromEntries((creature.spellcasting?.spells ?? [])
            .filter(spell => spell.usage.type === "perDay")
            .map(spell => [spell.spellIndex, {
              used: state.spellPerDay?.[spell.spellIndex] ?? 0,
              max: spell.usage.type === "perDay" ? spell.usage.uses : 0,
            }])),
        },
      });
    }

    if (request.source.type === "spell") {
      const spellSource = request.source;
      if ((spellSource.counterspelled || spellSource.hiddenResolution || spellSource.preResolvedResult) && connection.role !== "MASTER") {
        this.sendError(webSocket, "COUNTERSPELL_INTERNAL_ONLY", "A anulação de magias é controlada pelo servidor.");
        return;
      }
      const hiddenPending = (await this.ctx.storage.get<HiddenSpellCommitment[]>(HIDDEN_SPELL_STATE_KEY)) ?? [];
      if (!spellSource.hiddenResolution && hiddenPending.some(item =>
        item.actor.kind === "creature"
        && item.actor.creatureId === request.creatureId
        && item.actor.initiativeEntryId === request.initiativeEntryId
        && !item.revealedAt)) {
        this.sendError(webSocket, "HIDDEN_SPELL_PENDING", "Resolva e revele a conjuração oculta antes de conjurar novamente.");
        return;
      }
      const counterspelled = spellSource.counterspelled === true;
      const hiddenResolution = spellSource.hiddenResolution === true;
      const spellcasting = creature.spellcasting;
      if (!spellcasting) {
        this.sendError(webSocket, "CREATURE_SPELLCASTING_UNAVAILABLE", "This creature does not have spellcasting configured.");
        return;
      }

      const configuredSpell = spellcasting.spells.find(
        (candidate) => candidate.spellIndex === spellSource.spellIndex,
      );
      const spell = findRuntimeSpell(runtimeConfig, request.source.spellIndex);
      if (!configuredSpell || !spell) {
        this.sendError(webSocket, "CREATURE_SPELL_NOT_FOUND", "The requested spell is not available to this creature.");
        return;
      }

      const castLevel = request.source.castLevel;
      if (
        castLevel < spell.slotLevel ||
        castLevel > 9 ||
        (spell.slotLevel === 0 && castLevel !== 0)
      ) {
        this.sendError(webSocket, "CREATURE_SPELL_LEVEL_INVALID", "The selected cast level is invalid for this creature spell.");
        return;
      }

      if (
        configuredSpell.usage.type !== "slots" &&
        castLevel !== (configuredSpell.castLevel ?? spell.slotLevel)
      ) {
        this.sendError(webSocket, "CREATURE_SPELL_LEVEL_FIXED", "This creature casts the spell at a fixed level.");
        return;
      }

      const announcing = request.source.intent === "announce";
      // A master may preview spell dice straight from the creature catalog,
      // even before adding it to initiative. These previews deliberately do
      // not spend any spell slots or daily uses; only combatants and owned
      // companions have a persistent resource pool to spend.
      if (!announcing && !entry && connection.role !== "MASTER") {
        this.sendError(webSocket, "CREATURE_ENTRY_REQUIRED", "Creature spell resources require an initiative combatant or a controlled companion.");
        return;
      }

      if (!announcing && entry) {
        const availability = validateCreatureSpellResource(
          creature,
          configuredSpell,
          spell.slotLevel,
          castLevel,
          entry,
        );
        if (!availability.ok) {
          this.sendError(webSocket, availability.code, availability.message);
          return;
        }
      }

      let actionResult: SessionActionRollResult | undefined;
      if (!counterspelled) try {
        actionResult = spellSource.preResolvedResult
          ? spellSource.preResolvedResult as unknown as SessionActionRollResult
          : resolveCreatureSpellCastAction({
          requestId: request.requestId,
          actorId: connection.userId,
          creature,
          entry,
          spell,
          castLevel,
          mode: request.mode,
          visibility: request.visibility,
          rollDice:
            !announcing && isDigitalDiceRollingEnabled(runtimeConfig),
        });
        if (!spellSource.preResolvedResult) applyCriticalDamageRule(actionResult, runtimeConfig?.config.criticalDamage);
      } catch (error) {
        this.sendError(
          webSocket,
          "CREATURE_SPELL_RESOLUTION_INVALID",
          error instanceof Error
            ? error.message
            : "The creature spell could not be resolved.",
        );
        return;
      }

      if (hiddenResolution) {
        const entries = (await this.ctx.storage.get<HiddenSpellCommitment[]>(HIDDEN_SPELL_STATE_KEY)) ?? [];
        const commitment = entries.find(item => item.id === request.requestId && item.resolvedAt && !item.revealedAt);
        if (!commitment) {
          this.sendError(webSocket, "HIDDEN_SPELL_NOT_PENDING", "Conjuração oculta não encontrada.");
          return;
        }
        if (actionResult) commitment.privateResult = actionResult as unknown as Record<string, unknown>;
        await this.ctx.storage.put(HIDDEN_SPELL_STATE_KEY, entries);
        return;
      }

      if (!announcing && entry && initiativeState?.initialized) {
        const currentInitiative = normalizeInitiativeSession(
          initiativeState.session as Partial<InitiativeSession>,
        );
        let nextInitiative = consumeCreatureSpellResource(
          currentInitiative,
          entry.id,
          creature,
          configuredSpell,
          castLevel,
          spell.displayName || spell.name,
          spell.concentration && !counterspelled,
          spell.index,
        );

        if (nextInitiative !== currentInitiative) {
          const nextState: SessionInitiativeState = {
            initialized: true,
            revision: (initiativeState.revision ?? 0) + 1,
            session: nextInitiative,
          };
          await this.ctx.storage.put("initiative-state", nextState);
          broadcastVisibilityFiltered(this.ctx.getWebSockets(), {
            type: "session.initiative.updated",
            state: nextState,
          });
          const updatedEntry = nextInitiative.entries.find(candidate => candidate.id === entry.id);
          if (updatedEntry) await this.persistCompanionResources(creature, updatedEntry);
        }
      } else if (!announcing && entry && hasPersistentCompanionState(creature)) {
        const virtual = { ...createInitiativeSession(), entries: [entry] };
        const updated = consumeCreatureSpellResource(
          virtual, entry.id, creature, configuredSpell, castLevel,
          hiddenResolution ? "Magia oculta" : (spell.displayName || spell.name), spell.concentration && !counterspelled, hiddenResolution ? "hidden-" + request.requestId : spell.index,
        ).entries[0];
        if (updated) await this.persistCompanionResources(creature, updated);
      }

      if (actionResult) await broadcastRollResult(this.ctx.storage, this.activeSockets(), { type: "session.action.result", result: actionResult });
      return;
    }

    const feature = request.source.type === "feature"
      ? findCreatureFeature(creature, request.source.featureId)?.feature
      : undefined;
    const spendsFeatureUse = Boolean(feature?.usage && request.source.type === "feature"
      && request.source.intent !== "announce");
    if (spendsFeatureUse && feature?.usage) {
      if (!entry) {
        this.sendError(webSocket, "CREATURE_ENTRY_REQUIRED", "Limited creature actions require an initiative combatant.");
        return;
      }
      const max = Math.max(1, Math.min(1000, feature.usage.max));
      const used = entry.creatureFeatureResources?.[feature.id]?.used ?? 0;
      if (used >= max) {
        this.sendError(webSocket, "CREATURE_FEATURE_USES_EXHAUSTED", "No uses of this creature feature remain.");
        return;
      }
    }

    const resolution = resolveServerCreatureRoll(
      request,
      connection.userId,
      creature,
      entry,
      isDigitalDiceRollingEnabled(runtimeConfig),
    );
    if (!resolution.ok) {
      this.sendError(webSocket, resolution.code, resolution.message);
      return;
    }

    try {
      if (resolution.resultType === "action") applyCriticalDamageRule(resolution.result, runtimeConfig?.config.criticalDamage);
    } catch (error) {
      this.sendError(webSocket, "CRITICAL_FORMULA_INVALID", error instanceof Error ? error.message : "Não foi possível resolver o crítico.");
      return;
    }

    if (spendsFeatureUse && entry && initiativeState?.initialized && feature?.usage) {
      const current = normalizeInitiativeSession(initiativeState.session as Partial<InitiativeSession>);
      let next = updateInitiativeEntry(current, entry.id, target => {
        const resources = { ...(target.creatureFeatureResources ?? {}) };
        const used = resources[feature.id]?.used ?? 0;
        resources[feature.id] = {
          max: feature.usage!.max,
          used: Math.min(feature.usage!.max, used + 1),
        };
        return { ...target, creatureFeatureResources: resources };
      });
      next = synchronizeSharedCombatantState(next, entry.id);
      const updatedState: SessionInitiativeState = {
        initialized: true,
        revision: (initiativeState.revision ?? 0) + 1,
        session: next,
      };
      await this.ctx.storage.put("initiative-state", updatedState);
      broadcastVisibilityFiltered(this.ctx.getWebSockets(), {
        type: "session.initiative.updated",
        state: updatedState,
      });
      const updatedEntry = next.entries.find(candidate => candidate.id === entry.id);
      if (updatedEntry) await this.persistCompanionResources(creature, updatedEntry);
    } else if (spendsFeatureUse && entry && feature?.usage && hasPersistentCompanionState(creature)) {
      const existingUsed = entry.creatureFeatureResources?.[feature.id]?.used ?? 0;
      const updated = {
        ...entry,
        creatureFeatureResources: {
          ...(entry.creatureFeatureResources ?? {}),
          [feature.id]: { max: feature.usage.max, used: existingUsed + 1 },
        },
      };
      await this.persistCompanionResources(creature, updated);
    }

    if (resolution.resultType === "action" && connection.role === "MASTER"
      && request.source.type === "feature" && request.source.intent !== "announce"
      && request.hideDescription) {
      resolution.result.descriptionVisibility = "master";
    }

    await broadcastRollResult(this.ctx.storage, this.activeSockets(),
      resolution.resultType === "action"
        ? { type: "session.action.result", result: resolution.result }
        : { type: "session.dice.result", result: resolution.result },
    );
  }

  private async handleActionRoll(
    webSocket: WebSocket,
    connection: SessionConnection,
    request: SessionActionRollRequest,
  ): Promise<void> {
    const characterId = request.characterId;
    if (!characterId) {
      this.sendError(webSocket, "CHARACTER_REQUIRED", "This roll requires an authoritative character.");
      return;
    }

    const [hpState, abilities, conditionsState, runtimeConfig] = await Promise.all([
      this.readHpState(),
      this.ctx.storage.get<Record<string, SessionAbilityState>>(ABILITIES_STATE_KEY).then((value) => value ?? {}),
      this.readConditionsState(),
      readRuntimeConfig(this.ctx.storage),
    ]);
    const hp = hpState[characterId];
    const ability = abilities[characterId];
    const conditions = conditionsState[characterId];

    if (!hp || !ability?.initialized || !conditions?.initialized) {
      this.sendError(webSocket, "CHARACTER_NOT_INITIALIZED", "Authoritative character state has not been initialized.");
      return;
    }
    if (connection.role !== "MASTER" && hp.ownerUserId !== connection.userId) {
      this.sendError(webSocket, "CHARACTER_ACCESS_DENIED", "You cannot roll for this character.");
      return;
    }

    let character: CharacterTemplate;
    try {
      character = hydrateCharacterForRest(ability, hp, conditions, runtimeConfig);
    } catch {
      this.sendError(webSocket, "CHARACTER_STATE_INVALID", "The authoritative character snapshot is invalid.");
      return;
    }

    let resolved: ActionResolution;
    try {
      resolved = resolveServerActionRoll(request, connection.userId, character, isDigitalDiceRollingEnabled(runtimeConfig), runtimeConfig?.config.criticalDamage);
      if (resolved.ok && !(request.source.type === "macro" && request.source.macro.version === 2)) applyCriticalDamageRule(resolved.result, runtimeConfig?.config.criticalDamage);
    } catch {
      this.sendError(webSocket, "ACTION_ROLL_RESOLUTION_FAILED", "The authoritative action roll could not be resolved.");
      return;
    }
    if (!resolved.ok) {
      this.sendError(webSocket, resolved.code, resolved.message);
      return;
    }

    if (request.source.type === "weapon" && resolved.result.attack) {
      const ammunition = await spendWeaponAmmunition(this.ctx.storage, this.activeSockets(), connection, {
        characterId, weaponId: request.source.weaponId, quantity: 1,
        roll: { type: "session.action.result", result: resolved.result },
      });
      if (!ammunition.ok) { this.sendError(webSocket, ammunition.code, ammunition.message); return; }
      if (ammunition.roll?.type === "session.action.result") resolved.result = ammunition.roll.result;
    }

    if (request.source.type === "ability" && isDigitalDiceRollingEnabled(runtimeConfig)) {
      const abilityId = request.source.abilityId;
      const rolledAbility = [
        ...(character.getCharacterAbilities() ?? []),
        ...(character.get("sheet").race.naturalAbilities ?? []),
        ...getEquippedItems(character).flatMap(item => item.abilities ?? []),
        ...getCharacterConditions(character).flatMap(condition => condition.grantedAbilities ?? []),
      ].find(candidate => candidate.id === abilityId || candidate.originalAbilityId === abilityId);
      const targeting = rolledAbility?.targeting;
      const targets = validateAbilityTargets(targeting, request.targetRefs, characterId);
      if (targets === null) {
        this.sendError(webSocket, "ACTION_TARGETS_INVALID", "Os alvos não correspondem à configuração da habilidade.");
        return;
      }
      if (targets.length && rolledAbility?.roll?.damage?.length && resolved.result.damages?.length) {
        const combat = await this.ctx.storage.get<SessionInitiativeState>("initiative-state");
        const savedCompanions = (await this.ctx.storage.get<Record<string, CompanionState>>(COMPANIONS_STATE_KEY)) ?? {};
        const initiative = combat?.initialized ? normalizeInitiativeSession(combat.session as Partial<InitiativeSession>) : undefined;
        const affinities: MutableHpTargets["affinities"] = {};
        const hydratedCharacters = new Map<string, CharacterTemplate>();
        for (const id of new Set(targets.filter(ref => ref.startsWith("character:")).map(ref => ref.slice("character:".length)))) {
          const sheet = abilities[id], targetHp = hpState[id], targetConditions = conditionsState[id];
          if (!targetHp || !sheet?.initialized || !targetConditions?.initialized) continue;
          try {
            const target = hydrateCharacterForRest(sheet, targetHp, targetConditions, runtimeConfig);
            hydratedCharacters.set(id, target);
            affinities[id] = getEffectiveDamageAffinities(target);
          } catch { affinities[id] = []; }
        }
        const validRefs = targets.every(ref => {
          const colon = ref.indexOf(":");
          const [kind, id] = [ref.slice(0, colon), ref.slice(colon + 1)];
          if (kind === "character") return Boolean(hpState[id]) &&
            (connection.role === "MASTER" || hpState[id].ownerUserId === connection.userId || connection.visibleCharacterIds?.includes(id));
          if (kind === "companion") return Boolean(runtimeConfig?.config.creatureCompendium.some(creature => creature.id === id && hasPersistentCompanionState(creature)));
          if (kind === "initiative") {
            const entry = initiative?.entries.find(entry => entry.id === id);
            return Boolean(entry && (connection.role === "MASTER" || !entry.hidden));
          }
          return false;
        });
        if (!areSelectedTargetsDistinct(targets, combat, runtimeConfig?.config.creatureCompendium ?? [])) {
          this.sendError(webSocket, "ACTION_TARGETS_DUPLICATE", "A mesma criatura foi selecionada mais de uma vez.");
          return;
        }
        if (!validRefs) {
          this.sendError(webSocket, "ACTION_TARGETS_UNAVAILABLE", "Um alvo não está disponível para esta operação.");
          return;
        }
        const targetsState: MutableHpTargets = {
          hp: hpState, companions: savedCompanions, initiative: combat,
          creatures: runtimeConfig?.config.creatureCompendium ?? [],
          affinities, changedCharacters: new Set(), changedCompanions: new Set(), initiativeChanged: false,
        };
        for (const ref of targets) {
          const colon = ref.indexOf(":");
          const [kind, id] = [ref.slice(0,colon),ref.slice(colon+1)];
          const entry = kind === "initiative" ? initiative?.entries.find(entry => entry.id === id) : undefined;
          const targetCharacter = kind === "character" ? hydratedCharacters.get(id)
            : entry?.sourceType === "character" && entry.sourceId ? hydratedCharacters.get(entry.sourceId) : undefined;
          const targetCreature = kind === "companion"
            ? runtimeConfig?.config.creatureCompendium.find(creature => creature.id === id)
            : entry?.sourceId?.startsWith("compendium:")
              ? runtimeConfig?.config.creatureCompendium.find(creature => creature.id === entry.sourceId!.slice("compendium:".length))
              : undefined;
          const ac = entry?.armorClass ?? targetCharacter?.getEffectiveArmorClass() ?? targetCreature?.armorClass;
          const attack = resolved.result.attack;
          if (attack && ac !== undefined && attack.natural !== 20 &&
            (attack.natural === 1 || attack.total < ac)) {
            resolved.result.details = [...(resolved.result.details ?? []), `Errou ${entry?.name ?? targetCreature?.name ?? targetCharacter?.get("name") ?? id} (CA ${ac})`];
            continue;
          }
          let saveFactor = 1;
          if (resolved.result.save) {
            const attribute = resolved.result.save.attribute;
            const saveBonus = targetCharacter?.getSavingThrowBonus(attribute)
              ?? (targetCreature ? getCreatureEffectiveSaveBonus(targetCreature, attribute, entry?.conditions ?? [], entry) : undefined);
            if (saveBonus === undefined) {
              this.sendError(webSocket, "TARGET_SAVE_UNAVAILABLE", "Não foi possível determinar a resistência de um alvo.");
              return;
            }
            const save = rollActionD20(targetCharacter?.getExhaustionRollMode("save", "normal") ?? "normal", saveBonus);
            const success = save.total >= resolved.result.save.dc;
            saveFactor = success ? resolved.result.save.onSuccess === "full" ? 1
              : resolved.result.save.onSuccess === "half" ? 0.5 : 0 : 1;
            resolved.result.details = [...(resolved.result.details ?? []),
              `${entry?.name ?? targetCreature?.name ?? targetCharacter?.get("name") ?? id}: resistência ${save.total} vs CD ${resolved.result.save.dc} (${success ? "sucesso" : "falha"})`];
          }
          for (const damage of resolved.result.damages) {
            const effect = {
              kind: damage.damageType === "healing" ? "heal" as const : "damage" as const,
              damageType: damage.damageType === "healing" ? undefined : damage.damageType as import("../../../../web/src/models/combat/Damage").DamageType | undefined,
              magical: damage.magical,
              ignoreResistance: damage.ignoreResistance,
            };
            if (!applyHpToReferences(targetsState, [ref], effect, Math.floor(Math.max(0, damage.total) * saveFactor))) {
              this.sendError(webSocket, "ACTION_TARGETS_INVALID", "Não foi possível aplicar a rolagem ao alvo.");
              return;
            }
          }
        }
        const writes: Record<string, unknown> = {};
        if (targetsState.changedCharacters.size) writes[HP_STATE_KEY] = hpState;
        if (targetsState.changedCompanions.size) writes[COMPANIONS_STATE_KEY] = savedCompanions;
        if (targetsState.initiativeChanged && targetsState.initiative) writes["initiative-state"] = targetsState.initiative;
        if (Object.keys(writes).length) await this.ctx.storage.put(writes);
        for (const id of targetsState.changedCharacters) this.broadcast({ type: "session.hp.updated", character: hpState[id] });
        if (targetsState.initiativeChanged && targetsState.initiative) {
          broadcastVisibilityFiltered(this.ctx.getWebSockets(), { type: "session.initiative.updated", state: targetsState.initiative });
        }
        for (const id of targetsState.changedCompanions) {
          const creature = runtimeConfig?.config.creatureCompendium.find(creature => creature.id === id);
          if (creature && hasPersistentCompanionState(creature)) this.broadcastCompanionState(savedCompanions[id], creature);
        }
      }
    }
    await broadcastRollResult(this.ctx.storage, this.activeSockets(), { type: "session.action.result", result: resolved.result });
  }

  private async handleDiceRoll(
    webSocket: WebSocket,
    connection: SessionConnection,
    request: SessionDiceRollRequest,
  ): Promise<void> {
    const runtimeConfig = await readRuntimeConfig(this.ctx.storage);
    if (!isDigitalDiceRollingEnabled(runtimeConfig)) {
      this.sendError(
        webSocket,
        "DIGITAL_DICE_DISABLED",
        "Digital dice rolling is disabled for this session.",
      );
      return;
    }

    if (request.source.type === "manual") {
      const attribution = await this.resolveManualRollAttribution(
        webSocket,
        connection,
        request,
      );
      if (!attribution) return;

      let resolved: DiceResolution;
      try {
        resolved = resolveServerManualDiceRoll(
          request,
          connection.userId,
          attribution,
        );
      } catch {
        this.sendError(webSocket, "ROLL_RESOLUTION_FAILED", "The authoritative manual roll could not be resolved.");
        return;
      }
      if (!resolved.ok) {
        this.sendError(webSocket, resolved.code, resolved.message);
        return;
      }

      await broadcastRollResult(this.ctx.storage, this.activeSockets(), { type: "session.dice.result", result: resolved.result });
      return;
    }

    const characterId = request.characterId;
    if (!characterId) {
      this.sendError(webSocket, "CHARACTER_REQUIRED", "This roll requires an authoritative character.");
      return;
    }

    const [hpState, abilities, conditionsState] = await Promise.all([
      this.readHpState(),
      this.ctx.storage.get<Record<string, SessionAbilityState>>(ABILITIES_STATE_KEY).then((value) => value ?? {}),
      this.readConditionsState(),
    ]);
    const hp = hpState[characterId];
    const ability = abilities[characterId];
    const conditions = conditionsState[characterId];

    if (!hp || !ability?.initialized || !conditions?.initialized) {
      this.sendError(webSocket, "CHARACTER_NOT_INITIALIZED", "Authoritative character state has not been initialized.");
      return;
    }
    if (connection.role !== "MASTER" && hp.ownerUserId !== connection.userId) {
      this.sendError(webSocket, "CHARACTER_ACCESS_DENIED", "You cannot roll for this character.");
      return;
    }

    let character: CharacterTemplate;
    try {
      character = hydrateCharacterForRest(ability, hp, conditions, runtimeConfig);
    } catch {
      this.sendError(webSocket, "CHARACTER_STATE_INVALID", "The authoritative character snapshot is invalid.");
      return;
    }

    let resolved: DiceResolution;
    try {
      resolved = resolveServerDiceRoll(
         request, connection.userId, character,
         request.source.type === "initiative" ? getAuthoritativeInitiativeBonus(character, runtimeConfig) : undefined,
       );
    } catch {
      this.sendError(webSocket, "ROLL_RESOLUTION_FAILED", "The authoritative roll could not be resolved.");
      return;
    }
    if (!resolved.ok) {
      this.sendError(webSocket, resolved.code, resolved.message);
      return;
    }

    if (request.source.type === "weapon-attack") {
      const ammunition = await spendWeaponAmmunition(this.ctx.storage, this.activeSockets(), connection, {
        characterId, weaponId: request.source.weaponId, quantity: 1,
        roll: { type: "session.dice.result", result: resolved.result },
      });
      if (!ammunition.ok) { this.sendError(webSocket, ammunition.code, ammunition.message); return; }
      if (ammunition.roll?.type === "session.dice.result") resolved.result = ammunition.roll.result;
    }

    // A successful character-sheet initiative roll is also its combat roster
    // registration. Use the authoritative total; do not roll again on clients.
    if (request.source.type === "initiative" && resolved.result.kind === "initiative") {
      try {
        const hidden = await this.registerRolledCharacterInitiative(
          request, resolved.result, character, abilities, hpState, conditionsState,
        );
        if (hidden) resolved.result.visibility = "roller-master";
      } catch (error) {
        this.sendError(
          webSocket,
          "INITIATIVE_ROLL_SYNC_FAILED",
          error instanceof Error ? error.message : "Unable to register the initiative roll.",
        );
        return;
      }
    }

    await broadcastRollResult(this.ctx.storage, this.activeSockets(), { type: "session.dice.result", result: resolved.result });
  }

  private async registerRolledCharacterInitiative(
    request: SessionDiceRollRequest,
    result: SessionDiceRollResult,
    character: CharacterTemplate,
    abilities: Record<string, SessionAbilityState>,
    hp: Record<string, SessionHpState>,
    conditions: Record<string, SessionConditionsState>,
  ): Promise<boolean> {
    const characterId = request.characterId;
    if (!characterId || result.kind !== "initiative") return false;

    const transaction = await this.ctx.storage.transaction(async (storage) => {
      const previous = await storage.get<SessionInitiativeState>("initiative-state");
      const initialized = previous?.initialized === true;
      const current = initialized
        ? normalizeInitiativeSession(previous.session as Partial<InitiativeSession>)
        : createInitiativeSession("Combate da sessão");
      const existing = current.entries.find((entry) => entry.sourceId === characterId);
      const characterName = character.get("name");
      const characterType = character.get("sheet").type;
      const sourceType = characterType === "pc" ? "character"
        : characterType === "npc" ? "npc" : "monster";
      const side = characterType === "pc" ? "ally"
        : characterType === "npc" ? "neutral" : "enemy";

      // Updating an existing participant preserves its ID, conditions, HP,
      // active turn, and all master edits. Re-rolling never creates a duplicate.
      const updated = existing
        ? updateInitiativeEntry(current, existing.id, (entry) => ({
            ...entry,
            initiative: result.total,
            initiativeBonus: result.modifier,
            hidden: entry.hidden || request.visibility === "roller-master",
          }))
        : addInitiativeEntries(current, [{
            sourceId: characterId,
            sourceType,
            name: characterName,
            realName: characterName,
            basicName: characterName,
            revealRealName: true,
            imageUrl: character.get("profile").imageUrl,
            initiative: result.total,
            initiativeBonus: result.modifier,
            dexterity: character.getEffectiveAttribute("dex"),
            side,
            armorClass: getEffectiveArmorClassWithShield(character),
            currentHp: hp[characterId]?.current ?? character.get("sheet").HP.current,
            maxHp: character.getEffectiveMaxHp(),
            temporaryHp: hp[characterId]?.temporary ?? character.getEffectiveTemporaryHp(),
            hidden: request.visibility === "roller-master",
          }]);

      // Sorting before combat keeps the ribbon accurate. During combat the
      // current turn order remains stable even when an entry is re-rolled.
      const ordered = updated.started ? updated : sortInitiativeEntries(updated);
      const projected = projectInitiativeSessionFromCharacterState(
        ordered, { abilities, hp, conditions },
      ).session;
      const state: SessionInitiativeState = {
        initialized: true,
        revision: initialized ? (previous?.revision ?? 0) + 1 : 0,
        session: projected,
      };
      await storage.put("initiative-state", state);
      return { state, initialized, hidden: existing?.hidden === true || request.visibility === "roller-master" };
    });
    broadcastVisibilityFiltered(this.ctx.getWebSockets(), {
      type: transaction.initialized ? "session.initiative.updated" : "session.initiative.snapshot",
      state: transaction.state,
    });
    return transaction.hidden;
  }

  private async resolveManualRollAttribution(
    webSocket: WebSocket,
    connection: SessionConnection,
    request: SessionDiceRollRequest,
  ): Promise<{ characterId?: string; sourceName?: string } | null> {
    if (request.source.type !== "manual") return null;

    const initiativeEntryId = request.source.initiativeEntryId;
    if (initiativeEntryId) {
      if (connection.role !== "MASTER") {
        this.sendError(webSocket, "MASTER_REQUIRED", "Only the MASTER can attribute a manual roll to an initiative combatant.");
        return null;
      }

      const initiativeState = await this.ctx.storage.get<{
        initialized?: boolean;
        session?: Record<string, unknown>;
      }>("initiative-state");
      const initiative = initiativeState?.session
        ? normalizeInitiativeSession(
            initiativeState.session as Partial<InitiativeSession>,
          )
        : undefined;
      const entry = initiative?.entries.find(
        (candidate) => candidate.id === initiativeEntryId,
      );
      if (!entry) {
        this.sendError(webSocket, "INITIATIVE_ENTRY_NOT_FOUND", "The selected initiative combatant no longer exists.");
        return null;
      }

      return {
        sourceName: initiativeEntryDisplayName(entry, "player"),
      };
    }

    if (request.characterId) {
      const hp = (await this.readHpState())[request.characterId];
      if (!hp) {
        this.sendError(webSocket, "CHARACTER_NOT_INITIALIZED", "Authoritative character state has not been initialized.");
        return null;
      }
      if (connection.role !== "MASTER" && hp.ownerUserId !== connection.userId) {
        this.sendError(webSocket, "CHARACTER_ACCESS_DENIED", "You cannot roll for this character.");
        return null;
      }
      return { characterId: request.characterId };
    }

    if (connection.role !== "MASTER") {
      this.sendError(webSocket, "CHARACTER_REQUIRED", "Players must associate manual rolls with a character.");
      return null;
    }

    return {};
  }

  private async initializeHp(webSocket: WebSocket, connection: SessionConnection, seeds: SessionHpSeed[]): Promise<void> {
    if (connection.role !== "MASTER") {
      this.sendError(webSocket, "MASTER_REQUIRED", "Only the MASTER can initialize authoritative character state.");
      return;
    }

    const state = await this.readHpState();
    let changed = false;
    for (const seed of seeds) {
      const normalized = normalizeCharacterStateSeed(seed);
      const existing = state[seed.characterId];
      if (!existing) {
        state[seed.characterId] = { ...normalized, hitDiceInitialized: seed.hitDice !== undefined };
        changed = true;
        continue;
      }

      let next = existing;
      let entryChanged = false;
      if (existing.hitDiceInitialized !== true && seed.hitDice !== undefined) {
        const nextHitDice = { ...(existing.hitDice ?? {}) };
        for (const [side, pool] of Object.entries(normalized.hitDice)) {
          const typedSide = side as SessionDieSides;
          if (!pool || nextHitDice[typedSide]) continue;
          nextHitDice[typedSide] = pool;
        }
        next = { ...next, hitDice: nextHitDice, hitDiceInitialized: true };
        entryChanged = true;
      }
      if (existing.statsInitialized !== true && seed.stats !== undefined) {
        next = { ...next, stats: normalizeStatsSeed(seed.stats), statsInitialized: true };
        entryChanged = true;
      }
      if (existing.attributesInitialized !== true && seed.attributes !== undefined) {
        next = { ...next, attributes: normalizeAttributesSeed(seed.attributes), attributesInitialized: true };
        entryChanged = true;
      }
      if (existing.savingThrowsInitialized !== true && seed.savingThrows !== undefined) {
        next = { ...next, savingThrows: normalizeSavingThrowsSeed(seed.savingThrows), savingThrowsInitialized: true };
        entryChanged = true;
      }
      if (existing.skillsInitialized !== true && seed.skills !== undefined) {
        next = { ...next, skills: normalizeSkillsSeed(seed.skills), skillsInitialized: true };
        entryChanged = true;
      }
      if (entryChanged) {
        state[seed.characterId] = next;
        changed = true;
      }
    }

    if (changed) {
      await this.ctx.storage.put(HP_STATE_KEY, state);
      await this.broadcastHpSnapshot();
    } else {
      await this.sendHpSnapshot(webSocket);
    }
  }

  private async initializeConditions(webSocket: WebSocket, connection: SessionConnection, seeds: SessionConditionSeed[]): Promise<void> {
    if (connection.role !== "MASTER") {
      this.sendError(webSocket, "MASTER_REQUIRED", "Only the MASTER can initialize authoritative conditions.");
      return;
    }
    const state = await this.readConditionsState();
    let changed = false;
    for (const seed of seeds) {
      const existing = state[seed.characterId];
      if (existing?.initialized) continue;
      state[seed.characterId] = normalizeConditionsSeed(seed.characterId, seed.conditions);
      changed = true;
    }
    if (changed) {
      await this.ctx.storage.put(CONDITIONS_STATE_KEY, state);
      await this.broadcastConditionsSnapshot();
    } else {
      await this.sendConditionsSnapshot(webSocket);
    }
  }

  private async handleHpOperation(
    webSocket: WebSocket,
    connection: SessionConnection,
    operation: Parameters<typeof applyCharacterStateOperation>[1],
  ): Promise<void> {
    if (operation.type === "character.rest.short" || operation.type === "character.rest.long") {
      await this.handleRestOperation(webSocket, connection, operation);
      return;
    }

    const [state, conditionsState, abilities, runtimeConfig, log] = await Promise.all([
      this.readHpState(),
      this.readConditionsState(),
      this.ctx.storage.get<Record<string, SessionAbilityState>>(ABILITIES_STATE_KEY).then((value) => value ?? {}),
      readRuntimeConfig(this.ctx.storage),
      readSessionLog(this.ctx.storage),
    ]);
    if (operation.type === "character.stat.exhaustion.set"
      && operation.value > normalizeCampaignRestRules(runtimeConfig?.config.restRules).exhaustion.levels.length) {
      this.sendError(webSocket, "INVALID_EXHAUSTION", "Exhaustion exceeds this campaign’s configured maximum.");
      return;
    }
    let current = state[operation.characterId];
    if (!current) {
      this.sendError(webSocket, "HP_NOT_INITIALIZED", "Authoritative state for this character has not been initialized by the MASTER.");
      return;
    }

    const storedAbility = abilities[operation.characterId];
    const currentConditions = conditionsState[operation.characterId];
    if (storedAbility?.initialized && currentConditions?.initialized && runtimeConfig) {
      const character = hydrateCharacterForRest(storedAbility, current, currentConditions, runtimeConfig);
      const effectiveMax = character.getEffectiveMaxHp();
      current = { ...current, maxHpBonus: effectiveMax - getCurrentMaxHp(character), current: Math.min(current.current, effectiveMax) };
    }

    let effectiveOperation = operation;
    if (operation.type === "character.hp.damage") {
      const concentration = conditionsState[operation.characterId]?.conditions.find(isConcentrationCondition);
      effectiveOperation = {
        ...operation,
        requiresConcentrationCheck: Boolean(concentration),
        concentrationDc: concentration ? Math.max(10, Math.floor(operation.amount / 2)) : undefined,
        concentrationSource: concentration?.source || undefined,
      };
    }

    const result = applyCharacterStateOperation(current, effectiveOperation, connection);
    if (!result.ok) {
      this.sendError(webSocket, result.code, result.message);
      return;
    }

    const storedNext: StoredSessionHpState = {
      ...result.next,
      hitDiceInitialized: current.hitDiceInitialized ?? true,
    };
    state[operation.characterId] = storedNext;

    const event = operation.type === "character.hp.damage"
      ? "damageTaken"
      : operation.type === "character.hp.heal"
        ? "healingReceived"
        : null;
    if (operation.type === "character.stat.exhaustion.set" && storedAbility?.initialized && currentConditions?.initialized) {
      const character = hydrateCharacterForRest(storedAbility, storedNext, currentConditions, runtimeConfig);
      storedNext.maxHpBonus = character.getEffectiveMaxHp() - getCurrentMaxHp(character);
      storedNext.current = Math.min(storedNext.current, character.getEffectiveMaxHp());
    }
    let automationAbility: SessionAbilityState | null = null;
    let record = result.record as unknown as SessionLogRecord;

    if (operation.type === "character.skill.set" && storedAbility?.initialized) {
      const character = CharacterTemplate.fromJSON(storedAbility.character as Partial<CharacterTemplateProps>);
      const next = setManualSkillProficiency(character, operation.skill, operation.proficiency);
      automationAbility = { ...storedAbility, character: next.toJSON() as unknown as Record<string, unknown>, revision: storedAbility.revision + 1 };
      abilities[operation.characterId] = automationAbility;
      if (currentConditions?.initialized) {
        record = createSessionLogRecord({
          actorId: connection.userId,
          operation: result.record.operation as unknown as SessionLogRecord["operation"],
          reverseOperation: {
            type: "character.ability.restore",
            characterId: operation.characterId,
            snapshot: { ability: structuredClone(storedAbility), hp: structuredClone(current), conditions: structuredClone(currentConditions) },
          },
        });
      }
    }

    if (event && storedAbility?.initialized && currentConditions?.initialized && runtimeConfig) {
      try {
        const hydrated = hydrateCharacterForRest(storedAbility, storedNext, currentConditions, runtimeConfig);
        const definitions = runtimeDefinitionsForCharacter(
          hydrated,
          runtimeConfig,
          operation.characterId,
        );
        const automationResult = runCustomSystemAutomations(hydrated, definitions, event);
        if (automationResult.applied.length) {
          const nextCharacter = automationResult.character;
          automationAbility = {
            characterId: operation.characterId,
            character: nextCharacter.toJSON() as unknown as Record<string, unknown>,
            initialized: true,
            revision: storedAbility.revision + 1,
          };
          abilities[operation.characterId] = automationAbility;
          record = createSessionLogRecord({
            actorId: connection.userId,
            operation: result.record.operation as unknown as SessionLogRecord["operation"],
            reverseOperation: {
              type: "character.ability.restore",
              characterId: operation.characterId,
              snapshot: {
                ability: structuredClone(storedAbility),
                hp: structuredClone(current),
                conditions: structuredClone(currentConditions),
              },
            },
          });
        }
      } catch (error) {
        this.sendError(
          webSocket,
          "CUSTOM_AUTOMATION_REJECTED",
          error instanceof Error ? error.message : "A custom automation triggered by this HP operation failed.",
        );
        return;
      }
    }

    const writes: Record<string, unknown> = { [HP_STATE_KEY]: state };
    if (automationAbility) writes[ABILITIES_STATE_KEY] = abilities;
    await commitSessionMutation(this.ctx.storage, this.ctx.getWebSockets(), {
      writes,
      record,
      currentLog: log,
      maxRecords: MAX_CHARACTER_STATE_LOG_RECORDS,
    });
    this.broadcast({ type: "session.hp.updated", character: storedNext });
    if (automationAbility) {
      this.broadcastSessionRaw({ type: "session.abilities.updated", character: automationAbility });
    }
  }

  private async handleRestOperation(
    webSocket: WebSocket,
    connection: SessionConnection,
    operation: SessionRestOperation,
  ): Promise<void> {
    const [abilities, hpState, conditionsState, inventory, runtimeConfig, log] = await Promise.all([
      this.ctx.storage.get<Record<string, SessionAbilityState>>(ABILITIES_STATE_KEY).then((value) => value ?? {}),
      this.readHpState(),
      this.readConditionsState(),
      this.readRestInventoryState(),
      readRuntimeConfig(this.ctx.storage),
      readSessionLog(this.ctx.storage),
    ]);

    const storedAbility = abilities[operation.characterId];
    const currentHp = hpState[operation.characterId];
    const currentConditions = conditionsState[operation.characterId];
    if (!storedAbility?.initialized || !currentHp || !currentConditions?.initialized) {
      this.sendError(webSocket, "REST_STATE_NOT_INITIALIZED", "All authoritative character state must be initialized before resting.");
      return;
    }
    if (connection.role !== "MASTER" && currentHp.ownerUserId !== connection.userId) {
      this.sendError(webSocket, "CHARACTER_ACCESS_DENIED", "You cannot rest this character.");
      return;
    }

    let current: CharacterTemplate;
    try {
      current = hydrateCharacterForRest(storedAbility, currentHp, currentConditions, runtimeConfig);
    } catch {
      this.sendError(webSocket, "REST_STATE_INVALID", "The authoritative character snapshot is invalid.");
      return;
    }

    const restRules = normalizeCampaignRestRules(runtimeConfig?.config.restRules);
    const restDefinitions = runtimeConfig
      ? runtimeDefinitionsForCharacter(current, runtimeConfig, operation.characterId)
      : [];

    let next: CharacterTemplate;
    let nextInventory = inventory;
    let canonicalOperation: SessionLogRecord["operation"] = operation;
    let reverseOperation: SessionLogRecord["reverseOperation"];
    let affectedScopes: string[] | undefined;
    let longRestUsedSharedInventory = false;
    let shortRestRoll: { dice: { sides: number; value: number }[]; healing: number } | undefined;

    if (operation.type === "character.rest.short") {
      if (!Number.isInteger(operation.healing) || operation.healing < 0) {
        this.sendError(webSocket, "INVALID_SHORT_REST_HEALING", "Short-rest healing must be a non-negative integer.");
        return;
      }
      for (const [side, requested] of Object.entries(operation.hitDiceConsumption)) {
        const amount = requested ?? 0;
        const pool = currentHp.hitDice[side as SessionDieSides];
        if (!Number.isSafeInteger(amount) || amount < 0 || amount > (pool?.current ?? 0)) {
          this.sendError(webSocket, "INSUFFICIENT_HIT_DICE", `Invalid ${side} hit-dice consumption for this short rest.`);
          return;
        }
      }
      const constitution = current.getEffectiveAttributeModifier("con");
      const digital = isDigitalDiceRollingEnabled(runtimeConfig);
      if (operation.rollHitDice && !digital) {
        this.sendError(webSocket, "DICE_ROLLING_DISABLED", "Digital dice rolling is disabled.");
        return;
      }
      const hitDiceRolls: { sides: number; value: number }[] = [];
      const healing = operation.rollHitDice
        ? rollShortRestHealing(operation.hitDiceConsumption, constitution, sides => {
            const value = rollServerDie(sides);
            hitDiceRolls.push({ sides, value });
            return value;
          }, restRules.formulas?.shortHealing)
        : operation.healing;
      if (!digital) {
        const { min, max } = getShortRestHealingBounds(operation.hitDiceConsumption, constitution, restRules.formulas?.shortHealing);
        if (healing < min || healing > max) {
          this.sendError(webSocket, "INVALID_SHORT_REST_HEALING", "Healing is outside the selected hit dice range.");
          return;
        }
      }
      next = takeShortRest(current, healing, operation.hitDiceConsumption, restDefinitions);
      canonicalOperation = { ...operation, healing, hitDiceRolls };
      if (hitDiceRolls.length) shortRestRoll = { dice: hitDiceRolls, healing };
      reverseOperation = {
        type: "session.rest.restore",
        characterId: operation.characterId,
        snapshot: {
          ability: structuredClone(storedAbility),
          hp: structuredClone(currentHp),
          conditions: structuredClone(currentConditions),
        },
      };
    } else if (operation.resourceFree === true) {
      if (connection.role !== "MASTER") {
        this.sendError(
          webSocket,
          "MASTER_REQUIRED",
          "Only the MASTER can grant a resource-free long rest.",
        );
        return;
      }

      next = takeLongRest(current, restDefinitions, restRules);
      canonicalOperation = {
        ...operation,
        recovery: "full",
        selection: [],
        resourceFree: true,
      };
      reverseOperation = {
        type: "session.rest.restore",
        characterId: operation.characterId,
        snapshot: {
          ability: structuredClone(storedAbility),
          hp: structuredClone(currentHp),
          conditions: structuredClone(currentConditions),
        },
      };
      affectedScopes = [characterScope(operation.characterId)];
    } else {
      const supplied = operation.selection;
      if (!isLongRestSelection(supplied)) {
        this.sendError(webSocket, "INVALID_LONG_REST_SUPPLIES", "Long rests require a valid server-verifiable supply selection.");
        return;
      }
      const supplySettings = normalizeLongRestSupplySettings(
        runtimeConfig?.config.longRestSupplies,
      );
      const useSharedInventory =
        getPartyDepots(inventory).some(depot => depot.visibility !== "master" && depot.accessible && depot.useForDailySupplies);
      const supplySource = useSharedInventory
        ? getDailyDepotSupplies(inventory)
        : current.get("inventory");

      const requirements = getLongRestSupplyRequirements(
        current.get("sheet").race,
        supplySettings,
      );
      const selectionTotals = getSupplySelectionTotals(
        supplySource,
        supplied,
      );
      const enoughSupplies =
        !supplySettings.enabled
        || hasEnoughLongRestSupplies(selectionTotals, requirements);

      if (
        supplySettings.enabled
        && !enoughSupplies
        && supplySettings.shortageMode === "block"
      ) {
        this.sendError(
          webSocket,
          "LONG_REST_SUPPLIES_REQUIRED",
          useSharedInventory
            ? "This campaign requires the configured food and drink before a long rest can be completed."
            : "The shared inventory is inaccessible. This character must carry the required food and drink personally before completing a long rest.",
        );
        return;
      }

      const consumption = supplySettings.enabled
        ? consumeSelectedSupplies(supplySource, supplied)
        : {
            items: supplySource,
            valid: true,
            selectedPortions: 0,
            selectedFoodPortions: 0,
            selectedDrinkPortions: 0,
          };
      if (!consumption.valid) {
        this.sendError(
          webSocket,
          "INVALID_LONG_REST_SUPPLIES",
          "The selected supplies are no longer available in the inventory used for this rest.",
        );
        return;
      }

      if (supplySettings.enabled && !useSharedInventory) {
        current = current.with("inventory", consumption.items);
      }

      const recovery = enoughSupplies ? "full" : "partial";
      next = recovery === "partial"
        ? takePartialLongRest(current, restDefinitions, restRules)
        : takeLongRest(current, restDefinitions, restRules);

      longRestUsedSharedInventory =
        supplySettings.enabled && useSharedInventory;
      nextInventory = longRestUsedSharedInventory
        ? {
            ...inventory,
            initialized: true,
            revision: inventory.revision + 1,
          }
        : inventory;
      if (longRestUsedSharedInventory) applyDailyDepotSupplies(nextInventory, consumption.items);
      canonicalOperation = { ...operation, recovery };
      reverseOperation = {
        type: "session.rest.restore",
        characterId: operation.characterId,
        snapshot: {
          ability: structuredClone(storedAbility),
          hp: structuredClone(currentHp),
          conditions: structuredClone(currentConditions),
          ...(longRestUsedSharedInventory
            ? { inventory: structuredClone(inventory) }
            : {}),
        },
      };
      affectedScopes = longRestUsedSharedInventory
        ? [characterScope(operation.characterId), SHARED_INVENTORY_SCOPE]
        : [characterScope(operation.characterId)];
    }

    let customAutomationNotices: Array<{ title: string; message: string }> = [];
    if (runtimeConfig) {
      try {
        const automationResult = runCustomSystemAutomations(
          next,
          restDefinitions,
          operation.type === "character.rest.short" ? "shortRestCompleted" : "longRestCompleted",
          undefined,
          { partyInventoryAccessible: getPartyDepots(inventory).some(depot => depot.visibility !== "master" && depot.accessible && depot.useForDailySupplies) },
        );
        next = automationResult.character;
        if (isDigitalDiceRollingEnabled(runtimeConfig)) {
          for (const entry of automationResult.applied) {
            if (entry.roll === undefined) continue;
            const modifier = entry.rollModifier ?? 0;
            const natural = entry.naturalRoll ?? entry.roll - modifier;
            const diceResult: SessionDiceRollResult = {
              id: crypto.randomUUID(),
              requestId: crypto.randomUUID(),
              actorId: connection.userId,
              characterId: operation.characterId,
              sourceName: entry.automationName,
              label: entry.automationName,
              kind: "manual",
              mode: "normal",
              groups: [{ quantity: 1, sides: 20, rolls: [natural], kept: natural }],
              modifier,
              total: entry.roll,
              natural,
              visibility: "public",
              createdAt: new Date().toISOString(),
            };
            // Rest handling is initiated by one client and the roll panel is
            // event-driven, so publish through the same visibility-aware path
            // used by ordinary dice rolls.
            await broadcastRollResult(this.ctx.storage, this.ctx.getWebSockets(), {
              type: "session.dice.result",
              result: diceResult,
            });
          }
        }
        customAutomationNotices = automationResult.applied
          .filter((entry) => Boolean(entry.completedItemName))
          .map((entry) => ({
            title: "Criação concluída",
            message: `${entry.completedItemName} foi concluído e adicionado ao inventário.`,
          }));
      } catch (error) {
        this.sendError(
          webSocket,
          "CUSTOM_AUTOMATION_REJECTED",
          error instanceof Error ? error.message : "A custom automation triggered by this rest failed.",
        );
        return;
      }
    }

    const nextAbility: SessionAbilityState = {
      characterId: operation.characterId,
      character: next.toJSON() as unknown as Record<string, unknown>,
      initialized: true,
      revision: storedAbility.revision + 1,
    };
    const nextHp = sessionHpFromCharacter(next, currentHp);
    const nextConditions: SessionConditionsState = {
      characterId: operation.characterId,
      conditions: getCharacterConditions(next) as any,
      initialized: true,
      revision: currentConditions.revision + 1,
    };

    abilities[operation.characterId] = nextAbility;
    hpState[operation.characterId] = { ...nextHp, hitDiceInitialized: true };
    conditionsState[operation.characterId] = nextConditions;

    const record = createSessionLogRecord({
      actorId: connection.userId,
      operation: canonicalOperation,
      reverseOperation,
      affectedScopes,
    });
    const writes: Record<string, unknown> = {
      [ABILITIES_STATE_KEY]: abilities,
      [HP_STATE_KEY]: hpState,
      [CONDITIONS_STATE_KEY]: conditionsState,
    };
    if (longRestUsedSharedInventory) {
      writes[INVENTORY_STATE_KEY] = nextInventory;
    }

    await commitSessionMutation(this.ctx.storage, this.ctx.getWebSockets(), {
      writes,
      record,
      currentLog: log,
      maxRecords: MAX_CHARACTER_STATE_LOG_RECORDS,
    });

    if (shortRestRoll) {
      const diceBySide = new Map<number, number[]>();
      for (const die of shortRestRoll.dice) {
        const rolls = diceBySide.get(die.sides) ?? [];
        rolls.push(die.value);
        diceBySide.set(die.sides, rolls);
      }
      const groups = Array.from(diceBySide, ([sides, rolls]) => ({ sides, rolls, quantity: rolls.length }));
      const sum = shortRestRoll.dice.reduce((total, die) => total + die.value, 0);
      await broadcastRollResult(this.ctx.storage, this.ctx.getWebSockets(), {
        type: "session.dice.result",
        result: {
          id: crypto.randomUUID(), requestId: record.id, actorId: connection.userId,
          characterId: operation.characterId, sourceName: current.get("name"),
          label: "Descanso curto · Dados de Vida", kind: "manual", mode: "normal",
          groups, modifier: shortRestRoll.healing - sum, total: shortRestRoll.healing,
          visibility: "public", createdAt: new Date().toISOString(),
        },
      });
    }

    this.broadcastSessionRaw({ type: "session.abilities.updated", character: nextAbility });
    for (const notice of customAutomationNotices) {
      this.broadcastSessionRaw({ type: "session.customSystem.notice", characterId: operation.characterId, ...notice });
    }
    this.broadcast({ type: "session.hp.updated", character: nextHp });
    this.broadcast({ type: "session.conditions.updated", character: nextConditions });
    if (longRestUsedSharedInventory) {
      this.broadcastSessionRaw({
        type: "session.inventory.updated",
        state: nextInventory,
      });
    }
  }

  private async handleConditionOperation(
    webSocket: WebSocket,
    connection: SessionConnection,
    operation: SessionConditionOperation | SessionConcentrationOperation,
  ): Promise<void> {
    const [hpState, conditionsState, log] = await Promise.all([
      this.readHpState(),
      this.readConditionsState(),
      readSessionLog(this.ctx.storage),
    ]);
    const hp = hpState[operation.characterId];
    if (!hp) {
      this.sendError(webSocket, "CHARACTER_NOT_INITIALIZED", "Authoritative character state has not been initialized by the MASTER.");
      return;
    }
    const current = conditionsState[operation.characterId];
    if (!current?.initialized) {
      this.sendError(webSocket, "CONDITIONS_NOT_INITIALIZED", "Authoritative conditions for this character are missing.");
      return;
    }

    const result = operation.type.startsWith("character.concentration.")
      ? applyConcentrationOperation(current, operation as SessionConcentrationOperation, connection, hp.ownerUserId)
      : applyConditionOperation(current, operation as SessionConditionOperation, connection, hp.ownerUserId);
    if (!result.ok) {
      this.sendError(webSocket, result.code, result.message);
      return;
    }

    conditionsState[operation.characterId] = result.next;
    await commitSessionMutation(this.ctx.storage, this.ctx.getWebSockets(), {
      writes: { [CONDITIONS_STATE_KEY]: conditionsState },
      record: result.record as unknown as SessionLogRecord,
      currentLog: log,
      maxRecords: MAX_CHARACTER_STATE_LOG_RECORDS,
    });
    this.broadcast({ type: "session.conditions.updated", character: result.next });
  }

  private async readHpState(): Promise<Record<string, StoredSessionHpState>> {
    const raw = (await this.ctx.storage.get<Record<string, StoredSessionHpState>>(HP_STATE_KEY)) ?? {};
    return Object.fromEntries(
      Object.entries(raw).map(([id, state]) => [id, {
        ...state,
        hitDice: state.hitDice ?? {},
        stats: state.stats ?? defaultStats(),
        statsInitialized: state.statsInitialized ?? false,
        attributes: state.attributes ?? defaultAttributes(),
        attributesInitialized: state.attributesInitialized ?? false,
        savingThrows: state.savingThrows ?? defaultSavingThrows(),
        savingThrowsInitialized: state.savingThrowsInitialized ?? false,
        skills: state.skills ?? defaultSkills(),
        skillsInitialized: state.skillsInitialized ?? false,
      }]),
    );
  }

  private async readConditionsState(): Promise<Record<string, SessionConditionsState>> {
    return (await this.ctx.storage.get<Record<string, SessionConditionsState>>(CONDITIONS_STATE_KEY)) ?? {};
  }

  private async readRestInventoryState(): Promise<SharedInventoryState> {
    return (await this.ctx.storage.get<SharedInventoryState>(INVENTORY_STATE_KEY)) ?? {
      initialized: false,
      revision: 0,
      partyInventory: [],
      groundInventory: [],
    };
  }

  private async sendHpSnapshot(webSocket: WebSocket): Promise<void> {
    const state = await this.readHpState();
    this.send(webSocket, { type: "session.hp.snapshot", characters: Object.values(state) });
  }

  private async broadcastHpSnapshot(): Promise<void> {
    const state = await this.readHpState();
    this.broadcast({ type: "session.hp.snapshot", characters: Object.values(state) });
  }

  private async sendConditionsSnapshot(webSocket: WebSocket): Promise<void> {
    const state = await this.readConditionsState();
    this.send(webSocket, { type: "session.conditions.snapshot", characters: Object.values(state) });
  }

  private async broadcastConditionsSnapshot(): Promise<void> {
    const state = await this.readConditionsState();
    this.broadcast({ type: "session.conditions.snapshot", characters: Object.values(state) });
  }

  private async sendHpLog(webSocket: WebSocket): Promise<void> {
    const records = await readSessionLog(this.ctx.storage);
    this.send(webSocket, {
      type: "session.hp.log",
      records: records as unknown as SessionHpLogRecord[],
    });
  }

  private readConnectionHeaders(request: Request): SessionConnection | null {
    const sessionId = request.headers.get("x-session-id")?.trim();
    const clientId = request.headers.get("x-session-client-id")?.trim();
    const userId = request.headers.get("x-session-user-id")?.trim();
    const userName = request.headers.get("x-session-user-name")?.trim() || undefined;
    const role = request.headers.get("x-session-role")?.trim();
    const expiresAt = Number(request.headers.get("x-session-expires-at"));
    if (!sessionId || !clientId || !userId || (role !== "MASTER" && role !== "PLAYER") || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
    const now = Date.now();
    return { sessionId, clientId, userId, userName, role, connectedAt: now, lastHeartbeatAt: now };
  }

  private replaceExistingClientConnection(clientId: string): void {
    for (const webSocket of this.ctx.getWebSockets()) {
      const connection = this.getConnection(webSocket);
      if (connection?.clientId === clientId) webSocket.close(CLOSE_CODE_REPLACED, "Connection replaced by reconnect");
    }
  }

  private getConnection(webSocket: WebSocket): SessionConnection | null {
    try { return webSocket.deserializeAttachment() as SessionConnection; }
    catch { return null; }
  }

  private sendError(webSocket: WebSocket, code: string, message: string): void {
    this.send(webSocket, { type: "session.error", code, message });
  }

  private send(webSocket: WebSocket, message: ServerSessionMessage): void {
    sendVisibilityFiltered(webSocket, message);
  }

  private broadcast(message: ServerSessionMessage): void {
    broadcastVisibilityFiltered(this.activeSockets(), message);
  }

  private broadcastSessionRaw(message: unknown): void {
    broadcastVisibilityFiltered(this.activeSockets(), message);
  }

  private activeSockets(now = Date.now()): WebSocket[] {
    return this.ctx.getWebSockets().filter((webSocket) => {
      const connection = this.getConnection(webSocket);
      return connection !== null && now - connection.lastHeartbeatAt < CONNECTION_TIMEOUT_MS;
    });
  }

  private broadcastPresence(now = Date.now()): void {
    const activeSockets = this.activeSockets(now);
    const users: SessionPresenceUser[] = activeSockets.flatMap((webSocket) => {
      const connection = this.getConnection(webSocket);
      return connection ? [{ userId: connection.userId, userName: connection.userName, clientId: connection.clientId, role: connection.role }] : [];
    });
    const payload = encodeServerSessionMessage({ type: "session.presence", users });
    for (const webSocket of activeSockets) {
      try { webSocket.send(payload); } catch {}
    }
  }

  private async scheduleNextAlarm(now = Date.now()): Promise<void> {
    let nextDeadline: number | null = null;
    for (const webSocket of this.ctx.getWebSockets()) {
      const connection = this.getConnection(webSocket);
      if (!connection) continue;
      const deadline = connection.lastHeartbeatAt + CONNECTION_TIMEOUT_MS;
      if (deadline <= now) continue;
      if (nextDeadline === null || deadline < nextDeadline) nextDeadline = deadline;
    }
    if (nextDeadline === null) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(nextDeadline);
  }
}

type CreatureRollResolution =
  | { ok: true; resultType: "dice"; result: SessionDiceRollResult }
  | { ok: true; resultType: "action"; result: SessionActionRollResult }
  | { ok: false; code: string; message: string };

function resolveServerCreatureRoll(
  request: SessionCreatureRollRequest,
  actorId: string,
  creature: CompendiumCreature,
  entry: InitiativeEntry | undefined,
  diceRollingEnabled: boolean,
): CreatureRollResolution {
  const conditions = entry?.conditions ?? [];
  const resultCharacterId = `creature:${entry?.id ?? creature.id}`;
  const source = request.source;

  if (source.type === "spell") {
    return {
      ok: false,
      code: "CREATURE_SPELL_ROUTING_ERROR",
      message: "Creature spells must be resolved by the spellcasting route.",
    };
  }

  if (source.type === "feature") {
    const located = findCreatureFeature(creature, source.featureId);
    if (!located) {
      return {
        ok: false,
        code: "CREATURE_FEATURE_NOT_FOUND",
        message: "The requested creature feature is not available.",
      };
    }

    const { feature, sectionLabel } = located;
    const mechanics = feature.mechanics;

    if (!diceRollingEnabled || source.intent === "announce" || !mechanics) {
      return {
        ok: true,
        resultType: "action",
        result: {
          id: crypto.randomUUID(),
          requestId: request.requestId,
          actorId,
          characterId: resultCharacterId,
          sourceName: creature.name,
          visibility: request.visibility ?? "public",
          sourceType: "creature",
          title: feature.name,
          subtitle: `${creature.name} · ${sectionLabel}`,
          description: feature.description?.trim() || undefined,
          details: mechanics?.kind === "attack"
            ? [
                ...(mechanics.reach?.trim() ? [mechanics.reach.trim()] : []),
                ...(mechanics.magical ? ["Mágico"] : []),
              ]
            : undefined,
          critical: false,
          createdAt: new Date().toISOString(),
        },
      };
    }

    const baseAction: SessionActionRollResult = {
      id: crypto.randomUUID(),
      requestId: request.requestId,
      actorId,
      characterId: resultCharacterId,
      sourceName: creature.name,
      visibility: request.visibility ?? "public",
      sourceType: "creature",
      title: feature.name,
      subtitle: `${creature.name} · ${sectionLabel}`,
      description: feature.description?.trim() || undefined,
      critical: false,
      createdAt: new Date().toISOString(),
    };

    if (mechanics.kind !== "attack") {
      const damages: SessionResolvedDamageRoll[] = [];
      for (const [partIndex, part] of mechanics.damage.entries()) {
        if (part.optional && !source.enabledOptionalDamageIndices?.includes(partIndex)) continue;
        const parsed = parseCreatureDamageFormula(part.formula);
        if (!parsed) {
          return {
            ok: false,
            code: "CREATURE_DAMAGE_FORMULA_INVALID",
            message: `Could not resolve damage formula: ${part.formula}`,
          };
        }
        damages.push({
          ...rollActionDamage(parsed.dice, parsed.modifier + (part.optional || part.damageType === "healing" ? 0 : getCreatureFeatureEffectiveDamageBonus(creature, feature, conditions, entry)), false),
          label: part.label?.trim() || "Dano",
          damageType: part.damageType,
        });
      }

      if (mechanics.kind === "damage") {
        return { ok: true, resultType: "action", result: {
          ...baseAction, subtitle: `${baseAction.subtitle} · Dano direto`, damages,
        }};
      }
      if (mechanics.kind === "save") {
        return { ok: true, resultType: "action", result: {
          ...baseAction,
          subtitle: `${baseAction.subtitle} · Teste de resistência`,
          save: { attribute: mechanics.saveAttribute, dc: mechanics.dc, onSuccess: mechanics.onSuccess },
          damages,
        }};
      }
      const skillLabel = (skill?: string) =>
        CREATURE_SKILL_OPTIONS.find(option => option.skill === skill)?.label ?? "Perícia";
      if (mechanics.kind === "check") {
        return { ok: true, resultType: "action", result: {
          ...baseAction,
          subtitle: `${baseAction.subtitle} · Teste contra CD`,
          check: {
            attribute: mechanics.checkType === "ability" ? mechanics.checkAttribute : undefined,
            skill: mechanics.checkType === "skill" ? mechanics.checkSkill : undefined,
            dc: mechanics.dc,
            onSuccess: mechanics.onSuccess,
          },
          damages,
        }};
      }
      const bonus = getCreatureFeatureEffectiveContestBonus(creature, feature, conditions, entry);
      if (bonus === undefined) {
        return { ok: false, code: "CREATURE_CONTEST_INVALID", message: "Invalid creature contest." };
      }
      const actorName = mechanics.actorType === "skill" && mechanics.actorSkill
        ? skillLabel(mechanics.actorSkill)
        : CREATURE_ATTRIBUTE_LABELS[mechanics.actorAttribute];
      const targetName = mechanics.targetType === "skill" && mechanics.targetSkill
        ? skillLabel(mechanics.targetSkill)
        : CREATURE_ATTRIBUTE_LABELS[mechanics.targetAttribute];
      const rolled = rollActionD20(request.mode, bonus);
      return { ok: true, resultType: "action", result: {
        ...baseAction,
        subtitle: `${baseAction.subtitle} · Disputa`,
        details: [`Teste da criatura: ${actorName}`, `O alvo rola ${targetName} contra o total da criatura; empate favorece a situação anterior`],
        primary: { ...rolled, kind: "abilityCheck", label: `Disputa: ${actorName}` },
        damages,
      }};
    }

    // Attack resolution retains the existing critical, bonus and rider rules.
    const resolvedFeature: CreatureFeature = { ...feature, mechanics };

    const attackBonus = getCreatureFeatureEffectiveAttackBonus(
      creature,
      resolvedFeature,
      conditions,
      entry,
    );
    if (attackBonus === undefined) {
      return {
        ok: false,
        code: "CREATURE_ATTACK_INVALID",
        message: "The creature attack bonus could not be resolved.",
      };
    }

    const attack = rollActionD20(request.mode, attackBonus);
    const critical = attack.natural === 20;
    const effectiveDamageBonus = getCreatureFeatureEffectiveDamageBonus(
      creature,
      resolvedFeature,
      conditions,
      entry,
    );

    const riderScope = mechanics.attackType === "spell" ? "spell" : "weapon";
    const riderCharacter = createCreatureCombatCharacter(creature, conditions, entry);
    const riders = getActiveAttackRiders(riderCharacter, { scope: riderScope });
    const weaponEffect = riderScope === "weapon" ? getWeaponRiderTransformation(riders) : undefined;
    const damages: SessionResolvedDamageRoll[] = [];
    for (const [partIndex, part] of mechanics.damage.entries()) {
      if (part.optional && !source.enabledOptionalDamageIndices?.includes(partIndex)) continue;
      const parsed = parseCreatureDamageFormula(part.formula);
      if (!parsed) {
        return {
          ok: false,
          code: "CREATURE_DAMAGE_FORMULA_INVALID",
          message: `Could not resolve damage formula: ${part.formula}`,
        };
      }
      const rolled = rollActionDamage(
        parsed.dice,
        parsed.modifier + (part.optional || part.damageType === "healing" ? 0 : effectiveDamageBonus),
        critical,
      );
      damages.push({
        ...rolled,
        label: part.label?.trim() || "Dano",
        damageType: weaponEffect?.damageType ?? part.damageType,
      });
    }
    damages.push(...rollAttackRiderDamages(riders, critical, damages[0]?.damageType));

    return {
      ok: true,
      resultType: "action",
      result: {
        id: crypto.randomUUID(),
        requestId: request.requestId,
        actorId,
        characterId: resultCharacterId,
        sourceName: creature.name,
        sourceType: "creature",
        title: feature.name,
        subtitle: `${creature.name} · ${sectionLabel} · ${mechanics.rangeType === "melee" ? "Ataque corpo a corpo" : "Ataque à distância"}`,
        description: feature.description?.trim() || undefined,
        details: [
          ...(mechanics.reach?.trim() ? [mechanics.reach.trim()] : []),
          ...(mechanics.magical ? ["Mágico"] : []),
        ],
        attack,
        damages,
        critical,
        createdAt: new Date().toISOString(),
      },
    };
  }

  if (!diceRollingEnabled) {
    return {
      ok: false,
      code: "DIGITAL_DICE_DISABLED",
      message: "Digital dice rolling is disabled for this session.",
    };
  }

  let label: string;
  let kind: SessionDiceRollResult["kind"];
  let modifier: number | undefined;

  switch (source.type) {
    case "ability":
      label = `Teste de ${CREATURE_ATTRIBUTE_LABELS[source.attribute]}`;
      kind = "ability";
      modifier = getCreatureEffectiveAbilityCheckBonus(
        creature,
        source.attribute,
        conditions,
        entry,
      );
      break;
    case "save": {
      label = `Resistência de ${CREATURE_ATTRIBUTE_LABELS[source.attribute]}`;
      kind = "save";
      modifier = getCreatureEffectiveSaveBonus(
        creature,
        source.attribute,
        conditions,
        entry,
      );
      break;
    }
    case "skill": {
      const parsed = getCreatureSkills(creature).find(row => row.skill === source.skill);
      if (!parsed) {
        return {
          ok: false,
          code: "CREATURE_SKILL_NOT_FOUND",
          message: "The requested skill is not listed on this creature.",
        };
      }
      label = parsed.label;
      kind = "skill";
      modifier = getCreatureEffectiveSkillBonus(
        creature,
        parsed.skill,
        conditions,
        entry,
      );
      break;
    }
    case "initiative":
      label = "Iniciativa";
      kind = "initiative";
      modifier = getCreatureEffectiveInitiative(creature, conditions, entry);
      break;
  }

  if (modifier === undefined) {
    return {
      ok: false,
      code: "CREATURE_ROLL_INVALID",
      message: "The creature roll modifier could not be resolved.",
    };
  }

  const d20 = rollActionD20(request.mode, modifier);
  return {
    ok: true,
    resultType: "dice",
    result: {
      id: crypto.randomUUID(),
      requestId: request.requestId,
      actorId,
      characterId: resultCharacterId,
      sourceName: creature.name,
      visibility: request.visibility ?? "public",
      label,
      kind,
      mode: request.mode,
      groups: d20.groups,
      modifier,
      total: d20.total,
      natural: d20.natural,
      createdAt: new Date().toISOString(),
    },
  };
}

type CreatureSpellAvailability =
  | { ok: true }
  | { ok: false; code: string; message: string };

function validateCreatureSpellResource(
  creature: CompendiumCreature,
  configuredSpell: NonNullable<CompendiumCreature["spellcasting"]>["spells"][number],
  baseSpellLevel: number,
  castLevel: number,
  entry: InitiativeEntry,
): CreatureSpellAvailability {
  if (configuredSpell.usage.type === "atWill") return { ok: true };

  if (configuredSpell.usage.type === "perDay") {
    const maximum = Math.max(1, Math.trunc(configuredSpell.usage.uses));
    const used = entry.creatureSpellResources?.perDay?.[
      configuredSpell.spellIndex
    ]?.used ?? 0;
    return used < maximum
      ? { ok: true }
      : {
          ok: false,
          code: "CREATURE_SPELL_DAILY_USES_EXHAUSTED",
          message: "This creature has no daily uses of the spell remaining.",
        };
  }

  if (baseSpellLevel === 0) return { ok: true };
  const maximum = Math.max(
    0,
    Math.trunc(
      creature.spellcasting?.slots[
        castLevel as keyof NonNullable<CompendiumCreature["spellcasting"]>["slots"]
      ] ?? 0,
    ),
  );
  const current =
    entry.creatureSpellResources?.slots?.[
      castLevel as keyof NonNullable<InitiativeEntry["creatureSpellResources"]>["slots"]
    ]?.current ?? maximum;

  return maximum > 0 && current > 0
    ? { ok: true }
    : {
        ok: false,
        code: "CREATURE_SPELL_SLOT_UNAVAILABLE",
        message: "This creature has no spell slot of the selected level remaining.",
      };
}

function consumeCreatureSpellResource(
  session: InitiativeSession,
  entryId: string,
  creature: CompendiumCreature,
  configuredSpell: NonNullable<CompendiumCreature["spellcasting"]>["spells"][number],
  castLevel: number,
  spellName: string,
  concentration: boolean,
  spellIndex: string,
): InitiativeSession {
  let next = updateInitiativeEntry(session, entryId, (entry) => {
    const resources = structuredClone(
      entry.creatureSpellResources ?? { slots: {}, perDay: {} },
    );

    if (configuredSpell.usage.type === "perDay") {
      const maximum = Math.max(1, Math.trunc(configuredSpell.usage.uses));
      const current = resources.perDay[configuredSpell.spellIndex] ?? {
        used: 0,
        max: maximum,
      };
      resources.perDay[configuredSpell.spellIndex] = {
        max: maximum,
        used: Math.min(maximum, current.used + 1),
      };
    }

    if (configuredSpell.usage.type === "slots" && castLevel > 0) {
      const slotKey = castLevel as keyof typeof resources.slots;
      const maximum = Math.max(
        0,
        Math.trunc(
          creature.spellcasting?.slots[
            castLevel as keyof NonNullable<CompendiumCreature["spellcasting"]>["slots"]
          ] ?? 0,
        ),
      );
      const current = resources.slots[slotKey] ?? {
        current: maximum,
        max: maximum,
      };
      resources.slots[slotKey] = {
        max: Math.max(current.max, maximum),
        current: Math.max(0, current.current - 1),
      };
    }

    const conditions = concentration
      ? [
          ...entry.conditions.filter(
            (condition) =>
              !(condition.tags ?? []).includes("dnd-manager:concentrating"),
          ),
          {
            id: crypto.randomUUID(),
            name: "Concentrando",
            description: `Concentrando em ${spellName}.`,
            source: spellName,
            notes: `spell:${spellIndex}`,
            tags: ["dnd-manager:concentrating"],
            duration: { type: "manual" as const },
          },
        ]
      : entry.conditions;

    return {
      ...entry,
      creatureSpellResources: resources,
      conditions,
    };
  });

  next = synchronizeSharedCombatantState(next, entryId);
  return next;
}

function findCreatureFeature(
  creature: CompendiumCreature,
  featureId: string,
): { feature: CreatureFeature; sectionLabel: string } | undefined {
  const sections: Array<{ label: string; entries: CreatureFeature[] }> = [
    { label: "Característica", entries: creature.traits },
    { label: "Ação", entries: creature.actions },
    { label: "Ação bônus", entries: creature.bonusActions },
    { label: "Reação", entries: creature.reactions },
    { label: "Ação lendária", entries: creature.legendaryActions },
  ];

  for (const section of sections) {
    const feature = section.entries.find((entry) => entry.id === featureId);
    if (feature) return { feature, sectionLabel: section.label };
  }
  return undefined;
}

type ActionResolution =
  | { ok: true; result: SessionActionRollResult }
  | { ok: false; code: string; message: string };

function resolveServerActionRoll(
  request: SessionActionRollRequest,
  actorId: string,
  character: CharacterTemplate,
  diceRollingEnabled: boolean,
  criticalSettings?: CriticalDamageSettings,
): ActionResolution {
  const base = {
    id: crypto.randomUUID(),
    requestId: request.requestId,
    actorId,
    characterId: request.characterId,
    visibility: request.visibility ?? "public",
    createdAt: new Date().toISOString(),
  };

  if (request.source.type === "macro") {
    const resolved = resolveMacroRoll(request, character, diceRollingEnabled, rollServerDie, criticalSettings);
    return resolved.ok ? { ok: true, result: { ...base, ...resolved.result } } : resolved;
  }

  if (request.source.type === "weapon") {
    const weapon = findEquippedWeapon(character, request.source.weaponId);
    if (!weapon) return missingWeapon();

    const attribute = getCharacterWeaponAttackAttribute(character, weapon);
    const proficiency = weapon.proficient && !isWeaponImprovisedGrip(weapon)
      ? character.getProficiencyBonus()
      : 0;
    const riders = getActiveAttackRiders(character, {
      scope: "weapon", weaponId: weapon.id, targetEntryId: request.targetEntryId,
    });
    const weaponEffect = getWeaponRiderTransformation(riders);
    const damageType = weaponEffect.damageType ?? weapon.damageType;
    const description = joinDescription(
      weapon.desc,
      weapon.notes,
      ...(weapon.properties ?? []).map((property) =>
        property.desc?.trim() ? `${property.name}: ${property.desc}` : undefined
      ),
    );
    const details = [
      `Atributo: ${abilityShortPtBr(attribute)}`,
      ...(weapon.properties ?? []).map((property) => property.name),
      ...(weaponEffect.thrown ? [`Arremesso ${weaponEffect.thrownNormalRange ?? 20}/${weaponEffect.thrownLongRange ?? 60} pés`] : []),
      ...(weaponEffect.returnsAfterThrow ? ["Retorna à mão após arremessar"] : []),
      ...(damageType ? [`Tipo de dano: ${damageType}`] : []),
    ];
    if (!diceRollingEnabled) {
      return {
        ok: true,
        result: {
          ...base,
          sourceType: "weapon",
          title: weapon.name || "Arma",
          subtitle: isWeaponImprovisedGrip(weapon)
            ? "Ataque com arma improvisada"
            : "Ataque com arma",
          description,
          details,
          critical: false,
        },
      };
    }
    const attack = rollActionD20(
      character.getExhaustionRollMode("attack", request.mode),
      character.getEffectiveWeaponAttackBonus(
        weapon,
        character.getEffectiveAttributeModifier(attribute) + proficiency,
        attribute,
      ),
    );
    const critical = attack.natural === 20;
    const die = getWeaponDamageDie(weapon) ?? weapon.damage;
    const damage = rollActionDamage(
      [{ quantity: Math.max(1, Math.trunc(die.quantity) || 1), sides: parseDieSides(die.sides) }],
      character.getEffectiveWeaponDamageBonus(
        weapon,
        character.getEffectiveAttributeModifier(attribute),
        attribute,
      ),
      critical,
    );
    damage.damageType = damageType;
    damage.magical = weaponEffect.magical;
    const damages = rollAttackRiderDamages(riders, critical, damageType);

    return {
      ok: true,
      result: {
        ...base,
        sourceType: "weapon",
        title: weapon.name || "Arma",
        subtitle: isWeaponImprovisedGrip(weapon) ? "Ataque com arma improvisada" : "Ataque com arma",
        description,
        details,
        attack,
        damage,
        damages,
        critical,
      },
    };
  }

  if (request.source.type === "unarmed") {
    const profile = getUnarmedAttackProfile(character);
    const riders = getActiveAttackRiders(character, { scope: "unarmed", targetEntryId: request.targetEntryId });
    if (!diceRollingEnabled) {
      return {
        ok: true,
        result: {
          ...base,
          sourceType: "unarmed",
          title: "Ataque desarmado",
          subtitle: profile.monkLevel > 0
            ? `Ataque desarmado · Monge ${profile.monkLevel}`
            : "Ataque desarmado",
          description: "Ataque corpo a corpo realizado sem uma arma equipada.",
          critical: false,
        },
      };
    }
    const attack = rollActionD20(character.getExhaustionRollMode("attack", request.mode), profile.attack);
    const critical = attack.natural === 20;
    const groups = profile.damageDie
      ? [{
          quantity: Math.max(1, Math.trunc(profile.damageDie.quantity) || 1),
          sides: parseDieSides(profile.damageDie.sides),
        }]
      : [];
    const damage = rollActionDamage(
      groups,
      profile.damageDie ? profile.damageBonus : 1 + profile.damageBonus,
      critical,
    );

    return {
      ok: true,
      result: {
        ...base,
        sourceType: "unarmed",
        title: "Ataque desarmado",
        subtitle: profile.monkLevel > 0 ? `Ataque desarmado · Monge ${profile.monkLevel}` : "Ataque desarmado",
        description: "Ataque corpo a corpo realizado sem uma arma equipada.",
        attack,
        damage,
        damages: rollAttackRiderDamages(riders, critical, "bludgeoning"),
        critical,
      },
    };
  }

  if (request.source.type === "ability") {
    const abilityId = request.source.abilityId;
    const ability = [
      ...(character.getCharacterAbilities() ?? []),
      ...(character.get("sheet").race.naturalAbilities ?? []),
      ...getEquippedItems(character).flatMap(item => item.abilities ?? []),
      ...getCharacterConditions(character).flatMap(condition => condition.grantedAbilities ?? []),
    ].find((candidate) =>
      candidate.id === abilityId
      || candidate.originalAbilityId === abilityId
    );
    if (!ability) {
      return { ok: false, code: "ABILITY_NOT_FOUND", message: "The requested ability is not available to this character." };
    }
    if (ability.roll && diceRollingEnabled) {
      return resolveConfiguredAbilityRoll(request, character, ability, base);
    }
    return {
      ok: true,
      result: {
        ...base,
        sourceType: "ability",
        title: ability.name || "Habilidade",
        subtitle: ability.actionKind
          ? `Habilidade · ${formatAbilityActionKind(ability.actionKind)}`
          : formatAbilityKind(ability.kind),
        description: ability.description?.trim() || undefined,
        details: ability.trigger ? [`Gatilho: ${ability.trigger}`] : undefined,
        critical: false,
      },
    };
  }

  if (request.source.type === "announcement") {
    return {
      ok: true,
      result: {
        ...base,
        sourceType: "announcement",
        title: request.source.title.trim(),
        subtitle: request.source.subtitle?.trim() || undefined,
        description: request.source.description?.trim() || undefined,
        critical: false,
      },
    };
  }

  return {
    ok: false,
    code: "ACTION_NOT_SUPPORTED",
    message: "The requested action type is not supported.",
  };
}

function resolveConfiguredAbilityRoll(
  request: SessionActionRollRequest,
  character: CharacterTemplate,
  ability: Ability,
  base: Pick<SessionActionRollResult, "id" | "requestId" | "actorId" | "characterId" | "visibility" | "createdAt">,
): ActionResolution {
  const roll = ability.roll as AbilityRollDefinition;
  const error = validateAbilityRoll(roll, character);
  if (error) return { ok: false, code: "ABILITY_ROLL_INVALID", message: error };
  const attribute = roll.attribute ?? "str";
  const proficiency = character.getProficiencyBonus();
  const attributeModifier = character.getEffectiveAttributeModifier(attribute);
  const modifier = roll.modifier ?? 0;
  const result: SessionActionRollResult = {
    ...base,
    sourceType: "ability",
    title: ability.name || "Habilidade",
    subtitle: ability.actionKind ? `Habilidade · ${formatAbilityActionKind(ability.actionKind)}` : formatAbilityKind(ability.kind),
    description: ability.description?.trim() || undefined,
    details: ability.trigger ? [`Gatilho: ${ability.trigger}`] : undefined,
    critical: false,
  };

  if (roll.kind === "attack") {
    const attackType = roll.attackType ?? "weapon";
    const basic = attributeModifier + (roll.proficient !== false ? proficiency : 0) + modifier;
    const attackBonus =
      attackType === "spell"
        ? character.getEffectiveSpellAttackBonus(attribute, basic)
        : attackType === "weapon"
          ? applyBonuses(
              character.getEffectiveAttackBonus(basic),
              getScopedCharacterBonuses(character, "weaponAttackBonus", attribute),
            )
          : character.getEffectiveAttackBonus(basic);
    const attack = rollActionD20(character.getExhaustionRollMode("attack", request.mode), attackBonus);
    result.attack = attack;
    result.critical = attack.natural === 20;
  } else if (roll.kind === "abilityCheck" || roll.kind === "savingThrow") {
    const baseModifier = roll.kind === "savingThrow"
      ? character.getSavingThrowBonus(attribute)
      : roll.skill
        ? getAuthoritativeSkillBonus(character, roll.skill)
        : character.getEffectiveAbilityCheckBonus(attribute);
    const primary = rollActionD20(character.getExhaustionRollMode(roll.kind === "savingThrow" ? "save" : "check", request.mode), baseModifier + modifier);
    result.primary = {
      ...primary,
      kind: roll.kind,
      label: roll.kind === "savingThrow"
        ? "Teste de resistência"
        : roll.skill ? "Teste de perícia" : "Teste de atributo",
    };
  } else if (roll.kind === "targetSave") {
    const dcAttribute = roll.dcAttribute ?? "str";
    const dc = roll.dc ?? character.getEffectiveAbilitySaveDc(
      dcAttribute,
      8 + proficiency + character.getEffectiveAttributeModifier(dcAttribute),
    );
    result.save = {
      attribute: roll.saveAttribute ?? "con",
      dc,
      onSuccess: roll.onSave ?? "none",
    };
  }

  const damages: SessionResolvedDamageRoll[] = [];
  for (const component of roll.damage ?? []) {
    const dice = resolveAbilityDamageFormula(component.dice, character);
    if (!dice) return { ok: false, code: "ABILITY_DAMAGE_INVALID", message: "Invalid ability damage dice." };
    const critical = result.critical && component.critical !== false;
    const componentAttribute = component.attribute ?? attribute;
    const rawBonus = dice.flat + (component.addAttributeModifier
      ? character.getEffectiveAttributeModifier(componentAttribute) : 0);
    const damageBonus = getEffectiveDamageBonus(character, rawBonus, {
      source: roll.attackType === "spell" ? "spell"
        : roll.kind === "attack" ? roll.attackType === "unarmed" ? "unarmed" : roll.attackType === "other" ? "ability" : "weapon" : "ability",
      delivery: roll.kind === "attack" ? "attack" : roll.kind === "targetSave" || roll.kind === "savingThrow" ? "save" : roll.kind === "abilityCheck" ? "check" : "automatic",
      attribute: componentAttribute, abilityId: ability.id, originalAbilityId: ability.originalAbilityId,
      healing: component.damageType === "healing",
    });
    damages.push({
      ...rollActionDamage([{ quantity: dice.quantity, sides: dice.sides }], damageBonus, critical),
      label: component.label?.trim() || (component.damageType === "healing" ? "Cura" : "Dano"),
      damageType: component.damageType,
      magical: component.magical ?? (roll.attackType === "spell"),
      ignoreResistance: component.ignoreResistance === true,
    });
  }

  if (roll.kind === "attack") {
    const scope = roll.attackType === "spell"
      ? "spell" : roll.attackType === "unarmed" ? "unarmed" : roll.attackType === "weapon" || !roll.attackType ? "weapon" : undefined;
    if (scope) {
      const riders = getActiveAttackRiders(character, {
        scope,
        targetEntryId: request.targetEntryId,
      });
      damages.push(...rollAttackRiderDamages(riders, result.critical, damages[0]?.damageType));
    }
  }
  if (damages.length) result.damages = damages;
  return { ok: true, result };
}

function formatAbilityActionKind(kind: string): string {
  const labels: Record<string, string> = {
    action: "Ação",
    bonusAction: "Ação bônus",
    reaction: "Reação",
    free: "Ação livre",
    legendaryAction: "Ação lendária",
    legendaryReaction: "Reação lendária",
    legendaryResistance: "Resistência lendária",
  };
  return labels[kind] ?? kind;
}

function formatAbilityKind(kind: string | undefined): string {
  if (kind === "passive") return "Passiva";
  if (kind === "feature") return "Característica";
  return "Habilidade";
}

function rollActionD20(
  mode: SessionDiceRollResult["mode"],
  modifier: number,
): SessionResolvedD20Roll {
  const rolls = mode === "normal"
    ? [rollServerDie(20)]
    : [rollServerDie(20), rollServerDie(20)];
  const kept = mode === "advantage"
    ? Math.max(...rolls)
    : mode === "disadvantage"
      ? Math.min(...rolls)
      : rolls[0];
  return {
    mode,
    groups: [{ quantity: rolls.length, sides: 20, rolls, kept }],
    modifier,
    total: kept + modifier,
    natural: kept,
  };
}

function rollActionDamage(
  groups: Array<{ quantity: number; sides: number }>,
  modifier: number,
  critical: boolean,
): SessionResolvedDamageRoll {
  const resolvedGroups = groups.map((group) => {
    const quantity = critical ? group.quantity * 2 : group.quantity;
    return {
      quantity,
      sides: group.sides,
      rolls: Array.from({ length: quantity }, () => rollServerDie(group.sides)),
    };
  });
  const diceTotal = resolvedGroups.reduce(
    (sum, group) => sum + group.rolls.reduce((groupSum, value) => groupSum + value, 0),
    0,
  );
  return {
    groups: resolvedGroups,
    modifier,
    total: diceTotal + modifier,
    critical,
  };
}

function joinDescription(...parts: Array<string | undefined>): string | undefined {
  const content = parts.map((part) => part?.trim()).filter((part): part is string => Boolean(part));
  return content.length ? content.join("\n\n") : undefined;
}

type DiceResolution =
  | { ok: true; result: SessionDiceRollResult }
  | { ok: false; code: string; message: string };

type DicePlan = {
  kind: Exclude<SessionDiceRollResult["kind"], "manual">;
  mode: SessionDiceRollResult["mode"];
  groups: Array<{ quantity: number; sides: number }>;
  modifier: number;
};

function resolveServerManualDiceRoll(
  request: SessionDiceRollRequest,
  actorId: string,
  attribution: { characterId?: string; sourceName?: string } = {},
): DiceResolution {
  if (request.source.type !== "manual") {
    return {
      ok: false,
      code: "MANUAL_ROLL_INVALID",
      message: "The requested roll is not a manual dice expression.",
    };
  }

  const parsed = parseManualDiceExpression(request.source.expression);
  if (!parsed.ok) {
    return {
      ok: false,
      code: "MANUAL_ROLL_INVALID",
      message: parsed.message,
    };
  }

  const groups: SessionDiceRollResult["groups"] = parsed.value.terms.map((term) => {
    if (term.mode === "normal") {
      return {
        quantity: term.quantity,
        sides: term.sides,
        rolls: Array.from({ length: term.quantity }, () => rollServerDie(term.sides)),
      };
    }

    const rolls = [rollServerDie(term.sides), rollServerDie(term.sides)];
    const kept = term.mode === "advantage"
      ? Math.max(...rolls)
      : Math.min(...rolls);

    return {
      quantity: rolls.length,
      sides: term.sides,
      rolls,
      kept,
    };
  });

  const diceTotal = groups.reduce((sum, group) => {
    if (group.kept !== undefined) return sum + group.kept;
    return sum + group.rolls.reduce((groupSum, value) => groupSum + value, 0);
  }, 0);

  const d20Groups = parsed.value.terms.flatMap((term, index) =>
    term.sides === 20 && term.quantity === 1
      ? [groups[index]]
      : [],
  );
  const natural = d20Groups.length === 1
    ? d20Groups[0].kept ?? d20Groups[0].rolls[0]
    : undefined;

  return {
    ok: true,
    result: {
      id: crypto.randomUUID(),
      requestId: request.requestId,
      actorId,
      characterId: attribution.characterId,
      sourceName: attribution.sourceName,
      visibility: request.visibility ?? "public",
      label: parsed.value.expression,
      kind: "manual",
      mode: parsed.value.mode,
      groups,
      modifier: parsed.value.modifier,
      total: diceTotal + parsed.value.modifier,
      natural,
      createdAt: new Date().toISOString(),
    },
  };
}

function resolveServerDiceRoll(
  request: SessionDiceRollRequest,
  actorId: string,
  character: CharacterTemplate,
  effectiveInitiativeBonus?: number,
): DiceResolution {

  const plan = buildAuthoritativeDicePlan(request, character, effectiveInitiativeBonus);
  if (!plan.ok) return plan;

  if (plan.plan.kind !== "damage") {
    const rolls = plan.plan.mode === "normal"
      ? [rollServerDie(20)]
      : [rollServerDie(20), rollServerDie(20)];
    const kept = plan.plan.mode === "advantage"
      ? Math.max(...rolls)
      : plan.plan.mode === "disadvantage"
        ? Math.min(...rolls)
        : rolls[0];

    return {
      ok: true,
      result: {
        id: crypto.randomUUID(),
        requestId: request.requestId,
        actorId,
        characterId: request.characterId,
        visibility: request.visibility ?? "public",
        label: request.label,
        kind: plan.plan.kind,
        mode: plan.plan.mode,
        groups: [{ quantity: rolls.length, sides: 20, rolls, kept }],
        modifier: plan.plan.modifier,
        total: kept + plan.plan.modifier,
        natural: kept,
        createdAt: new Date().toISOString(),
      },
    };
  }

  const groups = plan.plan.groups.map((group) => ({
    ...group,
    rolls: Array.from({ length: group.quantity }, () => rollServerDie(group.sides)),
  }));
  const diceTotal = groups.reduce(
    (sum, group) => sum + group.rolls.reduce((groupSum, value) => groupSum + value, 0),
    0,
  );
  const damageContext = request.source.type === "weapon-damage"
    ? { scope: "weapon" as const, weaponId: request.source.weaponId, targetEntryId: request.targetEntryId }
    : { scope: "unarmed" as const, targetEntryId: request.targetEntryId };
  const riders = getActiveAttackRiders(character, damageContext);
  const weapon = request.source.type === "weapon-damage"
    ? findEquippedWeapon(character, request.source.weaponId)
    : undefined;
  const damageType = weapon
    ? getWeaponRiderTransformation(riders).damageType ?? weapon.damageType
    : "bludgeoning";
  const damages = rollAttackRiderDamages(riders, false, damageType);

  return {
    ok: true,
    result: {
      id: crypto.randomUUID(),
      requestId: request.requestId,
      actorId,
      characterId: request.characterId,
      visibility: request.visibility ?? "public",
      label: request.label,
      kind: "damage",
      damageType,
      damages,
      mode: "normal",
      groups,
      modifier: plan.plan.modifier,
      total: diceTotal + plan.plan.modifier,
      createdAt: new Date().toISOString(),
    },
  };
}

/** Derive the same custom native initiative base as the website, but using
 * definitions from THIS session instead of a global mutable browser registry. */
function getAuthoritativeInitiativeBonus(
  character: CharacterTemplate,
  runtimeConfig: SessionRuntimeConfigSnapshot | null,
): number {
  const definitions = runtimeConfig?.config.customSystems ?? [];
  const override = getCustomNativeStatOverrideWithResolver(
    character,
    "initiative",
    (systemId) => definitions.find(definition => definition.id === systemId),
  );
  if (override === undefined) return character.getEffectiveInitiative();
  const bonuses = getCharacterBonuses(character, "initiative").filter(bonus => bonus.type !== "flat");
  return applyBonuses(override, bonuses) + getStatAdjustment(character, "initiativeAdjustment") + character.getExhaustionModifier("check");
}

function buildAuthoritativeDicePlan(
  request: SessionDiceRollRequest,
  character: CharacterTemplate,
  effectiveInitiativeBonus?: number,
): { ok: true; plan: DicePlan } | { ok: false; code: string; message: string } {
  const source = request.source;
  switch (source.type) {
    case "ability":
      return d20Plan(
        "ability",
        character.getExhaustionRollMode("check", request.mode),
        character.getEffectiveAbilityCheckBonus(source.attribute),
      );
    case "skill":
      return d20Plan("skill", character.getExhaustionRollMode("check", request.mode), getAuthoritativeSkillBonus(character, source.skill));
    case "save":
      return d20Plan("save", character.getExhaustionRollMode("save", request.mode), character.getSavingThrowBonus(source.attribute));
    case "initiative":
      return d20Plan("initiative", character.getExhaustionRollMode("check", request.mode), effectiveInitiativeBonus ?? character.getEffectiveInitiative());
    case "spell-attack": {
      const modifier = character.getEffectiveAttributeModifier(source.attribute);
      return d20Plan(
        "spell-attack",
        character.getExhaustionRollMode("attack", request.mode),
        character.getEffectiveSpellAttackBonus(
          source.attribute,
          modifier + character.getProficiencyBonus(),
        ),
      );
    }
    case "weapon-attack": {
      const weapon = findEquippedWeapon(character, source.weaponId);
      if (!weapon) return missingWeapon();
      const attribute = getCharacterWeaponAttackAttribute(character, weapon);
      const proficiency = weapon.proficient && !isWeaponImprovisedGrip(weapon)
        ? character.getProficiencyBonus()
        : 0;
      return d20Plan(
        "attack",
        character.getExhaustionRollMode("attack", request.mode),
        character.getEffectiveWeaponAttackBonus(
          weapon,
          character.getEffectiveAttributeModifier(attribute) + proficiency,
          attribute,
        ),
      );
    }
    case "unarmed-attack":
      return d20Plan("attack", character.getExhaustionRollMode("attack", request.mode), getUnarmedAttackProfile(character).attack);
    case "weapon-damage": {
      const weapon = findEquippedWeapon(character, source.weaponId);
      if (!weapon) return missingWeapon();
      const die = getWeaponDamageDie(weapon) ?? weapon.damage;
      const attribute = getCharacterWeaponAttackAttribute(character, weapon);
      const modifier = character.getEffectiveWeaponDamageBonus(
        weapon,
        character.getEffectiveAttributeModifier(attribute),
        attribute,
      );
      return {
        ok: true,
        plan: {
          kind: "damage",
          mode: "normal",
          groups: [{ quantity: Math.max(1, Math.trunc(die.quantity) || 1), sides: parseDieSides(die.sides) }],
          modifier,
        },
      };
    }
    case "unarmed-damage": {
      const profile = getUnarmedAttackProfile(character);
      const die = profile.damageDie;
      return {
        ok: true,
        plan: {
          kind: "damage",
          mode: "normal",
          groups: die
            ? [{ quantity: Math.max(1, Math.trunc(die.quantity) || 1), sides: parseDieSides(die.sides) }]
            : [],
          modifier: die ? profile.damageBonus : 1 + profile.damageBonus,
        },
      };
    }
    case "manual":
      return {
        ok: false,
        code: "MANUAL_ROLL_ROUTING_ERROR",
        message: "Manual dice expressions must use the manual resolver.",
      };
  }
}

function d20Plan(
  kind: Exclude<SessionDiceRollResult["kind"], "damage" | "manual">,
  mode: SessionDiceRollResult["mode"],
  modifier: number,
): { ok: true; plan: DicePlan } {
  return {
    ok: true,
    plan: {
      kind,
      mode,
      groups: [{ quantity: 1, sides: 20 }],
      modifier,
    },
  };
}

function getAuthoritativeSkillBonus(character: CharacterTemplate, skill: Skill): number {
  const attribute = SKILL_ATTRIBUTES[skill];
  const effective = getEffectiveSkillProficiency(character, skill);
  const proficiencyBonus = character.getProficiencyBonus();

  const baseValue = character.getEffectiveAttributeModifier(attribute)
    + skillProficiencyBonus(effective, proficiencyBonus);

  return character.getEffectiveSkillCheckBonus(
    skill,
    attribute,
    baseValue,
  );
}

function findEquippedWeapon(character: CharacterTemplate, weaponId: string): Weapon | undefined {
  return character.get("equipment").weapons.find((weapon) => weapon.id === weaponId);
}

function missingWeapon(): { ok: false; code: string; message: string } {
  return {
    ok: false,
    code: "WEAPON_NOT_EQUIPPED",
    message: "The requested weapon is not equipped by this character.",
  };
}

function parseDieSides(value: number | string): number {
  const parsed = typeof value === "number"
    ? value
    : Number(String(value).trim().toLowerCase().replace(/^d/, ""));
  if (!Number.isInteger(parsed) || parsed < 2 || parsed > 1000) {
    throw new Error(`Invalid authoritative die sides: ${String(value)}`);
  }
  return parsed;
}

function rollServerDie(sides: number): number {
  const range = 0x1_0000_0000;
  const limit = range - (range % sides);
  const buffer = new Uint32Array(1);
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return (buffer[0] % sides) + 1;
}

const SKILL_ATTRIBUTES: Record<Skill, Attribute> = {
  acrobatics: "dex",
  arcana: "int",
  athletics: "str",
  animalHandling: "wis",
  performance: "cha",
  deception: "cha",
  stealth: "dex",
  history: "int",
  intimidation: "cha",
  insight: "wis",
  investigation: "int",
  medicine: "wis",
  nature: "int",
  perception: "wis",
  persuasion: "cha",
  sleightOfHand: "dex",
  religion: "int",
  survival: "wis",
};

function hydrateCharacterForRest(
  state: SessionAbilityState,
  hp: SessionHpState,
  conditions: SessionConditionsState,
  runtimeConfig?: SessionRuntimeConfigSnapshot | null,
): CharacterTemplate {
  let character = CharacterTemplate.fromJSON(state.character as Partial<CharacterTemplateProps>);
  const sheet = character.get("sheet");
  const hitDice = Object.fromEntries(
    Object.entries(hp.hitDice).flatMap(([side, pool]) => pool ? [[side, {
      current: { quantity: pool.current, sides: side },
      max: { quantity: pool.max, sides: side },
    }]] : []),
  ) as typeof sheet.HP.hitDice;

  character = character.withPatch({
    sheet: {
      ...sheet,
      attributes: hp.attributesInitialized ? { ...hp.attributes } : sheet.attributes,
      savingThrowProficiencies: hp.savingThrowsInitialized ? { ...hp.savingThrows } : sheet.savingThrowProficiencies,
      skills: hp.skillsInitialized ? { ...hp.skills } : sheet.skills,
      stats: hp.statsInitialized ? {
        ...sheet.stats,
        armorClassAdjustment: hp.stats.armorClassAdjustment,
        initiativeAdjustment: hp.stats.initiativeAdjustment,
        mobilityAdjustment: hp.stats.mobilityAdjustment,
        passivePerceptionAdjustment: hp.stats.passivePerceptionAdjustment,
        exhaustion: hp.stats.exhaustion,
        inspiration: hp.stats.inspiration,
        experience: hp.stats.experience,
      } : sheet.stats,
      HP: {
        ...sheet.HP,
        current: hp.current,
        temporary: hp.temporary,
        max: hp.max,
        currentMax: hp.currentMax,
        hitDice,
      },
    },
  });
  return withCharacterConditions(character, conditions.conditions as any)
    .withExhaustionRules(runtimeConfig?.config.restRules?.exhaustion);
}

function sessionHpFromCharacter(character: CharacterTemplate, previous: SessionHpState): SessionHpState {
  const sheet = character.get("sheet");
  const rawHp = sheet.HP;
  const currentMax = getCurrentMaxHp(character);
  const hitDice = Object.fromEntries(
    Object.entries(rawHp.hitDice).flatMap(([side, pool]) =>
      pool ? [[side, { current: pool.current.quantity, max: pool.max.quantity }]] : [],
    ),
  ) as SessionHpState["hitDice"];

  return {
    ...previous,
    current: rawHp.current,
    temporary: rawHp.temporary,
    max: rawHp.max,
    currentMax,
    maxHpBonus: character.getEffectiveMaxHp() - currentMax,
    hitDice,
    stats: {
      armorClassAdjustment: sheet.stats.armorClassAdjustment ?? 0,
      initiativeAdjustment: sheet.stats.initiativeAdjustment ?? 0,
      mobilityAdjustment: sheet.stats.mobilityAdjustment ?? 0,
      passivePerceptionAdjustment: sheet.stats.passivePerceptionAdjustment ?? 0,
      exhaustion: sheet.stats.exhaustion ?? 0,
      inspiration: sheet.stats.inspiration ?? false,
      experience: sheet.stats.experience ?? 0,
    },
    statsInitialized: true,
    attributes: { ...previous.attributes },
    savingThrows: { ...previous.savingThrows },
    skills: { ...previous.skills },
    revision: previous.revision + 1,
  };
}

function runtimeDefinitionsForCharacter(
  character: CharacterTemplate,
  runtimeConfig: SessionRuntimeConfigSnapshot,
  characterId: string,
): CustomSystemDefinition[] {
  const configured = runtimeConfig.config.characters.find((entry) => entry.characterId === characterId);
  if (!configured) return [];
  const installations = new Map(
    configured.customSystems
      .filter((entry) => entry.enabled)
      .map((entry) => [entry.systemId, entry]),
  );
  const states = new Map(
    (character.get("sheet").customSystems ?? []).map((state) => [state.systemId, state]),
  );

  return runtimeConfig.config.customSystems.filter((definition) => {
    const installation = installations.get(definition.id);
    const state = states.get(definition.id);
    return Boolean(
      installation
      && state?.enabled
      && installation.systemVersion === definition.version
      && state.systemVersion === installation.systemVersion,
    );
  });
}

function isLongRestSelection(value: unknown): value is LongRestSupplySelection[] {
  return Array.isArray(value) && value.every((entry) =>
    Boolean(entry)
    && typeof entry === "object"
    && typeof (entry as { itemId?: unknown }).itemId === "string"
    && (entry as { itemId: string }).itemId.trim().length > 0
    && typeof (entry as { portions?: unknown }).portions === "number"
    && Number.isFinite((entry as { portions: number }).portions)
    && (entry as { portions: number }).portions > 0,
  );
}
