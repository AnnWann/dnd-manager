import { OWN_SPELL_RESOURCE, GRANTING_ABILITY_RESOURCE, spellOwnResourceId } from "../magic/spells/SpellGrant"
import { meetsUnlockRequirements } from "../magic/spells/grantedSpellUnlocks"
import { isGrantedSpellUnlocked } from "../magic/spells/grantedSpellUnlocks"
import type { Ability, Usage } from "../abilities/Ability"
import { getAbilityUsageMax } from "../abilities/abilityActivation"
import type { Equipment } from "../items/equipment/EquipmentSlot"
import type { SpellResourceCost } from "../magic/spells/Spell"
import type { SpellSource } from "../magic/spells/SpellSource"
import type { SpellGrantCastingMode, AdditionalSpellResourceCost } from "../magic/spells/SpellGrant"
import type { CharacterTemplate } from "./CharacterTemplate"
import { getUsableScroll } from "./characterScrolls"
import {
  getCharacterConditions,
  withCharacterConditions,
} from "./characterConditionStorage"

export type CharacterGrantedSpellUsageSource =
  | { type: "character"; abilityId: string }
  | { type: "race"; abilityId: string }
  | { type: "equipment"; itemId: string; abilityId: string }
  | { type: "condition"; conditionId: string; abilityId: string }

export type CharacterGrantedEquipmentSpellUsageSource = {
  itemId: string
  spellIndex: string
}

export type CharacterGrantedSpell = {
  key: string
  index: string
  castingMode: SpellGrantCastingMode
  source: SpellSource
  usage?: Usage
  /** Quantidade de usos exigidos da habilidade para esta magia. */
  abilityChargeCost?: number
  usageSource?: CharacterGrantedSpellUsageSource
  equipmentSpellUsageSource?: CharacterGrantedEquipmentSpellUsageSource
  additionalResourceCost?: AdditionalSpellResourceCost
  resourceCost?: SpellResourceCost
  /** One scroll unit is destroyed by casting this grant. */
  scrollItemId?: string
}

