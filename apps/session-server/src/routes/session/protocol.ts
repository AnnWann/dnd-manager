import { isSkillProficiency } from "@dnd-manager/session-protocol/session-core";
import { parseRollAdjustment } from "../../../../../packages/session-protocol/src/diceRoll";
import { isCharacterMacro } from "../../../../../packages/session-protocol/src/characterMacros";
import type { SessionHpOperation as SharedSessionHpOperation, SessionRestOperation as SharedSessionRestOperation, SessionAuthoritativeOperation as SharedSessionAuthoritativeOperation } from "../../../../../packages/session-protocol/src/sessionCore"
import type { SessionDieSides as SharedSessionDieSides, SessionHitDicePool as SharedSessionHitDicePool, SessionHitDiceState as SharedSessionHitDiceState, SessionAttribute as SharedSessionAttribute, SessionAttributesState as SharedSessionAttributesState, SessionSavingThrowsState as SharedSessionSavingThrowsState, SessionSkill as SharedSessionSkill, SessionSkillProficiency as SharedSessionSkillProficiency, SessionSkillsState as SharedSessionSkillsState, SessionStatsState as SharedSessionStatsState, SessionConditionDuration as SharedSessionConditionDuration, SessionCondition as SharedSessionCondition, SessionConditionsState as SharedSessionConditionsState, SessionConditionSeed as SharedSessionConditionSeed, SessionHpState as SharedSessionHpState, SessionHpSeed as SharedSessionHpSeed, SessionHitDiceOperation as SharedSessionHitDiceOperation, SessionCalculatedStatOperation as SharedSessionCalculatedStatOperation, SessionSimpleStatOperation as SharedSessionSimpleStatOperation, SessionStatOperation as SharedSessionStatOperation, SessionAttributeOperation as SharedSessionAttributeOperation, SessionSavingThrowOperation as SharedSessionSavingThrowOperation, SessionSkillOperation as SharedSessionSkillOperation, SessionConditionOperation as SharedSessionConditionOperation, SessionConcentrationOperation as SharedSessionConcentrationOperation, SessionLoggedOperation as SharedSessionLoggedOperation } from "../../../../../packages/session-protocol/src/sessionCore"
import { routeForSheetOperation, type CharacterSheetRoute } from "../characters/sheet";
import type { SessionRollAdjustmentRequest, SessionActionRollRequest, SessionActionRollResult, SessionCreatureRollRequest, SessionDiceRollRequest, SessionDiceRollResult } from "../../../../web/src/shared/session-runtime/diceRollProtocol";
import type { CompanionOperation, CompanionServerMessage } from "../../../../web/src/shared/session-runtime/companionRuntime";
import { parseManualDiceExpression } from "../../../../web/src/shared/session-runtime/manualDiceExpression";
import type { SessionPanelsServerMessage } from "../../../../../packages/session-protocol/src/sessionPanels";

export type SessionRole = "MASTER" | "PLAYER";

export type SessionConnection = {
  sessionId: string;
  clientId: string;
  userId: string;
  userName?: string;
  role: SessionRole;
  connectedAt: number;
  lastHeartbeatAt: number;
  /** Saved Creation revision used to calculate this connection's visible character set. */
  runtimeConfigRevision?: number;
  /** Character ids this connection may receive. MASTER connections do not require this list. */
  visibleCharacterIds?: string[];
};

export type SessionDieSides = SharedSessionDieSides;

export type SessionHitDicePool = SharedSessionHitDicePool;

export type SessionHitDiceState = SharedSessionHitDiceState;

export type SessionAttribute = SharedSessionAttribute;

export type SessionAttributesState = SharedSessionAttributesState;

export type SessionSavingThrowsState = SharedSessionSavingThrowsState;

export type SessionSkill = SharedSessionSkill;

export type SessionSkillProficiency = SharedSessionSkillProficiency;

export type SessionSkillsState = SharedSessionSkillsState;

export type SessionStatsState = SharedSessionStatsState;

export type SessionConditionDuration = SharedSessionConditionDuration;

export type SessionCondition = SharedSessionCondition;

export type SessionConditionsState = SharedSessionConditionsState;

export type SessionConditionSeed = SharedSessionConditionSeed;

export type SessionHpState = SharedSessionHpState;

export type SessionHpSeed = SharedSessionHpSeed;

