import { broadcastRollResult } from "../../session/rollAdjustment";
import { paySpellSlotAndAdditionalResource } from "../../../../../web/src/models/magic/spells/additionalSpellResource";
import type { HiddenSpellCommitment } from "../../../../../../packages/session-protocol/src/hiddenSpellcasting";
import { applyCriticalDamageRule } from "../../../../../web/src/shared/session-runtime/criticalDamage";
import type { CharacterTemplateProps } from "../../../../../web/src/models/characters/CharacterTemplate";
import { getSpellCastDamageChoices, getSpellOnCastAttackRiders } from "../../../../../web/src/models/magic/spells/spellAttackRiders";
import { resolveAttackRiderDamageChoice } from "../../../../../web/src/models/combat/AttackRider";
import { getAbilityUsageMax } from "../../../../../web/src/models/abilities/abilityActivation";
import { getCharacterGrantedSpells, hasConfiguredGrantedSpellSource, spendGrantedEquipmentSpellUse, spendGrantedSpellAbilityUse, type CharacterGrantedSpell } from "../../../../../web/src/models/characters/characterGrantedSpells";
import { CharacterTemplate } from "../../../../../web/src/models/characters/CharacterTemplate";
import {
  addSpellCastingDescription,
  removeSpellCastingDescription,
  updateSpellCastingDescription,
} from "../../../../../web/src/models/characters/characterMagic";
import {
  restoreCustomSpellSlot,
  spendCustomSpellSlot,
} from "../../../../../web/src/models/characters/customClassConfig";
import {
  restoreSorceryPointDerived,
  spendSorceryPointDerived,
  synchronizeSorceryPointPool,
} from "../../../../../web/src/models/characters/characterSorceryPoints";
import { restoreKi, spendKi } from "../../../../../web/src/models/characters/characterKi";
import {
  restoreChannelDivinity,
  spendChannelDivinity,
} from "../../../../../web/src/models/characters/characterChannelDivinity";
import { withCharacterConditions } from "../../../../../web/src/models/characters/characterConditionStorage";
import type { CharacterSpells } from "../../../../../web/src/models/magic/spells/CharacterSpells";
import type { Spell, SpellResourceCost } from "../../../../../web/src/models/magic/spells/Spell";
import { canPaySpellResourceCost, getEffectiveSpellResourceOptions, spendSpellResourceCost } from "../../../../../web/src/models/magic/spells/spellResourceCost";
import type { MagicCircleLevel } from "../../../../../web/src/models/magic/spells/spellDefinitions";
import type { MetamagicId } from "../../../../../web/src/models/magic/metamagic/Metamagic";
import { SessionActor as AbilitySessionActor } from "../abilities/AbilitySessionActor";
import { parseMagicClientMessage, type SessionMagicOperation, type SessionSpellCastPayment } from "./magicProtocol";
import { resolveSpellCastAction } from "./spellCastResolution";
import { consumeCharacterScroll, getUsableScroll } from "../../../../../web/src/models/characters/characterScrolls";
import { MAX_CHARACTER_STATE_LOG_RECORDS } from "../sheet/characterState";
import type { SessionConditionsState, SessionConnection, SessionHpState } from "../../session/protocol";
import { applyConcentrationOperation } from "../sheet/concentrationState";
import type { SessionAbilityState } from "../abilities/abilityProtocol";
import {
  authorizeCharacterMutation,
  findRuntimeSpell,
  isDigitalDiceRollingEnabled,
  readRuntimeConfig,
} from "../../session/runtimeConfigAccess";
import {
  commitSessionMutation,
  commitSessionMutations,
  createSessionLogRecord,
  readSessionLog,
} from "../../session/sessionLog";
import { broadcastVisibilityFiltered } from "../../session/visibilityDelivery";

const ABILITIES_STATE_KEY = "abilities-state";
const HP_STATE_KEY = "hp-state";
const CONDITIONS_STATE_KEY = "conditions-state";
const HIDDEN_SPELL_STATE_KEY = "hidden-spell-commitments-v1";
const MANUAL_SOURCE_IDS = new Set([
  "manual-feat",
  "manual-race",
  "manual-equipment",
  "custom-system",
  "manual",
  "dm-granted",
]);

type KnownSpellEntry = CharacterSpells["knownSpells"][number];
type RuntimeConfigSnapshot = Awaited<ReturnType<typeof readRuntimeConfig>>;
type SpellAddValidation =
  | { ok: true }
  | { ok: false; code: string; message: string };

