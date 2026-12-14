import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"

const built = await build({
  stdin: { contents: `
    export * from "./apps/web/src/models/characters/characterHp";
    export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
    export { normalizeCharacterStateSeed, mutateState } from "./apps/session-server/src/routes/characters/sheet/characterState";
  `, loader: "ts", resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
  bundle: true, platform: "node", format: "esm", write: false, define: { "import.meta.env": "{}" },
})
const m = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))
const make = (currentMax = 39) => m.CharacterTemplate.fromJSON({
  id: "hero", sheet: { HP: { current: 49, max: 39, currentMax }, classes: [{ className: "fighter", level: 5 }] },
  abilities: [{ id: "tough", name: "Resistente", kind: "passive", bonuses: { maxHp: [{ type: "add", value: 0, formula: "2 * character.level" }] } }],
})
const edit = (character, total) => {
  const base = m.getBaseMaxHpForEffectiveTotal(character, total)
  assert.notEqual(base, null)
  return m.setMaxHp(character, base)
}

test("the real maximum includes talent formulas; editing the total never stores the bonus twice", () => {
  const character = make()
  assert.equal(m.getUnreducedEffectiveMaxHp(character), 49)
  assert.equal(character.getEffectiveMaxHp(), 49)
  const next = edit(character, 55)
  assert.equal(next.get("sheet").HP.max, 45)
  assert.equal(next.getEffectiveMaxHp(), 55)
  assert.equal(edit(next, 55).get("sheet").HP.max, 45)
  assert.equal(next.get("sheet").HP.current, character.get("sheet").HP.current, "editing the maximum does not heal")
})

test("equipment, ability and condition bonuses and penalties all contribute to the editable total", () => {
  let character = make()
  character = character.with("equipment", { ...character.get("equipment"), rings: [{ id: "ring", kind: "ring", bonuses: { maxHp: [{ type: "add", value: 5 }] } }] })
  character = character.withSheet("conditions", [{ id: "curse", name: "Maldição", duration: {}, bonuses: { maxHp: [{ type: "sub", value: 2 }] } }])
  assert.equal(m.getUnreducedEffectiveMaxHp(character), 52)
  const next = edit(character, 60)
  assert.equal(next.get("sheet").HP.max, 47)
  assert.equal(next.getEffectiveMaxHp(), 60)
  const unequipped = next.with("equipment", { ...next.get("equipment"), rings: [] })
  assert.equal(unequipped.getEffectiveMaxHp(), 55, "removing the item removes its bonus from the total")
})

test("temporary reductions remain distinct from the real maximum when editing and restoring", () => {
  const character = make(29)
  assert.equal(m.getUnreducedEffectiveMaxHp(character), 49)
  assert.equal(character.getEffectiveMaxHp(), 39)
  const next = edit(character, 55)
  assert.equal(next.get("sheet").HP.max, 45)
  assert.equal(m.getCurrentMaxHp(next), 29)
  assert.equal(next.getEffectiveMaxHp(), 39)
  assert.equal(m.restoreCurrentMaxHp(next).getEffectiveMaxHp(), 55)
})

test("the converted base has the same result in authoritative sessions, including HP clamping", () => {
  for (const currentMax of [39, 29]) {
    const character = make(currentMax)
    const value = m.getBaseMaxHpForEffectiveTotal(character, 35)
    const state = m.normalizeCharacterStateSeed({ characterId: "hero", current: 49, max: 39, currentMax, temporary: 3, maxHpBonus: 10 })
    const next = m.mutateState(state, { type: "character.hp.max.set", characterId: "hero", value })
    const local = edit(character, 35).get("sheet").HP
    assert.equal(next.max, local.max)
    assert.equal(next.currentMax, local.currentMax)
    assert.equal(next.current, local.current)
    assert.equal(next.currentMax + next.maxHpBonus, 35)
    assert.equal(next.temporary, 3)
  }
})

test("no-bonus sheets still edit normally; impossible totals never silently save a different value", () => {
  const plain = make().with("abilities", [])
  assert.equal(m.getUnreducedEffectiveMaxHp(plain), 39)
  assert.equal(edit(plain, 50).get("sheet").HP.max, 50)
  for (const value of [0, -1, NaN, Infinity, 20.5, 5]) assert.equal(m.getBaseMaxHpForEffectiveTotal(make(), value), null)
  const fixed = plain.with("abilities", [{ id: "fixed", kind: "passive", bonuses: { maxHp: [{ type: "flat", value: 60 }] } }])
  assert.equal(m.getUnreducedEffectiveMaxHp(fixed), 60)
  assert.equal(m.getBaseMaxHpForEffectiveTotal(fixed, 60), 39)
  assert.equal(m.getBaseMaxHpForEffectiveTotal(fixed, 70), null)
})
