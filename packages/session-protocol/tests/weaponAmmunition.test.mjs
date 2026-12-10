import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"

const built = await build({
  stdin: { contents: `
    export * from "./apps/web/src/models/items/Ammunition";
    export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
    export { SessionActor } from "./apps/session-server/src/routes/session/SessionActor";
    export { SessionActor as AmmunitionActor } from "./apps/session-server/src/routes/session/AmmunitionSessionActor";
    export { spendWeaponAmmunition } from "./apps/session-server/src/routes/session/weaponAmmunition";
    export { parseInventoryClientMessage } from "./apps/session-server/src/routes/characters/inventory/inventoryProtocol";
  `, loader: "ts", resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
  bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{ name: "workers", setup(b) {
    b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "workers", namespace: "test-workers" }))
    b.onLoad({ filter: /.*/, namespace: "test-workers" }, () => ({ contents: "export class DurableObject { constructor(ctx) { this.ctx = ctx } }" }))
  } }],
})
const m = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))
const ammo = (id, name, quantity) => ({ id, compendiumItemId: id, kind: "ammunition", name, quantity, desc: "", notes: "", weight: 0.01, pocketable: true })
const bullet = ammo("bullet", "Bala", 10), powder = ammo("powder", "Pólvora", 5)
const bulletKey = m.getAmmunitionKey(bullet), powderKey = m.getAmmunitionKey(powder)
function weapon(patch = {}) {
  return { id: "gun", name: "Pistola", desc: "", notes: "", kind: "equipment", equipSlot: "weapon", quantity: 1, weight: 1, proficient: true,
    modifierAttribute: "dex", properties: [{ id: "ammunition", name: "Munição", desc: "" }], damage: { quantity: 1, sides: "d10" },
    compatibleAmmunitionKeys: [bulletKey, powderKey], selectedAmmunitionKeys: [bulletKey, powderKey], ...patch }
}
const quantity = (inventory, key) => m.getAmmunitionQuantity(inventory, key)

test("one shot spends every selected component across stacks without mutating the original inventory", () => {
  const items = [ammo("bullet", "Bala", 1), { ...bullet, id: "second", quantity: 3 }, powder]
  const before = structuredClone(items)
  const plan = m.planWeaponAmmunitionSpend(items, weapon(), 2)
  assert.equal(plan.ok, true)
  assert.equal(quantity(plan.inventory, bulletKey), 2)
  assert.equal(quantity(plan.inventory, powderKey), 3)
  assert.equal(quantity(plan.recoverable, bulletKey), 2)
  assert.equal(quantity(plan.recoverable, powderKey), 2)
  assert.deepEqual(items, before)
  assert.equal(m.getWeaponAmmunitionShots(items, weapon()), 4)
})

test("a missing component blocks the entire shot; compatible alternatives are not consumed", () => {
  const gun = weapon({ compatibleAmmunitionKeys: [bulletKey, powderKey, "compendium:arrow"] })
  const items = [bullet]
  assert.equal(m.getWeaponAmmunitionShots(items, gun), 0)
  assert.equal(m.planWeaponAmmunitionSpend(items, gun, 1).code, "AMMUNITION_INSUFFICIENT")
  assert.equal(items[0].quantity, 10)
  const single = m.planWeaponAmmunitionSpend([bullet, powder], { ...gun, selectedAmmunitionKeys: [bulletKey] }, 1)
  assert.equal(quantity(single.inventory, powderKey), 5)
})

test("legacy single-ammo selections work and an explicit empty new selection stays empty", () => {
  const legacy = weapon({ selectedAmmunitionKeys: undefined, selectedAmmunitionKey: bulletKey })
  assert.deepEqual(m.getSelectedAmmunitionKeys(legacy), [bulletKey])
  assert.equal(m.planWeaponAmmunitionSpend([bullet], legacy, 1).ok, true)
  assert.deepEqual(m.getSelectedAmmunitionKeys({ ...legacy, selectedAmmunitionKeys: [] }), [])
  assert.equal(m.planWeaponAmmunitionSpend([bullet], { ...legacy, selectedAmmunitionKeys: [] }, 1).code, "AMMUNITION_SELECTION_INVALID")
  assert.deepEqual(m.getSelectedAmmunitionKeys(weapon({ selectedAmmunitionKeys: [bulletKey, bulletKey] })), [bulletKey])
})

