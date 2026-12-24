import { compileMacroExpression, evaluateMacroExpression } from "@dnd-manager/game-core/macro-expression"
import { evaluateRestFormula, normalizeCampaignRestRules, resolveSpellRecoveryInterval, type CampaignRestRules } from "../rest/campaignRestRules.js"
import type { CompendiumCreature } from "../../models/creatures/CompendiumCreature"
import type { NewInitiativeEntry } from "../../models/initiative/Initiative"

export const WEAR_CATEGORIES = ["hp", "hitDice", "spellSlots", "limited", "longRest", "shortRest"] as const
export type WearCategory = typeof WEAR_CATEGORIES[number]
export type WearMode = "full" | "automatic" | "manual" | "preserve"
export type WearRule = { id: string; name: string; max: number | null; hp: number; resources: number }
export type WearModifier = { id: string; name: string; value: number }
export type CreatureWearSettings = {
  enabled: boolean
  formula: string
  conditions: WearRule[]
  modifiers: WearModifier[]
  categories: WearCategory[]
  mode: WearMode
  shared: boolean
  unique: boolean
  onToken: boolean
  onInitiative: boolean
  rounding: "down" | "nearest" | "up"
}
export type WearRequest = {
  mode?: WearMode
  condition?: string
  modifiers?: Record<string, number>
  manual?: number
  safe?: boolean
  shared?: boolean
  categories?: WearCategory[]
  excludeFeatures?: string[]
  hpPercent?: number
  resourcePercent?: number
}
export type WearResult = {
  condition: string
  roll?: number
  modifier: number
  total?: number
  modifiers: { name: string; value: number }[]
  hitDice?: { maximum: number; available: number }
  restProgress?: { interval: number; completed: number }
}

const defaults: CreatureWearSettings = {
  enabled: false, formula: "1d20", mode: "automatic", shared: false, unique: true,
  onToken: true, onInitiative: true, rounding: "down",
  categories: ["hp", "hitDice", "spellSlots", "limited", "longRest"],
  conditions: [
    { id: "exhausted", name: "Esgotado", max: 1, hp: 50, resources: 0 },
    { id: "heavy", name: "Muito desgastado", max: 5, hp: 75, resources: 25 },
    { id: "worn", name: "Desgastado", max: 10, hp: 90, resources: 50 },
    { id: "partial", name: "Parcialmente recuperado", max: 15, hp: 100, resources: 75 },
    { id: "rested", name: "Descansado", max: 19, hp: 100, resources: 100 },
    { id: "full", name: "Plenamente recuperado", max: null, hp: 100, resources: 100 },
  ],
  modifiers: [
    { id: "territory", name: "Território habitual", value: 3 },
    { id: "supplies", name: "Acesso regular a suprimentos", value: 2 },
    { id: "ready", name: "Estava aguardando um confronto", value: 2 },
    { id: "travel", name: "Viagem prolongada", value: -2 },
    { id: "combat", name: "Combate recente", value: -4 },
    { id: "shortage", name: "Suprimentos insuficientes", value: -3 },
    { id: "weather", name: "Condições climáticas adversas", value: -2 },
    { id: "pursuit", name: "Sendo perseguido (por dia)", value: -2 },
    { id: "missed", name: "Não realizou o último descanso longo", value: -5 },
    { id: "flee", name: "Fugindo de outro inimigo", value: -3 },
  ],
}

function bounded(value: unknown, min: number, max: number, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.trunc(value))) : fallback
}

export function validateWearFormula(formula: string): string | undefined {
  try {
    const compiled = compileMacroExpression(formula, true)
    if (compiled.references.length || typeof evaluateMacroExpression(compiled, new Map(), { random: () => 1 }).value !== "number") {
      return "Use uma expressão numérica de dados sem variáveis."
    }
  } catch (error) {
    return error instanceof Error ? error.message : "Fórmula inválida."
  }
}