export type SessionHpOperation = SharedSessionHpOperation;

export type SessionHitDiceOperation = SharedSessionHitDiceOperation;

export type SessionCalculatedStatOperation = SharedSessionCalculatedStatOperation;

export type SessionSimpleStatOperation = SharedSessionSimpleStatOperation;

export type SessionStatOperation = SharedSessionStatOperation;

export type SessionAttributeOperation = SharedSessionAttributeOperation;

export type SessionSavingThrowOperation = SharedSessionSavingThrowOperation;

export type SessionSkillOperation = SharedSessionSkillOperation;

export type SessionRestOperation = SharedSessionRestOperation;

export type SessionConditionOperation = SharedSessionConditionOperation;

export type SessionConcentrationOperation = SharedSessionConcentrationOperation;

export type SessionConditionReverseOperation =
  | { type: "character.condition.delete"; characterId: string; conditionId: string }
  | { type: "character.condition.restore"; characterId: string; condition: SessionCondition };

export type SessionConcentrationReverseOperation = {
  type: "character.concentration.restore";
  characterId: string;
  conditions: SessionCondition[];
};

export type SessionReverseOperation =
  | { type: "character.hp.restore"; characterId: string; hp: SessionHpState }
  | { type: "character.stat.armorClass.restore"; characterId: string; adjustment: number }
  | { type: "character.stat.initiative.restore"; characterId: string; adjustment: number }
  | { type: "character.stat.mobility.restore"; characterId: string; adjustment: number }
  | { type: "character.stat.passivePerception.restore"; characterId: string; adjustment: number }
  | { type: "character.stat.exhaustion.restore"; characterId: string; value: number; hp?: { current: number; maxHpBonus: number } }
  | { type: "character.stat.inspiration.restore"; characterId: string; value: boolean }
  | { type: "character.stat.experience.restore"; characterId: string; value: number }
  | { type: "character.attribute.restore"; characterId: string; attribute: SessionAttribute; value: number }
  | { type: "character.savingThrow.restore"; characterId: string; attribute: SessionAttribute; proficient: boolean }
  | { type: "character.skill.restore"; characterId: string; skill: SessionSkill; proficiency: SessionSkillProficiency }
  | SessionConditionReverseOperation
  | SessionConcentrationReverseOperation
  | { type: "character.rest.restore"; characterId: string; snapshot: { hp: SessionHpState; stats: SessionStatsState } };

export type SessionAuthoritativeOperation = SharedSessionAuthoritativeOperation;

export type SessionLoggedOperation = SharedSessionLoggedOperation;

export type SessionHpLogRecord = {
  id: string;
  createdAt: string;
  actorId: string;
  actorName?: string;
  operation: SessionLoggedOperation | { type: "character.hp.undo"; characterId: string; sourceLogId: string };
  reverseOperation: SessionReverseOperation;
  affectedScopes?: string[];
  undoneAt?: string;
  undoneBy?: string;
  undoLogId?: string;
};

export type SessionPresenceUser = {
  userId: string;
  userName?: string;
  clientId: string;
  role: SessionRole;
};

export type SessionRuntimePresenceUser = SessionPresenceUser;
export type SessionRuntimeRole = SessionRole;

export type ClientSessionMessage =
  | { type: "session.heartbeat"; clientId: string }
  | { type: "session.ping" }
  | { type: "session.hp.initialize"; characters: SessionHpSeed[] }
  | { type: "session.hp.operation"; operation: SessionAuthoritativeOperation }
  | { type: "session.conditions.initialize"; characters: SessionConditionSeed[] }
  | { type: "session.conditions.operation"; operation: SessionConditionOperation | SessionConcentrationOperation }
  | { type: "session.sheet.operation"; route: CharacterSheetRoute; operation: SessionLoggedOperation }
  | { type: "session.log.undo"; logId: string }
  | { type: "session.roll.adjust"; request: SessionRollAdjustmentRequest }
  | { type: "session.dice.roll"; request: SessionDiceRollRequest }
  | { type: "session.action.roll"; request: SessionActionRollRequest }
  | { type: "session.creature.roll"; request: SessionCreatureRollRequest }
  | { type: "session.companions.operation"; operation: CompanionOperation };

