import type { Prisma } from "../generated/prisma/client.js"
import type { CalendarEvent } from "../src/shared/campaign/preparationCalendar.js"
import { ApiError } from "./api.js"
import { rollPreparationTableInTransaction } from "./preparation.js"
import { parsePreparationInput, type PreparationTable } from "../src/shared/campaign/preparation.js"
import {
 defaultWorldCells, effectiveWorldRules, worldNeighbors, worldSlot,
 type WorldRule, type WorldState, type WorldValue,
} from "../src/shared/campaign/preparationWorld.js"

const blank: WorldState = { locationId: null, rules: [], values: [], history: [] }
export const worldData = (value: unknown): WorldState => value ? value as WorldState : structuredClone(blank)

export async function worldTable(tx: Prisma.TransactionClient, campaignId: string, id: string) {
 const entry = await tx.campaignPreparationEntry.findFirst({ where: { campaignId, id, kind: "table", archived: false } })
 return entry && parsePreparationInput(entry)?.data.table
}

export function parseWorldRule(input: Record<string, unknown>, table: PreparationTable): WorldRule {
 const { id, label, locationId, tableId, interval, onEntry, event, shared, mode } = input
 if (typeof id !== "string" || !id || id.length > 100 || typeof label !== "string" || !label.trim() || label.length > 80 ||
     (locationId !== null && typeof locationId !== "string") || typeof tableId !== "string" ||
     typeof interval !== "number" || !Number.isSafeInteger(interval) || interval < 0 || interval > 5256000 ||
     typeof onEntry !== "boolean" || typeof event !== "string" || event.length > 80 ||
     typeof shared !== "boolean" || (mode !== "table" && mode !== "hive")) {
   throw new ApiError(400, "INVALID_WORLD_RULE", "Preencha os dados da regra.")
 }
 const cells = defaultWorldCells(table)
 if (mode === "hive" && Array.isArray(input.cells)) {
   const positions = new Set<string>()
   const seen = new Set<string>()
   for (const cell of input.cells) {
     const target = cells.find(value => value.rowId === cell?.rowId)
     if (!target || seen.has(target.rowId) || !Number.isInteger(cell.q) || !Number.isInteger(cell.r) || Math.abs(cell.q) > 99 || Math.abs(cell.r) > 99) {
       throw new ApiError(400, "INVALID_HIVE", "Use coordenadas inteiras válidas para cada célula.")
     }
     seen.add(target.rowId)
     target.q = cell.q
     target.r = cell.r
   }
   for (const cell of cells) {
     const key = cell.q + ":" + cell.r
     if (positions.has(key)) throw new ApiError(400, "INVALID_HIVE", "Cada resultado precisa ocupar um hexágono diferente.")
     positions.add(key)
   }
 }
 return { id, label: label.trim(), locationId, tableId, interval, onEntry, event: event.trim(), shared, mode, cells: mode === "hive" ? cells : [] }
}

export async function rollWorldRule(tx: Prisma.TransactionClient, campaignId: string, state: WorldState, rule: WorldRule, minute: number | null, forceRow?: string) {
 const previous = state.values.find(value => worldSlot(value.label) === worldSlot(rule.label))
 const table = rule.mode === "hive" || forceRow ? await worldTable(tx, campaignId, rule.tableId) : null
 if ((rule.mode === "hive" || forceRow) && !table) throw new ApiError(409, "WORLD_TABLE_MISSING", "A tabela da regra está indisponível.")
 let eligible: Set<string> | undefined
 if (table && forceRow) eligible = new Set([forceRow])
 else if (table && rule.mode === "hive") eligible = new Set(worldNeighbors(table, rule.cells, previous).map(row => row.id))
 const result = await rollPreparationTableInTransaction(tx, campaignId, rule.tableId, eligible)
 const value: WorldValue = { ruleId: rule.id, label: rule.label, minute, result }
 state.values = [value, ...state.values.filter(item => worldSlot(item.label) !== worldSlot(rule.label))]
 state.history = [value, ...state.history].slice(0, 20)
 return value
}

export async function writeWorld(tx: Prisma.TransactionClient, campaignId: string, revision: number, state: WorldState) {
 const updated = await tx.campaignPreparationWorld.updateMany({
   where: { campaignId, revision }, data: { state, revision: { increment: 1 } },
 })
 if (!updated.count) throw new ApiError(409, "WORLD_CONFLICT", "O estado mudou. Atualize e tente novamente.")
}

export async function advanceWorldTime(tx: Prisma.TransactionClient, campaignId: string, calendarId: string, before: number, after: number, crossed: CalendarEvent[]) {
 const clock = await tx.campaignPreparationClock.findUnique({ where: { campaignId }, select: { calendarId: true } })
 if (clock?.calendarId !== calendarId) return []
 const stored = await tx.campaignPreparationWorld.findUnique({ where: { campaignId } })
 if (!stored) return []
 const state = worldData(stored.state)
 const due: Array<{ minute: number; rule: WorldRule }> = []
 for (const rule of effectiveWorldRules(state.rules, state.locationId)) {
   const events = new Set(crossed.filter(event => rule.event && worldSlot(event.title) === worldSlot(rule.event)).map(event => event.minute))
   if (rule.interval) {
     for (let minute = (Math.floor(before / rule.interval) + 1) * rule.interval; minute <= after; minute += rule.interval) {
       events.add(minute)
       if (events.size + due.length > 120) break
     }
   }
   if (events.size + due.length > 120) throw new ApiError(400, "WORLD_TIME_LIMIT", "O avanço geraria mais de 120 rolagens. Avance o calendário em intervalos menores.")
   for (const minute of events) due.push({ minute, rule })
 }
 if (!due.length) return []
 due.sort((a,b) => a.minute - b.minute)
 const history: WorldValue[] = []
 for (const { rule, minute } of due) history.push(await rollWorldRule(tx, campaignId, state, rule, minute))
 await writeWorld(tx, campaignId, stored.revision, state)
 return history
}

export function playerWorld(state: WorldState) {
 const active = effectiveWorldRules(state.rules, state.locationId)
 return active.flatMap(rule => {
   const value = state.values.find(entry => worldSlot(entry.label) === worldSlot(rule.label))
   return rule.shared && value && state.rules.some(source => source.id === value.ruleId && source.shared)
     ? [{ label: rule.label, title: value.result.title }] : []
 })
}