export function normalizeCreatureWear(value: unknown): CreatureWearSettings {
  const raw = value as Partial<CreatureWearSettings> | null | undefined
  const conditions = Array.isArray(raw?.conditions) ? raw.conditions.slice(0, 20).flatMap(row => {
    if (typeof row?.id !== "string" || typeof row.name !== "string") return []
    return [{ id: row.id.slice(0, 80), name: row.name.slice(0, 80), max: row.max === null ? null : bounded(row.max, -10000, 10000), hp: bounded(row.hp, 0, 100), resources: bounded(row.resources, 0, 100) }]
  }) : []
  const ordered = conditions.filter(row => row.max !== null).sort((a, b) => a.max! - b.max!)
  const terminal = conditions.find(row => row.max === null)
  return {
    ...defaults,
    enabled: raw?.enabled === true,
    formula: typeof raw?.formula === "string" ? raw.formula.slice(0, 240) : defaults.formula,
    mode: raw?.mode === "full" || raw?.mode === "manual" || raw?.mode === "preserve" ? raw.mode : "automatic",
    conditions: terminal ? [...ordered, terminal] : structuredClone(defaults.conditions),
    modifiers: Array.isArray(raw?.modifiers) ? raw.modifiers.slice(0, 30).flatMap(row =>
      typeof row?.id === "string" && typeof row.name === "string"
        ? [{ id: row.id.slice(0, 80), name: row.name.slice(0, 80), value: bounded(row.value, -100, 100) }] : [],
    ) : structuredClone(defaults.modifiers),
    categories: Array.isArray(raw?.categories) ? WEAR_CATEGORIES.filter(category => raw.categories!.includes(category)) : [...defaults.categories],
    shared: raw?.shared === true,
    unique: raw?.unique !== false,
    onToken: raw?.onToken !== false,
    onInitiative: raw?.onInitiative !== false,
    rounding: raw?.rounding === "nearest" || raw?.rounding === "up" ? raw.rounding : "down",
  }
}

export function determineWear(settings: CreatureWearSettings, request: WearRequest = {}, roll?: number, random = (sides: number) => 1 + Math.floor(Math.random() * sides)) {
  const mode = request.safe ? "full" : request.mode ?? settings.mode
  if (mode === "full" || mode === "preserve") {
    return { rule: { name: "Recursos completos", hp: 100, resources: 100 }, result: { condition: "Recursos completos", modifier: 0, modifiers: [] } as WearResult }
  }
  if (mode === "manual") {
    const selected = settings.conditions.find(row => row.id === request.condition) ?? settings.conditions.at(-1)!
    const rule = { ...selected, hp: request.hpPercent ?? selected.hp, resources: request.resourcePercent ?? selected.resources }
    return { rule, result: { condition: rule.name, modifier: 0, modifiers: [] } as WearResult }
  }
  const manual = bounded(request.manual, -1000, 1000)
  const modifiers = settings.modifiers.flatMap(row => {
    const value = row.value * bounded(request.modifiers?.[row.id], 0, 100)
    return value ? [{ name: row.name, value }] : []
  })
  if (manual) modifiers.push({ name: "Modificador manual", value: manual })
  const modifier = modifiers.reduce((sum, item) => sum + item.value, 0)
  const natural = roll ?? Number(evaluateMacroExpression(compileMacroExpression(settings.formula, true), new Map(), { random }).value)
  const total = natural + modifier
  const rule = settings.conditions.find(row => row.max === null || total <= row.max)!
  return { rule, result: { condition: rule.name, roll: natural, modifier, total, modifiers } }
}

