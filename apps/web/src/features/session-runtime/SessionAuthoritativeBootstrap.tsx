import { useEffect, useRef, useState } from "react"

import { getSessionHomebrew } from "../../api/session-homebrew"
import { useCharacterContext } from "../../contexts/characterContext"
import {
  SESSION_MEMBER_KICK_EVENT,
  type SessionMemberKickDetail,
} from "../../lib/sessionEvents"
import {
  LEGACY_SESSION_BOOTSTRAP_ASSET_SOURCE,
  LEGACY_SESSION_BOOTSTRAP_ASSET_TYPE,
} from "../../shared/legacy/legacyCampaignBackup"
import { legacyCharacterIdentitySignature } from "../../shared/legacy/legacyCharacterIdentity"
import { useOptionalSessionRuntime } from "./useSessionRuntime"

type LegacyImportState = "checking" | "legacy" | "regular"

/**
 * Relational character data is only an entry seed. A seed may enter the
 * Durable Object only after both the existing lifecycle snapshot and the
 * session's authoritative Creation/runtime configuration are known.
 *
 * This is deliberately stricter than trusting CharacterProvider. That provider
 * may briefly contain state from a previously visited campaign while the
 * relational route is switching. The runtime config is scoped to the current
 * Durable Object and is therefore the hard campaign boundary for bootstrap.
 *
 * Imported legacy campaigns also get a one-time identity reconciliation pass.
 * Only structurally unique session-only/canonical pairs are proposed; the
 * server independently validates every pair before mutating persisted state.
 */
