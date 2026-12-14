import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"
const built = await build({
  stdin: { contents: `
    export { SessionActor } from "./apps/session-server/src/routes/characters/inventory/InventorySessionActor";
    export { SessionActor as DeployedActor } from "./apps/session-server/src/routes/index";
    export { SessionActor as CoreActor } from "./apps/session-server/src/routes/session/SessionActor";
    export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
    export { parseInventoryClientMessage } from "./apps/session-server/src/routes/characters/inventory/inventoryProtocol";
    export * from "./apps/web/src/models/items/PartyDepot";
    export { sendVisibilityFiltered, sendAllVisibleCharacterSnapshots } from "./apps/session-server/src/routes/session/visibilityDelivery";
    export { consumeSelectedSupplies } from "./apps/web/src/models/supplies/partySupply";
    export { planPartyDailySupplies } from "./apps/web/src/models/supplies/partyDailySupplies";
    export { applyGameOperation } from "./apps/web/src/models/game/applyGameOperation";
  `, loader: "ts", resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
  bundle: true, platform: "node", format: "esm", write: false, plugins: [{ name: "workers", setup(b) {
    b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "workers", namespace: "workers" }))
    b.onLoad({ filter: /.*/, namespace: "workers" }, () => ({ contents: "export class DurableObject { constructor(ctx) { this.ctx = ctx } }" }))
  }}],
})
const { SessionActor, DeployedActor, CoreActor, CharacterTemplate, parseInventoryClientMessage, getPartyDepots, projectPartyInventoryForPlayer, sendVisibilityFiltered, sendAllVisibleCharacterSnapshots, createPartyDepot, updatePartyDepot, setPartyDepotItems, getDailyDepotSupplies, applyDailyDepotSupplies, consumeSelectedSupplies, planPartyDailySupplies, applyGameOperation } =
  await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))
