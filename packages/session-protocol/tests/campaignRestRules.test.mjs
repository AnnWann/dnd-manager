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

test("exhaustion presets change derived stats and combine roll modes", () => {
  const rules14 = normalizeCampaignRestRules({ exhaustion: { preset: "2014" } }).exhaustion
  const rules24 = normalizeCampaignRestRules({ exhaustion: { preset: "2024" } }).exhaustion
  const exhausted = character().withStat("exhaustion", 4).withExhaustionRules(rules14)
  assert.equal(exhausted.getEffectiveMaxHp(), 10)
  assert.equal(exhausted.getExhaustionRollMode("save", "normal"), "disadvantage")
  assert.equal(exhausted.getExhaustionRollMode("save", "advantage"), "normal")
  const base = character()
  const modern = base.withExhaustionRules(rules24)
  assert.equal(modern.getSavingThrowBonus("con"), base.getSavingThrowBonus("con") - 4)
  assert.equal(modern.getEffectiveMobility(), base.getEffectiveMobility() - 3)
})

test("custom formulas resolve recovery and independently grant advantage and disadvantage", () => {
  const rules = normalizeCampaignRestRules({
    hitDice: "none", spellSlots: "none",
    formulas: { hitDice: "min(missing, 1)", spellSlots: "if(circle == 1, 1, 0)" },
    exhaustion: { preset: "custom", levels: ["", ""], formulas: {
      disadvantage: "save == 1", advantage: "attack == 1",
      d20: "if(check == 1, -level, 0)", recovery: "level",
    } },
  })
  const base = character()
  const custom = base.withExhaustionRules(rules.exhaustion)
  assert.equal(custom.getExhaustionRollMode("save", "normal"), "disadvantage")
  assert.equal(custom.getExhaustionRollMode("attack", "normal"), "advantage")
  assert.equal(custom.getEffectiveAbilityCheckBonus("con"), base.getEffectiveAbilityCheckBonus("con") - 2)
  assert.equal(rollShortRestHealing({ d8: 2 }, 1, () => 3, "die * 2 + con"), 14)
  const recovered = takeLongRest(custom, undefined, rules)
  assert.equal(recovered.get("sheet").stats.exhaustion, 0)
  assert.equal(recovered.get("sheet").HP.hitDice.d8.current.quantity, 3)
  assert.equal(recovered.getSpellSlots()[1].current, 1)
})

test("level-budget recovery floors the total and spends it from lower circles first", () => {
  const base = character()
  const magic = base.get("magic")
  const mixed = base.with("magic", {
    ...magic,
    spells: {
      ...magic.spells,
      slots: {
        1: { level: 1, max: 3, current: 1 },
        2: { level: 2, max: 2, current: 0 },
        3: { level: 3, max: 1, current: 0 },
      },
    },
  })
  const rules = normalizeCampaignRestRules({ spellSlots: "levelBudget", spellSlotRestInterval: 2 })
  const first = takeLongRest(mixed, undefined, rules)
  assert.equal(first.getSpellSlots()[1].current, 1)
  const second = takeLongRest(first, undefined, rules).getSpellSlots()
  assert.deepEqual([second[1].current, second[2].current, second[3].current], [3, 2, 0])
  const single = takeLongRest(base, undefined, normalizeCampaignRestRules({ spellSlots: "levelBudget" }))
  assert.equal(single.getSpellSlots()[1].current, 3)
})
