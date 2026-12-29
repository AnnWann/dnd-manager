import { CREATURE_SKILL_OPTIONS } from "./CreatureRolls.js"
import { estimateCreatureChallenge, type CreatureChallengeEstimate } from "./CreatureChallenge.js"
import { inferCreatureHitDice, normalizeCreatureHitDice } from "./CreatureHitDice.js"
import type { Attribute } from "../sheet/Attribute"
import { SKILL_PROFICIENCY_MULTIPLIER, type Skill, type SkillProficiency } from "../sheet/Skills.js"
import { inferDamageAffinitiesFromLegacy, normalizeDamageAffinities, type DamageAffinity, type DamageType } from "../combat/Damage.js"
import { normalizeCreatureDrops, type CreatureDrops } from "./CreatureDrops.js"

export type CreatureSide = "ally" | "enemy" | "neutral"

export type CreatureAbilityScores = {
  str: number
  dex: number
  con: number
  int: number
  wis: number
  cha: number
}

export type CreatureDamagePart = {
  formula: string
  damageType: DamageType | "healing"
  /** Name of this damage component, e.g. "Ataque Furtivo" or "Marca do Caçador". */
  label?: string
  /** Optional damage is selected for each initiative feature roll; off by default. */
  optional?: boolean
}

export type CreatureFeatureMechanics =
  | { kind: "attack"; attackType: "weapon" | "spell" | "other"; rangeType: "melee" | "ranged"; attackBonus: number; attribute?: Attribute; magical?: boolean; reach?: string; damage: CreatureDamagePart[] }
  | { kind: "save"; saveAttribute: Attribute; dc: number; onSuccess: "none" | "half" | "full"; damage: CreatureDamagePart[] }
  | { kind: "check"; checkType: "ability" | "skill"; checkAttribute: Attribute; checkSkill?: Skill; dc: number; onSuccess: "none" | "half" | "full"; damage: CreatureDamagePart[] }
  | { kind: "contest"; actorType: "ability" | "skill"; actorAttribute: Attribute; actorSkill?: Skill; actorBonus: number; targetType: "ability" | "skill"; targetAttribute: Attribute; targetSkill?: Skill; damage: CreatureDamagePart[] }
  | { kind: "damage"; damage: CreatureDamagePart[] }

export type CreatureFeatureUsage = {
  max: number
  reset: "shortRest" | "longRest" | "manual"
}

export type CreatureFeature = {
  id: string
  name: string
  description: string
  mechanics?: CreatureFeatureMechanics
  usage?: CreatureFeatureUsage
}

export type CreatureSpellUsage =
  | { type: "atWill" }
  | { type: "perDay"; uses: number }
  | { type: "slots" }

export type CreatureSpellReference = {
  spellIndex: string
  usage: CreatureSpellUsage
  /**
   * Fixed cast level for innate/limited-use casting. Slot-based spells choose
   * the slot level at cast time, so this field is ignored for slot casting.
   */
  castLevel?: number
}

export type CreatureSpellcasting = {
  /** Effective spellcaster level, used for cantrip and level-based scaling. */
  casterLevel: number
  /** Ability used for automatic spell attack/DC calculation. */
  ability: Attribute
  /** Optional monster-stat-block override. Omit to derive from CR + ability. */
  saveDc?: number
  /** Optional monster-stat-block override. Omit to derive from CR + ability. */
  attackBonus?: number
  /** Shared spell slots by circle. Cantrips never consume slots. */
  slots: Partial<Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9, number>>
  spells: CreatureSpellReference[]
}

export type CreatureFeatureField =
  | "traits"
  | "actions"
  | "bonusActions"
  | "reactions"
  | "legendaryActions"

