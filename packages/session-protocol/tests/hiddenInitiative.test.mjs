import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"

const compiled = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL("../../../", import.meta.url)),
    contents: [
      'export { sendVisibilityFiltered } from "./apps/session-server/src/routes/session/visibilityDelivery"',
      'export { applyInitiativeOperation } from "./apps/session-server/src/routes/initiative/InitiativeSessionActor"',
      'export { createInitiativeSession } from "./apps/web/src/models/initiative/Initiative"',
      'export { createCreatureInitiativeEntries } from "./apps/web/src/models/initiative/creatureInitiativeEntries"',
      'export { createCompendiumCreature } from "./apps/web/src/models/creatures/CompendiumCreature"',
    ].join("\n"),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  conditions: ["types"],
  write: false,
})
const {
  sendVisibilityFiltered, applyInitiativeOperation, createInitiativeSession,
  createCreatureInitiativeEntries, createCompendiumCreature,
} = await import("data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].contents).toString("base64"))

function deliver(session, role, type) {
  let delivered
  sendVisibilityFiltered({
    deserializeAttachment: () => ({ role, userId: role, canReadAnyCharacter: true }),
    send: (value) => { delivered = JSON.parse(value) },
  }, { type, state: { initialized: true, session } })
  return delivered.state.session
}

test("hidden first rolls, turn IDs and multiple turns stay private until the creature is revealed", () => {
  const creature = createCompendiumCreature({ name: "Emboscador", unique: true, initiativeTurns: 2 })
  const hidden = createCreatureInitiativeEntries(creature, [], { hidden: true, roll: () => 19 })
  const added = applyInitiativeOperation(createInitiativeSession(), {
    type: "initiative.entries.add", characterId: "session",
    entries: [...hidden, { name: "Visível", sourceType: "monster", initiative: 10, initiativeBonus: 0, side: "enemy" }],
  }, null, {}, {})
  assert.equal(added.ok, true)
  const [first, second, visible] = added.session.entries
  const combat = { ...added.session, started: true, activeEntryId: first.id, roundAnchorEntryId: first.id }
  for (const type of ["session.initiative.snapshot", "session.initiative.updated"]) {
    const player = deliver(combat, "PLAYER", type)
    assert.deepEqual(player.entries.map(entry => entry.id), [visible.id])
    assert.equal(player.entries[0].order, 0)
    assert.equal(player.activeEntryId, undefined)
    assert.equal(player.roundAnchorEntryId, undefined)
    assert.equal(player.started, true)
    assert.equal(deliver(combat, "MASTER", type).entries[0].initiative, 19)
  }
  const update = (session, hidden) => applyInitiativeOperation(session, {
    type: "initiative.entry.update", characterId: "session", entryId: first.id, patch: { hidden },
  }, null, {}, {}).session
  const revealed = deliver(update(combat, false), "PLAYER", "session.initiative.updated")
  assert.deepEqual(revealed.entries.map(entry => entry.id), [first.id, second.id, visible.id])
  assert.equal(revealed.activeEntryId, first.id)
  const hiddenAgain = deliver(update(update(combat, false), true), "PLAYER", "session.initiative.updated")
  assert.deepEqual(hiddenAgain.entries.map(entry => entry.id), [visible.id])
})

test("wear uses the current maximum and spends spell capacity in ascending circles", () => {
  const mage = createCompendiumCreature({
    id: "mage", name: "Mago", maxHp: 80, hitDice: "8d8+16",
    spellcasting: { casterLevel: 5, ability: "int", slots: { 1: 4, 2: 3, 3: 2 }, spells: [] },
    actions: [{ id: "one", name: "Especial", description: "", usage: { max: 1, reset: "longRest" } }],
  })
  const config = { creationRevision: 1, config: {
    creatureCompendium: [mage], creatureWear: { enabled: true, formula: "3" },
  } }
  const [draft] = createCreatureInitiativeEntries(mage, [], { digitalDiceEnabled: false })
  const added = applyInitiativeOperation(createInitiativeSession(), {
    type: "initiative.entries.add", characterId: "session",
    entries: [{ ...draft, wearRequest: { mode: "manual", condition: "partial" } }],
  }, config, {}, {})
  assert.equal(added.ok, true)
  const entry = added.session.entries[0]
  assert.equal(entry.maxHp, 80)
  assert.equal(entry.currentHp, 80)
  assert.deepEqual(entry.creatureSpellResources.slots, {
    1: { max: 4, current: 4 }, 2: { max: 3, current: 3 }, 3: { max: 2, current: 0 },
  })
  assert.equal(entry.creatureFeatureResources.one.used, 1)
  assert.equal(entry.wear.hitDice.available, 6)
  const player = deliver(added.session, "PLAYER", "session.initiative.updated")
  assert.equal(player.entries[0].wear, undefined)
  assert.equal(player.entries[0].creatureSpellResources, undefined)
  assert.equal(player.wearInstances, undefined)
  assert.equal(deliver(added.session, "MASTER", "session.initiative.updated").entries[0].wear.condition, "Parcialmente recuperado")
})

test("token initialization and reentry reuse an archived instance through a serialized session", () => {
  const creature = createCompendiumCreature({ id: "guard", name: "Guarda", maxHp: 80 })
  const config = { creationRevision: 1, config: {
    creatureCompendium: [creature], creatureWear: { enabled: true, formula: "3" },
  } }
  const [draft] = createCreatureInitiativeEntries(creature, [], { digitalDiceEnabled: false })
  const instance = { ...draft, wearInstanceId: "map-token", wearRequest: { mode: "automatic" } }
  const op = { type: "initiative.entries.add", characterId: "session", entries: [instance] }
  const token = applyInitiativeOperation(createInitiativeSession(), { ...op, wearOnly: true }, config, {}, {})
  assert.equal(token.ok, true)
  assert.equal(token.session.entries.length, 0)
  assert.equal(token.session.wearInstances["map-token"].currentHp, 60)
  const changed = { ...config, config: { ...config.config, creatureWear: { enabled: true, formula: "20" } } }
  const joined = applyInitiativeOperation(JSON.parse(JSON.stringify(token.session)), op, changed, {}, {})
  assert.equal(joined.session.entries[0].currentHp, 60)
  joined.session.entries[0].currentHp = 11
  const removed = applyInitiativeOperation(joined.session, {
    type: "initiative.entry.remove", characterId: "session", entryId: draft.id,
  }, changed, {}, {})
  const rejoined = applyInitiativeOperation(removed.session, op, changed, {}, {})
  assert.equal(rejoined.session.entries[0].currentHp, 11)
  assert.equal(rejoined.session.entries[0].wear.roll, 3)
  const reset = applyInitiativeOperation(rejoined.session, {
    ...op, wearOnly: true, resetWear: true, entries: [{ ...instance, wearRequest: { mode: "full" } }],
  }, changed, {}, {})
  assert.equal(reset.session.entries[0].currentHp, 80)
})

test("wear resolves negative and high rolls and shares a condition across different HP pools", () => {
  const first = createCompendiumCreature({ id: "first", name: "Guarda", maxHp: 80 })
  const second = createCompendiumCreature({ id: "second", name: "Batedor", maxHp: 40 })
  const config = { creationRevision: 1, config: {
    creatureCompendium: [first, second], creatureWear: { enabled: true, formula: "1d20", shared: true },
  } }
  const entries = [first, second].flatMap(creature =>
    createCreatureInitiativeEntries(creature, [], { digitalDiceEnabled: false })
      .map(entry => ({ ...entry, wearRequest: { mode: "automatic", shared: true, modifiers: { pursuit: 30 } } })))
  const added = applyInitiativeOperation(createInitiativeSession(), {
    type: "initiative.entries.add", characterId: "session", entries,
  }, config, {}, {})
  assert.equal(added.ok, true)
  assert.ok(added.session.entries.every(entry => entry.wear.total < 0 && entry.currentHp === entry.maxHp / 2))
  assert.equal(new Set(added.session.entries.map(entry => entry.wear.roll)).size, 1)
  const high = applyInitiativeOperation(createInitiativeSession(), {
    type: "initiative.entries.add", characterId: "session", entries: [{ ...entries[0], wearRequest: { mode: "automatic", manual: 50 } }],
  }, config, {}, {})
  assert.ok(high.session.entries[0].wear.total > 20)
  assert.equal(high.session.entries[0].currentHp, 80)
})

test("recorded recurring creatures recover according to the campaign without another wear roll", () => {
  const mage = createCompendiumCreature({
    id: "recurring", name: "Mago recorrente", unique: true, maxHp: 80, hitDice: "8d8+16",
    spellcasting: { casterLevel: 5, ability: "int", slots: { 1: 4, 2: 3, 3: 2 }, spells: [] },
  })
  const config = { creationRevision: 1, config: {
    creatureCompendium: [mage],
    creatureWear: { enabled: true, formula: "1" },
    restRules: { hitDice: "half", spellSlots: "levelBudget", spellSlotBudgetPercent: 75 },
  } }
  const entries = createCreatureInitiativeEntries(mage, [], { digitalDiceEnabled: false }).map(entry => ({ ...entry, wearRequest: { mode: "automatic" } }))
  const initial = applyInitiativeOperation(createInitiativeSession(), {
    type: "initiative.entries.add", characterId: "session", entries,
  }, config, {}, {})
  assert.equal(initial.session.entries[0].currentHp, 40)
  const rested = applyInitiativeOperation(initial.session, {
    type: "initiative.entries.add", characterId: "session", wearOnly: true, wearRest: true, entries,
  }, config, {}, {}).session.entries[0]
  assert.equal(rested.currentHp, 80)
  assert.equal(rested.creatureSpellResources.slots[1].current, 4)
  assert.equal(rested.creatureSpellResources.slots[3].current, 0)
  assert.equal(rested.wear.hitDice.available, 4)
  assert.equal(rested.wear.roll, 1)
})

test("rolled hit-point maximum is set before wear and a full reset overrides disabled HP wear", (t) => {
  const guard = createCompendiumCreature({ id: "roller", name: "Guarda", maxHp: 80, hitDice: "8d8+16" })
  const entries = createCreatureInitiativeEntries(guard, [], { digitalDiceEnabled: false }).map(entry => ({ ...entry, wearRequest: { mode: "automatic" } }))
  t.mock.method(Math, "random", () => 0.5)
  const config = { creationRevision: 1, config: {
    creatureCompendium: [guard], creatureWear: { enabled: true, formula: "3" },
  } }
  const initial = applyInitiativeOperation({ ...createInitiativeSession(), rollCreatureHp: true }, {
    type: "initiative.entries.add", characterId: "session", entries,
  }, config, {}, {})
  const worn = initial.session.entries[0]
  assert.equal(worn.maxHp, 56)
  assert.equal(worn.currentHp, 42)
  const reset = applyInitiativeOperation(initial.session, {
    type: "initiative.entries.add", characterId: "session", wearOnly: true, resetWear: true,
    entries: [{ ...worn, wearRequest: { mode: "full" } }],
  }, { ...config, config: { ...config.config, creatureWear: { enabled: true, categories: [] } } }, {}, {})
  assert.equal(reset.session.entries[0].currentHp, 56)
  assert.equal(reset.session.entries[0].maxHp, 56)
})

test("campaign wear rules never activate wear without a situational request", () => {
  const creature = createCompendiumCreature({ id: "guard", name: "Guarda", maxHp: 80 })
  const [ordinary, worn] = createCreatureInitiativeEntries(creature, [], {
    quantity: 2, digitalDiceEnabled: false,
  })
  const config = { creationRevision: 1, config: {
    creatureCompendium: [creature], creatureWear: { enabled: true, mode: "automatic", formula: "3" },
  } }
  const result = applyInitiativeOperation(createInitiativeSession(), {
    type: "initiative.entries.add", characterId: "session",
    entries: [ordinary, { ...worn, wearRequest: { mode: "automatic" } }],
  }, config, {}, {})
  assert.equal(result.ok, true)
  assert.equal(result.session.entries.find(entry => entry.id === ordinary.id).currentHp, 80)
  assert.equal(result.session.entries.find(entry => entry.id === ordinary.id).wear, undefined)
  assert.equal(result.session.entries.find(entry => entry.id === worn.id).currentHp, 60)
  assert.equal(Object.keys(result.session.wearInstances).length, 1)
})
