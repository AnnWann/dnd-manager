import { handleTrackedSessionMutation, readTrackedMutation } from "./trackedSessionMutation";
import { parseInventoryClientMessage } from "../characters/inventory/inventoryProtocol";
import { SessionActor as CreatureDropSessionActor } from "./CreatureDropSessionActor";
import type { SessionConnection } from "./protocol";
import { spendWeaponAmmunition } from "./weaponAmmunition";
type CapabilityAwareConnection = SessionConnection & { canWriteAnyCharacter?: boolean };

export class SessionActor extends CreatureDropSessionActor {
  override async webSocketMessage(
    webSocket: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    const raw = typeof message === "string"
      ? message
      : new TextDecoder().decode(message);
    const tracked = readTrackedMutation(raw);
    if (tracked) {
      await handleTrackedSessionMutation(webSocket, tracked, (socket, payload) => this.webSocketMessage(socket, payload));
      return;
    }
    const parsed = parseInventoryClientMessage(raw);

    if (
      !parsed ||
      parsed.type !== "session.inventory.operation" ||
      parsed.operation.type !== "character.ammunition.spend"
    ) {
      await super.webSocketMessage(webSocket, message);
      return;
    }

    const connection = readConnection(webSocket);
    if (!connection) {
      webSocket.close(1011, "Missing connection attachment");
      return;
    }

    const operation = parsed.operation;
    const result = await spendWeaponAmmunition(this.ctx.storage, this.ctx.getWebSockets(), connection, {
      characterId: operation.characterId, weaponId: operation.weaponId, quantity: operation.quantity,
      ammunitionKeys: operation.ammunitionKeys ?? (operation.ammunitionKey ? [operation.ammunitionKey] : undefined),
    });
    if (!result.ok) sendError(webSocket, result.code, result.message);
  }
}

function readConnection(webSocket: WebSocket): CapabilityAwareConnection | null {
  try {
    return webSocket.deserializeAttachment() as CapabilityAwareConnection;
  } catch {
    return null;
  }
}

function sendError(webSocket: WebSocket, code: string, message: string): void {
  try {
    webSocket.send(JSON.stringify({ type: "session.error", code, message }));
  } catch {}
}
