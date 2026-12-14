import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import ts from "typescript"

const source=await readFile(new URL("../../../apps/web/src/features/characters/characterSheet/CharacterMacrosPanel.tsx",import.meta.url),"utf8")
const ast=ts.createSourceFile("macros.tsx",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
const functions={}
function visit(node){
 if(ts.isFunctionDeclaration(node)&&["persist","save"].includes(node.name?.text))functions[node.name.text]=node.getText(ast)
 ts.forEachChild(node,visit)
}
visit(ast)
assert.ok(functions.persist&&functions.save)
const built=await build({
 stdin:{contents:`
  import { prepareCharacterMacro } from "./apps/web/src/models/characters/characterMacroPlan";
  import { normalizeCharacterMacros, isCharacterMacro, macroParameters } from "./apps/web/src/models/characters/characterMacros";
  export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
  export { SessionActor } from "./apps/session-server/src/routes/characters/profile/ProfileSessionActor";
  export function makeSaver({character,draft,sessionRuntime=null,workspace={mode:"campaign"},scope="character",personal=[],canEdit=true,updateCharacter=()=>{},setPersonal=()=>{},setDraft=()=>{},setError=()=>{}}){
    const macros=normalizeCharacterMacros(character.get("profile").macros);
    const list=scope==="personal"?personal:macros;
    const storageKey="dnd-manager:personal-macros";
    ${functions.persist}
    ${functions.save}
    return {save,persist};
  }
 `,loader:"ts",resolveDir:fileURLToPath(new URL("../../../",import.meta.url))},
 bundle:true,platform:"node",format:"esm",write:false,
 plugins:[{name:"workers",setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:"workers",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:"export class DurableObject { constructor(ctx) { this.ctx=ctx } }"}))}}],
})
const m=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].contents).toString("base64"))
const macro={id:"touch",name:"Ataque do Toque Vampírico",description:"",favorite:false,rolls:[{label:"Ataque",expression:"1d20 + @int.mod + @proficiency"}]}
const initial=()=>m.CharacterTemplate.fromJSON({id:"hero",name:"Aldren",profile:{history:"História preservada",traits:"Traços preservados",macros:[]}})
function server(character=initial(),userId="owner"){
 const data=new Map([
  ["abilities-state",{hero:{initialized:true,characterId:"hero",revision:1,character:character.toJSON()}}],
  ["hp-state",{hero:{characterId:"hero",ownerUserId:"owner",current:10,max:10,currentMax:10,temporary:0,hitDice:{}}}],
 ])
 const connection={role:"PLAYER",userId,clientId:"client",lastHeartbeatAt:Date.now()}
 const socket={messages:[],deserializeAttachment:()=>connection,serializeAttachment(){},send(raw){this.messages.push(JSON.parse(raw))}}
 const storage={get:async key=>structuredClone(data.get(key)),put:async(key,value)=>{
  if(typeof key==="string")data.set(key,structuredClone(value))
  else for(const [k,v]of Object.entries(key))data.set(k,structuredClone(v))
 }}
 const actor=new m.SessionActor({storage,getWebSockets:()=>[socket]})
 return {data,socket,send:operation=>actor.webSocketMessage(socket,JSON.stringify({type:"session.profile.operation",operation}))}
}
test("saving a character macro uses the profile operation and survives an authoritative reload",async()=>{
 const operations=[],closed=[],errors=[]
 const c=initial(),f=server(c)
 m.makeSaver({character:c,draft:macro,sessionRuntime:{status:"connected",dispatchProfileOperation:operation=>{operations.push(operation);return true}},updateCharacter:()=>assert.fail("must not use the unsupported generic session update"),setDraft:value=>closed.push(value),setError:value=>errors.push(value)}).save()
 assert.equal(operations[0].type,"character.profile.replace")
 assert.deepEqual(operations[0].profile.macros,[macro])
 assert.equal(operations[0].profile.history,"História preservada")
 assert.deepEqual(closed,[null])
 await f.send(operations[0])
 const restored=m.CharacterTemplate.fromJSON(f.data.get("abilities-state").hero.character)
 assert.deepEqual(restored.get("profile").macros,[macro])
 assert.equal(restored.get("profile").history,"História preservada")
 const update=f.socket.messages.find(message=>message.type==="session.abilities.updated")
 assert.deepEqual(update.character.character.profile.macros,[macro])
 assert.deepEqual(errors,[""])
})
test("editing, favoriting and removing macros use the same authoritative profile path",async()=>{
 const c=initial().withProfile("macros",[macro]),f=server(c)
 let operation
 const saver=m.makeSaver({character:c,sessionRuntime:{status:"connected",dispatchProfileOperation:value=>{operation=value;return true}}})
 assert.equal(saver.persist(current=>current.map(value=>({...value,favorite:true,name:"Macro revisada"}))),true)
 await f.send(operation)
 let restored=m.CharacterTemplate.fromJSON(f.data.get("abilities-state").hero.character)
 assert.equal(restored.get("profile").macros[0].favorite,true)
 assert.equal(restored.get("profile").macros[0].name,"Macro revisada")
 m.makeSaver({character:restored,sessionRuntime:{status:"connected",dispatchProfileOperation:value=>{operation=value;return true}}}).persist(current=>current.filter(value=>value.id!==macro.id))
 await f.send(operation)
 restored=m.CharacterTemplate.fromJSON(f.data.get("abilities-state").hero.character)
 assert.deepEqual(restored.get("profile").macros,[])
 assert.equal(restored.get("profile").traits,"Traços preservados")
})
test("disconnection or rejected transport keeps the draft open and reports the failed save",()=>{
 for(const runtime of [{status:"disconnected",dispatchProfileOperation:()=>assert.fail("must not dispatch while offline")},{status:"connected",dispatchProfileOperation:()=>false}]){
  const closed=[],errors=[]
  m.makeSaver({character:initial(),draft:macro,sessionRuntime:runtime,setDraft:value=>closed.push(value),setError:value=>errors.push(value),updateCharacter:()=>assert.fail("no local fallback")}).save()
  assert.deepEqual(closed,[])
  assert.match(errors[0],/não foi salva|Não foi possível enviar/)
 }
})
test("another player cannot save macros to a character they do not own",async()=>{
 const c=initial(),f=server(c,"stranger")
 const before=structuredClone([...f.data])
 await f.send({type:"character.profile.replace",characterId:"hero",profile:{...c.get("profile"),macros:[macro]}})
 assert.equal(f.socket.messages.at(-1).code,"CHARACTER_ACCESS_DENIED")
 assert.deepEqual([...f.data],before)
})
test("non-session characters still save normally; a failed personal-library write retains its draft",()=>{
 let c=initial()
 m.makeSaver({character:c,draft:macro,workspace:{mode:"user"},updateCharacter:(_,fn)=>{c=fn(c)}}).save()
 assert.deepEqual(c.get("profile").macros,[macro])
 const errors=[],closed=[]
 globalThis.localStorage={setItem(){throw new Error("quota")}}
 try{
  m.makeSaver({character:c,draft:macro,scope:"personal",setDraft:value=>closed.push(value),setError:value=>errors.push(value)}).save()
  assert.deepEqual(closed,[])
  assert.match(errors[0],/persistir/)
 }finally{delete globalThis.localStorage}
})

