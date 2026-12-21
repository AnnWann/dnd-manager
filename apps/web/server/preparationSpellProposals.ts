import type {Prisma} from "../generated/prisma/client.js"
import {parseSpellJson} from "../src/models/magic/spells/spellJson.js"
import {evaluateSpellDamageDiceQuantity,evaluateSpellScaledNumber,getEffectiveSpellResolution} from "../src/models/magic/spells/spellResolution.js"
import type {Spell} from "../src/models/magic/spells/Spell.js"
import type {SpellProposalChange} from "../src/shared/campaign/preparationProposals.js"
import {readPublishedCreation} from "../api-handlers/campaigns/[campaignId]/_creation.js"
import {ApiError} from "./api.js"
import {accessCanManageCreationSection,getCampaignAccess} from "./campaign-capabilities.js"
import {requirePreparationAccess} from "./preparation.js"
import {prisma} from "./prisma.js"

async function requireSpellAccess(campaignId:string,userId:string){
 await requirePreparationAccess(campaignId,userId)
 const access=await getCampaignAccess(campaignId,userId)
 if(!access||!accessCanManageCreationSection(access,"magic")){
  throw new ApiError(403,"SPELL_ACCESS_DENIED","Sem permissão para gerenciar o compêndio de magias.")
 }
}

function record(value:unknown):Record<string,unknown>|undefined{
 return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined
}

function invalid(message="Proposta de magia inválida."):never{
 throw new ApiError(400,"INVALID_SPELL_PROPOSAL",message)
}

function conflict():never{
 throw new ApiError(409,"CREATION_REVISION_CONFLICT","O compêndio mudou. Consulte a nova revisão e envie outra proposta.")
}

/** Object patches preserve omitted nested fields; arrays replace the entire collection. */
function mergeFields(base:Record<string,unknown>,patch:Record<string,unknown>):Record<string,unknown>{
 return {...base,...Object.fromEntries(Object.entries(patch).map(([key,value])=>{
  const previous=record(base[key]),next=record(value)
  return [key,previous&&next?mergeFields(previous,next):value]
 }))}
}

function editedSpell(before:Spell,fields:Record<string,unknown>,normalized:Spell):Spell{
 const result={...before}
 const protectedKeys=new Set(["index","homebrew","rebalanced","damageDice","rollMode","appearance"])
 const keys=Object.keys(fields).filter(key=>Object.hasOwn(normalized,key)&&!protectedKeys.has(key))
 if(!keys.length)invalid("Informe ao menos um campo editável da magia.")
 for(const key of keys)Object.assign(result,{[key]:normalized[key as keyof Spell]})
 if(keys.includes("resolution")){
  result.rollMode=normalized.rollMode
  result.damageDice=normalized.damageDice
  result.targeting={...result.targeting,
   hasAttackRoll:normalized.targeting.hasAttackRoll,hasSavingThrow:normalized.targeting.hasSavingThrow,
   savingThrowAttribute:normalized.targeting.savingThrowAttribute,
  }
 }
 if(keys.includes("range")){
  result.targeting={...result.targeting,affectsArea:Boolean(result.range.area),
   areaShape:result.range.area?.shape,areaSize:result.range.area?.size,
  }
 }
 if(keys.includes("components"))result.material=normalized.material
 // Match the manual editor: official spell edits are campaign rebalances, not new homebrew IDs.
 if(!before.homebrew)result.rebalanced=true
 return result
}

