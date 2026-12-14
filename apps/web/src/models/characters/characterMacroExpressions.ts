import { getCharacterFormulaValues, listCharacterFormulaVariables } from "../../lib/customSystems/CharacterFormulaVariables"
import { parseManualDiceExpression } from "../../shared/session-runtime/manualDiceExpression"
import type { CharacterTemplate } from "./CharacterTemplate"
import { evaluateCharacterSheetFormula } from "../../lib/customSystems/CharacterSheetFormula"

export function macroVariableToken(path: string): string {
  if (path === "character.proficiencyBonus") return "@proficiency"
  const attribute = /^character\.attributeModifier\.(str|dex|con|int|wis|cha)$/.exec(path)
  return attribute ? `@${attribute[1]}.mod` : `@{${path}}`
}

export function insertMacroVariable(value: string, token: string, start = value.length, end = start, asText = false) {
  const from = Math.max(0, Math.min(start, value.length))
  const to = Math.max(from, Math.min(end, value.length))
  let before = value.slice(0, from)
  const after = value.slice(to)
  // Picking a variable completes an @ already typed at the cursor.
  if (before.endsWith("@")) before = before.slice(0, -1)
  const prefix = !asText && before.trim() && !/[+\-]\s*$/.test(before) ? " + " : ""
  const suffix = !asText && after.trim() && !/^\s*[+\-]/.test(after) && !/^d\d/i.test(after) ? " + " : ""
  const inserted = prefix + token
  return { value: before + inserted + suffix + after, cursor: before.length + inserted.length }
}

export function substituteMacroVariables(expression: string, character: CharacterTemplate, params: Record<string, string>) {
  const paths = [...expression.matchAll(/@\{([^{}]+)\}/g)].map(match => match[1])
  const allowed = new Set(listCharacterFormulaVariables(character).filter(variable => variable.valueType === "number").map(variable => variable.path))
  if (paths.some(path => !allowed.has(path))) return { ok: false as const, message: "A macro contém uma variável desconhecida ou não numérica. Use Adicionar variável para escolher uma variável da ficha." }
  const values = getCharacterFormulaValues(character, paths)
  if (paths.some(path => !Number.isSafeInteger(values[path]))) return { ok: false as const, message: "As variáveis de uma rolagem precisam ter valores inteiros." }
  const value = expression
    .replace(/@\{([^{}]+)\}/g, (_, path: string) => String(values[path]))
    .replace(/\?\{([\w-]+)(?:\|[^{}]*)?\}/g, (_, name: string) => params[name] ?? "")
    .replace(/@proficiency\b/g, String(character.getProficiencyBonus()))
    .replace(/@(str|dex|con|int|wis|cha)\.mod\b/g, (_, attribute: "str" | "dex" | "con" | "int" | "wis" | "cha") => String(character.getEffectiveAttributeModifier(attribute)))

  if (/@(?:\{|[\w])|\?\{/.test(value)) return { ok: false as const, message: "A macro contém uma variável desconhecida." }
  return { ok: true as const, value }
}

export function resolveMacroDisplay(expression: string, character: CharacterTemplate, params: Record<string, string>, calculate: boolean) {
  const resolved = substituteMacroVariables(expression, character, params)
  if (!resolved.ok || !calculate) return resolved
  const result = evaluateCharacterSheetFormula(resolved.value, character)
  return typeof result === "number" && Number.isFinite(result) && Math.abs(result) <= 1000000
    ? { ok: true as const, value: String(result) }
    : { ok: false as const, message: "Informe uma fórmula numérica válida para o valor exibido." }
}

export function resolveMacroExpression(expression: string, character: CharacterTemplate, params: Record<string, string>, mode: string, critical: boolean) {
  const resolved = substituteMacroVariables(expression, character, params)
  if (!resolved.ok) return resolved
  let value = resolved.value.replace(/\+\s*-/g, "-").replace(/-\s*-/g, "+")
  if (mode !== "normal" && !/\b[ad]-/.test(value)) value = value.replace(/(^|\+)\s*1d20\b/i, (_, prefix: string) => prefix + (mode === "advantage" ? "a-" : "d-") + "1d20")
  const parsed = parseManualDiceExpression(value)
  if (!parsed.ok) return parsed
  if (critical) {
    const { terms, modifier } = parsed.value
    return parseManualDiceExpression(terms.map(term => (term.mode === "advantage" ? "a-" : term.mode === "disadvantage" ? "d-" : "") + (term.sides === 20 ? term.quantity : term.quantity * 2) + "d" + term.sides).join("+") + (modifier < 0 ? String(modifier) : "+" + modifier))
  }
  return parsed
}
