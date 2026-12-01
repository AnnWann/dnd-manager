const clientId = "https://chatgpt.com/oauth/client.json"
const redirectUri = "https://chatgpt.com/connector_platform_oauth_redirect"

export const chatgptClient = { clientId, redirectUri }
export const readScope = "preparation:read"
export const proposalScope = "preparation:propose"
export const preparationScopes = [readScope, proposalScope]

export function preparationOAuthEndpoints(request: Request, campaignId: string) {
  const origin = process.env.PREPARATION_OAUTH_ORIGIN?.trim()
  if (!origin || !origin.startsWith("https://") || new URL(request.url).origin !== origin) return null

  const base = "/api/campaigns/" + encodeURIComponent(campaignId) + "/preparation"
  const issuerPath = base + "/oauth"
  const resourcePath = base + "/mcp"
  return {
    origin,
    issuer: origin + issuerPath,
    resource: origin + resourcePath,
    authorization: origin + issuerPath + "/authorize",
    token: origin + issuerPath + "/token",
    resourceMetadata: origin + "/.well-known/oauth-protected-resource" + resourcePath,
  }
}
