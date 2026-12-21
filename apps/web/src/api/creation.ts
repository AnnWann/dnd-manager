import { LOCAL_AUTH_BYPASS } from "../auth/local-auth"
import type {
  CreationSnapshot,
  CreationState,
} from "../shared/creation/creation.types"
import { apiClient } from "./api-client"
import { notifySessionContentChanged } from "../lib/sessionEvents"

type CreationSnapshotRequest = {
  promise: Promise<CreationSnapshot>
}

const creationSnapshotCache = new Map<string, CreationSnapshot>()
const creationSnapshotRequests = new Map<string, CreationSnapshotRequest>()

export function primeCreationSnapshot(
  campaignId: string,
  snapshot: CreationSnapshot,
): void {
  creationSnapshotCache.set(campaignId, structuredClone(snapshot))
}

export function invalidateCreationSnapshot(campaignId: string): void {
  creationSnapshotCache.delete(campaignId)
  creationSnapshotRequests.delete(campaignId)
}

export async function getCreationRevision(campaignId: string): Promise<number> {
  if (LOCAL_AUTH_BYPASS) return 1
  const response = await apiClient.get<{ revision: number }>(
    `/campaigns/${encodeURIComponent(campaignId)}/creation`,
    { params: { revisionOnly: "1" } },
  )
  return response.data.revision
}

export async function getCreationSnapshot(
  campaignId: string,
  options: { force?: boolean } = {},
): Promise<CreationSnapshot> {
  if (LOCAL_AUTH_BYPASS) {
    return {
      revision: 1,
      updatedAt: new Date(0).toISOString(),
      data: {
        version: 1,
        diceRollingEnabled: true,
        progression: { mode: "xp" },
        longRestSupplies: {
          enabled: true,
          useRaceMultipliers: true,
          shortageMode: "partial",
          food: {
            enabled: true,
            portionsPerStandardRest: 1,
            amountPerPortion: 1,
            unit: "porção",
            label: "Comida",
          },
          drink: {
            enabled: false,
            portionsPerStandardRest: 1,
            amountPerPortion: 1,
            unit: "porção",
            label: "Água",
          },
        },
        characters: [],
        spells: [],
        itemCompendium: [],
        creatureCompendium: [],
        creatureFolders: [],
        customSystems: [],
      },
    }
  }

  if (!options.force) {
    const cached = creationSnapshotCache.get(campaignId)
    if (cached) return structuredClone(cached)

  }

  const pending = creationSnapshotRequests.get(campaignId)
  if (pending) return pending.promise.then((snapshot) => structuredClone(snapshot))

  const promise: Promise<CreationSnapshot> = apiClient
    .get<CreationSnapshot>(
      `/campaigns/${encodeURIComponent(campaignId)}/creation`,
    )
    .then((response) => {
      if (creationSnapshotRequests.get(campaignId)?.promise === promise) {
        const current = creationSnapshotCache.get(campaignId)
        if (!current || current.revision <= response.data.revision) {
          primeCreationSnapshot(campaignId, response.data)
        }
      }
      return structuredClone(response.data)
    })
    .finally(() => {
      if (creationSnapshotRequests.get(campaignId)?.promise === promise) {
        creationSnapshotRequests.delete(campaignId)
      }
    })

  creationSnapshotRequests.set(campaignId, { promise })
  return promise
}

export async function saveCreationSnapshot(
  campaignId: string,
  baseRevision: number,
  data: CreationState,
  options: { notifyContentChanged?: boolean } = {},
): Promise<CreationSnapshot> {
  if (LOCAL_AUTH_BYPASS) {
    const snapshot = {
      revision: Math.max(1, baseRevision + 1),
      updatedAt: new Date().toISOString(),
      data: structuredClone(data),
    }
    primeCreationSnapshot(campaignId, snapshot)
    return snapshot
  }

  const response = await apiClient.patch<CreationSnapshot>(
    `/campaigns/${encodeURIComponent(campaignId)}/creation`,
    {
      baseRevision,
      data,
    },
  )

  creationSnapshotRequests.delete(campaignId)
  primeCreationSnapshot(campaignId, response.data)
  if (options.notifyContentChanged !== false) notifySessionContentChanged()
  return response.data
}
