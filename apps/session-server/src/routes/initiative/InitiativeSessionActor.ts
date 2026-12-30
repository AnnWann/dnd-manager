import { normalizeCompendiumCreature } from "../../../../web/src/models/creatures/CompendiumCreature";
import { applyCreatureWear, normalizeCreatureWear, normalizeWearRequest, restRecordedCreature, validateWearFormula } from "../../../../web/src/shared/creatures/creatureWear";
import { isDamageBonusFilter } from "../../../../web/src/models/bonuses/DamageBonus";
import type { Bonus } from "../../../../web/src/models/bonuses/Bonus";
import { rollCreatureHitPoints, rollOrdinaryCreatureInitiativeHp } from "../../../../web/src/models/creatures/CreatureHitDice";
import { creatureDefeatXp } from "../../../../web/src/models/creatures/CreatureChallenge";
import { canControlCompanion, hasPersistentCompanionState } from "../../../../web/src/shared/session-runtime/companionRuntime";
import { MAX_CHARACTER_STATE_LOG_RECORDS } from "../characters/sheet/characterState";
import type { SessionAbilityState } from "../characters/abilities/abilityProtocol";
import type { SessionCondition, SessionConditionsState, SessionConnection, SessionHpState } from "../session/protocol";
import {
  characterScope,
  commitSessionMutation,
  createSessionLogRecord,
  readSessionLog,
} from "../session/sessionLog";
import { readRuntimeConfig } from "../session/runtimeConfigAccess";
import type { CompanionState } from "../../../../web/src/shared/session-runtime/companionRuntime";
import { synchronizeCompanionInitiative } from "./companionInitiativeSync";
import { broadcastVisibilityFiltered, sendVisibilityFiltered } from "../session/visibilityDelivery";
import { runCustomSystemAutomations } from "../../../../web/src/lib/customSystems/CustomAutomationRuntime";
import type { CustomSystemEventType } from "../../../../web/src/models/customSystems/CustomAutomationDefinition";
import type { CustomSystemDefinition } from "../../../../web/src/models/customSystems/CustomSystemDefinition";
import {
  CharacterTemplate,
  type CharacterTemplateProps,
} from "../../../../web/src/models/characters/CharacterTemplate";
import { getEffectiveDamageAffinities } from "../../../../web/src/models/characters/characterDamageAffinities";
import type { CharacterCondition } from "../../../../web/src/models/characters/CharacterCondition";
import type { SessionRuntimeConfigSnapshot } from "../../../../web/src/shared/session-runtime/sessionRuntimeConfig";
import { resolveDamage, normalizeDamageAffinities, type DamageAffinity } from "../../../../web/src/models/combat/Damage";
import { getCreatureEffectiveArmorClass } from "../../../../web/src/models/creatures/CreatureCombatRuntime";
import {
  addInitiativeEntries,
  advanceInitiativeTurn,
  applyInitiativeCondition,
  canTradeConsecutiveAllies,
  createInitiativeSession,
  endInitiativeCombat,
  normalizeInitiativeSession,
  removeInitiativeCondition,
  removeInitiativeEntry,
  rewindInitiativeTurn,
  sortInitiativeEntries,
  startInitiativeCombat,
  tradeConsecutiveAllies,
  updateInitiativeEntry,
  sharedCombatantEntryIds,
  synchronizeSharedCombatantState,
  type InitiativeEntry,
  type InitiativeSession,
  type NewInitiativeEntry,
} from "../../../../web/src/models/initiative/Initiative";
import {
  parseInitiativeClientMessage,
  type SessionInitiativeOperation,
  type SessionInitiativeState,
} from "./initiativeProtocol";
import {
  linkedCharacterIdForInitiativeEntry,
  projectInitiativeSessionFromCharacterState,
  synchronizeInitiativeEditsToCharacterState,
} from "./initiativeCharacterProjection";
import {
  COMPENDIUM_SOURCE_PREFIX,
  creatureIdFromSourceId,
  projectInitiativeSessionFromCreatureState,
} from "./initiativeCreatureProjection";

export const INITIATIVE_STATE_KEY = "initiative-state";
export const INITIATIVE_SHARED_SCOPE = "initiative:shared";
const ABILITIES_STATE_KEY = "abilities-state";
const COMPANIONS_STATE_KEY = "companions-state";
const HP_STATE_KEY = "hp-state";
const CONDITIONS_STATE_KEY = "conditions-state";

type InitiativeAutomationEvent = {
  event: CustomSystemEventType;
  characterIds: string[];
};

export class SessionActor {
  declare protected readonly ctx: DurableObjectState;

  async webSocketMessage(webSocket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
    const parsed = parseInitiativeClientMessage(raw);
    if (!parsed) return;

    const connection = readConnection(webSocket);
    if (!connection) {
      webSocket.close(1011, "Missing connection attachment");
      return;
    }
    connection.lastHeartbeatAt = Date.now();
    webSocket.serializeAttachment(connection);

    if (
      connection.role !== "MASTER" &&
      !(
        parsed.type === "session.initiative.operation" &&
        parsed.operation.type === "initiative.deathSaves.set"
      )
    ) {
      sendError(webSocket, "MASTER_REQUIRED", "Only the MASTER can mutate initiative state.");
      return;
    }

    if (parsed.type === "session.initiative.initialize") {
      const { state, created } = await this.ctx.storage.transaction(async transaction => {
        const current = await readInitiativeState(transaction);
        if (current.initialized) return { state: current, created: false };
        const normalized = normalizeInitiativeSession(parsed.session as Partial<InitiativeSession>);
        normalized.wearInstances = (current.session as Partial<InitiativeSession>).wearInstances;
        normalized.entries = normalized.entries.map(entry => {
          const { wear: _wear, wearRequest: _wearRequest, wearInstanceId: _wearInstanceId, ...input } = entry;
          return input;
        });
        const state: SessionInitiativeState = {
          initialized: true,
          revision: current.revision,
          session: normalized as unknown as Record<string, unknown>,
        };
        await transaction.put(INITIATIVE_STATE_KEY, state);
        return { state, created: true };
      });
      if (created) broadcastVisibilityFiltered(this.ctx.getWebSockets(), { type: "session.initiative.snapshot", state });
      else sendVisibilityFiltered(webSocket, { type: "session.initiative.snapshot", state });
      return;
    }

    if (parsed.type === "session.creature.prepareOnMap") {
      await this.prepareCreatureOnMap(webSocket, parsed);
      return;
    }

    await this.handleOperation(webSocket, connection, parsed.operation);
  }

  private async prepareCreatureOnMap(
    webSocket: WebSocket,
    request: { creature: Record<string, unknown>; entries: Record<string, unknown>[] },
  ): Promise<void> {
    const { state, error } = await this.ctx.storage.transaction(async transaction => {
      const [current, runtimeConfig] = await Promise.all([
        readInitiativeState(transaction),
        readRuntimeConfig(transaction),
      ]);
      const prepared = prepareMapCreatureState(current, runtimeConfig, request.creature, request.entries);
      if (!prepared.ok) return { error: prepared };
      await transaction.put(INITIATIVE_STATE_KEY, prepared.state);
      return { state: prepared.state };
    });
    if (error) {
      sendError(webSocket, error.code, error.message);
      return;
    }
    // The archive is master-only and does not change the combat roster.
    for (const socket of this.ctx.getWebSockets()) {
      if (readConnection(socket)?.role === "MASTER") {
        sendVisibilityFiltered(socket, { type: "session.initiative.updated", state });
      }
    }
  }