export function SessionAuthoritativeBootstrap({ campaignId }: { campaignId: string }) {
  const runtime = useOptionalSessionRuntime()
  const { visibleCharacters, partyInventory, groundInventory, partyDepotState } = useCharacterContext()
  const [legacyImportState, setLegacyImportState] = useState<LegacyImportState>("checking")
  const attemptedReconciliations = useRef(new Set<string>())
  const inventoryBootstrapSent = useRef(false)

  useEffect(() => {
    if (!runtime || runtime.role !== "MASTER" || runtime.status !== "connected") {
      inventoryBootstrapSent.current = false
      return
    }

    if (runtime.inventoryState?.initialized) {
      inventoryBootstrapSent.current = true
      return
    }
    if (inventoryBootstrapSent.current) return

    inventoryBootstrapSent.current = true
    const sent = runtime.initializeInventory(partyInventory, groundInventory, { partyDepots: partyDepotState?.partyDepots, carryCapacity: partyDepotState?.partyCarryCapacity, partyInventoryAccessible: partyDepotState?.partyInventoryAccessible })
    if (!sent) inventoryBootstrapSent.current = false
  }, [
    groundInventory,
    partyDepotState?.partyDepots,
    partyInventory,
    runtime?.initializeInventory,
    runtime?.inventoryState?.initialized,
    runtime?.role,
    runtime?.status,
  ])

  useEffect(() => {
    attemptedReconciliations.current.clear()

    if (runtime?.role !== "MASTER") {
      setLegacyImportState("regular")
      return
    }

    let cancelled = false
    setLegacyImportState("checking")

    void getSessionHomebrew(campaignId, { bootstrapOnly: true })
      .then((catalog) => {
        if (cancelled) return
        const isLegacyImport = catalog.assets.some(
          (asset) =>
            asset.type === LEGACY_SESSION_BOOTSTRAP_ASSET_TYPE &&
            asset.sourceId === LEGACY_SESSION_BOOTSTRAP_ASSET_SOURCE,
        )
        setLegacyImportState(isLegacyImport ? "legacy" : "regular")
      })
      .catch((error) => {
        if (cancelled) return
        console.error("[session-runtime] failed to identify legacy session import", error)
        setLegacyImportState("regular")
      })

    return () => {
      cancelled = true
    }
  }, [campaignId, runtime?.role])

  useEffect(() => {
    if (!runtime || runtime.role !== "MASTER") return
    const masterRuntime = runtime

    function handleMemberKick(event: Event) {
      const detail = (event as CustomEvent<SessionMemberKickDetail>).detail
      if (
        !detail ||
        detail.campaignId !== campaignId ||
        masterRuntime.status !== "connected"
      ) return

      const sent = masterRuntime.dispatchCharacterLifecycleOperation({
        type: "session.member.kick",
        characterId: "session",
        userId: detail.userId,
      })
      if (!sent) {
        console.error("[session-runtime] failed to send live member kick", detail)
      }
    }

    window.addEventListener(SESSION_MEMBER_KICK_EVENT, handleMemberKick)
    return () => {
      window.removeEventListener(SESSION_MEMBER_KICK_EVENT, handleMemberKick)
    }
  }, [
    campaignId,
    runtime?.dispatchCharacterLifecycleOperation,
    runtime?.role,
    runtime?.status,
  ])

  useEffect(() => {
    if (
      !runtime ||
      runtime.status !== "connected" ||
      runtime.role !== "MASTER" ||
      !runtime.characterSnapshotReady ||
      !runtime.runtimeConfigSnapshot ||
      visibleCharacters.length === 0
    ) {
      return
    }

    const configuredIds = new Set(
      runtime.runtimeConfigSnapshot.config.characters.map(
        (character) => character.characterId,
      ),
    )

    const seeds = visibleCharacters.filter((character) =>
      configuredIds.has(character.get("id")),
    )

    for (const character of seeds) {
      const characterId = character.get("id")
      if (runtime.sessionCharactersById[characterId]) continue

      runtime.dispatchCharacterLifecycleOperation({
        type: "character.session.add",
        characterId,
        character: character.toJSON(),
        origin: "bootstrap",
      })
    }
  }, [
    runtime?.characterSnapshotReady,
    runtime?.dispatchCharacterLifecycleOperation,
    runtime?.role,
    runtime?.runtimeConfigSnapshot,
    runtime?.sessionCharactersById,
    runtime?.status,
    visibleCharacters,
  ])

  useEffect(() => {
    if (
      !runtime ||
      runtime.status !== "connected" ||
      runtime.role !== "MASTER" ||
      !runtime.characterSnapshotReady ||
      !runtime.runtimeConfigSnapshot ||
      legacyImportState !== "legacy" ||
      visibleCharacters.length === 0
    ) {
      return
    }

    const configuredIds = new Set(
      runtime.runtimeConfigSnapshot.config.characters.map(
        (character) => character.characterId,
      ),
    )
    const canonicalCharacters = visibleCharacters.filter((character) =>
      configuredIds.has(character.get("id")),
    )
    if (canonicalCharacters.length === 0) return

    const canonicalBySignature = uniqueCharacterIdsBySignature(
      canonicalCharacters.map((character) => ({
        characterId: character.get("id"),
        character: character.toJSON(),
      })),
    )
    const sessionOnlyBySignature = uniqueCharacterIdsBySignature(
      Object.values(runtime.abilitiesByCharacterId)
        .filter((state) => state.initialized)
        .filter((state) => !configuredIds.has(state.characterId))
        .filter(
          (state) => runtime.sessionCharactersById[state.characterId]?.active !== false,
        )
        .map((state) => ({
          characterId: state.characterId,
          character: state.character,
        })),
    )

    const pairs: Array<{ sourceCharacterId: string; targetCharacterId: string }> = []
    for (const [signature, targetCharacterId] of canonicalBySignature) {
      const sourceCharacterId = sessionOnlyBySignature.get(signature)
      if (!sourceCharacterId || sourceCharacterId === targetCharacterId) continue

      const targetAbility = runtime.abilitiesByCharacterId[targetCharacterId]
      if (!targetAbility?.initialized) continue
      if (runtime.sessionCharactersById[targetCharacterId]?.active === false) continue

      const attemptKey = `${sourceCharacterId}->${targetCharacterId}`
      if (attemptedReconciliations.current.has(attemptKey)) continue
      pairs.push({ sourceCharacterId, targetCharacterId })
    }

    if (!pairs.length) return
    const sent = runtime.dispatchCharacterLifecycleOperation({
      type: "character.session.reconcile",
      characterId: "session",
      pairs,
    })
    if (sent) {
      for (const pair of pairs) {
        attemptedReconciliations.current.add(
          `${pair.sourceCharacterId}->${pair.targetCharacterId}`,
        )
      }
    }
  }, [
    legacyImportState,
    runtime?.abilitiesByCharacterId,
    runtime?.characterSnapshotReady,
    runtime?.dispatchCharacterLifecycleOperation,
    runtime?.role,
    runtime?.runtimeConfigSnapshot,
    runtime?.sessionCharactersById,
    runtime?.status,
    visibleCharacters,
  ])

  return null
}

function uniqueCharacterIdsBySignature(
  characters: Array<{
    characterId: string
    character: Record<string, unknown>
  }>,
): Map<string, string> {
  const grouped = new Map<string, string[]>()

  for (const entry of characters) {
    const signature = legacyCharacterIdentitySignature(entry.character)
    if (!signature) continue
    const current = grouped.get(signature) ?? []
    current.push(entry.characterId)
    grouped.set(signature, current)
  }

  return new Map(
    [...grouped.entries()].flatMap(([signature, ids]) =>
      ids.length === 1 ? [[signature, ids[0]] as const] : [],
    ),
  )
}
