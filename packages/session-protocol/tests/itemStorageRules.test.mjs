import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"

const built = await build({
  stdin: { contents: `
    export * from "./apps/web/src/models/items/itemCompartments";
    export * from "./apps/web/src/models/items/itemPocketability";
    export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
    export { equipInventoryStackWithRules } from "./apps/web/src/models/characters/characterInventoryStacks";
    export { equipInventoryItemWithRules } from "./apps/web/src/models/characters/characterEquipmentInteractions";
    export { planWeaponAmmunitionSpend, getAmmunitionKey } from "./apps/web/src/models/items/Ammunition";
    export { moveEquippedItemToCharacterStorage } from "./apps/web/src/models/characters/characterEquippedItemMovement";
    export { getCarriedWeightKg } from "./apps/web/src/models/characters/characterEncumbrance";
    export { normalizeCurrencyItem, createCurrencyItem } from "./apps/web/src/models/items/Currency";
    export { normalizeStandardItem, instantiateMatchingStandardItem, BAG_OF_HOLDING_COMPENDIUM_ITEM } from "./apps/web/src/features/items/standardItemCompendium";
    export { parseItemJson } from "./apps/web/src/features/items/itemJsonGuide";
    export { SessionActor as InventoryActor } from "./apps/session-server/src/routes/characters/inventory/InventorySessionActor";
    export { SessionActor as EquipmentActor } from "./apps/session-server/src/routes/characters/equipment/EquipmentSessionActor";
    export { applyGameOperation } from "./apps/web/src/models/game/applyGameOperation";
  `, loader: "ts", resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
  bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{ name: "workers", setup(b) {
    b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "workers", namespace: "test-workers" }))
    b.onLoad({ filter: /.*/, namespace: "test-workers" }, () => ({ contents: "export class DurableObject { constructor(ctx) { this.ctx = ctx } }" }))
  } }],
})
const m = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))
const item = (id, patch = {}) => ({ id, name: id, desc: "", notes: "", quantity: 1, kind: "ammunition", weight: 1, pocketable: true, ...patch })
const bag = (patch = {}) => item("bag", { kind: "gear", weight: 2, pocketable: false, compartment: { unit: "slots", capacity: 8, maxWeightKg: null }, ...patch })
const character = (inventory, pockets = [], weapons = []) => {
  const base = m.CharacterTemplate.fromJSON({ id: "hero", inventory })
  return base.with("equipment", { ...base.get("equipment"), pockets, weapons })
}

test("compartments scale unit-mode stacks while legacy slot sizes and liters keep their meaning", () => {
  const ammo = item("ammo", { quantity: 5, slotsUsed: 2, slotUsageMode: "unit", volumeLiters: 0.1, containerId: "bag" })
  assert.equal(m.getCompartmentUsage([bag(), ammo], bag()).size, 10)
  assert.equal(m.getItemOccupiedSize(ammo, "liters"), 0.5)
  assert.match(m.validateInventoryCompartments([bag(), ammo]), /capacidade/)
  const legacy = { ...ammo, slotUsageMode: undefined }
  assert.equal(m.getCompartmentUsage([bag(), legacy], bag()).size, 2)
  assert.equal(m.validateInventoryCompartments([bag(), legacy]), undefined)
})

test("storage moves reject a unit-counted stack that does not fit and accept a fractional-cost stack", () => {
  const ammo = item("ammo", { quantity: 20, slotUsageMode: "unit" })
  assert.equal(m.canStoreItem([bag(), ammo], "ammo", "bag").ok, false)
  assert.equal(m.canStoreItem([bag(), { ...ammo, slotsUsed: 0.05 }], "ammo", "bag").ok, true)
})

test("pocket moves respect whole-stack slot cost without losing or relocating rejected items", () => {
  const ammo = item("ammo", { quantity: 5, slotUsageMode: "unit" })
  const current = character([ammo], [item("occupied", { slotsUsed: 4 })])
  assert.equal(m.equipInventoryStackWithRules(current, "ammo", { type: "pocket" }), current)
  const fitting = character([{ ...ammo, quantity: 4 }], current.get("equipment").pockets)
  const moved = m.equipInventoryStackWithRules(fitting, "ammo", { type: "pocket" })
  assert.equal(m.getUsedPocketSlots(moved.get("equipment").pockets), 8)
  assert.deepEqual(moved.get("inventory"), [])
})