test("powder can be destroyed while the bullet is kept for recovery", () => {
  const gun = weapon({ ammunitionRecovery: { [powderKey]: { mode: "destroy" }, [bulletKey]: { mode: "keep" } } })
  const plan = m.planWeaponAmmunitionSpend([bullet, powder], gun, 1)
  assert.equal(quantity(plan.inventory, powderKey), 4)
  assert.equal(quantity(plan.recoverable, powderKey), 0)
  assert.equal(quantity(plan.recoverable, bulletKey), 1)
  assert.deepEqual(plan.outcomes.find(outcome => outcome.key === powderKey), { key: powderKey, name: "Pólvora", spent: 1, destroyed: 1, recoverable: 0 })
})

test("breakage is rolled independently per unit, including exact 0% and 100% limits", () => {
  const gun = weapon({ selectedAmmunitionKeys: [bulletKey], ammunitionRecovery: { [bulletKey]: { mode: "chance", breakChance: 50 } } })
  const rolls = [0.1, 0.7, 0.2, 0.9]
  const plan = m.planWeaponAmmunitionSpend([bullet], gun, 4, () => rolls.shift())
  assert.equal(plan.outcomes[0].destroyed, 2)
  assert.equal(quantity(plan.recoverable, bulletKey), 2)
  assert.equal(rolls.length, 0)
  for (const chance of [0, 100]) {
    const fixed = m.planWeaponAmmunitionSpend([bullet], { ...gun, ammunitionRecovery: { [bulletKey]: { mode: "chance", breakChance: chance } } }, 3, () => { throw Error("No random needed") })
    assert.equal(fixed.outcomes[0].destroyed, chance === 100 ? 3 : 0)
  }
})

test("invalid selection, quantities and breakage settings are rejected before spending or rolling", () => {
  for (const amount of [0, -1, 101, 1.5, NaN]) assert.equal(m.planWeaponAmmunitionSpend([bullet, powder], weapon(), amount).ok, false)
  assert.equal(m.planWeaponAmmunitionSpend([bullet, powder], weapon({ compatibleAmmunitionKeys: [] }), 1).ok, false)
  for (const chance of [-1, 101, NaN]) assert.equal(m.planWeaponAmmunitionSpend([bullet, powder], weapon({ ammunitionRecovery: { [bulletKey]: { mode: "chance", breakChance: chance } } }), 1).code, "AMMUNITION_RECOVERY_INVALID")
  assert.equal(m.planWeaponAmmunitionSpend([bullet], weapon({ ammunitionRecovery: { [bulletKey]: { mode: "chance", breakChance: 50 } } }), 1, () => { throw Error("No partial spending") }).code, "AMMUNITION_INSUFFICIENT")
})

function setup({ gun = weapon(), items = [bullet, powder], pockets = [], enabled = true } = {}) {
  const base = m.CharacterTemplate.fromJSON({ id: "hero", name: "Atirador", inventory: items })
  const character = base.with("equipment", { ...base.get("equipment"), weapons: [gun], pockets })
  const data = new Map([
    ["abilities-state", { hero: { initialized: true, characterId: "hero", revision: 1, character: character.toJSON() } }],
    ["hp-state", { hero: { characterId: "hero", ownerUserId: "owner", current: 10, max: 10, currentMax: 10, temporary: 0, hitDice: {} } }],
    ["conditions-state", { hero: { initialized: true, characterId: "hero", conditions: [] } }],
    ["inventory-state", { initialized: true, revision: 1, partyInventory: [], groundInventory: [] }],
    ["runtime-config-state", { creationRevision: 1, config: { characters: [], customSystems: [], spells: [], creatureCompendium: [], diceRollingEnabled: enabled } }],
  ])
  const connection = { role: "MASTER", userId: "dm", clientId: "dm", lastHeartbeatAt: Date.now() }
  const socket = { messages: [], deserializeAttachment: () => connection, send(raw) { this.messages.push(JSON.parse(raw)) } }
  const storage = {
    get: async key => structuredClone(data.get(key)),
    put: async (key, value) => { if (typeof key === "string") data.set(key, structuredClone(value)); else for (const [k,v] of Object.entries(key)) data.set(k, structuredClone(v)) },
    delete: async key => data.delete(key),
  }
  storage.transaction = async callback => callback(storage)
  const ctx = { storage, getWebSockets: () => [socket] }
  return { data, storage, connection, socket, actor: new m.SessionActor(ctx), ammoActor: new m.AmmunitionActor(ctx), inventory: () => data.get("abilities-state").hero.character.inventory }
}
const action = () => ({ requestId: crypto.randomUUID(), characterId: "hero", mode: "normal", source: { type: "weapon", weaponId: "gun" } })
const dice = type => ({ ...action(), label: "Pistola", source: { type, weaponId: "gun" } })

