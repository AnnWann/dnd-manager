import {parseSessionReadQuery, type SessionReadQuery, type SessionReadResult} from "../../../../web/src/shared/campaign/sessionRead";
import type {SessionAbilityState} from "../characters/abilities/abilityProtocol";
import type {SessionHpState, SessionConditionsState} from "./protocol";
import type {SessionCharacterLifecycleState} from "./characterLifecycleProtocol";
import type {SessionRuntimeConfigSnapshot} from "../../../../web/src/shared/session-runtime/sessionRuntimeConfig";
import type {SessionSharedInventoryState} from "../../../../web/src/features/session-runtime/inventorySessionProtocol";
import type {SessionInitiativeState} from "../initiative/initiativeProtocol";
import type {SessionMissionState} from "../missions/missionProtocol";
import type {CompanionState} from "../../../../web/src/shared/session-runtime/companionRuntime";
import type {InitiativeSession} from "../../../../web/src/models/initiative/Initiative";
import {hasPersistentCompanionState} from "../../../../web/src/shared/session-runtime/companionRuntime";
import {projectInitiativeSessionFromCharacterState} from "../initiative/initiativeCharacterProjection";
import {getPartyDepots} from "../../../../web/src/models/items/PartyDepot";
import {buildAuthoritativeSupplyProjection} from "./supplyProjection";