export type ServerSessionMessage =
  | { type: "session.ready"; sessionId: string; clientId: string; serverTime: number; trackedMutations?: boolean }
  | { type: "session.heartbeat.ack"; serverTime: number }
  | { type: "session.pong"; serverTime: number }
  | { type: "session.presence"; users: SessionPresenceUser[] }
  | { type: "session.hp.snapshot"; characters: SessionHpState[] }
  | { type: "session.hp.updated"; character: SessionHpState }
  | { type: "session.conditions.snapshot"; characters: SessionConditionsState[] }
  | { type: "session.conditions.updated"; character: SessionConditionsState }
  | { type: "session.hp.log"; records: SessionHpLogRecord[] }
  | { type: "session.dice.result"; result: SessionDiceRollResult }
  | { type: "session.action.result"; result: SessionActionRollResult }
  | CompanionServerMessage
  | SessionPanelsServerMessage
  | { type: "session.customSystem.notice"; characterId: string; title: string; message: string }
  | { type: "session.error"; code: string; message: string };

export function parseClientSessionMessage(raw: string): ClientSessionMessage | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!isRecord(value) || typeof value.type !== "string") return null;

  switch (value.type) {
    case "session.heartbeat":
      return nonEmpty(value.clientId) ? { type: value.type, clientId: value.clientId } : null;
    case "session.ping":
      return { type: value.type };
    case "session.hp.initialize":
      return Array.isArray(value.characters) && value.characters.every(isHpSeed)
        ? { type: value.type, characters: value.characters }
        : null;
    case "session.hp.operation":
      return isAuthoritativeOperation(value.operation)
        ? { type: value.type, operation: value.operation }
        : null;
    case "session.conditions.initialize":
      return Array.isArray(value.characters) && value.characters.every(isConditionSeed)
        ? { type: value.type, characters: value.characters }
        : null;
    case "session.conditions.operation":
      return isConditionOperation(value.operation) || isConcentrationOperation(value.operation)
        ? { type: value.type, operation: value.operation }
        : null;
    case "session.sheet.operation": {
      if (!isRecord(value.operation)) return null;
      const route = routeForSheetOperation(value.operation as SessionLoggedOperation);
      return route
        ? { type: value.type, route, operation: value.operation as SessionLoggedOperation }
        : null;
    }
    case "session.log.undo":
      return nonEmpty(value.logId) ? { type: value.type, logId: value.logId } : null;
    case "session.roll.adjust": {
      const request = parseRollAdjustment(value.request);
      return request ? { type: value.type, request } : null;
    }
    case "session.dice.roll":
      return isDiceRollRequest(value.request)
        ? { type: value.type, request: value.request }
        : null;
    case "session.action.roll":
      return isActionRollRequest(value.request)
        ? { type: value.type, request: value.request }
        : null;
    case "session.companions.operation": {
      const operation = value.operation;
      if (!isRecord(operation) || !nonEmpty(operation.creatureId) || operation.creatureId.length > 200) return null;
      if (operation.type === "hp") {
        return (operation.mode === "damage" || operation.mode === "heal" || operation.mode === "temporary" || operation.mode === "set")
          && Number.isInteger(operation.amount) && operation.amount >= 0 && operation.amount <= 100000
          ? { type: value.type, operation: operation as CompanionOperation } : null;
      }
      if (operation.type === "feature") {
        return nonEmpty(operation.featureId) && (operation.delta === -1 || operation.delta === 1)
          ? { type: value.type, operation: operation as CompanionOperation } : null;
      }
      if (operation.type === "spellSlot") {
        return Number.isInteger(operation.level) && operation.level >= 1 && operation.level <= 9
          && (operation.delta === -1 || operation.delta === 1)
          ? { type: value.type, operation: operation as CompanionOperation } : null;
      }
      return null;
    }
    case "session.creature.roll":
      return isCreatureRollRequest(value.request)
        ? { type: value.type, request: value.request }
        : null;
    default:
      return null;
  }
}

export function encodeServerSessionMessage(message: ServerSessionMessage): string {
  return JSON.stringify(message);
}