export class SessionActor extends AbilitySessionActor {
  override async webSocketMessage(webSocket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
    const parsed = parseMagicClientMessage(raw);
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

    const operations = parsed.type === "session.magic.operation"
      ? [parsed.operation]
      : parsed.operations;
    const secretEntries = (await this.ctx.storage.get<HiddenSpellCommitment[]>(HIDDEN_SPELL_STATE_KEY)) ?? [];
    const pendingForActor = secretEntries.some(item => item.actor.kind === "character"
      && item.actor.characterId === operations[0]?.characterId && !item.revealedAt);
    if (pendingForActor && !operations.every(item =>
      item.type === "character.spell.cast" && item.hiddenResolution === true && connection.role === "MASTER")) {
      sendError(webSocket, "HIDDEN_SPELL_PENDING", "Resolva e revele a conjuração oculta antes de modificar os recursos mágicos.");
      return;
    }
    await this.handleMagicOperations(webSocket, connection, operations);
  }

  private async handleMagicOperations(
    webSocket: WebSocket,
    connection: SessionConnection,
    operations: SessionMagicOperation[],
  ): Promise<void> {
    const characterId = operations[0]?.characterId;
    if (!characterId || operations.some((operation) => operation.characterId !== characterId)) {
      sendError(webSocket, "MAGIC_BATCH_INVALID", "Magic operation batches must target one character.");
      return;
    }

    const [abilityState, hpState, conditionsState, runtimeConfig, log] = await Promise.all([
      this.ctx.storage.get<Record<string, SessionAbilityState>>(ABILITIES_STATE_KEY).then((value) => value ?? {}),
      this.ctx.storage.get<Record<string, SessionHpState>>(HP_STATE_KEY).then((value) => value ?? {}),
      this.ctx.storage.get<Record<string, SessionConditionsState>>(CONDITIONS_STATE_KEY).then((value) => value ?? {}),
      readRuntimeConfig(this.ctx.storage),
      readSessionLog(this.ctx.storage),
    ]);

    const storedAbility = abilityState[characterId];
    const hp = hpState[characterId];
    const conditions = conditionsState[characterId];
    if (!storedAbility?.initialized || !hp || !conditions?.initialized) {
      sendError(webSocket, "MAGIC_STATE_NOT_INITIALIZED", "Magic state for this character has not been initialized by the MASTER.");
      return;
    }

    const authorization = authorizeCharacterMutation(
      connection,
      runtimeConfig,
      characterId,
    );
    if (!authorization.ok) {
      sendError(webSocket, authorization.code, authorization.message);
      return;
    }
    if (connection.role !== "MASTER" && hp.ownerUserId !== connection.userId) {
      sendError(webSocket, "CHARACTER_ACCESS_DENIED", "You cannot change magic for this character.");
      return;
    }

    let current: CharacterTemplate;
    try {
      current = hydrateCharacter(storedAbility, hp, conditions)
        .withExhaustionRules(runtimeConfig?.config.restRules?.exhaustion);
    } catch {
      sendError(webSocket, "MAGIC_STATE_INVALID", "The authoritative character snapshot is invalid.");
      return;
    }

    const castOperation = operations.find((operation) => operation.type === "character.spell.cast");
    if (castOperation) {
      if (operations.length !== 1) {
        sendError(webSocket, "SPELL_CAST_BATCH_INVALID", "Spell casts must be sent as a single authoritative operation.");
        return;
      }
      await this.handleSpellCast(
        webSocket,
        connection,
        castOperation,
        current,
        storedAbility,
        hp,
        conditions,
        abilityState,
        conditionsState,
        runtimeConfig,
        log,
      );
      return;
    }

    let previousAbilityState = storedAbility;
    const records = [];

    for (const operation of operations) {
      if (operation.type === "character.spell.add") {
        const validation = validateSpellAdd(
          connection,
          current,
          runtimeConfig,
          operation.spellEntry as unknown as KnownSpellEntry,
        );
        if (!validation.ok) {
          sendError(webSocket, validation.code, validation.message);
          return;
        }
      }

      const next = applyMagicOperation(current, operation);
      if (!next || JSON.stringify(current.toJSON()) === JSON.stringify(next.toJSON())) {
        sendError(webSocket, "MAGIC_OPERATION_REJECTED", "The requested magic operation is invalid for the current character state.");
        return;
      }

      records.push(createSessionLogRecord({
        actorId: connection.userId,
        operation,
        reverseOperation: {
          type: "character.ability.restore",
          characterId,
          snapshot: { ability: previousAbilityState, hp, conditions },
        },
      }));

      previousAbilityState = {
        characterId,
        character: next.toJSON() as unknown as Record<string, unknown>,
        initialized: true,
        revision: previousAbilityState.revision + 1,
      };
      current = next;
    }

    abilityState[characterId] = previousAbilityState;

    await commitSessionMutations(this.ctx.storage, this.ctx.getWebSockets(), {
      writes: { [ABILITIES_STATE_KEY]: abilityState },
      records,
      currentLog: log,
      maxRecords: MAX_CHARACTER_STATE_LOG_RECORDS,
    });

    broadcast(this.ctx.getWebSockets(), {
      type: "session.abilities.updated",
      character: previousAbilityState,
    });
  }

