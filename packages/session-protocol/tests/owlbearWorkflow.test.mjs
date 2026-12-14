import assert from "node:assert/strict"
import test from "node:test"
import {readFile} from "node:fs/promises"
import {build} from "esbuild"
import ts from "typescript"
import {fileURLToPath} from "node:url"
const source=await readFile(new URL("../../../apps/owlbear-extension/src/main.tsx",import.meta.url),"utf8")
const ast=ts.createSourceFile("main.tsx",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
const declarations={}
function visit(node){
 if(ts.isVariableDeclaration(node)&&["addCatalogToInitiative","catalogEntries","matchingCombatants","inferredCreature","boundCreature"].includes(node.name.getText(ast)))declarations[node.name.getText(ast)]=node.initializer.getText(ast)
 ts.forEachChild(node,visit)
}
visit(ast)
const built=await build({
 stdin:{contents:`
 export * from "./apps/owlbear-extension/src/tokenCharacterLink";
 export * from "./apps/owlbear-extension/src/initiativeWindow";
 export * from "./apps/web/src/shared/owlbearLogin";
 export { createCompendiumCreature } from "./apps/web/src/models/creatures/CompendiumCreature";
 import { createCreatureInitiativeEntries } from "./apps/web/src/models/initiative/creatureInitiativeEntries";
 const asRecord=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"?v as Record<string,unknown>:{};
 export function binding(catalogCreature,initiativeEntries,linkedCreature){
  ${["catalogEntries","matchingCombatants","inferredCreature","boundCreature"].map(name=>"const "+name+"="+declarations[name]+";").join("\n")}
  return boundCreature;
 }
 export function add(creature,existing,selectedToken,messages){
  const catalogCreature=creature,initiativeEntries=existing,status="Conectado à sessão",role="MASTER",pendingCreatureAdd=null,initiativeSession={},runtimeConfig={config:{diceRollingEnabled:false}},sessionId="session",initiativeState={revision:1};
  const setError=(e)=>{throw new Error(e)},setPendingCreatureAdd=()=>{};
  const socket={current:{sendRaw(raw){messages.push(JSON.parse(raw));return true}}};
  const handler=${declarations.addCatalogToInitiative};
  handler(false);
 }
 `,loader:"ts",resolveDir:fileURLToPath(new URL("../../../",import.meta.url))},
 bundle:true,platform:"node",format:"esm",write:false,
 plugins:[{name:"sdk",setup(b){
  b.onResolve({filter:/^@owlbear-rodeo\/sdk$/},()=>({path:"sdk",namespace:"fixture"}))
  b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:"export const isImage=()=>true;export default {scene:{items:{getItems:async()=>globalThis.__obrItems,updateItems:async(ids,fn)=>fn(globalThis.__obrItems.filter(i=>ids.includes(i.id)))}}}"}))
 }}],
})
const m=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].contents).toString("base64"))
const metadata=(entryId,tokenId)=>({[m.TOKEN_CREATURE_METADATA]:{sessionId:"session",entryId,...(tokenId?{tokenId}:{})}})
test("unbound ordinary catalog tokens are never inferred as an existing creature of the same type",()=>{
 const creature=m.createCompendiumCreature({name:"Bandido",unique:false})
 const messages=[]
 m.add(creature,[],{id:"first"},messages)
 const first=messages[0].operation.entries[0]
 assert.equal(m.binding(creature,[first],undefined),undefined)
 m.add(creature,[first],{id:"second"},messages)
 const second=messages[1].operation.entries[0]
 assert.equal(first.sourceId,second.sourceId)
 assert.notEqual(first.id,second.id)
 assert.equal(first.combatantId,undefined)
 assert.equal(second.combatantId,undefined)
 assert.equal(m.binding(creature,[first,second],first),first)
})
test("unique multi-turn bosses keep their shared combatant without conflating ordinary copies",()=>{
 const boss=m.createCompendiumCreature({name:"Medusa",unique:true,initiativeTurns:2})
 const messages=[]
 m.add(boss,[],{id:"boss"},messages)
 const entries=messages[0].operation.entries
 assert.equal(entries.length,2)
 assert.equal(entries[0].combatantId,entries[1].combatantId)
 assert.equal(m.binding(boss,entries,undefined).id,entries[0].id)
})
test("cloning a stamped token does not clone its creature identity",()=>{
 const original=m.stampCreatureTokenIdentity({id:"one",metadata:metadata("entry")})
 const clone={...structuredClone(original),id:"two"}
 assert.equal(original.metadata[m.TOKEN_CREATURE_METADATA].tokenId,"one")
 assert.equal(m.readOwnedTokenCreatureLink(original,[clone,original]).entryId,"entry")
 assert.equal(m.readOwnedTokenCreatureLink(clone,[clone,original]),null)
 assert.equal(m.readTokenCreatureLink(clone.metadata,clone.id),null)
})
test("legacy duplicate links keep one deterministic owner independent of scene ordering",()=>{
 const one={id:"a",metadata:metadata("entry")},two={id:"b",metadata:metadata("entry")}
 for(const items of [[one,two],[two,one]]){
  assert.equal(m.readOwnedTokenCreatureLink(one,items).entryId,"entry")
  assert.equal(m.readOwnedTokenCreatureLink(two,items),null)
 }
})
test("linking another token to a claimed entry is rejected; separate entries stay independent",async()=>{
 globalThis.__obrItems=[{id:"a",metadata:metadata("first","a")},{id:"b",metadata:{}}]
 await assert.rejects(()=>m.setTokenCreatureLink("b",{sessionId:"session",entryId:"first"}),/outro token/)
 assert.deepEqual(globalThis.__obrItems[1].metadata,{})
 await m.setTokenCreatureLink("b",{sessionId:"session",entryId:"second"})
 assert.equal(m.readOwnedTokenCreatureLink(globalThis.__obrItems[1],globalThis.__obrItems).entryId,"second")
 assert.equal(globalThis.__obrItems[1].metadata[m.TOKEN_CREATURE_METADATA].tokenId,"b")
})
test("initiative defaults to the bottom, is movable/resizable, and clamps saved layouts to a smaller viewport",()=>{
 const bounds={width:1200,height:800},initial=m.normalizeInitiativeWindow(null,bounds)
 assert.equal(initial.y+initial.height,788)
 assert.equal(initial.width,440)
 const moved=m.changeInitiativeWindow(initial,{type:"move",dx:-200,dy:-250},bounds)
 assert.equal(moved.x,initial.x-200);assert.equal(moved.y,initial.y-250)
 const resized=m.changeInitiativeWindow(moved,{type:"resize",dx:180,dy:90},bounds)
 assert.equal(resized.width,620);assert.equal(resized.height,222)
 const minimized=m.changeInitiativeWindow(resized,{type:"minimize"},bounds)
 assert.equal(minimized.minimized,true)
 assert.equal(minimized.y+52,resized.y+resized.height)
 const expanded=m.changeInitiativeWindow(minimized,{type:"minimize"},bounds)
 assert.equal(expanded.height,resized.height);assert.equal(expanded.y,resized.y)
 assert.deepEqual(m.changeInitiativeWindow(expanded,{type:"reset"},bounds),initial)
 const mobile=m.normalizeInitiativeWindow(resized,{width:320,height:480})
 assert.ok(mobile.x>=12&&mobile.x+mobile.width<=308)
 assert.ok(mobile.y>=12&&mobile.y+mobile.height<=468)
})
test("initiative layout persistence is scoped to each account and room and tolerates bad data",()=>{
 const bounds={width:1000,height:700}
 assert.notEqual(m.initiativeWindowKey("room","a"),m.initiativeWindowKey("room","b"))
 assert.notEqual(m.initiativeWindowKey("room","a"),m.initiativeWindowKey("other","a"))
 assert.deepEqual(m.readInitiativeWindow({getItem:()=>"{broken"},"key",bounds),m.normalizeInitiativeWindow(null,bounds))
 const invalid=m.readInitiativeWindow({getItem:()=>JSON.stringify({x:"bad",y:-999,width:1e8,height:1e8})},"key",bounds)
 assert.equal(invalid.width,976);assert.equal(invalid.height,676);assert.equal(invalid.y,12)
})
test("login can only continue to the fixed same-site bridge with a trusted extension and valid nonce",()=>{
 const valid="/owlbear-connect.html?origin="+encodeURIComponent("https://dnd-manager-seven.vercel.app")+"&nonce=11111111-1111-4111-8111-111111111111"
 assert.equal(m.owlbearLoginContinuation(valid),valid)
 for(const invalid of [null,"https://evil.example/"+valid,"//evil.example"+valid,valid.replace("dnd-manager-seven.vercel.app","evil.example"),valid+"&x=1#secret",valid.replace("11111111-1111-4111-8111-111111111111","bad"),"/user/characters"]){
  assert.equal(m.owlbearLoginContinuation(invalid),null)
 }
})