  private async handleOperation(
    webSocket: WebSocket,
    connection: SessionConnection,
    operation: SessionInitiativeOperation,
  ): Promise<void> {
    const [state, abilities, hp, conditions, runtimeConfig, log] = await Promise.all([
      readInitiativeState(this.ctx.storage),
      this.ctx.storage.get<Record<string, SessionAbilityState>>(ABILITIES_STATE_KEY).then((value) => value ?? {}),
      this.ctx.storage.get<Record<string, SessionHpState>>(HP_STATE_KEY).then((value) => value ?? {}),
      this.ctx.storage.get<Record<string, SessionConditionsState>>(CONDITIONS_STATE_KEY).then((value) => value ?? {}),
      readRuntimeConfig(this.ctx.storage),
      readSessionLog(this.ctx.storage),
    ]);
    if (!state.initialized) {
      sendError(webSocket, "INITIATIVE_STATE_NOT_INITIALIZED", "Initiative has not been initialized by the MASTER.");
      return;
    }

    const current = projectInitiativeSessionFromCreatureState(
      normalizeInitiativeSession(state.session as Partial<InitiativeSession>), runtimeConfig,
    ).session;
    if (connection.role !== "MASTER" && operation.type === "initiative.deathSaves.set") {
      const entry = current.entries.find((candidate) => candidate.id === operation.entryId);
      const linkedCharacterId = linkedCharacterIdForInitiativeEntry(entry);
      const linkedHp = linkedCharacterId ? hp[linkedCharacterId] : undefined;
      if (
        !entry ||
        entry.sourceType !== "character" ||
        !linkedCharacterId ||
        linkedHp?.ownerUserId !== connection.userId ||
        !current.deathSaveOwnerCanEdit
      ) {
        sendError(webSocket, "DEATH_SAVES_ACCESS_DENIED", "This player cannot edit these death saves.");
        return;
      }
    }

    const before = structuredClone(state);
    const result = applyInitiativeOperation(current, operation, runtimeConfig, abilities, conditions);
    if (!result.ok) {
      sendError(webSocket, result.code, result.message);
      return;
    }

    const sourceSync = synchronizeInitiativeEditsToCharacterState(
      current,
      result.session,
      { abilities, hp, conditions },
    );
    if (!sourceSync.ok) {
      sendError(webSocket, sourceSync.code, sourceSync.message);
      return;
    }
    let nextSession = sourceSync.session;
    if (operation.type === "initiative.customAction.execute") {
      enrichCustomInitiativeActionConditions(
        operation,
        runtimeConfig,
        current,
        conditions,
        sourceSync.previousConditions,
      );
    }

    const previousAbilities: Record<string, SessionAbilityState> = {};
    const changedAbilityIds = new Set<string>();

    const deathSaveEntry = operation.type === "initiative.deathSaves.set"
      ? nextSession.entries.find((entry) => entry.id === operation.entryId)
      : operation.type === "initiative.entry.update" && "deathSaves" in operation.patch
        ? nextSession.entries.find((entry) => entry.id === operation.entryId)
        : undefined;
    const deathSaveCharacterId = linkedCharacterIdForInitiativeEntry(deathSaveEntry);
    if (deathSaveEntry?.deathSaves && deathSaveCharacterId) {
      const storedAbility = abilities[deathSaveCharacterId];
      if (storedAbility?.initialized) {
        previousAbilities[deathSaveCharacterId] = structuredClone(storedAbility);
        const character = CharacterTemplate.fromJSON(
          storedAbility.character as Partial<CharacterTemplateProps>,
        );
        const updatedCharacter = character.with("deathSaves", {
          ...deathSaveEntry.deathSaves,
        });
        abilities[deathSaveCharacterId] = {
          characterId: deathSaveCharacterId,
          character: updatedCharacter.toJSON() as unknown as Record<string, unknown>,
          initialized: true,
          revision: storedAbility.revision + 1,
        };
        changedAbilityIds.add(deathSaveCharacterId);
      }
    }

    if (runtimeConfig) {
      try {
        const events = initiativeAutomationEvents(current, nextSession, operation);
        for (const { event, characterIds } of events) {
          for (const characterId of characterIds) {
            const storedAbility = abilities[characterId];
            const storedHp = hp[characterId];
            if (!storedAbility?.initialized || !storedHp) continue;

            if (!previousAbilities[characterId]) {
              previousAbilities[characterId] = structuredClone(storedAbility);
            }

            const character = hydrateCharacterForAutomation(storedAbility, storedHp);
            const definitions = runtimeDefinitionsForCharacter(character, runtimeConfig, characterId);
            if (!definitions.length) continue;
            const automation = runCustomSystemAutomations(character, definitions, event);
            if (!automation.applied.length) continue;

            abilities[characterId] = {
              characterId,
              character: automation.character.toJSON() as unknown as Record<string, unknown>,
              initialized: true,
              revision: storedAbility.revision + 1,
            };
            changedAbilityIds.add(characterId);
          }
        }
      } catch (error) {
        sendError(
          webSocket,
          "CUSTOM_AUTOMATION_REJECTED",
          error instanceof Error ? error.message : "An initiative custom automation failed.",
        );
        return;
      }
    }

    const storedCompanions = (await this.ctx.storage.get<Record<string, CompanionState>>(COMPANIONS_STATE_KEY)) ?? {};
    const companionSync = synchronizeCompanionInitiative(current, nextSession, runtimeConfig, storedCompanions);
    nextSession = companionSync.session;

    nextSession = projectInitiativeSessionFromCharacterState(
      nextSession,
      { abilities, hp, conditions },
    ).session;
    nextSession = projectInitiativeSessionFromCreatureState(
      nextSession,
      runtimeConfig,
    ).session;
    let experienceAward: { perCharacter: number; recipientCount: number } | undefined;
    if (connection.role === "MASTER" && runtimeConfig && (runtimeConfig.config.progression?.mode ?? "xp") === "xp"
      && operation.type === "initiative.entry.update" && operation.patch.defeatReason === "manual") {
      const previous = current.entries.find(entry => entry.id === operation.entryId);
      const defeated = nextSession.entries.find(entry => entry.id === operation.entryId);
      const creature = findRuntimeCreature(runtimeConfig, defeated?.sourceId);
      const combatantIds = new Set(sharedCombatantEntryIds(nextSession, operation.entryId));
      if (creature && defeated?.defeated && defeated.defeatReason === "manual"
        && !(previous?.defeated && previous.defeatReason === "manual")
        && !current.entries.some(entry => combatantIds.has(entry.id) && entry.defeatXpAwarded)) {
        const recipients = new Set<string>();
        for (const entry of nextSession.entries) {
          if (entry.sourceType !== "character") continue;
          const id = linkedCharacterIdForInitiativeEntry(entry);
          if (id && hp[id]?.statsInitialized && runtimeConfig.config.characters.some(character => character.characterId === id && character.type === "pc")) {
            recipients.add(id);
          }
        }
        const perCharacter = recipients.size ? Math.floor(creatureDefeatXp(creature) / recipients.size) : 0;
        if (perCharacter > 0) {
          for (const id of recipients) {
            const recipient = hp[id];
            sourceSync.previousHp[id] ??= structuredClone(recipient);
            hp[id] = {
              ...recipient,
              stats: { ...recipient.stats, experience: Math.min(Number.MAX_SAFE_INTEGER, recipient.stats.experience + perCharacter) },
              revision: recipient.revision + 1,
            };
            sourceSync.changedHpIds.add(id);
          }
          nextSession = { ...nextSession, entries: nextSession.entries.map(entry =>
            combatantIds.has(entry.id) ? { ...entry, defeatXpAwarded: true } : entry) };
          experienceAward = { perCharacter, recipientCount: recipients.size };
        }
      }
    }

    state.session = nextSession as unknown as Record<string, unknown>;
    state.revision += 1;
    const changedCharacterIds = new Set([
      ...changedAbilityIds,
      ...sourceSync.changedHpIds,
      ...sourceSync.changedConditionIds,
    ]);
    const affectedScopes = [
      INITIATIVE_SHARED_SCOPE,
      ...Array.from(changedCharacterIds, characterScope),
    ];
    const record = createSessionLogRecord({
      actorId: connection.userId,
      operation: result.operation.type === "initiative.entry.update"
        ? { ...result.operation, experienceAward }
        : result.operation,
      affectedScopes,
      reverseOperation: {
        type: "session.initiative.restore",
        characterId: "session",
        affectedScopes,
        snapshot: before,
        ...(changedAbilityIds.size
          ? {
              abilities: Object.fromEntries(
                Array.from(changedAbilityIds).map((characterId) => [
                  characterId,
                  previousAbilities[characterId],
                ]),
              ),
            }
          : {}),
        ...(sourceSync.changedHpIds.size ? { hp: sourceSync.previousHp } : {}),
        ...(sourceSync.changedConditionIds.size ? { conditions: sourceSync.previousConditions } : {}),
      },
    });

    const writes: Record<string, unknown> = { [INITIATIVE_STATE_KEY]: state };
    if (companionSync.changedIds.length) writes[COMPANIONS_STATE_KEY] = companionSync.companions;
    if (changedAbilityIds.size) writes[ABILITIES_STATE_KEY] = abilities;
    if (sourceSync.changedHpIds.size) writes[HP_STATE_KEY] = hp;
    if (sourceSync.changedConditionIds.size) writes[CONDITIONS_STATE_KEY] = conditions;
    await commitSessionMutation(this.ctx.storage, this.ctx.getWebSockets(), {
      writes,
      record,
      currentLog: log,
      maxRecords: MAX_CHARACTER_STATE_LOG_RECORDS,
    });
    broadcastVisibilityFiltered(this.ctx.getWebSockets(), { type: "session.initiative.updated", state });
    for (const creatureId of companionSync.changedIds) {
      const creature = runtimeConfig?.config.creatureCompendium.find(item => item.id === creatureId);
      if (!creature || !hasPersistentCompanionState(creature)) continue;
      const payload = JSON.stringify({ type: "session.companions.updated", companion: companionSync.companions[creatureId] });
      for (const socket of this.ctx.getWebSockets()) {
        try {
          const recipient = socket.deserializeAttachment() as SessionConnection | null;
          if (recipient && canControlCompanion(creature, recipient.role, recipient.userId)) socket.send(payload);
        } catch { /* stale socket */ }
      }
    }
    for (const characterId of changedAbilityIds) {
      broadcastVisibilityFiltered(this.ctx.getWebSockets(), {
        type: "session.abilities.updated",
        character: abilities[characterId],
      });
    }
    for (const characterId of sourceSync.changedHpIds) {
      broadcastVisibilityFiltered(this.ctx.getWebSockets(), {
        type: "session.hp.updated",
        character: hp[characterId],
      });
    }
    for (const characterId of sourceSync.changedConditionIds) {
      broadcastVisibilityFiltered(this.ctx.getWebSockets(), {
        type: "session.conditions.updated",
        character: conditions[characterId],
      });
    }
  }
}