  private async handleSpellCast(
    webSocket: WebSocket,
    connection: SessionConnection,
    operation: Extract<SessionMagicOperation, { type: "character.spell.cast" }>,
    character: CharacterTemplate,
    storedAbility: SessionAbilityState,
    hp: SessionHpState,
    conditions: SessionConditionsState,
    abilityState: Record<string, SessionAbilityState>,
    conditionsState: Record<string, SessionConditionsState>,
    runtimeConfig: RuntimeConfigSnapshot,
    log: Awaited<ReturnType<typeof readSessionLog>>,
  ): Promise<void> {
    if ((operation.counterspelled || operation.hiddenResolution || operation.preResolvedResult) && connection.role !== "MASTER") {
      sendError(webSocket, "COUNTERSPELL_INTERNAL_ONLY", "A anulação de magias é controlada pelo servidor.");
      return;
    }
    const counterspelled = operation.counterspelled === true;
    const hiddenResolution = operation.hiddenResolution === true;
    const spell = findRuntimeSpell(runtimeConfig, operation.spellIndex);
    if (!spell) {
      sendError(webSocket, "SPELL_NOT_FOUND", "The requested spell is not part of the active session configuration.");
      return;
    }

    const sourceResolution = resolveCastSource(character, spell, operation.sourceId);
    if (!sourceResolution.ok) {
      sendError(webSocket, sourceResolution.code, sourceResolution.message);
      return;
    }

    if (operation.castLevel < spell.slotLevel || operation.castLevel > 9) {
      sendError(webSocket, "SPELL_CAST_LEVEL_INVALID", "The selected cast level is not valid for this spell.");
      return;
    }
    if (spell.slotLevel === 0 && operation.castLevel !== 0) {
      sendError(webSocket, "CANTRIP_CAST_LEVEL_INVALID", "Cantrips do not consume higher-level spell slots.");
      return;
    }

    const payment = applySpellCastPayment(
      character,
      spell,
      sourceResolution.grant,
      operation.castLevel,
      operation.payment,
    );
    if (!payment.ok) {
      sendError(webSocket, payment.code, payment.message);
      return;
    }

    const allowedTypes = getSpellCastDamageChoices(spell);
    const chosenType = operation.selectedDamageType;
    if ((allowedTypes.length && (!chosenType || !allowedTypes.includes(chosenType)))
      || (chosenType && !allowedTypes.includes(chosenType))) {
      sendError(webSocket, "SPELL_DAMAGE_TYPE_INVALID", "Choose an allowed damage type for this spell.");
      return;
    }
    const configuredRiders = getSpellOnCastAttackRiders(spell);
    if (configuredRiders.some(rider => rider.weaponSelection === "onActivation")) {
      if (!operation.selectedWeaponId || !character.get("equipment").weapons.some(weapon => weapon.id === operation.selectedWeaponId)) {
        sendError(webSocket, "SPELL_WEAPON_REQUIRED", "Choose an equipped weapon for this spell.");
        return;
      }
    }
    const spellRiders = resolveAttackRiderDamageChoice(
      configuredRiders.map(rider => rider.weaponSelection === "onActivation"
        ? { ...rider, weaponId: operation.selectedWeaponId }
        : rider),
      chosenType,
    );
    if (spellRiders.length) {
      if (!spell.concentration) {
        sendError(webSocket, "SPELL_RIDER_CONCENTRATION", "Target-specific spell riders require concentration.");
        return;
      }
      if (spellRiders.some(rider => rider.targetSelection === "onCast")) {
        const initiative = await this.ctx.storage.get<{ session?: { entries?: Array<{ id: string }> } }>("initiative-state");
        const targetId = operation.targetEntryId?.trim();
        if (!targetId || !initiative?.session?.entries?.some(entry => entry.id === targetId)) {
          sendError(webSocket, "SPELL_RIDER_TARGET_REQUIRED", "Choose a combat target for this mark before casting.");
          return;
        }
      }
    }

    let nextConditions = conditions;
    if (spell.concentration && !counterspelled) {
      const concentration = applyConcentrationOperation(
        conditions,
        {
          type: "character.concentration.start",
          characterId: operation.characterId,
          spellIndex: spell.index,
          spellName: spell.displayName || spell.name,
        },
        connection,
        hp.ownerUserId,
      );
      if (!concentration.ok) {
        sendError(webSocket, concentration.code, concentration.message);
        return;
      }
      nextConditions = concentration.next;
      if (spellRiders.length) {
        const targetEntryId = operation.targetEntryId!;
        nextConditions = {
          ...nextConditions,
          conditions: nextConditions.conditions.map(condition =>
            condition.tags.includes("dnd-manager:concentrating")
              ? {
                  ...condition,
                  bonuses: {
                    ...(typeof condition.bonuses === "object" && condition.bonuses !== null ? condition.bonuses : {}),
                    attackRiders: spellRiders.map(rider => ({
                      ...rider,
                      targetEntryId: rider.targetSelection === "onCast" ? targetEntryId : rider.targetEntryId,
                    })),
                  },
                }
              : condition,
          ),
        };
      }
    }

    let actionResult: ReturnType<typeof resolveSpellCastAction> | undefined;
    if (!counterspelled) try {
      actionResult = operation.preResolvedResult
        ? operation.preResolvedResult as unknown as ReturnType<typeof resolveSpellCastAction>
        : resolveSpellCastAction({
        requestId: operation.requestId,
        actorId: connection.userId,
        character: payment.character,
        spell,
        source: sourceResolution.source,
        castLevel: operation.castLevel,
        mode: operation.mode,
        visibility: operation.visibility,
        rollDice: isDigitalDiceRollingEnabled(runtimeConfig),
        targetEntryId: operation.targetEntryId,
        selectedDamageType: chosenType,
      });
      if (!operation.preResolvedResult) applyCriticalDamageRule(actionResult, runtimeConfig?.config.criticalDamage);
    } catch (error) {
      sendError(
        webSocket,
        "SPELL_RESOLUTION_INVALID",
        error instanceof Error
          ? error.message
          : "The structured spell resolution is invalid.",
      );
      return;
    }

    if (hiddenResolution) {
      const entries = (await this.ctx.storage.get<HiddenSpellCommitment[]>(HIDDEN_SPELL_STATE_KEY)) ?? [];
      const commitment = entries.find(item => item.id === operation.requestId && item.resolvedAt && !item.revealedAt);
      if (!commitment) {
        sendError(webSocket, "HIDDEN_SPELL_NOT_PENDING", "Conjuração oculta não encontrada para resolução.");
        return;
      }
      if (actionResult) commitment.privateResult = actionResult as unknown as Record<string, unknown>;
      if (!counterspelled && spellRiders.length) {
        commitment.privateRiders = spellRiders as unknown as Array<Record<string, unknown>>;
      }
      await this.ctx.storage.put(HIDDEN_SPELL_STATE_KEY, entries);
      return;
    }

    const characterChanged = JSON.stringify(character.toJSON()) !== JSON.stringify(payment.character.toJSON());
    const conditionsChanged = nextConditions.revision !== conditions.revision;
    const nextAbility: SessionAbilityState = characterChanged
      ? {
          characterId: operation.characterId,
          character: payment.character.toJSON() as unknown as Record<string, unknown>,
          initialized: true,
          revision: storedAbility.revision + 1,
        }
      : storedAbility;

    const writes: Record<string, unknown> = {};
    if (characterChanged) {
      abilityState[operation.characterId] = nextAbility;
      writes[ABILITIES_STATE_KEY] = abilityState;
    }
    if (conditionsChanged) {
      conditionsState[operation.characterId] = nextConditions;
      writes[CONDITIONS_STATE_KEY] = conditionsState;
    }

    if (characterChanged || conditionsChanged) {
      await commitSessionMutation(this.ctx.storage, this.ctx.getWebSockets(), {
        writes,
        currentLog: log,
        maxRecords: MAX_CHARACTER_STATE_LOG_RECORDS,
        record: createSessionLogRecord({
          actorId: connection.userId,
          operation,
          reverseOperation: {
            type: "character.ability.restore",
            characterId: operation.characterId,
            snapshot: {
              ability: structuredClone(storedAbility),
              hp: structuredClone(hp),
              conditions: structuredClone(conditions),
            },
          },
        }),
      });

      if (characterChanged) {
        broadcast(this.ctx.getWebSockets(), {
          type: "session.abilities.updated",
          character: nextAbility,
        });
      }
      if (conditionsChanged) {
        broadcast(this.ctx.getWebSockets(), {
          type: "session.conditions.updated",
          character: nextConditions,
        });
      }
    }

    if (actionResult) await broadcastRollResult(this.ctx.storage, this.ctx.getWebSockets(), {
      type: "session.action.result", result: actionResult,
    });
  }
}

