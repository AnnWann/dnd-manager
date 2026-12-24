import { evaluateRestFormula, normalizeCampaignRestRules, resolveSpellRecoveryInterval, type CampaignRestRules, type RecoveryMode } from "../../shared/rest/campaignRestRules"
import type { Ability, AbilityUsageResetKind, Usage } from "../abilities/Ability"
import { getAbilityEffectDuration } from "../abilities/abilityActivation"
import type { DieSides } from "../dice/Die"
import type { CharacterEquipment } from "../items/equipment/Equipment"
import type { Equipment } from "../items/equipment/EquipmentSlot"
import type { Itemmable } from "../items/item"
import type { HP } from "../sheet/HP"
import type { CustomSystemDefinition } from "../customSystems/CustomSystemDefinition"
import { applyCustomSystemRestRecovery } from "../../lib/customSystems"
import { recoverChannelDivinity } from "./characterChannelDivinity"
import { recoverKi } from "./characterKi"
import {
  getCharacterConditions,
  withCharacterConditions,
} from "./characterConditionStorage"
import type { CharacterTemplate } from "./CharacterTemplate"

type HitDiceConsumption = Partial<Record<DieSides, number>>

export type { HitDiceConsumption }

type RestKind = "short" | "long"

export function takeShortRest(
  character: CharacterTemplate,
  healing: number,
  hitDiceConsumption: HitDiceConsumption,
  customSystemDefinitions?: CustomSystemDefinition[],
): CharacterTemplate {
  let nextCharacter = resetRestResources(character, "short", 1)

  for (const [side, requestedAmount] of Object.entries(hitDiceConsumption)) {
    const amount = Math.max(0, Math.trunc(requestedAmount ?? 0))

    for (let index = 0; index < amount; index += 1) {
      nextCharacter = nextCharacter.spendHitDie(side as DieSides)
    }
  }

  nextCharacter = applyCustomSystemRestRecovery(nextCharacter, "short", 1, customSystemDefinitions)
  return nextCharacter.heal(Math.max(0, Math.trunc(healing)))
}

export function takeLongRest(
  character: CharacterTemplate,
  customSystemDefinitions?: CustomSystemDefinition[],
  rules?: CampaignRestRules,
): CharacterTemplate {
  return completeLongRest(character, 1, customSystemDefinitions, rules)
}

export function takePartialLongRest(
  character: CharacterTemplate,
  customSystemDefinitions?: CustomSystemDefinition[],
  rules?: CampaignRestRules,
): CharacterTemplate {
  return completeLongRest(character, 0.5, customSystemDefinitions, rules)
}

function completeLongRest(
  character: CharacterTemplate,
  fraction: number,
  definitions?: CustomSystemDefinition[],
  settings?: CampaignRestRules,
): CharacterTemplate {
  const rules = normalizeCampaignRestRules(settings)
  const level = character.get("sheet").classes?.reduce((sum, entry) => sum + entry.level, 0) ?? 0
  const current = character.get("sheet").stats.exhaustion ?? 0
  const recoveredExhaustion = Math.trunc(evaluateRestFormula(
    rules.exhaustion.formulas?.recovery, { level: current }, rules.exhaustion.recoverOnLongRest,
  ))
  const delta = fraction === 1 ? -Math.max(0, recoveredExhaustion) : 1
  const exhaustion = Math.max(0, Math.min(rules.exhaustion.levels.length, current + delta))
  const recovering = character.withStat("exhaustion", exhaustion)
  const rested = resetRestResources(
    recoverLongRestHp(recovering, fraction, rules.hitDice, rules.formulas?.hitDice, level),
    "long",
    fraction,
    rules,
  )
  return applyCustomSystemRestRecovery(rested, "long", fraction, definitions)
}

function recoverLongRestHp(
  character: CharacterTemplate,
  fraction: number,
  hitDiceRecovery: RecoveryMode,
  hitDiceFormula: string | undefined,
  level: number,
): CharacterTemplate {
  const hp = character.get("sheet").HP
  const maxHp = character.getEffectiveMaxHp()
  const recoveredHp = recoverMissing(hp.current, maxHp, fraction)

  return character.withPatch({
    deathSaves: {
      successes: 0,
      failures: 0,
    },
    sheet: {
      ...character.get("sheet"),
      HP: {
        ...hp,
        current: recoveredHp,
        temporary: 0,
        hitDice: restoreHitDiceFraction(hp.hitDice, fraction, hitDiceRecovery, hitDiceFormula, level),
      },
    },
  })
}

