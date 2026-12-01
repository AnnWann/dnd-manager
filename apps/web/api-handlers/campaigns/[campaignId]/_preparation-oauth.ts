import { createHash, randomBytes } from "node:crypto"

import { ApiError, handleApiError, jsonResponse } from "../../../server/api.js"
import { prisma } from "../../../server/prisma.js"
import { requirePreparationAccess } from "../../../server/preparation.js"
import { hashOAuthAccessToken } from "../../../server/preparationAgents.js"
import {
  chatgptClient,
  preparationOAuthEndpoints,
  preparationScopes,
  proposalScope,
  readScope,
} from "../../../server/preparationOAuth.js"
import { requireSession } from "../../../server/session.js"

type Context = { params?: Promise<{ campaignId?: string; operation?: string }> }
type Endpoints = NonNullable<ReturnType<typeof preparationOAuthEndpoints>>

const codeLifetime = 5 * 60 * 1000
const tokenLifetime = 30 * 24 * 60 * 60
const digest = (value: string) => createHash("sha256").update(value)
const escapeHtml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;")

function oauthError(error: string) {
  return jsonResponse({ error }, 400)
}

function authorizationResponse(endpoints: Endpoints, state: string, result: Record<string, string>) {
  const redirect = new URL(chatgptClient.redirectUri)
  for (const [key, value] of Object.entries({ ...result, state, iss: endpoints.issuer })) {
    redirect.searchParams.set(key, value)
  }
  return new Response(null, {
    status: 303,
    headers: { Location: redirect.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  })
}

function consentPage(body: string) {
  return new Response(
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Conectar ChatGPT · D&D Manager</title><main><h1>Conectar ChatGPT</h1>' + body + "</main></html>",
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'none'; form-action 'self' https://chatgpt.com; frame-ancestors 'none'; base-uri 'none'",
        "Referrer-Policy": "no-referrer",
      },
    },
  )
}

function codeHash(code: string, challenge: string, resource: string) {
  return digest(JSON.stringify(["preparation-oauth-code", code, challenge, resource, chatgptClient.clientId, chatgptClient.redirectUri])).digest("hex")
}

async function authorize(request: Request, campaignId: string, endpoints: Endpoints) {
  if (request.method === "POST" && request.headers.get("origin") !== endpoints.origin) {
    return jsonResponse({ error: "access_denied" }, 403)
  }
  const fields = request.method === "GET"
    ? new URL(request.url).searchParams
    : await readForm(request)
  if (!fields || fields.get("client_id") !== chatgptClient.clientId ||
      fields.get("redirect_uri") !== chatgptClient.redirectUri) {
    return oauthError("invalid_request")
  }

  const state = fields.get("state")
  if (!state || state.length > 2048) return oauthError("invalid_request")
  const challenge = fields.get("code_challenge")
  if (fields.get("response_type") !== "code" || fields.get("resource") !== endpoints.resource ||
      fields.get("code_challenge_method") !== "S256" || !challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
    return authorizationResponse(endpoints, state, { error: "invalid_request" })
  }
  const scopes = new Set((fields.get("scope") ?? preparationScopes.join(" ")).split(" "))
  if (!scopes.has(readScope) || [...scopes].some(scope => !preparationScopes.includes(scope))) {
    return authorizationResponse(endpoints, state, { error: "invalid_scope" })
  }
  const writeEnabled = scopes.has(proposalScope)
  const parameters = new URLSearchParams({
    client_id: chatgptClient.clientId,
    redirect_uri: chatgptClient.redirectUri,
    response_type: "code",
    resource: endpoints.resource,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: [...scopes].join(" "),
  })

  try {
    const session = await requireSession(request)
    const userId = session.user.id
    await requirePreparationAccess(campaignId, userId)
    if (request.method === "GET") {
      const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { name: true } })
      const inputs = Array.from(parameters, ([key, value]) =>
        '<input type="hidden" name="' + key + '" value="' + escapeHtml(value) + '">',
      ).join("")
      const permissions = writeEnabled
        ? "<li>Enviar propostas. Cada proposta depende da aprovação do mestre.</li>"
        : ""
      return consentPage(
        "<p>Campanha <strong>" + escapeHtml(campaign.name) + "</strong></p>" +
        "<ul><li>Consultar preparação, compêndios publicados e diários de sessão.</li>" + permissions + "</ul>" +
        "<p>O acesso dura 30 dias e pode ser revogado nas integrações da campanha.</p>" +
        '<form method="post" action="' + escapeHtml(endpoints.authorization) + '">' + inputs +
        '<button name="decision" value="allow">Autorizar</button> ' +
        '<button name="decision" value="deny">Cancelar</button></form>',
      )
    }
    if (fields.get("decision") !== "allow") {
      return authorizationResponse(endpoints, state, { error: "access_denied" })
    }

    const code = randomBytes(32).toString("base64url")
    await prisma.campaignPreparationAgent.create({
      data: {
        campaignId,
        createdById: userId,
        name: "ChatGPT (OAuth)",
        writeEnabled,
        tokenHash: codeHash(code, challenge, endpoints.resource),
        expiresAt: new Date(Date.now() + codeLifetime),
      },
    })
    return authorizationResponse(endpoints, state, { code })
  } catch (error) {
    if (request.method === "GET" && error instanceof ApiError && error.status === 401) {
      const login = new URL("/auth", endpoints.origin)
      login.searchParams.set("preparationOAuth", new URL(endpoints.authorization).pathname + "?" + parameters)
      return new Response(null, {
        status: 303,
        headers: { Location: login.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
      })
    }
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      return authorizationResponse(endpoints, state, { error: "access_denied" })
    }
    throw error
  }
}