type CastSourceResolution =
  | { ok: true; source: KnownSpellEntry["source"]; grant?: CharacterGrantedSpell }
  | { ok: false; code: string; message: string };

function resolveCastSource(
  character: CharacterTemplate,
  spell: Spell,
  sourceId: string,
): CastSourceResolution {
  const matchedGrant = getCharacterGrantedSpells(character).find(entry => entry.index === spell.index && entry.source.sourceId === sourceId);
  const known = character.getOrCreateMagic().spells.knownSpells.find(
    (entry) => entry.spells.id === spell.index && entry.source.sourceId === sourceId,
  );
  if (known) {
    if (!matchedGrant && hasConfiguredGrantedSpellSource(character, spell.index, sourceId)) {
      return { ok: false, code: "SPELL_SOURCE_LOCKED", message: "The granted spell prerequisites are not met." };
    }
    if (spell.slotLevel > 0 && known.source.type === "class") {
      const classEntry = (character.get("sheet").classes ?? []).find(
        (entry) => entry.className === known.source.sourceId,
      );
      const mode = classEntry?.knownSpells?.mode;
      if ((mode === "prepared-only" || mode === "spellbook") && !known.spells.prepared) {
        return {
          ok: false,
          code: "SPELL_NOT_PREPARED",
          message: "This spell must be prepared before it can be cast.",
        };
      }
    }
    return { ok: true, source: known.source, grant: matchedGrant };
  }

  const grant = getCharacterGrantedSpells(character).find(
    (entry) => entry.index === spell.index && entry.source.sourceId === sourceId,
  );
  return grant
    ? { ok: true, source: grant.source, grant }
    : {
        ok: false,
        code: "SPELL_SOURCE_NOT_FOUND",
        message: "The requested spell source is not available to this character.",
      };
}

