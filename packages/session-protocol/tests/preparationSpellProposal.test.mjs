import assert from "node:assert/strict"
import test from "node:test"
import {build} from "esbuild"
import {fileURLToPath} from "node:url"

const built=await build({
 stdin:{contents:`
  export { POST } from "./apps/web/api-handlers/campaigns/[campaignId]/_preparation-mcp";
  export { submitSpellProposal } from "./apps/web/server/preparationSpellProposals";
  export { reviewPreparationProposal } from "./apps/web/server/preparationProposals";
  export { searchPreparationCatalogue, getPreparationCatalogueEntry } from "./apps/web/server/preparationCatalogue";
  export { parseSpellJson, newSpell } from "./apps/web/src/models/magic/spells/spellJson";
 `,loader:"ts",resolveDir:fileURLToPath(new URL("../../../",import.meta.url))},
 bundle:true,platform:"node",format:"esm",write:false,
 plugins:[{name:"fixtures",setup(b){
  b.onResolve({filter:/(?:^|\/)prisma\.js$/},()=>({path:"prisma",namespace:"fixture"}))
  b.onResolve({filter:/(?:^|\/)session\.js$/},()=>({path:"auth",namespace:"fixture"}))
  b.onResolve({filter:/generated\/prisma\/client\.js$/},()=>({path:"enums",namespace:"fixture"}))
  b.onResolve({filter:/\/\[campaignId\]\/_creation\.js$/},()=>({path:"creation",namespace:"fixture"}))
  b.onResolve({filter:/^@vercel\/blob$/},()=>({path:"blob",namespace:"fixture"}))
  b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({contents:{
   prisma:"export const prisma=globalThis.__spellProposalDb",
   auth:"export const requireSession=async()=>({user:{id:'dm'}})",
   enums:"export const CampaignRole={MASTER:'MASTER',ASSISTANT:'ASSISTANT',MODERATOR:'MODERATOR',PLAYER:'PLAYER'}; export const CampaignMemberStatus={ACTIVE:'ACTIVE'}",
   creation:`export const readPublishedCreation=async(campaignId)=>globalThis.__spellProposalSnapshot(campaignId)
     export const readPublishedCreationCatalogueLabels=async(campaignId)=>{
       const snapshot=await readPublishedCreation(campaignId)
       return {revision:snapshot.revision,rows:snapshot.data.spells.map(spell=>({id:spell.index,name:spell.displayName??spell.name}))}
     }`,
   blob:"export const put=async()=>{throw Error('Unexpected upload')}",
  }[path]}))
 }}],
})

