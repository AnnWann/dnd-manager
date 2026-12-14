import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
const require = createRequire(import.meta.url)
const built = await build({
  stdin: { contents: `
    export { MinimalCharacterActions } from "./apps/web/src/features/characters/characterSheet/minimalCharacterActions";
    export { CharacterAbilitiesTab } from "./apps/web/src/features/characters/abilities/characterAbilities";
    export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
  `, loader:"ts",resolveDir:fileURLToPath(new URL("../../../",import.meta.url)) },
  bundle:true,platform:"node",format:"esm",write:false,jsx:"automatic",loader:{".css":"empty"},define:{"import.meta.env":"{}"},
  plugins:[{name:"contexts",setup(b){
    b.onResolve({filter:/^(?:react(?:-dom)?(?:\/.*)?|lucide-react|axios)$/},args=>({path:pathToFileURL(require.resolve(args.path)).href,external:true}))
    b.onResolve({filter:/\/useSessionRuntime$/},()=>({path:"session",namespace:"fixture"}))
    b.onResolve({filter:/\/contexts\/magicContext$/},()=>({path:"magic",namespace:"fixture"}))
    b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({contents:path==="session"?"export const useOptionalSessionRuntime=()=>null":"export const useOptionalMagicContext=()=>null; export const useMagicContext=()=>({getMetamagicsByIds:()=>[],getSpellByIndex:()=>undefined})"}))
  }}],
})
const m=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].contents).toString("base64"))
const passive=(id,name,unlockRequirements)=>({id,name,kind:"passive",description:"Descrição",unlockRequirements})
const trueSight=passive("sight","Visão Verdadeira",{minimumCharacterLevel:5})
const veil=passive("veil","Visão Além do Véu",{conditions:[{variable:"character.level",minimum:"11"}]})
const absolute=passive("absolute","Visão Absoluta",{minimumCharacterLevel:17})
const pulse={...passive("pulse","Pulso Vital"),benefitsActive:false}
const own=passive("own","Passiva própria",{minimumCharacterLevel:8})
const racial=passive("racial","Passiva racial",{minimumCharacterLevel:8})
const attribute=passive("attribute","Percepção do Intelecto",{attribute:"int",minimumAttributeScore:18})
const make=(level,intelligence=16)=>m.CharacterTemplate.fromJSON({
  id:"hero",sheet:{type:"pc",classes:[{className:"wizard",level}],attributes:{str:10,dex:10,con:10,int:intelligence,wis:10,cha:10},race:{race:"human",naturalAbilities:[racial]}},
  abilities:[own],equipment:{heldItems:[{id:"eye",name:"Olho de Vecna",kind:"gear",quantity:1,heldHands:1,abilities:[trueSight,veil,absolute,pulse,attribute]}]},
})
function render(character,Component){
  return renderToStaticMarkup(createElement(Component,{character,updateCharacter(){}}))
}
test("Actions and Abilities agree on item, racial and character passive unlocks at every level boundary",()=>{
  const names=[trueSight,veil,absolute,pulse,own,racial,attribute]
  for(const level of [4,5,7,8,10,11,16,17,20,5]){
    const character=make(level)
    const actions=render(character,m.MinimalCharacterActions)
    const abilities=render(character,m.CharacterAbilitiesTab)
    for(const ability of names){
      assert.equal(actions.includes(ability.name),abilities.includes(ability.name),level+": "+ability.name)
    }
    assert.equal(actions.includes("Visão Além do Véu"),level>=11)
    assert.equal(actions.includes("Visão Absoluta"),level>=17)
    assert.equal(actions.includes("Pulso Vital"),true,"unlocked inactive passives remain visible")
  }
})
test("a favorite never bypasses item ability level requirements",()=>{
  globalThis.localStorage={getItem:()=>JSON.stringify(["passive:equipment:eye:absolute","passive:equipment:eye:sight"])}
  try{
    const html=render(make(5),m.MinimalCharacterActions)
    assert.match(html,/Visão Verdadeira/)
    assert.doesNotMatch(html,/Visão Absoluta/)
  }finally{delete globalThis.localStorage}
})
test("passive item requirements also honor attributes and are reevaluated when the sheet changes",()=>{
  assert.doesNotMatch(render(make(8,16),m.MinimalCharacterActions),/Percepção do Intelecto/)
  assert.match(render(make(8,18),m.MinimalCharacterActions),/Percepção do Intelecto/)
  assert.doesNotMatch(render(make(8,16),m.MinimalCharacterActions),/Percepção do Intelecto/)
})