type CastPaymentResult =
  | { ok: true; character: CharacterTemplate }
  | { ok: false; code: string; message: string };

function applySpellCastPayment(
  character: CharacterTemplate,
  spell: Spell,
  grant: CharacterGrantedSpell | undefined,
  castLevel: number,
  payment: SessionSpellCastPayment,
): CastPaymentResult {
  if (grant?.additionalResourceCost) return paySpellSlotAndAdditionalResource(character, spell, grant.additionalResourceCost, castLevel, payment);
  if (payment.type === "linked-resource") return { ok: false, code: "SPELL_RESOURCE_PAYMENT_INVALID", message: "Esta origem não permite pagar com o recurso vinculado." };
  if (grant?.scrollItemId) {
    if (payment.type !== "scroll" || payment.itemId !== grant.scrollItemId) {
      return { ok: false, code: "SCROLL_PAYMENT_REQUIRED", message: "This spell can only be cast by consuming its scroll." };
    }
    if (castLevel !== spell.slotLevel || !getUsableScroll(character, payment.itemId, spell.index)) {
      return { ok: false, code: "SCROLL_UNAVAILABLE", message: "The scroll is no longer available in the hand or pocket." };
    }
    return { ok: true, character: consumeCharacterScroll(character, payment.itemId, spell.index) };
  }
  if (payment.type === "scroll") {
    return { ok: false, code: "SCROLL_PAYMENT_INVALID", message: "This spell is not granted by that scroll." };
  }
  if (payment.type === "none") {
    const options = getEffectiveSpellResourceOptions(character, spell);
    const sourceRequiresPayment = Boolean(
      grant
      && grant.castingMode === "source"
      && (
        grant.resourceCost
        || grant.usageSource
        || grant.equipmentSpellUsageSource
        || grant.usage
      ),
    );
    const isAtWillGrant = Boolean(
      grant
      && grant.castingMode === "source"
      && !sourceRequiresPayment,
    );
    const ordinaryCantrip = spell.slotLevel === 0 && !sourceRequiresPayment;
    if (
      ordinaryCantrip
      || isAtWillGrant
      || (!grant && !options.useSlots && options.resources.length === 0)
    ) {
      return { ok: true, character };
    }
    return {
      ok: false,
      code: "SPELL_PAYMENT_REQUIRED",
      message: "This spell requires a spell slot, resource, or granted-use charge.",
    };
  }

  if (payment.type === "slot") {
    if (grant && grant.castingMode === "source") {
      return {
        ok: false,
        code: "SPELL_SLOT_PAYMENT_NOT_ALLOWED",
        message: "This granted spell cannot be cast with normal spell slots.",
      };
    }
    const options = getEffectiveSpellResourceOptions(character, spell);
    if (!options.useSlots || payment.level !== castLevel || payment.level < spell.slotLevel) {
      return {
        ok: false,
        code: "SPELL_SLOT_PAYMENT_INVALID",
        message: "The selected spell slot cannot pay for this cast.",
      };
    }
    if (payment.pool === "pact") {
      const pact = character.getPactSlots();
      if (!pact || pact.current <= 0 || pact.level !== payment.level) {
        return { ok: false, code: "PACT_SLOT_UNAVAILABLE", message: "The selected pact slot is unavailable." };
      }
      return { ok: true, character: character.spendPactSlot() };
    }
    const slot = character.getSpellSlots()[payment.level as MagicCircleLevel];
    if (!slot || slot.current <= 0) {
      return { ok: false, code: "SPELL_SLOT_UNAVAILABLE", message: "The selected spell slot is unavailable." };
    }
    return { ok: true, character: character.spendSpellSlot(payment.level as MagicCircleLevel) };
  }

  if (payment.type === "resource") {
    const options = getEffectiveSpellResourceOptions(character, spell);
    const baseCost = grant?.resourceCost?.resource === payment.resource
      ? grant.resourceCost
      : options.resources.find((entry) => entry.resource === payment.resource);
    if (!baseCost || (grant && grant.castingMode === "source" && grant.resourceCost?.resource !== payment.resource)) {
      return {
        ok: false,
        code: "SPELL_RESOURCE_PAYMENT_INVALID",
        message: "The selected resource cannot pay for this spell.",
      };
    }
    const cost: SpellResourceCost = {
      ...baseCost,
      amount: Math.max(1, Math.trunc(baseCost.amount))
        + Math.max(0, castLevel - spell.slotLevel),
    };
    if (!canPaySpellResourceCost(character, cost)) {
      return { ok: false, code: "SPELL_RESOURCE_UNAVAILABLE", message: "The selected spell resource is insufficient." };
    }
    return { ok: true, character: spendSpellResourceCost(character, cost) };
  }

  if (payment.type === "equipment-spell-use") {
    if (
      !grant?.equipmentSpellUsageSource
      || !sameEquipmentSpellUsageSource(
        grant.equipmentSpellUsageSource,
        payment.source,
      )
      || !grant.usage
    ) {
      return {
        ok: false,
        code: "SPELL_EQUIPMENT_PAYMENT_INVALID",
        message: "The selected equipment spell charge cannot pay for this spell.",
      };
    }
    const maximum = getAbilityUsageMax(character, grant.usage);
    if (grant.usage.used >= maximum) {
      return {
        ok: false,
        code: "SPELL_EQUIPMENT_USE_UNAVAILABLE",
        message: "No equipment spell charges remain.",
      };
    }
    return {
      ok: true,
      character: spendGrantedEquipmentSpellUse(character, payment.source),
    };
  }

  if (!grant?.usageSource || !sameUsageSource(grant.usageSource, payment.source) || !grant.usage) {
    return {
      ok: false,
      code: "SPELL_ABILITY_PAYMENT_INVALID",
      message: "The selected granted-use charge cannot pay for this spell.",
    };
  }
  const maximum = getAbilityUsageMax(character, grant.usage);
  const chargeCost = Math.max(1, Math.trunc(grant.abilityChargeCost ?? 1));
  if (maximum - grant.usage.used < chargeCost) {
    return { ok: false, code: "SPELL_ABILITY_USE_UNAVAILABLE", message: "Not enough granted spell charges remain." };
  }
  return {
    ok: true,
    character: spendGrantedSpellAbilityUse(character, payment.source, chargeCost),
  };
}

