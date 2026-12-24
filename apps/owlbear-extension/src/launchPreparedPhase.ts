import { stampCreatureTokenIdentity } from "./tokenCreatureIdentity"
import type { CompendiumCreature } from "../../web/src/models/creatures/CompendiumCreature"
import { createCreatureInitiativeEntries } from "../../web/src/models/initiative/creatureInitiativeEntries"
import { createInitiativeSession, normalizeInitiativeSession, type InitiativeSession, type NewInitiativeEntry } from "../../web/src/models/initiative/Initiative"
import type { EncounterPhase, PreparedEncounter } from "../../web/src/shared/campaign/preparation"
import { creatureTokenCells, loadCreatureImage, tokenBatchPositions } from "./creatureTokens"
import type { Services } from "./spawnCreatureTokens"
import { TOKEN_COMPENDIUM_CREATURE_METADATA, TOKEN_CREATURE_METADATA } from "./tokenCharacterLink"

export type PreparedOwlbearRun = {
  id: string
  title: string
  encounters: Array<{ id: string; title: string; encounter: PreparedEncounter }>
}

type LaunchServices = Services & {
  placeholderUrl: string
  playerEntries: () => NewInitiativeEntry[]
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? value as Record<string, unknown> : {}

async function stableId(...parts: Array<string | number>) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(parts)))).slice(0, 16)
  bytes[6] = (bytes[6] & 15) | 0x80
  bytes[8] = (bytes[8] & 63) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-")
}

