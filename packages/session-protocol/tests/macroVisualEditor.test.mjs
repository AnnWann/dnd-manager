import assert from "node:assert/strict"
import test from "node:test"
import {build} from "esbuild"
import {fileURLToPath} from "node:url"
const built=await build({stdin:{contents:`
 export * from "./apps/web/src/models/characters/macroVisualEditor";
 export * from "./apps/web/src/models/characters/macroTextParts";
 export {CharacterTemplate} from "./apps/web/src/models/characters/CharacterTemplate";
 export {resolveMacroRoll} from "./apps/session-server/src/routes/session/macroRoll";
 export {isCharacterMacro} from "./apps/web/src/models/characters/characterMacros";
 export {evaluateMacroExpression,compileMacroExpression} from "./packages/game-core/src/macroExpression";
`,loader:"ts",resolveDir:fileURLToPath(new URL("../../../",import.meta.url))},bundle:true,platform:"node",format:"esm",write:false,define:{"import.meta.env":"{}"}})
const m=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].contents).toString("base64"))
const character=m.CharacterTemplate.fromJSON({id:"hero",sheet:{classes:[{className:"wizard",level:5}],attributes:{int:18}}})
const request=macro=>({requestId:"one",characterId:"hero",mode:"normal",source:{type:"macro",macro}})
const run=(macro,die=20)=>m.resolveMacroRoll(request(macro),character,true,sides=>sides===20?die:sides)

