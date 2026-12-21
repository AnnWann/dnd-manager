import {put} from "@vercel/blob"
import type {Prisma} from "../generated/prisma/client.js"
import {normalizeCompendiumCreature} from "../src/models/creatures/CompendiumCreature.js"
import type {CreatureProposalChange} from "../src/shared/campaign/preparationProposals.js"
import {readPublishedCreation} from "../api-handlers/campaigns/[campaignId]/_creation.js"
import {ApiError} from "./api.js"
import {accessCanManageCreationSection,getCampaignAccess} from "./campaign-capabilities.js"
import {requirePreparationAccess} from "./preparation.js"
import {prisma} from "./prisma.js"

async function requireCreatureAccess(campaignId:string,userId:string){
 await requirePreparationAccess(campaignId,userId)
 const access=await getCampaignAccess(campaignId,userId)
 if(!access||!accessCanManageCreationSection(access,"creatures")){
  throw new ApiError(403,"CREATURE_ACCESS_DENIED","Sem permissão para gerenciar o compêndio de criaturas.")
 }
}

function record(value:unknown):Record<string,unknown>|undefined{
 return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined
}

function invalid():never{
 throw new ApiError(400,"INVALID_CREATURE_PROPOSAL","Proposta de criatura inválida.")
}

function conflict():never{
 throw new ApiError(409,"CREATION_REVISION_CONFLICT","O compêndio mudou. Consulte a nova revisão e envie outra proposta.")
}

function imageUrl(value:unknown):string{
 if(typeof value!=="string"||value.length>2048)invalid()
 let url:URL
 try{url=new URL(value)}catch{return invalid()}
 if(url.protocol!=="https:"||url.username||url.password)invalid()
 return url.href
}

export async function submitCreatureProposal(
 campaignId:string,userId:string,agent:{id:string;name:string},
 title:unknown,description:unknown,baseRevision:unknown,raw:unknown,
){
 await requireCreatureAccess(campaignId,userId)
 if(typeof title!=="string"||!title.trim()||title.length>200||typeof description!=="string"||description.length>10000
  ||!Number.isSafeInteger(baseRevision)||!Array.isArray(raw)||!raw.length||raw.length>30)invalid()
 const targetIds=raw.flatMap(value=>{
  const target=record(value)?.creatureId
  return typeof target==="string"?[target]:[]
 })
 const snapshot=await readPublishedCreation(campaignId,userId,{domain:"creature",ids:targetIds})
 if(snapshot.revision!==baseRevision)conflict()
 const existing=new Map(snapshot.data.creatureCompendium.map(creature=>[creature.id,creature]))
 const ids=new Set<string>(),targets=new Set<string>()
 const changes:CreatureProposalChange[]=raw.map(value=>{
  const change=record(value)
  const patch=record(change?.fields)
  if(!change||typeof change.id!=="string"||!change.id.trim()||change.id.length>100||ids.has(change.id)
   ||!patch||(!Object.keys(patch).length&&change.imageUrl===undefined))return invalid()
  ids.add(change.id)
  const target=change.creatureId
  if(target!==undefined&&(typeof target!=="string"||!existing.has(target)||targets.has(target)))return invalid()
  const before=typeof target==="string"?existing.get(target):undefined
  const id=before?.id??crypto.randomUUID()
  targets.add(id)
  const fields={...patch}
  for(const key of ["id","createdAt","updatedAt","sheetImageUrl","imageUrl","creatureImageUrl","ownerUserId","controlKind"])delete fields[key]
  if(!Object.keys(fields).length&&change.imageUrl===undefined)return invalid()
  const portrait=change.imageUrl===undefined?before?.sheetImageUrl:imageUrl(change.imageUrl)
  const now=Date.now()
  const merged={...before,...fields,id,createdAt:before?.createdAt??now,updatedAt:now,sheetImageUrl:portrait}
  if(typeof merged.name!=="string"||!merged.name.trim()||merged.name.length>200)return invalid()
  const creature=before&&Object.keys(fields).length===0?{...before,sheetImageUrl:portrait,updatedAt:now}:
   normalizeCompendiumCreature(merged)
  return {id:change.id,baseRevision:snapshot.revision,creature,...(before?{beforeCreature:before}:{})}
 })
 return prisma.campaignPreparationProposal.create({data:{
  campaignId,title:title.trim(),description,agentId:agent.id,agentName:agent.name,createdById:userId,
  changes:changes as unknown as Prisma.InputJsonValue,
 }})
}

