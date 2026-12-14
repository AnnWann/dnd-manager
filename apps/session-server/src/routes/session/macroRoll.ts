import { resolveStructuredMacro } from "./structuredMacroRoll"
import type { CriticalDamageSettings } from "../../../../../packages/game-core/src/criticalDamage"
import type { CharacterTemplate } from "../../../../web/src/models/characters/CharacterTemplate"
import { prepareCharacterMacro } from "../../../../web/src/models/characters/characterMacroPlan"
import type { SessionActionRollRequest, SessionActionRollResult, SessionActionInstanceResult, SessionDiceRollGroupResult } from "../../../../../packages/session-protocol/src/diceRoll"

/** One authoritative request/result for the entire macro. No resources or effects. */
export function resolveMacroRoll(request: SessionActionRollRequest, character: CharacterTemplate, diceEnabled: boolean,
  random: (sides: number) => number, criticalSettings?: CriticalDamageSettings):
  { ok: true; result: Pick<SessionActionRollResult, "sourceType" | "title" | "subtitle" | "description" | "instances" | "critical" | "details"> } | { ok: false; code: string; message: string } {
  if (request.source.type !== "macro") return { ok: false, code: "MACRO_INVALID", message: "Macro inválida." }
  const { macro, parameters = {} } = request.source
  if (macro.version === 2) {
    try { return { ok: true, result: resolveStructuredMacro(macro, character, parameters, request.mode, diceEnabled, random, criticalSettings) } }
    catch (error) { return { ok: false, code: "MACRO_INVALID", message: error instanceof Error ? error.message : String(error) } }
  }
  const prepared = prepareCharacterMacro(macro, character, parameters, request.mode)
  if (!prepared.ok) return { ok: false, code: "MACRO_INVALID", message: prepared.message }
  const instances: SessionActionInstanceResult[] = []
  let critical = false, anyCritical = false
  let hit: SessionActionInstanceResult | null = null
  for (const { row, kind, dice, display } of prepared.rows) {
    const condition = row.condition ?? "always"
    if (diceEnabled && ((condition === "critical" && !critical) || (condition === "normal" && critical))) continue
    const instance: SessionActionInstanceResult = { label: (row.label || "Rolagem") + (!diceEnabled && condition !== "always" ? (condition === "critical" ? " · Se crítico" : " · Sem crítico") : "") }
    if (display !== undefined) instance.display = display
    else if (dice) {
      if (!diceEnabled) {
        instance.display = dice.expression
      } else {
        const double = kind === "damage" && critical && condition !== "critical" && row.critical !== false
        const groups: SessionDiceRollGroupResult[] = dice.terms.map(term => {
          const quantity = term.mode === "normal" ? term.quantity * (double ? 2 : 1) : 2
          const rolls = Array.from({ length: quantity }, () => random(term.sides))
          return { quantity, sides: term.sides, rolls, ...(term.mode !== "normal" ? { kept: term.mode === "advantage" ? Math.max(...rolls) : Math.min(...rolls) } : {}) }
        })
        const total = groups.reduce((sum, group) => sum + (group.kept ?? group.rolls.reduce((a, b) => a + b, 0)), dice.modifier)
        if (kind === "attack") {
          const natural = groups[0].kept ?? groups[0].rolls[0]
          critical = natural >= (macro.criticalThreshold ?? 20) && natural !== 1
          anyCritical ||= critical
          instance.attack = { groups, total, natural, mode: dice.mode, modifier: dice.modifier }
          hit = instance
        } else if (kind === "damage") {
          instance.damages = [{ groups, total, modifier: dice.modifier, critical: double, label: row.label }]
        } else {
          instance.primary = { kind: "generic", label: row.label, groups, total, modifier: dice.modifier, mode: dice.mode, expression: dice.expression }
        }
      }
    }
    if (instance.damages && hit) hit.damages = [...(hit.damages ?? []), ...instance.damages]
    else instances.push(instance)
  }
  return { ok: true, result: { sourceType: "macro", title: macro.name, subtitle: "Macro personalizada", description: macro.description || undefined, instances, critical: anyCritical } }
}
