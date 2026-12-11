import type { SessionActionRollResult } from "../../../../../packages/session-protocol/src/diceRoll"
import type { TableRollResult } from "./preparation"

/** Only the selected outcome is public; private links and other table rows stay private. */
export function publicTableAnnouncement(
  result: TableRollResult,
  actor: { userId: string; userName?: string },
  requestId: string,
): SessionActionRollResult {
  const descriptions: string[] = []
  let current: TableRollResult | undefined = result
  while (current) {
    descriptions.push([
      current === result ? current.title : `${current.tableTitle} · ${current.roll}/${current.totalWeight} — ${current.title}`,
      current.body,
    ].filter(Boolean).join("\n"))
    current = current.nested
  }
  return {
    id: `preparation-table:${actor.userId}:${requestId}`,
    requestId, actorId: actor.userId, characterId: "", sourceName: actor.userName || "Mestre",
    sourceType: "announcement", title: result.tableTitle, subtitle: "Tabela · rolagem pública",
    description: descriptions.join("\n\n"), visibility: "public", critical: false,
    primary: {
      kind: "generic", label: "Resultado", mode: "normal", modifier: 0,
      groups: [{ quantity: 1, sides: result.totalWeight, rolls: [result.roll] }],
      total: result.roll, expression: `1d${result.totalWeight}`,
    },
    createdAt: new Date().toISOString(),
  }
}

/** Bound the trusted-server payload as well, before recording/broadcasting it. */
export function isPublicTableResult(value: unknown, depth = 0): value is TableRollResult {
  if (!value || typeof value !== "object" || depth >= 8) return false
  const row = value as Record<string, unknown>
  const text = (key: string, max: number) => typeof row[key] === "string" && (row[key] as string).length <= max
  return text("tableId", 256) && text("tableTitle", 200) && text("rowId", 256)
    && text("title", 200) && text("body", 10000)
    && Number.isSafeInteger(row.roll) && Number.isSafeInteger(row.totalWeight)
    && Number(row.roll) >= 1 && Number(row.roll) <= Number(row.totalWeight) && Number(row.totalWeight) <= 2000000
    && (row.nested === undefined || isPublicTableResult(row.nested, depth + 1))
}
