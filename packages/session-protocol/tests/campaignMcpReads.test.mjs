import assert from "node:assert/strict"
import test from "node:test"
import {build} from "esbuild"
import {fileURLToPath} from "node:url"

const built=await build({
 stdin:{contents:`
  export {POST} from "./apps/web/api-handlers/campaigns/[campaignId]/_preparation-mcp";
  export {readPreparationSession} from "./apps/web/server/preparationSessionReads";
  export {default as worker, SessionActor} from "./apps/session-server/src/routes/index";
  export {signSessionConnectionToken, verifySessionConnectionToken} from "./apps/web/src/shared/session-runtime/sessionConnectionToken";
 `,loader:"ts",resolveDir:fileURLToPath(new URL("../../../",import.meta.url))},
 bundle:true,platform:"node",format:"esm",write:false,
 plugins:[{name:"fixtures",setup(b){
  b.onResolve({filter:/^cloudflare:workers$/},()=>({path:"workers",namespace:"fixture"}))
  b.onResolve({filter:/(?:^|\/)prisma\.js$/},()=>({path:"prisma",namespace:"fixture"}))
  b.onResolve({filter:/(?:^|\/)session\.js$/},()=>({path:"auth",namespace:"fixture"}))
  b.onResolve({filter:/generated\/prisma\/client\.js$/},()=>({path:"enums",namespace:"fixture"}))
  b.onResolve({filter:/\/\[campaignId\]\/_creation\.js$/},()=>({path:"creation",namespace:"fixture"}))
  b.onResolve({filter:/^@vercel\/blob$/},()=>({path:"blob",namespace:"fixture"}))
  b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({contents:{
   workers:"export class DurableObject {constructor(ctx){this.ctx=ctx}}",
   prisma:"export const prisma=globalThis.__campaignReadDb",
   auth:"export const requireSession=async()=>({user:{id:'dm'}})",
   enums:"export const CampaignRole={MASTER:'MASTER',PLAYER:'PLAYER'};export const CampaignMemberStatus={ACTIVE:'ACTIVE'}",
   creation:"const failCreationRead=async()=>{throw Error('Unexpected historical database fallback')}; export const readPublishedCreation=failCreationRead; export const readPublishedCreationCatalogueLabels=failCreationRead",
   blob:"export const put=async()=>{throw Error('Unexpected upload')}",
  }[path]}))
 }}],
})
let authorized=true,revoked=false,writeEnabled=false
globalThis.__campaignReadDb={
 campaign:{findUnique:async()=>({ownerId:authorized?"dm":"someone",members:[]})},
 campaignPreparationAgent:{findUnique:async()=>({id:"agent",name:"Agent",campaignId:"campaign",createdById:"dm",writeEnabled,
  revokedAt:revoked?new Date():null,expiresAt:new Date(Date.now()+60000)})},
}
const m=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].contents).toString("base64"))
const secret="campaign-mcp-read-test-key-12345678901234567890"
const attributes={str:12,dex:14,con:14,int:16,wis:10,cha:10}
const condition={id:"poison",name:"Envenenado",description:"Atual",behavior:"",source:"",notes:"",tags:[],duration:{type:"manual"},createdAt:"2026-12-18T00:00:00Z"}
const character={id:"hero",name:"Herói atual",profile:{history:"História pessoal completa",backstory:"Família desaparecida"},notes:["Objetivo pessoal"],
 sheet:{classes:[{className:"wizard",level:5}],race:{race:"human"},attributes,stats:{experience:6500},
  HP:{current:50,max:50,currentMax:50,temporary:0,hitDice:{}},conditions:[],customSystems:[{systemId:"stamina",enabled:true,fields:{current:3}}]},
 abilities:[{id:"ability",name:"Recurso",kind:"active",usage:{max:3,used:2}}],
 magic:{spells:{knownSpells:[{source:{type:"class",name:"wizard",attribute:"int"},spells:{id:"fireball",prepared:true}},
  {source:{type:"class",name:"wizard",attribute:"int"},spells:{id:"homebrew-test",prepared:false}}]},slots:{3:{current:1,max:2}}},
 inventory:[{id:"coin",name:"Moedas",kind:"currency",quantity:42}],equipment:{weapons:[],armor:{id:"armor",name:"Armadura"}},
}
function setup(){
 authorized=true;revoked=false;writeEnabled=false
 process.env.SESSION_SERVER_URL="https://session.example"
 process.env.SESSION_CONNECTION_SECRET=secret
 const data=new Map([
  ["abilities-state",{hero:{characterId:"hero",character:structuredClone(character),initialized:true,revision:7},
   retired:{characterId:"retired",character:{...structuredClone(character),id:"retired",name:"Retirado"},initialized:true,revision:2}}],
  ["characters-state",{hero:{characterId:"hero",character:{name:"Nome antigo"},active:true,ownerUserId:"player",revision:4},
   retired:{characterId:"retired",character:{name:"Retirado"},active:false,revision:3}}],
  ["hp-state",{hero:{characterId:"hero",current:3,temporary:2,max:20,currentMax:15,maxHpBonus:5,
   hitDice:{d8:{current:1,max:5}},attributesInitialized:true,attributes:{...attributes,str:18},
   savingThrowsInitialized:true,savingThrows:{str:true},skillsInitialized:true,skills:{stealth:"proficient"},
   statsInitialized:true,stats:{armorClassAdjustment:0,initiativeAdjustment:1,mobilityAdjustment:0,passivePerceptionAdjustment:0,exhaustion:2,inspiration:true,experience:8165},revision:12}}],
  ["conditions-state",{hero:{characterId:"hero",conditions:[condition],initialized:true,revision:9}}],
  ["inventory-state",{initialized:true,revision:5,partyInventory:[{id:"gold",kind:"currency",name:"Ouro",quantity:100}],
   partyDepots:[{id:"secret",name:"Tesouro secreto",visibility:"master",description:"",accessible:true,carryCapacity:0,useForDailySupplies:false,items:[{id:"water",kind:"supply",name:"Água",quantity:4}]}],
   groundInventory:[{id:"loot",name:"No chão",quantity:1}],pendingConditionalLoot:[{id:"pending",dmHint:"Segredo"}]}],
  ["runtime-config-state",{creationRevision:8,config:{characters:[],spells:[{index:"homebrew-test",name:"Magia caseira",homebrew:true,description:"Efeito caseiro"}],
   customSystems:[{id:"stamina",name:"Fôlego",fields:[]},{id:"other",name:"Outro"}],creatureCompendium:[
    {id:"familiar",name:"Familiar",ownerUserId:"player",controlKind:"familiar",maxHp:6,traits:[],actions:[],equipment:{collar:"Colar"},spellcasting:{spells:[{spellIndex:"homebrew-test",usage:{type:"atWill"}}]}},
    {id:"secret-companion",name:"Acompanhante secreto",showInCompanions:true,traits:[],actions:[]},
    {id:"monster",name:"Monstro não atribuído",traits:[],actions:[]},
   ]}}],
  ["companions-state",{familiar:{creatureId:"familiar",currentHp:2,maxHp:6,temporaryHp:1,featureUses:{blink:1},spellSlots:{3:1},spellPerDay:{daily:1},conditions:[condition],revision:6}}],
  ["initiative-state",{initialized:true,revision:11,session:{version:1,round:4,started:true,activeEntryId:"hidden",updatedAt:123,entries:[
   {id:"hero-turn",sourceId:"hero",sourceType:"character",name:"Herói",currentHp:99,maxHp:99,temporaryHp:0,conditions:[],hidden:false,initiative:15,order:1,defeated:false},
   {id:"hidden",sourceId:"compendium:monster",sourceType:"monster",name:"Chefe secreto",realName:"Identidade secreta",hidden:true,currentHp:41,conditions:[condition],initiative:17,order:0,defeated:false},
   {id:"familiar-turn",sourceId:"compendium:familiar",sourceType:"monster",name:"Familiar",currentHp:2,conditions:[],hidden:false,initiative:10,order:2,defeated:false},
  ]}}],
  ["session-pause-state",{paused:true,updatedAt:"2026-12-18T00:00:00Z",updatedBy:"dm"}],
  ["missions-state",{initialized:true,revision:3,missions:[{id:"mission",title:"Encontrar a mãe",status:"accepted",notes:"Informação do mestre",objectives:[{id:"one",text:"Investigar",completed:true},{id:"two",text:"Encontrar",completed:false}]}]}],
 ])
 let fetches=0,storageReads=0,actorCalls=0,lastRequest
 const forbidden=()=>{throw Error("Read attempted to mutate state, schedule timers or use sockets")}
 const storage={get:async key=>{storageReads++;return Array.isArray(key)?new Map(key.filter(k=>data.has(k)).map(k=>[k,structuredClone(data.get(k))])):structuredClone(data.get(key))},
  put:forbidden,delete:forbidden,deleteAll:forbidden,setAlarm:forbidden,deleteAlarm:forbidden,transaction:forbidden}
 const actor=new m.SessionActor({storage,getWebSockets:forbidden,acceptWebSocket:forbidden,blockConcurrencyWhile:forbidden})
 const env={SESSION_AUTH_MODE:"token",SESSION_CONNECTION_SECRET:secret,SESSION_ACTOR:{
  idFromName(id){assert.equal(id,"campaign");return id},get:()=>({fetch:r=>{actorCalls++;return actor.fetch(r)}}),
 }}
 globalThis.fetch=async(url,init)=>{fetches++;lastRequest=new Request(url,init);return m.worker.fetch(lastRequest.clone(),env)}
 return {data,env,actor,counts:()=>({fetches,storageReads,actorCalls}),request:()=>lastRequest}
}
async function rpc(method,params={}){
 const response=await m.POST(new Request("https://app.example/api/campaigns/campaign/preparation/mcp",{
  method:"POST",headers:{authorization:"Bearer dndprep_"+"a".repeat(64)},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),
 }),{params:Promise.resolve({campaignId:"campaign"})})
 return {status:response.status,body:await response.json()}
}
const read=(tool,args={})=>m.readPreparationSession("campaign","dm",tool,args)
const tools=["get_character_sheet","get_party_inventory","get_initiative","get_missions","get_companions"]

