import { evaluateMacroExpression, type MacroDiceGroup, type MacroScalar } from "../../../../../packages/game-core/src/macroExpression"
import { applyCriticalDamageRule, type CriticalDamageSettings } from "../../../../../packages/game-core/src/criticalDamage"
import { compileStructuredMacro, macroInitialValues, macroCondition, macroTemplate } from "../../../../web/src/models/characters/structuredMacro"
import type { CharacterTemplate } from "../../../../web/src/models/characters/CharacterTemplate"
import type { CharacterMacro } from "../../../../../packages/session-protocol/src/characterMacros"
import type { SessionActionRollResult, SessionActionInstanceResult, SessionDiceRollMode } from "../../../../../packages/session-protocol/src/diceRoll"

function captureRoll(values: Map<string, MacroScalar>, key: string, total: number, groups: MacroDiceGroup[], modifier: number) {
  const raw = groups.flatMap(g => g.rolls)
  const diceTotal = groups.reduce((sum, group) => sum + (group.kept ?? group.rolls.reduce((a, b) => a + b, 0)), 0)
  values.set(`${key}.executed`, true)
  values.set(`${key}.total`, total)
  values.set(`${key}.diceTotal`, diceTotal)
  values.set(`${key}.modifier`, modifier)
  values.set(`${key}.count`, raw.length)
  values.set(`${key}.keptCount`, groups.reduce((sum, group) => sum + (group.kept === undefined ? group.rolls.length : 1), 0))
  values.set(`${key}.rawTotal`, raw.reduce((a, b) => a + b, 0))
  if (raw.length) { values.set(`${key}.min`, Math.min(...raw)); values.set(`${key}.max`, Math.max(...raw)) }
  if (groups.length === 1 && groups[0].sides === 20 && (groups[0].rolls.length === 1 || groups[0].kept !== undefined)) values.set(`${key}.natural`, groups[0].kept ?? groups[0].rolls[0])
  raw.forEach((value, index) => values.set(`${key}.die${index + 1}`, value))
  groups.forEach((group, index) => {
    const path = `${key}.group${index + 1}`
    values.set(`${path}.sum`, group.rolls.reduce((a, b) => a + b, 0))
    values.set(`${path}.kept`, group.kept ?? group.rolls.reduce((a, b) => a + b, 0))
    values.set(`${path}.sides`, group.sides)
    values.set(`${path}.count`, group.rolls.length)
    group.rolls.forEach((value, n) => values.set(`${path}.die${n + 1}`, value))
  })
}
export function resolveStructuredMacro(macro: CharacterMacro, character: CharacterTemplate, parameters: Record<string, string>, mode: SessionDiceRollMode,
  diceEnabled: boolean, random: (sides: number) => number, criticalSettings?: CriticalDamageSettings): Pick<SessionActionRollResult, "sourceType" | "title" | "subtitle" | "description" | "instances" | "critical" | "details"> {
  const steps = compileStructuredMacro(macro, character), values = macroInitialValues(macro, character, parameters, steps)
  const instances: SessionActionInstanceResult[] = [], details: string[] = [], budget = { remaining: 1000 }
  let critical = false
  function finish(result: Pick<SessionActionRollResult, "sourceType" | "title" | "subtitle" | "description" | "instances" | "critical" | "details">) {
    if (new TextEncoder().encode(JSON.stringify(result)).length > 45000) throw Error("O cartão é grande demais. Reduza os textos ou o número de etapas publicadas.")
    return result
  }
  // Physical-dice mode never invents results for downstream references.
  if (!diceEnabled && steps.some(step => step.expression?.hasDice)) {
    for (const step of steps.filter(step => !step.row.hidden)) instances.push({ label: step.row.label || step.key, display: step.row.expression + (step.row.when ? `\nQuando: ${step.row.when}` : "") })
    return finish({ sourceType: "macro", title: macro.name, subtitle: "Macro · dados físicos", description: macro.description || undefined, instances, critical: false })
  }
  for (const step of steps) {
    const { row, key, kind } = step
    try {
      if (!macroCondition(step.when, values, true)) {
        values.set(`${key}.executed`, false)
        step.captures.forEach(c => values.set(`${c.name}.executed`, false))
        continue
      }
      const instance: SessionActionInstanceResult = { label: row.label || key }
      if (step.template) {
        const value = macroTemplate(step.template, values)
        if (value.length > 4000) throw Error("O texto calculado é grande demais.")
        values.set(key, value); values.set(`${key}.value`, value); values.set(`${key}.executed`, true)
        instance.display = value
      } else if (step.expression) {
        const isCritical = macroCondition(step.criticalWhen, values, false)
        const result = evaluateMacroExpression(step.expression, values, { random: diceEnabled ? random : undefined, mode: kind === "damage" ? "normal" : mode, budget })
        if (kind === "value") {
          values.set(key, result.value); values.set(`${key}.value`, result.value); values.set(`${key}.executed`, true)
          instance.display = String(result.value)
        } else {
          if (typeof result.value !== "number") throw Error("Uma rolagem precisa produzir um número.")
          const diceTotal = result.groups.reduce((sum, group) => sum + (group.kept ?? group.rolls.reduce((a, b) => a + b, 0)), 0)
          let total = result.value, groups = result.groups, modifier = total - diceTotal
          if (kind === "attack") {
            if (!(groups.length === 1 && groups[0].sides === 20 && (groups[0].quantity === 1 || groups[0].kept !== undefined))) throw Error("Use um único d20 no tipo Ataque; use Rolagem para outras expressões.")
            const natural = groups[0].kept ?? groups[0].rolls[0]
            instance.attack = { total, groups, modifier, natural, mode: groups[0].mode ?? "normal" }
          } else if (kind === "damage") {
            if (isCritical) {
              // Explicit opt-in. Evaluate the chosen base expression once, then
              // apply the campaign rule before exposing its total to later steps.
              if (groups.some(group => group.kept !== undefined)) throw Error("A regra de dano crítico exige dados sem vantagem.")
              for (const group of groups) {
                if ((budget.remaining -= group.quantity) < 0) throw Error("A macro excedeu o limite de dados.")
                group.rolls.push(...Array.from({ length: group.quantity }, () => random(group.sides)))
                group.quantity *= 2
              }
              total = groups.flatMap(g => g.rolls).reduce((a, b) => a + b, modifier)
            }
            const damage = { total, groups, modifier, critical: isCritical, label: row.label }
            const output = { damages: [damage], details: [] as string[] }
            applyCriticalDamageRule(output, criticalSettings, sides => { if (--budget.remaining < 0) throw Error("A macro excedeu o limite de dados."); return random(sides) })
            total = damage.total; groups = damage.groups; modifier = damage.modifier
            details.push(...output.details)
            instance.damages = [damage]
            critical ||= isCritical
          } else instance.primary = { kind: "generic", label: row.label, total, groups, modifier, mode: groups.find(g => g.mode)?.mode ?? mode, natural: groups.length === 1 && groups[0].sides === 20 && (groups[0].quantity === 1 || groups[0].kept !== undefined) ? groups[0].kept ?? groups[0].rolls[0] : undefined, expression: row.expression }
          captureRoll(values, key, total, groups, modifier)
        }
      }
      for (const capture of step.captures) {
        const value = evaluateMacroExpression(capture.expression, values).value
        values.set(capture.name, value); values.set(`${capture.name}.value`, value); values.set(`${capture.name}.executed`, true)
      }
      if (!row.hidden) instances.push(instance)
    } catch (error) { throw Error(`${row.label || key}: ${error instanceof Error ? error.message : String(error)}`) }
  }
  return finish({ sourceType: "macro", title: macro.name, subtitle: "Macro estruturada", description: macro.description || undefined, instances, critical, details: details.length ? details : undefined })
}
