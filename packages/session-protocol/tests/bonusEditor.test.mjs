import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
const require = createRequire(import.meta.url)
const built = await build({
  stdin: { contents: `
    export { BonusesFields, flattenBonuses } from "./apps/web/src/features/characters/inventory/equipmentBonusFields";
  `, loader:"ts",resolveDir:fileURLToPath(new URL("../../../",import.meta.url)) },
  bundle:true,platform:"node",format:"esm",write:false,jsx:"automatic",loader:{".css":"empty"},define:{"import.meta.env":"{}"},
  plugins:[{name:"contexts",setup(b){
    b.onResolve({filter:/^(?:react(?:-dom)?(?:\/.*)?|lucide-react|axios)$/},args=>({path:pathToFileURL(require.resolve(args.path)).href,external:true}))
    b.onResolve({filter:/\/useSessionRuntime$/},()=>({path:"session",namespace:"fixture"}))
    b.onResolve({filter:/\/contexts\/magicContext$/},()=>({path:"magic",namespace:"fixture"}))
    b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({contents:path==="session"?"export const useOptionalSessionRuntime=()=>null":"export const useOptionalMagicContext=()=>null; export const useMagicContext=()=>({getMetamagicsByIds:()=>[],getSpellByIndex:()=>undefined})"}))
  }}],
})
const m=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].contents).toString("base64"))

const bonus = value => ({
  type: "sub", value, formula: "character.level",
  roll: { mode: "manual", dice: "1d6", formula: "character.proficiencyBonus" },
  label: "Preservar", activationInputs: { amount: 3 },
})
const direct = ["armorClass","initiative","maxHp","temporaryHp","passivePerception","attackBonus",
  "generalTestBonus","abilityCheckBonus","savingThrowBonus","saveDcBonus","speed"]
const scoped = ["weaponAttackBonus","spellAttackBonus","abilityCheckAttributeBonus",
  "savingThrowAttributeBonus","spellSaveDcBonus","abilitySaveDcBonus"]
function fixture() {
  return {
    ...Object.fromEntries(direct.map(key => [key, [bonus(1), bonus(2)]])),
    ...Object.fromEntries(scoped.map(key => [key, [
      { attribute: "str", bonus: bonus(1) },
      { attribute: "cha", ...(key === "weaponAttackBonus" ? { weaponId: "missing-weapon" } : {}), bonus: bonus(2) },
    ]])),
    attribute: [{ attribute: "int", bonus: bonus(1) }, { attribute: "wis", bonus: bonus(2) }],
    attributeModifier: [{ attribute: "con", bonus: bonus(1) }, { attribute: "dex", bonus: bonus(2) }],
    skillCheckBonus: [{ bonus: bonus(1) }, { skill: "stealth", bonus: bonus(2) }],
    damageBonus: [{ ...bonus(1), damageFilter: { scope: "spell", delivery: "save", spellId: "fireball", attribute: "int" } }],
    weaponDamageBonus: [{ attribute: "str", weaponId: "sword", bonus: bonus(2) }],
    spellDamageBonus: [{ attribute: "cha", bonus: bonus(2) }],
    damageAffinities: [
      { kind: "resistance", damageType: "fire", qualifier: "magical" },
      { kind: "vulnerability", damageType: "cold", qualifier: "nonmagical" },
    ],
    onUseHp: [
      { kind: "heal", bonus: bonus(1) },
      { kind: "damage", bonus: bonus(2), damageType: "necrotic", magical: true, ignoreResistance: true, bypassTemporaryHp: true },
    ],
  }
}
test("every saved modifier exposes a pencil and an editable descriptor", () => {
  const bonuses = fixture()
  const entries = m.flattenBonuses(bonuses)
  const html = renderToStaticMarkup(createElement(m.BonusesFields, {
    bonuses, onChange() {}, allowOnUseHp: true, onlyOnUseHp: true,
  }))
  assert.equal((html.match(/aria-label="Editar /g) ?? []).length, entries.length)
  assert.ok(entries.length > 40)
  for (const entry of entries) {
    assert.ok(entry.initialEntry, entry.id)
    assert.equal(typeof entry.update, "function", entry.id)
  }
})
test("editing each category replaces its exact entry while preserving its siblings and source data", () => {
  const bonuses = fixture()
  const before = structuredClone(bonuses)
  for (const entry of m.flattenBonuses(bonuses)) {
    const initial = entry.initialEntry
    // Legacy damage entries intentionally migrate to the unified damage collection.
    if (entry.id.startsWith("weaponDamageBonus-") || entry.id.startsWith("spellDamageBonus-")) continue
    assert.deepEqual(JSON.parse(JSON.stringify(entry.update(bonuses, initial))), JSON.parse(JSON.stringify(bonuses)), entry.id + " round trip")
    const edited = structuredClone(initial)
    if (edited.target === "damageAffinity") edited.affinity.kind = "immunity"
    else if (edited.target === "onUseHp") edited.effect.bonus.value = 99
    else edited.bonus.value = 99
    const updated = entry.update(bonuses, edited)
    const key = initial.target === "damageAffinity" ? "damageAffinities" : initial.target
    const index = Number(entry.id.slice(entry.id.lastIndexOf("-") + 1))
    assert.equal(updated[key].length, bonuses[key].length, entry.id + " no duplicate")
    for (const otherKey of Object.keys(bonuses)) {
      if (otherKey !== key) assert.deepEqual(updated[otherKey], bonuses[otherKey], entry.id + " unrelated category")
    }
    for (let i = 0; i < bonuses[key].length; i++) {
      if (i !== index) assert.deepEqual(updated[key][i], bonuses[key][i], entry.id + " sibling")
    }
    const actual = m.flattenBonuses(updated).find(saved => saved.id === entry.id).initialEntry
    assert.deepEqual(actual, edited, entry.id + " saved fields")
  }
  assert.deepEqual(bonuses, before, "editing never mutates the source collection")
})
test("legacy damage editing retains filters, formulas and dice without duplicating the legacy entry", () => {
  const bonuses = fixture()
  for (const id of ["weaponDamageBonus-0", "spellDamageBonus-0"]) {
    const entry = m.flattenBonuses(bonuses).find(saved => saved.id === id)
    const edited = structuredClone(entry.initialEntry)
    edited.bonus.value = 99
    const updated = entry.update(bonuses, edited)
    const key = id.split("-")[0]
    assert.equal(updated[key].length, 0)
    assert.deepEqual(updated.damageBonus.at(-1), edited.bonus)
    assert.equal(updated.damageBonus.length, bonuses.damageBonus.length + 1)
  }
})
