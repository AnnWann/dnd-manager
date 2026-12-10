import assert from "node:assert/strict"
import test from "node:test"
import { getItemOccupiedSlots, getUsedPocketSlots, canFitPocketItems, getPocketUnitCapacity } from "../src/itemSlots.ts"

test("legacy stacks occupy one slot regardless of quantity", () => {
  assert.equal(getItemOccupiedSlots({ quantity: 20 }), 1)
  assert.equal(getItemOccupiedSlots({ quantity: 20, slotsUsed: 2 }), 2)
  assert.equal(getItemOccupiedSlots({ quantity: 20, slotsUsed: 2, slotUsageMode: "stack" }), 2)
})
test("unit mode scales with quantity, including zero and fractional slot costs", () => {
  assert.equal(getItemOccupiedSlots({ quantity: 10, slotsUsed: 1, slotUsageMode: "unit" }), 10)
  assert.equal(getItemOccupiedSlots({ quantity: 20, slotsUsed: 0.05, slotUsageMode: "unit" }), 1)
  assert.equal(getItemOccupiedSlots({ quantity: 0, slotUsageMode: "unit" }), 0)
  assert.equal(getItemOccupiedSlots({ quantity: 20, slotsUsed: 0, slotUsageMode: "unit" }), 0)
})
test("pocket capacity counts costs across stacks and blocks oversized or multiple incoming stacks", () => {
  const current = [{ quantity: 6, slotUsageMode: "unit" }]
  assert.equal(getUsedPocketSlots(current), 6)
  assert.equal(canFitPocketItems(current, [{ quantity: 2, slotUsageMode: "unit" }]), true)
  assert.equal(canFitPocketItems(current, [{ quantity: 3, slotUsageMode: "unit" }]), false)
  assert.equal(canFitPocketItems(current, [{ slotsUsed: 2 }, {}]), false)
  assert.equal(canFitPocketItems(Array.from({ length: 8 }, () => ({})), [{ slotsUsed: 0 }]), true)
})
test("split actions calculate how many individual units fit at the configured cost", () => {
  assert.equal(getPocketUnitCapacity([{ slotsUsed: 5 }], { slotsUsed: 2, slotUsageMode: "unit" }, 10), 1)
  assert.equal(getPocketUnitCapacity([{ slotsUsed: 7 }], { slotsUsed: 0.1, slotUsageMode: "unit" }, 20), 10)
  assert.equal(getPocketUnitCapacity([{ slotsUsed: 8 }], { slotsUsed: 0 }, 20), 20)
})
test("malformed slot metadata cannot bypass pocket limits", () => {
  for (const item of [{ slotsUsed: -1 }, { slotsUsed: NaN }, { slotsUsed: Infinity }, { slotUsageMode: "unknown" }, { slotUsageMode: "unit", quantity: -1 }]) {
    assert.equal(canFitPocketItems([], [item]), false)
  }
})