export type CompendiumCreature = {
  id: string
  /** Nome verdadeiro/canônico conhecido pelo mestre. */
  name: string
  /** Nome genérico mostrado aos jogadores na iniciativa por padrão. */
  basicName: string
  category: string
  size: string
  challengeRating: string
  challengeEstimate?: CreatureChallengeEstimate
  defeatXp?: number
  /** Optional named folder used only to organize the compendium UI. */
  folder?: string
  unique: boolean
  /** Number of initiative turns created for this unique creature. */
  initiativeTurns: number
  defaultSide: CreatureSide

  initiativeBonus: number
  armorClass?: number
  hitDice?: string
  /** Opt-in portrait/name shown in the session companion gallery. */
  showInCompanions?: boolean
  maxHp?: number
  speed: string
  passivePerception?: number
  abilityScores: CreatureAbilityScores

  savingThrows: string
  skills: string
  skillProficiencies?: Partial<Record<Skill, Exclude<SkillProficiency, "none">>>
  vulnerabilities: string
  resistances: string
  immunities: string
  damageAffinities: DamageAffinity[]
  conditionImmunities: string
  senses: string
  languages: string

  /**
   * Session user allowed to control this creature like a familiar, mount or
   * companion. Undefined keeps the full stat block MASTER-only.
   */
  ownerUserId?: string
  /** Presentation group for owned persistent creatures. */
  controlKind?: "familiar" | "companion" | "mount"

  /** Optional monster-style spellcasting block backed by compendium spells. */
  spellcasting?: CreatureSpellcasting

  traits: CreatureFeature[]
  actions: CreatureFeature[]
  bonusActions: CreatureFeature[]
  reactions: CreatureFeature[]
  legendaryActions: CreatureFeature[]
  combatNotes: string

  /** Loot enviado ao chão quando uma cópia da criatura morre na iniciativa. */
  drops: CreatureDrops

  /**
   * Portrait or representative image of the creature.
   *
   * The property keeps its original name so existing local compendiums remain
   * compatible. Imported/exported JSON also accepts the clearer `imageUrl`
   * alias.
   */
  sheetImageUrl?: string
  createdAt: number
  updatedAt: number
}

export type CreatureCompendiumState = {
  version: 1
  folders?: string[]
  creatures: CompendiumCreature[]
  updatedAt: number
}

const DEFAULT_ABILITY_SCORES: CreatureAbilityScores = {
  str: 10,
  dex: 10,
  con: 10,
  int: 10,
  wis: 10,
  cha: 10,
}

export function createCreatureFeature(
  patch: Partial<CreatureFeature> = {},
): CreatureFeature {
  return {
    id: patch.id?.trim() || crypto.randomUUID(),
    name: patch.name ?? "",
    description: patch.description ?? "",
    mechanics: normalizeCreatureFeatureMechanics(patch.mechanics),
    usage: normalizeCreatureFeatureUsage(patch.usage),
  }
}

export function createCompendiumCreature(
  patch: Partial<CompendiumCreature> = {},
): CompendiumCreature {
  const now = Date.now()

  return {
    id: patch.id ?? crypto.randomUUID(),
    name: patch.name ?? "Nova criatura",
    basicName: patch.basicName?.trim() || patch.name?.trim() || "Nova criatura",
    category: patch.category ?? "Monstro",
    size: patch.size ?? "Médio",
    challengeRating: estimateCreatureChallenge(patch)?.rating ?? patch.challengeRating ?? "",
    challengeEstimate: patch.challengeEstimate,
    defeatXp: patch.defeatXp,
    folder: optionalStringValue(patch.folder),
    unique: patch.unique ?? false,
    initiativeTurns: Math.max(1, Math.trunc(finiteNumber(patch.initiativeTurns, 1))),
    defaultSide: patch.defaultSide ?? "enemy",
    initiativeBonus: finiteNumber(patch.initiativeBonus),
    armorClass: optionalFiniteNumber(patch.armorClass),
    maxHp: optionalFiniteNumber(patch.maxHp),
    hitDice: normalizeCreatureHitDice(patch.hitDice) ?? inferCreatureHitDice(patch),
    showInCompanions: patch.showInCompanions === true,
    speed: patch.speed ?? "9 m",
    passivePerception: optionalFiniteNumber(patch.passivePerception),
    abilityScores: normalizeAbilityScores(patch.abilityScores),
    savingThrows: patch.savingThrows ?? "",
    skills: patch.skills ?? "",
    skillProficiencies: normalizeCreatureSkillProficiencies(patch.skillProficiencies),
    vulnerabilities: patch.vulnerabilities ?? "",
    resistances: patch.resistances ?? "",
    immunities: patch.immunities ?? "",
    damageAffinities: normalizeDamageAffinities(
      patch.damageAffinities?.length
        ? patch.damageAffinities
        : inferDamageAffinitiesFromLegacy(patch.vulnerabilities, patch.resistances, patch.immunities),
    ),
    conditionImmunities: patch.conditionImmunities ?? "",
    senses: patch.senses ?? "",
    languages: patch.languages ?? "",
    ownerUserId: optionalStringValue(patch.ownerUserId),
    controlKind: patch.controlKind ?? "companion",
    spellcasting: normalizeCreatureSpellcasting(patch.spellcasting),
    traits: normalizeCreatureFeatures(patch.traits, "Traço"),
    actions: normalizeCreatureFeatures(patch.actions, "Ação"),
    bonusActions: normalizeCreatureFeatures(patch.bonusActions, "Ação bônus"),
    reactions: normalizeCreatureFeatures(patch.reactions, "Reação"),
    legendaryActions: normalizeCreatureFeatures(
      patch.legendaryActions,
      "Ação lendária",
    ),
    combatNotes: patch.combatNotes ?? "",
    drops: normalizeCreatureDrops(patch.drops),
    sheetImageUrl: patch.sheetImageUrl,
    createdAt: finiteNumber(patch.createdAt, now),
    updatedAt: finiteNumber(patch.updatedAt, now),
  }
}

