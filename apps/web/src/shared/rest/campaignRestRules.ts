import { compileMacroExpression, evaluateMacroExpression } from "@dnd-manager/game-core/macro-expression"

export type RecoveryMode = "all" | "half" | "none"

export type SpellSlotRecoveryMode = RecoveryMode | "levelBudget"

export type CampaignRestRules = {
  hitDice: RecoveryMode
  spellSlots: SpellSlotRecoveryMode
  spellSlotBudgetPercent?: number
  spellSlotRestInterval: number
  formulas?: CampaignRestFormulas
  exhaustion: {
    preset: "legacy" | "2014" | "2024" | "custom"
    levels: string[]
    recoverOnLongRest: number
    formulas?: ExhaustionFormulas
  }
}

export const MAX_EXHAUSTION_LEVELS = 20

const PRESETS = {
  legacy: Array<string>(6).fill(""),
  "2014": [
    "Desvantagem em testes de atributo",
    "Deslocamento reduzido à metade",
    "Desvantagem em ataques e salvaguardas",
    "Máximo de PV reduzido à metade",
    "Deslocamento reduzido a 0",
    "Morte",
  ],
  "2024": Array.from({ length: 6 }, (_, index) => {
    const level = index + 1
    return level === 6 ? "Morte" : `−${level * 2} em testes de d20; −${level * 5} pés de deslocamento`
  }),
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.trunc(value)))
    : fallback
}

function recoveryMode(value: unknown): RecoveryMode {
  return value === "half" || value === "none" ? value : "all"
}

export function normalizeCampaignRestRules(value: unknown): CampaignRestRules {
  const rule = value as Partial<CampaignRestRules> | null | undefined
  const exhaustion = rule?.exhaustion
  const selected = exhaustion?.preset
  const preset = selected === "2014" || selected === "2024" || selected === "custom" ? selected : "legacy"
  const levels = preset === "custom"
    ? Array.isArray(exhaustion?.levels) && exhaustion.levels.length
      ? exhaustion.levels.slice(0, MAX_EXHAUSTION_LEVELS).map(text => typeof text === "string" ? text.slice(0, 300) : "")
      : [...PRESETS.legacy]
    : [...PRESETS[preset]]
  return {
    hitDice: recoveryMode(rule?.hitDice),
    spellSlots: rule?.spellSlots === "levelBudget" ? "levelBudget" : recoveryMode(rule?.spellSlots),
    spellSlotBudgetPercent: boundedInteger(rule?.spellSlotBudgetPercent, 75, 0, 100),
    spellSlotRestInterval: boundedInteger(rule?.spellSlotRestInterval, 1, 1, 30),
    formulas: readRuleFormulas(rule?.formulas, REST_FORMULA_FIELDS),
    exhaustion: {
      preset,
      formulas: preset === "custom" ? readRuleFormulas(exhaustion?.formulas, EXHAUSTION_FORMULA_FIELDS) : undefined,
      levels,
      recoverOnLongRest: preset === "legacy" ? 0 : preset === "custom"
        ? boundedInteger(exhaustion?.recoverOnLongRest, 1, 0, MAX_EXHAUSTION_LEVELS)
        : 1,
    },
  }
}

export function rollShortRestHealing(
  hitDice: Partial<Record<string, number>>,
  constitutionModifier: number,
  roll: (sides: number) => number,
  formula?: string,
): number {
  return Object.entries(hitDice).reduce((healing, [side, amount]) => {
    const sides = Number(side.slice(1))
    for (let index = 0; index < (amount ?? 0); index += 1) {
      const die = roll(sides)
      healing += Math.max(0, Math.floor(evaluateRestFormula(formula, {
        die, sides, con: constitutionModifier,
      }, die + constitutionModifier)))
    }
    return healing
  }, 0)
}


export function describeExhaustion(
  rule: CampaignRestRules["exhaustion"],
  level: number,
): string {
  if (level <= 0) return ""
  if (rule.preset === "2014" && level < 6) return rule.levels.slice(0, level).join(" · ")
  return rule.levels[Math.min(level, rule.levels.length) - 1] ?? ""
}


export const REST_FORMULA_FIELDS = {
  shortHealing: ["die", "sides", "con"],
  hitDice: ["maximum", "missing", "fraction", "level"],
  spellSlots: ["maximum", "missing", "fraction", "circle", "level"],
  interval: ["level"],
} as const

export const EXHAUSTION_FORMULA_FIELDS = {
  d20: ["level", "check", "attack", "save"],
  advantage: ["level", "check", "attack", "save"],
  disadvantage: ["level", "check", "attack", "save"],
  speed: ["level", "base"],
  maxHp: ["level", "base"],
  recovery: ["level"],
} as const

export type CampaignRestFormulas = Partial<Record<keyof typeof REST_FORMULA_FIELDS, string>>
export type ExhaustionFormulas = Partial<Record<keyof typeof EXHAUSTION_FORMULA_FIELDS, string>>