test("all visual starters produce valid runnable macros without manually entering a formula",()=>{
 for(const type of ["attack","roll","dc","text"]){const macro=m.macroFromStarter(type,type);assert.equal(m.isCharacterMacro(macro),true);const result=run(macro);assert.equal(result.ok,true,result.message)}
 const attack=run(m.macroFromStarter("attack","attack"))
 assert.equal(attack.result.instances[0].attack.total,27)
 assert.equal(attack.result.instances[1].damages[0].groups[0].quantity,6)
 const dc=m.resolveMacroRoll(request(m.macroFromStarter("dc","dc")),character,true,()=>assert.fail("DC must not roll"))
 assert.equal(dc.result.instances[0].display,"15")
})
test("visual dice and bonuses preserve character references and named captures",()=>{
 const macro=m.macroFromStarter("a","attack")
 macro.rolls[0].captures=[{name:"d20",expression:"ataque.natural"}]
 const source=macro.rolls[0].expression
 const visual=m.readVisualFormula(source,macro)
 assert.equal(visual.type,"basic")
 visual.value.dice.count=1
 visual.value.terms.push({sign:1,operand:{type:"number",value:2}})
 const copy=structuredClone(macro)
 copy.rolls[0].expression=m.writeVisualFormula(visual)
 assert.deepEqual(copy.rolls[0].captures,macro.rolls[0].captures)
 assert.equal(run(copy).result.instances[0].attack.total,29)
 assert.equal(macro.rolls[0].expression,source,"reading and editing the visual model does not mutate the saved macro")
})
test("visual conditions distinguish the natural die from the total with no hardcoded critical-only condition",()=>{
 const macro=m.macroFromStarter("a","attack")
 for(const field of ["natural","total"]){
  const condition={join:"&&",clauses:[{left:{type:"reference",value:`ataque.${field}`},operator:"==",right:{type:"number",value:20}}]}
  macro.rolls[1].when=m.writeVisualCondition(condition)
  macro.rolls[0].expression="1d20 + 4"
  macro.rolls[1].criticalWhen=""
  const result=run(macro,16)
  assert.equal(result.ok,true)
  assert.equal(result.result.instances.length,field==="natural"?1:2)
  assert.deepEqual(m.readVisualCondition(macro.rolls[1].when,macro),condition)
 }
})
test("legacy negated conditions can be edited visually without changing their truth table",()=>{
 const macro=m.macroFromStarter("a","attack")
 const source="!(ataque.natural >= 19 && ataque.natural != 1)"
 const visual=m.readVisualCondition(source,macro)
 assert.ok(visual)
 for(const natural of [1,2,18,19,20]){
  const values=new Map([["ataque.natural",natural]])
  const evalSource=s=>m.evaluateMacroExpression(m.compileMacroExpression(s),values).value
  assert.equal(evalSource(source),evalSource(m.writeVisualCondition(visual)))
 }
})
test("conditional dice stay general and preserve lazy branch selection after a visual round trip",()=>{
 const macro=m.macroFromStarter("a","attack")
 macro.rolls[0].captures=[{name:"critico",expression:"ataque.natural == 20"}]
 macro.rolls[1].expression="if(critico, 6d6, 3d6)";macro.rolls[1].criticalWhen=""
 const visual=m.readVisualFormula(macro.rolls[1].expression,macro)
 assert.equal(visual.type,"choice")
 macro.rolls[1].expression=m.writeVisualFormula(visual)
 assert.equal(run(macro,20).result.instances[1].damages[0].groups[0].quantity,6)
 assert.equal(run(macro,16).result.instances[1].damages[0].groups[0].quantity,3)
})
test("advanced formulas remain unsupported in the simple adapter instead of being silently flattened",()=>{
 const macro=m.macroFromStarter("a","attack")
 for(const expression of ["max(1d6, 1d8) + floor(character.level / 2)","if(ataque.total > 10, dice(2, 8), max(1d4, 1d6))"]){
  assert.equal(m.readVisualFormula(expression,macro),null)
 }
 assert.equal(m.readVisualCondition("(ataque.total > 10 && ataque.natural > 2) || ataque.total == 0",macro),null)
 const source=structuredClone(macro)
 m.readVisualFormula(macro.rolls[0].expression,macro);m.visualReferences(macro,1,character)
 assert.deepEqual(macro,source)
})
test("visual reference labels explain natural dice and bonuses using display names",()=>{
 const macro=m.macroFromStarter("a","attack")
 const refs=m.visualReferences(macro,1,character)
 assert.match(refs.find(v=>v.value==="ataque.natural").label,/dado natural \(sem bônus\)/)
 assert.match(refs.find(v=>v.value==="ataque.total").label,/total \(com bônus\)/)
 assert.equal(m.referenceLabel("character.attributeModifier.int",refs),"Inteligência (modificador)")
 assert.equal(refs.some(v=>v.label.includes("(ataque)")),false)
})
test("arithmetic calculations such as half damage can be read and changed visually",()=>{
 const macro=m.macroFromStarter("a","attack")
 const visual=m.readVisualFormula("floor(dano.total / 2)",macro)
 assert.equal(visual.type,"math");assert.equal(visual.operator,"half")
 assert.equal(m.writeVisualFormula(visual),"floor(dano.total / 2)")
})

test("message chips preserve wrapped references and advanced expressions when ordinary text changes",()=>{
 const source="Total {{ataque.total}} / {{if(true, '}}', 'x')}} / @{input.nivel-extra}"
 const parts=m.macroTextParts(source)
 assert.equal(parts.filter(p=>p.expression).length,3)
 parts[0].text="Resultado: "
 const serialized=m.serializeMacroTextParts(parts)
 assert.match(serialized,/\{\{ataque.total\}\}/)
 assert.match(serialized,/if\(true, '\}\}', 'x'\)/)
 assert.match(serialized,/\{\{@\{input.nivel-extra\}\}\}/)
 assert.equal(m.compileMacroExpression("@{input.nivel-extra}").references[0],"input.nivel-extra")
})
test("visual summaries keep implementation paths out of the play cards",()=>{
 const macro=m.macroFromStarter("a","attack"),refs=m.visualReferences(macro,0,character)
 const summary=m.visualSummary("1d20 + character.attributeModifier.int + character.proficiencyBonus",macro,refs)
 assert.match(summary,/Inteligência/);assert.match(summary,/proficiência/)
 assert.equal(summary.includes("character."),false)
})
