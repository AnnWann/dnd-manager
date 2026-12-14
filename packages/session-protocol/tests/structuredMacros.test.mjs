import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"
const compiled = await build({
  stdin: { contents: `
    export * from "./packages/game-core/src/macroExpression";
    export * from "./packages/session-protocol/src/characterMacros";
    export * from "./apps/web/src/models/characters/macroReferenceCatalog";
    export * from "./apps/web/src/models/characters/structuredMacro";
    export { resolveMacroRoll } from "./apps/session-server/src/routes/session/macroRoll";
    export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
  `, loader: "ts", resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
  bundle: true, platform: "node", format: "esm", write: false, define: { "import.meta.env": "{}" },
})
const m = await import("data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].contents).toString("base64"))
const character = m.CharacterTemplate.fromJSON({ id: "hero", sheet: { classes: [{ className: "wizard", level: 5 }], attributes: { int: 18 } } })
const macro = rolls => ({ version: 2, id: "macro", name: "Estruturada", description: "", favorite: false, rolls })
const step = (key, kind, expression, extra = {}) => ({ key, label: key, kind, expression, ...extra })
function run(value, random = sides => sides, mode = "normal", parameters = {}, settings, diceEnabled = true) {
  return m.resolveMacroRoll({ requestId: "one", characterId: "hero", mode, source: { type: "macro", macro: value, parameters } }, character, diceEnabled, random, settings)
}
const display = (result, name) => result.result.instances.find(i => i.label === name)?.display
const evalExpr = (source, values = new Map(), random) => m.evaluateMacroExpression(m.compileMacroExpression(source, !!random), values, { random })

test("a natural 16 plus 4 totals 20 without matching a natural-20 condition", () => {
  const result = run(macro([
    step("ataque", "attack", "1d20 + 4", { captures: [{ name: "d20", expression: "ataque.natural" }, { name: "bonus", expression: "ataque.modifier" }] }),
    step("critico", "value", "d20 == 20", { hidden: true }),
    step("texto", "text", "Natural {{d20}}, bônus {{bonus}}, total {{ataque.total}}"),
    step("somenteCritico", "text", "Crítico", { when: "critico" }),
    step("totalVinte", "text", "Total vinte", { when: "ataque.total == 20" }),
  ]), () => 16)
  assert.equal(result.ok, true, result.message)
  assert.equal(display(result, "texto"), "Natural 16, bônus 4, total 20")
  assert.equal(display(result, "somenteCritico"), undefined)
  assert.equal(display(result, "totalVinte"), "Total vinte")
  assert.equal(display(result, "critico"), undefined)
})
test("expressions select a dice branch lazily, and later steps can compute from its result", () => {
  for (const natural of [20, 7]) {
    let calls = 0
    const result = run(macro([
      step("ataque", "attack", "1d20 + @proficiency + @int.mod"),
      step("critico", "value", "ataque.natural == 20", { hidden: true }),
      step("dano", "damage", "if(critico, 6d6, 3d6) + 4", { captures: [{ name: "cura", expression: "floor(dano.total / 2)" }] }),
      step("saida", "text", "**Dano:** {{dano.total}} · cura {{cura}} · {{if(critico, 'Crítico!', 'Normal')}}"),
    ]), sides => ++calls === 1 ? natural : sides)
    assert.equal(result.ok, true, result.message)
    assert.equal(calls, natural === 20 ? 7 : 4)
    assert.equal(display(result, "saida"), natural === 20 ? "**Dano:** 40 · cura 20 · Crítico!" : "**Dano:** 22 · cura 11 · Normal")
  }
})
test("references distinguish the kept d20 from both raw advantage/disadvantage dice", () => {
  for (const [mode, kept] of [["advantage", 19], ["disadvantage", 2]]) {
    let call = 0
    const result = run(macro([
      step("teste", "roll", "1d20 + 4"),
      step("texto", "text", "{{teste.natural}}; {{teste.die1}}/{{teste.die2}}; {{teste.group1.kept}}; {{teste.diceTotal}}; {{teste.rawTotal}}; {{teste.modifier}}"),
    ]), () => ++call === 1 ? 2 : 19, mode)
    assert.equal(result.ok, true, result.message)
    assert.equal(display(result, "texto"), `${kept}; 2/19; ${kept}; ${kept}; 21; 4`)
  }
})
test("captures expose individual dice and groups independently for mixed dice", () => {
  const queue = [2, 5, 8]
  const result = run(macro([
    step("r", "roll", "2d6 + 1d8 + 3", { captures: [{ name: "segundo", expression: "r.group1.die2" }, { name: "d8", expression: "r.group2.kept" }] }),
    step("out", "text", "{{r.total}}, {{r.diceTotal}}, {{r.modifier}}, {{r.count}}, {{r.min}}, {{r.max}}, {{segundo}}, {{d8}}"),
  ]), () => queue.shift())
  assert.equal(result.ok, true, result.message)
  assert.equal(display(result, "out"), "18, 15, 3, 3, 2, 8, 5, 8")
})
test("general conditions use parameters, arithmetic and boolean combinations independently of criticals", () => {
  let calls = 0
  const result = run(macro([
    step("alvo", "value", "input.ca", { hidden: true }),
    step("teste", "roll", "1d20 + 4"),
    step("bonus", "roll", "dice(input.quantidade, 6) + max(1, floor(teste.total / 3))", { when: "teste.total >= alvo && (input.tipo == 'fogo' || teste.natural == 7)" }),
    step("out", "text", "{{bonus.total}} / {{bonus.count}}"),
  ]), sides => ++calls === 1 ? 7 : sides, "normal", { ca: "10", quantidade: "2", tipo: "gelo" })
  assert.equal(result.ok, true, result.message)
  assert.equal(display(result, "out"), "15 / 2")
  assert.equal(calls, 3)
})
test("skipped steps do not roll and can be guarded through .executed with lazy if, && and ||", () => {
  const result = run(macro([
    step("pular", "roll", "1d20", { when: "false", captures: [{ name: "valor", expression: "pular.total" }] }),
    step("guardado", "value", "if(pular.executed, pular.total, 42)"),
    step("seguro", "value", "!pular.executed || pular.total > 1"),
    step("captura", "value", "valor.executed && valor > 0"),
  ]), () => assert.fail("skipped dice must not roll"))
  assert.equal(result.ok, true, result.message)
  assert.equal(display(result, "guardado"), "42")
  assert.equal(display(result, "seguro"), "true")
  assert.equal(display(result, "captura"), "false")
  assert.equal(result.result.instances.some(i => i.label === "pular"), false)
})
test("all control-flow branches are parsed but only the selected branch is evaluated", () => {
  assert.equal(evalExpr("if(true, 4, 1 / 0)").value, 4)
  assert.equal(evalExpr("false && missing > 0").value, false)
  assert.equal(evalExpr("true || missing > 0").value, true)
  assert.equal(evalExpr("false ? 1 / 0 : 2 + 3 * 4").value, 14)
  assert.equal(evalExpr("x-1", new Map([["x", 4]])).value, 3)
  assert.equal(evalExpr("clamp(sum(1, 2, 3), 0, 5)").value, 5)
  assert.equal(evalExpr("if(false, 200d6, 1d6)", new Map(), () => 4).groups[0].rolls.length, 1)
})
test("value and text steps never roll; complete expressions and character references work for a spell DC", () => {
  const result = run(macro([
    step("cd", "value", "8 + character.proficiencyBonus + @int.mod"),
    step("texto", "text", "CD {{cd}} · nível @{character.level} · proficiência @proficiency"),
  ]), () => assert.fail("display-only macro must not roll"))
  assert.equal(result.ok, true, result.message)
  assert.equal(display(result, "cd"), "15")
  assert.equal(display(result, "texto"), "CD 15 · nível 5 · proficiência 3")
})
test("unknown, future, self or cyclic references and duplicate names fail before any random call", () => {
  for (const steps of [
    [step("a", "roll", "1d20"), step("b", "value", "futura.total")],
    [step("a", "value", "a + 1")],
    [step("a", "value", "b"), step("b", "value", "a")],
    [step("a", "value", "1"), step("a", "value", "2")],
    [step("character", "value", "1")],
    [step("a", "roll", "1d20", { captures: [{ name: "x", expression: "y" }, { name: "y", expression: "x" }] })],
    [step("a", "value", "process.exit()")],
    [step("a", "value", "constructor('return 1')")],
    [step("a", "text", "{{unknown}}")],
    [step("a", "text", "{{1 + 2}")],
  ]) assert.equal(run(macro(steps), () => assert.fail("invalid references must not roll")).ok, false)
})
test("runtime errors explain unavailable dice and conditions must return booleans", () => {
  assert.equal(run(macro([step("a", "roll", "1d6"), step("b", "value", "a.natural")])).ok, false)
  const result = run(macro([step("a", "text", "x", { when: "1" })]))
  assert.equal(result.ok, false)
  assert.match(result.message, /true ou false/)
  assert.throws(() => evalExpr("1 / 0"), /limite/)
  assert.throws(() => m.compileMacroExpression("1d20"), /dados/)
})
test("campaign critical rules are explicit and downstream captures see their final total", () => {
  const result = run(macro([
    step("ataque", "attack", "1d20"),
    step("dano", "damage", "1d6 + 2", { criticalWhen: "ataque.natural == 20", captures: [{ name: "cura", expression: "floor(dano.total / 2)" }] }),
    step("texto", "text", "{{dano.total}} / {{cura}}"),
  ]), sides => sides === 20 ? 20 : 1, "normal", {}, { mode: "maximum" })
  assert.equal(result.ok, true, result.message)
  assert.equal(display(result, "texto"), "9 / 4")
  assert.equal(result.result.instances[1].damages[0].total, 9)
  assert.equal(result.result.critical, true)
})
test("legacy macros remain unchanged until edited; conversion preserves their conditions and threshold", () => {
  const legacy = { id: "old", name: "Antiga", description: "", favorite: false, criticalThreshold: 19, rolls: [
    { label: "Ataque", expression: "1d20 + 4" }, { label: "Dano", expression: "1d6" }, { label: "Extra", kind: "text", condition: "critical", expression: "Crítico" },
  ] }
  const snapshot = structuredClone(legacy), upgraded = m.upgradeCharacterMacro(legacy)
  assert.deepEqual(legacy, snapshot)
  assert.equal(upgraded.version, 2)
  assert.match(upgraded.rolls[1].criticalWhen, /etapa1.natural >= 19/)
  assert.equal(upgraded.rolls[2].when, upgraded.rolls[1].criticalWhen)
  for (const natural of [1, 18, 19, 20]) {
    let calls = 0
    const a = run(legacy, sides => ++calls === 1 ? natural : sides)
    calls = 0
    const b = run(upgraded, sides => ++calls === 1 ? natural : sides)
    assert.equal(b.ok, true, b.message)
    assert.equal(a.result.critical, b.result.critical)
    assert.equal(a.result.instances.flatMap(i => i.damages ?? [])[0].total, b.result.instances.flatMap(i => i.damages ?? [])[0].total)
  }
})
test("dice and nesting budgets are bounded and physical-dice mode does not invent dependent results", () => {
  assert.throws(() => m.compileMacroExpression("(".repeat(40) + "1" + ")".repeat(40)), /aninhada/)
  const huge = macro(Array.from({ length: 6 }, (_, i) => step(`r${i}`, "roll", "200d6")))
  assert.equal(run(huge).ok, false)
  const physical = run(macro([step("a", "roll", "1d20"), step("b", "text", "Total {{a.total}}", { when: "a.natural == 20" })]), () => assert.fail("physical dice"), "normal", {}, undefined, false)
  assert.equal(physical.ok, true)
  assert.match(display(physical, "b"), /Quando: a.natural/)
  assert.match(display(physical, "b"), /\{\{a.total\}\}/)
})
test("visual references only expose earlier results, with captures able to inspect their own step", () => {
  const value = macro([step("ataque", "attack", "1d20+4", { captures: [{ name: "d20", expression: "ataque.natural" }] }), step("dano", "roll", "1d6")])
  assert.deepEqual(m.macroReferenceCatalog(value, 0), [])
  const own = m.macroReferenceCatalog(value, 0, 0).map(v => v.path)
  assert.ok(own.includes("ataque.natural"))
  assert.ok(!own.includes("d20"))
  const next = m.macroReferenceCatalog(value, 1).map(v => v.path)
  assert.ok(next.includes("d20")); assert.ok(next.includes("ataque.total")); assert.ok(next.includes("ataque.die1")); assert.ok(!next.includes("dano.total"))
})

test("explicit advantage and dice-like capture names preserve the correct kept die", () => {
 let n=0
 const result=run(macro([
  step("teste","roll","a-1d20+4",{captures:[{name:"D20",expression:"teste.natural"}]}),
  step("out","text","{{D20}} / {{D20.executed}}"),
 ]),()=>++n===1?2:19)
 assert.equal(result.ok,true,result.message)
 assert.equal(display(result,"out"),"19 / true")
 assert.equal(result.result.instances[0].primary.mode,"advantage")
})

test("text templates respect quotes, nested wrapped references and parameter names containing hyphens", () => {
 const result=run(macro([
  step("texto","text", "{{if(input.ok, '}}', 'x')}} / {{@{input.nivel-extra} + 2}} / ?{opcao|3|4}"),
 ]),()=>assert.fail("text does not roll"),"normal",{ok:"true","nivel-extra":"5"})
 assert.equal(result.ok,true,result.message)
 assert.equal(display(result,"texto"),"}} / 7 / 3")
})