const item = (id = "item", quantity = 4) => ({ id, name: "Carga", kind: "general", quantity, weight: 1 })
const food = amount => ({ id: "same-food-id", name: "Comida", kind: "supply", supplyCategory: "food", supplyUnitsPerItem: amount, quantity: 1 })
const settings = { enabled: true, useRaceMultipliers: true, shortageMode: "block", food: { enabled:true, portionsPerStandardRest:1, amountPerPortion:0.45, unit:"kg",label:"Comida" }, drink: { enabled:false, portionsPerStandardRest:1, amountPerPortion:4, unit:"L",label:"Água" } }
function setup() {
  const data = new Map([
    ["inventory-state", { initialized:true, revision:0, partyInventory:[item()], groundInventory:[], carryCapacity:100, additionalSupplyConsumption:1 }],
    ["runtime-config-state", { creationRevision:1, config:{longRestSupplies:settings} }],
  ])
  const sockets = ["MASTER","PLAYER"].map(role => ({ messages:[], deserializeAttachment:()=>({role,userId:role,lastHeartbeatAt:Date.now()}), send(raw){this.messages.push(JSON.parse(raw))} }))
  const storage={get:async key=>structuredClone(data.get(key)),put:async(key,value)=>{if(typeof key==="string")data.set(key,structuredClone(value));else for(const[k,v]of Object.entries(key))data.set(k,structuredClone(v))}}
  storage.transaction=async callback=>callback(storage)
  const actor=new SessionActor({storage,getWebSockets:()=>sockets})
  const send=async(operation,role=0)=>actor.handleInventoryOperation(sockets[role],sockets[role].deserializeAttachment(),{characterId:"session",...operation})
  return {data,sockets,send,actor,stock:()=>data.get("inventory-state")}
}
test("legacy shared items become the default named depot and metadata survives serialization", () => {
  const state={partyInventory:[item()],partyCarryCapacity:90,partyInventoryAccessible:false}
  assert.equal(getPartyDepots(state)[0].name,"Inventário do grupo")
  createPartyDepot(state,"ship","Navio")
  updatePartyDepot(state,"default",{name:"Casa",description:"Luskan"})
  updatePartyDepot(state,"ship",{carryCapacity:500,useForDailySupplies:false})
  const restored=JSON.parse(JSON.stringify(state))
  const depots=getPartyDepots(restored)
  assert.equal(depots[0].name,"Casa")
  assert.equal(depots[0].accessible,false)
  assert.equal(depots[0].carryCapacity,90)
  assert.deepEqual(depots[0].items,[item()])
  assert.equal(depots[1].carryCapacity,500)
  assert.equal(depots[1].useForDailySupplies,false)
  assert.equal(createPartyDepot(restored,"ship","Duplicado"),false)
})
test("masters create and rename depots without altering their contents; players cannot configure them",async()=>{
  const {send,stock,sockets}=setup()
  await send({type:"party.depot.create",depotId:"ship",name:"Navio"},1)
  assert.equal(sockets[1].messages.at(-1).code,"CHARACTER_ACCESS_DENIED")
  await send({type:"party.depot.create",depotId:"ship",name:"Navio"})
  await send({type:"party.item.add",depotId:"ship",item:item("cargo")})
  await send({type:"party.depot.update",depotId:"ship",patch:{name:"Agulha",description:"Escuna",carryCapacity:800,accessible:false}})
  assert.equal(getPartyDepots(stock())[1].name,"Agulha")
  assert.equal(getPartyDepots(stock())[1].items[0].id,"cargo")
  assert.equal(stock().partyInventory[0].id,"item")
})
test("server isolates item updates and blocks inaccessible depots for players, including forged transfers",async()=>{
  const {send,stock,sockets}=setup()
  await send({type:"party.depot.create",depotId:"ship",name:"Navio"})
  await send({type:"party.item.add",depotId:"ship",item:item("cargo")})
  await send({type:"party.depot.update",depotId:"ship",patch:{accessible:false}})
  for(const operation of [
    {type:"party.item.remove",depotId:"ship",itemId:"cargo"},
    {type:"party.item.update",depotId:"ship",itemId:"cargo",item:item("cargo",9)},
    {type:"party.item.add",depotId:"ship",item:item("bad")},
    {type:"inventory.item.transfer",request:{itemId:"cargo",quantity:1,from:{type:"party",depotId:"ship"},to:{type:"party"}}},
    {type:"inventory.item.transfer",request:{itemId:"item",quantity:1,from:{type:"party"},to:{type:"party",depotId:"ship"}}},
  ]) {
    await send(operation,1)
    assert.equal(sockets[1].messages.at(-1).code,"CHARACTER_ACCESS_DENIED")
  }
  assert.equal(getPartyDepots(stock())[1].items[0].quantity,4)
  await send({type:"party.item.update",depotId:"ship",itemId:"cargo",item:item("cargo",2)})
  assert.equal(getPartyDepots(stock())[1].items[0].quantity,2)
  assert.equal(stock().partyInventory[0].quantity,4)
})
test("accessible depot transfers still work when the default depot is unavailable",async()=>{
  const {send,stock,sockets}=setup()
  for(const id of ["ship","cart"])await send({type:"party.depot.create",depotId:id,name:id})
  await send({type:"party.depot.update",depotId:"default",patch:{accessible:false}})
  await send({type:"party.item.add",depotId:"ship",item:item("cargo",4)})
  await send({type:"inventory.item.transfer",request:{itemId:"cargo",quantity:2,destinationItemId:"moved",from:{type:"party",depotId:"ship"},to:{type:"party",depotId:"cart"}}},1)
  assert.notEqual(sockets[1].messages.at(-1)?.type,"session.error")
  assert.equal(getPartyDepots(stock()).find(d=>d.id==="ship").items[0].quantity,2)
  assert.equal(getPartyDepots(stock()).find(d=>d.id==="cart").items[0].quantity,2)
})
test("local transfers support character-to-depot and depot-to-depot without losing legacy stock",()=>{
  const state={schemaVersion:1,characters:[{id:"a",name:"A",inventory:[item("personal",2)]}],partyInventory:[item("legacy")]}
  createPartyDepot(state,"ship","Navio");createPartyDepot(state,"cart","Carroça")
  const moved=applyGameOperation(state,{type:"inventory.item.transfer",request:{itemId:"personal",quantity:1,destinationItemId:"moved",from:{type:"character",characterId:"a"},to:{type:"party",depotId:"ship"}}})
  assert.equal(moved.characters[0].inventory[0].quantity,1)
  assert.equal(getPartyDepots(moved)[1].items[0].quantity,1)
  const transferred=applyGameOperation(moved,{type:"inventory.item.transfer",request:{itemId:"moved",quantity:1,from:{type:"party",depotId:"ship"},to:{type:"party",depotId:"cart"}}})
  assert.equal(getPartyDepots(transferred)[1].items.length,0)
  assert.equal(getPartyDepots(transferred)[2].items.length,1)
  assert.deepEqual(transferred.partyInventory,state.partyInventory)
})
test("daily supplies draw only from accessible selected depots and preserve duplicate IDs across depots",()=>{
  const state={partyInventory:[food(10)]}
  for(const id of ["home","ship","cart"])createPartyDepot(state,id,id)
  setPartyDepotItems(state,"home",[food(100)])
  setPartyDepotItems(state,"ship",[food(2)])
  setPartyDepotItems(state,"cart",[food(30)])
  updatePartyDepot(state,"default",{accessible:false})
  updatePartyDepot(state,"home",{accessible:false})
  updatePartyDepot(state,"cart",{useForDailySupplies:false})
  const available=getDailyDepotSupplies(state)
  assert.equal(available.length,1)
  const plan=planPartyDailySupplies(available,{count:1,food:1,drink:1},0,settings)
  assert.equal(plan.error,null)
  applyDailyDepotSupplies(state,plan.consumption.items)
  assert.equal(getPartyDepots(state).find(d=>d.id==="ship").items[0].remainingSupplyUnits,1)
  assert.equal(getPartyDepots(state).find(d=>d.id==="home").items[0].remainingSupplyUnits,undefined)
  assert.equal(getPartyDepots(state).find(d=>d.id==="ship").items[0].id,"same-food-id")
  assert.equal(state.partyInventory[0].remainingSupplyUnits,undefined)
})
test("master daily debit uses depot sources server-side and creates an undo snapshot with every depot",async()=>{
  const {send,stock,data}=setup()
  await send({type:"party.depot.create",depotId:"ship",name:"Navio"})
  await send({type:"party.item.add",depotId:"ship",item:food(10)})
  await send({type:"party.depot.update",depotId:"default",patch:{accessible:false}})
  const revision=stock().revision
  await send({type:"party.supplies.day.consume",expectedRevision:revision})
  assert.equal(getPartyDepots(stock()).find(d=>d.id==="ship").items[0].remainingSupplyUnits,9)
  assert.deepEqual(stock().partyInventory,[item()])
  const logs=[...data.values()].find(value=>Array.isArray(value)&&value.some(record=>record.operation?.type==="party.supplies.day.consume"))
  assert.ok(logs)
  const undo=logs.find(record=>record.operation?.type==="party.supplies.day.consume").reverseOperation.snapshot.inventory
  assert.equal(getPartyDepots(undo).find(d=>d.id==="ship").items[0].remainingSupplyUnits,undefined)
})
test("rest selections cannot consume excluded supplies but map valid depot portions back correctly",()=>{
  const state={partyInventory:[food(20)]}
  createPartyDepot(state,"ship","Navio")
  setPartyDepotItems(state,"ship",[food(10)])
  updatePartyDepot(state,"default",{useForDailySupplies:false})
  const source=getDailyDepotSupplies(state)
  assert.equal(consumeSelectedSupplies(source,[{itemId:"same-food-id",portions:1}]).valid,false)
  const result=consumeSelectedSupplies(source,[{itemId:source[0].id,portions:1.5}])
  assert.equal(result.valid,true)
  applyDailyDepotSupplies(state,result.items)
  assert.equal(getPartyDepots(state)[1].items[0].remainingSupplyUnits,8.5)
  assert.equal(state.partyInventory[0].remainingSupplyUnits,undefined)
})
test("depot protocol validates bounded names, settings, IDs and rejects content injection",()=>{
  const parse=operation=>parseInventoryClientMessage(JSON.stringify({type:"session.inventory.operation",operation:{characterId:"session",...operation}}))
  assert.ok(parse({type:"party.depot.create",depotId:"ship",name:"Navio"}))
  assert.equal(parse({type:"party.depot.create",depotId:"ship",name:"  "}),null)
  assert.equal(parse({type:"party.depot.update",depotId:"ship",patch:{items:[]}}),null)
  assert.equal(parse({type:"party.depot.update",depotId:"ship",patch:{carryCapacity:-1}}),null)
  assert.equal(parse({type:"party.depot.update",depotId:"ship",patch:{accessible:"yes"}}),null)
})