export function normalizeCompendiumCreature(raw: unknown): CompendiumCreature {
  const value = asRecord(raw)
  if (!value) throw new Error("A criatura precisa ser um objeto JSON.")

  const name = stringValue(value.name).trim()
  if (!name) throw new Error("A criatura precisa ter um nome.")

  const now = Date.now()
  const abilityScores = asRecord(value.abilityScores)
  const featureGroups = asRecord(value.features)
  const offensiveFeatures = {
    actions: normalizeCreatureFeatures(
      value.actions ?? featureGroups?.actions,
      "Ação",
    ),
    bonusActions: normalizeCreatureFeatures(
      value.bonusActions ?? featureGroups?.bonusActions,
      "Ação bônus",
    ),
    reactions: normalizeCreatureFeatures(
      value.reactions ?? featureGroups?.reactions,
      "Reação",
    ),
    legendaryActions: normalizeCreatureFeatures(
      value.legendaryActions ?? featureGroups?.legendaryActions,
      "Ação lendária",
    ),
  }
  const spellcasting = normalizeCreatureSpellcasting(value.spellcasting)
  const normalizedAbilityScores = normalizeAbilityScores(abilityScores)
  const estimate = asRecord(value.challengeEstimate)
  const damagePerRound = optionalFiniteNumber(estimate?.damagePerRound)
  const accuracy = optionalFiniteNumber(estimate?.accuracy)
  const hpMultiplier = optionalFiniteNumber(estimate?.hpMultiplier)
  const challengeEstimate: CreatureChallengeEstimate | undefined =
    damagePerRound !== undefined && damagePerRound >= 0 && accuracy !== undefined
      && hpMultiplier !== undefined && hpMultiplier > 0
      ? { damagePerRound, accuracy, hpMultiplier, accuracyKind: estimate?.accuracyKind === "save" ? "save" : "attack" }
      : undefined
  if (challengeEstimate && estimate?.offenseSource === "sheet") {
    challengeEstimate.offenseSource = "sheet"
    if (Array.isArray(estimate.spells)) {
      challengeEstimate.spells = estimate.spells.flatMap(rawSpell => {
        const spell = asRecord(rawSpell)
        const spellIndex = stringValue(spell?.spellIndex)
        const castLevel = optionalFiniteNumber(spell?.castLevel)
        const damage = optionalFiniteNumber(spell?.damage)
        const roll = spell?.roll
        if (!spellcasting?.spells.some(reference => reference.spellIndex === spellIndex)
          || castLevel === undefined || !Number.isInteger(castLevel) || castLevel < 0 || castLevel > 9
          || damage === undefined || damage <= 0 || (roll !== "attack" && roll !== "save" && roll !== "none")) return []
        return [{ spellIndex, castLevel, damage, roll, name: stringValue(spell?.name, spellIndex) }]
      })
    }
    const routine = asRecord(estimate.routine)
    if (routine) {
      const ids = [
        ...Object.values(offensiveFeatures).flat().map(action => action.id),
        ...(challengeEstimate.spells ?? []).map(spell => `spell:${spell.spellIndex}:${spell.castLevel}`),
      ]
      challengeEstimate.routine = Object.fromEntries(ids.flatMap(id => {
        const count = optionalFiniteNumber(routine[id])
        return count !== undefined && count >= 1 ? [[id, Math.min(100, Math.trunc(count))]] : []
      }))
    }
  }
  const defeatXp = optionalFiniteNumber(value.defeatXp)
  const challengeRating = estimateCreatureChallenge({
    maxHp: optionalFiniteNumber(value.maxHp),
    armorClass: optionalFiniteNumber(value.armorClass),
    challengeEstimate,
    ...offensiveFeatures,
    spellcasting,
    abilityScores: normalizedAbilityScores,
  })?.rating ?? stringValue(value.challengeRating)


  return {
    id: stringValue(value.id).trim() || crypto.randomUUID(),
    name,
    basicName:
      optionalStringValue(value.basicName) ??
      optionalStringValue(value.publicName) ??
      optionalStringValue(value.genericName) ??
      name,
    category: stringValue(value.category, "Monstro"),
    size: stringValue(value.size, "Médio"),
    challengeRating,
    challengeEstimate,
    defeatXp: defeatXp !== undefined ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(defeatXp))) : undefined,
    folder: optionalStringValue(value.folder),
    unique: booleanValue(value.unique),
    initiativeTurns: Math.max(1, Math.trunc(finiteNumber(value.initiativeTurns, 1))),
    defaultSide: creatureSideValue(value.defaultSide),
    initiativeBonus: finiteNumber(value.initiativeBonus),
    armorClass: optionalFiniteNumber(value.armorClass),
    maxHp: optionalFiniteNumber(value.maxHp),
    hitDice: normalizeCreatureHitDice(value.hitDice) ?? inferCreatureHitDice({
      maxHp: optionalFiniteNumber(value.maxHp), size: stringValue(value.size, "Médio"),
      challengeRating,
      abilityScores: { con: finiteNumber(abilityScores?.con, 10) },
    }),
    showInCompanions: value.showInCompanions === true,
    speed: stringValue(value.speed, "9 m"),
    passivePerception: optionalFiniteNumber(value.passivePerception),
    abilityScores: {
      str: finiteNumber(abilityScores?.str, DEFAULT_ABILITY_SCORES.str),
      dex: finiteNumber(abilityScores?.dex, DEFAULT_ABILITY_SCORES.dex),
      con: finiteNumber(abilityScores?.con, DEFAULT_ABILITY_SCORES.con),
      int: finiteNumber(abilityScores?.int, DEFAULT_ABILITY_SCORES.int),
      wis: finiteNumber(abilityScores?.wis, DEFAULT_ABILITY_SCORES.wis),
      cha: finiteNumber(abilityScores?.cha, DEFAULT_ABILITY_SCORES.cha),
    },
    savingThrows: stringValue(value.savingThrows),
    skills: stringValue(value.skills),
    skillProficiencies: normalizeCreatureSkillProficiencies(value.skillProficiencies),
    vulnerabilities: stringValue(value.vulnerabilities),
    resistances: stringValue(value.resistances),
    immunities: stringValue(value.immunities),
    damageAffinities: (() => {
      const explicit = normalizeDamageAffinities(value.damageAffinities)
      return explicit.length
        ? explicit
        : inferDamageAffinitiesFromLegacy(
            stringValue(value.vulnerabilities),
            stringValue(value.resistances),
            stringValue(value.immunities),
          )
    })(),
    conditionImmunities: stringValue(value.conditionImmunities),
    senses: stringValue(value.senses),
    languages: stringValue(value.languages),
    ownerUserId: optionalStringValue(value.ownerUserId),
    controlKind: value.controlKind === "familiar" || value.controlKind === "mount" ? value.controlKind : "companion",
    spellcasting,
    traits: normalizeCreatureFeatures(
      value.traits ?? featureGroups?.traits,
      "Traço",
    ),
    ...offensiveFeatures,
    combatNotes: stringValue(value.combatNotes),
    drops: normalizeCreatureDrops(value.drops ?? value.loot ?? value.dropTable),
    sheetImageUrl:
      optionalStringValue(value.imageUrl) ??
      optionalStringValue(value.creatureImageUrl) ??
      optionalStringValue(value.sheetImageUrl),
    createdAt: finiteNumber(value.createdAt, now),
    updatedAt: finiteNumber(value.updatedAt, now),
  }
}