let state,writeEnabled,preparationAllowed,failSpellWrite
const key=entry=>[entry.campaignId,entry.type,entry.sourceId].join(":")
const copy=value=>structuredClone(value)
const db={
 campaign:{
  findUnique:async()=>({id:"campaign",ownerId:"owner",creationRevision:state.revision,members:preparationAllowed?[
   {id:"member",role:"MASTER",permissions:{}},
  ]:[]}),
  updateMany:async({where,data})=>{
   if(where.id!=="campaign"||where.creationRevision!==state.revision)return {count:0}
   state.revision+=data.creationRevision.increment
   return {count:1}
  },
 },
 campaignPreparationAgent:{findUnique:async()=>({id:"agent",campaignId:"campaign",name:"IA",createdById:"dm",writeEnabled,expiresAt:new Date(Date.now()+60000),revokedAt:null})},
 campaignPreparationProposal:{
  create:async({data})=>{
   const proposal={id:crypto.randomUUID(),status:"PENDING",approvedChangeIds:[],publishedEntries:[],createdAt:new Date().toISOString(),...copy(data)}
   state.proposals.push(proposal)
   return copy(proposal)
  },
  findFirst:async({where})=>copy(state.proposals.find(p=>p.id===where.id&&p.campaignId===where.campaignId&&p.status===where.status)??null),
  findMany:async({where})=>copy(state.proposals.filter(p=>p.campaignId===where.campaignId&&(!where.agentId||p.agentId===where.agentId))),
  updateMany:async({where,data})=>{
   const p=state.proposals.find(p=>p.id===where.id&&p.campaignId===where.campaignId&&p.status===where.status)
   if(!p)return {count:0}
   Object.assign(p,copy(data));return {count:1}
  },
  update:async({where,data})=>{
   const p=state.proposals.find(p=>p.id===where.id)
   Object.assign(p,copy(data));return copy(p)
  },
 },
 campaignHomebrewAsset:{
  findUnique:async({where})=>copy(state.assets.find(a=>key(a)===key(where.campaignId_type_sourceId))??null),
  upsert:async({where,create,update})=>{
   const a=state.assets.find(a=>key(a)===key(where.campaignId_type_sourceId))
   if(a){Object.assign(a,copy(update));return copy(a)}
   state.assets.push(copy(create));return copy(create)
  },
  create:async({data})=>{
   if(failSpellWrite&&data.type==="SPELL")throw Error("Write failed")
   assert.ok(!state.assets.some(a=>key(a)===key(data)),"Never overwrite existing entries")
   state.assets.push(copy(data));return copy(data)
  },
  updateMany:async({where,data})=>{
   if(failSpellWrite&&where.type==="SPELL")throw Error("Write failed")
   const asset=state.assets.find(a=>key(a)===key(where))
   if(!asset)return {count:0}
   Object.assign(asset,copy(data));return {count:1}
  },
 },
 $transaction:async fn=>{
  const before=copy(state)
  try{return await fn(db)}catch(error){state=before;throw error}
 },
}
globalThis.__spellProposalDb=db
globalThis.__spellProposalSnapshot=campaignId=>{
 assert.equal(campaignId,"campaign")
 const marker=state.assets.find(a=>a.type==="CREATION_STATE")
 return {revision:state.revision,managedDomains:{spells:marker?.data.spells===true},data:{
  spells:copy(marker?.data.spells===true?state.assets.filter(a=>a.type==="SPELL").map(a=>a.data):state.legacy),
  creatureCompendium:[],itemCompendium:[],customSystems:[],
 }}
}
const m=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].contents).toString("base64"))
const fields=(patch={})=>({name:"Maré de Cinzas",description:"Dano ígneo em uma área.",slotLevel:2,school:"evocation",classes:["wizard"],
 castingTime:{value:1,type:"action"},range:{origin:"point",distance:18,area:{shape:"circle",size:3}},
 duration:{value:0,unit:"instantaneous"},components:["V","S"],
 resolution:{roll:{type:"save",attribute:"dex",onSuccess:"half"},damage:[{id:"fire",dice:{quantity:3,sides:"d6"},damageType:"fire",appliesOn:"failed-save",diceScaling:{type:"step",source:"slot-level",startLevel:2,interval:1,amountPerStep:1}}]},...patch,
})
function setup(managed=true){
 writeEnabled=true;preparationAllowed=true;failSpellWrite=false
 const existing=m.parseSpellJson(JSON.stringify(fields({name:"Magia existente"})),{index:"existing",homebrew:true})
 state={revision:4,legacy:[existing],proposals:[],assets:managed?[
  {campaignId:"campaign",type:"CREATION_STATE",sourceId:"v1",data:{spells:true,creatureCompendium:true,diceRollingEnabled:false}},
  {campaignId:"campaign",type:"SPELL",sourceId:"existing",name:existing.name,data:existing},
 ]:[{campaignId:"campaign",type:"CREATION_STATE",sourceId:"v1",data:{creatureCompendium:true,diceRollingEnabled:false}}]}
}
const submit=(changes=[{id:"new",fields:fields()}],revision=4)=>m.submitSpellProposal("campaign","dm",{id:"agent",name:"IA"},"Criar magia","Magia homebrew",revision,changes)
async function rpc(method,params={}){
 const response=await m.POST(new Request("https://app.example/api/campaigns/campaign/preparation/mcp",{
  method:"POST",headers:{"authorization":"Bearer dndprep_"+"a".repeat(64)},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),
 }),{params:Promise.resolve({campaignId:"campaign"})})
 return response.json()
}
const payload=response=>JSON.parse(response.result.content[0].text)

