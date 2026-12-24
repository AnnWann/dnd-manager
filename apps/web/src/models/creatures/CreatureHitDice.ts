/** Hit dice are editable metadata; inferring them must never change existing HP. */
export function normalizeCreatureHitDice(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const match = value.replace(/\s+/g, "").match(/^(\d{1,4})d(4|6|8|10|12|20)([+-]\d{1,6})?$/i)
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 2000) return undefined
  return `${Number(match[1])}d${Number(match[2])}${match[3] ? Number(match[3]) >= 0 ? `+${Number(match[3])}` : Number(match[3]) : ""}`
}

export function inferCreatureHitDice(creature: {
  maxHp?: number; size?: string; challengeRating?: string; abilityScores?: { con?: number }
}): string {
  const size = (creature.size ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  const sides = /miud|minusc|tiny/.test(size) ? 4 : /pequen|small/.test(size) ? 6
    : /enorme|huge/.test(size) ? 12 : /imenso|gargant|colossal|abissal/.test(size) ? 20
    : /grande|large/.test(size) ? 10 : 8
  const con = Math.floor(((creature.abilityScores?.con ?? 10) - 10) / 2)
  const parts = (creature.challengeRating ?? "0").replace(",", ".").split("/").map(Number)
  const cr = parts.length === 2 ? parts[0] / parts[1] : parts[0]
  const fallbackCount = Math.max(1, Math.min(2000, Math.ceil(Number.isFinite(cr) ? cr : 0) + 1))
  const hp = creature.maxHp
  const count = hp !== undefined && Number.isFinite(hp) && hp > 0
    ? Math.max(1, Math.min(2000, Math.round(hp / Math.max(1, (sides + 1) / 2 + con))))
    : fallbackCount
  // Residual adjustment preserves even homebrew HP totals exactly (rounded average).
  const modifier = hp !== undefined && Number.isFinite(hp)
    ? Math.round(hp) - Math.floor(count * (sides + 1) / 2)
    : count * con
  return `${count}d${sides}${modifier ? modifier > 0 ? `+${modifier}` : modifier : ""}`
}

/** Roll validated hit dice, never allowing a living creature to spawn below 1 HP. */
export function rollCreatureHitPoints(value: unknown, random: () => number = Math.random): number | undefined {
  const formula = normalizeCreatureHitDice(value)
  if (!formula) return undefined
  const match = /^(\d+)d(\d+)([+-]\d+)?$/.exec(formula)
  if (!match) return undefined
  const count = Number(match[1]), sides = Number(match[2])
  let total = Number(match[3] ?? 0)
  for (let i = 0; i < count; i++) total += 1 + Math.floor(random() * sides)
  return Math.max(1, total)
}

/** Ordinary initiative copies roll six dice of their recorded size, plus CON per die. */
export function rollOrdinaryCreatureInitiativeHp(
  creature: Parameters<typeof inferCreatureHitDice>[0] & { hitDice?: string },
  random: () => number = Math.random,
): number {
  const dice = normalizeCreatureHitDice(creature.hitDice) ?? inferCreatureHitDice(creature)
  const sides = Number(/d(\d+)/.exec(dice)?.[1] ?? 8)
  const con = creature.abilityScores?.con
  const modifier = Number.isFinite(con) ? Math.floor(((con ?? 10) - 10) / 2) : 0
  let hp = modifier * 6
  for (let index = 0; index < 6; index++) hp += 1 + Math.floor(random() * sides)
  return Math.max(1, hp)
}