export function createCreatureCompendiumState(): CreatureCompendiumState {
  return {
    version: 1,
    creatures: [],
    folders: [],
    updatedAt: Date.now(),
  }
}

export function normalizeCreatureCompendiumState(
  raw: Partial<CreatureCompendiumState> | null | undefined,
): CreatureCompendiumState {
  if (!raw || raw.version !== 1 || !Array.isArray(raw.creatures)) {
    return createCreatureCompendiumState()
  }

  return {
    version: 1,
    folders: Array.isArray(raw.folders) ? raw.folders.filter((folder): folder is string => typeof folder === "string") : [],
    creatures: raw.creatures
      .flatMap((entry) => {
        try {
          return [normalizeCompendiumCreature(entry)]
        } catch {
          return []
        }
      })
      .sort((left, right) => left.name.localeCompare(right.name)),
    updatedAt: finiteNumber(raw.updatedAt, Date.now()),
  }
}

export function duplicateCompendiumCreature(
  creature: CompendiumCreature,
): CompendiumCreature {
  const actions = duplicateFeatures(creature.actions)
  const bonusActions = duplicateFeatures(creature.bonusActions)
  const reactions = duplicateFeatures(creature.reactions)
  const legendaryActions = duplicateFeatures(creature.legendaryActions)
  const estimate = creature.challengeEstimate
  const routine = estimate?.routine
  const originalActions = [...creature.actions, ...creature.bonusActions, ...creature.reactions, ...creature.legendaryActions]
  const copiedActions = [...actions, ...bonusActions, ...reactions, ...legendaryActions]
  return createCompendiumCreature({
    ...creature,
    challengeEstimate: estimate && routine
      ? { ...estimate, routine: Object.fromEntries([...Object.entries(routine).filter(([id]) => id.startsWith("spell:")), ...copiedActions.flatMap((action, index) => {
          const count = routine[originalActions[index].id]
          return count > 0 ? [[action.id, count]] : []
        })]) }
      : estimate,
    id: crypto.randomUUID(),
    name: `${creature.name} (cópia)`,
    traits: duplicateFeatures(creature.traits),
    actions,
    bonusActions,
    reactions,
    legendaryActions,
    drops: structuredClone(creature.drops),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  })
}

