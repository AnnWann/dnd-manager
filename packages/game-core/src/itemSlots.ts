export type ItemSlotUsage = {
  quantity?: number
  slotsUsed?: number
  slotUsageMode?: "stack" | "unit"
}

export const MAX_POCKET_SLOTS = 8
const EPSILON = 0.000001

/** Legacy stacks occupy one slot; explicit unit mode multiplies by quantity. */
export function getItemOccupiedSlots(item: ItemSlotUsage): number {
  const size = item.slotsUsed ?? 1
  if (!Number.isFinite(size) || size < 0 || (item.slotUsageMode !== undefined && !["stack", "unit"].includes(item.slotUsageMode))) return Infinity
  const quantity = item.quantity ?? 1
  if (item.slotUsageMode !== "unit") return size
  if (!Number.isFinite(quantity) || quantity < 0) return Infinity
  return size * quantity
}

export function getUsedPocketSlots(items: readonly ItemSlotUsage[]): number {
  return items.reduce((sum, item) => sum + getItemOccupiedSlots(item), 0)
}

export function canFitPocketItems(current: readonly ItemSlotUsage[], incoming: readonly ItemSlotUsage[] = []): boolean {
  return getUsedPocketSlots(current) + getUsedPocketSlots(incoming) <= MAX_POCKET_SLOTS + EPSILON
}

/** Used by actions that split a stack into individual pocket entries. */
export function getPocketUnitCapacity(current: readonly ItemSlotUsage[], item: ItemSlotUsage, requested: number): number {
  const cost = getItemOccupiedSlots({ ...item, quantity: 1 })
  if (!Number.isFinite(cost)) return 0
  if (cost === 0) return requested
  return Math.max(0, Math.min(requested, Math.floor((MAX_POCKET_SLOTS - getUsedPocketSlots(current) + EPSILON) / cost)))
}