export async function readInitiativeState(storage: Pick<DurableObjectStorage, "get">): Promise<SessionInitiativeState> {
  return (await storage.get<SessionInitiativeState>(INITIATIVE_STATE_KEY)) ?? {
    initialized: false,
    revision: 0,
    session: emptyInitiativeSession() as unknown as Record<string, unknown>,
  };
}

function initiativeAutomationEvents(
  before: InitiativeSession,
  after: InitiativeSession,
  operation: SessionInitiativeOperation,
): InitiativeAutomationEvent[] {
  const beforeParticipants = characterSourceIds(before.entries);
  const afterParticipants = characterSourceIds(after.entries);
  const events: InitiativeAutomationEvent[] = [];

  if (operation.type === "initiative.combat.start") {
    if (afterParticipants.length) {
      events.push({ event: "combatStarted", characterIds: afterParticipants });
      events.push({ event: "roundStarted", characterIds: afterParticipants });
    }
    const active = activeCharacterId(after);
    if (active) events.push({ event: "turnStarted", characterIds: [active] });
    return events;
  }

  if (operation.type === "initiative.combat.end") {
    const active = activeCharacterId(before);
    if (active) events.push({ event: "turnEnded", characterIds: [active] });
    if (beforeParticipants.length) {
      events.push({ event: "combatEnded", characterIds: beforeParticipants });
    }
    return events;
  }

  if (operation.type === "initiative.turn.next") {
    const ending = activeCharacterId(before);
    if (ending) events.push({ event: "turnEnded", characterIds: [ending] });
    if (after.round > before.round && beforeParticipants.length) {
      events.push({ event: "roundEnded", characterIds: beforeParticipants });
      events.push({ event: "roundStarted", characterIds: afterParticipants });
    }
    const starting = activeCharacterId(after);
    if (starting) events.push({ event: "turnStarted", characterIds: [starting] });
  }

  // Rewinding/resetting initiative is administrative state correction. It must
  // not replay gameplay automations and duplicate their effects.
  return events;
}

function activeCharacterId(session: InitiativeSession): string | null {
  const entry = session.entries.find((candidate) => candidate.id === session.activeEntryId);
  return entry?.sourceType === "character" && entry.sourceId?.trim()
    ? entry.sourceId.trim()
    : null;
}

function characterSourceIds(entries: InitiativeEntry[]): string[] {
  return Array.from(new Set(
    entries.flatMap((entry) =>
      entry.sourceType === "character" && entry.sourceId?.trim()
        ? [entry.sourceId.trim()]
        : [],
    ),
  ));
}

