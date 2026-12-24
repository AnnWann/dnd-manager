import { normalizeCreatureWear, validateWearFormula } from "../../../src/shared/creatures/creatureWear.js"
import { normalizeCampaignRestRules, validateCampaignRestFormulas } from "../../../src/shared/rest/campaignRestRules.js"
import { isCriticalDamageSettings } from "../../../src/shared/session-runtime/criticalDamage.js"
import {
  CampaignMemberStatus,
  CampaignSpellApprovalStatus,
  CharacterVisibility,
  HomebrewSpellStatus,
} from "../../../generated/prisma/client.js"
import type { Prisma } from "../../../generated/prisma/client.js"
import {
  ApiError,
  handleApiError,
  jsonResponse,
  readJsonObject,
} from "../../../server/api.js"
import {
  accessCanManageCreationSection,
  getCampaignAccess,
  type CampaignAccess,
} from "../../../server/campaign-capabilities.js"
import { prisma } from "../../../server/prisma.js"
import { requireSession } from "../../../server/session.js"
import { CHARACTER_TYPES } from "../../../src/models/characters/CharacterType.js"
import { recalculateSerializedCustomSystem } from "../../../src/lib/customSystems/SerializedCustomFormulaRecalculation.js"
import type {
  CharacterCustomSystemState,
  CustomSystemDefinition,
} from "../../../src/models/customSystems/CustomSystemDefinition.js"
import type { CompendiumCreature } from "../../../src/models/creatures/CompendiumCreature.js"
import type { Itemmable } from "../../../src/models/items/item.js"
import type { Spell } from "../../../src/models/magic/spells/Spell.js"
import {
  CUSTOM_SYSTEM_SUPPRESSED_FIELD,
  reconcileConfiguredCustomSystemStates,
} from "../../../src/lib/customSystems/CustomSystemConfigurationReconciliation.js"
import {
  normalizeCampaignProgressionSettings,
} from "../../../src/shared/progression/campaignProgression.js"
import {
  normalizeLongRestSupplySettings,
} from "../../../src/shared/rest/longRestSupplySettings.js"
import type {
  CreationCharacterConfiguration,
  CreationCharacterCustomSystemConfiguration,
  CreationItemCompendiumEntry,
  CreationManagedDomains,
  CreationSnapshot,
  CreationState,
} from "../../../src/shared/creation/creation.types.js"

type RouteContext = {
  params?:
    | Promise<{ campaignId?: string }>
    | { campaignId?: string }
}

type JsonRecord = Record<string, unknown>

type CreationAsset = {
  type: string
  sourceId: string
  data: unknown
  updatedAt: Date
}

type CreationDomainAccess = {
  settings: boolean
  items: boolean
  creatures: boolean
  systems: boolean
  magic: boolean
}

const CREATION_META_TYPE = "CREATION_STATE"
const CREATION_META_SOURCE = "v1"

export async function GET(
  request: Request,
  context?: RouteContext,
): Promise<Response> {
  try {
    const session = await requireSession(request)
    const campaignId = await resolveCampaignId(request, context)
    const access = await requireCreationDocumentAccess(campaignId, session.user.id)
    const domains = resolveCreationDomainAccess(access)
    if (new URL(request.url).searchParams.get("revisionOnly") === "1") {
      const campaign = await readCreationCampaign(campaignId)
      return jsonResponse({ revision: Math.max(1, campaign.creationRevision) })
    }
    return jsonResponse(
      projectCreationSnapshot(await buildCreationSnapshot(campaignId), domains),
    )
  } catch (error) {
    return handleApiError(error)
  }
}