test("all five MCP tools are discoverable and callable with a read-only agent",async()=>{
 const f=setup()
 const listed=(await rpc("tools/list")).body.result.tools
 for(const name of tools){
  const tool=listed.find(t=>t.name===name)
  assert.ok(tool,name)
  assert.deepEqual(tool.annotations,{readOnlyHint:true,idempotentHint:true,destructiveHint:false})
  const result=(await rpc("tools/call",{name,arguments:{}})).body.result
  assert.equal(result.isError,false,name)
  const value=JSON.parse(result.content[0].text)
  assert.equal(value.tool,name)
  assert.equal(value.source,"session-server")
  assert.equal(value.sessionId,"campaign")
  assert.ok(Number.isFinite(Date.parse(value.readAt)))
 }
 assert.ok(!listed.some(t=>t.name==="submit_spell_proposal"))
 assert.equal(f.counts().fetches,5)
})

test("character reads combine live domains and resolve official and homebrew spell definitions",async()=>{
 const f=setup(),before=structuredClone(f.data)
 const {data}=await read("get_character_sheet",{characterId:"hero"})
 assert.equal(data.character.profile.history,"História pessoal completa")
 assert.equal(data.character.sheet.HP.current,3)
 assert.equal(data.character.sheet.HP.currentMax,15)
 assert.deepEqual(data.character.sheet.HP.hitDice.d8,{current:{quantity:1,sides:"d8"},max:{quantity:5,sides:"d8"}})
 assert.equal(data.character.sheet.attributes.str,18)
 assert.equal(data.character.sheet.stats.exhaustion,2)
 assert.equal(data.character.sheet.stats.experience,8165)
 assert.equal(data.character.sheet.skills.stealth,"proficient")
 assert.equal(data.character.sheet.conditions[0].name,"Envenenado")
 assert.equal(data.runtime.hp.maxHpBonus,5)
 assert.equal(data.character.abilities[0].usage.used,2)
 assert.equal(data.character.magic.slots[3].current,1)
 assert.equal(data.character.inventory[0].quantity,42)
 assert.deepEqual(data.revisions,{character:7,hp:12,conditions:9,lifecycle:4})
 assert.equal(data.customSystemDefinitions[0].name,"Fôlego")
 assert.equal(data.customSystemDefinitions.length,1)
 assert.ok(data.spellDefinitions.some(s=>s.index==="fireball"&&s.slotLevel===3))
 assert.ok(data.spellDefinitions.some(s=>s.index==="homebrew-test"&&s.description==="Efeito caseiro"))
 assert.deepEqual(data.unresolvedSpellIndexes,[])
 assert.deepEqual(f.data,before,"no bootstrapping, reconciliation or other persistent changes")
 assert.equal(f.counts().storageReads,1,"domains are read in a single storage snapshot")
 const request=f.request(),token=request.headers.get("authorization").slice(7)
 const claims=await m.verifySessionConnectionToken(token,secret)
 assert.equal(claims.purpose,"mcp-read")
 assert.equal(claims.canWriteAnyCharacter,false)
 assert.ok(!request.url.includes("token="))
})