export function applyCreatureWear(
  entry: NewInitiativeEntry,
  creature: CompendiumCreature,
  settings: CreatureWearSettings,
  request: WearRequest = {},
  sharedRoll?: number,
  random?: (sides: number) => number,
): WearResult {
  const { rule, result } = determineWear(settings, request, sharedRoll, random)
  const round = settings.rounding === "nearest" ? Math.round : settings.rounding === "up" ? Math.ceil : Math.floor
  const restoresAll = request.safe || (request.mode ?? settings.mode) === "full"
  const categories = new Set(restoresAll ? WEAR_CATEGORIES : settings.categories.filter(category => !request.categories || request.categories.includes(category)))
  if (categories.has("hp") && entry.maxHp && entry.maxHp > 0) {
    entry.currentHp = Math.max(1, round(entry.maxHp * rule.hp / 100))
  }
  const hitDice = Number(/^(\d+)d/.exec(creature.hitDice ?? "")?.[1] ?? 0)
  if (hitDice && categories.has("hitDice")) {
    result.hitDice = { maximum: hitDice, available: round(hitDice * rule.resources / 100) }
  }
  const spellcasting = creature.spellcasting
  if (spellcasting) {
    const resources = entry.creatureSpellResources ??= { slots: {}, perDay: {} }
    let points = Math.floor(Object.entries(spellcasting.slots).reduce(
      (sum, [circle, maximum]) => sum + Number(circle) * (maximum ?? 0), 0,
    ) * rule.resources / 100)
    for (let circle = 1; circle <= 9; circle++) {
      const key = circle as keyof typeof resources.slots
      const max = spellcasting.slots[key] ?? 0
      if (!max) continue
      const current = categories.has("spellSlots") ? Math.min(max, Math.floor(points / circle)) : max
      points -= current * circle
      resources.slots[key] = { max, current }
    }
    for (const spell of spellcasting.spells) {
      if (spell.usage.type !== "perDay") continue
      const max = spell.usage.uses
      resources.perDay[spell.spellIndex] = { max, used: categories.has("limited") ? max - round(max * rule.resources / 100) : 0 }
    }
  }
  for (const feature of [...creature.traits, ...creature.actions, ...creature.bonusActions, ...creature.reactions, ...creature.legendaryActions]) {
    if (!feature.usage) continue
    const { max, reset } = feature.usage
    const category = reset === "shortRest" ? "shortRest" : reset === "longRest" ? "longRest" : "limited"
    const affects = categories.has(category) && (restoresAll || !request.excludeFeatures?.includes(feature.id))
    ;(entry.creatureFeatureResources ??= {})[feature.id] = { max, used: affects ? max - round(max * rule.resources / 100) : 0 }
  }
  return result
}

export function normalizeWearRequest(value: unknown): WearRequest {
  const raw = value as WearRequest | undefined
  return {
    mode: ["full", "automatic", "manual", "preserve"].includes(raw?.mode ?? "") ? raw?.mode : undefined,
    condition: typeof raw?.condition === "string" ? raw.condition.slice(0, 80) : undefined,
    manual: bounded(raw?.manual, -1000, 1000),
    safe: raw?.safe === true,
    shared: typeof raw?.shared === "boolean" ? raw.shared : undefined,
    modifiers: raw?.modifiers && typeof raw.modifiers === "object"
      ? Object.fromEntries(Object.entries(raw.modifiers).slice(0, 30).map(([key, count]) => [key, bounded(count, 0, 100)])) : undefined,
    categories: Array.isArray(raw?.categories) ? WEAR_CATEGORIES.filter(category => raw.categories!.includes(category)) : undefined,
    hpPercent: typeof raw?.hpPercent === "number" ? bounded(raw.hpPercent, 0, 100) : undefined,
    resourcePercent: typeof raw?.resourcePercent === "number" ? bounded(raw.resourcePercent, 0, 100) : undefined,
    excludeFeatures: Array.isArray(raw?.excludeFeatures) ? raw.excludeFeatures.filter(id => typeof id === "string").slice(0, 100) : undefined,
  }
}