test("MCP discovery exposes spell creation only to integrations with proposal permission",async()=>{
 setup()
 const tool=(await rpc("tools/list")).result.tools.find(t=>t.name==="submit_spell_proposal")
 assert.ok(tool)
 assert.equal(tool.annotations.readOnlyHint,false)
 assert.equal(tool.inputSchema.properties.changes.items.properties.fields.properties.slotLevel.maximum,9)
 assert.equal(tool.inputSchema.properties.changes.items.properties.spellIndex.type,"string")
 assert.equal(tool.inputSchema.properties.changes.items.properties.fields.required,undefined,"partial edits do not require resending name, level or school")
 writeEnabled=false
 assert.ok(!(await rpc("tools/list")).result.tools.some(t=>t.name==="submit_spell_proposal"))
 const denied=await rpc("tools/call",{name:"submit_spell_proposal",arguments:{title:"x",description:"",baseRevision:4,changes:[{id:"x",fields:fields()}]}})
 assert.equal(denied.error.code,-32602)
 assert.equal(state.proposals.length,0)
})

test("MCP creates a pending spell proposal, then approval makes it searchable and returns its real index",async()=>{
 setup()
 const before=copy(state.assets)
 const response=await rpc("tools/call",{name:"submit_spell_proposal",arguments:{title:"Magia",description:"",baseRevision:4,changes:[{id:"new",fields:fields({index:"existing",homebrew:false,rebalanced:true,ownerId:"someone"})}]}})
 assert.equal(response.result.isError,false)
 const result=payload(response)
 assert.equal(result.status,"PENDING")
 assert.equal(result.publication,"requires_master_approval")
 assert.deepEqual(state.assets,before)
 const spell=state.proposals[0].changes[0].spell
 assert.match(spell.index,/^homebrew-campaign-/)
 assert.equal(spell.homebrew,true)
 assert.equal(spell.rebalanced,undefined)
 assert.equal(spell.ownerId,undefined)
 assert.equal(spell.targeting.hasSavingThrow,true)
 assert.equal(spell.targeting.savingThrowAttribute,"dex")
 assert.equal(spell.range.area.size,3)
 assert.equal(spell.resolution.damage[0].diceScaling.amountPerStep,1)
 const reviewed=await m.reviewPreparationProposal("campaign","dm",result.id,["new"])
 assert.equal(reviewed.status,"APPROVED")
 assert.deepEqual(reviewed.publishedEntries,[{changeId:"new",entryId:spell.index,revision:5}])
 const catalogue=await m.searchPreparationCatalogue("campaign","dm","spell","Maré",0)
 assert.equal(catalogue.entries[0].id,spell.index)
 assert.equal((await m.getPreparationCatalogueEntry("campaign","dm","spell",spell.index)).entry.details.name,spell.name)
 const mine=payload(await rpc("tools/call",{name:"list_my_proposals"}))
 assert.deepEqual(mine[0].publishedEntries,reviewed.publishedEntries)
 assert.deepEqual(state.assets.find(a=>a.sourceId==="existing"),before.find(a=>a.sourceId==="existing"))
 await assert.rejects(m.reviewPreparationProposal("campaign","dm",result.id,["new"]),e=>e.code==="PROPOSAL_CLOSED")
})