test("stowing equipment checks its actual slot size rather than the number of pocket stacks", () => {
  const weapon = item("weapon", { kind: "equipment", equipSlot: "weapon", slotsUsed: 2, properties: [], damage: { quantity: 1, sides: "d6" }, modifierAttribute: "str" })
  const current = character([], [item("occupied", { quantity: 7, slotUsageMode: "unit" })], [weapon])
  assert.equal(m.moveEquippedItemToCharacterStorage(current, { type: "weapon", itemId: "weapon" }, "pocket"), current)
})

test("ignoring content weight preserves the container's own weight and its contents", () => {
  const container = bag({ compartment: { unit: "slots", capacity: 60, maxWeightKg: null, ignoreContentsWeight: true } })
  const ammo = item("ammo", { quantity: 20, containerId: "bag" })
  const items = [container, ammo]
  assert.equal(m.getInventoryCarriedWeightKg(items), 2)
  assert.equal(m.getCarriedWeightKg(character(items)), 2)
  assert.equal(m.getCompartmentUsage(items, container).weightKg, 20)
  assert.equal(m.getItemOccupiedSize(container, "liters", items), 21)
  assert.equal(m.getInventoryCarriedWeightKg([{ ...container, compartment: { ...container.compartment, ignoreContentsWeight: false } }, ammo]), 22)
  assert.deepEqual(items[1], ammo)
})

test("ignoring weight still enforces space and internal weight limits", () => {
  const ammo = item("ammo", { quantity: 5, slotUsageMode: "unit", containerId: "bag" })
  const small = bag({ compartment: { unit: "slots", capacity: 4, maxWeightKg: null, ignoreContentsWeight: true } })
  assert.match(m.validateInventoryCompartments([small, ammo]), /capacidade/)
  const weightLimited = bag({ compartment: { unit: "slots", capacity: 8, maxWeightKg: 2, ignoreContentsWeight: true } })
  assert.match(m.validateInventoryCompartments([weightLimited, ammo]), /peso/)
})

test("nested weight-free containers exclude only their contents, with space still counted outside", () => {
  const outer = bag({ id: "outer", volumeLiters: 1 })
  const inner = bag({ id: "inner", weight: 1, volumeLiters: 1, containerId: "outer", compartment: { unit: "slots", capacity: 60, maxWeightKg: null, ignoreContentsWeight: true } })
  const child = item("child", { quantity: 10, containerId: "inner" })
  const items = [outer, inner, child]
  assert.equal(m.getInventoryCarriedWeightKg(items), 3)
  assert.equal(m.getItemOccupiedSize(outer, "liters", items), 12)
})

test("slot mode and weight properties survive JSON, character and standard currency round trips", () => {
  const container = bag({ slotUsageMode: "unit", slotsUsed: 2, compartment: { unit: "slots", capacity: 60, maxWeightKg: null, ignoreContentsWeight: true } })
  const parsed = m.parseItemJson(JSON.stringify(container))
  assert.equal(parsed.slotUsageMode, "unit")
  assert.equal(parsed.compartment.ignoreContentsWeight, true)
  const restored = m.CharacterTemplate.fromJSON(character([parsed]).toJSON()).get("inventory")[0]
  assert.equal(restored.slotUsageMode, "unit")
  assert.equal(restored.compartment.ignoreContentsWeight, true)
  const coin = { ...m.createCurrencyItem("gold", 10), slotsUsed: 0.1, slotUsageMode: "unit" }
  for (const normalized of [m.normalizeCurrencyItem(coin), m.normalizeStandardItem(coin), m.instantiateMatchingStandardItem(coin)]) {
    assert.equal(normalized.slotUsageMode, "unit")
    assert.equal(m.getItemOccupiedSlots(normalized), 1)
  }
})

