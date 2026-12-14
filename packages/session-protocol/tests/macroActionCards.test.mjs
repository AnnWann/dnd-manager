import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"
const built = await build({
  stdin: { contents: `
    export { resolveMacroRoll } from "./apps/session-server/src/routes/session/macroRoll";
    export { SessionActor } from "./apps/session-server/src/routes/session/SessionActor";
    export { parseClientSessionMessage as parseClientMessage } from "./apps/session-server/src/routes/session/protocol";
    export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
    export * from "./apps/web/src/models/characters/characterMacroPlan";
    export * from "./apps/web/src/models/characters/characterMacros";
    export { applyCriticalDamageRule } from "./packages/game-core/src/criticalDamage";
    export { insertMacroVariable } from "./apps/web/src/models/characters/characterMacroExpressions";
  `, loader: "ts", resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
  bundle: true, platform: "node", format: "esm", write: false, define: { "import.meta.env": "{}" },
  plugins: [{ name: "workers", setup(b) {
    b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "workers", namespace: "fixture" }))
    b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export class DurableObject { constructor(ctx) { this.ctx=ctx } }" }))
  } }],
})
const m = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))
const character = m.CharacterTemplate.fromJSON({ id: "hero", name: "Aldren", sheet: { classes: [{ className: "wizard", level: 5 }], attributes: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 } } })
const macro = { id: "touch", name: "Toque Vampírico", description: "**Ataque mágico** e dano juntos.", favorite: false, rolls: [
  { label: "Ataque Mágico", expression: "1d20 + @int.mod + @proficiency" },
  { label: "Dano", expression: "3d6 + 4" },
  { label: "CD", expression: "8 + @proficiency + @int.mod", kind: "value" },
  { label: "Crítico", expression: "**Acerto crítico!**", kind: "text", condition: "critical" },
  { label: "Normal", expression: "Ataque normal", kind: "text", condition: "normal" },
] }
const request = (macroValue = macro, mode = "normal") => ({ requestId: "request", characterId: "hero", mode, source: { type: "macro", macro: macroValue } })
const resolve = (value = macro, first = 20, mode = "normal") => {
  let calls = 0
  const result = m.resolveMacroRoll(request(value, mode), character, true, sides => ++calls === 1 ? first : sides)
  assert.equal(result.ok, true, result.message)
  return { ...result.result, calls }
}

test("legacy attack and damage rows resolve together, critical dice double while flat modifiers do not", () => {
  const result = resolve()
  assert.equal(result.title, "Toque Vampírico")
  assert.equal(result.critical, true)
  assert.equal(result.instances[0].attack.total, 27)
  assert.equal(result.instances[0].damages[0].total, 40)
  assert.equal(result.instances[0].damages[0].groups[0].quantity, 6)
  assert.equal(result.instances[0].damages[0].modifier, 4)
  assert.equal(result.instances.find(row => row.label === "CD").display, "15")
  assert.ok(result.instances.find(row => row.label === "Crítico"))
  assert.ok(!result.instances.find(row => row.label === "Normal"))
  assert.equal(result.calls, 7)
})
test("normal attacks skip critical-only rows and retain normal-only rows", () => {
  const result = resolve(macro, 19)
  assert.equal(result.critical, false)
  assert.equal(result.instances[0].damages[0].groups[0].quantity, 3)
  assert.ok(!result.instances.find(row => row.label === "Crítico"))
  assert.ok(result.instances.find(row => row.label === "Normal"))
})
test("advantage/disadvantage use the kept natural d20 and expanded critical thresholds work", () => {
  const value = { ...macro, criticalThreshold: 19 }
  assert.equal(resolve(value, 19).critical, true)
  assert.equal(resolve(value, 1).critical, false)
  for (const [mode, natural] of [["advantage", 20], ["disadvantage", 1]]) {
    let n = 0
    const result = m.resolveMacroRoll(request(macro, mode), character, true, sides => n++ === 0 ? 1 : sides).result
    assert.equal(result.instances[0].attack.natural, natural)
    assert.equal(result.critical, mode === "advantage")
  }
})
test("critical-only extra damage is not doubled a second time; subsequent attacks have independent conditions", () => {
  const value = { ...macro, rolls: [...macro.rolls.slice(0, 2),
    { label: "Extra", expression: "1d8", kind: "damage", condition: "critical" },
    { label: "Segundo ataque", expression: "1d20", kind: "attack" },
    { label: "Outro dano", expression: "1d4", kind: "damage" },
    { label: "Falha", expression: "Sem crítico", kind: "text", condition: "normal" },
  ] }
  let attacks = 0
  const result = m.resolveMacroRoll(request(value), character, true, sides => sides === 20 ? (++attacks === 1 ? 20 : 1) : sides).result
  assert.equal(result.instances[0].damages[1].groups[0].quantity, 1)
  assert.equal(result.instances[0].damages[1].critical, false)
  assert.equal(result.instances[1].attack.natural, 1)
  assert.equal(result.instances[1].damages[0].groups[0].quantity, 1)
  assert.ok(result.instances.find(row => row.label === "Falha"))
})
test("campaign critical formulas apply once per attack including all damage components", () => {
  const value = { ...macro, rolls: [macro.rolls[0], { label: "Dano", expression: "1d6" }, { label: "Fogo", kind: "damage", expression: "1d8" }] }
  const result = resolve(value)
  m.applyCriticalDamageRule(result, { mode: "custom", formula: "roll(dice) + maxDice(dice) + mod + 5" }, sides => sides)
  assert.equal(result.instances[0].damages.reduce((total, damage) => total + damage.total, 0), 33)
  assert.equal(result.details.length, 1)
})
test("display-only macros compute a spell DC and formatted text without requesting any random values", () => {
  const value = { ...macro, rolls: [macro.rolls[2], { label: "Descrição", kind: "text", expression: "**CD**: @proficiency -- sem rolar" }] }
  const result = m.resolveMacroRoll(request(value), character, true, () => assert.fail("must not roll"))
  assert.equal(result.ok, true)
  assert.deepEqual(result.result.instances.map(row => row.display), ["15", "**CD**: 3 -- sem rolar"])
  const inserted = m.insertMacroVariable("CD: ", "@proficiency", 4, 4, true)
  assert.equal(inserted.value, "CD: @proficiency")
})
test("inline parameters resolve before validation; macros respect the digital-dice switch", () => {
  const value = { ...macro, rolls: [{ label: "Dano", expression: "?{nivel|3|4}d6" }] }
  const req = request(value); req.source.parameters = { nivel: "4" }
  const resolved = m.resolveMacroRoll(req, character, true, sides => sides)
  assert.equal(resolved.result.instances[0].damages[0].groups[0].quantity, 4)
  const shown = m.resolveMacroRoll(req, character, false, () => assert.fail("physical dice must not roll"))
  assert.equal(shown.result.instances[0].display, "4d6")
})
test("invalid definitions, unsafe formulas and unresolved conditions are rejected before any dice are rolled", () => {
  for (const rolls of [
    [{ label: "Ataque", expression: "2d20" }],
    [{ label: "Dano", expression: "1d6", condition: "critical" }],
    [{ label: "CD", expression: "globalThis.process.exit()", kind: "value" }],
    [{ label: "Dano", expression: "1d6 + @unknown" }],
  ]) assert.equal(m.resolveMacroRoll(request({ ...macro, rolls }), character, true, () => assert.fail("invalid macro must not roll")).ok, false)
  for (const invalid of [{ ...macro, criticalThreshold: 0 }, { ...macro, rolls: [{ label: "X", expression: "1d20", kind: "javascript" }] }]) {
    assert.equal(m.isCharacterMacro(invalid), false)
    assert.equal(m.parseClientMessage(JSON.stringify({ type: "session.action.roll", request: request(invalid) })), null)
  }
  assert.ok(m.parseClientMessage(JSON.stringify({ type: "session.action.roll", request: request() })))
})