function hydrateCharacterForAutomation(
  state: SessionAbilityState,
  hp: SessionHpState,
): CharacterTemplate {
  const character = CharacterTemplate.fromJSON(state.character as Partial<CharacterTemplateProps>);
  const sheet = character.get("sheet");
  return character.withPatch({
    sheet: {
      ...sheet,
      attributes: hp.attributesInitialized ? { ...hp.attributes } : sheet.attributes,
      savingThrowProficiencies: hp.savingThrowsInitialized
        ? { ...hp.savingThrows }
        : sheet.savingThrowProficiencies,
      skills: hp.skillsInitialized ? { ...hp.skills } : sheet.skills,
      stats: hp.statsInitialized
        ? {
            ...sheet.stats,
            armorClassAdjustment: hp.stats.armorClassAdjustment,
            initiativeAdjustment: hp.stats.initiativeAdjustment,
            mobilityAdjustment: hp.stats.mobilityAdjustment,
            passivePerceptionAdjustment: hp.stats.passivePerceptionAdjustment,
            exhaustion: hp.stats.exhaustion,
            inspiration: hp.stats.inspiration,
            experience: hp.stats.experience,
          }
        : sheet.stats,
      HP: {
        ...sheet.HP,
        current: hp.current,
        temporary: hp.temporary,
        max: hp.max,
        currentMax: hp.currentMax,
      },
    },
  });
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

function enrichCustomInitiativeActionConditions(
  operation: Extract<SessionInitiativeOperation, { type: "initiative.customAction.execute" }>,
  runtimeConfig: SessionRuntimeConfigSnapshot | null,
  before: InitiativeSession,
  conditions: Record<string, SessionConditionsState>,
  previousConditions: Record<string, SessionConditionsState>,
): void {
  const system = runtimeConfig?.config.customSystems.find((definition) => definition.id === operation.systemId);
  const action = system?.actions?.find((candidate) => candidate.id === operation.actionId);
  if (!system || !action) return;
  const additions = (action.conditionChanges ?? []).filter((change) => change.operation === "add");
  if (!additions.length) return;

  for (const entryId of operation.entryIds) {
    const entry = before.entries.find((candidate) => candidate.id === entryId);
    const characterId = linkedCharacterIdForInitiativeEntry(entry);
    if (!characterId) continue;
    const state = conditions[characterId];
    const previous = previousConditions[characterId];
    if (!state?.initialized || !previous?.initialized) continue;

    const previousIds = new Set(previous.conditions.map((condition) => condition.id));
    const unmatched = state.conditions.filter((condition) =>
      !previousIds.has(condition.id)
      && condition.linkedCombatantId === entryId,
    );
    const used = new Set<string>();

    for (const change of additions) {
      const condition = unmatched.find((candidate) =>
        !used.has(candidate.id)
        && normalizeName(candidate.name) === normalizeName(change.name),
      );
      if (!condition) continue;
      used.add(condition.id);
      condition.description = change.description ?? condition.description;
      condition.behavior = change.behavior ?? condition.behavior;
      condition.source = change.source ?? system.name;
      condition.notes = change.notes ?? condition.notes;
      condition.tags = change.tags ? [...change.tags] : condition.tags;
      if (change.bonuses) condition.bonuses = structuredClone(change.bonuses);
      if (change.sourceCharacterId) condition.sourceCharacterId = change.sourceCharacterId;
      condition.duration = richCustomConditionDuration(change.duration, condition.duration);
    }
  }
}

function richCustomConditionDuration(
  duration: import("../../../../web/src/models/characters/CharacterCondition").CharacterConditionDuration & { amount?: number } | undefined,
  fallback: SessionCondition["duration"],
): SessionCondition["duration"] {
  if (!duration) return fallback;
  const { amount, ...rich } = duration;
  const normalizedAmount = typeof amount === "number" && Number.isFinite(amount)
    ? Math.max(0, Math.trunc(amount))
    : undefined;
  return {
    ...rich,
    ...(rich.total === undefined && normalizedAmount !== undefined ? { total: normalizedAmount } : {}),
    ...(rich.remaining === undefined && normalizedAmount !== undefined ? { remaining: normalizedAmount } : {}),
  } as SessionCondition["duration"];
}

export function prepareMapCreatureState(
  state: SessionInitiativeState,
  runtimeConfig: SessionRuntimeConfigSnapshot | null,
  rawCreature: Record<string, unknown>,
  entries: Record<string, unknown>[],
) {
  const creatureId = optionalString(rawCreature.id);
  if (!creatureId || !entries.length || entries.some(entry => entry.sourceId !== `compendium:${creatureId}`)) {
    return { ok: false, code: "CREATURE_MAP_INVALID", message: "A criatura do mapa não corresponde ao compêndio." } as const;
  }
  const current = normalizeInitiativeSession(state.session as Partial<InitiativeSession>);
  const creature = findRuntimeCreature(runtimeConfig, `compendium:${creatureId}`) ?? normalizeCompendiumCreature(rawCreature);
  if (hasPersistentCompanionState(creature) || entries.some(entry => {
    const wear = normalizeWearRequest(entry.wearRequest);
    return !wear.mode && !wear.safe;
  })) {
    return { ok: false, code: "CREATURE_MAP_WEAR_INVALID", message: "A criatura do mapa precisa de uma condição inicial válida." } as const;
  }
  const result = applyInitiativeOperation(current, {
    type: "initiative.entries.add", characterId: "session", wearOnly: true, entries,
  }, runtimeConfig, {}, {}, creature);
  if (!result.ok) return result;
  return { ok: true, state: {
    ...state,
    revision: state.revision + 1,
    session: result.session as unknown as Record<string, unknown>,
  } } as const;
}

export function applyInitiativeOperation(
  current: InitiativeSession,
  operation: SessionInitiativeOperation,
  runtimeConfig: SessionRuntimeConfigSnapshot | null,
  abilities: Record<string, SessionAbilityState>,
  conditions: Record<string, SessionConditionsState>,
  mapCreature?: ReturnType<typeof normalizeCompendiumCreature>,
): { ok: true; session: InitiativeSession; operation: SessionInitiativeOperation } | { ok: false; code: string; message: string } {
  if (current.wearInstances) {
    const wearInstances = { ...current.wearInstances };
    for (const entry of current.entries) {
      if (entry.wearInstanceId && Object.hasOwn(wearInstances, entry.wearInstanceId)) {
        wearInstances[entry.wearInstanceId] = entry;
      }
    }
    current = { ...current, wearInstances };
  }
  switch (operation.type) {
    case "initiative.entries.add": {
      if (!operation.entries.length || operation.entries.length > 50) return invalid("INITIATIVE_ENTRIES_INVALID", "Add between 1 and 50 initiative entries at a time.");
      const inputs = operation.entries.flatMap((entry) => normalizeEntryInput(entry));
      if (inputs.length !== operation.entries.length) return invalid("INITIATIVE_ENTRY_INVALID", "One or more initiative entries are invalid.");
      const existingIds = new Set(current.entries.map((entry) => entry.id));
      const requestedIds = inputs.flatMap(entry => entry.id ? [entry.id] : []);
      if (!operation.wearOnly && requestedIds.length === inputs.length
        && inputs.every(input => input.id && current.entries.some(entry =>
          entry.id === input.id && entry.sourceId === input.sourceId && entry.wearInstanceId,
        ))) return { ok: true, session: current, operation: { ...operation, entries: [] } };
      if (!operation.wearOnly && (new Set(requestedIds).size !== requestedIds.length || requestedIds.some(id => existingIds.has(id)))) {
        return invalid("INITIATIVE_ENTRY_ID_CONFLICT", "Initiative entry IDs must be unique.");
      }
      const rolledUniqueHp = new Map<string, number>();
      const settings = normalizeCreatureWear(runtimeConfig?.config.creatureWear);
      if (operation.wearRest && !operation.wearOnly) return invalid("CREATURE_WEAR_REST", "A recorded rest cannot add initiative entries.");
      const wearInstances = { ...current.wearInstances };
      let sharedRequest: ReturnType<typeof normalizeWearRequest> | undefined;
      let sharedRoll: number | undefined;
      for (const input of inputs) {
        const creature = mapCreature ?? findRuntimeCreature(runtimeConfig, input.sourceId);
        if (creature && hasPersistentCompanionState(creature)) continue;
        const id = creature?.unique ? `unique:${creature.id}` : input.wearInstanceId ?? input.id ?? crypto.randomUUID();
        const previous = Object.hasOwn(wearInstances, id) ? wearInstances[id] : undefined;
        if (previous && previous.sourceId !== input.sourceId) return invalid("CREATURE_INSTANCE_CONFLICT", "This instance belongs to another creature.");
        if (operation.wearRest) {
          if (!creature || !previous || previous.defeated) return invalid("CREATURE_WEAR_REST", "Only living creatures with a recorded state can rest.");
          const rested = restRecordedCreature(previous, creature, runtimeConfig?.config.restRules);
          const { currentHp, maxHp, temporaryHp, wear, creatureSpellResources, creatureFeatureResources } = rested;
          Object.assign(input, { wearInstanceId: id, currentHp, maxHp, temporaryHp, wear, creatureSpellResources, creatureFeatureResources });
          wearInstances[id] = rested;
          continue;
        }
        if (previous && !operation.resetWear) {
          if (!operation.wearOnly && current.entries.some(entry => entry.wearInstanceId === id)) {
            return invalid("CREATURE_INSTANCE_ACTIVE", "This creature already has an active initiative entry.");
          }
          Object.assign(input, {
            wearInstanceId: id, wear: previous.wear, maxHp: previous.maxHp, currentHp: previous.currentHp,
            temporaryHp: previous.temporaryHp, defeated: previous.defeated, downed: previous.downed,
            defeatReason: previous.defeatReason, defeatXpAwarded: previous.defeatXpAwarded,
            conditions: previous.conditions, creatureSpellResources: previous.creatureSpellResources,
            creatureFeatureResources: previous.creatureFeatureResources,
          });
          continue;
        }
        if (!creature) continue;
        if (!operation.resetWear && (!creature.unique || current.rollCreatureHp)) {
          const key = creature.unique ? id : undefined;
          const existing = key && input.combatantId
            ? current.entries.find(entry => entry.sourceId === input.sourceId && entry.combatantId === input.combatantId)
            : undefined;
          if (existing) {
            input.maxHp = existing.maxHp;
            input.currentHp = existing.currentHp;
          } else {
            const hp = creature.unique
              ? (key ? rolledUniqueHp.get(key) : undefined) ?? rollCreatureHitPoints(creature.hitDice)
              : rollOrdinaryCreatureInitiativeHp(creature);
            if (hp !== undefined) {
              if (key) rolledUniqueHp.set(key, hp);
              input.maxHp = hp;
              input.currentHp = hp;
            }
          }
        }
        const request = normalizeWearRequest(input.wearRequest);
        if (!request.mode && !request.safe) continue;
        if (!request.safe && request.mode === "automatic" && validateWearFormula(settings.formula)) {
          return invalid("CREATURE_WEAR_FORMULA", "Invalid creature wear formula.");
        }
        if (Object.keys(wearInstances).length >= 2000 && !previous) return invalid("CREATURE_INSTANCE_LIMIT", "The session has reached its creature instance limit.");
        const shared = request.shared === true && request.mode === "automatic" && !request.safe;
        if (shared && !sharedRequest) sharedRequest = request;
        const effectiveRequest = shared && sharedRequest
          ? { ...request, mode: sharedRequest.mode, safe: sharedRequest.safe, condition: sharedRequest.condition, modifiers: sharedRequest.modifiers, manual: sharedRequest.manual, hpPercent: sharedRequest.hpPercent, resourcePercent: sharedRequest.resourcePercent }
          : request;
        input.wearInstanceId = id;
        delete input.wearRequest;
        if (operation.resetWear && previous) input.maxHp = previous.maxHp;
        if (operation.resetWear) { input.defeated = false; input.downed = false; }
        const digitalDiceEnabled = runtimeConfig?.config.diceRollingEnabled !== false;
        if (!digitalDiceEnabled && !effectiveRequest.safe && effectiveRequest.mode === "automatic") {
          return invalid("CREATURE_WEAR_DICE_DISABLED", "Select a manual condition when digital rolls are disabled.");
        }
        input.wear = applyCreatureWear(input, creature, settings, effectiveRequest, shared ? sharedRoll : undefined);
        if (shared) sharedRoll ??= input.wear.roll;
        wearInstances[id] = { ...input };
      }
      for (const input of inputs) delete input.wearRequest;
      const wearSession = Object.keys(wearInstances).length ? { ...current, wearInstances } : current;
      if (operation.wearOnly) {
        const entries = operation.resetWear || operation.wearRest ? wearSession.entries.map(entry => {
          const replacement = inputs.find(input => input.wearInstanceId && input.wearInstanceId === entry.wearInstanceId);
          return replacement ? {
            ...entry, wear: replacement.wear, currentHp: replacement.currentHp, maxHp: replacement.maxHp, temporaryHp: replacement.temporaryHp,
            defeated: false, downed: false, defeatReason: undefined, creatureSpellResources: replacement.creatureSpellResources,
            creatureFeatureResources: replacement.creatureFeatureResources,
          } : entry;
        }) : wearSession.entries;
        return { ok: true, session: { ...wearSession, entries }, operation: { ...operation, entries: [] } };
      }
      const session = current.started
        ? addEntriesDuringCombat(wearSession, inputs)
        : addInitiativeEntries(wearSession, inputs);
      const addedEntries = session.entries.filter((entry) => !existingIds.has(entry.id));
      return {
        ok: true,
        session,
        operation: {
          ...operation,
          entries: addedEntries as unknown as Record<string, unknown>[],
        },
      };
    }
    case "initiative.entry.update": {
      const existing = current.entries.find((entry) => entry.id === operation.entryId);
      if (!existing) return invalid("INITIATIVE_ENTRY_NOT_FOUND", "Initiative entry was not found.");
      const patch = normalizeEntryPatch(operation.patch);
      if (!Object.keys(patch).length) return invalid("INITIATIVE_PATCH_INVALID", "No supported initiative fields were supplied.");
      if (patch.armorClass !== undefined && existing.sourceId?.startsWith(COMPENDIUM_SOURCE_PREFIX)) {
        const creature = findRuntimeCreature(runtimeConfig, existing.sourceId);
        if (creature) {
          const base = existing.armorClassOverride ?? creature.armorClass ?? 10;
          const effective = getCreatureEffectiveArmorClass(creature, existing.conditions, existing);
          patch.armorClassOverride = patch.armorClass - (effective - base);
        }
      }
      let session = updateInitiativeEntry(current, operation.entryId, (entry) => ({ ...entry, ...patch, id: entry.id, order: entry.order, createdAt: entry.createdAt }));
      if (existing.combatantId && [
        "armorClass", "currentHp", "maxHp", "temporaryHp", "conditions",
        "hidden", "defeated", "downed", "defeatReason",
        "creatureSpellResources", "creatureFeatureResources",
      ].some((key) => key in patch)) {
        session = synchronizeSharedCombatantState(session, operation.entryId);
      }
      return { ok: true, session, operation: { ...operation, patch } };
    }
    case "initiative.spellSlot.restore": {
      const entry = current.entries.find((candidate) => candidate.id === operation.entryId);
      if (!entry) return invalid("INITIATIVE_ENTRY_NOT_FOUND", "Initiative entry was not found.");
      const creature = findRuntimeCreature(runtimeConfig, entry.sourceId);
      const level = operation.level as keyof NonNullable<InitiativeEntry["creatureSpellResources"]>["slots"];
      const maximum = creature?.spellcasting?.slots[level];
      if (!Number.isInteger(operation.level) || operation.level < 1 || operation.level > 9 || !maximum) {
        return invalid("CREATURE_SPELL_SLOT_INVALID", "A criatura não possui espaços desse círculo.");
      }
      const resources = entry.creatureSpellResources;
      const available = Math.max(0, Math.min(maximum, resources?.slots[level]?.current ?? maximum));
      if (available >= maximum) return invalid("CREATURE_SPELL_SLOTS_FULL", "Os espaços desse círculo já estão completos.");
      let session = updateInitiativeEntry(current, entry.id, (target) => ({
        ...target,
        creatureSpellResources: {
          slots: { ...resources?.slots, [level]: { current: available + 1, max: maximum } },
          perDay: resources?.perDay ?? {},
        },
      }));
      session = synchronizeSharedCombatantState(session, entry.id);
      return { ok: true, session, operation };
    }
    case "initiative.entry.remove": {
      if (!current.entries.some((entry) => entry.id === operation.entryId)) return invalid("INITIATIVE_ENTRY_NOT_FOUND", "Initiative entry was not found.");
      return { ok: true, session: removeInitiativeEntry(current, operation.entryId), operation };
    }
    case "initiative.hp.apply": {
      const entryIds = Array.from(new Set(operation.entryIds));
      if (!entryIds.length || entryIds.length > 50) {
        return invalid("INITIATIVE_HP_TARGETS_INVALID", "Select between 1 and 50 initiative targets.");
      }
      if (entryIds.some((entryId) => !current.entries.some((entry) => entry.id === entryId))) {
        return invalid("INITIATIVE_ENTRY_NOT_FOUND", "One or more initiative targets were not found.");
      }

      // Initiative turns share a combatant's HP pool. Apply once per pool,
      // then synchronize the resulting state instead of repeating the effect.
      const affectedEntryIds = new Set<string>();
      const targetEntryIds = entryIds.filter((entryId) => {
        if (affectedEntryIds.has(entryId)) return false;
        for (const sharedId of sharedCombatantEntryIds(current, entryId)) {
          affectedEntryIds.add(sharedId);
        }
        return true;
      });
      let session = current;
      const results: NonNullable<typeof operation.results> = [];
      for (const entryId of targetEntryIds) {
        const entry = session.entries.find((candidate) => candidate.id === entryId)!;
        if (operation.mode !== "temporary" && entry.currentHp === undefined) {
          return invalid("INITIATIVE_HP_UNAVAILABLE", `${entry.name} does not have hit points configured.`);
        }

        if (operation.mode === "damage") {
          const affinities = initiativeDamageAffinities(entry, abilities, conditions, runtimeConfig);
          const requested = operation.parts.reduce((total, part) => total + part.amount, 0);
          const applied = operation.parts.reduce(
            (total, part) => total + resolveDamage(part.amount, part.damageType, affinities, { magical: part.magical }).applied,
            0,
          );
          const temporary = Math.max(0, entry.temporaryHp ?? 0);
          const absorbedTemporary = Math.min(temporary, applied);
          const hpDamage = Math.max(0, applied - absorbedTemporary);
          const linkedCharacterId = linkedCharacterIdForInitiativeEntry(entry);
          const concentration = linkedCharacterId
            ? activeConcentration(conditions[linkedCharacterId])
            : undefined;
          session = updateInitiativeEntry(session, entryId, (target) => ({
            ...target,
            temporaryHp: Math.max(0, (target.temporaryHp ?? 0) - absorbedTemporary),
            currentHp: target.currentHp === undefined
              ? target.currentHp
              : Math.max(0, target.currentHp - hpDamage),
          }));
          session = synchronizeSharedCombatantState(session, entryId);
          results.push({
            entryId,
            requested,
            applied,
            absorbedTemporary,
            hpDelta: -hpDamage,
            ...(concentration && applied > 0 && linkedCharacterId
              ? {
                  concentrationCharacterId: linkedCharacterId,
                  concentrationDc: Math.max(10, Math.floor(applied / 2)),
                  concentrationSource: concentration.source || concentration.name,
                }
              : {}),
          });
          continue;
        }

        if (operation.mode === "heal") {
          const currentHp = Math.max(0, entry.currentHp ?? 0);
          const maximum = entry.maxHp === undefined ? currentHp + operation.amount : Math.max(0, entry.maxHp);
          const nextHp = Math.min(maximum, currentHp + operation.amount);
          session = updateInitiativeEntry(session, entryId, (target) => ({ ...target, currentHp: nextHp }));
          session = synchronizeSharedCombatantState(session, entryId);
          results.push({
            entryId,
            requested: operation.amount,
            applied: nextHp - currentHp,
            absorbedTemporary: 0,
            hpDelta: nextHp - currentHp,
          });
          continue;
        }

        const previousTemporary = Math.max(0, entry.temporaryHp ?? 0);
        session = updateInitiativeEntry(session, entryId, (target) => ({
          ...target,
          temporaryHp: Math.max(0, (target.temporaryHp ?? 0) + operation.amount),
        }));
        session = synchronizeSharedCombatantState(session, entryId);
        results.push({
          entryId,
          requested: operation.amount,
          applied: operation.amount,
          absorbedTemporary: 0,
          hpDelta: 0,
        });
      }

      return { ok: true, session, operation: { ...operation, entryIds: targetEntryIds, results } as SessionInitiativeOperation };
    }
    case "initiative.conditions.bulk": {
      const entryIds = Array.from(new Set(operation.entryIds));
      if (!entryIds.length || entryIds.length > 50) return invalid("INITIATIVE_BULK_TARGETS_INVALID", "Select between 1 and 50 initiative targets.");
      if (entryIds.some((entryId) => !current.entries.some((entry) => entry.id === entryId))) {
        return invalid("INITIATIVE_ENTRY_NOT_FOUND", "One or more initiative targets were not found.");
      }
      let session = current;
      if (operation.mode === "add") {
        const condition = normalizeInitiativeConditionInput(operation.condition);
        if (!condition) return invalid("INITIATIVE_CONDITION_INVALID", "The initiative condition is invalid.");
        for (const entryId of entryIds) {
          session = applyInitiativeCondition(session, entryId, {
            ...condition,
            id: crypto.randomUUID(),
          });
          session = synchronizeSharedCombatantState(session, entryId);
        }
      } else {
        const conditionName = operation.conditionName?.trim();
        if (!conditionName) return invalid("INITIATIVE_CONDITION_INVALID", "Choose a condition to remove.");
        const normalizedName = normalizeName(conditionName);
        for (const entryId of entryIds) {
          const entry = session.entries.find((candidate) => candidate.id === entryId);
          if (!entry) continue;
          for (const condition of entry.conditions.filter((candidate) => normalizeName(candidate.name) === normalizedName)) {
            session = removeInitiativeCondition(session, entryId, condition.id);
          }
          session = synchronizeSharedCombatantState(session, entryId);
        }
      }
      if (JSON.stringify(session.entries) === JSON.stringify(current.entries)) {
        return invalid("INITIATIVE_BULK_NO_CHANGE", "The bulk condition operation did not change any target.");
      }
      return { ok: true, session, operation: { ...operation, entryIds } };
    }
    case "initiative.customAction.execute": {
      const system = runtimeConfig?.config.customSystems.find((definition) => definition.id === operation.systemId);
      const action = system?.actions?.find((candidate) => candidate.id === operation.actionId);
      const systemIsActive = Boolean(
        system && runtimeConfig?.config.characters.some((character) =>
          character.customSystems.some((installation) =>
            installation.systemId === system.id
            && installation.enabled
            && !installation.suppressed
            && installation.systemVersion === system.version,
          ),
        ),
      );
      if (!system || !action || !systemIsActive || action.enabled === false || !action.initiative?.enabled) {
        return invalid("INITIATIVE_CUSTOM_ACTION_NOT_FOUND", "This initiative custom-system action is not available in the active session.");
      }
      const entryIds = Array.from(new Set(operation.entryIds));
      const targets = entryIds.flatMap((entryId) => {
        const entry = current.entries.find((candidate) => candidate.id === entryId);
        return entry ? [entry] : [];
      });
      if (targets.length !== entryIds.length) return invalid("INITIATIVE_ENTRY_NOT_FOUND", "One or more initiative targets were not found.");
      const minimum = Math.max(1, Math.trunc(action.initiative.minimumTargets ?? 1));
      const maximum = Math.max(minimum, Math.min(50, Math.trunc(action.initiative.maximumTargets ?? 50)));
      if (targets.length < minimum || targets.length > maximum) {
        return invalid("INITIATIVE_CUSTOM_ACTION_TARGET_COUNT", `Select between ${minimum} and ${maximum} targets for this action.`);
      }
      const targetSide = action.initiative.targetSide ?? "any";
      if (targetSide !== "any" && targets.some((target) => target.side !== targetSide)) {
        return invalid("INITIATIVE_CUSTOM_ACTION_TARGET_SIDE", "One or more selected targets do not match the action target side.");
      }
      const changes = action.conditionChanges ?? [];
      if (!changes.length) return invalid("INITIATIVE_CUSTOM_ACTION_NO_EFFECTS", "This action has no condition changes to apply in initiative.");
      let session = current;
      for (const target of targets) {
        for (const change of changes) {
          if (change.operation === "add") {
            session = applyInitiativeCondition(session, target.id, {
              id: crypto.randomUUID(),
              name: change.name,
              description: change.description,
              behavior: change.behavior,
              source: change.source ?? system.name,
              notes: change.notes,
              tags: change.tags ? [...change.tags] : undefined,
              bonuses: change.bonuses ? structuredClone(change.bonuses) : undefined,
              duration: customConditionDuration(change.duration, target.id),
            });
          } else {
            const latest = session.entries.find((candidate) => candidate.id === target.id);
            if (!latest) continue;
            const normalizedName = normalizeName(change.name);
            for (const condition of latest.conditions.filter((candidate) => normalizeName(candidate.name) === normalizedName)) {
              session = removeInitiativeCondition(session, target.id, condition.id);
            }
          }
        }
      }
      if (JSON.stringify(session.entries) === JSON.stringify(current.entries)) {
        return invalid("INITIATIVE_CUSTOM_ACTION_NO_CHANGE", "The custom action did not change any selected target.");
      }
      return { ok: true, session, operation: { ...operation, entryIds } };
    }
    case "initiative.sort": {
      if (current.started) return invalid("INITIATIVE_COMBAT_STARTED", "Initiative cannot be manually sorted after combat starts.");
      return { ok: true, session: sortInitiativeEntries(current), operation };
    }
    case "initiative.combat.start": {
      if (current.started) return invalid("INITIATIVE_ALREADY_STARTED", "Initiative is already running.");
      if (!current.entries.length) return invalid("INITIATIVE_EMPTY", "Add at least one initiative entry before starting combat.");
      return { ok: true, session: startInitiativeCombat(current), operation };
    }
    case "initiative.combat.end": {
      if (!current.started) return invalid("INITIATIVE_NOT_STARTED", "Initiative is not running.");
      return { ok: true, session: endInitiativeCombat(current), operation };
    }
    case "initiative.turn.next": {
      if (!current.started) return invalid("INITIATIVE_NOT_STARTED", "Initiative is not running.");
      return { ok: true, session: advanceInitiativeTurn(current), operation };
    }
    case "initiative.turn.previous": {
      if (!current.started) return invalid("INITIATIVE_NOT_STARTED", "Initiative is not running.");
      return { ok: true, session: rewindInitiativeTurn(current), operation };
    }
    case "initiative.allies.trade": {
      if (!canTradeConsecutiveAllies(current, operation.entryId, 1)) return invalid("INITIATIVE_TRADE_INVALID", "These entries cannot trade initiative positions.");
      return { ok: true, session: tradeConsecutiveAllies(current, operation.entryId, 1), operation };
    }
    case "initiative.viewMode.set": {
      if (current.viewMode === operation.viewMode) return invalid("INITIATIVE_VIEW_UNCHANGED", "Initiative already uses this view mode.");
      return { ok: true, session: { ...current, viewMode: operation.viewMode, updatedAt: Date.now() }, operation };
    }
    case "initiative.settings.update": {
      const visibility = operation.patch.deathSaveVisibility;
      if (operation.patch.rollCreatureHp !== undefined && typeof operation.patch.rollCreatureHp !== "boolean") return invalid("INITIATIVE_SETTINGS_INVALID", "Invalid creature HP roll setting.");
      if (
        visibility !== undefined &&
        visibility !== "masterOnly" &&
        visibility !== "owner" &&
        visibility !== "everyone"
      ) {
        return invalid("INITIATIVE_SETTINGS_INVALID", "Invalid death-save visibility setting.");
      }
      if (
        operation.patch.deathSaveOwnerCanEdit !== undefined &&
        typeof operation.patch.deathSaveOwnerCanEdit !== "boolean"
      ) {
        return invalid("INITIATIVE_SETTINGS_INVALID", "Invalid death-save edit setting.");
      }
      return {
        ok: true,
        session: {
          ...current,
          ...(visibility !== undefined ? { deathSaveVisibility: visibility } : {}),
          ...(operation.patch.rollCreatureHp !== undefined ? { rollCreatureHp: operation.patch.rollCreatureHp } : {}),
          ...(operation.patch.deathSaveOwnerCanEdit !== undefined
            ? { deathSaveOwnerCanEdit: operation.patch.deathSaveOwnerCanEdit }
            : {}),
          updatedAt: Date.now(),
        },
        operation,
      };
    }
    case "initiative.deathSaves.set": {
      const existing = current.entries.find((entry) => entry.id === operation.entryId);
      if (!existing || existing.sourceType !== "character") {
        return invalid("INITIATIVE_ENTRY_NOT_FOUND", "Player initiative entry was not found.");
      }
      if (!existing.downed && (existing.currentHp ?? 0) > 0) {
        return invalid("DEATH_SAVES_NOT_ACTIVE", "Death saves are only active while the character is downed.");
      }
      const deathSaves = {
        successes: operation.successes,
        failures: operation.failures,
      };
      return {
        ok: true,
        session: updateInitiativeEntry(current, operation.entryId, (entry) => ({
          ...entry,
          deathSaves,
        })),
        operation,
      };
    }
    case "initiative.reset": {
      return { ok: true, session: { ...createInitiativeSession(current.name || "Combate da sessão"), rollCreatureHp: current.rollCreatureHp, wearInstances: current.wearInstances }, operation };
    }
  }
}

/**
 * Inserts reinforcements without re-sorting existing combatants. Existing
 * manual trades and the current turn therefore remain intact. The round anchor
 * stays at the front of the cycle; a reinforcement inserted before the current
 * actor naturally waits until the next cycle, while one inserted after it can
 * still act this round.
 */
function initiativeDamageAffinities(
  entry: InitiativeEntry,
  abilities: Record<string, SessionAbilityState>,
  conditions: Record<string, SessionConditionsState>,
  runtimeConfig: SessionRuntimeConfigSnapshot | null,
): DamageAffinity[] {
  const characterId = linkedCharacterIdForInitiativeEntry(entry);
  if (characterId) {
    const stored = abilities[characterId];
    if (stored?.initialized) {
      try {
        const character = CharacterTemplate.fromJSON(stored.character as Partial<CharacterTemplateProps>);
        const authoritativeConditions = conditions[characterId];
        return getEffectiveDamageAffinities(
          character,
          authoritativeConditions?.initialized
            ? authoritativeConditions.conditions as unknown as CharacterCondition[]
            : undefined,
        );
      } catch {
        return [];
      }
    }
  }
  return normalizeDamageAffinities(findRuntimeCreature(runtimeConfig, entry.sourceId)?.damageAffinities);
}

function findRuntimeCreature(
  runtimeConfig: SessionRuntimeConfigSnapshot | null,
  sourceId: string | undefined,
) {
  const creatureId = creatureIdFromSourceId(sourceId);
  if (!creatureId) return undefined;
  return runtimeConfig?.config.creatureCompendium.find((creature) => creature.id === creatureId);
}

function activeConcentration(state: SessionConditionsState | undefined): SessionCondition | undefined {
  return state?.conditions.find((condition) =>
    condition.duration.type === "concentration"
    || condition.tags.includes("dnd-manager:concentrating")
    || normalizeName(condition.name) === "concentrando",
  );
}

function addEntriesDuringCombat(current: InitiativeSession, inputs: NewInitiativeEntry[]): InitiativeSession {
  const seeded = addInitiativeEntries({ ...current, started: false }, inputs);
  const additions = seeded.entries
    .slice(current.entries.length)
    .sort(compareInitiative);
  const entries = [...current.entries];
  const anchorIndex = current.roundAnchorEntryId
    ? Math.max(0, entries.findIndex((entry) => entry.id === current.roundAnchorEntryId))
    : 0;
  const minimumInsertIndex = Math.min(entries.length, anchorIndex + 1);

  for (const addition of additions) {
    let insertAt = entries.length;
    for (let index = minimumInsertIndex; index < entries.length; index += 1) {
      if (compareInitiative(addition, entries[index]) < 0) {
        insertAt = index;
        break;
      }
    }
    entries.splice(insertAt, 0, addition);
  }

  return {
    ...current,
    entries: entries.map((entry, order) => ({ ...entry, order })),
    activeEntryId: current.activeEntryId,
    roundAnchorEntryId: current.roundAnchorEntryId,
    updatedAt: Date.now(),
  };
}

function compareInitiative(left: InitiativeEntry, right: InitiativeEntry): number {
  if (right.initiative !== left.initiative) return right.initiative - left.initiative;
  if (right.initiativeBonus !== left.initiativeBonus) return right.initiativeBonus - left.initiativeBonus;
  if ((right.dexterity ?? 0) !== (left.dexterity ?? 0)) return (right.dexterity ?? 0) - (left.dexterity ?? 0);
  return left.createdAt - right.createdAt;
}

function normalizeEntryInput(value: Record<string, unknown>): NewInitiativeEntry[] {
  const name = readString(value.name);
  const initiative = finite(value.initiative);
  const initiativeBonus = finite(value.initiativeBonus);
  const sourceType = value.sourceType;
  const side = value.side;
  if (!name || initiative === null || initiativeBonus === null) return [];
  if (sourceType !== "character" && sourceType !== "npc" && sourceType !== "monster" && sourceType !== "custom") return [];
  if (side !== "ally" && side !== "enemy" && side !== "neutral") return [];
  return [{
    id: optionalString(value.id),
    sourceId: optionalString(value.sourceId),
    combatantId: optionalString(value.combatantId),
    sourceType,
    name,
    realName: optionalString(value.realName),
    basicName: optionalString(value.basicName),
    customName: optionalString(value.customName),
    revealRealName: value.revealRealName === true,
    imageUrl: optionalString(value.imageUrl),
    initiative,
    initiativeBonus,
    dexterity: optionalFinite(value.dexterity),
    side,
    armorClass: optionalFinite(value.armorClass),
    currentHp: optionalFinite(value.currentHp),
    maxHp: optionalFinite(value.maxHp),
    temporaryHp: optionalFinite(value.temporaryHp),
    hidden: value.hidden === true,
    defeated: value.defeated === true,
    downed: value.downed === true,
    defeatReason:
      value.defeatReason === "manual" || value.defeatReason === "zeroHp"
        ? value.defeatReason
        : undefined,
    deathSaves: sourceType === "character"
      ? normalizeDeathSaves(value.deathSaves)
      : undefined,
    creatureSpellResources: value.creatureSpellResources &&
      typeof value.creatureSpellResources === "object" &&
      !Array.isArray(value.creatureSpellResources)
        ? structuredClone(value.creatureSpellResources) as InitiativeEntry["creatureSpellResources"]
        : undefined,
    wearInstanceId: typeof value.wearInstanceId === "string" && /^[a-zA-Z0-9:_-]{1,160}$/.test(value.wearInstanceId) ? value.wearInstanceId : undefined,
    wearRequest: normalizeWearRequest(value.wearRequest),
    creatureFeatureResources: normalizeFeatureResourcesInput(value.creatureFeatureResources),
    conditions: Array.isArray(value.conditions) ? structuredClone(value.conditions) as InitiativeEntry["conditions"] : [],
  }];
}

function normalizeFeatureResourcesInput(value: unknown): InitiativeEntry["creatureFeatureResources"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const resources: NonNullable<InitiativeEntry["creatureFeatureResources"]> = {};
  for (const [key, resource] of Object.entries(value)) {
    if (!key || key.length > 200 || !resource || typeof resource !== "object" || Array.isArray(resource)) continue;
    const record = resource as Record<string, unknown>;
    const max = Math.trunc(Number(record.max));
    const used = Math.trunc(Number(record.used));
    if (!Number.isInteger(max) || max < 1 || max > 1000 || !Number.isInteger(used)) continue;
    resources[key] = { max, used: Math.min(max, Math.max(0, used)) };
  }
  return resources;
}

function normalizeEntryPatch(value: Record<string, unknown>): Partial<InitiativeEntry> {
  const patch: Partial<InitiativeEntry> = {};
  if (typeof value.name === "string" && value.name.trim()) patch.name = value.name.trim();
  for (const key of ["realName", "basicName", "customName", "combatantId"] as const) {
    if (!(key in value)) continue;
    patch[key] = optionalString(value[key]);
  }
  if (typeof value.revealRealName === "boolean") patch.revealRealName = value.revealRealName;
  for (const key of ["initiative", "initiativeBonus", "dexterity", "armorClass", "currentHp", "maxHp", "temporaryHp"] as const) {
    if (!(key in value)) continue;
    const parsed = optionalFinite(value[key]);
    if (parsed !== undefined) patch[key] = parsed;
  }
  if (value.side === "ally" || value.side === "enemy" || value.side === "neutral") patch.side = value.side;
  if (typeof value.hidden === "boolean") patch.hidden = value.hidden;
  if (typeof value.defeated === "boolean") patch.defeated = value.defeated;
  if (typeof value.downed === "boolean") patch.downed = value.downed;
  if (patch.defeated === false) {
    patch.defeatReason = undefined;
  } else if ("defeatReason" in value) {
    patch.defeatReason = value.defeatReason === "manual" || value.defeatReason === "zeroHp"
      ? value.defeatReason
      : undefined;
  }
  if ("deathSaves" in value) patch.deathSaves = normalizeDeathSaves(value.deathSaves);
  if (
    "creatureSpellResources" in value &&
    value.creatureSpellResources &&
    typeof value.creatureSpellResources === "object" &&
    !Array.isArray(value.creatureSpellResources)
  ) {
    patch.creatureSpellResources = structuredClone(
      value.creatureSpellResources,
    ) as InitiativeEntry["creatureSpellResources"];
  }
  if ("creatureFeatureResources" in value) {
    patch.creatureFeatureResources = normalizeFeatureResourcesInput(value.creatureFeatureResources);
  }
  if (Array.isArray(value.conditions)) patch.conditions = structuredClone(value.conditions) as InitiativeEntry["conditions"];
  return patch;
}

function normalizeInitiativeConditionInput(value: unknown): Omit<InitiativeEntry["conditions"][number], "id"> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const name = readString(record.name);
  if (!name || name.length > 200) return null;
  const description = optionalString(record.description);
  const behavior = optionalString(record.behavior);
  const source = optionalString(record.source);
  const tags = Array.isArray(record.tags)
    ? record.tags.filter((tag): tag is string => typeof tag === "string" && tag.length <= 100).slice(0, 30)
    : undefined;
  const bonuses = normalizeInitiativeConditionBonuses(record.bonuses);
  if (bonuses === null) return null;
  const duration = normalizeInitiativeDuration(record.duration);
  if (!duration) return null;
  return { name, description, behavior, source, tags, bonuses, duration };
}