export async function PATCH(
  request: Request,
  context?: RouteContext,
): Promise<Response> {
  try {
    const session = await requireSession(request)
    const campaignId = await resolveCampaignId(request, context)
    const access = await requireCreationDocumentAccess(campaignId, session.user.id)
    const domains = resolveCreationDomainAccess(access)

    const body = await readJsonObject(request)
    const baseRevision = readRevision(body.baseRevision)
    const data = readCreationState(body.data)
    const currentSnapshot = await buildCreationSnapshot(campaignId)

    const systems = domains.systems
      ? data.customSystems.map(readCreationCustomSystem)
      : currentSnapshot.data.customSystems.map(readCreationCustomSystem)
    if (domains.systems) {
      ensureUniqueIds(
        systems.map((system) => system.id),
        "CREATION_SYSTEM_DUPLICATE",
        "A Criação contém ids de sistema personalizado duplicados.",
      )
    }
    const knownSystemIds = new Set(systems.map((system) => system.id))

    const incomingCharacters = domains.settings
      ? data.characters
          .map(readCreationCharacterConfiguration)
          .sort((left, right) => left.characterId.localeCompare(right.characterId))
      : []
    if (domains.settings) {
      ensureUniqueIds(
        incomingCharacters.map((character) => character.characterId),
        "CREATION_CHARACTER_DUPLICATE",
        "A Criação contém personagens duplicados.",
      )

      for (const configuration of incomingCharacters) {
        for (const installedSystem of configuration.customSystems) {
          if (!knownSystemIds.has(installedSystem.systemId)) {
            throw new ApiError(
              400,
              "CREATION_CHARACTER_SYSTEM_UNKNOWN",
              `O sistema ${installedSystem.systemId} instalado em ${configuration.characterId} não existe na Criação.`,
            )
          }
        }
      }
    }

    const itemEntries = domains.items
      ? data.itemCompendium.map(readCreationItemEntry)
      : []
    const templateIds = itemEntries.map((entry) => entry.templateId)
    if (domains.items) {
      ensureUniqueIds(
        templateIds,
        "CREATION_ITEM_DUPLICATE",
        "O compêndio contém ids de item duplicados.",
      )
    }

    const spells = domains.magic ? data.spells.map(readCreationSpell) : []
    if (domains.magic) {
      ensureUniqueIds(
        spells.map((spell) => spell.index),
        "CREATION_SPELL_DUPLICATE",
        "A Criação contém ids de magia duplicados.",
      )
    }

    const creatures = domains.creatures
      ? data.creatureCompendium.map(readCreationCreature)
      : []
    if (domains.creatures) {
      ensureUniqueIds(
        creatures.map((creature) => creature.id),
        "CREATION_CREATURE_DUPLICATE",
        "O compêndio contém ids de criatura duplicados.",
      )
    }

    const nextManagedDomains: CreationManagedDomains = {
      spells: currentSnapshot.managedDomains?.spells === true || domains.magic,
      creatureCompendium:
        currentSnapshot.managedDomains?.creatureCompendium === true || domains.creatures,
      customSystems:
        currentSnapshot.managedDomains?.customSystems === true || domains.systems,
    }
    const nextDiceRollingEnabled = domains.settings
      ? data.diceRollingEnabled !== false
      : currentSnapshot.data.diceRollingEnabled !== false
    const nextCriticalDamage = domains.settings ? data.criticalDamage : currentSnapshot.data.criticalDamage
    const nextProgression = domains.settings
      ? normalizeCampaignProgressionSettings(data.progression)
      : normalizeCampaignProgressionSettings(currentSnapshot.data.progression)
    const restRules = normalizeCampaignRestRules(domains.settings ? data.restRules : currentSnapshot.data.restRules)
    const restFormulaError = validateCampaignRestFormulas(restRules)
    if (domains.settings && restFormulaError) throw new ApiError(400, "INVALID_REST_FORMULA", restFormulaError)
    const creatureWear = normalizeCreatureWear(domains.settings ? data.creatureWear : currentSnapshot.data.creatureWear)
    const creatureWearError = creatureWear.enabled && validateWearFormula(creatureWear.formula)
    if (domains.settings && creatureWearError) throw new ApiError(400, "INVALID_CREATURE_WEAR", creatureWearError)
    const nextLongRestSupplies = domains.settings
      ? normalizeLongRestSupplySettings(data.longRestSupplies)
      : normalizeLongRestSupplySettings(currentSnapshot.data.longRestSupplies)
    const nextCreatureFolders = domains.creatures
      ? readCreatureFolders([
          ...(data.creatureFolders ?? []),
          ...creatures.flatMap((creature) =>
            creature.folder?.trim() ? [creature.folder] : [],
          ),
        ])
      : currentSnapshot.data.creatureFolders ?? []

    await prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.findUnique({
        where: { id: campaignId },
        select: {
          ownerId: true,
          creationRevision: true,
          members: {
            where: { status: CampaignMemberStatus.ACTIVE },
            select: { userId: true },
          },
          characters: {
            select: {
              characterId: true,
              character: {
                select: { data: true },
              },
            },
          },
        },
      })

      if (!campaign) {
        throw new ApiError(404, "CAMPAIGN_NOT_FOUND", "Campanha não encontrada.")
      }

      if (campaign.creationRevision !== baseRevision) {
        throw new ApiError(
          409,
          "CREATION_REVISION_CONFLICT",
          "A Criação foi alterada desde que esta edição foi iniciada.",
        )
      }

      if (domains.settings) {
        const currentCharacterIds = campaign.characters
          .map((link) => link.characterId)
          .sort((left, right) => left.localeCompare(right))

        if (
          incomingCharacters.length !== currentCharacterIds.length ||
          incomingCharacters.some(
            (character, index) => character.characterId !== currentCharacterIds[index],
          )
        ) {
          throw new ApiError(
            400,
            "CREATION_CHARACTER_SET_CHANGED",
            "A lista de personagens mudou. Recarregue a Criação antes de salvar.",
          )
        }

        const allowedOwnerIds = new Set([
          campaign.ownerId,
          ...campaign.members.map((member) => member.userId),
        ])
        const characterDataById = new Map(
          campaign.characters.map((link) => [link.characterId, link.character.data]),
        )

        for (const configuration of incomingCharacters) {
          if (!allowedOwnerIds.has(configuration.ownerId)) {
            throw new ApiError(
              400,
              "CREATION_CHARACTER_OWNER_INVALID",
              "O jogador atribuído precisa ser membro ativo da campanha.",
            )
          }

          const currentData = characterDataById.get(configuration.characterId)
          if (currentData === undefined) {
            throw new ApiError(
              400,
              "CREATION_CHARACTER_NOT_FOUND",
              "Um personagem da Criação não pertence mais à campanha.",
            )
          }

          await tx.character.update({
            where: { id: configuration.characterId },
            data: {
              ownerId: configuration.ownerId,
              data: mergeCharacterCreationConfiguration(
                currentData,
                configuration,
                systems,
              ) as never,
            },
          })

          await tx.campaignCharacter.update({
            where: {
              campaignId_characterId: {
                campaignId,
                characterId: configuration.characterId,
              },
            },
            data: {
              visibility: toDatabaseVisibility(configuration.visibility),
            },
          })
        }
      }

      if (domains.items) {
        await tx.campaignItemCompendium.deleteMany({
          where: {
            campaignId,
            ...(templateIds.length ? { templateId: { notIn: templateIds } } : {}),
          },
        })

        for (const entry of itemEntries) {
          await tx.campaignItemCompendium.upsert({
            where: {
              campaignId_templateId: {
                campaignId,
                templateId: entry.templateId,
              },
            },
            create: {
              id: crypto.randomUUID(),
              campaignId,
              templateId: entry.templateId,
              item: entry.item as never,
              custom: entry.custom,
              visibility: entry.visibility,
              createdById: session.user.id,
            },
            update: {
              item: entry.item as never,
              custom: entry.custom,
              visibility: entry.visibility,
              createdById: session.user.id,
            },
          })
        }
      }

      if (domains.magic) {
        await replaceCreationAssets(tx, {
          campaignId,
          userId: session.user.id,
          type: "SPELL",
          entries: spells.map((spell) => ({
            sourceId: spell.index,
            name: spell.name,
            data: spell,
          })),
        })
      }
      if (domains.creatures) {
        await replaceCreationAssets(tx, {
          campaignId,
          userId: session.user.id,
          type: "CREATURE",
          entries: creatures.map((creature) => ({
            sourceId: creature.id,
            name: creature.name,
            data: creature,
          })),
        })
      }
      if (domains.systems) {
        await replaceCreationAssets(tx, {
          campaignId,
          userId: session.user.id,
          type: "SYSTEM",
          entries: systems.map((system) => ({
            sourceId: system.id,
            name: system.name,
            data: system,
          })),
        })
      }

      await tx.campaignHomebrewAsset.upsert({
        where: {
          campaignId_type_sourceId: {
            campaignId,
            type: CREATION_META_TYPE,
            sourceId: CREATION_META_SOURCE,
          },
        },
        create: {
          id: crypto.randomUUID(),
          campaignId,
          type: CREATION_META_TYPE,
          sourceId: CREATION_META_SOURCE,
          name: "Creation State v1",
          data: {
            ...nextManagedDomains,
            diceRollingEnabled: nextDiceRollingEnabled,
            criticalDamage: nextCriticalDamage,
            progression: nextProgression,
            restRules,
            creatureWear,
            longRestSupplies: nextLongRestSupplies,
            creatureFolders: nextCreatureFolders,
          },
          addedById: session.user.id,
        },
        update: {
          data: {
            ...nextManagedDomains,
            diceRollingEnabled: nextDiceRollingEnabled,
            criticalDamage: nextCriticalDamage,
            progression: nextProgression,
            restRules,
            creatureWear,
            longRestSupplies: nextLongRestSupplies,
            creatureFolders: nextCreatureFolders,
          },
          addedById: session.user.id,
        },
      })

      const revisionUpdate = await tx.campaign.updateMany({
        where: {
          id: campaignId,
          creationRevision: baseRevision,
        },
        data: {
          creationRevision: { increment: 1 },
        },
      })

      if (revisionUpdate.count !== 1) {
        throw new ApiError(
          409,
          "CREATION_REVISION_CONFLICT",
          "A Criação foi alterada desde que esta edição foi iniciada.",
        )
      }
    })

    return jsonResponse(
      projectCreationSnapshot(await buildCreationSnapshot(campaignId), domains),
    )
  } catch (error) {
    return handleApiError(error)
  }
}