function isCreatureRollRequest(value: unknown): value is SessionCreatureRollRequest {
  if (!isRecord(value)) return false;
  if (value.hideDescription !== undefined && typeof value.hideDescription !== "boolean") return false;
  if (!nonEmpty(value.requestId) || value.requestId.length > 120) return false;
  if (!nonEmpty(value.creatureId) || value.creatureId.length > 200) return false;
  if (
    value.initiativeEntryId !== undefined
    && (!nonEmpty(value.initiativeEntryId) || value.initiativeEntryId.length > 200)
  ) return false;
  if (!diceRollMode(value.mode) || !rollVisibility(value.visibility) || !isRecord(value.source) || !nonEmpty(value.source.type)) return false;

  switch (value.source.type) {
    case "ability":
    case "save":
      return attribute(value.source.attribute);
    case "skill":
      return skill(value.source.skill);
    case "initiative":
      return true;
    case "spell":
      return nonEmpty(value.source.spellIndex)
        && value.source.spellIndex.length <= 200
        && typeof value.source.castLevel === "number"
        && Number.isInteger(value.source.castLevel)
        && value.source.castLevel >= 0
        && value.source.castLevel <= 9
        && (
          value.source.intent === undefined
          || value.source.intent === "resolve"
          || value.source.intent === "announce"
        )
        && (value.source.counterspelled === undefined || typeof value.source.counterspelled === "boolean")
        && (value.source.hiddenResolution === undefined || typeof value.source.hiddenResolution === "boolean")
        && (value.source.preResolvedResult === undefined || (isRecord(value.source.preResolvedResult) && JSON.stringify(value.source.preResolvedResult).length < 100000));
    case "feature":
      return nonEmpty(value.source.featureId)
        && value.source.featureId.length <= 200
        && (
          value.source.intent === undefined
          || value.source.intent === "resolve"
          || value.source.intent === "announce"
        )
        && (value.source.enabledOptionalDamageIndices === undefined || (
          Array.isArray(value.source.enabledOptionalDamageIndices)
          && value.source.enabledOptionalDamageIndices.length <= 100
          && value.source.enabledOptionalDamageIndices.every(
            (index: unknown) => typeof index === "number" && Number.isInteger(index) && index >= 0 && index < 100,
          )
        ));
    default:
      return false;
  }
}

function isActionRollRequest(value: unknown): value is SessionActionRollRequest {
  if (!isRecord(value)) return false;
  if (!nonEmpty(value.requestId) || value.requestId.length > 120) return false;
  if (!nonEmpty(value.characterId) || value.characterId.length > 120) return false;
  if (!diceRollMode(value.mode) || !rollVisibility(value.visibility) || !isRecord(value.source) || !nonEmpty(value.source.type)) return false;
  if (value.targetEntryId !== undefined && (!nonEmpty(value.targetEntryId) || value.targetEntryId.length > 200)) return false;
  if (value.targetRefs !== undefined && (!Array.isArray(value.targetRefs) || value.targetRefs.length > 20 ||
    !value.targetRefs.every((ref: unknown) => typeof ref === "string" && /^(character|initiative|companion):[^:]{1,200}$/.test(ref)))) return false;
  if (value.pointLabel !== undefined && (typeof value.pointLabel !== "string" || value.pointLabel.length > 160)) return false;
  switch (value.source.type) {
    case "macro":
      return isCharacterMacro(value.source.macro)
        && (value.source.parameters === undefined || (isRecord(value.source.parameters)
          && Object.keys(value.source.parameters).length <= 20
          && Object.entries(value.source.parameters).every(([key, entry]) => /^[\w-]{1,80}$/.test(key) && typeof entry === "string" && entry.length <= 40)));
    case "weapon":
      return nonEmpty(value.source.weaponId) && value.source.weaponId.length <= 160;
    case "unarmed":
      return true;
    case "ability":
      return nonEmpty(value.source.abilityId) && value.source.abilityId.length <= 200;
    case "announcement":
      return nonEmpty(value.source.title)
        && value.source.title.length <= 160
        && (
          value.source.subtitle === undefined
          || (typeof value.source.subtitle === "string" && value.source.subtitle.length <= 240)
        )
        && (
          value.source.description === undefined
          || (typeof value.source.description === "string" && value.source.description.length <= 6000)
        );
    default:
      return false;
  }
}