function normalizeInitiativeConditionBonuses(
  input: unknown,
): InitiativeEntry["conditions"][number]["bonuses"] | null {
  if (input === undefined) return undefined;
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const record = input as Record<string, unknown>;
  const allowed = [
    "armorClass", "initiative", "speed", "attackBonus", "damageBonus",
    "savingThrowBonus", "abilityCheckBonus", "generalTestBonus",
    "passivePerception", "saveDcBonus",
  ] as const;
  const result: NonNullable<InitiativeEntry["conditions"][number]["bonuses"]> = {};
  function validBonus(value: unknown) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const bonus = value as Record<string, unknown>;
    return (bonus.type === "add" || bonus.type === "sub" || bonus.type === "flat")
      && typeof bonus.value === "number" && Number.isFinite(bonus.value)
      && Math.abs(bonus.value) <= 10000;
  }
  for (const key of allowed) {
    const value = record[key];
    if (value === undefined) continue;
    if (!Array.isArray(value) || value.length > 50 || !value.every(validBonus)) return null;
    if (key === "damageBonus" && value.some(bonus => bonus.damageFilter !== undefined && !isDamageBonusFilter(bonus.damageFilter))) return null;
    // Preserve validated damage restrictions; never broaden a filtered bonus to global.
    Object.assign(result, { [key]: value.map((bonus: Bonus) =>
      ({ type: bonus.type, value: bonus.value, ...(key === "damageBonus" && bonus.damageFilter ? { damageFilter: structuredClone(bonus.damageFilter) } : {}) })) });
  }
  if (record.savingThrowAttributeBonus !== undefined) {
    const values = record.savingThrowAttributeBonus;
    if (!Array.isArray(values) || values.length > 50
      || !values.every(value => value && typeof value === "object"
        && ["str", "dex", "con", "int", "wis", "cha"].includes(value.attribute)
        && validBonus(value.bonus))) return null;
    result.savingThrowAttributeBonus = values.map(value => ({
      attribute: value.attribute,
      bonus: { type: value.bonus.type, value: value.bonus.value },
    }));
  }
  return result;
}

