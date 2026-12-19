export const SESSION_READ_TOOLS = [
  "get_character_sheet", "get_party_inventory", "get_initiative", "get_missions", "get_companions",
] as const
export type SessionReadTool = typeof SESSION_READ_TOOLS[number]
export type SessionReadQuery = {
  tool: SessionReadTool
  characterId?: string
  creatureId?: string
  includeInactive?: boolean
}
export type SessionReadResult = {
  version: 1
  sessionId: string
  tool: SessionReadTool
  source: "session-server"
  readAt: string
  data: Record<string, unknown>
}

export function parseSessionReadQuery(value: unknown): SessionReadQuery | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const input = value as Record<string, unknown>
  if (!SESSION_READ_TOOLS.includes(input.tool as SessionReadTool)) return null
  const allowed = input.tool === "get_character_sheet" ? ["tool", "characterId", "includeInactive"]
    : input.tool === "get_companions" ? ["tool", "creatureId"] : ["tool"]
  if (Object.keys(input).some(key => !allowed.includes(key))) return null
  for (const key of ["characterId", "creatureId"]) {
    if (input[key] !== undefined && (typeof input[key] !== "string" || !input[key].trim() || input[key].length > 256)) return null
  }
  if (input.includeInactive !== undefined && typeof input.includeInactive !== "boolean") return null
  return { ...input, ...(typeof input.characterId === "string" ? {characterId: input.characterId.trim()} : {}),
    ...(typeof input.creatureId === "string" ? {creatureId: input.creatureId.trim()} : {}),
  } as SessionReadQuery
}