export function getCharacterGrantedSpells(
  character: CharacterTemplate,
): CharacterGrantedSpell[] {
  const results: CharacterGrantedSpell[] = []

  for (const ability of character.get("abilities") ?? []) {
    addAbilitySpellGrants(results, ability, {
      type: ability.category === "feat" ? "feat" : "ability",
      name: ability.name || (ability.category === "feat" ? "Talento" : "Habilidade"),
      sourceId: ability.id,
    }, { type: "character", abilityId: ability.id }, character)
  }

  const race = character.get("sheet").race
  for (const ability of race.naturalAbilities ?? []) {
    addAbilitySpellGrants(results, ability, {
      type: "race",
      name: ability.name || race.subrace || race.race,
      sourceId: ability.id,
    }, { type: "race", abilityId: ability.id }, character)
  }

  const shield = character.get("equipment").shield
  const equippedItems = [
    ...character.getEquippedItems(),
    ...(shield ? [shield] : []),
  ]
  const seenEquipment = new Set<string>()

  for (const item of equippedItems) {
    const equipment = item as Equipment
    if (!equipment.id || seenEquipment.has(equipment.id)) continue
    seenEquipment.add(equipment.id)

    for (const grant of equipment.spells ?? []) {
      if (!grant.index || !isGrantedSpellUnlocked(character, grant)) continue

      const castingMode = grant.additionalResourceCost ? "known" :
        grant.castingMode ??
        (grant.usage.reset === "spellSlot" ? "known" : "source")

      results.push({
        key: `equipment:${equipment.id}:${grant.index}`,
        index: grant.index,
        castingMode,
        source: {
          type: "equipment",
          name: equipment.name || "Item",
          sourceId: equipment.id,
          attribute: grant.attribute ?? "cha",
        },
        additionalResourceCost: castingMode === "known" ? grant.additionalResourceCost : undefined,
        usage: castingMode === "source" ? grant.usage : undefined,
        equipmentSpellUsageSource:
          castingMode === "source" && grant.usage.reset !== "spellSlot"
            ? { itemId: equipment.id, spellIndex: grant.index }
            : undefined,
      })
    }

    for (const ability of equipment.abilities ?? []) {
      addAbilitySpellGrants(results, ability, {
        type: "equipment",
        name: `${equipment.name || "Item"} — ${ability.name || "Habilidade"}`,
        sourceId: `${equipment.id}:${ability.id}`,
      }, { type: "equipment", itemId: equipment.id, abilityId: ability.id }, character)
    }
  }

  // Scrolls are single-use sources, not permanent known spells.
  const scrolls = [
    ...character.get("equipment").pockets,
    ...(character.get("equipment").heldItems ?? []),
  ]
  const seenScrollIds = new Set<string>()
  for (const item of scrolls) {
    if (item.kind !== "scroll" || !item.scrollSpellIndex || seenScrollIds.has(item.id)) continue
    if (!getUsableScroll(character, item.id, item.scrollSpellIndex)) continue
    seenScrollIds.add(item.id)
    results.push({
      key: `scroll:${item.id}:${item.scrollSpellIndex}`,
      index: item.scrollSpellIndex,
      castingMode: "source",
      source: {
        type: "equipment",
        name: item.name || "Pergaminho",
        sourceId: item.id,
        attribute: item.scrollCastingAttribute ?? "int",
      },
      scrollItemId: item.id,
    })
  }

  for (const condition of getCharacterConditions(character)) {
    for (const grant of condition.grantedSpells ?? []) {
      if (!grant.index || !isGrantedSpellUnlocked(character, grant)) continue
      results.push({
        key: `condition:${condition.id}:${grant.index}`,
        index: grant.index,
        castingMode: grant.additionalResourceCost ? "known" : grant.resourceCost
          ? "source"
          : grant.castingMode === "source"
            ? "known"
            : (grant.castingMode ?? "known"),
        source: {
          type: "ability",
          name: condition.name || "Condição",
          sourceId: `condition:${condition.id}`,
          attribute: grant.attribute ?? "cha",
        },
        additionalResourceCost: grant.additionalResourceCost,
        resourceCost: grant.additionalResourceCost ? undefined : grant.resourceCost,
      })
    }

    for (const ability of condition.grantedAbilities ?? []) {
      addAbilitySpellGrants(results, ability, {
        type: ability.category === "feat" ? "feat" : "ability",
        name: ability.name || condition.name || "Habilidade",
        sourceId: `condition:${condition.id}:${ability.id}`,
      }, {
        type: "condition",
        conditionId: condition.id,
        abilityId: ability.id,
      }, character)
    }
  }

  return results
}

function addAbilitySpellGrants(
  results: CharacterGrantedSpell[],
  ability: Ability,
  source: Pick<SpellSource, "type" | "name" | "sourceId">,
  usageSource: CharacterGrantedSpellUsageSource,
  character: CharacterTemplate,
): void {
  if (!meetsUnlockRequirements(character, ability.unlockRequirements)) return
  for (const grant of ability.grantedSpells ?? []) {
    if (!grant.index || !isGrantedSpellUnlocked(character, grant)) continue

    const castingMode = grant.additionalResourceCost ? "known" : grant.castingMode ?? "source"
    const usesAlternateResource = Boolean(grant.resourceCost)
    const additionalResourceCost = grant.additionalResourceCost ? { ...grant.additionalResourceCost, resourceId: grant.additionalResourceCost.resourceId === OWN_SPELL_RESOURCE ? spellOwnResourceId(source.sourceId!, grant.index) : grant.additionalResourceCost.resourceId === GRANTING_ABILITY_RESOURCE ? (ability.usage?.sharedResourceId || ability.id) : grant.additionalResourceCost.resourceId } : undefined

    results.push({
      key: `${source.type}:${source.sourceId}:${grant.index}`,
      index: grant.index,
      castingMode,
      source: {
        ...source,
        attribute: grant.attribute ?? "cha",
      },
      additionalResourceCost,
      resourceCost: grant.additionalResourceCost ? undefined : grant.resourceCost,
      usage: !usesAlternateResource && castingMode === "source" ? ability.usage : undefined,
      abilityChargeCost: grant.abilityChargeCost,
      usageSource:
        !usesAlternateResource && castingMode === "source" && ability.usage
          ? usageSource
          : undefined,
    })
  }
}

