import { exhaustionMaxHp } from "../../shared/rest/campaignRestRules"
import { addDeathSaveSuccess as incrementDeathSaveSuccess, addDeathSaveFailure as incrementDeathSaveFailure, resetDeathSaveState } from "../../../../../packages/game-core/src/deathSaves"
import { applyHitPointDamage, applyHitPointHealing, applyTemporaryHitPoints } from "../../../../../packages/game-core/src/hitPoints"
import type { Die, DieSides } from "../dice/Die"
import type { HP } from "../sheet/HP"
import type { CharacterTemplate } from "./CharacterTemplate"
import { applyBonuses, getCharacterBonuses } from "./characterStats"

export function withHp<K extends keyof HP>(
  character: CharacterTemplate,
  key: K,
  value: HP[K],
): CharacterTemplate {
  return character.withPatch({
    sheet: {
      ...character.get("sheet"),
      HP: {
        ...character.get("sheet").HP,
        [key]: value,
      },
    },
  })
}

/** Vida máxima atual antes de bônus externos, preservando a máxima real em HP.max. */
export function getCurrentMaxHp(character: CharacterTemplate): number {
  const hp = character.get("sheet").HP
  const currentMax = Number(hp.currentMax)
  return Number.isFinite(currentMax)
    ? Math.max(1, Math.min(hp.max, currentMax))
    : Math.max(1, hp.max)
}

export function getEffectiveMaxHp(
  character: CharacterTemplate,
): number {
  const base = applyBonuses(
    getCurrentMaxHp(character),
    getCharacterBonuses(character, "maxHp"),
  )
  return exhaustionMaxHp(character.exhaustionRules, character.get("sheet").stats.exhaustion ?? 0, base)
}

/** Maximum including active bonuses, before temporary maximum-HP reductions. */
export function getUnreducedEffectiveMaxHp(character: CharacterTemplate): number {
  return applyBonuses(
    character.get("sheet").HP.max,
    getCharacterBonuses(character, "maxHp"),
  )
}

/** Translate an edited total to the base value persisted by HP operations. */
export function getBaseMaxHpForEffectiveTotal(
  character: CharacterTemplate,
  total: number,
): number | null {
  if (!Number.isInteger(total) || total < 1) return null
  const hp = character.get("sheet").HP
  const bonus = getUnreducedEffectiveMaxHp(character) - hp.max
  const base = total - bonus
  if (!Number.isInteger(base) || base < 1) return null
  // A flat effect can fix the total regardless of the base. Re-evaluate formulas
  // too, so an edit never silently saves a different total from the one entered.
  return getUnreducedEffectiveMaxHp(setMaxHp(character, base)) === total ? base : null
}

export function getEffectiveTemporaryHp(
  character: CharacterTemplate,
): number {
  return applyBonuses(
    character.get("sheet").HP.temporary,
    getCharacterBonuses(character, "temporaryHp"),
  )
}

export function setCurrentHp(
  character: CharacterTemplate,
  value: number,
): CharacterTemplate {
  return withHp(
    character,
    "current",
    clamp(value, 0, getEffectiveMaxHp(character)),
  )
}

export function setTemporaryHp(
  character: CharacterTemplate,
  value: number,
): CharacterTemplate {
  return withHp(character, "temporary", Math.max(0, value))
}

/** Altera a vida máxima real e mantém a máxima atual sincronizada quando possível. */
export function setMaxHp(
  character: CharacterTemplate,
  value: number,
): CharacterTemplate {
  const hp = character.get("sheet").HP
  const previousRealMax = Math.max(1, hp.max)
  const previousCurrentMax = getCurrentMaxHp(character)
  const hadReduction = previousCurrentMax < previousRealMax
  const nextMax = Math.max(1, value)
  const nextCurrentMax = hadReduction
    ? Math.min(nextMax, previousCurrentMax)
    : nextMax
  const nextEffectiveMax = applyBonuses(
    nextCurrentMax,
    getCharacterBonuses(character, "maxHp"),
  )
  const currentHp = Math.min(hp.current, Math.max(1, nextEffectiveMax))

  return character.withPatch({
    sheet: {
      ...character.get("sheet"),
      HP: {
        ...hp,
        max: nextMax,
        currentMax: nextCurrentMax,
        current: currentHp,
      },
    },
  })
}

/**
 * Altera somente a vida máxima atual. É usada por efeitos que reduzem o máximo
 * sem apagar o valor real/base do personagem.
 */