async function requireCreationDocumentAccess(
  campaignId: string,
  userId: string,
): Promise<CampaignAccess> {
  const access = await getCampaignAccess(campaignId, userId)
  if (!access) {
    throw new ApiError(
      403,
      "CREATION_ACCESS_FORBIDDEN",
      "Você não possui acesso ativo a esta sessão.",
    )
  }

  const domains = resolveCreationDomainAccess(access)
  if (!Object.values(domains).some(Boolean)) {
    throw new ApiError(
      403,
      "CREATION_ACCESS_FORBIDDEN",
      "Suas permissões não concedem acesso a nenhum domínio editável da Criação.",
    )
  }
  return access
}

function resolveCreationDomainAccess(
  access: CampaignAccess,
): CreationDomainAccess {
  return {
    settings: accessCanManageCreationSection(access, "settings"),
    items: accessCanManageCreationSection(access, "items"),
    creatures: accessCanManageCreationSection(access, "creatures"),
    systems: accessCanManageCreationSection(access, "systems"),
    magic: accessCanManageCreationSection(access, "magic"),
  }
}

function projectCreationSnapshot(
  snapshot: CreationSnapshot,
  access: CreationDomainAccess,
): CreationSnapshot {
  return {
    ...snapshot,
    data: {
      version: 1,
      diceRollingEnabled: snapshot.data.diceRollingEnabled,
      criticalDamage: snapshot.data.criticalDamage,
      progression: access.settings ? snapshot.data.progression : undefined,
      restRules: access.settings ? snapshot.data.restRules : undefined,
      creatureWear: access.settings ? snapshot.data.creatureWear : undefined,
      longRestSupplies: access.settings ? snapshot.data.longRestSupplies : undefined,
      characters: access.settings ? snapshot.data.characters : [],
      spells: access.magic ? snapshot.data.spells : [],
      itemCompendium: access.items ? snapshot.data.itemCompendium : [],
      creatureCompendium: access.creatures ? snapshot.data.creatureCompendium : [],
      creatureFolders: access.creatures ? snapshot.data.creatureFolders ?? [] : [],
      // Character configuration needs system definitions to install/configure
      // systems without granting permission to modify the global definitions.
      customSystems:
        access.systems || access.settings ? snapshot.data.customSystems : [],
    },
    managedDomains: {
      spells: access.magic && snapshot.managedDomains?.spells === true,
      creatureCompendium:
        access.creatures && snapshot.managedDomains?.creatureCompendium === true,
      customSystems:
        (access.systems || access.settings)
        && snapshot.managedDomains?.customSystems === true,
    },
  }
}