test("roster supports session-only characters, explicit inactive inclusion and campaign-scoped IDs",async()=>{
 const f=setup()
 const roster=await read("get_character_sheet")
 assert.deepEqual(roster.data.characters.map(c=>c.characterId),["hero"])
 assert.equal(roster.data.characters[0].name,"Herói atual")
 const all=await read("get_character_sheet",{includeInactive:true})
 assert.deepEqual(all.data.characters.map(c=>c.characterId),["hero","retired"])
 await assert.rejects(read("get_character_sheet",{characterId:"foreign-id"}),e=>e.code==="CHARACTER_NOT_FOUND")
 await assert.rejects(read("get_character_sheet",{characterId:"retired"}),e=>e.code==="CHARACTER_NOT_FOUND")
 assert.equal((await read("get_character_sheet",{characterId:"retired",includeInactive:true})).data.active,false)
 assert.equal(f.data.get("abilities-state").hero.character.sheet.HP.current,50)
})

test("inventory reads include master-only depots, currency, supplies and conditional loot without reconciliation writes",async()=>{
 const f=setup(),before=structuredClone(f.data)
 const {data}=await read("get_party_inventory")
 assert.equal(data.state.partyInventory[0].quantity,100)
 assert.equal(data.depots.find(d=>d.id==="secret").visibility,"master")
 assert.equal(data.depots.find(d=>d.id==="secret").items[0].name,"Água")
 assert.equal(data.state.pendingConditionalLoot[0].dmHint,"Segredo")
 assert.equal(data.state.groundInventory[0].id,"loot")
 assert.ok(data.supplyBudget.consumers.some(c=>c.characterId==="hero"))
 assert.ok(!data.supplyBudget.consumers.some(c=>c.characterId==="retired"))
 assert.deepEqual(f.data,before)
})

