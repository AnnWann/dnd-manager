import type { Itemmable } from "./item"
import { isBagOfHoldingItem } from "./item"
import { getItemStackWeightKg } from "./itemWeight"
import { getStandardItemVolumeLiters, STANDARD_CONTAINER_SIZES } from "./standardItemVolumes"
import { getItemOccupiedSlots } from "./itemPocketability"

export type CompartmentSizeUnit = "slots" | "liters"
export type Subcompartment = {
  id: string
  name: string
  unit: CompartmentSizeUnit | "units"
  capacity: number
}
export type ItemCompartment = {
  unit: CompartmentSizeUnit
  capacity: number
  /** null means unlimited weight; zero is a real limit. */
  maxWeightKg: number | null
  /** Extradimensional storage doesn't add contents to carried weight. */
  extradimensional?: boolean
  /** Contents do not add carried weight; space and internal limits still apply. */
  ignoreContentsWeight?: boolean
  subcompartments?: Subcompartment[]
  /** Legacy contents may remain in the main space while divisions are configured. */
  allowUnassigned?: boolean
}

export const storageUnitLabel = (unit: CompartmentSizeUnit | "units") => unit === "slots" ? "slots" : unit === "units" ? "unidades" : "L"
export const subcompartmentDestinationId = (containerId: string, sectionId: string) => `subcompartment:${JSON.stringify([containerId, sectionId])}`

export function getCompartmentDestinations(items: Itemmable[]) {
  return items.filter(isCompartment).flatMap(container => {
    const config = getItemCompartment(container)!
    return [
      { id: container.id, container, section: undefined as Subcompartment | undefined, config, name: container.name },
      ...(config.subcompartments ?? []).map(section => ({
        id: subcompartmentDestinationId(container.id, section.id), container, section,
        config: { unit: section.unit, capacity: section.capacity, maxWeightKg: null },
        name: `${container.name} / ${section.name}`,
      })),
    ]
  })
}

export function getItemStorageDestinationId(item: Itemmable, items: Itemmable[]) {
  const containerId = getItemContainerId(item, items)
  return containerId && item.containerSectionId ? subcompartmentDestinationId(containerId, item.containerSectionId) : containerId
}

/** Ready-to-edit example: physical shell, independent item-count capacities. */
export function withQuiverSubcompartments(item: Itemmable): Itemmable {
  const previous = getItemCompartment(item)?.subcompartments ?? []
  return { ...item, weight: 0.9, compartment: {
    unit: "slots", capacity: 0, maxWeightKg: null, ignoreContentsWeight: true, extradimensional: true,
    allowUnassigned: false,
    subcompartments: [
      { id: previous[0]?.id ?? crypto.randomUUID(), name: "Menor — flechas e virotes", unit: "units", capacity: 60 },
      { id: previous[1]?.id ?? crypto.randomUUID(), name: "Médio — azagaias", unit: "units", capacity: 18 },
      { id: previous[2]?.id ?? crypto.randomUUID(), name: "Maior — arcos, bastões e lanças", unit: "units", capacity: 6 },
    ],
  } }
}

export const BAG_OF_HOLDING_COMPARTMENT: ItemCompartment = {
  unit: "liters",
  capacity: 1812,
  maxWeightKg: 226,
  extradimensional: true,
}
const EPSILON = 0.000001

export function getItemCompartment(item: Itemmable): ItemCompartment | undefined {
  if (isBagOfHoldingItem(item)) return BAG_OF_HOLDING_COMPARTMENT
  if (item.compartment) return item.compartment
  // Pre-existing standard bags, sacks and containers lack saved compartment
  // data. Recognize them without migrating or rewriting the inventory.
  const source = item.compendiumItemId ?? item.id
  if (!source.startsWith("compendium-")) return undefined
  const standard = STANDARD_CONTAINER_SIZES[source.slice("compendium-".length)]
  if (!standard) return undefined
  return { unit: "liters", capacity: standard.capacityLiters, maxWeightKg: standard.maxWeightKg }
}

export function isCompartment(item: Itemmable): boolean {
  return Boolean(getItemCompartment(item))
}

/** Legacy inventories put all bag contents in the first bag. */
export function getItemContainerId(item: Itemmable, items: Itemmable[]): string | undefined {
  if (item.containerId) return item.containerId
  if (!item.insideBagOfHolding || isBagOfHoldingItem(item)) return undefined
  return items.find(entry => isBagOfHoldingItem(entry) && entry.id !== item.id)?.id
}

export function isInsideCompartment(item: Itemmable, containerId: string, items: Itemmable[]): boolean {
  const map = new Map(items.map(entry => [entry.id, entry]))
  const visited = new Set<string>([item.id])
  let id = getItemContainerId(item, items)
  while (id) {
    if (id === containerId) return true
    if (visited.has(id)) return false
    visited.add(id)
    const parent = map.get(id)
    if (!parent) return false
    id = getItemContainerId(parent, items)
  }
  return false
}