test("partial approval publishes only selected spells and preserves all legacy spells and catalogue settings",async()=>{
 setup(false)
 const proposal=await submit([{id:"one",fields:fields()},{id:"two",fields:fields({name:"Cura de Cinzas",resolution:{roll:{type:"none"},damage:[{dice:{quantity:1,sides:"d8"},damageType:"healing"}]}})}])
 const reviewed=await m.reviewPreparationProposal("campaign","dm",proposal.id,["two"])
 assert.equal(reviewed.status,"PARTIAL")
 const catalogue=await m.searchPreparationCatalogue("campaign","dm","spell","",0)
 assert.equal(catalogue.entries.length,2)
 assert.ok(catalogue.entries.some(e=>e.id==="existing"))
 assert.ok(catalogue.entries.some(e=>e.name==="Cura de Cinzas"))
 assert.ok(!catalogue.entries.some(e=>e.name==="Maré de Cinzas"))
 const marker=state.assets.find(a=>a.type==="CREATION_STATE")
 assert.deepEqual(marker.data,{spells:true,creatureCompendium:true,diceRollingEnabled:false})
 assert.equal(state.revision,5)
})

test("rejecting a proposal creates no spells and leaves the compendium revision unchanged",async()=>{
 setup(false)
 const proposal=await submit(),before=copy(state.assets)
 const reviewed=await m.reviewPreparationProposal("campaign","dm",proposal.id,[])
 assert.equal(reviewed.status,"REJECTED")
 assert.deepEqual(state.assets,before)
 assert.deepEqual(reviewed.publishedEntries,[])
 assert.equal(state.revision,4)
})

test("stale revisions and failed writes roll back both publication and the review claim",async()=>{
 setup()
 const proposal=await submit()
 state.revision=5
 const before=copy(state)
 await assert.rejects(m.reviewPreparationProposal("campaign","dm",proposal.id,["new"]),e=>e.code==="CREATION_REVISION_CONFLICT")
 assert.deepEqual(state,before)
 state.revision=4;failSpellWrite=true
 const beforeWrite=copy(state)
 await assert.rejects(m.reviewPreparationProposal("campaign","dm",proposal.id,["new"]),/Write failed/)
 assert.deepEqual(state,beforeWrite)
})

test("malformed spells, duplicate IDs, oversized mechanics and unknown review selections cannot write",async()=>{
 setup()
 for(const changes of [[],[{id:"x",fields:[]}],[{id:"x",fields:fields({name:" "})}],[{id:"x",fields:fields({slotLevel:10})}],
  [{id:"x",fields:fields()},{id:"x",fields:fields()}],
  [{id:"x",fields:fields({resolution:{roll:{type:"attack"},instances:{base:101}}})}],
  [{id:"x",fields:fields({resolution:{roll:{type:"none"},damage:[{dice:{quantity:1001,sides:"d6"}}]}})}],
  [{id:"x",fields:fields({resolution:{roll:{type:"none"},damage:[{dice:{quantity:1,sides:"d6"},diceScaling:{type:"thresholds",source:"character-level",thresholds:[{level:5,amount:100000},{level:20,amount:-100000}]}}]}})}],
 ])await assert.rejects(submit(changes),e=>e.code==="INVALID_SPELL_PROPOSAL")
 await assert.rejects(submit(undefined,3),e=>e.code==="CREATION_REVISION_CONFLICT")
 assert.equal(state.proposals.length,0)
 const proposal=await submit(),before=copy(state)
 await assert.rejects(m.reviewPreparationProposal("campaign","dm",proposal.id,["unknown"]),e=>e.code==="INVALID_REVIEW")
 assert.deepEqual(state,before)
})

test("campaign access is checked at submission and again when publishing",async()=>{
 setup()
 preparationAllowed=false
 await assert.rejects(submit(),e=>e.code==="PREPARATION_ACCESS_DENIED")
 preparationAllowed=true
 const proposal=await submit(),before=copy(state)
 preparationAllowed=false
 await assert.rejects(m.reviewPreparationProposal("campaign","dm",proposal.id,["new"]),e=>e.code==="PREPARATION_ACCESS_DENIED")
 assert.deepEqual(state,before)
})