test("the authoritative attack roll spends one complete shot and stores undo plus recovery outcomes", async () => {
  const f = setup({ gun: weapon({ ammunitionRecovery: { [powderKey]: { mode: "destroy" } } }) })
  await f.actor.handleActionRoll(f.socket, f.connection, action())
  assert.equal(quantity(f.inventory(), bulletKey), 9)
  assert.equal(quantity(f.inventory(), powderKey), 4)
  assert.equal(quantity(f.data.get("inventory-state").groundInventory, powderKey), 0)
  assert.equal(quantity(f.data.get("inventory-state").groundInventory, bulletKey), 1)
  const log = f.data.get("hp-log")
  assert.equal(log.length, 1)
  assert.equal(log[0].reverseOperation.snapshot.abilities.hero.character.inventory[0].quantity, 10)
  assert.equal(log[0].reverseOperation.snapshot.inventory.groundInventory.length, 0)
  assert.ok(f.socket.messages.some(message => message.type === "session.action.result" && message.result.attack))
  assert.match(f.socket.messages.find(message => message.type === "session.action.result").result.details.join(" "), /Pólvora: 1 usada\(s\), 1 destruída/)
})

test("a natural 1 still spends the shot, while advantage spends only one shot for two d20s", async () => {
  const original = crypto.getRandomValues
  try {
    crypto.getRandomValues = values => { values.fill(0); return values }
    const f = setup()
    await f.actor.handleActionRoll(f.socket, f.connection, { ...action(), mode: "advantage" })
    const result = f.socket.messages.find(message => message.type === "session.action.result").result
    assert.equal(result.attack.natural, 1)
    assert.equal(result.attack.groups[0].rolls.length, 2)
    assert.equal(quantity(f.inventory(), bulletKey), 9)
    assert.equal(quantity(f.inventory(), powderKey), 4)
  } finally { crypto.getRandomValues = original }
})

test("replaying the same attack request reuses its original result without spending or rolling breakage again", async () => {
  const f = setup(), request = action()
  await f.actor.handleActionRoll(f.socket, f.connection, request)
  const first = f.socket.messages.find(message => message.type === "session.action.result").result
  await f.actor.handleActionRoll(f.socket, f.connection, request)
  assert.equal(quantity(f.inventory(), bulletKey), 9)
  assert.equal(quantity(f.inventory(), powderKey), 4)
  assert.equal(f.data.get("hp-log").length, 1)
  const results = f.socket.messages.filter(message => message.type === "session.action.result")
  assert.deepEqual(results[1].result, first)
  await f.actor.handleActionRoll(f.socket, f.connection, action())
  assert.equal(quantity(f.inventory(), bulletKey), 8)
})

test("the last complete shot succeeds and the next shot blocks without publishing a roll", async () => {
  const f = setup({ items: [{ ...bullet, quantity: 1 }, { ...powder, quantity: 1 }] })
  await f.actor.handleActionRoll(f.socket, f.connection, action())
  const before = structuredClone([...f.data])
  const count = f.socket.messages.filter(message => message.type === "session.action.result").length
  await f.actor.handleActionRoll(f.socket, f.connection, action())
  assert.equal(f.socket.messages.at(-1).code, "AMMUNITION_INSUFFICIENT")
  assert.equal(f.socket.messages.filter(message => message.type === "session.action.result").length, count)
  assert.deepEqual([...f.data], before)
})

test("attack-only dice consume ammo but damage-only dice do not consume again", async () => {
  const f = setup()
  await f.actor.handleDiceRoll(f.socket, f.connection, dice("weapon-attack"))
  assert.equal(quantity(f.inventory(), bulletKey), 9)
  await f.actor.handleDiceRoll(f.socket, f.connection, dice("weapon-damage"))
  assert.equal(quantity(f.inventory(), bulletKey), 9)
  assert.equal(quantity(f.inventory(), powderKey), 4)
  assert.ok(f.socket.messages.some(message => message.type === "session.dice.result" && message.result.kind === "damage"))
})