test("authoritative long rests debit the chosen accessible depot, not the unavailable legacy inventory",async()=>{
  const {data,sockets,send,actor,stock}=setup()
  await send({type:"party.depot.create",depotId:"ship",name:"Navio"})
  await send({type:"party.item.add",depotId:"ship",item:food(10)})
  await send({type:"party.depot.update",depotId:"default",patch:{accessible:false}})
  const character=CharacterTemplate.fromJSON({id:"a",name:"A",sheet:{HP:{current:3,max:10,currentMax:10,temporary:0,hitDice:{}}}})
  data.set("abilities-state",{a:{characterId:"a",initialized:true,revision:1,character:character.toJSON()}})
  data.set("hp-state",{a:{characterId:"a",current:3,max:10,currentMax:10,temporary:0,maxHpBonus:0,hitDice:{},revision:1,attributesInitialized:false,savingThrowsInitialized:false,skillsInitialized:false,statsInitialized:false}})
  data.set("conditions-state",{a:{characterId:"a",initialized:true,conditions:[],revision:1}})
  data.get("runtime-config-state").config.customSystems=[]
  data.get("runtime-config-state").config.characters=[]
  const source=getDailyDepotSupplies(stock())
  await CoreActor.prototype.handleRestOperation.call(actor,sockets[0],sockets[0].deserializeAttachment(),{
    type:"character.rest.long",characterId:"a",recovery:"full",selection:[{itemId:source[0].id,portions:1}],
  })
  assert.equal(sockets[0].messages.some(message=>message.type==="session.error"),false)
  assert.equal(getPartyDepots(stock()).find(depot=>depot.id==="ship").items[0].remainingSupplyUnits,9)
  assert.deepEqual(stock().partyInventory,[item()])
  assert.equal(data.get("hp-state").a.current,10)
})

