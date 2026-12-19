import {ApiError} from "./api.js"
import {requirePreparationAccess} from "./preparation.js"
import {isValidSessionConnectionSecret, signSessionConnectionToken} from "../src/shared/session-runtime/sessionConnectionToken.js"
import {parseSessionReadQuery, type SessionReadResult} from "../src/shared/campaign/sessionRead.js"

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value))

function destination(campaignId: string) {
  const configured = process.env.SESSION_SERVER_URL?.trim() || process.env.VITE_SESSION_SERVER_URL?.trim()
  const secret = process.env.SESSION_CONNECTION_SECRET?.trim()
  if (!configured || !isValidSessionConnectionSecret(secret)) throw new ApiError(503, "SESSION_READ_NOT_CONFIGURED", "A consulta precisa da conexão com o Session Server.")
  let url: URL
  try {url = new URL(configured)} catch {throw new ApiError(503, "SESSION_READ_NOT_CONFIGURED", "Endereço do Session Server inválido.")}
  if (url.protocol === "wss:") url.protocol = "https:"
  if (url.protocol === "ws:") url.protocol = "http:"
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new ApiError(503, "SESSION_READ_NOT_CONFIGURED", "Endereço do Session Server inválido.")
  url.pathname = `/session/${encodeURIComponent(campaignId)}/read`
  url.search = ""
  url.hash = ""
  return {url, secret}
}

function spellIndexes(root: unknown): Set<string> {
  const indexes = new Set<string>()
  function visit(value: unknown) {
    if (Array.isArray(value)) {value.forEach(visit); return}
    if (!record(value)) return
    for (const [key, child] of Object.entries(value)) {
      if (key === "spellIndex" && typeof child === "string") indexes.add(child)
      if (key === "spells" && record(child) && typeof child.id === "string") indexes.add(child.id)
      if (key === "grantedSpells" && Array.isArray(child)) child.forEach(grant => {if (record(grant) && typeof grant.index === "string") indexes.add(grant.index)})
      visit(child)
    }
  }
  visit(root)
  return indexes
}

async function resolveSpells(result: SessionReadResult) {
  if (result.tool !== "get_character_sheet" && result.tool !== "get_companions") return
  const indexes = spellIndexes(result.data.character ?? result.data.companions)
  const custom = Array.isArray(result.data.spellDefinitions) ? result.data.spellDefinitions.filter(record) : []
  const byIndex = new Map(custom.filter(spell => typeof spell.index === "string").map(spell => [spell.index as string, spell]))
  if ([...indexes].some(index => !byIndex.has(index))) {
    const {default: catalogue} = await import("../src/data/spells.v1.json", {with: {type: "json"}})
    for (const raw of catalogue.spells as unknown[]) {
      if (!record(raw) || typeof raw.index !== "string" || !indexes.has(raw.index) || byIndex.has(raw.index)) continue
      const {source: _source, ...spell} = raw
      byIndex.set(raw.index, spell)
    }
  }
  result.data.spellDefinitions = [...indexes].flatMap(index => byIndex.has(index) ? [byIndex.get(index)!] : [])
  result.data.unresolvedSpellIndexes = [...indexes].filter(index => !byIndex.has(index))
}

/** Agent authentication happens in MCP; campaign master access is rechecked for every live read. */
export async function readPreparationSession(campaignId: string, userId: string, tool: unknown, args: unknown): Promise<SessionReadResult> {
  await requirePreparationAccess(campaignId, userId)
  if (!record(args) || Object.hasOwn(args, "tool")) throw new ApiError(400, "INVALID_SESSION_READ", "Parâmetros de consulta inválidos.")
  const query = parseSessionReadQuery({...args, tool})
  if (!query) throw new ApiError(400, "INVALID_SESSION_READ", "Parâmetros de consulta inválidos.")
  const {url, secret} = destination(campaignId)
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value))
  const issuedAt = Date.now()
  const token = await signSessionConnectionToken({
    v: 1, sessionId: campaignId, userId, role: "MASTER", clientId: `mcp-read:${crypto.randomUUID()}`,
    issuedAt, expiresAt: issuedAt + 60000, purpose: "mcp-read", canReadAnyCharacter: true, canWriteAnyCharacter: false,
  }, secret)
  let response: Response
  try {response = await fetch(url, {method: "GET", headers: {Authorization: `Bearer ${token}`}, cache: "no-store", signal: AbortSignal.timeout(10000)})}
  catch {throw new ApiError(502, "SESSION_READ_UNAVAILABLE", "O Session Server não respondeu. Nenhum cadastro antigo foi usado como estado atual.")}
  let body: unknown
  try {body = await response.json()} catch {body = null}
  if (!response.ok) {
    const error = record(body) && record(body.error) ? body.error : null
    if (error && [400, 404].includes(response.status) && typeof error.code === "string" && typeof error.message === "string") throw new ApiError(response.status, error.code, error.message)
    if (response.status === 404) throw new ApiError(503, "SESSION_READ_UPGRADE_REQUIRED", "Atualize o Session Server para habilitar as consultas MCP.")
    throw new ApiError(502, "SESSION_READ_UNAVAILABLE", "Não foi possível consultar o estado atual do Session Server.")
  }
  if (!record(body) || body.version !== 1 || body.source !== "session-server" || body.sessionId !== campaignId || body.tool !== query.tool
    || typeof body.readAt !== "string" || !Number.isFinite(Date.parse(body.readAt)) || !record(body.data)) {
    throw new ApiError(502, "INVALID_SESSION_READ_RESPONSE", "Resposta inválida do Session Server.")
  }
  const result = body as unknown as SessionReadResult
  await resolveSpells(result)
  return result
}