async function readForm(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") return null
  const body = await request.text()
  return body.length <= 12000 ? new URLSearchParams(body) : null
}

async function exchange(request: Request, campaignId: string, endpoints: Endpoints) {
  const fields = await readForm(request)
  if (!fields || fields.get("client_id") !== chatgptClient.clientId ||
      request.headers.has("authorization") || fields.has("client_secret") || fields.has("client_assertion")) {
    return oauthError("invalid_client")
  }
  if (fields.get("grant_type") !== "authorization_code") return oauthError("unsupported_grant_type")
  const code = fields.get("code")
  const verifier = fields.get("code_verifier")
  if (fields.get("redirect_uri") !== chatgptClient.redirectUri || fields.get("resource") !== endpoints.resource ||
      !code || !/^[A-Za-z0-9_-]{43}$/.test(code) || !verifier || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
    return oauthError("invalid_grant")
  }

  const tokenHash = codeHash(code, digest(verifier).digest("base64url"), endpoints.resource)
  const agent = await prisma.campaignPreparationAgent.findUnique({ where: { tokenHash } })
  if (!agent || agent.campaignId !== campaignId || agent.revokedAt || agent.expiresAt <= new Date()) {
    return oauthError("invalid_grant")
  }
  try {
    await requirePreparationAccess(campaignId, agent.createdById)
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return oauthError("invalid_grant")
    throw error
  }
  const accessToken = "dndoauth_" + randomBytes(32).toString("hex")
  // An atomic compare-and-swap makes authorization codes single-use, including concurrent exchanges.
  const updated = await prisma.campaignPreparationAgent.updateMany({
    where: { id: agent.id, tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
    data: { tokenHash: hashOAuthAccessToken(accessToken, endpoints.resource), expiresAt: new Date(Date.now() + tokenLifetime * 1000) },
  })
  if (!updated.count) return oauthError("invalid_grant")
  return jsonResponse({
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: tokenLifetime,
    scope: agent.writeEnabled ? preparationScopes.join(" ") : readScope,
  })
}

async function route(request: Request, context?: Context) {
  try {
    const params = await context?.params
    if (!params?.campaignId) return jsonResponse({ error: "not_found" }, 404)
    const endpoints = preparationOAuthEndpoints(request, params.campaignId)
    if (!endpoints) return jsonResponse({ error: "not_found" }, 404)

    if (params.operation === "authorize" && ["GET", "POST"].includes(request.method)) {
      return await authorize(request, params.campaignId, endpoints)
    }
    if (params.operation === "token" && request.method === "POST") {
      return await exchange(request, params.campaignId, endpoints)
    }
    if (params.operation === "resource-metadata" && request.method === "GET") {
      return jsonResponse({
        resource: endpoints.resource,
        authorization_servers: [endpoints.issuer],
        bearer_methods_supported: ["header"],
        scopes_supported: preparationScopes,
      })
    }
    if (params.operation === "server-metadata" && request.method === "GET") {
      return jsonResponse({
        issuer: endpoints.issuer,
        authorization_endpoint: endpoints.authorization,
        token_endpoint: endpoints.token,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code"],
        token_endpoint_auth_methods_supported: ["none"],
        code_challenge_methods_supported: ["S256"],
        authorization_response_iss_parameter_supported: true,
        client_id_metadata_document_supported: true,
        scopes_supported: preparationScopes,
      })
    }
    return jsonResponse({ error: "method_not_allowed" }, 405)
  } catch (error) {
    return handleApiError(error)
  }
}

export const GET = route
export const POST = route