function restoreHitDiceFraction(
  hitDice: HP["hitDice"],
  fraction: number,
  mode: RecoveryMode,
  formula: string | undefined,
  level: number,
): HP["hitDice"] {
  const total = Object.values(hitDice).reduce((sum, die) => sum + (die?.max.quantity ?? 0), 0)
  let remaining = mode === "half" && total ? Math.max(1, Math.floor(total / 2)) : Infinity
  if (formula?.trim()) {
    const missing = Object.values(hitDice).reduce((sum, die) => sum + (die ? Math.max(0, die.max.quantity - die.current.quantity) : 0), 0)
    const fallback = mode === "none" ? 0 : Math.min(remaining, Math.ceil(missing * fraction))
    remaining = Math.max(0, Math.floor(evaluateRestFormula(formula, { maximum: total, missing, fraction, level }, fallback)))
    fraction = 1
  } else if (mode === "none") return hitDice
  const pools = Object.entries(hitDice).sort(([left], [right]) => Number(right.slice(1)) - Number(left.slice(1)))
  return Object.fromEntries(pools.map(([side, die]) => {
    if (!die) return [side, die]
    const missing = Math.max(0, die.max.quantity - die.current.quantity)
    const restored = Math.min(remaining, Math.ceil(missing * fraction))
    remaining -= restored
    return [side, { ...die, current: { ...die.current, quantity: die.current.quantity + restored } }]
  })) as HP["hitDice"]
}

function resetRestResources(
  character: CharacterTemplate,
  restKind: RestKind,
  recoveryFraction: number,
  rules?: CampaignRestRules,
): CharacterTemplate {
  const race = character.get("sheet").race

  let nextCharacter = character
    .with(
      "abilities",
      resetAbilities(
        character.get("abilities") ?? [],
        restKind,
        recoveryFraction,
      ),
    )
    .withSheet("race", {
      ...race,
      naturalAbilities: resetAbilities(
        race.naturalAbilities ?? [],
        restKind,
        recoveryFraction,
      ),
    })
    .with(
      "equipment",
      resetEquipmentResources(
        character.get("equipment"),
        restKind,
        recoveryFraction,
      ),
    )
    .with(
      "inventory",
      character
        .get("inventory")
        .map((item) =>
          resetItemResources(item, restKind, recoveryFraction),
        ),
      )

  nextCharacter = withCharacterConditions(
    nextCharacter,
    getCharacterConditions(nextCharacter)
      .filter(condition => condition.duration.expiresOnRest !== "short" && !(restKind === "long" && condition.duration.expiresOnRest === "long"))
      .map((condition) => ({
      ...condition,
      grantedAbilities: condition.grantedAbilities
        ? resetAbilities(
            condition.grantedAbilities,
            restKind,
            recoveryFraction,
          )
        : condition.grantedAbilities,
    })),
  )

  nextCharacter = recoverChannelDivinity(nextCharacter, recoveryFraction)
  nextCharacter = recoverKi(nextCharacter, recoveryFraction)

  const magic = nextCharacter.get("magic")

  if (!magic) return nextCharacter

  const pactSlots = nextCharacter.getPactSlots()
  const spellSlots = nextCharacter.getSpellSlots()

  const level = character.get("sheet").classes?.reduce((sum, entry) => sum + entry.level, 0) ?? 0
  const interval = resolveSpellRecoveryInterval(rules, level)
  const previousProgress = magic.longRestSpellRecovery
  const completed = previousProgress?.interval === interval
    ? Math.max(0, Math.trunc(Number(previousProgress.completed) || 0))
    : 0
  const hasSpentSlots = Object.values(spellSlots).some(slot => slot && slot.current < slot.max)
  const newProgress = recoveryFraction === 1 && hasSpentSlots ? completed + 1 : 0
  const useLevelBudget = rules?.spellSlots === "levelBudget"
  const customSlots = useLevelBudget ? undefined : rules?.formulas?.spellSlots
  const ready = interval === 1 || newProgress >= interval
  const spellFraction = rules?.spellSlots === "none" || !ready
    ? 0
    : rules?.spellSlots === "half" ? recoveryFraction * 0.5 : recoveryFraction

  let recoveredSpellSlots = magic.spells.slots
  if (restKind === "long") {
    if (useLevelBudget) {
      recoveredSpellSlots = ready
        ? recoverSpellSlotsByLevelBudget(spellSlots, rules?.spellSlotBudgetPercent ?? 75, recoveryFraction)
        : spellSlots
    } else {
      recoveredSpellSlots = Object.fromEntries(
        Object.entries(spellSlots).map(([circle, slot]) => {
          if (!slot) return [circle, slot]
          const fallback = recoverMissing(slot.current, slot.max, spellFraction)
          if (!ready || !customSlots?.trim()) return [circle, { ...slot, current: fallback }]
          const recovered = evaluateRestFormula(
            customSlots,
            { maximum: slot.max, missing: slot.max - slot.current, fraction: recoveryFraction, circle: Number(circle), level },
            fallback - slot.current,
          )
          return [circle, { ...slot, current: Math.min(slot.max, slot.current + Math.max(0, Math.floor(recovered))) }]
        }),
      )
    }
  }

  nextCharacter = nextCharacter.with("magic", {
    ...magic,
    longRestSpellRecovery: restKind === "long"
      ? interval > 1 && hasSpentSlots && (rules?.spellSlots !== "none" || customSlots?.trim())
        ? { interval, completed: newProgress >= interval ? 0 : newProgress }
        : undefined
      : previousProgress,
    spells: {
      ...magic.spells,
      slots: recoveredSpellSlots,
      pactSlots: pactSlots
        ? {
            ...pactSlots,
            current: recoverMissing(
              pactSlots.current,
              pactSlots.max,
              recoveryFraction,
            ),
          }
        : magic.spells.pactSlots,
    },
    metamagic:
      restKind === "long" && magic.metamagic
        ? {
            ...magic.metamagic,
            sorceryPoints: {
              ...magic.metamagic.sorceryPoints,
              current: recoverMissing(
                magic.metamagic.sorceryPoints.current,
                magic.metamagic.sorceryPoints.max,
                recoveryFraction,
              ),
            },
          }
        : magic.metamagic,
  })

  return nextCharacter
}