function normalizeInitiativeDuration(value: unknown): InitiativeEntry["conditions"][number]["duration"] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { type: "manual" };
  const record = value as Record<string, unknown>;
  if (record.type === "manual") return { type: "manual" };
  if (record.type === "turns" || record.type === "rounds") {
    const remaining = finite(record.remaining);
    return remaining !== null && remaining >= 0
      ? { type: record.type, remaining: Math.trunc(remaining) }
      : null;
  }
  if (record.type === "untilTurnStart" || record.type === "untilTurnEnd") {
    const ownerEntryId = readString(record.ownerEntryId);
    return ownerEntryId ? { type: record.type, ownerEntryId } : null;
  }
  return null;
}

function customConditionDuration(
  duration: import("../../../../web/src/models/characters/CharacterCondition").CharacterConditionDuration & { amount?: number } | undefined,
  targetEntryId: string,
): InitiativeEntry["conditions"][number]["duration"] {
  if (!duration) return { type: "manual" };
  if (duration.type === "rounds" || duration.type === "turns") {
    return {
      type: duration.type,
      remaining: Math.max(1, Math.trunc(duration.remaining ?? duration.total ?? duration.amount ?? 1)),
    };
  }
  if (duration.type === "until-start-of-turn") return { type: "untilTurnStart", ownerEntryId: targetEntryId };
  if (duration.type === "until-end-of-turn") return { type: "untilTurnEnd", ownerEntryId: targetEntryId };
  return { type: "manual" };
}

