export type RecoveryMode = "all" | "half" | "none"

export type CampaignRestRules = {
  hitDice: RecoveryMode
  spellSlots: RecoveryMode
  spellSlotRestInterval: number
  exhaustion: {
    preset: "legacy" | "2014" | "2024" | "custom"
    levels: string[]
    recoverOnLongRest: number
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
    spellSlots: recoveryMode(rule?.spellSlots),
    spellSlotRestInterval: boundedInteger(rule?.spellSlotRestInterval, 1, 1, 30),
    exhaustion: {
      preset,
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
): number {
  return Object.entries(hitDice).reduce((healing, [side, amount]) => {
    const sides = Number(side.slice(1))
    for (let index = 0; index < (amount ?? 0); index += 1) {
      healing += Math.max(0, roll(sides) + constitutionModifier)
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