test("malformed new storage flags are rejected and canonical Bag of Holding behavior remains", () => {
  assert.match(m.validateInventoryCompartments([item("bad", { slotUsageMode: "invalid" })]), /slots/)
  assert.match(m.validateInventoryCompartments([bag({ compartment: { unit: "slots", capacity: 10, maxWeightKg: null, ignoreContentsWeight: "false" } })]), /peso/)
  const magic = m.BAG_OF_HOLDING_COMPENDIUM_ITEM
  const items = [magic, item("heavy", { quantity: 10, weight: 10, containerId: magic.id })]
  assert.equal(m.getInventoryCarriedWeightKg(items), magic.weight)
  assert.equal(m.getCompartmentUsage(items, magic).weightKg, 100)
})

function setup(inventory, pockets = [], weapons = []) {
  const c = character(inventory, pockets, weapons)
  const data = new Map([
    ["abilities-state", { hero: { initialized: true, characterId: "hero", revision: 1, character: c.toJSON() } }],
    ["hp-state", { hero: { characterId: "hero", ownerUserId: "dm", current: 10, max: 10, currentMax: 10, temporary: 0, hitDice: {} } }],
    ["conditions-state", { hero: { initialized: true, characterId: "hero", conditions: [] } }],
    ["inventory-state", { initialized: true, revision: 1, partyInventory: [], groundInventory: [] }],
  ])
  const connection = { role: "MASTER", userId: "dm", clientId: "dm", lastHeartbeatAt: Date.now() }
  const socket = { messages: [], deserializeAttachment: () => connection, send(raw) { this.messages.push(JSON.parse(raw)) } }
  const storage = { get: async key => structuredClone(data.get(key)), put: async (key, value) => {
    if (typeof key === "string") data.set(key, structuredClone(value))
    else for (const [k,v] of Object.entries(key)) data.set(k, structuredClone(v))
  } }
  storage.transaction = async callback => callback(storage)
  const ctx = { storage, getWebSockets: () => [socket] }
  return { data, connection, socket, inventoryActor: new m.InventoryActor(ctx), equipmentActor: new m.EquipmentActor(ctx) }
}

test("authoritative inventory rejects edits that overflow a slot compartment without recording changes", async () => {
  const ammo = item("ammo", { quantity: 5, containerId: "bag" })
  const f = setup([bag({ compartment: { unit: "slots", capacity: 4, maxWeightKg: null } }), ammo])
  const before = structuredClone([...f.data])
  await f.inventoryActor.handleInventoryOperation(f.socket, f.connection, { type: "character.inventory.item.update", characterId: "hero", itemId: "ammo", item: { ...ammo, slotUsageMode: "unit" } })
  assert.equal(f.socket.messages.at(-1).code, "COMPARTMENT_CAPACITY_EXCEEDED")
  assert.deepEqual([...f.data], before)
})

test("authoritative pocket moves reject oversized stacks and accept fitting stacks", async () => {
  const ammo = item("ammo", { quantity: 5, slotUsageMode: "unit" })
  const f = setup([ammo], [item("occupied", { slotsUsed: 4 })])
  const before = structuredClone([...f.data])
  await f.inventoryActor.handleInventoryOperation(f.socket, f.connection, { type: "character.inventory.item.equip", characterId: "hero", itemId: "ammo", destination: { type: "pocket" } })
  assert.equal(f.socket.messages.at(-1).code, "INVENTORY_OPERATION_REJECTED")
  assert.deepEqual([...f.data], before)
  const accepted = setup([{ ...ammo, quantity: 4 }], [item("occupied", { slotsUsed: 4 })])
  await accepted.inventoryActor.handleInventoryOperation(accepted.socket, accepted.connection, { type: "character.inventory.item.equip", characterId: "hero", itemId: "ammo", destination: { type: "pocket" } })
  assert.equal(m.getUsedPocketSlots(accepted.data.get("abilities-state").hero.character.equipment.pockets), 8)
})