test("initiative reads include hidden participants and project latest HP and conditions without advancing rounds",async()=>{
 const f=setup(),before=structuredClone(f.data)
 const {data}=await read("get_initiative")
 assert.equal(data.state.session.round,4)
 assert.equal(data.state.session.activeEntryId,"hidden")
 assert.equal(data.state.session.updatedAt,123)
 assert.equal(data.pause.paused,true)
 const hero=data.state.session.entries.find(e=>e.id==="hero-turn")
 assert.equal(hero.currentHp,3)
 assert.equal(hero.maxHp,20)
 assert.equal(hero.conditions[0].name,"Envenenado")
 assert.equal(data.state.session.entries.find(e=>e.id==="hidden").realName,"Identidade secreta")
 assert.deepEqual(f.data,before)
})

test("missions and companions expose current progress, equipment, resource counters and conditions",async()=>{
 const f=setup(),before=structuredClone(f.data)
 const missions=(await read("get_missions")).data.state
 assert.equal(missions.revision,3)
 assert.equal(missions.missions[0].objectives[0].completed,true)
 assert.equal(missions.missions[0].objectives[1].completed,false)
 const {data}=await read("get_companions")
 assert.deepEqual(data.companions.map(c=>c.creatureId),["familiar","secret-companion"])
 const familiar=data.companions[0]
 assert.equal(familiar.sheet.equipment.collar,"Colar")
 assert.equal(familiar.runtime.currentHp,2)
 assert.equal(familiar.runtime.featureUses.blink,1)
 assert.equal(familiar.runtime.spellSlots[3],1)
 assert.equal(familiar.runtime.conditions[0].name,"Envenenado")
 assert.equal(familiar.initiativeEntries[0].id,"familiar-turn")
 assert.equal(data.companions[1].initialized,false)
 assert.equal(data.companions[1].runtime,null,"never assume full HP or charges for uninitialized companions")
 assert.deepEqual(data.spellDefinitions.map(s=>s.index),["homebrew-test"])
 assert.equal((await read("get_companions",{creatureId:"familiar"})).data.companions.length,1)
 await assert.rejects(read("get_companions",{creatureId:"monster"}),e=>e.code==="COMPANION_NOT_FOUND")
 assert.deepEqual(f.data,before)
})

test("empty session state stays uninitialized and reads never seed it from the database",async()=>{
 const f=setup();f.data.clear()
 for(const tool of tools)assert.equal((await read(tool)).data.initialized,false,tool)
 assert.equal(f.data.size,0)
})

test("missing live HP and condition domains never masquerade as current values from the character seed",async()=>{
 const f=setup()
 f.data.delete("hp-state");f.data.delete("conditions-state")
 f.data.get("abilities-state").hero.character.notes.push('__dnd_manager_conditions__:[{"name":"Antiga"}]')
 const {data}=await read("get_character_sheet",{characterId:"hero"})
 assert.equal(data.character.sheet.HP,null)
 assert.equal(data.character.sheet.conditions,null)
 assert.equal(data.runtime.hp,null)
 assert.equal(data.runtime.conditions,null)
 assert.deepEqual(data.availability,{character:true,hp:false,conditions:false})
 assert.deepEqual(data.character.notes,["Objetivo pessoal"])
})

