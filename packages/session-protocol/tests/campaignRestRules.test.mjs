import assert from "node:assert/strict"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"

const bundle = await build({
  stdin: {
    contents: `
      export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
      export { takeLongRest, takePartialLongRest, takeShortRest } from "./apps/web/src/models/characters/characterRest";
      export { normalizeCampaignRestRules, rollShortRestHealing } from "./apps/web/src/shared/rest/campaignRestRules";
    `,
    loader: "ts",
    resolveDir: fileURLToPath(new URL("../../../", import.meta.url)),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
})
const {
  CharacterTemplate, normalizeCampaignRestRules, rollShortRestHealing,
  takeLongRest, takePartialLongRest, takeShortRest,
} = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"))

function character() {
  const base = CharacterTemplate.fromJSON({ id: "test", name: "Test" })
  const sheet = base.get("sheet")
  return base.withPatch({
    sheet: {
      ...sheet,
      type: "npc",
      HP: {
        ...sheet.HP, current: 1, max: 20, currentMax: 20,
        hitDice: { d8: { max: { quantity: 3, sides: "d8" }, current: { quantity: 2, sides: "d8" } } },
      },
      stats: { ...sheet.stats, exhaustion: 2 },
    },
    magic: { spells: { knownSpells: [], slots: { 1: { level: 1, max: 4, current: 0 } } } },
  })
}

test("one batch spends every selected die and applies Constitution to each roll", () => {
  const rolled = rollShortRestHealing({ d8: 2 }, -2, () => 5)
  const rested = takeShortRest(character(), rolled, { d8: 2 })
  assert.equal(rolled, 6)
  assert.equal(rested.get("sheet").HP.current, 7)
  assert.equal(rested.get("sheet").HP.hitDice.d8.current.quantity, 0)
})

test("long rest waits for the next complete rest and a partial rest breaks the streak", () => {
  const rules = normalizeCampaignRestRules({
    hitDice: "none", spellSlots: "half", spellSlotRestInterval: 2,
    exhaustion: { preset: "2024" },
  })
  const first = takeLongRest(character(), undefined, rules)
  assert.equal(first.getSpellSlots()[1].current, 0)
  assert.equal(first.get("sheet").HP.hitDice.d8.current.quantity, 2)
  assert.equal(first.get("sheet").stats.exhaustion, 1)
  assert.equal(takeLongRest(first, undefined, rules).getSpellSlots()[1].current, 2)
  const partial = takePartialLongRest(first, undefined, rules)
  assert.equal(takeLongRest(partial, undefined, rules).getSpellSlots()[1].current, 0)
})