export async function publishCreatureChanges(
 tx:Prisma.TransactionClient,campaignId:string,userId:string,changes:CreatureProposalChange[],
){
 await requireCreatureAccess(campaignId,userId)
 const baseRevision=changes[0].baseRevision
 const updated=await tx.campaign.updateMany({
  where:{id:campaignId,creationRevision:baseRevision},
  data:{creationRevision:{increment:1}},
 })
 if(updated.count!==1)conflict()
 const markerKey={campaignId,type:"CREATION_STATE",sourceId:"v1"}
 const marker=await tx.campaignHomebrewAsset.findUnique({where:{campaignId_type_sourceId:markerKey}})
 const data={...record(marker?.data),creatureCompendium:true}
 await tx.campaignHomebrewAsset.upsert({
  where:{campaignId_type_sourceId:markerKey},
  create:{...markerKey,id:crypto.randomUUID(),name:"Creation State v1",data:data as Prisma.InputJsonValue,addedById:userId},
  update:{data:data as Prisma.InputJsonValue},
 })
 for(const {creature,beforeCreature} of changes){
  const key={campaignId,type:"CREATURE",sourceId:creature.id}
  const asset={name:creature.name,data:creature as unknown as Prisma.InputJsonValue,addedById:userId}
  if(beforeCreature){
   const updated=await tx.campaignHomebrewAsset.updateMany({where:key,data:asset})
   if(updated.count!==1)conflict()
  }else await tx.campaignHomebrewAsset.create({data:{...key,...asset,id:crypto.randomUUID()}})
 }
 return changes.map(change=>({changeId:change.id,entryId:change.creature.id,revision:baseRevision+1}))
}

const imageFormats=[
 {extension:"png",type:"image/png",matches:(b:Buffer)=>b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))},
 {extension:"jpg",type:"image/jpeg",matches:(b:Buffer)=>b.subarray(0,3).equals(Buffer.from([255,216,255]))},
 {extension:"webp",type:"image/webp",matches:(b:Buffer)=>b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP"},
]

const inlineImageLimit=2*1024*1024
const remoteImageLimit=10*1024*1024

async function readCreatureImage(source:unknown):Promise<Buffer>{
 const url=new URL(imageUrl(source))
 // The Drive connector returns this signed file gateway URL for raw file reads.
 if(!/^sdmntpr[a-z0-9]+\.oaiusercontent\.com$/.test(url.hostname)||url.port
  ||!/^\/files\/[a-f0-9-]{36}\/raw$/.test(url.pathname)||!url.searchParams.has("sig"))invalid()
 const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(15000)})
 if(!response.ok||!response.body)throw new ApiError(400,"CREATURE_IMAGE_UNAVAILABLE","Não foi possível ler a imagem. Obtenha um novo link de download.")
 const reader=response.body.getReader()
 const chunks:Uint8Array[]=[]
 let size=0
 try{
  while(true){
   const {done,value}=await reader.read()
   if(done)break
   size+=value.byteLength
   if(size>remoteImageLimit)throw new ApiError(413,"CREATURE_IMAGE_TOO_LARGE","A imagem excede 10 MiB.")
   chunks.push(value)
  }
 }finally{
  await reader.cancel().catch(()=>undefined)
 }
 return Buffer.concat(chunks,size)
}

export async function uploadCreatureImage(campaignId:string,userId:string,filename:unknown,base64:unknown,sourceUrl:unknown){
 await requireCreatureAccess(campaignId,userId)
 if(typeof filename!=="string"||!filename.trim()||filename.length>180
  ||(base64===undefined)===(sourceUrl===undefined))invalid()
 let bytes:Buffer
 if(sourceUrl!==undefined){
  bytes=await readCreatureImage(sourceUrl)
 }else{
  if(typeof base64!=="string"||base64.length>Math.ceil(inlineImageLimit/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))invalid()
  bytes=Buffer.from(base64,"base64")
  if(bytes.length>inlineImageLimit||bytes.toString("base64")!==base64)invalid()
 }
 const format=imageFormats.find(value=>value.matches(bytes))
 if(!format)throw new ApiError(400,"INVALID_CREATURE_IMAGE","Envie uma imagem PNG, JPEG ou WebP.")
 const basename=filename.replace(/\.[^.]*$/,"").replace(/[^\w-]/g,"_")||"criatura"
 const blob=await put(`character-images/${crypto.randomUUID()}-${basename}.${format.extension}`,bytes,{
  access:"public",contentType:format.type,
 })
 return {url:blob.url}
}
