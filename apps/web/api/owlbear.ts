import { parsePreparationInput } from "../src/shared/campaign/preparation.js"
import type { RunProgress, RunSnapshot } from "../src/shared/campaign/preparationRuns.js"
import { signOwlbearRoomBinding, verifyOwlbearRoomBinding } from "../server/owlbearRoomBinding.js"
import { GET as getOfficialSpellPage } from "./compendium/spells.js"
import { createHmac, timingSafeEqual } from "node:crypto"
import { auth } from "../server/auth.js"
import { prisma } from "../server/prisma.js"
import { CampaignSpellApprovalStatus, HomebrewSpellStatus, CampaignMemberStatus, CampaignRole } from "../generated/prisma/client.js"
import { canReadAnyCharacter, canWriteAnyCharacter, normalizeCampaignCapabilityOverrides } from "../src/shared/campaign/campaignRoles.js"
import { isValidSessionConnectionSecret, signSessionConnectionToken } from "../src/shared/session-runtime/sessionConnectionToken.js"

const ALLOWED_EXTENSION_ORIGINS = new Set(["https://dnd-manager-owlbear-annwanns-projects.vercel.app", "https://dnd-manager-seven.vercel.app"])
const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60
const SECRET = process.env.BETTER_AUTH_SECRET
type Grant = { userId: string; sessionId: string; expires: number; scope: "owlbear:characters" }
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } })
const cors = (origin: string | null): Record<string, string> =>
  Boolean(origin && ALLOWED_EXTENSION_ORIGINS.has(origin))
    ? { "Access-Control-Allow-Origin": origin!, "Access-Control-Allow-Methods": "GET, PATCH, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", Vary: "Origin" }
    : { Vary: "Origin" }
