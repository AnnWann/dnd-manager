export type CharacterMacroRowKind = "roll" | "attack" | "damage" | "value" | "text"
export type CharacterMacroRow = {
  label: string
  expression: string
  kind?: CharacterMacroRowKind
  condition?: "always" | "critical" | "normal"
  /** Damage dice follow the campaign critical rule unless disabled. */
  critical?: boolean
}
export type CharacterMacro = {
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
    && Array.isArray(v.rolls) && v.rolls.length > 0 && v.rolls.length <= 10
    && v.rolls.every(r => r && typeof r === "object"
      && typeof r.label === "string" && r.label.length <= 100
      && typeof r.expression === "string" && r.expression.trim().length > 0 && r.expression.length <= 160
      && (r.kind === undefined || ["roll", "attack", "damage", "value", "text"].includes(r.kind))
      && (r.condition === undefined || ["always", "critical", "normal"].includes(r.condition))
      && (r.critical === undefined || typeof r.critical === "boolean"))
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
  for (const row of macro.rolls) for (const match of row.expression.matchAll(/\?\{([\w-]+)(?:\|([^{}]*))?\}/g)) {
    if (!result.has(match[1])) result.set(match[1], (match[2] ?? "").split("|").filter(Boolean))
  }
  return result
}