type CreationCatalogueDomain = "creature" | "item" | "spell" | "system"

type CreationCatalogueSelection = {
  domain: CreationCatalogueDomain
  ids?: readonly string[]
}

async function readCreationCampaign(campaignId: string) {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: {
      id: true,
      creationRevision: true,
      updatedAt: true,
    },
  })

  if (!campaign) {
    throw new ApiError(404, "CAMPAIGN_NOT_FOUND", "Campanha não encontrada.")
  }

  return campaign
}

async function buildCreationSnapshot(
  campaignId: string,
  selection?: CreationCatalogueSelection,
): Promise<CreationSnapshot> {
  const campaign = await readCreationCampaign(campaignId)
  const ids = selection?.ids
  const assetTypes = selection
    ? { creature: ["CREATURE"], item: [], spell: ["SPELL"], system: ["SYSTEM"] }[selection.domain]
    : ["SPELL", "CREATURE", "SYSTEM"]
  const [characterLinks, spellLinks, itemRows, assets] = await Promise.all([
    selection ? [] : prisma.campaignCharacter.findMany({
      where: { campaignId },
      select: {
        visibility: true,
        character: {
          select: {
            id: true,
            data: true,
            ownerId: true,
            updatedAt: true,
          },
        },
      },
      orderBy: { addedAt: "asc" },
    }),
    (selection && selection.domain !== "spell") || ids?.length === 0
      ? [] : prisma.campaignHomebrewSpell.findMany({
      where: {
        campaignId,
        status: CampaignSpellApprovalStatus.APPROVED,
        spell: {
          status: HomebrewSpellStatus.ACTIVE,
          ...(ids ? { OR: ids.map(index => ({ data: { path: ["index"], equals: index } })) } : {}),
        },
      },
      select: {
        spell: {
          select: {
            data: true,
            updatedAt: true,
          },
        },
      },
      orderBy: { submittedAt: "asc" },
    }),
    (selection && selection.domain !== "item") || ids?.length === 0
      ? [] : prisma.campaignItemCompendium.findMany({
      where: { campaignId, ...(ids ? { templateId: { in: [...ids] } } : {}) },
      select: {
        templateId: true,
        item: true,
        custom: true,
        visibility: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.campaignHomebrewAsset.findMany({
      where: {
        campaignId,
        OR: [
          { type: CREATION_META_TYPE, sourceId: CREATION_META_SOURCE },
          { type: { in: assetTypes }, ...(ids ? { sourceId: { in: [...ids] } } : {}) },
        ],
      },
      select: {
        type: true,
        sourceId: true,
        data: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "asc" },
    }) as unknown as Promise<CreationAsset[]>,
  ])

  let updatedAt = campaign.updatedAt
  const marker = assets.find(
    (asset) => asset.type === CREATION_META_TYPE && asset.sourceId === CREATION_META_SOURCE,
  )
  const markerData = asRecord(marker?.data)
  const managedDomains: CreationManagedDomains = {
    spells: markerData?.spells === true,
    creatureCompendium: markerData?.creatureCompendium === true,
    customSystems: markerData?.customSystems === true,
  }
  const diceRollingEnabled = markerData?.diceRollingEnabled !== false
  const progression = normalizeCampaignProgressionSettings(markerData?.progression)
  const longRestSupplies = normalizeLongRestSupplySettings(markerData?.longRestSupplies)
  const creatureFolders = readCreatureFolders(markerData?.creatureFolders)

  const characters = characterLinks.map((link) => {
    updatedAt = laterDate(updatedAt, link.character.updatedAt)
    return toCreationCharacter(
      link.character.id,
      link.character.ownerId,
      link.visibility,
      link.character.data,
    )
  })

  for (const asset of assets) updatedAt = laterDate(updatedAt, asset.updatedAt)

  const spellAssets = assets.filter((asset) => asset.type === "SPELL")
  const spells = managedDomains.spells
    ? spellAssets.map((asset) => asset.data as Spell)
    : spellLinks.map((link) => {
        updatedAt = laterDate(updatedAt, link.spell.updatedAt)
        return link.spell.data as unknown as Spell
      })

  const itemCompendium: CreationItemCompendiumEntry[] = itemRows.map((entry) => {
    updatedAt = laterDate(updatedAt, entry.updatedAt)
    return {
      templateId: entry.templateId,
      item: entry.item as unknown as Itemmable,
      custom: entry.custom,
      visibility: entry.visibility === "MASTER" ? "MASTER" : "PUBLIC",
    }
  })

  const creatureCompendium = managedDomains.creatureCompendium
    ? assets
        .filter((asset) => asset.type === "CREATURE")
        .map((asset) => asset.data as CompendiumCreature)
    : []

  const customSystems = managedDomains.customSystems
    ? assets
        .filter((asset) => asset.type === "SYSTEM")
        .map((asset) => asset.data as CustomSystemDefinition)
    : []

  const data: CreationState = {
    version: 1,
    diceRollingEnabled,
    criticalDamage: isCriticalDamageSettings(markerData?.criticalDamage) ? markerData.criticalDamage : undefined,
    progression,
    restRules: normalizeCampaignRestRules(markerData?.restRules),
    creatureWear: normalizeCreatureWear(markerData?.creatureWear),
    longRestSupplies,
    characters,
    spells,
    itemCompendium,
    creatureCompendium,
    creatureFolders,
    customSystems,
  }

  return {
    revision: Math.max(1, campaign.creationRevision),
    updatedAt: updatedAt.toISOString(),
    data,
    managedDomains,
  }
}

async function replaceCreationAssets(
  tx: Prisma.TransactionClient,
  input: {
    campaignId: string
    userId: string
    type: "SPELL" | "CREATURE" | "SYSTEM"
    entries: Array<{
      sourceId: string
      name: string
      data: unknown
    }>
  },
): Promise<void> {
  const sourceIds = input.entries.map((entry) => entry.sourceId)
  ensureUniqueIds(
    sourceIds,
    "CREATION_ASSET_DUPLICATE",
    `A Criação contém ids duplicados no domínio ${input.type}.`,
  )

  await tx.campaignHomebrewAsset.deleteMany({
    where: {
      campaignId: input.campaignId,
      type: input.type,
      ...(sourceIds.length ? { sourceId: { notIn: sourceIds } } : {}),
    },
  })

  for (const entry of input.entries) {
    await tx.campaignHomebrewAsset.upsert({
      where: {
        campaignId_type_sourceId: {
          campaignId: input.campaignId,
          type: input.type,
          sourceId: entry.sourceId,
        },
      },
      create: {
        id: crypto.randomUUID(),
        campaignId: input.campaignId,
        type: input.type,
        sourceId: entry.sourceId,
        name: entry.name,
        data: entry.data as never,
        addedById: input.userId,
      },
      update: {
        name: entry.name,
        data: entry.data as never,
        addedById: input.userId,
      },
    })
  }
}

function readRevision(value: unknown): number {
  if (!Number.isInteger(value) || Number(value) < 1) {
    throw new ApiError(
      400,
      "CREATION_REVISION_INVALID",
      "A revisão base da Criação é inválida.",
    )
  }
  return Number(value)
}

function readCreatureFolders(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const byKey = new Map<string, string>()
  for (const entry of value) {
    if (typeof entry !== "string") continue
    const normalized = entry.trim().replace(/\s+/g, " ")
    if (!normalized) continue
    const key = normalized.toLocaleLowerCase("pt-BR")
    if (!byKey.has(key)) byKey.set(key, normalized)
  }
  return [...byKey.values()].sort((left, right) =>
    left.localeCompare(right, "pt-BR"),
  )
}

function readCreationState(value: unknown): CreationState {
  const state = asRecord(value)
  if (
    !state ||
    state.version !== 1 ||
    !Array.isArray(state.characters) ||
    !Array.isArray(state.spells) ||
    !Array.isArray(state.itemCompendium) ||
    !Array.isArray(state.creatureCompendium) ||
    (
      state.creatureFolders !== undefined &&
      (
        !Array.isArray(state.creatureFolders) ||
        state.creatureFolders.some((entry) => typeof entry !== "string")
      )
    ) ||
    !Array.isArray(state.customSystems) ||
    (
      state.criticalDamage !== undefined && !isCriticalDamageSettings(state.criticalDamage)
    ) ||
    (
      state.diceRollingEnabled !== undefined
      && typeof state.diceRollingEnabled !== "boolean"
    )
  ) {
    throw new ApiError(
      400,
      "CREATION_STATE_INVALID",
      "O estado de Criação é inválido.",
    )
  }
  return {
    ...(state as unknown as CreationState),
    diceRollingEnabled: state.diceRollingEnabled !== false,
    progression: normalizeCampaignProgressionSettings(state.progression),
    restRules: normalizeCampaignRestRules(state.restRules),
    creatureWear: normalizeCreatureWear(state.creatureWear),
    longRestSupplies: normalizeLongRestSupplySettings(state.longRestSupplies),
    creatureFolders: readCreatureFolders(state.creatureFolders),
  }
}

function readCreationCharacterConfiguration(
  value: unknown,
): CreationCharacterConfiguration {
  const configuration = asRecord(value)
  if (!configuration) {
    throw new ApiError(
      400,
      "CREATION_CHARACTER_INVALID",
      "Configuração de personagem inválida.",
    )
  }

  const characterId = readRequiredString(configuration.characterId)
  const ownerId = readRequiredString(configuration.ownerId)
  const type = readRequiredString(configuration.type)
  if (!CHARACTER_TYPES.some((candidate) => candidate === type)) {
    throw new ApiError(
      400,
      "CREATION_CHARACTER_TYPE_INVALID",
      "Tipo de personagem inválido.",
    )
  }

  const visibility = configuration.visibility
  if (
    visibility !== "private" &&
    visibility !== "party" &&
    visibility !== "master"
  ) {
    throw new ApiError(
      400,
      "CREATION_VISIBILITY_INVALID",
      "Visibilidade de personagem inválida.",
    )
  }

  if (typeof configuration.unique !== "boolean") {
    throw new ApiError(
      400,
      "CREATION_CHARACTER_UNIQUE_INVALID",
      "A configuração de unicidade do personagem é inválida.",
    )
  }

  if (
    !Array.isArray(configuration.hiddenCharacterTabs) ||
    configuration.hiddenCharacterTabs.some((entry) => typeof entry !== "string")
  ) {
    throw new ApiError(
      400,
      "CREATION_CHARACTER_TABS_INVALID",
      "As abas ocultas do personagem são inválidas.",
    )
  }

  if (!Array.isArray(configuration.customSystems)) {
    throw new ApiError(
      400,
      "CREATION_CHARACTER_SYSTEMS_INVALID",
      "A configuração de sistemas personalizados do personagem é inválida.",
    )
  }

  const customSystems = configuration.customSystems.map(
    readCreationCharacterCustomSystemConfiguration,
  )
  ensureUniqueIds(
    customSystems.map((entry) => entry.systemId),
    "CREATION_CHARACTER_SYSTEM_DUPLICATE",
    "O personagem possui o mesmo sistema personalizado mais de uma vez.",
  )

  return {
    characterId,
    ownerId,
    type: type as CreationCharacterConfiguration["type"],
    visibility,
    unique: configuration.unique,
    hiddenCharacterTabs: configuration.hiddenCharacterTabs,
    customSystems,
  }
}

function readCreationCharacterCustomSystemConfiguration(
  value: unknown,
): CreationCharacterCustomSystemConfiguration {
  const state = asRecord(value)
  if (!state) {
    throw new ApiError(
      400,
      "CREATION_CHARACTER_SYSTEM_INVALID",
      "Configuração de sistema personalizado inválida.",
    )
  }

  const systemId = readRequiredString(state.systemId)
  if (
    typeof state.systemVersion !== "number" ||
    !Number.isInteger(state.systemVersion) ||
    state.systemVersion < 1
  ) {
    throw new ApiError(
      400,
      "CREATION_CHARACTER_SYSTEM_VERSION_INVALID",
      "A versão instalada do sistema personalizado precisa ser um inteiro positivo.",
    )
  }

  if (typeof state.enabled !== "boolean") {
    throw new ApiError(
      400,
      "CREATION_CHARACTER_SYSTEM_ENABLED_INVALID",
      "O estado habilitado do sistema personalizado é inválido.",
    )
  }

  const configuration: CreationCharacterCustomSystemConfiguration = {
    systemId,
    systemVersion: state.systemVersion,
    enabled: state.enabled,
  }

  if (state.suppressed !== undefined) {
    if (typeof state.suppressed !== "boolean") {
      throw new ApiError(
        400,
        "CREATION_CHARACTER_SYSTEM_SUPPRESSED_INVALID",
        "O estado de remoção do sistema personalizado é inválido.",
      )
    }
    configuration.suppressed = state.suppressed
  }

  if (state.abilityAcquisitionExceptions !== undefined) {
    const exceptions = asRecord(state.abilityAcquisitionExceptions)
    if (!exceptions) {
      throw new ApiError(
        400,
        "CREATION_CHARACTER_SYSTEM_EXCEPTIONS_INVALID",
        "As exceções de aquisição de habilidades do sistema são inválidas.",
      )
    }
    configuration.abilityAcquisitionExceptions =
      exceptions as CreationCharacterCustomSystemConfiguration["abilityAcquisitionExceptions"]
  }

  if (state.formulaOverrides !== undefined) {
    const formulas = asRecord(state.formulaOverrides)
    if (!formulas || Object.keys(formulas).length > 200 || Object.entries(formulas).some(
      ([key, value]) => !/^(?:field:[^:]+|resourceMaximum:[^:]+|abilityField:[^:]+:[^:]+)$/.test(key)
        || key.length > 500 || typeof value !== "string" || value.length > 2048,
    )) {
      throw new ApiError(400, "CREATION_CHARACTER_SYSTEM_FORMULAS_INVALID", "As exceções de fórmulas são inválidas.")
    }
    configuration.formulaOverrides = formulas as Record<string, string>
  }

  if (state.installationSource !== undefined) {
    if (
      state.installationSource !== "master" &&
      state.installationSource !== "automatic"
    ) {
      throw new ApiError(
        400,
        "CREATION_CHARACTER_SYSTEM_SOURCE_INVALID",
        "A origem de instalação do sistema personalizado é inválida.",
      )
    }
    configuration.installationSource = state.installationSource
  }

  return configuration
}

function readCreationItemEntry(value: unknown): CreationItemCompendiumEntry {
  const entry = asRecord(value)
  if (!entry) {
    throw new ApiError(400, "CREATION_ITEM_INVALID", "Item do compêndio inválido.")
  }

  const templateId = readRequiredString(entry.templateId)
  const item = asRecord(entry.item)
  if (!item || readRequiredString(item.id) !== templateId) {
    throw new ApiError(
      400,
      "CREATION_ITEM_ID_INVALID",
      "O id do item precisa corresponder ao id do template.",
    )
  }
  readRequiredString(item.name)

  if (typeof entry.custom !== "boolean") {
    throw new ApiError(
      400,
      "CREATION_ITEM_CUSTOM_INVALID",
      "A flag custom do item é inválida.",
    )
  }

  if (entry.visibility !== "PUBLIC" && entry.visibility !== "MASTER") {
    throw new ApiError(
      400,
      "CREATION_ITEM_VISIBILITY_INVALID",
      "A visibilidade do item é inválida.",
    )
  }

  return {
    templateId,
    item: item as unknown as Itemmable,
    custom: entry.custom,
    visibility: entry.visibility,
  }
}

function readCreationSpell(value: unknown): Spell {
  const spell = asRecord(value)
  if (!spell) {
    throw new ApiError(400, "CREATION_SPELL_INVALID", "Magia de Criação inválida.")
  }
  const index = readRequiredString(spell.index)
  const name = readRequiredString(spell.name)
  return {
    ...spell,
    index,
    name,
  } as unknown as Spell
}

function readCreationCreature(value: unknown): CompendiumCreature {
  const creature = asRecord(value)
  if (!creature) {
    throw new ApiError(400, "CREATION_CREATURE_INVALID", "Criatura de Criação inválida.")
  }
  const id = readRequiredString(creature.id)
  const name = readRequiredString(creature.name)
  return {
    ...creature,
    id,
    name,
  } as unknown as CompendiumCreature
}

function readCreationCustomSystem(value: unknown): CustomSystemDefinition {
  const system = asRecord(value)
  if (!system) {
    throw new ApiError(400, "CREATION_SYSTEM_INVALID", "Sistema de Criação inválido.")
  }

  const id = readRequiredString(system.id)
  const name = readRequiredString(system.name)
  if (
    typeof system.version !== "number" ||
    !Number.isInteger(system.version) ||
    system.version < 1
  ) {
    throw new ApiError(
      400,
      "CREATION_SYSTEM_VERSION_INVALID",
      "A versão do sistema personalizado precisa ser um inteiro positivo.",
    )
  }

  for (const field of ["fields", "resources", "abilityTypes", "collections", "panels", "automations"] as const) {
    if (!Array.isArray(system[field])) {
      throw new ApiError(
        400,
        "CREATION_SYSTEM_STRUCTURE_INVALID",
        `O campo ${field} do sistema personalizado precisa ser uma lista.`,
      )
    }
  }

  for (const field of ["itemTypes", "nativeStatOverrides", "actions", "standardActionOverrides"] as const) {
    if (system[field] !== undefined && !Array.isArray(system[field])) {
      throw new ApiError(
        400,
        "CREATION_SYSTEM_STRUCTURE_INVALID",
        `O campo ${field} do sistema personalizado precisa ser uma lista.`,
      )
    }
  }

  if (
    system.tags !== undefined &&
    (!Array.isArray(system.tags) || system.tags.some((tag) => typeof tag !== "string"))
  ) {
    throw new ApiError(
      400,
      "CREATION_SYSTEM_TAGS_INVALID",
      "As tags do sistema personalizado são inválidas.",
    )
  }

  if (
    system.hiddenFromSheet !== undefined &&
    typeof system.hiddenFromSheet !== "boolean"
  ) {
    throw new ApiError(
      400,
      "CREATION_SYSTEM_VISIBILITY_INVALID",
      "A configuração hiddenFromSheet do sistema personalizado é inválida.",
    )
  }

  return {
    ...system,
    id,
    name,
    version: system.version,
  } as unknown as CustomSystemDefinition
}

function mergeCharacterCreationConfiguration(
  rawData: unknown,
  configuration: CreationCharacterConfiguration,
  definitions: CustomSystemDefinition[],
): JsonRecord {
  const data = asRecord(rawData) ?? {}
  const sheet = asRecord(data.sheet) ?? {}
  const owner = asRecord(data.owner) ?? {}
  const currentSystems = (Array.isArray(sheet.customSystems)
    ? sheet.customSystems
    : []) as CharacterCustomSystemState[]
  const reconciledSystems = reconcileConfiguredCustomSystemStates(
    currentSystems,
    configuration.customSystems,
    definitions,
  )

  const merged = {
    ...data,
    unique: configuration.unique,
    owner: {
      ...owner,
      id: configuration.ownerId,
    },
    sheet: {
      ...sheet,
      type: configuration.type,
      hiddenCharacterTabs: configuration.hiddenCharacterTabs,
      customSystems: reconciledSystems,
    },
  }

  // Persist materialized formula values alongside configuration exceptions.
  // Without this, Creation can preview a changed value while the live sheet
  // still reads the previous value (and stale dependent resource maxima).
  const definitionsById = new Map(definitions.map((definition) => [definition.id, definition]))
  return {
    ...merged,
    sheet: {
      ...merged.sheet,
      customSystems: reconciledSystems.map((state) =>
        recalculateSerializedCustomSystem(
          state,
          definitionsById.get(state.systemId),
          merged as Parameters<typeof recalculateSerializedCustomSystem>[2],
        ),
      ),
    },
  }
}

function toCreationCharacter(
  characterId: string,
  ownerId: string,
  visibility: CharacterVisibility,
  rawData: unknown,
): CreationCharacterConfiguration {
  const data = asRecord(rawData) ?? {}
  const sheet = asRecord(data.sheet) ?? {}
  const customSystems = Array.isArray(sheet.customSystems)
    ? sheet.customSystems
        .map(toCustomSystemConfiguration)
        .filter(
          (
            entry,
          ): entry is CreationCharacterCustomSystemConfiguration => Boolean(entry),
        )
    : []

  return {
    characterId,
    type:
      typeof sheet.type === "string" &&
      CHARACTER_TYPES.some((candidate) => candidate === sheet.type)
        ? sheet.type as CreationCharacterConfiguration["type"]
        : "pc",
    visibility: toCreationVisibility(visibility),
    unique: typeof data.unique === "boolean" ? data.unique : false,
    ownerId,
    hiddenCharacterTabs: Array.isArray(sheet.hiddenCharacterTabs)
      ? sheet.hiddenCharacterTabs.filter(
          (entry): entry is string => typeof entry === "string",
        )
      : [],
    customSystems,
  }
}

function toCustomSystemConfiguration(
  value: unknown,
): CreationCharacterCustomSystemConfiguration | null {
  const state = asRecord(value)
  if (!state || typeof state.systemId !== "string") return null

  const configuration: CreationCharacterCustomSystemConfiguration = {
    systemId: state.systemId,
    systemVersion:
      typeof state.systemVersion === "number" &&
      Number.isInteger(state.systemVersion) &&
      state.systemVersion >= 1
        ? state.systemVersion
        : 1,
    enabled: state.enabled !== false,
  }

  const fields = asRecord(state.fields)
  if (state.enabled === false && fields?.[CUSTOM_SYSTEM_SUPPRESSED_FIELD] === true) {
    configuration.suppressed = true
  }

  if (
    state.abilityAcquisitionExceptions &&
    typeof state.abilityAcquisitionExceptions === "object" &&
    !Array.isArray(state.abilityAcquisitionExceptions)
  ) {
    configuration.abilityAcquisitionExceptions =
      state.abilityAcquisitionExceptions as CreationCharacterCustomSystemConfiguration["abilityAcquisitionExceptions"]
  }

  if (state.formulaOverrides && typeof state.formulaOverrides === "object" && !Array.isArray(state.formulaOverrides)) {
    configuration.formulaOverrides = state.formulaOverrides as Record<string, string>
  }

  if (
    state.installationSource === "master" ||
    state.installationSource === "automatic"
  ) {
    configuration.installationSource = state.installationSource
  }

  return configuration
}

function toCreationVisibility(
  value: CharacterVisibility,
): CreationCharacterConfiguration["visibility"] {
  if (value === CharacterVisibility.PRIVATE) return "private"
  if (value === CharacterVisibility.MASTER) return "master"
  return "party"
}

function toDatabaseVisibility(
  value: CreationCharacterConfiguration["visibility"],
): CharacterVisibility {
  if (value === "private") return CharacterVisibility.PRIVATE
  if (value === "master") return CharacterVisibility.MASTER
  return CharacterVisibility.PARTY
}

function ensureUniqueIds(
  ids: string[],
  code: string,
  message: string,
): void {
  if (new Set(ids).size !== ids.length) {
    throw new ApiError(400, code, message)
  }
}

function readRequiredString(value: unknown): string {
  const normalized = typeof value === "string" ? value.trim() : ""
  if (!normalized) {
    throw new ApiError(
      400,
      "CREATION_FIELD_REQUIRED",
      "Um campo obrigatório da Criação está vazio.",
    )
  }
  return normalized
}

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : null
}

function laterDate(left: Date, right: Date): Date {
  return right > left ? right : left
}

async function resolveCampaignId(
  request: Request,
  context?: RouteContext,
): Promise<string> {
  const params = context?.params ? await context.params : undefined
  const fromContext = params?.campaignId?.trim()
  if (fromContext) return fromContext

  const match = new URL(request.url).pathname.match(/\/api\/campaigns\/([^/]+)/)
  if (match?.[1]) return decodeURIComponent(match[1])

  throw new ApiError(
    400,
    "CAMPAIGN_ID_REQUIRED",
    "O identificador da campanha não foi informado.",
  )
}

/** Shared, permission-projected read model for trusted server integrations. */
export async function readPublishedCreation(
  campaignId: string,
  userId: string,
  selection?: CreationCatalogueSelection,
): Promise<CreationSnapshot> {
  const access = await requireCreationDocumentAccess(campaignId, userId)
  return projectCreationSnapshot(
    await buildCreationSnapshot(campaignId, selection),
    resolveCreationDomainAccess(access),
  )
}

/** Catalogue search needs labels only. Item and asset rules stay in Postgres. */
export async function readPublishedCreationCatalogueLabels(
  campaignId: string,
  userId: string,
  domain: CreationCatalogueDomain,
): Promise<{ revision: number; rows: { id: string; name: string }[] }> {
  const access = resolveCreationDomainAccess(
    await requireCreationDocumentAccess(campaignId, userId),
  )
  const campaign = await readCreationCampaign(campaignId)
  const revision = Math.max(1, campaign.creationRevision)
  const permitted = {
    creature: access.creatures,
    item: access.items,
    spell: access.magic,
    system: access.systems || access.settings,
  }[domain]
  if (!permitted) return { revision, rows: [] }

  if (domain === "item") {
    const rows = await prisma.$queryRaw<{ id: string; name: string }[]>`
      SELECT "templateId" AS id, COALESCE(item->>'name', "templateId") AS name
      FROM campaign_item_compendium WHERE "campaignId" = ${campaignId}
    `
    return { revision, rows }
  }

  const marker = await prisma.campaignHomebrewAsset.findFirst({
    where: { campaignId, type: CREATION_META_TYPE, sourceId: CREATION_META_SOURCE },
    select: { data: true },
  })
  const managed = asRecord(marker?.data)
  const [type, idField, managedField] = {
    creature: ["CREATURE", "id", "creatureCompendium"],
    spell: ["SPELL", "index", "spells"],
    system: ["SYSTEM", "id", "customSystems"],
  }[domain]
  if (managed?.[managedField] !== true) {
    if (domain !== "spell") return { revision, rows: [] }
    const snapshot = await buildCreationSnapshot(campaignId, { domain })
    return {
      revision: snapshot.revision,
      rows: snapshot.data.spells.map(spell => ({
        id: spell.index,
        name: spell.displayName ?? spell.name,
      })),
    }
  }

  const rows = await prisma.$queryRaw<{ id: string; name: string }[]>`
    SELECT COALESCE(data->>${idField}::text, "sourceId") AS id,
           COALESCE(
             CASE WHEN ${domain}::text = 'spell' THEN data->>'displayName' END,
             data->>'name',
             "sourceId"
           ) AS name
    FROM campaign_homebrew_asset
    WHERE "campaignId" = ${campaignId} AND type::text = ${type}
    ORDER BY "createdAt" ASC
  `
  return { revision, rows }
}
