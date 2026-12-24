import { stampCreatureTokenIdentity } from "./tokenCharacterLink"
import type { Item } from "@owlbear-rodeo/sdk"
import type { CompendiumCreature } from "../../web/src/models/creatures/CompendiumCreature"
import { initiativeEntryDisplayName, type InitiativeEntry, type InitiativeSession } from "../../web/src/models/initiative/Initiative"
import { creatureTokenCells, loadCreatureImage, tokenBatchPositions } from "./creatureTokens"
import { findOwlbearInitiativeCreature } from "./owlbearSpellCatalog"
import type { Services } from "./spawnCreatureTokens"
import {
  readTokenCharacterLink, readTokenCreatureLink, readOwnedTokenCreatureLink,
  TOKEN_CHARACTER_METADATA, TOKEN_COMPENDIUM_CREATURE_METADATA, TOKEN_CREATURE_METADATA,
} from "./tokenCharacterLink"

type ImportServices = Pick<Services, "obr" | "buildImage" | "imageLoader" | "sessionId" | "isMaster" | "isCurrent"> & {
  getSession: () => InitiativeSession | null
  creatures: readonly CompendiumCreature[]
  placeholderUrl: string
}
export type InitiativeTokenImportState = { busy: boolean; message: string; error: string }

function identity(entry: InitiativeEntry): string {
  return entry.sourceType === "character" && entry.sourceId
    ? "character:" + entry.sourceId
    : "combatant:" + (entry.combatantId || entry.id)
}

function hasToken(items: readonly Item[], sessionId: string, turns: readonly InitiativeEntry[]): boolean {
  const ids = new Set(turns.map(entry => entry.id))
  return items.some(item => {
    const creature = readOwnedTokenCreatureLink(item, items)
    if (creature?.sessionId === sessionId && ids.has(creature.entryId)) return true
    const character = readTokenCharacterLink(item.metadata)
    return turns[0].sourceType === "character" && Boolean(turns[0].sourceId)
      && character?.sessionId === sessionId && character.characterId === turns[0].sourceId
  })
}

/** Materialize existing combatants; never add entries or reset combat resources. */
export async function importInitiativeTokens(
  options: { hidden?: boolean; entryId?: string },
  services: ImportServices,
): Promise<{ created: number; existing: number; placeholders: number }> {
  const { obr, sessionId } = services
  if (!services.isMaster || await obr.player.getRole() !== "GM") throw Error("Conecte-se como mestre na sala vinculada para trazer tokens.")
  if (!await obr.scene.isReady()) throw Error("Abra uma cena no Owlbear antes de trazer os tokens.")
  const session = services.getSession()
  if (!session?.entries.length) throw Error("Adicione participantes à iniciativa primeiro.")
  const assertCurrent = () => {
    if (!services.isCurrent() || services.getSession()?.id !== session.id) {
      throw Error("A conexão, a cena ou o combate mudou. Tente novamente na cena desejada.")
    }
  }
  assertCurrent()
  const requested = options.entryId ? session.entries.find(entry => entry.id === options.entryId) : undefined
  if (options.entryId && !requested) throw Error("Este participante não está mais na iniciativa.")
  const groups = new Map<string, InitiativeEntry[]>()
  for (const entry of session.entries) {
    const key = identity(entry)
    if (requested && key !== identity(requested)) continue
    groups.set(key, [...(groups.get(key) ?? []), entry])
  }
  const items = await obr.scene.items.getItems()
  assertCurrent()
  const missing = [...groups.entries()].filter(([, turns]) => !hasToken(items, sessionId, turns))
  const result = { created: 0, existing: groups.size - missing.length, placeholders: 0 }
  if (!missing.length) return result

  const [dpi, width, height] = await Promise.all([obr.scene.grid.getDpi(), obr.viewport.getWidth(), obr.viewport.getHeight()])
  const center = await obr.viewport.inverseTransformPoint({ x: width / 2, y: height / 2 })
  const loader = services.imageLoader ?? loadCreatureImage
  // Repeated templates share a single image request, including failures.
  const images = new Map<string, ReturnType<typeof loadCreatureImage>>()
  function load(url: string) {
    if (!images.has(url)) images.set(url, loader(url))
    return images.get(url)!
  }
  const prepared = []
  for (const [key, turns] of missing) {
    assertCurrent()
    const entry = turns[0]
    const creature = entry.sourceType === "character" ? undefined : findOwlbearInitiativeCreature(services.creatures, entry)
    let image: Awaited<ReturnType<typeof loadCreatureImage>> | undefined
    for (const url of new Set([entry.imageUrl, creature?.sheetImageUrl].filter((url): url is string => Boolean(url)))) {
      try { image = await load(url); break } catch { /* Try the template, then the default token. */ }
    }
    if (!image) {
      image = await load(services.placeholderUrl)
      result.placeholders++
    }
    prepared.push({ key, turns, image, creature, cells: creatureTokenCells(creature?.size ?? "Médio") })
  }
  assertCurrent()
  // Mixed footprints use the largest size to avoid overlapping the new tokens.
  const positions = tokenBatchPositions(prepared.length, Math.max(...prepared.map(token => token.cells)), dpi, center)
  // Recheck after image loading: another import may have finished in the meantime.
  const latestItems = await obr.scene.items.getItems()
  assertCurrent()
  const tokens = prepared.flatMap(({ key, image, creature, cells }, index) => {
    const turns = services.getSession()!.entries.filter(entry => identity(entry) === key)
    if (!turns.length) return []
    if (hasToken(latestItems, sessionId, turns)) { result.existing++; return [] }
    const entry = turns[0]
    const metadata: Record<string, unknown> = entry.sourceType === "character" && entry.sourceId
      ? { [TOKEN_CHARACTER_METADATA]: { sessionId, characterId: entry.sourceId } }
      : { [TOKEN_CREATURE_METADATA]: { sessionId, entryId: entry.id } }
    if (creature) metadata[TOKEN_COMPENDIUM_CREATURE_METADATA] = { sessionId, creatureId: creature.id, instanceId: entry.wearInstanceId ?? entry.id }
    return [services.buildImage(image, {
      dpi: Math.max(image.width, image.height) / cells,
      offset: { x: image.width / 2, y: image.height / 2 },
    }).name(initiativeEntryDisplayName(entry, "player")).layer("CHARACTER")
      .position(positions[index]).visible(!options.hidden && !turns.some(turn => turn.hidden))
      .metadata(metadata).build()]
  })
  assertCurrent()
  if (tokens.length) await obr.scene.items.addItems(tokens.map(stampCreatureTokenIdentity))
  // Do not mutate a different scene if it changed during the SDK request.
  assertCurrent()
  result.created = tokens.length
  try { if (tokens.length) await obr.player.select(tokens.map(token => token.id)) } catch { /* Selection is optional. */ }
  return result
}