export function setCurrentMaxHp(
  character: CharacterTemplate,
  value: number,
): CharacterTemplate {
  const hp = character.get("sheet").HP
  const nextCurrentMax = clamp(Math.trunc(value), 1, Math.max(1, hp.max))
  const nextEffectiveMax = applyBonuses(
    nextCurrentMax,
    getCharacterBonuses(character, "maxHp"),
  )

  return character.withPatch({
    sheet: {
      ...character.get("sheet"),
      HP: {
        ...hp,
        currentMax: nextCurrentMax,
        current: Math.min(hp.current, Math.max(1, nextEffectiveMax)),
      },
    },
  })
}

export function restoreCurrentMaxHp(
  character: CharacterTemplate,
): CharacterTemplate {
  return setCurrentMaxHp(character, character.get("sheet").HP.max)
}

export function takeDamage(
  character: CharacterTemplate,
  damage: number,
): CharacterTemplate {
  const hp = character.get("sheet").HP
  const next = applyHitPointDamage(hp, damage)
  return character.withPatch({
    sheet: { ...character.get("sheet"), HP: next },
  })
}

export function heal(
  character: CharacterTemplate,
  amount: number,
): CharacterTemplate {
  const hp = character.get("sheet").HP
  return withHp(character, "current", applyHitPointHealing(hp, amount, getEffectiveMaxHp(character)).current)
}

export function addTemporaryHp(
  character: CharacterTemplate,
  amount: number,
): CharacterTemplate {
  const hp = character.get("sheet").HP
  return withHp(character, "temporary", applyTemporaryHitPoints(hp, amount).temporary)
}

export function addDice(
  character: CharacterTemplate,
  die: Die,
): CharacterTemplate {
  const currentHitDice = character.get("sheet").HP.hitDice
  const existing = currentHitDice[die.sides]

  return withHp(character, "hitDice", {
    ...currentHitDice,
    [die.sides]: {
      max: {
        quantity: (existing?.max.quantity ?? 0) + die.quantity,
        sides: die.sides,
      },
      current: {
        quantity: (existing?.current.quantity ?? 0) + die.quantity,
        sides: die.sides,
      },
    },
  })
}

export function spendHitDie(
  character: CharacterTemplate,
  side: DieSides,
): CharacterTemplate {
  const hitDice = character.get("sheet").HP.hitDice
  const currentDie = hitDice[side]

  if (!currentDie || currentDie.current.quantity <= 0) return character

  return withHp(character, "hitDice", {
    ...hitDice,
    [side]: {
      ...currentDie,
      current: {
        ...currentDie.current,
        quantity: currentDie.current.quantity - 1,
      },
    },
  })
}

export function restoreHitDie(
  character: CharacterTemplate,
  side: DieSides,
): CharacterTemplate {
  const hitDice = character.get("sheet").HP.hitDice
  const currentDie = hitDice[side]

  if (!currentDie) return character

  return withHp(character, "hitDice", {
    ...hitDice,
    [side]: {
      ...currentDie,
      current: {
        ...currentDie.current,
        quantity: Math.min(
          currentDie.max.quantity,
          currentDie.current.quantity + 1,
        ),
      },
    },
  })
}

export function restoreAllHitDice(
  character: CharacterTemplate,
): CharacterTemplate {
  const hitDice = character.get("sheet").HP.hitDice

  return withHp(
    character,
    "hitDice",
    Object.fromEntries(
      Object.entries(hitDice).map(([side, die]) => [
        side,
        die
          ? {
              ...die,
              current: {
                ...die.current,
                quantity: die.max.quantity,
              },
            }
          : die,
      ]),
    ) as HP["hitDice"],
  )
}

export function addDeathSaveSuccess(
  character: CharacterTemplate,
): CharacterTemplate {
  const deathSaves = character.get("deathSaves") ?? {
    successes: 0,
    failures: 0,
  }

  return character.with("deathSaves", incrementDeathSaveSuccess(deathSaves))
}

export function addDeathSaveFailure(
  character: CharacterTemplate,
): CharacterTemplate {
  const deathSaves = character.get("deathSaves") ?? {
    successes: 0,
    failures: 0,
  }

  return character.with("deathSaves", incrementDeathSaveFailure(deathSaves))
}

export function resetDeathSaves(
  character: CharacterTemplate,
): CharacterTemplate {
  return character.with("deathSaves", resetDeathSaveState())
}

export function longRestHp(
  character: CharacterTemplate,
): CharacterTemplate {
  return restoreAllHitDice(
    character.withPatch({
      deathSaves: {
        successes: 0,
        failures: 0,
      },
      sheet: {
        ...character.get("sheet"),
        HP: {
          ...character.get("sheet").HP,
          current: getEffectiveMaxHp(character),
          temporary: 0,
        },
      },
    }),
  )
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}
