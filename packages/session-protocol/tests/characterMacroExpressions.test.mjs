import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"
const built=await build({stdin:{contents:`
 export * from "./apps/web/src/models/characters/characterMacroExpressions";
 export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
 export { getEffectiveSkillProficiency, setManualSkillProficiency } from "./apps/web/src/models/characters/characterProficiencies";
 export { applyManualProficiencies } from "./apps/web/src/models/characters/applyManualProficiencies";
 export { createCompendiumCreature, normalizeCompendiumCreature } from "./apps/web/src/models/creatures/CompendiumCreature";
 export { getCreatureEffectiveSkillBonus } from "./apps/web/src/models/creatures/CreatureCombatRuntime";
`,loader:"ts",resolveDir:fileURLToPath(new URL("../../../",import.meta.url))},bundle:true,platform:"node",format:"esm",write:false})
const m=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].contents).toString("base64"))
const character=(level=5,intelligence=16)=>m.CharacterTemplate.fromJSON({id:"hero",sheet:{type:"pc",classes:[{className:"wizard",level}],attributes:{str:8,dex:14,con:10,int:intelligence,wis:10,cha:10}}})
test("visual variables retain legacy aliases and evaluate the current sheet at execution time",()=>{
  const int=m.macroVariableToken("character.attributeModifier.int"),proficiency=m.macroVariableToken("character.proficiencyBonus")
  assert.equal(int,"@int.mod");assert.equal(proficiency,"@proficiency")
  for(const [level,intelligence,bonus]of [[5,16,6],[9,18,8]]){
    const result=m.resolveMacroExpression("1d20 + "+int+" + "+proficiency,character(level,intelligence),{},"normal",false)
    assert.equal(result.ok,true);assert.equal(result.value.modifier,bonus)
  }
  const levelToken=m.macroVariableToken("character.level")
  assert.equal(levelToken,"@{character.level}")
  assert.equal(m.resolveMacroExpression("1d6 + "+levelToken,character(7),{},"normal",false).value.modifier,7)
})
test("general numeric variables, negative modifiers, parameters, advantage and critical remain compatible",()=>{
  const result=m.resolveMacroExpression("1d20 + @str.mod + @{character.level}",character(),{},"normal",false)
  assert.equal(result.value.expression,"1d20 + 4")
  const parameter=m.resolveMacroExpression("?{nivel|1|2|3}d8 + @int.mod",character(),{nivel:"3"},"normal",true)
  assert.equal(parameter.value.expression,"6d8 + 3")
  const advantage=m.resolveMacroExpression("1d20 + @proficiency",character(),{},"advantage",false)
  assert.equal(advantage.value.expression,"a-1d20 + 3")
  assert.equal(m.resolveMacroExpression("1d6 + @{character.inspiration}",character(),{},"normal",false).ok,false)
  assert.equal(m.resolveMacroExpression("1d6 + @{unknown.path}",character(),{},"normal",false).ok,false)
})
test("picker insertion completes a typed @, replaces a selection, and preserves surrounding expression terms",()=>{
  assert.deepEqual(m.insertMacroVariable("1d20 + @","@int.mod"),{value:"1d20 + @int.mod",cursor:15})
  assert.equal(m.insertMacroVariable("1d20","@proficiency").value,"1d20 + @proficiency")
  assert.equal(m.insertMacroVariable("1d20 + @dex.mod + 2","@int.mod",7,15).value,"1d20 + @int.mod + 2")
  assert.equal(m.insertMacroVariable("1d20 + 3","@int.mod",0,0).value,"@int.mod + 1d20 + 3")
  assert.equal(m.insertMacroVariable("d8","@{character.level}",0,0).value,"@{character.level}d8")
})

test("half proficiency rounds down in macros and passive perception and yields to stronger grants", () => {
  const hero = m.setManualSkillProficiency(character(), "perception", "half")
  assert.equal(m.getEffectiveSkillProficiency(hero, "perception"), "half")
  assert.equal(hero.getEffectivePassivePerception(), 11)
  assert.equal(m.resolveMacroExpression("1d20 + @{character.skill.perception}", hero, {}, "normal", false).value.modifier, 1)

  const halfGrant = { id: "half", name: "Percepção", category: "skill", halfProficiency: true }
  const trained = m.applyManualProficiencies(character(), [halfGrant])
  assert.equal(m.getEffectiveSkillProficiency(trained, "perception"), "half")
  const upgraded = m.applyManualProficiencies(trained, [{ id: "full", name: "Percepção", category: "skill" }])
  assert.equal(m.getEffectiveSkillProficiency(upgraded, "perception"), "proficient")
})

test("structured creature skill ranks survive normalization and override the matching text bonus", () => {
  const creature = m.createCompendiumCreature({
    name: "Sentinela", challengeRating: "5",
    abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
    skills: "Percepção +7, Furtividade +4",
    skillProficiencies: { perception: "half" },
  })
  const restored = m.normalizeCompendiumCreature(JSON.parse(JSON.stringify(creature)))
  assert.equal(restored.skillProficiencies.perception, "half")
  assert.equal(m.getCreatureEffectiveSkillBonus(restored, "perception"), 3)
  assert.equal(m.getCreatureEffectiveSkillBonus(restored, "stealth"), 4)
})
