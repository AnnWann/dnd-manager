import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"

const built = await build({
  stdin: { contents: `
    export { POST } from "./apps/web/api-handlers/campaigns/[campaignId]/_preparation";
    export { default as worker, SessionActor } from "./apps/session-server/src/routes/index";
    export { signSessionConnectionToken } from "./apps/web/src/shared/session-runtime/sessionConnectionToken";
    export { isPublicTableResult, publicTableAnnouncement } from "./apps/web/src/shared/campaign/preparationPublicRoll";
  `, loader: "ts", resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
  bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{ name: "fixtures", setup(b) {
    b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "workers", namespace: "fixture" }))
    b.onResolve({ filter: /(?:^|\/)prisma\.js$/ }, () => ({ path: "prisma", namespace: "fixture" }))
    b.onResolve({ filter: /server\/session\.js$/ }, () => ({ path: "auth", namespace: "fixture" }))
    b.onResolve({ filter: /\/\[campaignId\]\/_creation\.js$/ }, () => ({ path: "creation", namespace: "fixture" }))
    b.onLoad({ filter: /.*/, namespace: "fixture" }, ({path}) => ({ contents: {
      workers: "export class DurableObject { constructor(ctx) { this.ctx = ctx } }",
      prisma: "export const prisma = globalThis.__tableRollDb",
      auth: "export const requireSession = async () => ({ user: globalThis.__tableRollUser })",
      creation: "export const readPublishedCreation = async () => ({data:{creatureCompendium:[]}})",
    }[path] }))
  } }],
})
const tables = new Map()
let reads = 0, networkCalls = 0
globalThis.__tableRollUser = { id: "dm", name: "Mestre" }
globalThis.__tableRollDb = {
  campaign: { findUnique: async () => ({ ownerId: "dm", members: [] }) },
  campaignPreparationEntry: {
    findFirst: async ({where}) => {
      reads++
      if (where.campaignId !== "campaign") return null
      return tables.get(where.id) ?? null
    },
  },
}
const m = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))
const secret = "table-publication-secret-for-unit-tests-123456"
process.env.SESSION_CONNECTION_SECRET = secret
process.env.VITE_SESSION_SERVER_URL = "https://session.example"
const row = (id, patch = {}) => ({ id, title: id, body: "Descrição de " + id, weight: 1, rollReference: false, ...patch })
const table = (id, rows, patch = {}) => ({
  id, kind: "table", title: id, body: "ANOTAÇÕES PRIVADAS", archived: false,
  data: { tags: [], links: [], table: { format: "weighted", rows, ...patch } },
})
const outcome = { tableId: "table", tableTitle: "Medo", rowId: "cover", roll: 3, totalWeight: 12, title: "Correr para cobertura", body: "Mova-se para uma cobertura.", referenceId: "private", referenceTitle: "SEGREDO" }
function setup() {
  reads = 0; networkCalls = 0
  tables.clear()
  tables.set("table", table("table", [row("selected")]))
  globalThis.__tableRollUser = { id: "dm", name: "Mestre" }
  const data = new Map()
  const storage = {
    get: async key => structuredClone(data.get(key)),
    put: async (key,value) => data.set(key,structuredClone(value)),
    delete: async key => data.delete(key),
  }
  storage.transaction = async callback => callback(storage)
  const sockets = ["MASTER", "PLAYER"].map((role,i) => ({
    messages: [], deserializeAttachment: () => ({ sessionId:"campaign",clientId:role,userId:i?"player":"dm",role,lastHeartbeatAt:Date.now(),ownedCharacterIds:[] }),
    send(raw) { this.messages.push(JSON.parse(raw)) },
  }))
  const actor = new m.SessionActor({ storage, getWebSockets: () => sockets })
  const env = { SESSION_AUTH_MODE:"token",SESSION_CONNECTION_SECRET:secret,SESSION_ACTOR:{
    idFromName(id) { assert.equal(id,"campaign"); return id },
    get: () => ({ fetch: request => actor.fetch(request) }),
  } }
  let lastRequest
  globalThis.fetch = async (url,init) => {
    networkCalls++
    lastRequest = new Request(url,init)
    return m.worker.fetch(lastRequest.clone(),env)
  }
  const send = body => m.POST(new Request("https://app.example/api/campaigns/campaign/preparation",{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"rollTable",id:"table",...body}),
  }),{params:Promise.resolve({campaignId:"campaign"})})
  return { data, sockets, env, actor, send, lastRequest:()=>lastRequest }
}

test("a public table roll is rolled on the server and reaches master and players through the deployed actor", async () => {
  const f=setup()
  tables.set("table", table("table", [row("selected", { referenceId:"nested",rollReference:true })]))
  tables.set("nested", table("nested", [row("nested result")]))
  const response=await f.send({visibility:"public",requestId:"request"})
  assert.equal(response.status,200)
  const result=await response.json()
  assert.equal(result.published,true)
  assert.equal(networkCalls,1)
  for(const socket of f.sockets){
    assert.equal(socket.messages.length,1)
    const message=socket.messages[0]
    assert.equal(message.type,"session.action.result")
    assert.equal(message.result.visibility,"public")
    assert.equal(message.result.actorId,"dm")
    assert.equal(message.result.sourceName,"Mestre")
    assert.equal(message.result.primary.total,result.result.roll)
    assert.match(message.result.description,/nested result/)
    assert.doesNotMatch(JSON.stringify(message),/ANOTAÇÕES PRIVADAS|referenceId|referenceTitle|rowId/)
  }
  assert.equal(f.data.has("adjustable-roll:preparation-table:dm:request"),true)
  const replay=await m.worker.fetch(f.lastRequest().clone(),f.env)
  assert.equal(replay.status,200)
  assert.equal(f.sockets[0].messages.length,1)
})