function recoverSpellSlotsByLevelBudget(
  slots: ReturnType<CharacterTemplate["getSpellSlots"]>,
  percent: number,
  recoveryFraction: number,
): ReturnType<CharacterTemplate["getSpellSlots"]> {
  const spent = Object.entries(slots).flatMap(([key, slot]) => {
    const circle = Number(key)
    return slot && circle >= 1 && circle <= 9 && slot.current < slot.max
      ? [{ circle, slot, missing: slot.max - slot.current }]
      : []
  }).sort((left, right) => left.circle - right.circle)
  let budget = Math.floor(
    spent.reduce((total, { circle, missing }) => total + circle * missing, 0)
    * percent * recoveryFraction / 100,
  )
  const recovered = { ...slots }
  for (const { circle, slot, missing } of spent) {
    const quantity = Math.min(missing, Math.floor(budget / circle))
    if (!quantity) break
    recovered[circle as keyof typeof slots] = { ...slot, current: slot.current + quantity }
    budget -= quantity * circle
  }
  return recovered
}

function resetAbilities(
  abilities: Ability[],
  restKind: RestKind,
  recoveryFraction: number,
): Ability[] {
  return abilities.map((ability) => {
    const clearInstantEffect =
      getAbilityEffectDuration(ability) === "instant" &&
      ability.benefitsActive === true
    const shouldRestoreUsage =
      ability.usage && shouldReset(ability.usage.reset, restKind)

    const activationOptions = ability.activationOptions?.map((option) => {
      if (!option.ability) return option
      return {
        ...option,
        ability: resetAbilities(
          [option.ability],
          restKind,
          recoveryFraction,
        )[0],
      }
    })

    const grantedSpells = ability.grantedSpells?.map(grant => grant.ownUsage && shouldReset(grant.ownUsage.reset, restKind) ? { ...grant, ownUsage: { ...grant.ownUsage, used: Math.max(0, grant.ownUsage.used - Math.ceil(grant.ownUsage.used * recoveryFraction)) } } : grant)
    if (!clearInstantEffect && !shouldRestoreUsage && !activationOptions && !grantedSpells) {
      return ability
    }

    return {
      ...ability,
      benefitsActive: clearInstantEffect ? false : ability.benefitsActive,
      modifiersActive: clearInstantEffect ? undefined : ability.modifiersActive,
      usage: shouldRestoreUsage && ability.usage
        ? restoreUsage(ability.usage, recoveryFraction)
        : ability.usage,
      activationOptions,
      grantedSpells,
    }
  })
}