function readRuleFormulas<K extends string>(
  value: unknown,
  fields: Record<K, readonly string[]>,
): Partial<Record<K, string>> | undefined {
  if (!value || typeof value !== "object") return undefined
  const formulas: Partial<Record<K, string>> = {}
  for (const key of Object.keys(fields) as K[]) {
    const formula = (value as Record<string, unknown>)[key]
    if (typeof formula === "string") formulas[key] = formula.slice(0, 240)
  }
  return formulas
}

export function validateRestFormula(formula: string, variables: readonly string[]): string | undefined {
  if (!formula.trim()) return undefined
  try {
    if (formula.length > 240) return "Use até 240 caracteres."
    const expression = compileMacroExpression(formula, false, new Set(variables))
    if (expression.references.some(reference => !variables.includes(reference))) {
      return "Use apenas as variáveis listadas."
    }
    const values = new Map(variables.map(key => [key, 1]))
    const result = evaluateMacroExpression(expression, values).value
    if (typeof result !== "number" && typeof result !== "boolean") return "A fórmula deve retornar um número ou uma condição."
  } catch (error) {
    return error instanceof Error ? error.message : "Fórmula inválida."
  }
}

export function evaluateRestFormula(
  formula: string | undefined,
  variables: Record<string, number>,
  fallback: number,
): number {
  if (!formula?.trim()) return fallback
  try {
    const expression = compileMacroExpression(formula, false, new Set(Object.keys(variables)))
    const result = evaluateMacroExpression(expression, new Map(Object.entries(variables))).value
    return typeof result === "boolean" ? Number(result) : typeof result === "number" && Number.isFinite(result) ? result : fallback
  } catch {
    return fallback
  }
}

export type ExhaustionRollKind = "check" | "attack" | "save"
type RollMode = "normal" | "advantage" | "disadvantage"
type ExhaustionRules = CampaignRestRules["exhaustion"]

function rollVariables(level: number, kind: ExhaustionRollKind) {
  return { level, check: Number(kind === "check"), attack: Number(kind === "attack"), save: Number(kind === "save") }
}

export function exhaustionD20(rule: ExhaustionRules | undefined, level: number, kind: ExhaustionRollKind): number {
  if (!level) return 0
  return rule?.preset === "2024" ? -2 * level
    : Math.trunc(evaluateRestFormula(rule?.formulas?.d20, rollVariables(level, kind), 0))
}

export function exhaustionRollMode(rule: ExhaustionRules | undefined, level: number, kind: ExhaustionRollKind, mode: RollMode): RollMode {
  if (!level) return mode
  const variables = rollVariables(level, kind)
  const advantage = mode === "advantage" || evaluateRestFormula(rule?.formulas?.advantage, variables, 0) > 0
  const disadvantage = mode === "disadvantage"
    || rule?.preset === "2014" && (kind === "check" || level >= 3)
    || evaluateRestFormula(rule?.formulas?.disadvantage, variables, 0) > 0
  return advantage === disadvantage ? "normal" : advantage ? "advantage" : "disadvantage"
}

export function exhaustionSpeed(rule: ExhaustionRules | undefined, level: number, base: number): number {
  if (!level) return base
  if (rule?.preset === "2014") return level >= 5 ? 0 : level >= 2 ? base / 2 : base
  if (rule?.preset === "2024") return Math.max(0, base - 1.5 * level)
  return Math.max(0, evaluateRestFormula(rule?.formulas?.speed, { level, base }, base))
}

export function exhaustionMaxHp(rule: ExhaustionRules | undefined, level: number, base: number): number {
  if (!level) return base
  if (rule?.preset === "2014" && level >= 4) return Math.max(1, Math.floor(base / 2))
  return rule?.formulas?.maxHp?.trim()
    ? Math.max(1, Math.floor(evaluateRestFormula(rule.formulas.maxHp, { level, base }, base)))
    : base
}

export function validateCampaignRestFormulas(rules: CampaignRestRules): string | undefined {
  for (const [formulas, fields] of [
    [rules.formulas, REST_FORMULA_FIELDS],
    [rules.exhaustion.formulas, EXHAUSTION_FORMULA_FIELDS],
  ] as const) {
    for (const [key, formula] of Object.entries(formulas ?? {})) {
      const variables = (fields as Record<string, readonly string[]>)[key]
      if (!variables || typeof formula !== "string") continue
      const error = validateRestFormula(formula, variables)
      if (error) return `${key}: ${error}`
    }
  }
}


export function resolveSpellRecoveryInterval(rules: CampaignRestRules | undefined, level: number): number {
  return Math.min(30, Math.max(1, Math.trunc(evaluateRestFormula(
    rules?.formulas?.interval, { level }, rules?.spellSlotRestInterval ?? 1,
  ))))
}

export function getShortRestHealingBounds(
  hitDice: Partial<Record<string, number>>,
  con: number,
  formula?: string,
): { min: number; max: number } {
  let min = 0
  let max = 0
  for (const [side, count] of Object.entries(hitDice)) {
    if (!count) continue
    const sides = Number(side.slice(1))
    const results = Array.from({ length: sides }, (_, index) =>
      rollShortRestHealing({ [side]: 1 }, con, () => index + 1, formula),
    )
    min += Math.min(...results) * count
    max += Math.max(...results) * count
  }
  return { min, max }
}