function sameEquipmentSpellUsageSource(
  left: NonNullable<CharacterGrantedSpell["equipmentSpellUsageSource"]>,
  right: NonNullable<CharacterGrantedSpell["equipmentSpellUsageSource"]>,
): boolean {
  return left.itemId === right.itemId
    && left.spellIndex === right.spellIndex;
}

function sameUsageSource(
  left: NonNullable<CharacterGrantedSpell["usageSource"]>,
  right: NonNullable<CharacterGrantedSpell["usageSource"]>,
): boolean {
  if (left.type !== right.type || left.abilityId !== right.abilityId) return false;
  if (left.type === "equipment" && right.type === "equipment") return left.itemId === right.itemId;
  if (left.type === "condition" && right.type === "condition") return left.conditionId === right.conditionId;
  return true;
}

function validateSpellAdd(
  connection: SessionConnection,
  character: CharacterTemplate,
  runtimeConfig: RuntimeConfigSnapshot,
  entry: KnownSpellEntry,
): SpellAddValidation {
  const spellIndex = entry.spells.id.trim();
  const source = entry.source;
  const acquisition = entry.acquisition;

  const alreadyKnown = character
    .getOrCreateMagic()
    .spells.knownSpells.some((known) => known.spells.id === spellIndex);
  if (alreadyKnown) {
    return {
      ok: false,
      code: "SPELL_ALREADY_KNOWN",
      message: "This character already knows this spell.",
    };
  }

  const classes = character.get("sheet").classes ?? [];
  if (source.type === "class") {
    const classEntry = classes.find((candidate) => candidate.className === source.sourceId);
    if (!classEntry) {
      return {
        ok: false,
        code: "SPELL_SOURCE_CLASS_INVALID",
        message: "The selected spell source is not one of this character's classes.",
      };
    }
    if (classEntry.castingAttribute && classEntry.castingAttribute !== source.attribute) {
      return {
        ok: false,
        code: "SPELL_SOURCE_ATTRIBUTE_INVALID",
        message: "The selected casting attribute does not match the class configuration.",
      };
    }
  }

  if (MANUAL_SOURCE_IDS.has(source.sourceId) && !acquisition) {
    return {
      ok: false,
      code: "SPELL_ACQUISITION_REQUIRED",
      message: "Manual session spell additions must include acquisition metadata.",
    };
  }

  if (!acquisition) return { ok: true };

  if (acquisition.reason !== "manual" && acquisition.reason !== "campaign-grant") {
    return { ok: true };
  }

  const characterLevel = classes.reduce((total, candidate) => total + candidate.level, 0);
  if (acquisition.characterLevel !== characterLevel) {
    return {
      ok: false,
      code: "SPELL_ACQUISITION_LEVEL_STALE",
      message: "The character level changed before this spell acquisition was committed.",
    };
  }

  if (acquisition.reason === "campaign-grant") {
    if (
      connection.role !== "MASTER"
      || source.type !== "ability"
      || source.sourceId !== "dm-granted"
      || acquisition.sourceType !== "campaign"
    ) {
      return {
        ok: false,
        code: "SPELL_CAMPAIGN_GRANT_MASTER_REQUIRED",
        message: "Only the MASTER can add a spell as a campaign grant.",
      };
    }
  } else {
    const sourceValidation = validateManualSource(character, entry);
    if (!sourceValidation.ok) return sourceValidation;
  }

  const catalogOrigin = acquisition.notes?.trim();
  if (catalogOrigin !== "spell-catalog:official" && catalogOrigin !== "spell-catalog:homebrew") {
    return {
      ok: false,
      code: "SPELL_CATALOG_ORIGIN_REQUIRED",
      message: "Manual spell acquisition must identify whether the spell came from the official or homebrew catalog.",
    };
  }

  if (catalogOrigin === "spell-catalog:homebrew" && !findRuntimeSpell(runtimeConfig, spellIndex)) {
    return {
      ok: false,
      code: "HOMEBREW_SPELL_NOT_IN_CREATION",
      message: "This homebrew spell is not part of the active saved Creation configuration.",
    };
  }

  return { ok: true };
}