test("authoritative edits save the weight exemption and update carried weight without deleting contents", async () => {
  const container = bag(), ammo = item("ammo", { quantity: 5, containerId: "bag" })
  const f = setup([container, ammo])
  await f.inventoryActor.handleInventoryOperation(f.socket, f.connection, { type: "character.inventory.item.update", characterId: "hero", itemId: "bag", item: { ...container, compartment: { ...container.compartment, ignoreContentsWeight: true } } })
  const saved = m.CharacterTemplate.fromJSON(f.data.get("abilities-state").hero.character)
  assert.equal(m.getCarriedWeightKg(saved), 2)
  assert.equal(saved.get("inventory").find(entry => entry.id === "ammo").quantity, 5)
  assert.equal(saved.get("inventory").find(entry => entry.id === "bag").compartment.ignoreContentsWeight, true)
})

const quiver = () => m.withQuiverSubcompartments(bag({ id: "quiver", name: "Aljava" }))
const stored = (q, index, id, quantity = 1, patch = {}) => item(id, {
  quantity, containerId: q.id, containerSectionId: q.compartment.subcompartments[index].id, ...patch,
})

test("quiver preset counts every object in three independent divisions and keeps its own fixed weight", () => {
  const q = quiver(), arrows = stored(q, 0, "arrows", 60), javelins = stored(q, 1, "javelins", 18), bows = stored(q, 2, "bows", 6)
  const items = [q, arrows, javelins, bows]
  assert.deepEqual(q.compartment.subcompartments.map(s => s.capacity), [60, 18, 6])
  assert.deepEqual(m.withQuiverSubcompartments(q).compartment, q.compartment)
  assert.equal(m.validateInventoryCompartments(items), undefined)
  assert.equal(m.getInventoryCarriedWeightKg(items), 0.9)
  assert.equal(m.getItemOccupiedSize(q, "liters", items), m.getItemOccupiedSize(q, "liters"))
  for (const [index, value] of [60, 18, 6].entries()) {
    assert.equal(m.getCompartmentUsage(items, q, q.compartment.subcompartments[index].id).size, value)
  }
  assert.match(m.validateInventoryCompartments([q, { ...arrows, quantity: 61 }]), /61.*60/)
  assert.match(m.validateInventoryCompartments([q, { ...javelins, quantity: 19 }]), /19.*18/)
  assert.match(m.validateInventoryCompartments([q, { ...bows, quantity: 7 }]), /7.*6/)
})

test("division destinations store real parent IDs and stable division IDs, then clear both on removal", () => {
  const q = quiver(), loose = item("arrows", { quantity: 20 })
  const destination = m.getCompartmentDestinations([q, loose])[1]
  const result = m.canStoreItem([q, loose], loose.id, destination.id)
  assert.equal(result.ok, true)
  const saved = result.items[1]
  assert.equal(saved.containerId, q.id)
  assert.equal(saved.containerSectionId, q.compartment.subcompartments[0].id)
  assert.equal(m.getItemStorageDestinationId(saved, result.items), destination.id)
  assert.equal(m.canStoreItem([q, loose], loose.id, q.id).ok, false)
  assert.equal(m.canStoreItem(result.items, loose.id, m.getCompartmentDestinations(result.items)[2].id).ok, false)
  assert.equal(result.items[1].quantity, 20)
  const removed = m.canStoreItem(result.items, loose.id)
  assert.equal(removed.ok, true)
  assert.equal(removed.items[1].containerId, undefined)
  assert.equal(removed.items[1].containerSectionId, undefined)
})