export async function submitSpellProposal(
 campaignId:string,userId:string,agent:{id:string;name:string},
 title:unknown,description:unknown,baseRevision:unknown,raw:unknown,
){
 await requireSpellAccess(campaignId,userId)
 if(typeof title!=="string"||!title.trim()||title.length>200||typeof description!=="string"||description.length>10000
  ||!Number.isSafeInteger(baseRevision)||!Array.isArray(raw)||!raw.length||raw.length>30)invalid()
 if(JSON.stringify(raw).length>140000)invalid("A proposta de magias excede o limite de tamanho.")
 const targetIds=raw.flatMap(value=>{
  const target=record(value)?.spellIndex
  return typeof target==="string"?[target]:[]
 })
 const snapshot=await readPublishedCreation(campaignId,userId,{domain:"spell",ids:targetIds})
 if(snapshot.revision!==baseRevision)conflict()
 const existing=new Map(snapshot.data.spells.map(spell=>[spell.index,spell]))
 const ids=new Set<string>(),targets=new Set<string>()
 const changes:SpellProposalChange[]=raw.map(value=>{
  const change=record(value),fields=record(change?.fields)
  if(!change||typeof change.id!=="string"||!change.id.trim()||change.id.length>100||ids.has(change.id)||!fields)invalid()
  ids.add(change.id)
  const target=change.spellIndex
  if(target!==undefined&&(typeof target!=="string"||!existing.has(target)||targets.has(target)))invalid("A magia precisa existir no compêndio publicado e só pode ser editada uma vez por proposta.")
  const before=typeof target==="string"?existing.get(target):undefined
  if(before)targets.add(before.index)
  // A target is explicit; identity fields supplied inside fields never select or rename an ID.
  const identity=before??{index:`homebrew-campaign-${crypto.randomUUID()}`,homebrew:true}
  let spell:ReturnType<typeof parseSpellJson>
  try{
   const input=before?mergeFields({...before,resolution:getEffectiveSpellResolution(before)},fields):fields
   const normalized=parseSpellJson(JSON.stringify(input),identity)
   spell=before?editedSpell(before,fields,normalized):normalized
  }
  catch(error){return invalid(error instanceof Error?error.message:undefined)}
  if(spell.name.length>160)invalid("O nome da magia pode ter no máximo 160 caracteres.")
  const damage=spell.resolution?.damage??[]
  if(damage.length>30)invalid("A magia pode ter no máximo 30 componentes de dano ou cura.")
  const scalings=[spell.resolution?.instances?.scaling,...damage.map(part=>part.diceScaling)]
  if(scalings.some(scaling=>scaling?.type==="thresholds"&&scaling.thresholds.length>20))invalid("Escalonamento muito extenso.")
  for(let level=0;level<=20;level++){
   const context={castLevel:Math.min(level,9),characterLevel:level}
   if(evaluateSpellScaledNumber(spell.resolution?.instances,context)>100
    ||damage.some(part=>evaluateSpellDamageDiceQuantity(part,context)>1000))invalid("A magia excede o limite de instâncias ou dados.")
  }
  return {id:change.id,baseRevision:snapshot.revision,spell,...(before?{beforeSpell:before}:{})}
 })
 return prisma.campaignPreparationProposal.create({data:{
  campaignId,title:title.trim(),description,agentId:agent.id,agentName:agent.name,createdById:userId,
  changes:changes as unknown as Prisma.InputJsonValue,
 }})
}

export async function publishSpellChanges(
 tx:Prisma.TransactionClient,campaignId:string,userId:string,changes:SpellProposalChange[],
){
 await requireSpellAccess(campaignId,userId)
 const baseRevision=changes[0].baseRevision
 const snapshot=await readPublishedCreation(campaignId,userId,{domain:"spell"})
 if(snapshot.revision!==baseRevision||changes.some(change=>change.baseRevision!==baseRevision))conflict()
 const updated=await tx.campaign.updateMany({
  where:{id:campaignId,creationRevision:baseRevision},data:{creationRevision:{increment:1}},
 })
 if(updated.count!==1)conflict()
 const markerKey={campaignId,type:"CREATION_STATE",sourceId:"v1"}
 const marker=await tx.campaignHomebrewAsset.findUnique({where:{campaignId_type_sourceId:markerKey}})
 const previous=record(marker?.data)??{}
 // When migrating from approved legacy spell links, seed the catalogue before claiming it.
 if(previous.spells!==true){
  for(const spell of snapshot.data.spells){
   const key={campaignId,type:"SPELL",sourceId:spell.index}
   const asset={name:spell.name,data:spell as unknown as Prisma.InputJsonValue,addedById:userId}
   await tx.campaignHomebrewAsset.upsert({
    where:{campaignId_type_sourceId:key},
    create:{...key,...asset,id:crypto.randomUUID()},update:asset,
   })
  }
 }
 for(const {spell,beforeSpell} of changes){
  const key={campaignId,type:"SPELL",sourceId:spell.index}
  const asset={name:spell.name,data:spell as unknown as Prisma.InputJsonValue,addedById:userId}
  if(beforeSpell){
   const updated=await tx.campaignHomebrewAsset.updateMany({where:key,data:asset})
   if(updated.count!==1)conflict()
  }else await tx.campaignHomebrewAsset.create({data:{id:crypto.randomUUID(),...key,...asset}})
 }
 const data={...previous,spells:true} as Prisma.InputJsonValue
 await tx.campaignHomebrewAsset.upsert({
  where:{campaignId_type_sourceId:markerKey},
  create:{...markerKey,id:crypto.randomUUID(),name:"Creation State v1",data,addedById:userId},update:{data},
 })
 return changes.map(change=>({changeId:change.id,entryId:change.spell.index,revision:baseRevision+1}))
}
