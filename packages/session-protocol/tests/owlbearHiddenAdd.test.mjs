import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import { build } from "esbuild"
import ts from "typescript"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
const require=createRequire(import.meta.url)
const source=await readFile(new URL("../../../apps/owlbear-extension/src/main.tsx",import.meta.url),"utf8")
const ast=ts.createSourceFile("main.tsx",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
let handler
function visit(node){
 if(ts.isVariableDeclaration(node)&&node.name.getText(ast)==="addCatalogToInitiative")handler=node.initializer.getText(ast)
 ts.forEachChild(node,visit)
}
visit(ast)
assert.ok(handler)
const built=await build({
 stdin:{contents:`
  import { createCreatureInitiativeEntries } from "./apps/web/src/models/initiative/creatureInitiativeEntries";
  export { createCompendiumCreature } from "./apps/web/src/models/creatures/CompendiumCreature";
  export { createInitiativeSession } from "./apps/web/src/models/initiative/Initiative";
  export { applyInitiativeOperation } from "./apps/session-server/src/routes/initiative/InitiativeSessionActor";
  export { sendVisibilityFiltered } from "./apps/session-server/src/routes/session/visibilityDelivery";
  export { CreatureInitiativeAddButtons } from "./apps/owlbear-extension/src/CreatureInitiativeAddButtons";
  const asRecord=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
  export function makeHandler({catalogCreature,status="Conectado à sessão",role="MASTER",selectedToken={id:"token"},pendingCreatureAdd=null,initiativeSession={},initiativeEntries=[],runtimeConfig={config:{diceRollingEnabled:false}},setError,setPendingCreatureAdd,socket,sessionId="campaign",initiativeState={revision:4}}){
    return ${handler};
  }
 `,loader:"ts",resolveDir:fileURLToPath(new URL("../../../",import.meta.url))},
 bundle:true,platform:"node",format:"esm",jsx:"automatic",write:false,
 plugins:[{name:"react",setup(b){b.onResolve({filter:/^(?:react(?:\/.*)?|lucide-react)$/},args=>({path:pathToFileURL(require.resolve(args.path)).href,external:true}))}}],
})
const m=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].contents).toString("base64"))
function fixture(patch={}){
 const messages=[],errors=[],pending=[]
 const creature=m.createCompendiumCreature({name:"Bandido",...patch.creature})
 const handler=m.makeHandler({catalogCreature:creature,setError:value=>errors.push(value),setPendingCreatureAdd:value=>pending.push(value),socket:{current:{sendRaw(raw){messages.push(JSON.parse(raw));return true}}},...patch})
 const buttons=m.CreatureInitiativeAddButtons({disabled:false,pending:false,onAdd:handler})
 return {messages,errors,pending,buttons,handler}
}
function visible(session,role){
 let message
 m.sendVisibilityFiltered({deserializeAttachment:()=>({role,userId:role,canReadAnyCharacter:true}),send:raw=>{message=JSON.parse(raw)}},{type:"session.initiative.updated",state:{initialized:true,session}})
 return message.state.session.entries
}
test("the new hidden button sends hidden entries atomically; the original button stays visible",()=>{
 for(const [buttonIndex,hidden]of [[0,false],[1,true]]){
  const f=fixture()
  f.buttons.props.children[buttonIndex].props.onClick()
  assert.equal(f.messages.length,1)
  const operation=f.messages[0].operation
  assert.equal(operation.type,"initiative.entries.add")
  assert.equal(operation.entries[0].hidden,hidden)
  const added=m.applyInitiativeOperation(m.createInitiativeSession(),operation,null,{},{})
  assert.equal(added.ok,true)
  assert.equal(visible(added.session,"PLAYER").length,hidden?0:1)
  assert.equal(visible(added.session,"MASTER").length,1)
  assert.equal(f.pending[0].tokenId,"token")
  assert.equal(f.pending[0].entryId,operation.entries[0].id)
  assert.equal(f.pending[0].revision,4)
  assert.deepEqual(f.errors,[])
 }
})
test("all turns of a unique creature start hidden, sharing the same combatant",()=>{
 const f=fixture({creature:{unique:true,initiativeTurns:3}})
 f.buttons.props.children[1].props.onClick()
 const entries=f.messages[0].operation.entries
 assert.equal(entries.length,3)
 assert.equal(entries.every(entry=>entry.hidden===true&&entry.initiative===0),true)
 assert.equal(new Set(entries.map(entry=>entry.combatantId)).size,1)
 const added=m.applyInitiativeOperation(m.createInitiativeSession(),f.messages[0].operation,null,{},{})
 assert.equal(visible(added.session,"PLAYER").length,0)
 assert.equal(visible(added.session,"MASTER").length,3)
})
test("both buttons wait for confirmation and existing authorization and session guards still apply",()=>{
 for(const state of [{disabled:true,pending:false},{disabled:false,pending:true}]){
  const buttons=m.CreatureInitiativeAddButtons({...state,onAdd(){}})
  assert.equal(buttons.props.children[0].props.disabled,true)
  assert.equal(buttons.props.children[1].props.disabled,true)
 }
 for(const state of [{role:"PLAYER"},{status:"Desconectado"},{pendingCreatureAdd:{}},{selectedToken:null},{initiativeSession:null}]){
  const f=fixture(state);f.handler(true)
  assert.equal(f.messages.length,0)
  assert.equal(f.pending.length,0)
 }
 // Use the actual generated compendium ID to exercise the existing unique guard.
 const unique=m.createCompendiumCreature({id:"unique",name:"Chefe",unique:true})
 const f=fixture({catalogCreature:unique,initiativeEntries:[{sourceId:"compendium:"+unique.id}]})
 f.handler(true)
 assert.equal(f.messages.length,0)
 assert.match(f.errors[0],/única/)
})