test("main space, slots, liters and object-count divisions enforce their own capacities", () => {
  const q = bag({ compartment: { unit: "slots", capacity: 1, maxWeightKg: 10, subcompartments: [
    { id: "s", name: "Slots", unit: "slots", capacity: 2 },
    { id: "l", name: "Litros", unit: "liters", capacity: 1 },
  ] } })
  const main = item("main", { containerId: q.id })
  const slots = item("slots", { containerId: q.id, containerSectionId: "s", quantity: 2, slotUsageMode: "unit" })
  const liters = item("liters", { containerId: q.id, containerSectionId: "l", quantity: 4, volumeLiters: 0.25 })
  assert.equal(m.validateInventoryCompartments([q, main, slots, liters]), undefined)
  assert.match(m.validateInventoryCompartments([q, { ...main, slotsUsed: 2 }, slots, liters]), /capacidade/)
  assert.match(m.validateInventoryCompartments([q, main, slots, { ...liters, quantity: 5 }]), /Litros.*capacidade/)
  assert.match(m.validateInventoryCompartments([{ ...q, compartment: { ...q.compartment, maxWeightKg: 1 } }, slots]), /peso/)
})

test("invalid division links, duplicate IDs, cycles and edits that strand existing contents are rejected", () => {
  const q = quiver(), arrows = stored(q, 0, "arrows", 50)
  for (const compartment of [
    { ...q.compartment, subcompartments: q.compartment.subcompartments.slice(1) },
    { ...q.compartment, subcompartments: [{ ...q.compartment.subcompartments[0], capacity: 49 }] },
    { ...q.compartment, subcompartments: [q.compartment.subcompartments[0], q.compartment.subcompartments[0]] },
    { ...q.compartment, subcompartments: [{ id: "a", name: "", unit: "units", capacity: 1 }] },
    { ...q.compartment, subcompartments: Array.from({ length: 21 }, (_, i) => ({ id: String(i), name: "a", unit: "units", capacity: 1 })) },
  ]) assert.equal(typeof m.validateInventoryCompartments([{ ...q, compartment }, arrows]), "string")
  assert.match(m.validateInventoryCompartments([{ ...arrows, containerId: undefined }]), /recipiente/)
  const nested = bag({ id: "nested", containerId: q.id, containerSectionId: q.compartment.subcompartments[0].id })
  assert.match(m.validateInventoryCompartments([{ ...q, containerId: nested.id }, nested]), /ciclos/)
  const renamed = { ...q, compartment: { ...q.compartment, subcompartments: q.compartment.subcompartments.map(s => ({ ...s, name: "Renomeado" })) } }
  assert.equal(m.validateInventoryCompartments([renamed, arrows]), undefined)
})

test("deleting a nested container releases its contents into the correct outer division", () => {
  const q = quiver(), nested = stored(q, 0, "inner", 1, { kind: "gear", compartment: bag().compartment })
  const child = item("arrow", { containerId: nested.id })
  const released = m.releaseCompartmentContents([q, nested, child], nested.id)
  assert.equal(released[1].containerId, q.id)
  assert.equal(released[1].containerSectionId, q.compartment.subcompartments[0].id)
  assert.equal(m.validateInventoryCompartments(released), undefined)
})

test("currencies and character serialization preserve their assigned division", () => {
  const q = quiver(), coin = { ...m.createCurrencyItem("gold", 10), containerId: q.id, containerSectionId: q.compartment.subcompartments[0].id }
  for (const normalized of [m.normalizeCurrencyItem(coin), m.normalizeStandardItem(coin), m.instantiateMatchingStandardItem(coin)]) {
    assert.equal(normalized.containerId, q.id)
    assert.equal(normalized.containerSectionId, coin.containerSectionId)
  }
  const restored = m.CharacterTemplate.fromJSON(character([q, coin]).toJSON()).get("inventory")
  assert.equal(restored[1].containerSectionId, coin.containerSectionId)
  assert.deepEqual(restored[0].compartment, q.compartment)
  const second = { ...coin, id: "other", containerSectionId: q.compartment.subcompartments[1].id }
  const separate = m.CharacterTemplate.fromJSON(character([q, coin, second]).toJSON()).get("inventory")
  assert.equal(separate.length, 3)
  assert.equal(separate[1].quantity, 10)
  assert.equal(separate[2].containerSectionId, second.containerSectionId)
})

