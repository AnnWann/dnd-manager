import type { PreparationTable, PreparationTableRow, TableRollResult } from "./preparation.js"

export type WorldCell = { rowId: string; q: number; r: number }
export type WorldRule = {
 id: string
 label: string
 locationId: string | null
 tableId: string
 interval: number
 onEntry: boolean
 event: string
 shared: boolean
 mode: "table" | "hive"
 cells: WorldCell[]
}
export type WorldValue = { ruleId: string; label: string; minute: number | null; result: TableRollResult }
export type WorldState = {
 locationId: string | null
 rules: WorldRule[]
 values: WorldValue[]
 history: WorldValue[]
}

export const worldSlot = (label: string) => label.trim().toLocaleLowerCase("pt-BR")
export function effectiveWorldRules(rules: WorldRule[], locationId: string | null) {
 const bySlot = new Map<string, WorldRule>()
 for (const rule of rules) {
   if (rule.locationId === null) bySlot.set(worldSlot(rule.label), rule)
 }
 for (const rule of rules) {
   if (locationId !== null && rule.locationId === locationId) bySlot.set(worldSlot(rule.label), rule)
 }
 return [...bySlot.values()]
}

export function worldNeighbors(table: PreparationTable, cells: WorldCell[], previous?: WorldValue): PreparationTableRow[] {
 const current = previous && table.rows.find(row =>
   row.id === previous.result.rowId || worldSlot(row.title) === worldSlot(previous.result.title))
 const origin = cells.find(cell => cell.rowId === current?.id)
 if (!origin) return table.rows
 const eligible = new Set(cells.filter(cell => {
   const q = cell.q - origin.q, r = cell.r - origin.r
   return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= 1
 }).map(cell => cell.rowId))
 return table.rows.filter(row => eligible.has(row.id))
}

export function defaultWorldCells(table: PreparationTable): WorldCell[] {
 const width = Math.ceil(Math.sqrt(table.rows.length))
 return table.rows.map((row, index) => ({ rowId: row.id, q: index % width, r: Math.floor(index / width) }))
}
