import { applyBonuses, getEffectiveDamageBonus, getCharacterBonuses, getScopedCharacterBonuses } from "../characters/characterStats"
import { CharacterTemplate } from "../characters/CharacterTemplate"
import type { CharacterCondition } from "../characters/CharacterCondition"
import { withCharacterConditions } from "../characters/characterConditionStorage"
import type { InitiativeCondition, InitiativeEntry } from "../initiative/Initiative"
import type { Attribute } from "../sheet/Attribute"
import { skillProficiencyBonus, type Skill } from "../sheet/Skills"
import { CREATURE_SKILL_OPTIONS, findCreatureSave, parseCreatureSkills, resolveCreatureBaseSaveBonus, resolveCreatureBaseSkillBonus } from "./CreatureRolls"
import {
  getCreatureProficiencyBonusFromChallengeRating,
  getCreatureSpellAttackBonus,
  getCreatureSpellSaveDc,
  type CompendiumCreature,
  type CreatureFeature,
} from "./CompendiumCreature"

export function createCreatureCombatCharacter(
  creature: CompendiumCreature,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): CharacterTemplate {
  const baseArmorClass = entry?.armorClassOverride ?? creature.armorClass ?? 10
  let character = CharacterTemplate.fromJSON({
    id: `compendium:${creature.id}`,
    name: creature.name,
    unique: creature.unique,
    sheet: {
      HP: {
        max: Math.max(1, creature.maxHp ?? 1),
        current: Math.max(0, entry?.currentHp ?? creature.maxHp ?? 1),
        temporary: Math.max(0, entry?.temporaryHp ?? 0),
        hitDice: {},
      },
      stats: {
        armorClass: baseArmorClass,
        mobility: parseSpeed(creature.speed),
        initiative: creature.initiativeBonus,
        passive_perception: creature.passivePerception ?? 10,
      },
      attributes: { ...creature.abilityScores },
      skills: {},
      savingThrowProficiencies: {},
      proficiencies: [],
      race: {
        race: "custom",
        subrace: "",
        naturalAbilities: [],
        attributeBonus: {},
        proficiencies: [],
        size: "medium",
      },
      type: "monstruosidade",
      arms: 2,
      damageAffinities: creature.damageAffinities,
    },
    actionsPerTurn: {
      action: 1,
      bonusAction: 1,
      reaction: 1,
      legendaryAction: 0,
      legendaryReaction: 0,
      legendaryResistance: 0,
      interaction: 1,
      free: 999,
    },
    equipment: { rings: [], necklaces: [], weapons: [], heldItems: [], pockets: [] },
    inventory: [],
    notes: [],
    owner: { id: "", name: "", role: "master" },
    visibility: "master",
  })

  if (conditions.length) {
    character = withCharacterConditions(
      character,
      conditions.map((condition) => initiativeConditionToCharacterCondition(condition, entry?.id)),
    )
  }
  return character
}

