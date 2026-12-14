import { compileMacroExpression, evaluateMacroExpression, type CompiledMacroExpression, type MacroScalar } from "../../../../../packages/game-core/src/macroExpression"
import { getCharacterFormulaValues, listCharacterFormulaVariables } from "../../lib/customSystems/CharacterFormulaVariables"
import { macroParameters, macroReservedNames, macroRowKind, macroStepKey, type CharacterMacro, type CharacterMacroRow } from "./characterMacros"
import type { CharacterTemplate } from "./CharacterTemplate"

export type MacroTemplatePart = string | CompiledMacroExpression
export type StructuredMacroStep = { row: CharacterMacroRow; key: string; kind: ReturnType<typeof macroRowKind>; expression?: CompiledMacroExpression; template?: MacroTemplatePart[]; when?: CompiledMacroExpression; criticalWhen?: CompiledMacroExpression; captures: Array<{ name: string; expression: CompiledMacroExpression }> }
const rollFields = new Set(["total", "natural", "diceTotal", "modifier", "count", "keptCount", "min", "max", "rawTotal", "executed"])
export function isMacroStepReference(path: string, known: ReadonlyMap<string, boolean>): boolean {
  const [name, ...parts] = path.split(".")
  if (!known.has(name)) return false
  if (!known.get(name)) return parts.length === 0 || ["value", "executed"].includes(parts.join("."))
  return (parts.length === 1 && (rollFields.has(parts[0]) || /^die(?:[1-9]\d{0,2})$/.test(parts[0])))
    || (parts.length === 2 && /^group(?:[1-9]\d?)$/.test(parts[0]) && /^(?:sum|kept|sides|count|die[1-9]\d{0,2})$/.test(parts[1]))
}
export function compileStructuredMacro(macro: CharacterMacro, character: CharacterTemplate): StructuredMacroStep[] {
  const characterPaths = new Set(listCharacterFormulaVariables(character).filter(v => v.valueType !== "dice").map(v => v.path))
  const known = new Map<string, boolean>(), declared = new Set<string>()
  function declare(name: string) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name) || macroReservedNames.has(name) || declared.has(name)) throw Error(`Nome de variável inválido ou repetido: ${name}`)
    declared.add(name)
  }
  const check = (source: string, dice = false) => {
    const compiled = compileMacroExpression(source, dice, new Set(known.keys()))
    for (const path of compiled.references) {
      if (characterPaths.has(path) || /^input\.[\w-]{1,80}$/.test(path) || isMacroStepReference(path, known)) continue
      throw Error(`Referência desconhecida ou futura: ${path}. Use uma etapa anterior.`)
    }
    return compiled
  }
  const steps: StructuredMacroStep[] = []
  for (let index = 0; index < macro.rolls.length; index++) {
    const row = macro.rolls[index], key = macroStepKey(row, index), kind = macroRowKind(row)
    try {
      declare(key)
      const when = row.when?.trim() ? check(row.when) : undefined
      const criticalWhen = row.criticalWhen?.trim() ? check(row.criticalWhen) : undefined
      if (criticalWhen && kind !== "damage") throw Error("A regra de dano crítico só pode ser usada em uma etapa de dano.")
      let expression: CompiledMacroExpression | undefined, template: MacroTemplatePart[] | undefined
      if (kind === "text") {
        template = []
        let at = 0, literal = 0
        while (at < row.expression.length) {
          if (row.expression.startsWith("{{", at)) {
            const from = at + 2
            let end = from, quote = "", braces = 0
            for (; end < row.expression.length; end++) {
              const char = row.expression[end]
              if (quote) { if (char === "\\") end++; else if (char === quote) quote = ""; continue }
              if (char === "'" || char === '"') { quote = char; continue }
              if (!braces && row.expression.startsWith("}}", end)) break
              if (char === "{") braces++
              else if (char === "}" && braces) braces--
            }
            if (end >= row.expression.length) throw Error("Confira o fechamento das referências {{ expressão }}.")
            template.push(row.expression.slice(literal, at), check(row.expression.slice(from, end)))
            at = end + 2; literal = at; continue
          }
          const legacy = row.expression.slice(at).match(/^@\{[^{}]+\}|^@(proficiency|(?:str|dex|con|int|wis|cha)\.mod)\b|^\?\{[\w-]+(?:\|[^{}]*)?\}/)
          if (legacy) {
            template.push(row.expression.slice(literal, at), check(legacy[0]))
            at += legacy[0].length; literal = at; continue
          }
          if (row.expression.startsWith("}}", at)) throw Error("Fechamento de referência sem abertura {{.")
          at++
        }
        template.push(row.expression.slice(literal))
      } else expression = check(row.expression, !["value", "text"].includes(kind))
      known.set(key, ["roll", "attack", "damage"].includes(kind))
      const captures: StructuredMacroStep["captures"] = []
      for (const capture of row.captures ?? []) {
        declare(capture.name)
        const value = check(capture.expression)
        captures.push({ name: capture.name, expression: value })
        known.set(capture.name, false)
      }
      steps.push({ row, key, kind, expression, template, when, criticalWhen, captures })
    } catch (error) { throw Error(`Etapa ${index + 1} (${row.label || key}): ${error instanceof Error ? error.message : String(error)}`) }
  }
  return steps
}
export function macroInitialValues(macro: CharacterMacro, character: CharacterTemplate, parameters: Record<string, string>, steps: StructuredMacroStep[]): Map<string, MacroScalar> {
  const paths = new Set<string>()
  for (const step of steps) for (const expr of [step.expression, step.when, step.criticalWhen, ...step.captures.map(c => c.expression), ...(step.template ?? []).filter((p): p is CompiledMacroExpression => typeof p !== "string")]) {
    expr?.references.filter(p => p.startsWith("character.")).forEach(p => paths.add(p))
  }
  const values = new Map<string, MacroScalar>()
  const characterValues = getCharacterFormulaValues(character, [...paths])
  for (const path of paths) {
    const value = characterValues[path]
    if (["number", "boolean", "string"].includes(typeof value)) values.set(path, value as MacroScalar)
  }
  const allowedParameters = macroParameters(macro)
  if (allowedParameters.size > 20) throw Error("Use no máximo 20 parâmetros por macro.")
  for (const [name, options] of allowedParameters) {
    const raw = parameters[name] ?? options[0] ?? "1"
    if (raw.length > 40) throw Error(`Parâmetro grande demais: ${name}`)
    const value = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw) ? Number(raw) : raw === "true" ? true : raw === "false" ? false : raw
    values.set(`input.${name}`, value)
  }
  return values
}
export function macroCondition(expression: CompiledMacroExpression | undefined, values: ReadonlyMap<string, MacroScalar>, fallback: boolean): boolean {
  if (!expression) return fallback
  const result = evaluateMacroExpression(expression, values).value
  if (typeof result !== "boolean") throw Error("A condição precisa retornar true ou false.")
  return result
}
export function macroTemplate(parts: MacroTemplatePart[], values: ReadonlyMap<string, MacroScalar>): string {
  return parts.map(p => typeof p === "string" ? p : String(evaluateMacroExpression(p, values).value)).join("")
}