const sign = (payload: string): string => {
  if (!SECRET) throw new Error("BETTER_AUTH_SECRET ausente")
  return createHmac("sha256", SECRET).update("owlbear-characters-v1." + payload).digest("base64url")
}
const createGrant = (grant: Grant) => {
  const payload = Buffer.from(JSON.stringify(grant)).toString("base64url")
  return payload + "." + sign(payload)
}
async function validateGrant(request: Request): Promise<Grant | null> {
  const value = request.headers.get("Authorization")?.match(/^Bearer ([\w-]+\.[\w-]+)$/)?.[1]
  if (!value) return null
  const [payload, mac] = value.split(".")
  if (!payload || !mac || !SECRET) return null
  const expected = sign(payload)
  const first = Buffer.from(expected), second = Buffer.from(mac)
  if (first.length !== second.length || !timingSafeEqual(first, second)) return null
  try {
    const grant = JSON.parse(Buffer.from(payload, "base64url").toString()) as Grant
    if (grant.scope !== "owlbear:characters" || !grant.userId || !grant.sessionId ||
        !Number.isFinite(grant.expires) || grant.expires <= Date.now()) return null
    const session = await prisma.session.findUnique({ where: { id: grant.sessionId }, select: { userId: true, expiresAt: true } })
    if (session?.userId !== grant.userId || session.expiresAt.getTime() <= Date.now()) return null
    return grant
  } catch { return null }
}
export function OPTIONS(request: Request): Response {
  const origin = request.headers.get("Origin")
  return new Response(null, { status: Boolean(origin && ALLOWED_EXTENSION_ORIGINS.has(origin)) ? 204 : 403, headers: cors(origin) })
}
export async function POST(request: Request): Promise<Response> {
  if (new URL(request.url).searchParams.get("op") !== "authorize") return json({ error: "Not found" }, 404)
  // This is a same-origin, first-party operation; never grant from the embedded extension.
  const origin = request.headers.get("Origin")
  const target = new URL(request.url).origin
  if (origin !== target || request.headers.get("Sec-Fetch-Site") === "cross-site") return json({ error: "Invalid origin" }, 403)
  const body = await request.json().catch(() => null) as { extensionOrigin?: string } | null
  if (!body?.extensionOrigin || !ALLOWED_EXTENSION_ORIGINS.has(body.extensionOrigin)) return json({ error: "Extension not allowed" }, 403)
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return json({ error: "Login required" }, 401)
  return json({ token: createGrant({ userId: session.user.id, sessionId: session.session.id, expires: Math.min(new Date(session.session.expiresAt).getTime(), Date.now() + TOKEN_TTL_SECONDS * 1000), scope: "owlbear:characters" }), expiresIn: TOKEN_TTL_SECONDS })
}
export async function GET(request: Request): Promise<Response> {
  const origin = request.headers.get("Origin"), headers = cors(origin)
  if (!origin || !ALLOWED_EXTENSION_ORIGINS.has(origin)) return json({ error: "Origin not allowed" }, 403, headers)
  const grant = await validateGrant(request)
  if (!grant) return json({ error: "Authorization required or expired" }, 401, headers)
  const url = new URL(request.url), op = url.searchParams.get("op")
  if (op === "refresh") {
    const session = await prisma.session.findUnique({ where: { id: grant.sessionId }, select: { expiresAt: true } })
    if (!session) return json({ error: "Authorization expired" }, 401, headers)
    const expiresAt = Math.min(session.expiresAt.getTime(), Date.now() + TOKEN_TTL_SECONDS * 1000)
    return json({ token: createGrant({ ...grant, expires: expiresAt }), userId: grant.userId, expiresAt }, 200, headers)
  }
  if (op === "official-spells") {
    const indexes = (url.searchParams.get("indexes") ?? "").split(",").map(index => index.trim()).filter(Boolean)
    if (!indexes.length || indexes.length > 100 || indexes.some(index => index.length > 200)) {
      return json({ error: "Invalid spell indexes" }, 400, headers)
    }
    const query = new URL("/api/compendium/spells", url.origin)
    query.searchParams.set("indexes", indexes.join(","))
    query.searchParams.set("includeDetails", "true")
    query.searchParams.set("pageSize", "100")
    const response = await getOfficialSpellPage(new Request(query))
    return json(await response.json(), response.status, headers)
  }
  if (op === "prepared-encounters") {
    const roomId = url.searchParams.get("roomId") ?? ""
    let binding: unknown
    try { binding = JSON.parse(url.searchParams.get("binding") ?? "") } catch {}
    if (!SECRET || !verifyOwlbearRoomBinding(binding, roomId, SECRET)) {
      return json({ error: "Invalid room binding" }, 400, headers)
    }
    const campaignId = binding.sessionId
    const campaign = await prisma.campaign.findFirst({
      where: {
        id: campaignId,
        OR: [{ ownerId: grant.userId }, { members: { some: {
          userId: grant.userId, status: CampaignMemberStatus.ACTIVE, role: CampaignRole.MASTER,
        } } }],
      },
      select: { id: true },
    })
    if (!campaign) return json({ error: "Master access required" }, 403, headers)
    const runs = await prisma.campaignPreparationRun.findMany({
      where: { campaignId, status: "ACTIVE" },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: { id: true, snapshot: true, progress: true },
    })
    const references = runs.map(run => {
      const snapshot = run.snapshot as unknown as RunSnapshot
      const progress = run.progress as unknown as RunProgress
      const blocks = snapshot.plan.blocks
      const activeBlock = blocks.find(block => block.id === progress.activeBlockId)
      const ids = [...new Set([activeBlock, ...blocks].flatMap(block => block?.referenceId ? [block.referenceId] : []))]
      return { id: run.id, title: snapshot.title, ids }
    })
    const ids = [...new Set(references.flatMap(run => run.ids))]
    const entries = ids.length ? await prisma.campaignPreparationEntry.findMany({
      where: { campaignId, id: { in: ids }, kind: "encounter", archived: false },
    }) : []
    const encounters = new Map(entries.flatMap(entry => {
      const encounter = parsePreparationInput(entry)?.data.encounter
      return encounter ? [[entry.id, { id: entry.id, title: entry.title, encounter }] as const] : []
    }))
    return json({ runs: references.flatMap(({ ids, ...run }) => {
      const linked = ids.flatMap(id => {
        const encounter = encounters.get(id)
        return encounter ? [encounter] : []
      })
      return linked.length ? [{ ...run, encounters: linked }] : []
    }) }, 200, headers)
  }
  if (op === "creature-compendium") {
    const campaignId = url.searchParams.get("sessionId") ?? ""
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { ownerId: true, members: { where: { userId: grant.userId, status: CampaignMemberStatus.ACTIVE }, select: { role: true }, take: 1 } },
    })
    if (!campaign || (campaign.ownerId !== grant.userId && campaign.members[0]?.role !== CampaignRole.MASTER))
      return json({ error: "Master access required" }, 403, headers)
    const assets = await prisma.campaignHomebrewAsset.findMany({
      where: { campaignId, type: "CREATURE" },
      select: { data: true },
    })
    return json({ creatures: assets.map(asset => asset.data) }, 200, headers)
  }
  if (op === "homebrew-spells") {
    const campaignId = url.searchParams.get("sessionId") ?? ""
    if (!campaignId || campaignId.length > 256) return json({error:"Invalid session"},400,headers)
    const membership = await prisma.campaign.findFirst({
      where: { id:campaignId, OR:[{ownerId:grant.userId},{members:{some:{userId:grant.userId,status:CampaignMemberStatus.ACTIVE}}}] },
      select: {id:true},
    })
    if (!membership) return json({error:"Session access denied"},403,headers)
    const [approved, own] = await Promise.all([
      prisma.campaignHomebrewSpell.findMany({
        where:{ campaignId, status:CampaignSpellApprovalStatus.APPROVED, spell:{status:HomebrewSpellStatus.ACTIVE} },
        select:{spell:{select:{index:true,data:true}}},
      }),
      prisma.homebrewSpell.findMany({
        where:{ownerId:grant.userId,status:HomebrewSpellStatus.ACTIVE},
        select:{index:true,data:true},
      }),
    ])
    const spells = new Map<string,unknown>()
    for (const entry of approved) spells.set(entry.spell.index,entry.spell.data)
    for (const entry of own) spells.set(entry.index,entry.data)
    return json({spells:[...spells.values()]},200,headers)
  }
  if (op === "sessions") {
    const campaigns = await prisma.campaign.findMany({
      where: { OR: [{ ownerId: grant.userId }, { members: { some: { userId: grant.userId, status: CampaignMemberStatus.ACTIVE } } }] },
      select: { id: true, name: true, ownerId: true, members: { where: { userId: grant.userId, status: CampaignMemberStatus.ACTIVE }, select: { role: true, permissions: true }, take: 1 } },
      orderBy: { updatedAt: "desc" },
    })
    return json({ sessions: campaigns.map(c => ({ id: c.id, name: c.name, role: c.ownerId === grant.userId || c.members[0]?.role === CampaignRole.MASTER ? "MASTER" : "PLAYER" })) }, 200, headers)
  }
  if (op === "connect" || op === "bind-room" || op === "resolve-room") {
    const roomId = url.searchParams.get("roomId") ?? ""
    let resolvedBinding: unknown
    if (op === "resolve-room") {
      try { resolvedBinding = JSON.parse(url.searchParams.get("binding") ?? "") } catch {}
      if (!SECRET || !verifyOwlbearRoomBinding(resolvedBinding, roomId, SECRET)) return json({ error: "Invalid room binding" }, 400, headers)
    }
    const sessionId = op === "resolve-room" ? (resolvedBinding as { sessionId: string }).sessionId : url.searchParams.get("sessionId") ?? ""
    if (!sessionId || sessionId.length > 256) return json({ error: "Invalid session" }, 400, headers)
    const campaign = await prisma.campaign.findUnique({
      where: { id: sessionId },
      select: { name: true, ownerId: true, members: { where: { userId: grant.userId, status: CampaignMemberStatus.ACTIVE }, select: { role: true, permissions: true }, take: 1 } },
    })
    if (!campaign || (campaign.ownerId !== grant.userId && !campaign.members.length)) return json({ error: "Session access denied" }, 403, headers)
    const isOwner = campaign.ownerId === grant.userId
    const role = isOwner ? CampaignRole.MASTER : campaign.members[0]!.role
    if (op === "bind-room") {
      if (role !== CampaignRole.MASTER || !roomId || roomId.length > 256 || !SECRET) return json({ error: "Master access required" }, 403, headers)
      return json({ binding: signOwlbearRoomBinding(roomId, sessionId, campaign.name, SECRET) }, 200, headers)
    }
    if (op === "resolve-room") return json({ sessionId, sessionName: campaign.name }, 200, headers)
    const permissions = isOwner ? {} : normalizeCampaignCapabilityOverrides(campaign.members[0]!.permissions)
    const secret = process.env.SESSION_CONNECTION_SECRET?.trim()
    if (!isValidSessionConnectionSecret(secret)) return json({ error: "Session authentication not configured" }, 503, headers)
    const baseUrl = process.env.VITE_SESSION_SERVER_URL?.trim()
    if (!baseUrl || !baseUrl.startsWith("https://")) return json({ error: "Session server URL not configured" }, 503, headers)
    const issuedAt = Date.now(), expiresAt = issuedAt + 60_000
    const requestedClientId = url.searchParams.get("clientId") ?? ""
    const clientId = /^[a-f0-9-]{36}$/i.test(requestedClientId) ? requestedClientId : crypto.randomUUID()
    const token = await signSessionConnectionToken({
      v: 1, sessionId, userId: grant.userId, role: role === CampaignRole.MASTER ? "MASTER" : "PLAYER",
      clientId, issuedAt, expiresAt,
      canReadAnyCharacter: canReadAnyCharacter(role, permissions),
      canWriteAnyCharacter: canWriteAnyCharacter(role, permissions),
    }, secret)
    return json({ token, baseUrl, clientId, expiresAt, role: role === CampaignRole.MASTER ? "MASTER" : "PLAYER" }, 200, headers)
  }
  if (op === "characters") {
    const characters = await prisma.character.findMany({ where: { ownerId: grant.userId }, select: { id: true, name: true, revision: true }, orderBy: { updatedAt: "desc" } })
    return json({ characters }, 200, headers)
  }
  if (op === "character") {
    const id = url.searchParams.get("id") ?? ""
    const character = await prisma.character.findFirst({ where: { id, ownerId: grant.userId }, select: { id: true, name: true, revision: true, data: true } })
    return character ? json({ character }, 200, headers) : json({ error: "Not found" }, 404, headers)
  }
  return json({ error: "Not found" }, 404, headers)
}
export async function PATCH(request: Request): Promise<Response> {
  const origin = request.headers.get("Origin"), headers = cors(origin)
  if (!origin || !ALLOWED_EXTENSION_ORIGINS.has(origin)) return json({ error: "Origin not allowed" }, 403, headers)
  const grant = await validateGrant(request)
  if (!grant) return json({ error: "Authorization required or expired" }, 401, headers)
  const url = new URL(request.url)
  if (url.searchParams.get("op") !== "character") return json({ error: "Not found" }, 404, headers)
  const body = await request.json().catch(() => null) as { name?: unknown; expectedVersion?: unknown } | null
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  const revision = body?.expectedVersion
  const id = url.searchParams.get("id") ?? ""
  if (!id || !name || name.length > 120 || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0)
    return json({ error: "Invalid update" }, 400, headers)
  const changed = await prisma.character.updateMany({ where: { id, ownerId: grant.userId, revision }, data: { name, revision: { increment: 1 } } })
  if (!changed.count) return json({ error: "Character not found or concurrent edit" }, 409, headers)
  const character = await prisma.character.findFirst({ where: { id, ownerId: grant.userId }, select: { id: true, name: true, revision: true, data: true } })
  return json({ character }, 200, headers)
}
