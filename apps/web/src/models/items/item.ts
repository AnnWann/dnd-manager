import type { EntityAppearance } from "../EntityAppearance"
import type { CurrencyItem } from "./Currency"
import type { ItemCompartment } from "./itemCompartments"
import type { Armor } from "./equipment/Armor"
import type { Equipment } from "./equipment/EquipmentSlot"
import type { ConsumableItem, ThrowableItem } from "./equipment/PocketItem"
import type { SupplyItem } from "./SupplyItem"
import type { Weapon } from "./equipment/Weapon"

export type EquipSlot =
  | "armor"
  | "helmet"
  | "gloves"
  | "boots"
  | "cape"
  | "shield"
  | "weapon"
  | "ring"
  | "necklace"
  | "bodyPart"

export type ItemKind =
  | "common"
  | "equipment"
  | "consumable"
  | "scroll"
  | "throwable"
  | "supply"
  | "ammunition"
  | "tool"
  | "focus"
  | "instrument"
  | "pack"
  | "gear"
  | "currency"
  | "shield"

export type ItemCategory = "bagOfHolding"
export type ItemOrigin = "standard" | "custom"

/** Opaque per-system item metadata. Custom systems own and interpret their namespace. */
export type ItemCustomSystemData = Record<string, Record<string, unknown>>
/** Item type ids assigned by each custom system. */
export type ItemCustomSystemTypes = Record<string, string[]>

export type Item = {
  appearance?: EntityAppearance
  id: string
  name: string
  desc: string
  notes: string
  quantity: number
  /** Optional dice expression used only while this item is configured as creature loot. */
  dropQuantityFormula?: string
  weight: number

  pocketable: boolean
  kind: ItemKind
  category?: ItemCategory

  /** Stable source definition used to restore protected canonical fields. */
  compendiumItemId?: string
  itemOrigin?: ItemOrigin

  /** Extensible metadata owned by installed custom systems (crafting, durability, alchemy, etc.). */
  customSystemData?: ItemCustomSystemData
  /** Semantic classifications supplied by custom systems without replacing the native item kind. */
  customSystemTypes?: ItemCustomSystemTypes

  equippable?: boolean
  equipSlot?: EquipSlot

  magicItem?: boolean
  /** Spell stored in a one-use spell scroll. Only available when held or pocketed. */
  scrollSpellIndex?: string
  scrollCastingAttribute?: import("../sheet/Attribute").Attribute
  requiresAttunement?: boolean
  attuned?: boolean

  insideBagOfHolding?: boolean
  /** Parent compartment ID; inventories remain flat for interoperability. */
  containerId?: string
  /** Stable division within the parent container; omitted for its main space. */
  containerSectionId?: string
  compartment?: ItemCompartment
  /** Liters per item (defaults to 1). */
  volumeLiters?: number
  /** Slots occupied per stack or per unit, according to slotUsageMode (defaults to 1). */
  slotsUsed?: number
  /** Omitted values preserve the original per-stack behavior. */
  slotUsageMode?: "stack" | "unit"

  /** Quantidade de mãos usadas enquanto o item está sendo segurado. */
  heldHands?: 1 | 2
}

export type Itemmable =
  | Item
  | CurrencyItem
  | Equipment
  | Weapon
  | Armor
  | ConsumableItem
  | ThrowableItem
  | SupplyItem

export function isBagOfHoldingItem(item: Itemmable): boolean {
  return item.category === "bagOfHolding"
}

export function isStandardCompendiumItem(item: Itemmable): boolean {
  return item.itemOrigin === "standard" && Boolean(item.compendiumItemId)
}