export function creatureFeatureSearchText(
  features: CreatureFeature[],
): string {
  return features
    .map((feature) => `${feature.name} ${feature.description}`)
    .join(" ")
}

function duplicateFeatures(features: CreatureFeature[]): CreatureFeature[] {
  return features.map((feature) => ({
    ...feature,
    id: crypto.randomUUID(),
  }))
}

function normalizeCreatureFeatures(
  value: unknown,
  fallbackName: string,
): CreatureFeature[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) => {
      if (typeof entry === "string") {
        return normalizeLegacyFeatureText(entry, fallbackName, index)
      }

      const record = asRecord(entry)
      if (!record) return []
      const name = stringValue(record.name ?? record.title).trim()
      const description = stringValue(
        record.description ?? record.desc ?? record.text,
      ).trim()
      if (!name && !description) return []

      return [
        createCreatureFeature({
          id: stringValue(record.id).trim() || undefined,
          name: name || `${fallbackName} ${index + 1}`,
          description,
          mechanics: normalizeCreatureFeatureMechanics(record.mechanics),
          usage: normalizeCreatureFeatureUsage(record.usage),
        }),
      ]
    })
  }

  if (typeof value === "string") {
    return value
      .split(/\n\s*\n/g)
      .flatMap((block, index) =>
        normalizeLegacyFeatureText(block, fallbackName, index),
      )
  }

  return []
}

function normalizeLegacyFeatureText(
  text: string,
  fallbackName: string,
  index: number,
): CreatureFeature[] {
  const trimmed = text.trim()
  if (!trimmed) return []

  const namedBlock = trimmed.match(/^([^\n.]{1,100})\.\s+([\s\S]+)$/)
  if (namedBlock) {
    return [
      createCreatureFeature({
        name: namedBlock[1].trim(),
        description: namedBlock[2].trim(),
      }),
    ]
  }

  return [
    createCreatureFeature({
      name: `${fallbackName} ${index + 1}`,
      description: trimmed,
    }),
  ]
}

function normalizeCreatureFeatureUsage(value: unknown): CreatureFeatureUsage | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const max = Math.min(1000, Math.max(0, Math.trunc(finiteNumber(record.max))))
  if (!max) return undefined
  const reset = record.reset === "shortRest" || record.reset === "manual" ? record.reset : "longRest"
  return { max, reset }
}