test("action and attack-only requests cannot reuse an id to obtain a different free attack", async () => {
  const f = setup(), request = action()
  await f.actor.handleActionRoll(f.socket, f.connection, request)
  await f.actor.handleDiceRoll(f.socket, f.connection, { ...dice("weapon-attack"), requestId: request.requestId })
  assert.equal(quantity(f.inventory(), bulletKey), 8)
  assert.equal(quantity(f.inventory(), powderKey), 3)
})

test("selection and recovery rules survive character serialization", () => {
  const gun = weapon({ ammunitionRecovery: { [powderKey]: { mode: "destroy" }, [bulletKey]: { mode: "chance", breakChance: 25 } } })
  const f = setup({ gun })
  const restored = m.CharacterTemplate.fromJSON(f.data.get("abilities-state").hero.character).get("equipment").weapons[0]
  assert.deepEqual(m.getSelectedAmmunitionKeys(restored), [bulletKey, powderKey])
  assert.deepEqual(restored.ammunitionRecovery, gun.ammunitionRecovery)
})

test("no ammo is spent on missing weapons, disabled digital dice announcements, or non-ammunition weapons", async () => {
  const f = setup()
  await f.actor.handleActionRoll(f.socket, f.connection, { ...action(), source: { type: "weapon", weaponId: "missing" } })
  assert.equal(quantity(f.inventory(), bulletKey), 10)
  const disabled = setup({ enabled: false })
  await disabled.actor.handleActionRoll(disabled.socket, disabled.connection, action())
  assert.equal(quantity(disabled.inventory(), bulletKey), 10)
  const sword = setup({ gun: weapon({ properties: [] }) })
  await sword.actor.handleActionRoll(sword.socket, sword.connection, action())
  assert.equal(quantity(sword.inventory(), bulletKey), 10)
  assert.ok(sword.socket.messages.some(message => message.type === "session.action.result"))
})

test("manual multi-ammo consumption follows the same all-or-nothing policy and rejects stale subsets", async () => {
  const f = setup()
  const message = keys => JSON.stringify({ type: "session.inventory.operation", operation: { type: "character.ammunition.spend", characterId: "hero", weaponId: "gun", ammunitionKeys: keys, quantity: 2 } })
  await f.ammoActor.webSocketMessage(f.socket, message([bulletKey]))
  assert.equal(f.socket.messages.at(-1).code, "AMMUNITION_SELECTION_INVALID")
  assert.equal(quantity(f.inventory(), bulletKey), 10)
  await f.ammoActor.webSocketMessage(f.socket, message([bulletKey, powderKey]))
  assert.equal(quantity(f.inventory(), bulletKey), 8)
  assert.equal(quantity(f.inventory(), powderKey), 3)
})

test("owners can fire their weapon; other players cannot spend or roll for them", async () => {
  const f = setup()
  const denied = { ...f.connection, role: "PLAYER", userId: "other" }
  await f.actor.handleActionRoll(f.socket, denied, action())
  assert.equal(f.socket.messages.at(-1).code, "CHARACTER_ACCESS_DENIED")
  assert.equal(quantity(f.inventory(), bulletKey), 10)
  await f.actor.handleActionRoll(f.socket, { ...denied, userId: "owner" }, action())
  assert.equal(quantity(f.inventory(), bulletKey), 9)
})

test("manual wire validation accepts legacy and multi-ammo commands but rejects duplicates and malformed arrays", () => {
  const parse = fields => m.parseInventoryClientMessage(JSON.stringify({ type: "session.inventory.operation", operation: { type: "character.ammunition.spend", characterId: "hero", weaponId: "gun", quantity: 1, ...fields } }))
  assert.ok(parse({ ammunitionKey: bulletKey, ammunitionName: "Bala" }))
  assert.ok(parse({ ammunitionKeys: [bulletKey, powderKey] }))
  for (const keys of [[], [bulletKey, bulletKey], [""], [1], "bullet", Array.from({ length: 21 }, (_, i) => String(i))]) assert.equal(parse({ ammunitionKeys: keys }), null)
})