function validateManualSource(
  character: CharacterTemplate,
  entry: KnownSpellEntry,
): SpellAddValidation {
  const source = entry.source;
  const acquisition = entry.acquisition;
  if (!acquisition || acquisition.reason !== "manual") {
    return {
      ok: false,
      code: "SPELL_ACQUISITION_INVALID",
      message: "The spell acquisition metadata is invalid.",
    };
  }

  if (source.type === "class") {
    const classEntry = (character.get("sheet").classes ?? []).find(
      (candidate) => candidate.className === source.sourceId,
    );
    if (
      !classEntry
      || acquisition.sourceType !== "class"
      || acquisition.className !== classEntry.className
      || acquisition.classLevel !== classEntry.level
    ) {
      return {
        ok: false,
        code: "SPELL_MANUAL_CLASS_SOURCE_INVALID",
        message: "The manual class spell acquisition does not match the character's current class.",
      };
    }
    return { ok: true };
  }

  const valid =
    (source.type === "feat" && source.sourceId === "manual-feat" && acquisition.sourceType === "feat")
    || (source.type === "race" && source.sourceId === "manual-race" && acquisition.sourceType === "race")
    || (source.type === "equipment" && source.sourceId === "manual-equipment" && acquisition.sourceType === "equipment")
    || (source.type === "ability" && source.sourceId === "custom-system" && acquisition.sourceType === "ability")
    || (source.type === "ability" && source.sourceId === "manual" && acquisition.sourceType === "manual");

  if (!valid) {
    return {
      ok: false,
      code: "SPELL_MANUAL_SOURCE_INVALID",
      message: "The selected manual spell source is not valid for session acquisition.",
    };
  }

  return { ok: true };
}