function normalizeCreatureFeatureMechanics(value: unknown): CreatureFeatureMechanics | undefined {
  const record = asRecord(value)
  if (!record || !["attack", "save", "check", "contest", "damage"].includes(String(record.kind))) return undefined
  const toAttribute = (value: unknown, fallback: Attribute = "str"): Attribute =>
    ["str", "dex", "con", "int", "wis", "cha"].includes(String(value)) ? value as Attribute : fallback
  const toSkill = (value: unknown): Skill | undefined =>
    ["acrobatics", "animalHandling", "arcana", "athletics", "deception", "history", "insight", "intimidation",
      "investigation", "medicine", "nature", "perception", "performance", "persuasion", "religion",
      "sleightOfHand", "stealth", "survival"].includes(String(value)) ? value as Skill : undefined
  const damage = Array.isArray(record.damage)
    ? record.damage.flatMap((part) => {
        const partRecord = asRecord(part)
        const damageType = partRecord && ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder", "healing"].includes(String(partRecord.damageType))
          ? partRecord.damageType as DamageType | "healing"
          : undefined
        const formula = stringValue(partRecord?.formula).trim()
        return damageType && formula ? [{ damageType, formula, label: optionalStringValue(partRecord?.label), optional: partRecord?.optional === true }] : []
      })
    : []
  const dc = Math.max(0, Math.min(99, Math.trunc(finiteNumber(record.dc, 10))))
  const onSuccess = record.onSuccess === "half" || record.onSuccess === "full" ? record.onSuccess : "none"
  if (record.kind === "damage") return { kind: "damage", damage }
  if (record.kind === "save") return { kind: "save", saveAttribute: toAttribute(record.saveAttribute, "con"), dc, onSuccess, damage }
  if (record.kind === "check") return {
    kind: "check", checkType: record.checkType === "skill" ? "skill" : "ability", checkAttribute: toAttribute(record.checkAttribute),
    checkSkill: toSkill(record.checkSkill), dc, onSuccess, damage,
  }
  if (record.kind === "contest") return {
    kind: "contest", actorType: record.actorType === "skill" ? "skill" : "ability",
    actorAttribute: toAttribute(record.actorAttribute), actorSkill: toSkill(record.actorSkill), actorBonus: finiteNumber(record.actorBonus),
    targetType: record.targetType === "skill" ? "skill" : "ability", targetAttribute: toAttribute(record.targetAttribute),
    targetSkill: toSkill(record.targetSkill), damage,
  }
  return {
    kind: "attack",
    attackType: record.attackType === "spell" || record.attackType === "other" ? record.attackType : "weapon",
    rangeType: record.rangeType === "ranged" ? "ranged" : "melee",
    attackBonus: finiteNumber(record.attackBonus),
    attribute: ["str", "dex", "con", "int", "wis", "cha"].includes(String(record.attribute)) ? record.attribute as Attribute : undefined,
    magical: booleanValue(record.magical),
    reach: optionalStringValue(record.reach),
    damage,
  }
}

function normalizeCreatureSpellcasting(
  value: unknown,
): CreatureSpellcasting | undefined {
  const record = asRecord(value)
  if (!record) return undefined

  const ability = ["str", "dex", "con", "int", "wis", "cha"].includes(
    String(record.ability),
  )
    ? (record.ability as Attribute)
    : "cha"

  const slotRecord = asRecord(record.slots)
  const slots: CreatureSpellcasting["slots"] = {}
  for (let level = 1; level <= 9; level += 1) {
    const amount = Math.max(
      0,
      Math.trunc(finiteNumber(slotRecord?.[String(level)], 0)),
    )
    if (amount > 0) {
      slots[level as keyof CreatureSpellcasting["slots"]] = amount
    }
  }

  const spells = Array.isArray(record.spells)
    ? record.spells.flatMap((entry) => {
        const spell = asRecord(entry)
        const spellIndex = stringValue(
          spell?.spellIndex ?? spell?.index,
        ).trim()
        if (!spellIndex) return []

        const usageRecord = asRecord(spell?.usage)
        const rawUsageType = stringValue(
          usageRecord?.type ?? spell?.usageType,
        )
        const usage: CreatureSpellUsage =
          rawUsageType === "slots"
            ? { type: "slots" }
            : rawUsageType === "perDay"
              ? {
                  type: "perDay",
                  uses: Math.max(
                    1,
                    Math.trunc(
                      finiteNumber(
                        usageRecord?.uses ?? spell?.usesPerDay,
                        1,
                      ),
                    ),
                  ),
                }
              : { type: "atWill" }

        const castLevel = optionalFiniteNumber(
          spell?.castLevel ?? spell?.level,
        )

        return [{
          spellIndex,
          usage,
          castLevel:
            usage.type !== "slots" && castLevel !== undefined
              ? Math.max(0, Math.min(9, Math.trunc(castLevel)))
              : undefined,
        }]
      })
    : []

  return {
    casterLevel: Math.max(
      1,
      Math.min(20, Math.trunc(finiteNumber(record.casterLevel, 1))),
    ),
    ability,
    saveDc: optionalFiniteNumber(record.saveDc ?? record.dc),
    attackBonus: optionalFiniteNumber(
      record.attackBonus ?? record.spellAttackBonus,
    ),
    slots,
    spells,
  }
}

