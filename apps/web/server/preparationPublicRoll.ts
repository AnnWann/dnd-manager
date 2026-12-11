import { ApiError } from "./api.js"
import { isValidSessionConnectionSecret, signSessionConnectionToken } from "../src/shared/session-runtime/sessionConnectionToken.js"
import type { TableRollResult } from "../src/shared/campaign/preparation.js"

export function publicTableRollDestination(campaignId: string): URL {
  const configured = process.env.SESSION_SERVER_URL?.trim() || process.env.VITE_SESSION_SERVER_URL?.trim()
  const secret = process.env.SESSION_CONNECTION_SECRET?.trim()
  if (!configured || !isValidSessionConnectionSecret(secret)) {
    throw new ApiError(503, "PUBLIC_ROLL_NOT_CONFIGURED", "A rolagem pública precisa da conexão com o servidor da sessão.")
  }
  const url = new URL(configured)
  if (url.protocol === "wss:") url.protocol = "https:"
  if (url.protocol === "ws:") url.protocol = "http:"
  if (!["https:", "http:"].includes(url.protocol)) throw new ApiError(503, "PUBLIC_ROLL_NOT_CONFIGURED", "Endereço do servidor da sessão inválido.")
  url.pathname = `/session/${encodeURIComponent(campaignId)}/table-roll`
  url.search = ""
  url.hash = ""
  return url
}

export async function publishPreparationTableRoll(
  campaignId: string, userId: string, userName: string, requestId: string, result: TableRollResult,
): Promise<void> {
  const url = publicTableRollDestination(campaignId)
  const issuedAt = Date.now()
  const token = await signSessionConnectionToken({
    v: 1, sessionId: campaignId, userId, userName, role: "MASTER", clientId: `table-roll:${requestId}`,
    issuedAt, expiresAt: issuedAt + 60000,
  }, process.env.SESSION_CONNECTION_SECRET!.trim())
  url.searchParams.set("token", token)
  const response = await fetch(url, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId, result }), signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw new ApiError(502, "PUBLIC_ROLL_FAILED", "O servidor da sessão não confirmou a publicação.")
  const acknowledgement = await response.json() as { published?: boolean }
  if (acknowledgement.published !== true) throw new ApiError(502, "PUBLIC_ROLL_FAILED", "O servidor da sessão não confirmou a publicação.")
}
