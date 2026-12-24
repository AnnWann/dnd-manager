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

test("new non-unique actors roll six hit dice independently; unique actors keep their sheet HP by default", (t) => {
  const ordinary = createCompendiumCreature({
    id: "ordinary", name: "Guarda", maxHp: 50, hitDice: "12d8+24",
    abilityScores: { str: 10, dex: 10, con: 14, int: 10, wis: 10, cha: 10 },
  })
  const unique = createCompendiumCreature({ id: "unique", name: "Capitã", maxHp: 50, unique: true })
  const companion = createCompendiumCreature({ id: "companion", name: "Aliado", maxHp: 43, ownerUserId: "player" })
  let draws = 0
  t.mock.method(Math, "random", () => draws++ < 6 ? 0 : 0.99)
  const entries = [
    ...createCreatureInitiativeEntries(ordinary, [], { quantity: 2, deferHpRoll: true, digitalDiceEnabled: false }),
    ...createCreatureInitiativeEntries(unique, [], { deferHpRoll: true, digitalDiceEnabled: false }),
    ...createCreatureInitiativeEntries(companion, [], { deferHpRoll: true, digitalDiceEnabled: false }),
  ]
  const result = applyInitiativeOperation(createInitiativeSession(), {
    type: "initiative.entries.add", characterId: "session", entries,
  }, { creationRevision: 1, config: { creatureCompendium: [ordinary, unique, companion] } }, {}, {})
  assert.equal(result.ok, true)
  const added = result.operation.entries
  assert.deepEqual(added.filter(entry => entry.sourceId === "compendium:ordinary").map(entry => entry.maxHp).sort((a, b) => a - b), [18, 60])
  assert.equal(added.find(entry => entry.sourceId === "compendium:unique").maxHp, 50)
  assert.equal(added.find(entry => entry.sourceId === "compendium:companion").maxHp, 43)
  assert.ok(added.every(entry => entry.currentHp === entry.maxHp))
  assert.equal(draws, 12)
  const local = createCreatureInitiativeEntries(ordinary, [], { digitalDiceEnabled: false })
  assert.equal(local[0].maxHp, 60)
  assert.equal(draws, 18)
})
