import { isPublicTableResult, publicTableAnnouncement } from "../../../../web/src/shared/campaign/preparationPublicRoll"
import { broadcastRollResult } from "./rollAdjustment"
import type { SessionConnection } from "./protocol"

export async function publishPublicTableRoll(
  request: Request, connection: SessionConnection, storage: DurableObjectStorage, sockets: WebSocket[],
): Promise<Response> {
  if (connection.role !== "MASTER") return Response.json({ error: "Somente o mestre pode publicar tabelas." }, { status: 403 })
  const raw = await request.text()
  if (raw.length > 100000) return Response.json({ error: "Resultado muito grande." }, { status: 413 })
  let body: { requestId?: unknown; result?: unknown }
  try { body = JSON.parse(raw) } catch { return Response.json({ error: "JSON inválido." }, { status: 400 }) }
  if (!body || typeof body.requestId !== "string" || !/^[\w-]{1,64}$/.test(body.requestId) || !isPublicTableResult(body.result)) {
    return Response.json({ error: "Resultado de tabela inválido." }, { status: 400 })
  }
  const result = publicTableAnnouncement(body.result, connection, body.requestId)
  // A repeated delivery must not create another log entry or replace its result.
  if (!await storage.get(`adjustable-roll:${result.id}`)) {
    await broadcastRollResult(storage, sockets, { type: "session.action.result", result })
  }
  return Response.json({ published: true })
}