test("macro row types, display formulas and critical conditions survive an authoritative profile reload", async () => {
 const c=initial(),f=server(c)
 const expanded={...macro,criticalThreshold:19,rolls:[
  {...macro.rolls[0],kind:"attack"},
  {label:"Dano",expression:"3d6",kind:"damage",critical:true},
  {label:"Crítico",expression:"**Acerto crítico!**",kind:"text",condition:"critical"},
  {label:"CD",expression:"8 + @proficiency + @int.mod",kind:"value"},
 ]}
 let operation
 m.makeSaver({character:c,draft:expanded,sessionRuntime:{status:"connected",dispatchProfileOperation:value=>{operation=value;return true}}}).save()
 assert.ok(operation)
 await f.send(operation)
 const restored=m.CharacterTemplate.fromJSON(f.data.get("abilities-state").hero.character)
 assert.deepEqual(restored.get("profile").macros,[expanded])
})

test("structured macro keys, named captures, hidden values and expression conditions persist",async()=>{
 const c=initial(),f=server(c)
 const structured={version:2,id:"structured",name:"Expressiva",description:"",favorite:false,rolls:[
  {key:"ataque",label:"Ataque",kind:"attack",expression:"1d20+4",captures:[{name:"d20",expression:"ataque.natural"}]},
  {key:"critico",label:"Crítico",kind:"value",expression:"d20 == 20",hidden:true},
  {key:"dano",label:"Dano",kind:"damage",expression:"if(critico, 6d6, 3d6)",when:"ataque.total >= input.ca"},
 ]}
 let operation
 m.makeSaver({character:c,draft:structured,sessionRuntime:{status:"connected",dispatchProfileOperation:v=>{operation=v;return true}}}).save()
 assert.ok(operation)
 await f.send(operation)
 const restored=m.CharacterTemplate.fromJSON(f.data.get("abilities-state").hero.character)
 assert.deepEqual(restored.get("profile").macros,[structured])
})