function isDiceRollRequest(value: unknown): value is SessionDiceRollRequest {
  if (!isRecord(value)) return false;
  if (!nonEmpty(value.requestId) || value.requestId.length > 120) return false;
  if (typeof value.label !== "string" || value.label.trim().length === 0 || value.label.length > 160) return false;
  if (!diceRollMode(value.mode) || !rollVisibility(value.visibility) || !isDiceRollSource(value.source)) return false;
  if (value.targetEntryId !== undefined && (!nonEmpty(value.targetEntryId) || value.targetEntryId.length > 200)) return false;

  if (value.source.type === "manual") {
    if (
      value.characterId !== undefined
      && (!nonEmpty(value.characterId) || value.characterId.length > 120)
    ) return false;
    if (
      value.source.initiativeEntryId !== undefined
      && (
        !nonEmpty(value.source.initiativeEntryId)
        || value.source.initiativeEntryId.length > 200
      )
    ) return false;
    if (value.characterId !== undefined && value.source.initiativeEntryId !== undefined) {
      return false;
    }
    return value.mode === "normal";
  }

  if (!nonEmpty(value.characterId) || value.characterId.length > 120) return false;
  return value.source.type !== "weapon-damage"
    && value.source.type !== "unarmed-damage"
    ? true
    : value.mode === "normal";
}

function isDiceRollSource(value: unknown): boolean {
  if (!isRecord(value) || !nonEmpty(value.type)) return false;
  switch (value.type) {
    case "ability":
    case "save":
    case "spell-attack":
      return attribute(value.attribute);
    case "skill":
      return skill(value.skill);
    case "initiative":
    case "unarmed-attack":
    case "unarmed-damage":
      return true;
    case "weapon-attack":
    case "weapon-damage":
      return nonEmpty(value.weaponId) && value.weaponId.length <= 160;
    case "manual":
      return typeof value.expression === "string"
        && parseManualDiceExpression(value.expression).ok
        && (
          value.initiativeEntryId === undefined
          || (nonEmpty(value.initiativeEntryId) && value.initiativeEntryId.length <= 200)
        );
    default:
      return false;
  }
}

function rollVisibility(value: unknown): boolean {
  return value === undefined || value === "public" || value === "roller-master";
}

function diceRollMode(value: unknown): boolean {
  return value === "normal" || value === "advantage" || value === "disadvantage";
}

function isHpSeed(value: unknown): value is SessionHpSeed {
  return isRecord(value)
    && nonEmpty(value.characterId)
    && integer(value.current)
    && integer(value.temporary)
    && integer(value.max)
    && integer(value.currentMax)
    && integer(value.maxHpBonus)
    && (value.ownerUserId === undefined || typeof value.ownerUserId === "string")
    && (value.hitDice === undefined || isRecord(value.hitDice))
    && (value.stats === undefined || isStatsState(value.stats))
    && (value.attributes === undefined || isAttributesState(value.attributes))
    && (value.savingThrows === undefined || isRecord(value.savingThrows))
    && (value.skills === undefined || isRecord(value.skills));
}

function isAuthoritativeOperation(value: unknown): value is SessionAuthoritativeOperation {
  if (!isRecord(value) || !nonEmpty(value.type) || !nonEmpty(value.characterId)) return false;
  switch (value.type) {
    case "character.hp.set":
    case "character.hp.temporary.set":
    case "character.hp.max.set":
      return nonNegativeInteger(value.value);
    case "character.hp.temporary.add":
    case "character.hp.damage":
    case "character.hp.heal":
      return positiveInteger(value.amount);
    case "character.hp.currentMax.adjust":
      return typeof value.amount === "number" && Number.isInteger(value.amount) && value.amount !== 0;
    case "character.hp.currentMax.restore":
      return true;
    case "character.hitDice.use":
    case "character.hitDice.recover":
    case "character.hitDice.add":
      return dieSides(value.side) && positiveInteger(value.amount);
    case "character.hitDice.remove":
      return dieSides(value.side);
    case "character.stat.armorClass.set":
    case "character.stat.initiative.set":
    case "character.stat.mobility.set":
    case "character.stat.passivePerception.set":
      return typeof value.value === "number"
        && Number.isFinite(value.value)
        && typeof value.calculatedValue === "number"
        && Number.isFinite(value.calculatedValue);
    case "character.stat.exhaustion.set":
    case "character.stat.experience.set":
      return nonNegativeInteger(value.value);
    case "character.stat.inspiration.set":
      return typeof value.value === "boolean";
    case "character.attribute.set":
      return attribute(value.attribute) && typeof value.value === "number" && Number.isInteger(value.value);
    case "character.savingThrow.set":
      return attribute(value.attribute) && typeof value.proficient === "boolean";
    case "character.skill.set":
      return skill(value.skill) && skillProficiency(value.proficiency);
    case "character.rest.short":
      return nonNegativeInteger(value.healing) && (value.rollHitDice === undefined || typeof value.rollHitDice === "boolean") && isRecord(value.hitDiceConsumption);
    case "character.rest.long":
      return (value.recovery === "full" || value.recovery === "partial")
        && Array.isArray(value.selection)
        && value.selection.every(isLongRestSelection)
        && (
          value.resourceFree === undefined
          || typeof value.resourceFree === "boolean"
        );
    default:
      return false;
  }
}