test("the shared JSON importer preserves attack and healing mechanics, defaults and protected identity",()=>{
 const spell=m.parseSpellJson(JSON.stringify(fields({resolution:{roll:{type:"attack"},damage:[{dice:{quantity:2,sides:"d8"},damageType:"healing",appliesOn:"always"}]}})),{index:"kept",homebrew:false,rebalanced:true})
 assert.equal(spell.index,"kept")
 assert.equal(spell.homebrew,false)
 assert.equal(spell.rebalanced,true)
 assert.equal(spell.rollMode[0],"attack")
 assert.equal(spell.resolution.damage[0].damageType,"healing")
 const minimal=m.parseSpellJson(JSON.stringify({name:"Luz Lunar",school:"evocation",slotLevel:0}),{index:"new",homebrew:true})
 assert.deepEqual(minimal.castingTime,{value:1,type:"action"})
 assert.deepEqual(minimal.effects,[])
 assert.equal(minimal.targeting.hasAttackRoll,false)
 assert.equal(m.newSpell().homebrew,true)
})

test("MCP editing keeps the spell index and unchanged mechanics while exposing before and after",async()=>{
 setup()
 const asset=state.assets.find(a=>a.sourceId==="existing")
 asset.data.appearance={icon:"moon",iconColor:"#ffffff"}
 asset.data.classes=["fighter","wizard"]
 asset.data.effects=[{id:"retained-effect",custom:true}]
 const before=copy(asset.data)
 const response=await rpc("tools/call",{name:"submit_spell_proposal",arguments:{title:"Editar magia",description:"Ajustar texto",baseRevision:4,changes:[{
  id:"edit",spellIndex:"existing",fields:{description:"Nova descrição",index:"different",homebrew:false,rebalanced:true},
 }]}})
 assert.equal(response.result.isError,false)
 const proposal=state.proposals[0],change=proposal.changes[0]
 assert.deepEqual(change.beforeSpell,before)
 assert.deepEqual(change.spell,{...before,description:"Nova descrição"})
 assert.deepEqual(asset.data,before,"no changes before approval")
 const reviewed=await m.reviewPreparationProposal("campaign","dm",proposal.id,["edit"])
 assert.equal(reviewed.publishedEntries[0].entryId,"existing")
 const saved=(await m.getPreparationCatalogueEntry("campaign","dm","spell","existing")).entry.details
 assert.deepEqual(saved,{...before,description:"Nova descrição"})
 assert.equal(state.assets.filter(a=>a.type==="SPELL").length,1,"edit does not create a second spell")
})

test("nested edits preserve omitted fields and synchronize attack/save previews with the new resolution",async()=>{
 setup()
 const before=copy(state.assets.find(a=>a.sourceId==="existing").data)
 const proposal=await submit([{id:"edit",spellIndex:"existing",fields:{
  castingTime:{type:"bonusAction"},range:{distance:30},
  resolution:{roll:{type:"attack"},damage:[{dice:{quantity:2,sides:"d8"},damageType:"cold"}]},
 }}])
 const spell=proposal.changes[0].spell
 assert.deepEqual(spell.castingTime,{value:1,type:"bonusAction",reactionWhen:undefined,special:undefined})
 assert.deepEqual(spell.range,{...before.range,distance:30})
 assert.equal(spell.targeting.hasAttackRoll,true)
 assert.equal(spell.targeting.hasSavingThrow,false)
 assert.equal(spell.targeting.savingThrowAttribute,undefined)
 assert.deepEqual(spell.rollMode,["attack"])
 assert.deepEqual(spell.damageDice,{quantity:2,sides:"d8"})
 assert.equal(spell.resolution.damage.length,1)
 assert.equal(spell.resolution.damage[0].damageType,"cold")
 await m.reviewPreparationProposal("campaign","dm",proposal.id,["edit"])
 assert.equal(state.assets.find(a=>a.sourceId==="existing").data.range.distance,30)
})