/** Advance recorded resources through a completed rest without re-estimating condition. */
export function restRecordedCreature(
  entry: NewInitiativeEntry,
  creature: CompendiumCreature,
  configured: CampaignRestRules | undefined,
): NewInitiativeEntry {
  const next = structuredClone(entry)
  const rules = normalizeCampaignRestRules(configured)
  if (next.maxHp !== undefined) next.currentHp = next.maxHp
  next.temporaryHp = 0
  if (next.wear?.hitDice) {
    const pool = next.wear.hitDice
    const missing = pool.maximum - pool.available
    const base = rules.hitDice === "all" ? missing
      : rules.hitDice === "half" ? Math.max(1, Math.floor(pool.maximum / 2)) : 0
    const recovered = evaluateRestFormula(rules.formulas?.hitDice, {
      maximum: pool.maximum, missing, fraction: 1, level: creature.spellcasting?.casterLevel ?? 0,
    }, base)
    pool.available += Math.min(missing, Math.max(0, Math.floor(recovered)))
  }
  const spell = next.creatureSpellResources
  if (spell) {
    const level = creature.spellcasting?.casterLevel ?? 0
    const interval = resolveSpellRecoveryInterval(rules, level)
    const prior = next.wear?.restProgress?.interval === interval ? next.wear.restProgress.completed : 0
    const slots = Object.entries(spell.slots).flatMap(([circle, slot]) =>
      slot ? [{ circle: Number(circle), slot }] : [],
    ).sort((a, b) => a.circle - b.circle)
    const hasSpentSlots = slots.some(({ slot }) => slot.max > slot.current)
    const completed = hasSpentSlots ? prior + 1 : 0
    if (next.wear) next.wear.restProgress = { interval, completed: completed >= interval ? 0 : completed }
    if (completed >= interval) {
      let budget = Math.floor(slots.reduce((sum, { circle, slot }) => sum + circle * (slot.max - slot.current), 0) * (rules.spellSlotBudgetPercent ?? 75) / 100)
      for (const { circle, slot } of slots) {
        const missing = slot.max - slot.current
        const fallback = rules.spellSlots === "all" ? missing : rules.spellSlots === "half" ? Math.ceil(missing / 2) : 0
        const recovered = rules.spellSlots === "levelBudget"
          ? Math.min(missing, Math.floor(budget / circle))
          : Math.min(missing, Math.max(0, Math.floor(evaluateRestFormula(rules.formulas?.spellSlots, {
              maximum: slot.max, missing, fraction: 1, circle, level,
            }, fallback))))
        slot.current += recovered
        budget -= circle * recovered
      }
    }
    for (const use of Object.values(spell.perDay)) use.used = 0
  }
  for (const feature of [...creature.traits, ...creature.actions, ...creature.bonusActions, ...creature.reactions, ...creature.legendaryActions]) {
    const resource = next.creatureFeatureResources?.[feature.id]
    if (resource && feature.usage?.reset !== "manual") resource.used = 0
  }
  return next
}


/** Exact preview for a single uniform die with an optional fixed offset. */
export function previewWearDistribution(settings: CreatureWearSettings, request: WearRequest) {
  const mode = request.safe ? "full" : request.mode ?? settings.mode
  if (mode !== "automatic") {
    const { rule } = determineWear(settings, request)
    return [{ name: rule.name, hp: rule.hp, resources: rule.resources, probability: 1 }]
  }
  const match = /^1?d(\d{1,4})([+-]\d{1,6})?$/i.exec(settings.formula.replace(/\s+/g, ""))
  const sides = Number(match?.[1])
  if (!match || sides < 2 || sides > 1000) return undefined
  const offset = Number(match[2] ?? 0)
  const counts = new Map<string, { name: string; hp: number; resources: number; probability: number }>()
  for (let face = 1; face <= sides; face++) {
    const { rule } = determineWear(settings, request, face + offset)
    const prior = counts.get(rule.name)
    counts.set(rule.name, { name: rule.name, hp: rule.hp, resources: rule.resources, probability: (prior?.probability ?? 0) + 1 / sides })
  }
  return [...counts.values()]
}