test("campaign access revocation and malformed requests are rejected before contacting the worker",async()=>{
 const f=setup()
 for(const [tool,args] of [["unknown",{}],["get_character_sheet",{characterId:42}],["get_character_sheet",{includeInactive:"true"}],
  ["get_party_inventory",{storageKey:"hp-log"}],["get_missions",{tool:"get_initiative"}],["get_companions",[]]]){
  await assert.rejects(read(tool,args),e=>e.code==="INVALID_SESSION_READ")
 }
 assert.equal(f.counts().fetches,0)
 authorized=false
 await assert.rejects(read("get_missions"),e=>e.code==="PREPARATION_ACCESS_DENIED")
 authorized=true;revoked=true
 assert.equal((await rpc("tools/call",{name:"get_missions"})).status,401)
 assert.equal(f.counts().fetches,0)
})

test("server unavailable, missing configuration or old worker cannot silently return historical state",async()=>{
 setup()
 delete process.env.SESSION_SERVER_URL
 delete process.env.VITE_SESSION_SERVER_URL
 await assert.rejects(read("get_missions"),e=>e.code==="SESSION_READ_NOT_CONFIGURED")
 process.env.SESSION_SERVER_URL="https://session.example"
 globalThis.fetch=async()=>{throw Error("offline")}
 await assert.rejects(read("get_missions"),e=>e.code==="SESSION_READ_UNAVAILABLE")
 globalThis.fetch=async()=>new Response("Not found",{status:404})
 await assert.rejects(read("get_missions"),e=>e.code==="SESSION_READ_UPGRADE_REQUIRED")
 globalThis.fetch=async()=>Response.json({version:1,source:"session-server",sessionId:"other-campaign",tool:"get_missions",readAt:new Date().toISOString(),data:{}})
 await assert.rejects(read("get_missions"),e=>e.code==="INVALID_SESSION_READ_RESPONSE")
})

test("read-scoped tokens cannot open a WebSocket or publish table rolls",async()=>{
 const f=setup();await read("get_missions")
 const authorization=f.request().headers.get("authorization")
 for(const [path,method,headers] of [["connect","GET",{Upgrade:"websocket"}],["table-roll","POST",{}]]){
  const result=await m.worker.fetch(new Request(`https://session.example/session/campaign/${path}`,{method,headers:{...headers,authorization}}),f.env)
  assert.equal(result.status,403)
 }
 assert.equal(f.counts().actorCalls,1,"only the original read reaches the actor")
})

test("HTTP snapshot endpoint rejects ordinary tokens, players, spoofed headers, expired tokens and cross-session reuse",async()=>{
 const f=setup()
 const now=Date.now()
 const sign=patch=>m.signSessionConnectionToken({v:1,sessionId:"campaign",userId:"dm",role:"MASTER",clientId:"client",issuedAt:now,expiresAt:now+60000,...patch},secret)
 for(const token of [await sign({}),await sign({role:"PLAYER"}),await sign({purpose:"mcp-read",sessionId:"other"}),
  await sign({purpose:"mcp-read",issuedAt:now-60000,expiresAt:now-1000})]){
  const response=await m.worker.fetch(new Request("https://session.example/session/campaign/read?tool=get_missions",{headers:{authorization:`Bearer ${token}`,"x-session-role":"MASTER","x-session-purpose":"mcp-read"}}),f.env)
  assert.ok([401,403].includes(response.status))
 }
 const unauthenticated=await m.worker.fetch(new Request("https://session.example/session/campaign/read?tool=get_missions",{headers:{"x-session-role":"MASTER","x-session-purpose":"mcp-read"}}),f.env)
 assert.equal(unauthenticated.status,401)
 assert.equal(f.counts().actorCalls,0)
})

test("worker validates query domain and filters before any state read, while accepting existing query-token transport",async()=>{
 const f=setup();await read("get_missions")
 const token=f.request().headers.get("authorization").slice(7),before=f.counts().storageReads
 for(const query of ["tool=hp-log","tool=get_missions&storageKey=hp-log","tool=get_character_sheet&includeInactive=invalid"]){
  const response=await m.worker.fetch(new Request(`https://session.example/session/campaign/read?${query}&token=${token}`),f.env)
  assert.equal(response.status,400)
 }
 assert.equal(f.counts().storageReads,before)
 const response=await m.worker.fetch(new Request(`https://session.example/session/campaign/read?tool=get_missions&token=${token}`),f.env)
 assert.equal(response.status,200)
 assert.equal(response.headers.get("cache-control"),"no-store")
 assert.equal((await response.json()).data.state.missions[0].id,"mission")
})
