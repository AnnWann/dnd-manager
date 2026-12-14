export type CharacterMacroRowKind = "roll" | "attack" | "damage" | "value" | "text"
export type CharacterMacroRow = {
  label: string
  expression: string
  kind?: CharacterMacroRowKind
  condition?: "always" | "critical" | "normal"
  /** Damage dice follow the campaign critical rule unless disabled. */
  critical?: boolean
  key?: string
  when?: string
  criticalWhen?: string
  hidden?: boolean
  captures?: Array<{ name: string; expression: string }>
}
export type CharacterMacro = {
  version?: 2
  id: string
  name: string
  description: string
  favorite: boolean
  rolls: CharacterMacroRow[]
  criticalThreshold?: number
}
export function macroRowKind(row: CharacterMacroRow): CharacterMacroRowKind {
  if (row.kind) return row.kind
  // Existing macros keep their expressions and gain sensible attack/damage roles.
  if (/ataque|attack/i.test(row.label)) return "attack"
  if (/dano|damage/i.test(row.label)) return "damage"
  return "roll"
}
export function isCharacterMacro(value: unknown): value is CharacterMacro {
  if (!value || typeof value !== "object") return false
  const v = value as Record<string, unknown>
  return typeof v.id === "string" && v.id.length > 0 && v.id.length <= 100
    && typeof v.name === "string" && v.name.trim().length > 0 && v.name.length <= 100
    && typeof v.description === "string" && v.description.length <= 2000
    && typeof v.favorite === "boolean"
    && (v.criticalThreshold === undefined || (Number.isInteger(v.criticalThreshold) && Number(v.criticalThreshold) >= 2 && Number(v.criticalThreshold) <= 20))
    && (v.version === undefined || v.version === 2)
    && Array.isArray(v.rolls) && v.rolls.length > 0 && v.rolls.length <= (v.version === 2 ? 40 : 10)
    && v.rolls.every(r => r && typeof r === "object"
      && typeof r.label === "string" && r.label.length <= 100
      && typeof r.expression === "string" && r.expression.trim().length > 0 && r.expression.length <= (v.version === 2 ? (r.kind === "text" ? 2000 : 1000) : 160)
      && (r.kind === undefined || ["roll", "attack", "damage", "value", "text"].includes(r.kind))
      && (r.condition === undefined || ["always", "critical", "normal"].includes(r.condition))
      && (r.critical === undefined || typeof r.critical === "boolean")
      && (r.key === undefined || (typeof r.key === "string" && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(r.key)))
      && (r.when === undefined || (typeof r.when === "string" && r.when.length <= 1000))
      && (r.criticalWhen === undefined || (typeof r.criticalWhen === "string" && r.criticalWhen.length <= 1000))
      && (r.hidden === undefined || typeof r.hidden === "boolean")
      && (r.captures === undefined || (Array.isArray(r.captures) && r.captures.length <= 8 && r.captures.every((c: Record<string, unknown>) => c && typeof c.name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(c.name) && typeof c.expression === "string" && c.expression.length > 0 && c.expression.length <= 1000))))
}
export function normalizeCharacterMacros(value: unknown): CharacterMacro[] {
  if (!Array.isArray(value)) return []
  const ids = new Set<string>()
  return value.filter(isCharacterMacro).filter(m => {
    if (ids.has(m.id)) return false
    ids.add(m.id)
    return true
  }).slice(0, 100)
}
export function macroParameters(macro: CharacterMacro): Map<string, string[]> {
  const result = new Map<string, string[]>()
  for (const row of macro.rolls) for (const expression of [row.expression, row.when ?? "", row.criticalWhen ?? "", ...(row.captures ?? []).map(c => c.expression)]) for (const match of expression.matchAll(/\?\{([\w-]+)(?:\|([^{}]*))?\}/g)) {
    if (!result.has(match[1])) result.set(match[1], (match[2] ?? "").split("|").filter(Boolean))
  }
  if (macro.version === 2) for (const row of macro.rolls) for (const expression of [row.expression, row.when ?? "", row.criticalWhen ?? "", ...(row.captures ?? []).map(c => c.expression)]) {
    for (const match of expression.matchAll(/@\{input\.([\w-]+)\}|\binput\.([A-Za-z][A-Za-z0-9_]*)/g)) if (!result.has(match[1] ?? match[2])) result.set(match[1] ?? match[2], [])
  }
  return result
}

export function macroStepKey(row: CharacterMacroRow, index: number): string { return row.key ?? `etapa${index + 1}` }
export const macroReservedNames = new Set(["character", "input", "true", "false", "if", "dice", "min", "max", "floor", "ceil", "round", "sum", "abs", "clamp", "number", "string"])
/** Preserve existing critical behavior as editable expressions, not special UI modes. */
export function upgradeCharacterMacro(macro: CharacterMacro): CharacterMacro {
  if (macro.version === 2) return structuredClone(macro)
  let attack = ""
  const threshold = macro.criticalThreshold ?? 20
  const rolls = macro.rolls.map((row, index) => {
    const kind = macroRowKind(row), key = macroStepKey(row, index)
    const crit = attack ? `${attack}.natural >= ${threshold} && ${attack}.natural != 1` : "false"
    const next: CharacterMacroRow = { label: row.label, expression: row.expression, kind, key }
    if (row.condition === "critical") next.when = crit
    if (row.condition === "normal") next.when = `!(${crit})`
    if (kind === "damage" && attack && row.critical !== false && row.condition !== "critical") next.criticalWhen = crit
    if (kind === "attack") attack = key
    return next
  })
  const { criticalThreshold: _legacy, ...rest } = macro
  return { ...rest, version: 2, rolls }
}