test("standard weapons retain their division through normalization and clear it when equipped", () => {
  const q = quiver(), bow = stored(q, 2, "bow", 1, {
    compendiumItemId: "compendium-longbow", kind: "equipment", name: "Arco Longo", equippable: true,
    equipSlot: "weapon", properties: ["two-handed"], damage: { quantity: 1, sides: "d8" }, modifierAttribute: "dex",
  })
  const restored = m.normalizeStandardItem(bow)
  assert.equal(restored.containerId, q.id)
  assert.equal(restored.containerSectionId, bow.containerSectionId)
  const equipped = m.equipInventoryItemWithRules(character([q, restored]), bow.id, { type: "hand", hands: 2 })
  const weapon = equipped.get("equipment").weapons[0]
  assert.equal(weapon.containerId, undefined)
  assert.equal(weapon.containerSectionId, undefined)
  assert.equal(m.validateInventoryCompartments(equipped.get("inventory")), undefined)
})

test("firing ammunition from a division frees capacity and recoverable arrows leave the old division", () => {
  const q = quiver(), arrows = stored(q, 0, "arrows", 60), key = m.getAmmunitionKey(arrows)
  const result = m.planWeaponAmmunitionSpend([q, arrows], { compatibleAmmunitionKeys: [key], selectedAmmunitionKeys: [key] }, 1)
  assert.equal(result.ok, true)
  assert.equal(m.getCompartmentUsage(result.inventory, q, arrows.containerSectionId).size, 59)
  assert.equal(result.inventory[1].containerSectionId, arrows.containerSectionId)
  assert.equal(result.recoverable[0].containerSectionId, undefined)
  assert.equal(result.recoverable[0].containerId, undefined)
  assert.equal(m.validateInventoryCompartments(result.inventory), undefined)
})

test("whole-container transfers remap parent IDs and preserve divisions; child transfers leave their old division", async () => {
  const q = quiver(), arrows = stored(q, 0, "arrows", 20)
  const request = { itemId: q.id, quantity: 1, destinationItemId: "transferred", from: { type: "character", characterId: "hero" }, to: { type: "party" } }
  const initial = { schemaVersion: 1, characters: [character([q, arrows]).toJSON()], partyInventory: [] }
  const moved = m.applyGameOperation(initial, { type: "inventory.item.transfer", request })
  assert.equal(moved.characters[0].inventory.length, 0)
  assert.equal(moved.partyInventory[0].id, "transferred")
  assert.equal(moved.partyInventory[1].containerId, "transferred")
  assert.equal(moved.partyInventory[1].containerSectionId, arrows.containerSectionId)
  assert.equal(m.validateInventoryCompartments(moved.partyInventory), undefined)
  const f = setup([q, arrows])
  await f.inventoryActor.handleInventoryOperation(f.socket, f.connection, { type: "inventory.item.transfer", characterId: "hero", request })
  assert.deepEqual(f.data.get("inventory-state").partyInventory.map(i => [i.name, i.quantity, i.containerSectionId]), moved.partyInventory.map(i => [i.name, i.quantity, i.containerSectionId]))
  const childRequest = { ...request, itemId: arrows.id, quantity: 5 }
  const child = m.applyGameOperation(initial, { type: "inventory.item.transfer", request: childRequest })
  assert.equal(child.partyInventory[0].containerSectionId, undefined)
  assert.equal(child.partyInventory[0].containerId, undefined)
  assert.equal(child.characters[0].inventory[1].quantity, 15)
})

test("authoritative section overflow and removing occupied divisions do not mutate state or history", async () => {
  const q = quiver(), arrows = stored(q, 0, "arrows", 60), f = setup([q, arrows])
  const before = structuredClone([...f.data])
  for (const [itemId, updated] of [
    [arrows.id, { ...arrows, quantity: 61 }],
    [q.id, { ...q, compartment: { ...q.compartment, subcompartments: [] } }],
  ]) {
    await f.inventoryActor.handleInventoryOperation(f.socket, f.connection, { type: "character.inventory.item.update", characterId: "hero", itemId, item: updated })
    assert.equal(f.socket.messages.at(-1).code, "COMPARTMENT_CAPACITY_EXCEEDED")
    assert.deepEqual([...f.data], before)
  }
})