export function spendGrantedSpellAbilityUse(
  character: CharacterTemplate,
  source: CharacterGrantedSpellUsageSource,
  amount = 1,
): CharacterTemplate {
  const cost = Math.max(1, Math.trunc(amount))
  const spend = (ability: Ability): Ability => {
    if (!ability.usage || ability.usage.reset === "spellSlot") return ability
    const maximum = getAbilityUsageMax(character, ability.usage)
    if (maximum - ability.usage.used < cost) return ability
    return {
      ...ability,
      usage: {
        ...ability.usage,
        used: ability.usage.used + cost,
      },
    }
  }

  if (source.type === "race") {
    const race = character.get("sheet").race
    return character.withSheet("race", {
      ...race,
      naturalAbilities: (race.naturalAbilities ?? []).map((ability) =>
        ability.id === source.abilityId ? spend(ability) : ability,
      ),
    })
  }

  if (source.type === "equipment") {
    const ability = character.getCharacterAbilities().find((entry) =>
      "source" in entry &&
      entry.source === "equipment" &&
      entry.sourceItemId === source.itemId &&
      entry.originalAbilityId === source.abilityId
    )
    if (!ability) return character
    return character.updateEquipmentAbility(source.itemId, spend({ ...ability, id: source.abilityId }))
  }

  if (source.type === "condition") {
    return withCharacterConditions(
      character,
      getCharacterConditions(character).map((condition) =>
        condition.id === source.conditionId
          ? {
              ...condition,
              grantedAbilities: (condition.grantedAbilities ?? []).map((ability) =>
                ability.id === source.abilityId ? spend(ability) : ability,
              ),
            }
          : condition,
      ),
    )
  }

  const ability = (character.get("abilities") ?? []).find((entry) => entry.id === source.abilityId)
  return ability ? character.updateAbility(spend(ability)) : character
}


export function spendGrantedEquipmentSpellUse(
  character: CharacterTemplate,
  source: CharacterGrantedEquipmentSpellUsageSource,
): CharacterTemplate {
  const equipment = [
    ...character.getEquippedItems(),
    ...(character.get("equipment").shield ? [character.get("equipment").shield!] : []),
  ]
    .map((item) => item as Equipment)
    .find((item) => item.id === source.itemId)

  const grant = equipment?.spells?.find(
    (entry) => entry.index === source.spellIndex,
  )
  if (!equipment || !grant || grant.usage.reset === "spellSlot") {
    return character
  }

  const maximum = getAbilityUsageMax(character, grant.usage)
  if (grant.usage.used >= maximum) return character

  return character.updateEquipmentSpell(source.itemId, {
    ...grant,
    usage: {
      ...grant.usage,
      used: Math.min(maximum, grant.usage.used + 1),
    },
  })
}

/** Detect a spell whose configured source exists but is currently locked. */
export function hasConfiguredGrantedSpellSource(
  character: CharacterTemplate,
  spellIndex: string,
  sourceId: string,
): boolean {
  const contains = (ability: Ability) => (ability.grantedSpells ?? []).some(grant => grant.index === spellIndex)
  for (const ability of character.get("abilities") ?? []) {
    if (ability.id === sourceId && contains(ability)) return true
  }
  for (const ability of character.get("sheet").race.naturalAbilities ?? []) {
    if (ability.id === sourceId && contains(ability)) return true
  }
  const equipment = [
    ...character.getEquippedItems(),
    ...(character.get("equipment").shield ? [character.get("equipment").shield!] : []),
  ] as Equipment[]
  for (const item of equipment) {
    if (item.id === sourceId && (item.spells ?? []).some(grant => grant.index === spellIndex)) return true
    for (const ability of item.abilities ?? []) {
      if (`${item.id}:${ability.id}` === sourceId && contains(ability)) return true
    }
  }
  for (const condition of getCharacterConditions(character)) {
    if (sourceId === `condition:${condition.id}` && (condition.grantedSpells ?? []).some(grant => grant.index === spellIndex)) return true
    for (const ability of condition.grantedAbilities ?? []) {
      if (sourceId === `condition:${condition.id}:${ability.id}` && contains(ability)) return true
    }
  }
  return false
}