test("character moderators cannot bypass unavailable depot access through character transfer proxies",async()=>{
  const data=new Map([["inventory-state",{partyInventory:[],partyInventoryAccessible:false}]])
  const storage={get:async key=>data.get(key)}
  const connection={role:"PLAYER",userId:"moderator",canWriteAnyCharacter:true,lastHeartbeatAt:Date.now()}
  const socket={messages:[],deserializeAttachment:()=>connection,send(raw){this.messages.push(JSON.parse(raw))}}
  const actor=new DeployedActor({storage,getWebSockets:()=>[socket]})
  await actor.webSocketMessage(socket,JSON.stringify({
    type:"session.inventory.operation",
    operation:{type:"inventory.item.transfer",characterId:"a",request:{itemId:"x",quantity:1,from:{type:"character",characterId:"a"},to:{type:"party"}}},
  }))
  assert.equal(socket.messages.at(-1).code,"CHARACTER_ACCESS_DENIED")
})

test("legacy travel rations retain their supply semantics inside named depots",()=>{
  const state={partyInventory:[]}
  createPartyDepot(state,"ship","Navio")
  setPartyDepotItems(state,"ship",[{id:"compendium-rations",name:"Rações",kind:"supply",quantity:2}])
  const plan=planPartyDailySupplies(getDailyDepotSupplies(state),{count:1,food:1,drink:1},0,settings)
  assert.equal(plan.error,null)
  applyDailyDepotSupplies(state,plan.consumption.items)
  assert.equal(getPartyDepots(state)[1].items[0].id,"compendium-rations")
  assert.equal(getPartyDepots(state)[1].items[0].remainingSupplyUnits,1)
})