function restoreUsage(
  usage: Usage,
  recoveryFraction: number,
): Usage {
  const recoveredUses = Math.ceil(
    Math.max(0, usage.used) * recoveryFraction,
  )

  return {
    ...usage,
    used: Math.max(0, usage.used - recoveredUses),
    cooldownRemaining:
      recoveryFraction >= 1
        ? undefined
        : usage.cooldownRemaining,
  }
}

function shouldReset(
  resetKind: AbilityUsageResetKind,
  restKind: RestKind,
): boolean {
  if (resetKind === "turn") return true
  if (resetKind === "shortRest") return true

  return restKind === "long" && resetKind === "longRest"
}

function resetEquipmentResources(
  equipment: CharacterEquipment,
  restKind: RestKind,
  recoveryFraction: number,
): CharacterEquipment {
  return {
    ...equipment,
    armor: resetOptionalItem(equipment.armor, restKind, recoveryFraction),
    boots: resetOptionalItem(equipment.boots, restKind, recoveryFraction),
    helmet: resetOptionalItem(equipment.helmet, restKind, recoveryFraction),
    gloves: resetOptionalItem(equipment.gloves, restKind, recoveryFraction),
    cape: resetOptionalItem(equipment.cape, restKind, recoveryFraction),
    shield: resetOptionalItem(equipment.shield, restKind, recoveryFraction),
    necklaces: (equipment.necklaces ?? []).map((item) =>
      resetItemResources(item, restKind, recoveryFraction),
    ),
    bodyParts: (equipment.bodyParts ?? []).map((item) =>
      resetItemResources(item, restKind, recoveryFraction),
    ),
    heldItems: (equipment.heldItems ?? []).map((item) =>
      resetItemResources(item, restKind, recoveryFraction),
    ),
    rings: equipment.rings.map((item) =>
      resetItemResources(item, restKind, recoveryFraction),
    ),
    weapons: equipment.weapons.map((item) =>
      resetItemResources(item, restKind, recoveryFraction),
    ),
    pockets: equipment.pockets.map((item) =>
      resetItemResources(item, restKind, recoveryFraction),
    ),
  }
}

function resetOptionalItem<T extends Itemmable | undefined>(
  item: T,
  restKind: RestKind,
  recoveryFraction: number,
): T {
  if (!item) return item
  return resetItemResources(item, restKind, recoveryFraction) as T
}

function resetItemResources<T extends Itemmable>(
  item: T,
  restKind: RestKind,
  recoveryFraction: number,
): T {
  const resourceItem = item as T &
    Partial<Pick<Equipment, "abilities" | "spells">>

  const abilities = resourceItem.abilities
    ? resetAbilities(
        resourceItem.abilities,
        restKind,
        recoveryFraction,
      )
    : undefined

  const spells = resourceItem.spells?.map((spell) => ({
    ...spell,
    usage: shouldReset(spell.usage.reset, restKind)
      ? restoreUsage(spell.usage, recoveryFraction)
      : spell.usage,
  }))

  if (!abilities && !spells) return item

  return {
    ...item,
    ...(abilities ? { abilities } : {}),
    ...(spells ? { spells } : {}),
  } as T
}

function recoverMissing(
  current: number,
  maximum: number,
  fraction: number,
): number {
  const missing = Math.max(0, maximum - current)
  const recovered = Math.ceil(missing * Math.max(0, Math.min(1, fraction)))
  return Math.min(maximum, current + recovered)
}