export function getCreatureEffectiveInitiative(
  creature: CompendiumCreature,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number {
  const character = createCreatureCombatCharacter(creature, conditions, entry)
  const baseDexterityModifier = Math.floor((creature.abilityScores.dex - 10) / 2)
  const effectiveCalculated = character.getEffectiveInitiative()
  return creature.initiativeBonus + (effectiveCalculated - baseDexterityModifier)
}

export function getCreatureEffectiveAbilityModifier(
  creature: CompendiumCreature,
  attribute: Attribute,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number {
  return createCreatureCombatCharacter(creature, conditions, entry)
    .getEffectiveAttributeModifier(attribute)
}

export function getCreatureEffectiveAbilityCheckBonus(
  creature: CompendiumCreature,
  attribute: Attribute,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number {
  return createCreatureCombatCharacter(creature, conditions, entry)
    .getEffectiveAbilityCheckBonus(attribute)
}

export function getCreatureEffectiveSaveBonus(
  creature: CompendiumCreature,
  attribute: Attribute,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number {
  const character = createCreatureCombatCharacter(creature, conditions, entry)
  const parsed = findCreatureSave(creature.savingThrows, attribute)
  const explicitBonus = parsed
    ? resolveCreatureBaseSaveBonus(creature.abilityScores, parsed)
    : 0
  return character.getSavingThrowBonus(attribute) + explicitBonus
}

export function getCreatureSkills(creature: CompendiumCreature) {
  const skills = new Map(parseCreatureSkills(creature.skills).map(row => [row.skill, row]))
  const proficiencyBonus = getCreatureProficiencyBonusFromChallengeRating(creature.challengeRating)
  for (const { skill, label, attribute } of CREATURE_SKILL_OPTIONS) {
    const level = creature.skillProficiencies?.[skill]
    if (!level) continue
    const abilityModifier = Math.floor((creature.abilityScores[attribute] - 10) / 2)
    skills.set(skill, { skill, label, attribute, bonus: abilityModifier + skillProficiencyBonus(level, proficiencyBonus) })
  }
  return [...skills.values()]
}

export function getCreatureEffectiveSkillBonus(
  creature: CompendiumCreature,
  skill: Skill,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number | undefined {
  const parsed = getCreatureSkills(creature).find(row => row.skill === skill)
  if (!parsed) return undefined
  const character = createCreatureCombatCharacter(creature, conditions, entry)
  const proficiencyAndExpertise = resolveCreatureBaseSkillBonus(
    creature.abilityScores,
    parsed,
  )
  return character.getEffectiveSkillCheckBonus(
    skill,
    parsed.attribute,
    character.getEffectiveAttributeModifier(parsed.attribute)
      + proficiencyAndExpertise,
  )
}

export function getCreatureEffectiveArmorClass(
  creature: CompendiumCreature,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number {
  const baseArmorClass = entry?.armorClassOverride ?? creature.armorClass ?? 10
  const character = createCreatureCombatCharacter(creature, conditions, entry)

  // Creature compendium armorClass is already the final stat-block AC.
  // Do not run CharacterTemplate.getEffectiveArmorClass(), because character
  // AC calculation adds the DEX armor contribution on top of this value.
  // Only explicit armor-class bonuses/penalties from active conditions apply.
  return applyBonuses(
    baseArmorClass,
    getCharacterBonuses(character, "armorClass"),
  )
}

export function getCreatureEffectiveSpellAttackBonus(
  creature: CompendiumCreature,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number | undefined {
  const spellcasting = creature.spellcasting
  const base = getCreatureSpellAttackBonus(creature)
  if (!spellcasting || base === undefined) return undefined
  return createCreatureCombatCharacter(creature, conditions, entry)
    .getEffectiveSpellAttackBonus(spellcasting.ability, base)
}

export function getCreatureEffectiveSpellSaveDc(
  creature: CompendiumCreature,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number | undefined {
  const spellcasting = creature.spellcasting
  const base = getCreatureSpellSaveDc(creature)
  if (!spellcasting || base === undefined) return undefined
  return createCreatureCombatCharacter(creature, conditions, entry)
    .getEffectiveSpellSaveDc(spellcasting.ability, base)
}

export function getCreatureEffectiveSpellDamageBonus(
  creature: CompendiumCreature,
  baseValue: number,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number {
  const spellcasting = creature.spellcasting
  if (!spellcasting) return baseValue
  return createCreatureCombatCharacter(creature, conditions, entry)
    .getEffectiveSpellDamageBonus(spellcasting.ability, baseValue)
}

export function getCreatureFeatureEffectiveContestBonus(
  creature: CompendiumCreature,
  feature: CreatureFeature,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number | undefined {
  const mechanics = feature.mechanics
  if (!mechanics || mechanics.kind !== "contest") return undefined
  const base = mechanics.actorType === "skill" && mechanics.actorSkill
    ? getCreatureEffectiveSkillBonus(creature, mechanics.actorSkill, conditions, entry)
      ?? getCreatureEffectiveAbilityCheckBonus(creature, mechanics.actorAttribute, conditions, entry)
    : getCreatureEffectiveAbilityCheckBonus(creature, mechanics.actorAttribute, conditions, entry)
  return base + mechanics.actorBonus
}

export function getCreatureFeatureEffectiveAttackBonus(
  creature: CompendiumCreature,
  feature: CreatureFeature,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number | undefined {
  const mechanics = feature.mechanics
  if (!mechanics || mechanics.kind !== "attack") return undefined
  const character = createCreatureCombatCharacter(creature, conditions, entry)
  const attribute = mechanics.attribute ?? defaultAttackAttribute(mechanics.attackType, mechanics.rangeType)
  const scopedKey = mechanics.attackType === "spell" ? "spellAttackBonus" : mechanics.attackType === "weapon" ? "weaponAttackBonus" : undefined
  return applyBonuses(mechanics.attackBonus, [
    ...getCharacterBonuses(character, "attackBonus"),
    ...(scopedKey ? getScopedCharacterBonuses(character, scopedKey, attribute) : []),
  ])
}

export function getCreatureFeatureEffectiveDamageBonus(
  creature: CompendiumCreature,
  feature: CreatureFeature,
  conditions: InitiativeCondition[] = [],
  entry?: InitiativeEntry,
): number {
  const mechanics = feature.mechanics
  if (!mechanics) return 0
  const character = createCreatureCombatCharacter(creature, conditions, entry)
  return getEffectiveDamageBonus(character, 0, {
    source: mechanics.kind === "attack" ? mechanics.attackType === "spell" ? "spell" : mechanics.attackType === "weapon" ? "weapon" : "ability" : "ability",
    delivery: mechanics.kind === "attack" ? "attack" : mechanics.kind === "save" ? "save" : mechanics.kind === "damage" ? "automatic" : "check",
    attribute: mechanics.kind === "attack" ? mechanics.attribute ?? defaultAttackAttribute(mechanics.attackType, mechanics.rangeType)
      : mechanics.kind === "contest" ? mechanics.actorAttribute : undefined,
    abilityId: feature.id,
  })
}

export function initiativeConditionToCharacterCondition(
  condition: InitiativeCondition,
  linkedCombatantId?: string,
): CharacterCondition {
  return {
    id: condition.id,
    name: condition.name,
    description: condition.description ?? "",
    behavior: condition.behavior ?? "",
    source: condition.source ?? "Iniciativa",
    notes: condition.notes ?? "",
    tags: condition.tags ?? ["initiative"],
    bonuses: condition.bonuses,
    grantedSpells: condition.grantedSpells,
    grantedProficiencies: condition.grantedProficiencies,
    grantedAbilities: condition.grantedAbilities,
    duration: initiativeDurationToCharacter(condition.duration),
    createdAt: new Date().toISOString(),
    linkedCombatantId,
  }
}

function initiativeDurationToCharacter(duration: InitiativeCondition["duration"]): CharacterCondition["duration"] {
  if (duration.type === "rounds" || duration.type === "turns") {
    return {
      type: duration.type,
      total: duration.remaining,
      remaining: duration.remaining,
      tickOn: "end-of-turn",
      tickOwner: "affected",
      autoRemoveAtZero: true,
    }
  }
  if (duration.type === "untilTurnStart") {
    return { type: "until-start-of-turn", tickOn: "start-of-turn", tickOwner: "source", autoRemoveAtZero: true }
  }
  if (duration.type === "untilTurnEnd") {
    return { type: "until-end-of-turn", tickOn: "end-of-turn", tickOwner: "source", autoRemoveAtZero: true }
  }
  return { type: "custom", customLabel: "Remoção manual", tickOn: "manual", autoRemoveAtZero: false }
}

function defaultAttackAttribute(
  attackType: "weapon" | "spell" | "other",
  rangeType: "melee" | "ranged",
): Attribute {
  if (attackType === "spell") return "int"
  return rangeType === "ranged" ? "dex" : "str"
}

function parseSpeed(value: string): number {
  const parsed = Number(value.match(/-?\d+(?:[.,]\d+)?/)?.[0]?.replace(",", "."))
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 9
}