function actorFixture(userId = "owner", visibility = "public", value = macro) {
  const data = new Map([
    ["abilities-state", { hero: { initialized: true, characterId: "hero", character: character.toJSON(), revision: 1 } }],
    ["hp-state", { hero: { characterId: "hero", ownerUserId: "owner", current: 20, max: 20, currentMax: 20, maxHpBonus: 0, temporary: 0, hitDice: {}, revision: 1 } }],
    ["conditions-state", { hero: { initialized: true, characterId: "hero", conditions: [], revision: 1 } }],
  ])
  const sockets = [userId, "master", "other"].map(id => ({ messages: [], serializeAttachment() {}, deserializeAttachment: () => ({ role: id === "master" ? "MASTER" : "PLAYER", userId: id, clientId: id, visibleCharacterIds: ["hero"], lastHeartbeatAt: Date.now() }), send(raw) { this.messages.push(JSON.parse(raw)) } }))
  const storage = { get: async key => structuredClone(data.get(key)), put: async (key, value) => { if (typeof key === "string") data.set(key, structuredClone(value)); else for (const [k, v] of Object.entries(key)) data.set(k, structuredClone(v)) } }
  storage.setAlarm = async () => {}
  storage.transaction = async fn => fn(storage)
  storage.delete = async key => data.delete(key)
  const actor = new m.SessionActor({ storage, getWebSockets: () => sockets })
  const req = { ...request(value), visibility }
  return { data, sockets, send: () => actor.webSocketMessage(sockets[0], JSON.stringify({ type: "session.action.roll", request: req })) }
}
test("the real session handler emits one card, respects private visibility and never changes HP or resources", async () => {
  const f = actorFixture("owner", "roller-master")
  const before = structuredClone([...f.data])
  await f.send()
  const results = f.sockets[0].messages.filter(message => message.type === "session.action.result")
  assert.equal(results.length, 1, JSON.stringify(f.sockets[0].messages))
  assert.equal(results[0].result.sourceType, "macro")
  assert.equal(f.sockets[1].messages.filter(message => message.type === "session.action.result").length, 1)
  assert.equal(f.sockets[2].messages.filter(message => message.type === "session.action.result").length, 0)
  for (const [key, value] of before) assert.deepEqual(f.data.get(key), value)
})
test("players cannot run a macro as someone else's character", async () => {
  const f = actorFixture("stranger")
  await f.send()
  assert.equal(f.sockets[0].messages.at(-1).code, "CHARACTER_ACCESS_DENIED")
  assert.equal(f.sockets[0].messages.filter(message => message.type === "session.action.result").length, 0)
})

test("structured steps use the real authorized session path and publish captures in one result", async () => {
 const value={version:2,id:"structured",name:"Expressiva",description:"",favorite:false,rolls:[
  {key:"ataque",label:"Ataque",kind:"attack",expression:"1d20+4",captures:[{name:"d20",expression:"ataque.natural"}]},
  {key:"texto",label:"Resultado",kind:"text",expression:"{{d20}} / {{ataque.total}}"},
 ]}
 const f=actorFixture("owner","roller-master",value)
 await f.send()
 const cards=f.sockets[0].messages.filter(message=>message.type==="session.action.result")
 assert.equal(cards.length,1,JSON.stringify(f.sockets[0].messages))
 const attack=cards[0].result.instances[0].attack
 assert.equal(cards[0].result.instances[1].display,`${attack.natural} / ${attack.total}`)
 assert.equal(attack.total,attack.natural+4)
 assert.equal(f.sockets[2].messages.filter(message=>message.type==="session.action.result").length,0)
})