function normalizeName(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR");
}

function emptyInitiativeSession(): InitiativeSession {
  return {
    version: 1,
    id: "session-initiative",
    name: "Combate da sessão",
    entries: [],
    round: 1,
    started: false,
    viewMode: "table",
    deathSaveVisibility: "owner",
    deathSaveOwnerCanEdit: false,
    createdAt: 0,
    updatedAt: 0,
  };
}
function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function normalizeDeathSaves(value: unknown): NonNullable<InitiativeEntry["deathSaves"]> {
  const record = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const successes = typeof record.successes === "number" && Number.isFinite(record.successes)
    ? Math.max(0, Math.min(3, Math.trunc(record.successes)))
    : 0;
  const failures = typeof record.failures === "number" && Number.isFinite(record.failures)
    ? Math.max(0, Math.min(3, Math.trunc(record.failures)))
    : 0;
  return { successes, failures };
}

function optionalFinite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
function optionalString(value: unknown): string | undefined {
  return readString(value) || undefined;
}
function invalid(code: string, message: string) {
  return { ok: false as const, code, message };
}
function readConnection(webSocket: WebSocket): SessionConnection | null {
  try { return webSocket.deserializeAttachment() as SessionConnection; } catch { return null; }
}
function send(webSocket: WebSocket, value: unknown): void {
  try { webSocket.send(JSON.stringify(value)); } catch {}
}
function sendError(webSocket: WebSocket, code: string, message: string): void {
  send(webSocket, { type: "session.error", code, message });
}