export async function launchPreparedPhase(
  run: PreparedOwlbearRun,
  prepared: PreparedOwlbearRun["encounters"][number],
  phase: EncounterPhase,
  creatures: CompendiumCreature[],
  services: LaunchServices,
): Promise<string[]> {
  const { obr, sessionId, send, wait } = services
  if (!services.isMaster || await obr.player.getRole() !== "GM") throw Error("Conecte-se como mestre na sala vinculada.")
  if (!await obr.scene.isReady()) throw Error("Abra uma cena no Owlbear antes de lançar a fase.")

  const assertCurrent = () => {
    if (!services.isCurrent()) throw Error("A conexão ou a cena mudou. Volte à cena original para retomar o lançamento.")
  }
  const phaseId = await stableId("prepared-phase", sessionId, run.id, prepared.id, phase.id)
  const completionKey = "com.dnd-manager.owlbear/prepared-phase-" + phaseId
  const metadata = await obr.scene.getMetadata()
  assertCurrent()
  if (metadata[completionKey] === true) return ["Esta fase já foi lançada nesta cena."]

  const groups = phase.members.map((member, index) => {
    const creature = creatures.find(candidate => candidate.id === member.creatureId)
    if (!creature) throw Error("Criatura ausente do compêndio da sessão: " + member.creatureId)
    return { member, creature, index }
  })

  const warnings: string[] = []
  const entries = () => normalizeInitiativeSession(record(services.getSnapshot()?.session) as Partial<InitiativeSession>).entries
  const initialize = () => send({ type: "session.initiative.initialize", session: createInitiativeSession("Combate da sessão") })
  if (services.getSnapshot()?.initialized !== true) {
    await wait(state => state.initialized === true, () => { assertCurrent(); return initialize() })
  }
  async function addEntries(requested: NewInitiativeEntry[]) {
    for (let offset = 0; offset < requested.length; offset += 50) {
      const chunk = requested.slice(offset, offset + 50)
      const currentIds = new Set(entries().map(entry => entry.id))
      const missing = chunk.filter(entry => !currentIds.has(entry.id!))
      if (!missing.length) continue
      try {
        await wait(state => {
          const rows = record(state.session).entries
          return Array.isArray(rows) && missing.every(entry => rows.some(row => record(row).id === entry.id))
        }, () => {
          assertCurrent()
          return send({ type: "session.initiative.operation", operation: { type: "initiative.entries.add", characterId: "session", entries: missing } })
        })
      } catch (error) {
        const received = new Set(entries().map(entry => entry.id))
        if (missing.some(entry => !received.has(entry.id!))) throw error
      }
    }
  }

  if (prepared.encounter.addPlayers && prepared.encounter.phases[0]?.id === phase.id) {
    const existing = new Set(entries().map(entry => entry.sourceId))
    const players = await Promise.all(services.playerEntries().filter(entry => !existing.has(entry.sourceId)).map(async entry => ({
      ...entry, id: await stableId("prepared-player", sessionId, entry.sourceId ?? entry.name),
    })))
    await addEntries(players)
  }

  const [dpi, width, height] = await Promise.all([obr.scene.grid.getDpi(), obr.viewport.getWidth(), obr.viewport.getHeight()])
  const center = await obr.viewport.inverseTransformPoint({ x: width / 2, y: height / 2 })
  let nextGroupX = center.x
  for (const { member, creature, index } of groups) {
    assertCurrent()
    const cells = creatureTokenCells(creature.size)
    const tokenCount = creature.unique ? 1 : member.quantity
    const groupWidth = Math.ceil(Math.sqrt(tokenCount)) * (cells + 0.25) * dpi
    const position = { x: nextGroupX + groupWidth / 2, y: center.y }
    nextGroupX += groupWidth + dpi

    const entryCount = creature.unique
      ? Math.max(1, Math.min(50, Math.trunc(creature.initiativeTurns) || 1))
      : tokenCount
    const ids = await Promise.all(Array.from({ length: entryCount }, (_, turn) => stableId(phaseId, index, "entry", turn)))
    const tokenIds = await Promise.all(Array.from({ length: tokenCount }, (_, token) => stableId(phaseId, index, "token", token)))
    const current = entries()
    const existingTokens = await obr.scene.items.getItems(tokenIds)
    if (existingTokens.length === tokenIds.length && ids.every(id => current.some(entry => entry.id === id))) continue

    if (creature.unique) {
      const otherTurns = current.some(entry => entry.sourceId === "compendium:" + creature.id && !ids.includes(entry.id))
      const otherToken = (await obr.scene.items.getItems()).some(item => {
        const catalog = record(item.metadata[TOKEN_COMPENDIUM_CREATURE_METADATA])
        return !tokenIds.includes(item.id) && catalog.sessionId === sessionId && catalog.creatureId === creature.id
      })
      if (otherTurns || otherToken) {
        warnings.push(creature.name + " é única e já está em jogo.")
        continue
      }
    }

    const imageLoader = services.imageLoader ?? loadCreatureImage
    const image = existingTokens.length === tokenIds.length ? undefined : await imageLoader(creature.sheetImageUrl ?? "").catch(async () => {
      warnings.push(creature.name + " foi colocada com o token padrão.")
      return imageLoader(services.placeholderUrl)
    })
    const existingGroup = current.find(entry => ids.includes(entry.id))
    const sharedInitiative = prepared.encounter.sharedInitiative && !creature.unique
    const drafts = createCreatureInitiativeEntries(
      { ...creature, defaultSide: member.side },
      current.filter(entry => !ids.includes(entry.id)),
      {
        quantity: tokenCount,
        hidden: member.hidden,
        sharedInitiative,
        digitalDiceEnabled: services.digitalDiceEnabled,
        deferHpRoll: true,
      },
    )
    if (drafts.length !== ids.length) throw Error("Não foi possível preparar a iniciativa de " + creature.name + ".")
    await addEntries(drafts.map((entry, turn) => ({
      ...entry,
      id: ids[turn],
      ...(creature.unique ? { combatantId: ids[0] } : {}),
      ...(sharedInitiative && existingGroup ? { initiative: existingGroup.initiative } : {}),
    })))

    assertCurrent()
    if (!image) continue
    const confirmed = entries()
    const present = new Set((await obr.scene.items.getItems(tokenIds)).map(item => item.id))
    const positions = tokenBatchPositions(tokenCount, cells, dpi, position)
    const tokens = tokenIds.flatMap((id, token) => {
      if (present.has(id)) return []
      const entry = confirmed.find(candidate => candidate.id === ids[token])
      if (!entry) throw Error("A iniciativa de " + creature.name + " ainda não foi confirmada.")
      const item = services.buildImage(image, {
        dpi: Math.max(image.width, image.height) / cells,
        offset: { x: image.width / 2, y: image.height / 2 },
      }).name(entry.basicName || creature.basicName || creature.name)
        .layer("CHARACTER").position(positions[token]).visible(!member.hidden && !entry.hidden)
        .metadata({
          [TOKEN_COMPENDIUM_CREATURE_METADATA]: { sessionId, creatureId: creature.id },
          [TOKEN_CREATURE_METADATA]: { sessionId, entryId: entry.id },
        }).build()
      return [{ ...item, id }]
    })
    assertCurrent()
    if (tokens.length) {
      try {
        await obr.scene.items.addItems(tokens.map(stampCreatureTokenIdentity))
      } catch (error) {
        assertCurrent()
        const added = await obr.scene.items.getItems(tokenIds)
        if (added.length !== tokenIds.length) throw error
      }
      assertCurrent()
      if ((await obr.scene.items.getItems(tokenIds)).length !== tokenIds.length) {
        throw Error("O Owlbear ainda não confirmou todos os tokens de " + creature.name + ".")
      }
    }
  }

  assertCurrent()
  await obr.scene.setMetadata({ [completionKey]: true })
  return warnings
}