function applyMagicOperation(character: CharacterTemplate, operation: SessionMagicOperation): CharacterTemplate | null {
  switch (operation.type) {
    case "character.spell.cast":
      // Intercepted atomically by handleSpellCast before generic magic mutation handling.
      return null;
    case "character.spell.prepare":
      return character.setSpellPrepared(operation.spellIndex, operation.prepared);
    case "character.spell.add":
      return character.addSpell(operation.spellEntry as unknown as CharacterSpells["knownSpells"][number]);
    case "character.spell.remove":
      return character.removeSpell(operation.spellIndex);
    case "character.spell.castingDescription.add":
      return addSpellCastingDescription(character, operation.spellIndex);
    case "character.spell.castingDescription.update":
      return updateSpellCastingDescription(character, operation.spellIndex, operation.descriptionIndex, operation.description);
    case "character.spell.castingDescription.remove":
      return removeSpellCastingDescription(character, operation.spellIndex, operation.descriptionIndex);
    case "character.spellSlot.spend":
      return character.spendSpellSlot(operation.level as MagicCircleLevel);
    case "character.spellSlot.restore":
      return character.restoreSpellSlot(operation.level as MagicCircleLevel);
    case "character.pactSlot.spend":
      return character.spendPactSlot();
    case "character.pactSlot.restore":
      return character.restorePactSlot();
    case "character.customSpellSlot.spend":
      return spendCustomSpellSlot(character, operation.poolId, operation.level);
    case "character.customSpellSlot.restore":
      return restoreCustomSpellSlot(character, operation.poolId, operation.level);
    case "character.metamagic.add":
      return synchronizeSorceryPointPool(character.addMetamagic(operation.metamagicId as MetamagicId));
    case "character.metamagic.remove":
      return synchronizeSorceryPointPool(character.removeMetamagic(operation.metamagicId as MetamagicId));
    case "character.sorceryPoint.spend":
      return spendSorceryPointDerived(character);
    case "character.sorceryPoint.restore":
      return restoreSorceryPointDerived(character);
    case "character.ki.spend":
      return spendKi(character);
    case "character.ki.restore":
      return restoreKi(character);
    case "character.channelDivinity.spend":
      return spendChannelDivinity(character);
    case "character.channelDivinity.restore":
      return restoreChannelDivinity(character);
  }
}

function hydrateCharacter(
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
      stats: hp.statsInitialized ? { ...sheet.stats, exhaustion: hp.stats.exhaustion } : sheet.stats,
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

function readConnection(webSocket: WebSocket): SessionConnection | null {
  try { return webSocket.deserializeAttachment() as SessionConnection; }
  catch { return null; }
}
function sendError(webSocket: WebSocket, code: string, message: string): void {
  try { webSocket.send(JSON.stringify({ type: "session.error", code, message })); } catch {}
}
function broadcast(sockets: WebSocket[], message: unknown): void {
  const payload = JSON.stringify(message);
  for (const socket of sockets) {
    try { socket.send(payload); } catch {}
  }
}