test("private stocks are hidden in initial delivery and updates, including the legacy default alias", async () => {
  const { send, stock, sockets, data } = setup()
  await send({ type: "party.depot.create", depotId: "secret", name: "Tesouro do vilão", visibility: "master" })
  assert.equal(sockets[1].messages.some(message => JSON.stringify(message).includes("Tesouro do vilão")), false)
  await send({ type: "party.item.add", depotId: "secret", item: item("secret-reward") })
  await send({ type: "party.depot.update", depotId: "default", patch: { name: "Esconderijo", visibility: "master", description: "Senha secreta" } })
  await send({ type: "party.depot.create", depotId: "public", name: "Agulha" })
  const canonical = structuredClone(stock())
  for (const connection of [
    { role: "PLAYER", userId: "player" },
    { role: "PLAYER", userId: "moderator", canReadAnyCharacter: true, canWriteAnyCharacter: true },
  ]) {
    const socket = { messages: [], deserializeAttachment: () => connection, send(raw) { this.messages.push(JSON.parse(raw)) } }
    for (const type of ["session.inventory.snapshot", "session.inventory.updated"]) {
      sendVisibilityFiltered(socket, { type, state: stock() })
      const projected = socket.messages.at(-1).state
      assert.deepEqual(getPartyDepots(projected).map(depot => depot.name), ["Agulha"])
      assert.deepEqual(projected.partyInventory, [])
      assert.equal(projected.carryCapacity, 0)
      assert.equal(JSON.stringify(projected).includes("secret-reward"), false)
      assert.equal(JSON.stringify(projected).includes("Esconderijo"), false)
      assert.equal(JSON.stringify(projected).includes("Senha secreta"), false)
    }
    await sendAllVisibleCharacterSnapshots({ get: async key => structuredClone(data.get(key)), put: async () => {} }, socket)
    assert.deepEqual(getPartyDepots(socket.messages.filter(message => message.type === "session.inventory.snapshot").at(-1).state).map(depot => depot.name), ["Agulha"])
  }
  sendVisibilityFiltered(sockets[0], { type: "session.inventory.snapshot", state: stock() })
  assert.deepEqual(sockets[0].messages.at(-1).state, canonical)
  assert.deepEqual(stock(), canonical, "projecting for players must never mutate authoritative stock")
})

test("hiding all stocks has no phantom default; revealing a depot restores its contents", async () => {
  const {send, stock, sockets} = setup()
  await send({type:"party.depot.update",depotId:"default",patch:{visibility:"master"}})
  assert.deepEqual(getPartyDepots(sockets[1].messages.at(-1).state), [])
  await send({type:"party.item.add",item:item("hidden")})
  assert.deepEqual(sockets[1].messages.at(-1).state.partyInventory, [])
  await send({type:"party.depot.update",depotId:"default",patch:{visibility:"party"}})
  assert.deepEqual(sockets[1].messages.at(-1).state.partyInventory, stock().partyInventory)
  assert.notEqual(sockets[1].messages.at(-1).state.partyInventoryVisible, false)
  assert.deepEqual(getPartyDepots(projectPartyInventoryForPlayer({partyInventory:[item()]}))[0].items, [item()])
})

test("private stocks deny forged mutations and transfers, even when accessible", async () => {
  const {send, stock, sockets} = setup()
  await send({type:"party.depot.create",depotId:"secret",name:"Tesouro",visibility:"master"})
  await send({type:"party.item.add",depotId:"secret",item:item("secret-item")})
  await send({type:"party.depot.update",depotId:"default",patch:{visibility:"master"}})
  for (const depotId of ["secret", "default"]) {
    const itemId = depotId === "secret" ? "secret-item" : "item"
    for (const operation of [
      {type:"party.item.add",depotId,item:item("bad")},
      {type:"party.item.update",depotId,itemId,item:item(itemId,99)},
      {type:"party.item.remove",depotId,itemId},
      {type:"inventory.item.transfer",request:{itemId,quantity:1,from:{type:"party",depotId},to:{type:"ground"}}},
      {type:"inventory.item.transfer",request:{itemId:"x",quantity:1,from:{type:"ground"},to:{type:"party",depotId}}},
      {type:"party.depot.update",depotId,patch:{visibility:"party"}},
    ]) {
      const before = structuredClone(stock())
      await send(operation,1)
      assert.equal(sockets[1].messages.at(-1).code,"CHARACTER_ACCESS_DENIED")
      assert.deepEqual(stock(),before)
    }
  }
})

test("character moderators cannot use their character permissions to access private stocks", async () => {
  for (const depotId of ["default", "secret"]) {
    const inventory={partyInventory:[],partyDepots:[{id:depotId,name:"Segredo",visibility:"master",accessible:true,items:[]}]}
    const connection={role:"PLAYER",userId:"moderator",canWriteAnyCharacter:true,lastHeartbeatAt:Date.now()}
    const socket={messages:[],deserializeAttachment:()=>connection,send(raw){this.messages.push(JSON.parse(raw))}}
    const actor=new DeployedActor({storage:{get:async key=>key === "inventory-state" ? inventory : undefined},getWebSockets:()=>[socket]})
    for (const request of [
      {itemId:"x",quantity:1,from:{type:"character",characterId:"a"},to:{type:"party",depotId}},
      {itemId:"x",quantity:1,from:{type:"party",depotId},to:{type:"character",characterId:"a"}},
    ]) {
      await actor.webSocketMessage(socket,JSON.stringify({type:"session.inventory.operation",operation:{type:"inventory.item.transfer",characterId:"a",request}}))
      assert.equal(socket.messages.at(-1).code,"CHARACTER_ACCESS_DENIED")
    }
  }
})