test("pockets and inventory form one stock, with pockets spent first and surviving stacks kept in place", () => {
  const loose = [{ ...bullet, id: "loose-bullets", quantity: 3 }]
  const tool = { id: "tool", name: "Ferramenta", kind: "tool", quantity: 1 }
  const pockets = [{ ...bullet, id: "ready-bullets", quantity: 2 }, tool, powder]
  const before = structuredClone({ loose, pockets })
  const plan = m.planWeaponAmmunitionSpend(loose, weapon(), 4, Math.random, pockets)
  assert.equal(plan.ok, true)
  assert.equal(m.getWeaponAmmunitionShots([...pockets, ...loose], weapon()), 5)
  assert.deepEqual(plan.inventory, [{ ...loose[0], quantity: 1 }])
  assert.deepEqual(plan.pockets, [tool, { ...powder, quantity: 1 }])
  assert.equal(quantity(plan.recoverable, bulletKey), 4)
  assert.equal(quantity(plan.recoverable, powderKey), 4)
  assert.deepEqual({ loose, pockets }, before)
})

test("a missing component across both locations never partially consumes a pocket stack", () => {
  const loose = [], pockets = [{ ...bullet, quantity: 20 }]
  const before = structuredClone(pockets)
  const plan = m.planWeaponAmmunitionSpend(loose, weapon(), 1, () => { throw Error("No random roll on shortage") }, pockets)
  assert.equal(plan.code, "AMMUNITION_INSUFFICIENT")
  assert.deepEqual(pockets, before)
  assert.deepEqual(loose, [])
})

test("automatic attacks consume pocket-only ammunition, apply recovery rules and snapshot pockets for undo", async () => {
  const gun = weapon({ ammunitionRecovery: { [powderKey]: { mode: "destroy" } } })
  const pockets = [{ ...bullet, quantity: 20 }, { ...powder, quantity: 20 }]
  const f = setup({ gun, items: [], pockets })
  await f.actor.handleActionRoll(f.socket, f.connection, action())
  const saved = f.data.get("abilities-state").hero.character
  assert.deepEqual(saved.inventory, [])
  assert.equal(quantity(saved.equipment.pockets, bulletKey), 19)
  assert.equal(quantity(saved.equipment.pockets, powderKey), 19)
  assert.equal(quantity(f.data.get("inventory-state").groundInventory, bulletKey), 1)
  assert.equal(quantity(f.data.get("inventory-state").groundInventory, powderKey), 0)
  assert.deepEqual(saved.equipment.weapons[0], gun)
  const snapshot = f.data.get("hp-log")[0].reverseOperation.snapshot
  assert.deepEqual(snapshot.abilities.hero.character.equipment.pockets, pockets)
  assert.deepEqual(snapshot.inventory.groundInventory, [])
  assert.ok(f.socket.messages.some(message => message.type === "session.action.result"))
})

test("manual batches spend from both locations without moving remaining ammunition between them", async () => {
  const f = setup({ items: [{ ...bullet, id: "loose", quantity: 3 }], pockets: [{ ...bullet, quantity: 1 }, powder] })
  await f.ammoActor.webSocketMessage(f.socket, JSON.stringify({ type: "session.inventory.operation", operation: {
    type: "character.ammunition.spend", characterId: "hero", weaponId: "gun", ammunitionKeys: [bulletKey, powderKey], quantity: 2,
  } }))
  const saved = f.data.get("abilities-state").hero.character
  assert.equal(saved.inventory[0].id, "loose")
  assert.equal(saved.inventory[0].quantity, 2)
  assert.deepEqual(saved.equipment.pockets, [{ ...powder, quantity: 3 }])
})

test("depleting pocket ammunition frees its slots and the next shot cannot fire without stock", async () => {
  const f = setup({ items: [], pockets: [{ ...bullet, quantity: 1 }, { ...powder, quantity: 1 }] })
  await f.actor.handleDiceRoll(f.socket, f.connection, dice("weapon-attack"))
  assert.deepEqual(f.data.get("abilities-state").hero.character.equipment.pockets, [])
  const before = structuredClone([...f.data])
  await f.actor.handleDiceRoll(f.socket, f.connection, dice("weapon-attack"))
  assert.equal(f.socket.messages.at(-1).code, "AMMUNITION_INSUFFICIENT")
  assert.deepEqual([...f.data], before)
})