function isConditionOperation(value: unknown): value is SessionConditionOperation {
  if (!isRecord(value) || !nonEmpty(value.type) || !nonEmpty(value.characterId)) return false;
  if (value.type === "character.condition.add" || value.type === "character.condition.update") {
    return isCondition(value.condition);
  }
  return value.type === "character.condition.remove" && nonEmpty(value.conditionId);
}

function isConcentrationOperation(value: unknown): value is SessionConcentrationOperation {
  if (!isRecord(value) || !nonEmpty(value.type) || !nonEmpty(value.characterId)) return false;
  if (value.type === "character.concentration.start") return nonEmpty(value.spellIndex) && nonEmpty(value.spellName);
  return value.type === "character.concentration.end"
    && (value.reason === undefined || value.reason === "manual" || value.reason === "failed-save");
}

function isConditionSeed(value: unknown): value is SessionConditionSeed {
  return isRecord(value) && nonEmpty(value.characterId) && Array.isArray(value.conditions) && value.conditions.every(isCondition);
}

function isCondition(value: unknown): value is SessionCondition {
  return isRecord(value)
    && nonEmpty(value.id)
    && typeof value.name === "string"
    && typeof value.description === "string"
    && typeof value.behavior === "string"
    && typeof value.source === "string"
    && typeof value.notes === "string"
    && Array.isArray(value.tags)
    && value.tags.every((tag) => typeof tag === "string")
    && isRecord(value.duration)
    && nonEmpty(value.duration.type)
    && typeof value.createdAt === "string";
}

function isStatsState(value: unknown): value is SessionStatsState {
  return isRecord(value)
    && Number.isFinite(Number(value.armorClassAdjustment))
    && Number.isFinite(Number(value.initiativeAdjustment))
    && Number.isFinite(Number(value.mobilityAdjustment))
    && Number.isFinite(Number(value.passivePerceptionAdjustment))
    && nonNegativeInteger(value.exhaustion)
    && typeof value.inspiration === "boolean"
    && nonNegativeInteger(value.experience);
}

function isAttributesState(value: unknown): value is SessionAttributesState {
  return isRecord(value) && (["str", "dex", "con", "int", "wis", "cha"] as const).every((key) => Number.isFinite(Number(value[key])));
}

function isLongRestSelection(value: unknown): boolean {
  return isRecord(value)
    && nonEmpty(value.itemId)
    && typeof value.portions === "number"
    && Number.isFinite(value.portions)
    && value.portions > 0;
}

function nonEmpty(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0; }
function integer(value: unknown): value is number { return typeof value === "number" && Number.isInteger(value); }
function nonNegativeInteger(value: unknown): value is number { return integer(value) && value >= 0; }
function positiveInteger(value: unknown): value is number { return nonNegativeInteger(value) && value > 0; }
function attribute(value: unknown): value is SessionAttribute { return value === "str" || value === "dex" || value === "con" || value === "int" || value === "wis" || value === "cha"; }
function dieSides(value: unknown): value is SessionDieSides { return typeof value === "string" && /^d(2|3|4|6|8|10|12|20|100)$/.test(value); }
function skill(value: unknown): value is SessionSkill {
  return typeof value === "string" && new Set<SessionSkill>([
    "acrobatics", "arcana", "athletics", "animalHandling", "performance",
    "deception", "stealth", "history", "intimidation", "insight",
    "investigation", "medicine", "nature", "perception", "persuasion",
    "sleightOfHand", "religion", "survival",
  ]).has(value as SessionSkill);
}
function skillProficiency(value: unknown): value is SessionSkillProficiency { return isSkillProficiency(value); }
function isRecord(value: unknown): value is Record<string, any> { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