test("private and legacy requests never contact the session server or broadcast",async()=>{
  const f=setup()
  for(const body of [{},{visibility:"private"}]){
    const response=await f.send(body)
    assert.equal(response.status,200)
    assert.equal((await response.json()).published,false)
  }
  assert.equal(networkCalls,0)
  assert.equal(f.data.size,0)
  assert.equal(f.sockets[1].messages.length,0)
})

test("an unauthorized campaign user cannot roll or publish private preparation",async()=>{
  const f=setup()
  globalThis.__tableRollUser={id:"player",name:"Jogador"}
  const response=await f.send({visibility:"public",requestId:"request"})
  assert.equal(response.status,403)
  assert.equal(networkCalls,0)
  assert.equal(reads,0)
})

test("publication failure keeps the exact rolled result visible and never silently rerolls",async()=>{
  const f=setup()
  globalThis.fetch=async()=>{networkCalls++;throw new Error("offline")}
  const response=await f.send({visibility:"public",requestId:"request"})
  const body=await response.json()
  assert.equal(body.published,false)
  assert.equal(body.result.rowId,"selected")
  assert.match(body.warning,/publicação não foi confirmada/)
  assert.equal(reads,1)
  assert.equal(networkCalls,1)
  assert.equal(f.sockets[1].messages.length,0)
})

test("missing configuration and invalid visibility are rejected before generating a roll",async()=>{
  const f=setup()
  for(const body of [{visibility:"invalid"},{visibility:"public"},{visibility:"public",requestId:"bad/id"}]){
    assert.equal((await f.send(body)).status,400)
  }
  delete process.env.VITE_SESSION_SERVER_URL
  assert.equal((await f.send({visibility:"public",requestId:"request"})).status,503)
  process.env.VITE_SESSION_SERVER_URL="https://session.example"
  assert.equal(reads,0)
  assert.equal(networkCalls,0)
})

test("weighted nested tables and hive origin restrictions remain authoritative",async()=>{
  const f=setup()
  tables.set("table",table("table",[row("origin"),row("near"),row("UNRELATED SECRET")],{
    format:"hive",cells:[{rowId:"origin",q:0,r:0},{rowId:"near",q:1,r:0},{rowId:"UNRELATED SECRET",q:10,r:10}],
  }))
  const response=await f.send({visibility:"public",requestId:"hive",fromRowId:"origin"})
  const body=await response.json()
  assert.equal(body.result.totalWeight,2)
  assert.notEqual(body.result.rowId,"UNRELATED SECRET")
  assert.doesNotMatch(JSON.stringify(f.sockets[1].messages),/UNRELATED SECRET/)
  const before=f.sockets[1].messages.length
  tables.set("table",table("table",[row("cycle",{referenceId:"table",rollReference:true})]))
  assert.equal((await f.send({visibility:"public",requestId:"cycle"})).status,400)
  assert.equal(f.sockets[1].messages.length,before)
})

test("HTTP publishing rejects missing, forged, wrong-campaign, expired and player tokens, ignoring spoofed headers",async()=>{
  const f=setup()
  const now=Date.now()
  const claims={v:1,sessionId:"campaign",userId:"dm",role:"MASTER",clientId:"publisher",issuedAt:now,expiresAt:now+60000}
  const make=async change=>m.signSessionConnectionToken({...claims,...change},secret)
  for(const token of ["", "forged",await make({role:"PLAYER"}),await make({sessionId:"other"}),await make({issuedAt:now-120000,expiresAt:now-60000})]){
    const response=await m.worker.fetch(new Request("https://session.example/session/campaign/table-roll?token="+token,{
      method:"POST",headers:{"x-session-role":"MASTER","x-session-user-id":"dm"},body:JSON.stringify({requestId:"a",result:outcome}),
    }),f.env)
    assert.ok([401,403].includes(response.status))
  }
  assert.equal(f.data.size,0)
  assert.equal(f.sockets[1].messages.length,0)
})

test("malformed outcomes and oversized nested payloads cannot be broadcast",async()=>{
  const f=setup(), now=Date.now()
  const token=await m.signSessionConnectionToken({v:1,sessionId:"campaign",userId:"dm",role:"MASTER",clientId:"publisher",issuedAt:now,expiresAt:now+60000},secret)
  for(const result of [{...outcome,roll:13},{...outcome,totalWeight:NaN},{...outcome,body:"x".repeat(10001)},null]){
    assert.equal(m.isPublicTableResult(result),false)
    const response=await m.worker.fetch(new Request("https://session.example/session/campaign/table-roll?token="+token,{
      method:"POST",body:JSON.stringify({requestId:"a",result}),
    }),f.env)
    assert.equal(response.status,400)
  }
  const announcement=m.publicTableAnnouncement(outcome,{userId:"dm"},"a")
  assert.doesNotMatch(JSON.stringify(announcement),/SEGREDO|referenceId|private/)
  assert.equal(f.data.size,0)
})