const CHARACTER_KEYS = ["abilities-state", "hp-state", "conditions-state", "characters-state", "runtime-config-state"];
const KEYS: Record<SessionReadQuery["tool"], string[]> = {
  get_character_sheet: CHARACTER_KEYS,
  get_party_inventory: ["inventory-state", "abilities-state", "characters-state"],
  get_initiative: [...CHARACTER_KEYS, "initiative-state", "session-pause-state"],
  get_missions: ["missions-state"],
  get_companions: ["runtime-config-state", "companions-state", "initiative-state"],
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function characterProjection(character: Record<string, unknown>, hp?: SessionHpState, conditions?: SessionConditionsState) {
  const projected = structuredClone(character);
  const sheet = record(projected.sheet);
  if (hp) {
    const hitDice = Object.fromEntries(Object.entries(hp.hitDice ?? {}).filter(([,pool]) => pool).map(([side, pool]) => [side, {
      current: {quantity: pool!.current, sides: side}, max: {quantity: pool!.max, sides: side},
    }]));
    projected.sheet = {
      ...sheet,
      ...(hp.attributesInitialized ? {attributes: {...hp.attributes}} : {}),
      ...(hp.savingThrowsInitialized ? {savingThrowProficiencies: {...hp.savingThrows}} : {}),
      ...(hp.skillsInitialized ? {skills: {...hp.skills}} : {}),
      ...(hp.statsInitialized ? {stats: {...record(sheet.stats), ...hp.stats}} : {}),
      HP: {...record(sheet.HP), current: hp.current, max: hp.max, currentMax: hp.currentMax, temporary: hp.temporary, hitDice},
    };
  } else projected.sheet = {...sheet, HP: null};
  projected.sheet = {...record(projected.sheet), conditions: conditions?.initialized ? structuredClone(conditions.conditions) : null};
  if (Array.isArray(projected.notes)) projected.notes = projected.notes.filter(note => typeof note !== "string" || !note.startsWith("__dnd_manager_conditions__:"));
  return projected;
}

function characterData(snapshot: Map<string, unknown>, query: SessionReadQuery): Record<string, unknown> {
  const abilities = snapshot.get("abilities-state") as Record<string, SessionAbilityState> ?? {};
  const lifecycle = snapshot.get("characters-state") as Record<string, SessionCharacterLifecycleState> ?? {};
  const hp = snapshot.get("hp-state") as Record<string, SessionHpState> ?? {};
  const conditions = snapshot.get("conditions-state") as Record<string, SessionConditionsState> ?? {};
  const config = snapshot.get("runtime-config-state") as SessionRuntimeConfigSnapshot | undefined;
  const ids = [...new Set([...Object.keys(abilities), ...Object.keys(lifecycle)])]
    .filter(id => query.includeInactive || lifecycle[id]?.active !== false);
  if (!query.characterId) return {
    initialized: ids.length > 0, creationRevision: config?.creationRevision ?? null,
    characters: ids.map(characterId => ({characterId,
      name: abilities[characterId]?.character?.name ?? lifecycle[characterId]?.character?.name ?? characterId,
      active: lifecycle[characterId]?.active !== false,
      initialized: abilities[characterId]?.initialized === true,
      ownerUserId: lifecycle[characterId]?.ownerUserId ?? null,
      revision: abilities[characterId]?.revision ?? null,
    })),
  };
  const id = query.characterId;
  if (!ids.includes(id)) throw new ReadError(404, "CHARACTER_NOT_FOUND", "Personagem não encontrado no estado atual desta sessão.");
  const ability = abilities[id];
  return {
    characterId: id, active: lifecycle[id]?.active !== false, initialized: ability?.initialized === true,
    creationRevision: config?.creationRevision ?? null,
    character: ability?.initialized ? characterProjection(ability.character, hp[id], conditions[id]) : null,
    runtime: {hp: hp[id] ?? null, conditions: conditions[id]?.initialized ? conditions[id] : null,
      ownerUserId: lifecycle[id]?.ownerUserId ?? null},
    availability: {character: ability?.initialized === true, hp: Boolean(hp[id]), conditions: conditions[id]?.initialized === true},
    revisions: {character: ability?.revision ?? null, hp: hp[id]?.revision ?? null,
      conditions: conditions[id]?.revision ?? null, lifecycle: lifecycle[id]?.revision ?? null},
    spellDefinitions: config?.config.spells ?? [],
    customSystemDefinitions: (config?.config.customSystems ?? []).filter(definition => {
      const sheet = record(ability?.character?.sheet);
      return Array.isArray(sheet.customSystems) && sheet.customSystems.some(state => record(state).systemId === definition.id);
    }) ?? [],
  };
}

function inventoryData(snapshot: Map<string, unknown>) {
  const state = snapshot.get("inventory-state") as SessionSharedInventoryState | undefined;
  if (!state?.initialized) return {initialized: false, state: state ?? null, depots: [], supplyBudget: null};
  const abilities = snapshot.get("abilities-state") as Record<string, SessionAbilityState> ?? {};
  const lifecycle = snapshot.get("characters-state") as Record<string, SessionCharacterLifecycleState> ?? {};
  // Pure projection only: the usual supply reconciliation persists its result and must not run here.
  return {initialized: true, state, depots: getPartyDepots(state), supplyBudget: buildAuthoritativeSupplyProjection(abilities, lifecycle)};
}

function initiativeData(snapshot: Map<string, unknown>) {
  const state = snapshot.get("initiative-state") as SessionInitiativeState | undefined;
  const paused = snapshot.get("session-pause-state") ?? null;
  if (!state?.initialized) return {initialized: false, state: state ?? null, pause: paused};
  const projection = projectInitiativeSessionFromCharacterState(state.session as InitiativeSession, {
    abilities: snapshot.get("abilities-state") as Record<string, SessionAbilityState> ?? {},
    hp: snapshot.get("hp-state") as Record<string, SessionHpState> ?? {},
    conditions: snapshot.get("conditions-state") as Record<string, SessionConditionsState> ?? {},
  });
  return {initialized: true, state: {...state, session: {...projection.session, updatedAt: state.session.updatedAt}},
    characterProjectionApplied: projection.changed, pause: paused};
}

function companionData(snapshot: Map<string, unknown>, query: SessionReadQuery) {
  const config = snapshot.get("runtime-config-state") as SessionRuntimeConfigSnapshot | undefined;
  const states = snapshot.get("companions-state") as Record<string, CompanionState> ?? {};
  const initiative = snapshot.get("initiative-state") as SessionInitiativeState | undefined;
  const entries = (initiative?.session as InitiativeSession | undefined)?.entries ?? [];
  const definitions = (config?.config.creatureCompendium ?? []).filter(hasPersistentCompanionState)
    .filter(creature => !query.creatureId || creature.id === query.creatureId);
  if (query.creatureId && !definitions.length) throw new ReadError(404, "COMPANION_NOT_FOUND", "Acompanhante não encontrado nesta sessão.");
  return {initialized: Boolean(config), creationRevision: config?.creationRevision ?? null,
    spellDefinitions: config?.config.spells ?? [],
    companions: definitions.map(sheet => ({creatureId: sheet.id, sheet,
      initialized: Boolean(states[sheet.id]), runtime: states[sheet.id] ?? null,
      initiativeEntries: entries.filter(entry => entry.sourceId === `compendium:${sheet.id}`),
    })),
  };
}

class ReadError extends Error {
  constructor(public status: number, public code: string, message: string) {super(message);}
}

/** This endpoint never initializes state, reconciles persisted values, opens a socket or broadcasts. */
export async function readCampaignState(request: Request, storage: DurableObjectStorage): Promise<Response> {
  if (request.headers.get("x-session-role") !== "MASTER" || request.headers.get("x-session-purpose") !== "mcp-read") {
    return Response.json({error: {code: "SESSION_READ_FORBIDDEN", message: "Consulta exclusiva do mestre."}}, {status: 403});
  }
  const sessionId = request.headers.get("x-session-id");
  if (!sessionId) return Response.json({error: {code: "SESSION_REQUIRED", message: "Sessão ausente."}}, {status: 400});
  const input: Record<string, unknown> = Object.fromEntries(new URL(request.url).searchParams);
  if (input.includeInactive === "true") input.includeInactive = true;
  else if (input.includeInactive === "false") input.includeInactive = false;
  const query = parseSessionReadQuery(input);
  if (!query) return Response.json({error: {code: "INVALID_SESSION_READ", message: "Consulta inválida."}}, {status: 400});
  try {
    const snapshot = await storage.get<unknown>(KEYS[query.tool]);
    let data: Record<string, unknown>;
    if (query.tool === "get_character_sheet") data = characterData(snapshot, query);
    else if (query.tool === "get_party_inventory") data = inventoryData(snapshot);
    else if (query.tool === "get_initiative") data = initiativeData(snapshot);
    else if (query.tool === "get_companions") data = companionData(snapshot, query);
    else {
      const state = snapshot.get("missions-state") as SessionMissionState | undefined;
      data = {initialized: state?.initialized === true, state: state ?? null};
    }
    const result: SessionReadResult = {version: 1, sessionId, tool: query.tool, source: "session-server", readAt: new Date().toISOString(), data};
    return Response.json(result, {headers: {"Cache-Control": "no-store"}});
  } catch (error) {
    if (error instanceof ReadError) return Response.json({error: {code: error.code, message: error.message}}, {status: error.status});
    return Response.json({error: {code: "SESSION_READ_FAILED", message: "Não foi possível consultar o estado da sessão."}}, {status: 500});
  }
}
