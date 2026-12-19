import {
  authenticateSessionConnection,
  type SessionServerEnv,
} from "./session/auth";
import { SessionActor } from "./session/CampaignReadSessionActor";

export { SessionActor };

const SESSION_CONNECT_ROUTE = /^\/session\/([^/]+)\/connect\/?$/;
const TABLE_ROLL_ROUTE = /^\/session\/([^/]+)\/table-roll\/?$/;
const SESSION_READ_ROUTE = /^\/session\/([^/]+)\/read\/?$/;
const SESSION_PROTOCOL_VERSION = 8;
const SESSION_PROTOCOL_CAPABILITIES = [
  "party.depots",
  "session.roll.adjust",
  "character.damageAffinities.set",
  "character.bootstrap.guard",
  "character.legacy.reconcile",
  "character.readAny",
  "character.writeAny",
  "party.supply.authoritative",
  "character.session.purge",
  "session.member.kick",
  "creature.loot.drop",
  "character.ammunition.spend",
  "combat.weaponRider.deduplicated",
  "preparation.table.public",
  "campaign.mcp.read",
] as const;

export default {
  async fetch(request: Request, env: SessionServerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({
        ok: true,
        service: "session-server",
        protocolVersion: SESSION_PROTOCOL_VERSION,
        capabilities: SESSION_PROTOCOL_CAPABILITIES,
        serverTime: Date.now(),
      });
    }

    const tableRoll = TABLE_ROLL_ROUTE.exec(url.pathname);
    const read = SESSION_READ_ROUTE.exec(url.pathname);
    const routeMatch = read || tableRoll || SESSION_CONNECT_ROUTE.exec(url.pathname);
    if (!routeMatch || request.method !== (tableRoll ? "POST" : "GET")) {
      return new Response("Not found.", { status: 404 });
    }

    if (!tableRoll && !read && request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade.", { status: 426 });
    }

    const sessionId = decodeURIComponent(routeMatch[1]).trim();
    if (!sessionId) {
      return new Response("Missing sessionId.", { status: 400 });
    }

    const authResult = await authenticateSessionConnection(request, sessionId, env);
    if (!authResult.ok) {
      return new Response(authResult.message, { status: authResult.status });
    }

    const { claims } = authResult;
    if (read && (claims.role !== "MASTER" || claims.purpose !== "mcp-read")) return new Response("Consulta exclusiva do mestre.", { status: 403 });
    if (!read && claims.purpose === "mcp-read") return new Response("Credencial restrita a consultas.", { status: 403 });
    if (tableRoll && claims.role !== "MASTER") return new Response("Somente o mestre pode publicar tabelas.", { status: 403 });
    const durableObjectId = env.SESSION_ACTOR.idFromName(sessionId);
    const actor = env.SESSION_ACTOR.get(durableObjectId);

    const forwardedHeaders = new Headers(request.headers);
    forwardedHeaders.set("x-session-id", claims.sessionId);
    forwardedHeaders.set("x-session-client-id", claims.clientId);
    forwardedHeaders.set("x-session-user-id", claims.userId);
    if (claims.userName) forwardedHeaders.set("x-session-user-name", claims.userName);
    else forwardedHeaders.delete("x-session-user-name");
    forwardedHeaders.set("x-session-role", claims.role);
    forwardedHeaders.set("x-session-expires-at", String(claims.expiresAt));
    forwardedHeaders.delete("x-session-purpose");
    if (claims.purpose) forwardedHeaders.set("x-session-purpose", claims.purpose);
    forwardedHeaders.delete("authorization");

    // Capability headers are internal authentication metadata. Never preserve
    // caller-supplied values when the signed token does not grant them.
    forwardedHeaders.delete("x-session-can-read-any-character");
    forwardedHeaders.delete("x-session-can-write-any-character");
    if (claims.canReadAnyCharacter) {
      forwardedHeaders.set("x-session-can-read-any-character", "1");
    }
    if (claims.canWriteAnyCharacter) {
      forwardedHeaders.set("x-session-can-write-any-character", "1");
    }
    const readParams = new URLSearchParams(url.search);
    readParams.delete("token");

    return actor.fetch(
      new Request(`https://session-actor.internal/${read ? "read?" + readParams : tableRoll ? "table-roll" : "connect"}`, {
        method: tableRoll ? "POST" : "GET",
        headers: forwardedHeaders,
        ...(tableRoll ? { body: await request.text() } : {}),
      }),
    );
  },
};
