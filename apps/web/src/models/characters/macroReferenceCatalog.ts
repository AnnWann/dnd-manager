import type { CustomFormulaVariable } from "../../lib/customSystems/CustomFormulaEngine"
import { macroRowKind, macroStepKey, macroParameters, type CharacterMacro } from "./characterMacros"

/** Only earlier steps are selectable; captures can also see their own step. */
export function macroReferenceCatalog(macro: CharacterMacro, end: number, captureIndex = -1): CustomFormulaVariable[] {
  const result: CustomFormulaVariable[] = []
  const add = (path: string, label: string, valueType: CustomFormulaVariable["valueType"] = "number") => result.push({ path, label, valueType })
  for (const [name] of macroParameters(macro)) add(`input.${name}`, `${name} — parâmetro informado ao executar`)
  for (let index = 0; index <= Math.min(end, macro.rolls.length - 1); index++) {
    const row = macro.rolls[index], key = macroStepKey(row, index), kind = macroRowKind(row)
    if (index < end || captureIndex >= 0) {
      const label = `${row.label || key} (${key})`
      add(`${key}.executed`, `${label} — etapa executada`, "boolean")
      if (["roll", "attack", "damage"].includes(kind)) {
        for (const [field, name] of Object.entries({ total: "total final", natural: "d20 natural mantido", diceTotal: "soma dos dados mantidos", modifier: "modificador (total − dados)", rawTotal: "soma de todos os dados, incluindo descartados", count: "quantidade de dados lançados", keptCount: "quantidade de dados mantidos", min: "menor dado lançado", max: "maior dado lançado" })) add(`${key}.${field}`, `${label} — ${name}`)
        const dice = [...row.expression.matchAll(/(?:[ad]-)?(\d*)d(\d+)/gi)]
        const count = Math.min(200, Math.max(2, dice.reduce((sum, m) => sum + Number(m[1] || 1), 0), /\bdice\(/.test(row.expression) ? 20 : 0))
        for (let n = 1; n <= count; n++) add(`${key}.die${n}`, `${label} — dado individual ${n} (antes de descartar)`)
        for (let g = 1; g <= Math.max(1, Math.min(20, dice.length)); g++) {
          for (const [field, name] of Object.entries({ kept: "valor mantido / soma", sum: "soma bruta", count: "quantidade", sides: "lados" })) add(`${key}.group${g}.${field}`, `${label} — grupo ${g}: ${name}`)
        }
      } else add(key, `${label} — valor calculado`, kind === "text" ? "text" : /==|!=|>=|<=|&&|\|\||^!/.test(row.expression) ? "boolean" : "number")
    }
    const captures = index < end ? row.captures ?? [] : captureIndex >= 0 ? (row.captures ?? []).slice(0, captureIndex) : []
    for (const capture of captures) { add(capture.name, `${capture.name} — captura de ${row.label || key}`); add(`${capture.name}.executed`, `${capture.name} — captura disponível`, "boolean") }
  }
  return result
}