test("private supplies are excluded from daily planning and remain intact after consumption", () => {
  const state={partyInventory:[food(10)]}
  updatePartyDepot(state,"default",{visibility:"master"})
  createPartyDepot(state,"secret","Segredo","master")
  setPartyDepotItems(state,"secret",[food(20)])
  createPartyDepot(state,"public","Agulha")
  setPartyDepotItems(state,"public",[food(3)])
  const before = structuredClone(getPartyDepots(state).filter(depot=>depot.visibility==="master"))
  const plan=planPartyDailySupplies(getDailyDepotSupplies(state),{count:1,food:1,drink:0},0,settings)
  applyDailyDepotSupplies(state,plan.consumption.items)
  assert.deepEqual(getPartyDepots(state).filter(depot=>depot.visibility==="master"),before)
  assert.equal(getPartyDepots(state).find(depot=>depot.id==="public").items[0].remainingSupplyUnits,2)
})

test("depot visibility validation supports private creation and rejects invalid wire values", () => {
  const parse=operation=>parseInventoryClientMessage(JSON.stringify({type:"session.inventory.operation",operation:{characterId:"session",...operation}}))
  assert.ok(parse({type:"party.depot.create",depotId:"secret",name:"Segredo",visibility:"master"}))
  assert.ok(parse({type:"party.depot.update",depotId:"default",patch:{visibility:"party"}}))
  for(const visibility of [null, false, "MASTER", "everyone", 1, {}]) {
    assert.equal(parse({type:"party.depot.create",depotId:"secret",name:"Segredo",visibility}),null)
    assert.equal(parse({type:"party.depot.update",depotId:"default",patch:{visibility}}),null)
    const depot={id:"secret",name:"Segredo",description:"",accessible:true,useForDailySupplies:true,items:[],visibility}
    assert.equal(parseInventoryClientMessage(JSON.stringify({type:"session.inventory.initialize",partyInventory:[],groundInventory:[],partyDepots:[depot]})),null)
  }
})


test("long rests fall back to personal supplies when all group depots are private", async () => {
  const {data,sockets,send,actor,stock}=setup()
  const personalFood={...food(5),id:"personal-food"}
  const character=CharacterTemplate.fromJSON({id:"a",name:"A",inventory:[personalFood],sheet:{HP:{current:3,max:10,currentMax:10,temporary:0,hitDice:{}}}})
  data.set("abilities-state",{a:{characterId:"a",initialized:true,revision:1,character:character.toJSON()}})
  data.set("hp-state",{a:{characterId:"a",current:3,max:10,currentMax:10,temporary:0,maxHpBonus:0,hitDice:{},revision:1,attributesInitialized:false,savingThrowsInitialized:false,skillsInitialized:false,statsInitialized:false}})
  data.set("conditions-state",{a:{characterId:"a",initialized:true,conditions:[],revision:1}})
  data.get("runtime-config-state").config.customSystems=[]
  data.get("runtime-config-state").config.characters=[]
  await send({type:"party.depot.update",depotId:"default",patch:{visibility:"master"}})
  await send({type:"party.item.add",item:food(50)})
  const before=structuredClone(stock())
  const rest=selection=>CoreActor.prototype.handleRestOperation.call(actor,sockets[0],sockets[0].deserializeAttachment(),{
    type:"character.rest.long",characterId:"a",recovery:"full",selection,
  })
  await rest([{itemId:JSON.stringify(["default",1]),portions:1}])
  assert.equal(sockets[0].messages.at(-1).type,"session.error")
  assert.equal(data.get("hp-state").a.current,3)
  await rest([{itemId:"personal-food",portions:1}])
  assert.equal(data.get("hp-state").a.current,10)
  assert.equal(data.get("abilities-state").a.character.inventory[0].remainingSupplyUnits,4)
  assert.deepEqual(stock(),before)
  const local={version:1,characters:[character.toJSON()],...before}
  const rested=applyGameOperation(local,{type:"character.longRest.complete",characterId:"a",selection:[{itemId:"personal-food",portions:1}]})
  assert.equal(rested.characters[0].inventory[0].remainingSupplyUnits,4)
  assert.deepEqual(rested.partyInventory,before.partyInventory)
})