function normalizeCreatureSkillProficiencies(value: unknown): CompendiumCreature["skillProficiencies"] {
  if (!value || typeof value !== "object") return undefined
  const levels = value as Record<string, unknown>
  const entries = CREATURE_SKILL_OPTIONS.flatMap(({ skill }) => {
    const level = levels[skill]
    if (typeof level !== "string" || level === "none" || !Object.hasOwn(SKILL_PROFICIENCY_MULTIPLIER, level)) return []
    return [[skill, level as Exclude<SkillProficiency, "none">] as const]
  })
  return entries.length ? Object.fromEntries(entries) : undefined
}

export function getCreatureProficiencyBonusFromChallengeRating(
  challengeRating: string,
): number {
  const normalized = challengeRating.trim()
  let cr = Number(normalized)
  if (!Number.isFinite(cr) && normalized.includes("/")) {
    const [numerator, denominator] = normalized.split("/").map(Number)
    if (
      Number.isFinite(numerator) &&
      Number.isFinite(denominator) &&
      denominator !== 0
    ) {
      cr = numerator / denominator
    }
  }

  if (!Number.isFinite(cr) || cr < 1) return 2
  return Math.max(2, Math.min(9, 2 + Math.floor((cr - 1) / 4)))
}

export function getCreatureSpellAttackBonus(
  creature: CompendiumCreature,
): number | undefined {
  const spellcasting = creature.spellcasting
  if (!spellcasting) return undefined
  if (spellcasting.attackBonus !== undefined) return spellcasting.attackBonus

  const score = creature.abilityScores[spellcasting.ability]
  return (
    Math.floor((score - 10) / 2) +
    getCreatureProficiencyBonusFromChallengeRating(creature.challengeRating)
  )
}

export function getCreatureSpellSaveDc(
  creature: CompendiumCreature,
): number | undefined {
  const spellcasting = creature.spellcasting
  if (!spellcasting) return undefined
  if (spellcasting.saveDc !== undefined) return spellcasting.saveDc

  const score = creature.abilityScores[spellcasting.ability]
  return (
    8 +
    Math.floor((score - 10) / 2) +
    getCreatureProficiencyBonusFromChallengeRating(creature.challengeRating)
  )
}

function normalizeAbilityScores(
  value: Partial<CreatureAbilityScores> | undefined,
): CreatureAbilityScores {
  return {
    str: finiteNumber(value?.str, DEFAULT_ABILITY_SCORES.str),
    dex: finiteNumber(value?.dex, DEFAULT_ABILITY_SCORES.dex),
    con: finiteNumber(value?.con, DEFAULT_ABILITY_SCORES.con),
    int: finiteNumber(value?.int, DEFAULT_ABILITY_SCORES.int),
    wis: finiteNumber(value?.wis, DEFAULT_ABILITY_SCORES.wis),
    cha: finiteNumber(value?.cha, DEFAULT_ABILITY_SCORES.cha),
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function stringValue(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  return fallback
}

function optionalStringValue(value: unknown): string | undefined {
  const result = stringValue(value).trim()
  return result || undefined
}

function booleanValue(value: unknown): boolean {
  if (typeof value === "boolean") return value
  if (typeof value === "string") return value.toLowerCase() === "true"
  return Boolean(value)
}

function creatureSideValue(value: unknown): CreatureSide {
  return value === "ally" || value === "neutral" || value === "enemy"
    ? value
    : "enemy"
}

function finiteNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value

  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }

  return fallback
}

function optionalFiniteNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined
  const parsed = finiteNumber(value, Number.NaN)
  return Number.isFinite(parsed) ? parsed : undefined
}