export function getCompartmentContents(items: Itemmable[], containerId: string): Itemmable[] {
  return items.filter(item => getItemContainerId(item, items) === containerId && item.id !== containerId)
}

/** Slot mode is configurable; liters are always per item. */
export function getItemOccupiedSize(
  item: Itemmable,
  unit: CompartmentSizeUnit,
  inventory?: Itemmable[],
): number {
  if (unit === "slots") return getItemOccupiedSlots(item)
  return getPackedVolumeLiters(item, inventory, new Set())
}

/**
 * The contents of an ordinary bag occupy space in an outer bag too. Rigid
 * containers already include their interior in their exterior dimensions,
 * whereas flexible bags expand around their contents. An extradimensional
 * Bag of Holding only consumes its own exterior volume.
 */
function getPackedVolumeLiters(
  item: Itemmable,
  inventory: Itemmable[] | undefined,
  visited: Set<string>,
): number {
  const ownVolume = Math.max(0, item.volumeLiters ?? getStandardItemVolumeLiters(item) ?? 1)
    * Math.max(0, item.quantity ?? 1)
  const container = getItemCompartment(item)
  if (!inventory || !container || container.extradimensional || visited.has(item.id)) return ownVolume
  const nextVisited = new Set(visited)
  nextVisited.add(item.id)
  const contentVolume = getCompartmentContents(inventory, item.id)
    .reduce((sum, child) => sum + getPackedVolumeLiters(child, inventory, nextVisited), 0)
  const source = item.compendiumItemId ?? item.id
  const rigid = [
    "barrel", "basket", "bucket", "chest", "glass-bottle",
    "flask", "jug", "iron-pot", "vial", "crossbow-bolt-case",
    "map-case", "quiver",
  ].some(id => source === `compendium-${id}`)
  return rigid ? Math.max(ownVolume, contentVolume) : ownVolume + contentVolume
}

export function getCompartmentUsage(items: Itemmable[], container: Itemmable, sectionId?: string): {
  size: number
  weightKg: number
  items: number
} {
  const parentConfig = getItemCompartment(container)
  const config = sectionId ? parentConfig?.subcompartments?.find(section => section.id === sectionId) : parentConfig
  if (!config) return { size: 0, weightKg: 0, items: 0 }
  const children = getCompartmentContents(items, container.id).filter(item => !sectionId || item.containerSectionId === sectionId)
  // The main space and each division have separate capacities, while the
  // container's weight limit still covers everything inside it.
  const sizedChildren = !sectionId && parentConfig?.subcompartments?.length
    ? children.filter(item => !item.containerSectionId)
    : children
  return {
    size: sizedChildren.reduce((sum, item) => sum + (config.unit === "units"
      ? (Number.isFinite(item.quantity ?? 1) && (item.quantity ?? 1) >= 0 ? item.quantity ?? 1 : Infinity)
      : getItemOccupiedSize(item, config.unit, items)), 0),
    weightKg: children.reduce((sum, item) => sum + getPhysicalItemWeight(item, items, new Set([container.id])), 0),
    items: children.length,
  }
}

function getPhysicalItemWeight(item: Itemmable, items: Itemmable[], visited: Set<string>): number {
  if (visited.has(item.id)) return 0
  const updatedVisited = new Set(visited)
  updatedVisited.add(item.id)
  const compartment = getItemCompartment(item)
  const contents = compartment?.extradimensional || compartment?.ignoreContentsWeight
    ? 0
    : getCompartmentContents(items, item.id)
      .reduce((sum, child) => sum + getPhysicalItemWeight(child, items, updatedVisited), 0)
  return getItemStackWeightKg(item) + contents
}

export function getInventoryCarriedWeightKg(items: Itemmable[]): number {
  return items
    .filter(item => !getItemContainerId(item, items))
    .reduce((sum, item) => sum + getPhysicalItemWeight(item, items, new Set()), 0)
}

export function canStoreItem(items: Itemmable[], itemId: string, containerId?: string):
  { ok: true; items: Itemmable[] } | { ok: false; reason: string } {
  const item = items.find(entry => entry.id === itemId)
  if (!item) return { ok: false, reason: "Item não encontrado." }
  const destination = containerId ? getCompartmentDestinations(items).find(entry => entry.id === containerId) : undefined
  const container = destination?.container
  if (containerId && !destination) {
    return { ok: false, reason: "Esse destino não é um compartimento." }
  }
  if (container && (container.id === itemId || isInsideCompartment(container, itemId, items))) {
    return { ok: false, reason: "Não é possível colocar um recipiente dentro dele mesmo ou de seu conteúdo." }
  }
  const next = items.map(entry => entry.id === itemId
    ? { ...entry, containerId: container?.id, containerSectionId: destination?.section?.id, insideBagOfHolding: Boolean(container && isBagOfHoldingItem(container)) }
    : entry)
  const error = validateInventoryCompartments(next)
  return error ? { ok: false, reason: error } : { ok: true, items: next }
}

