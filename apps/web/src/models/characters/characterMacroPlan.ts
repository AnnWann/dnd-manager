import { compileStructuredMacro } from "./structuredMacro"
import type { CharacterTemplate } from "./CharacterTemplate"
import { isCharacterMacro, macroRowKind, type CharacterMacro, type CharacterMacroRow } from "./characterMacros"
import { resolveMacroDisplay, resolveMacroExpression } from "./characterMacroExpressions"
import type { ParsedManualDiceExpression } from "../../shared/session-runtime/manualDiceExpression"
import type { SessionDiceRollMode } from "../../shared/session-runtime/diceRollProtocol"

export type MacroRowPlan = { row: CharacterMacroRow; kind: ReturnType<typeof macroRowKind>; dice?: ParsedManualDiceExpression; display?: string }
export function prepareCharacterMacro(macro: CharacterMacro, character: CharacterTemplate, parameters: Record<string, string>, mode: SessionDiceRollMode):
  { ok: true; rows: MacroRowPlan[] } | { ok: false; message: string } {
  if (!isCharacterMacro(macro)) return { ok: false, message: "Macro inválida." }
  if (macro.version === 2) {
    try { return { ok: true, rows: compileStructuredMacro(macro, character).map(step => ({ row: step.row, kind: step.kind })) } }
    catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
  }
  const rows: MacroRowPlan[] = []
  let hasAttack = false
  for (const row of macro.rolls) {
    const kind = macroRowKind(row)
    if (row.condition && row.condition !== "always" && (!hasAttack || kind === "attack")) {
      return { ok: false, message: "Coloque um ataque antes das linhas condicionais de crítico." }
    }
    if (kind === "value" || kind === "text") {
      const resolved = resolveMacroDisplay(row.expression, character, parameters, kind === "value")
      if (!resolved.ok) return { ok: false, message: `${row.label}: ${resolved.message}` }
      rows.push({ row, kind, display: resolved.value })
    } else {
      const resolved = resolveMacroExpression(row.expression, character, parameters, kind === "damage" ? "normal" : mode, false)
      if (!resolved.ok) return { ok: false, message: `${row.label}: ${resolved.message}` }
      if (kind === "attack" && !(resolved.value.terms.length === 1 && resolved.value.terms[0].sides === 20 && resolved.value.terms[0].quantity === 1)) {
        return { ok: false, message: "Um ataque deve usar 1d20 mais seus modificadores." }
      }
      rows.push({ row, kind, dice: resolved.value })
      if (kind === "attack") hasAttack = true
    }
  }
  return { ok: true, rows }
}