test("legacy spell edits keep original dice on text patches and migrate the edited index without duplicates",async()=>{
 setup(false)
 const legacy=state.legacy[0]
 delete legacy.resolution
 legacy.damageDice={quantity:4,sides:"d10"}
 const before=copy(legacy)
 const proposal=await submit([{id:"edit",spellIndex:"existing",fields:{name:"Magia renomeada"}}])
 assert.deepEqual(proposal.changes[0].spell,{...before,name:"Magia renomeada"})
 await m.reviewPreparationProposal("campaign","dm",proposal.id,["edit"])
 const spells=(await m.searchPreparationCatalogue("campaign","dm","spell","",0)).entries
 assert.deepEqual(spells,[{id:"existing",name:"Magia renomeada"}])
 assert.deepEqual(state.assets.find(a=>a.sourceId==="existing").data.damageDice,{quantity:4,sides:"d10"})
})

test("creation and editing can share a proposal and be independently approved or rejected",async()=>{
 setup()
 const before=copy(state.assets.find(a=>a.sourceId==="existing").data)
 const proposal=await submit([{id:"edit",spellIndex:"existing",fields:{description:"Changed"}},{id:"create",fields:fields()}])
 const reviewed=await m.reviewPreparationProposal("campaign","dm",proposal.id,["create"])
 assert.equal(reviewed.status,"PARTIAL")
 assert.deepEqual(state.assets.find(a=>a.sourceId==="existing").data,before)
 assert.equal(state.assets.filter(a=>a.type==="SPELL").length,2)
 assert.deepEqual(reviewed.publishedEntries.map(e=>e.changeId),["create"])
})

test("edits reject missing, foreign, duplicate or identity-only targets without submitting a proposal",async()=>{
 setup()
 for(const changes of [
  [{id:"edit",spellIndex:"not-in-this-campaign",fields:{description:"x"}}],
  [{id:"edit",spellIndex:123,fields:{description:"x"}}],
  [{id:"edit",spellIndex:"existing",fields:{}}],
  [{id:"edit",spellIndex:"existing",fields:{index:"changed",homebrew:false}}],
  [{id:"one",spellIndex:"existing",fields:{name:"One"}},{id:"two",spellIndex:"existing",fields:{name:"Two"}}],
 ])await assert.rejects(submit(changes),e=>e.code==="INVALID_SPELL_PROPOSAL")
 assert.equal(state.proposals.length,0)
})

test("failed or stale spell edits roll back the review and keep the original catalogue",async()=>{
 setup()
 const proposal=await submit([{id:"edit",spellIndex:"existing",fields:{description:"Changed"}}])
 failSpellWrite=true
 const before=copy(state)
 await assert.rejects(m.reviewPreparationProposal("campaign","dm",proposal.id,["edit"]),/Write failed/)
 assert.deepEqual(state,before)
 failSpellWrite=false;state.revision=5
 const changed=copy(state)
 await assert.rejects(m.reviewPreparationProposal("campaign","dm",proposal.id,["edit"]),e=>e.code==="CREATION_REVISION_CONFLICT")
 assert.deepEqual(state,changed)
})

test("edits to published official spells retain their ID and become campaign rebalances",async()=>{
 setup()
 const existing=state.assets.find(a=>a.sourceId==="existing").data
 existing.homebrew=false
 const proposal=await submit([{id:"edit",spellIndex:"existing",fields:{description:"Rebalanceada"}}])
 assert.equal(proposal.changes[0].spell.index,"existing")
 assert.equal(proposal.changes[0].spell.homebrew,false)
 assert.equal(proposal.changes[0].spell.rebalanced,true)
 assert.equal(proposal.changes[0].beforeSpell.rebalanced,undefined)
})