/** Reject malformed references, cycles and capacity overflow for authoritative writes. */
export function validateInventoryCompartments(items: Itemmable[]): string | undefined {
  const ids = new Set<string>()
  for (const item of items) {
    if (!item.id || ids.has(item.id)) return "O inventário contém identificadores duplicados."
    ids.add(item.id)
    const unitSize = item.volumeLiters
    const slots = item.slotsUsed
    if (unitSize !== undefined && (!Number.isFinite(unitSize) || unitSize < 0)) return "Volume inválido."
    if (slots !== undefined && (!Number.isFinite(slots) || slots < 0)) return "Número de slots inválido."
    if (item.slotUsageMode !== undefined && !["stack", "unit"].includes(item.slotUsageMode)) return "Contagem de slots inválida."
    if (item.compartment) {
      const config = item.compartment
      if (config.allowUnassigned !== undefined && typeof config.allowUnassigned !== "boolean") return "Configuração do espaço principal inválida."
      if (config.subcompartments !== undefined) {
        if (!Array.isArray(config.subcompartments) || config.subcompartments.length > 20) return "Configure até 20 subcompartimentos."
        const sectionIds = new Set<string>()
        for (const section of config.subcompartments) {
          if (!section || typeof section.id !== "string" || !section.id.trim() || section.id.length > 200 || sectionIds.has(section.id)
            || typeof section.name !== "string" || !section.name.trim() || section.name.length > 100
            || !["slots", "liters", "units"].includes(section.unit) || !Number.isFinite(section.capacity) || section.capacity < 0) return "Subcompartimento inválido."
          sectionIds.add(section.id)
        }
      }
      if (config.ignoreContentsWeight !== undefined && typeof config.ignoreContentsWeight !== "boolean") return "Propriedade de peso dos conteúdos inválida."
      if (config.extradimensional !== undefined && typeof config.extradimensional !== "boolean") return "Propriedade de espaço extradimensional inválida."
      if (!["slots", "liters"].includes(config.unit) || !Number.isFinite(config.capacity) || config.capacity < 0 ||
        (config.maxWeightKg !== null && (!Number.isFinite(config.maxWeightKg) || config.maxWeightKg < 0))) {
        return `Capacidade inválida em ${item.name || "compartimento"}.`
      }
    }
  }
  for (const item of items) {
    const containerId = getItemContainerId(item, items)
    if (!containerId) {
      if (item.containerSectionId !== undefined) return `O subcompartimento de ${item.name || "item"} não possui recipiente.`
      continue
    }
    const container = items.find(entry => entry.id === containerId)
    if (!container || !isCompartment(container)) return `O destino de ${item.name || "item"} não existe.`
    const config = getItemCompartment(container)!
    if (item.containerSectionId !== undefined) {
      if (!config.subcompartments?.some(section => section.id === item.containerSectionId)) return `O subcompartimento de ${item.name || "item"} não existe.`
    } else if (config.subcompartments?.length && config.allowUnassigned === false) return `Escolha um subcompartimento de ${container.name || "recipiente"} para ${item.name || "item"}.`
    if (item.id === container.id || isInsideCompartment(container, item.id, items)) return "Compartimentos não podem formar ciclos."
  }
  for (const container of items.filter(isCompartment)) {
    const config = getItemCompartment(container)!
    const usage = getCompartmentUsage(items, container)
    const mainSize = usage.size
    if (mainSize > config.capacity + EPSILON) {
      return `${container.name || "Compartimento"} excede a capacidade (${mainSize.toLocaleString("pt-BR")} / ${config.capacity.toLocaleString("pt-BR")} ${storageUnitLabel(config.unit)}).`
    }
    for (const section of config.subcompartments ?? []) {
      const sectionUsage = getCompartmentUsage(items, container, section.id)
      if (sectionUsage.size > section.capacity + EPSILON) return `${container.name} / ${section.name} excede a capacidade (${sectionUsage.size.toLocaleString("pt-BR")} / ${section.capacity.toLocaleString("pt-BR")} ${storageUnitLabel(section.unit)}).`
    }
    if (config.maxWeightKg !== null && usage.weightKg > config.maxWeightKg + EPSILON) {
      return `${container.name || "Compartimento"} excede o peso permitido (${usage.weightKg.toFixed(2)} / ${config.maxWeightKg} kg).`
    }
  }
  return undefined
}

/** Removing a container takes its direct contents out, retaining nested organization. */
export function releaseCompartmentContents(items: Itemmable[], removedId: string): Itemmable[] {
  const removed = items.find(item => item.id === removedId)
  if (!removed) return items
  const parentId = getItemContainerId(removed, items)
  return items.filter(item => item.id !== removedId).map(item => (
    getItemContainerId(item, items) === removedId
      ? { ...item, containerId: parentId, containerSectionId: parentId ? removed.containerSectionId : undefined, insideBagOfHolding: Boolean(parentId && items.find(entry => entry.id === parentId && isBagOfHoldingItem(entry))) }
      : item
  ))
}
