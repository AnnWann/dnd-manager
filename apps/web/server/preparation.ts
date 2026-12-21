import {worldNeighbors} from "../src/shared/campaign/preparationWorld.js"
import type { Prisma } from "../generated/prisma/client.js"
import { prisma } from "./prisma.js"
import { ApiError } from "./api.js"
import { readPublishedCreation } from "../api-handlers/campaigns/[campaignId]/_creation.js"
import { randomInt } from "node:crypto"
import { parsePreparationInput, preparationTargets, selectTableRow, type TableRollResult } from "../src/shared/campaign/preparation.js"
export async function requirePreparationAccess(campaignId:string,userId:string){
 const campaign=await prisma.campaign.findUnique({where:{id:campaignId},select:{ownerId:true,members:{where:{userId,status:"ACTIVE",role:"MASTER"},select:{id:true}}}})
 if(!campaign||campaign.ownerId!==userId&&!campaign.members.length)throw new ApiError(403,"PREPARATION_ACCESS_DENIED","A preparação é exclusiva do mestre.")
}
export async function listPreparation(campaignId:string,userId:string){
 await requirePreparationAccess(campaignId,userId)
 return prisma.campaignPreparationEntry.findMany({where:{campaignId},orderBy:{updatedAt:"desc"},take:500})
}
export async function libraryPage(campaignId:string,userId:string,after:string|null){
 await requirePreparationAccess(campaignId,userId)
 const size=150
 const rows=await prisma.campaignPreparationEntry.findMany({
   where:{campaignId,...(after?{id:{gt:after}}:{})},orderBy:{id:"asc"},take:size+1,
 })
 const entries=rows.slice(0,size)
 return {entries,next:rows.length>size?entries[size-1].id:null}
}
export async function savePreparation(campaignId:string,userId:string,raw:unknown,id?:string,revision?:number){
 await requirePreparationAccess(campaignId,userId)
 const input=parsePreparationInput(raw)
 if(!input)throw new ApiError(400,"INVALID_PREPARATION","Conteúdo inválido.")
 if(input.data.creatureId){
  const previous=id?await prisma.campaignPreparationEntry.findFirst({where:{id,campaignId,revision}}):null
  if(parsePreparationInput(previous)?.data.creatureId!==input.data.creatureId){
   await validatePreparationCreatureLinks(campaignId,userId,[input.data.creatureId])
  }
 }
 return prisma.$transaction(tx=>savePreparationInTransaction(tx,campaignId,userId,input,id,revision))
}
export async function createRelatedPreparation(campaignId:string,userId:string,body:Record<string,unknown>){
 await requirePreparationAccess(campaignId,userId)
 const {sourceId,revision,label,title,kind}=body
 if(typeof sourceId!=="string"||typeof revision!=="number"||typeof label!=="string"||!label.trim()||label.length>120)
   throw new ApiError(400,"INVALID_RELATION","Informe o registro e a relação.")
 const input=parsePreparationInput({kind,title,body:"",archived:false,data:{tags:[],links:[]}})
 if(!input)throw new ApiError(400,"INVALID_PREPARATION","Registro inválido.")
 return prisma.$transaction(async tx=>{
   const previous=await tx.campaignPreparationEntry.findFirst({where:{campaignId,id:sourceId,archived:false,revision}})
   const source=previous&&parsePreparationInput(previous)
   if(!source)throw new ApiError(409,"REVISION_CONFLICT","Atualize o registro de origem antes de continuar.")
   const relations=source.data.relations??[]
   if(relations.length>=100)throw new ApiError(400,"RELATION_LIMIT","Limite de relações atingido.")
   const entry=await savePreparationInTransaction(tx,campaignId,userId,input)
   source.data.relations=[...relations,{targetId:entry.id,label:label.trim(),notes:""}]
   const updated=await savePreparationInTransaction(tx,campaignId,userId,source,sourceId,revision)
   return {entry,source:updated}
 })
}
function locationParent(data:Prisma.JsonValue):string|undefined{
 return data&&typeof data==="object"&&!Array.isArray(data)&&typeof data.parentLocationId==="string"?data.parentLocationId:undefined
}
/** Caller must authorize the campaign before opening the transaction. */
export async function savePreparationInTransaction(tx:Prisma.TransactionClient,campaignId:string,userId:string,input:NonNullable<ReturnType<typeof parsePreparationInput>>,id?:string,revision?:number){
  // Serialize hierarchy edits so concurrent reparenting cannot create a cycle.
  if(id||input.data.parentLocationId){
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"preparation-locations:"+campaignId}))`
  }
  const parentId=input.data.parentLocationId
  if(parentId){
   const locations=await tx.campaignPreparationEntry.findMany({where:{campaignId,kind:"location"},select:{id:true,data:true}})
   const byId=new Map(locations.map(location=>[location.id,location]))
   const seen=new Set(id?[id]:[])
   let ancestor:string|undefined=parentId
   while(ancestor){
    if(seen.has(ancestor))throw new ApiError(400,"LOCATION_CYCLE","Um local não pode ficar dentro de si mesmo ou de um sublocal.")
    const location=byId.get(ancestor)
    if(!location)throw new ApiError(400,"INVALID_LOCATION_PARENT","Selecione um local da mesma campanha.")
    seen.add(ancestor)
    ancestor=locationParent(location.data)
   }
  }
  const targets=preparationTargets(input.data)
  if(id&&targets.includes(id))throw new ApiError(400,"SELF_LINK","Um registro não pode referenciar a si mesmo.")
  if(targets.length){
   const count=await tx.campaignPreparationEntry.count({where:{campaignId,id:{in:targets}}})
   if(count!==targets.length)throw new ApiError(400,"INVALID_LINKS","Referências devem pertencer à campanha.")
  }
  if(input.data.dungeon?.rooms.length){
   const roomIds=input.data.dungeon.rooms.map(r=>r.roomId)
   const count=await tx.campaignPreparationEntry.count({where:{campaignId,id:{in:roomIds},kind:"room"}})
   if(count!==roomIds.length)throw new ApiError(400,"INVALID_DUNGEON_ROOMS","A dungeon deve referenciar registros de sala da campanha.")
  }
  for(const row of input.data.table?.rows??[]){
   if(row.rollReference){
    const target=await tx.campaignPreparationEntry.findFirst({where:{id:row.referenceId,campaignId,kind:"table",archived:false},select:{id:true}})
    if(!target)throw new ApiError(400,"INVALID_NESTED_TABLE","A rolagem aninhada exige uma tabela ativa da campanha.")
   }
  }
  if(id){
   if(!Number.isSafeInteger(revision)||!revision)throw new ApiError(400,"REVISION_REQUIRED","Informe a revisão.")
   const previous=await tx.campaignPreparationEntry.findFirst({where:{id,campaignId}})
   if(!previous)throw new ApiError(404,"NOT_FOUND","Registro não encontrado.")
   if(previous.kind==="location"&&input.kind!=="location"){
    const child=await tx.campaignPreparationEntry.findFirst({where:{campaignId,kind:"location",data:{path:["parentLocationId"],equals:id}},select:{id:true}})
    if(child)throw new ApiError(400,"LOCATION_HAS_CHILDREN","Mova os sublocais antes de alterar o tipo deste registro.")
   }
   const result=await tx.campaignPreparationEntry.updateMany({where:{id,campaignId,revision},data:{...input,updatedById:userId,revision:{increment:1}}})
   if(!result.count)throw new ApiError(409,"REVISION_CONFLICT","O registro mudou. Recarregue antes de salvar.")
   const saved=await tx.campaignPreparationEntry.findUniqueOrThrow({where:{id}})
   await tx.campaignPreparationVersion.create({data:{entryId:id,revision:saved.revision,snapshot:input,actorId:userId}})
   return saved
  }
  const saved=await tx.campaignPreparationEntry.create({data:{...input,campaignId,createdById:userId,updatedById:userId}})
  await tx.campaignPreparationVersion.create({data:{entryId:saved.id,revision:saved.revision,snapshot:input,actorId:userId}})
  return saved
}
export async function setPreparationArchived(campaignId:string,userId:string,id:string,revision:number,archived:boolean){
 await requirePreparationAccess(campaignId,userId)
 if(!Number.isSafeInteger(revision)||revision<1)throw new ApiError(400,"REVISION_REQUIRED","Informe a revisão.")
 return prisma.$transaction(async tx=>{
   const current=await tx.campaignPreparationEntry.findFirst({where:{id,campaignId}})
   if(!current)throw new ApiError(404,"NOT_FOUND","Registro não encontrado.")
   if(current.revision!==revision)throw new ApiError(409,"REVISION_CONFLICT","O registro mudou. Recarregue antes de arquivar ou restaurar.")
   if(current.archived===archived)return current

   const updated=await tx.campaignPreparationEntry.updateMany({
     where:{id,campaignId,revision},
     data:{archived,updatedById:userId,revision:{increment:1}},
   })
   if(!updated.count)throw new ApiError(409,"REVISION_CONFLICT","O registro mudou. Recarregue antes de arquivar ou restaurar.")
   const saved=await tx.campaignPreparationEntry.findUniqueOrThrow({where:{id}})
   const {kind,title,body,data}=saved
   await tx.campaignPreparationVersion.create({
     data:{entryId:id,revision:saved.revision,actorId:userId,snapshot:{kind,title,body,data,archived}},
   })
   return saved
 })
}
export async function preparationHistory(campaignId:string,userId:string,id:string){
 await requirePreparationAccess(campaignId,userId)
 return prisma.campaignPreparationVersion.findMany({where:{entryId:id,entry:{campaignId}},orderBy:{revision:"desc"},take:100})
}

export async function rollPreparationTable(campaignId:string,userId:string,id:string,fromRowId?:string):Promise<TableRollResult>{
 await requirePreparationAccess(campaignId,userId)
 return rollPreparationTableInTransaction(prisma,campaignId,id,undefined,fromRowId)
}

export async function rollPreparationTableInTransaction(tx:Prisma.TransactionClient,campaignId:string,id:string,eligible?:Set<string>,fromRowId?:string):Promise<TableRollResult>{
 async function roll(tableId:string,visited:Set<string>):Promise<TableRollResult>{
  if(visited.has(tableId)||visited.size>=8)throw new ApiError(400,"TABLE_RECURSION","Ciclo de tabelas ou limite de oito níveis atingido.")
  const entry=await prisma.campaignPreparationEntry.findFirst({where:{id:tableId,campaignId,kind:"table",archived:false}})
  const table=entry&&parsePreparationInput(entry)?.data.table
  if(!entry||!table)throw new ApiError(404,"TABLE_NOT_FOUND","Tabela indisponível ou sem resultados configurados.")
  let allowed=visited.size===0?eligible:undefined
  if(visited.size===0&&fromRowId&&table.format==="hive"){
   if(!table.rows.some(row=>row.id===fromRowId))throw new ApiError(400,"INVALID_HIVE_CELL","Hexágono indisponível.")
   allowed=new Set(worldNeighbors(table,table.cells??[],{result:{rowId:fromRowId,title:""}}).map(row=>row.id))
  }
  const options=allowed?{rows:table.rows.filter(row=>allowed.has(row.id))}:table
  const totalWeight=options.rows.reduce((sum,row)=>sum+row.weight,0)
  if(!totalWeight)throw new ApiError(400,"INVALID_TABLE","Nenhum resultado disponível para a transição.")
  const value=randomInt(1,totalWeight+1)
  const row=selectTableRow(options,value)
  if(!row)throw new ApiError(400,"INVALID_TABLE","Resultado inválido.")
  const result:TableRollResult={tableId,tableTitle:entry.title,rowId:row.id,roll:value,totalWeight,title:row.title,body:row.body}
  if(row.referenceId){
   const target=await tx.campaignPreparationEntry.findFirst({where:{id:row.referenceId,campaignId,archived:false},select:{id:true,title:true}})
   if(!target)throw new ApiError(404,"TABLE_REFERENCE_MISSING","O resultado referencia um registro indisponível.")
   result.referenceId=target.id;result.referenceTitle=target.title
   if(row.rollReference)result.nested=await roll(target.id,new Set([...visited,tableId]))
  }
  return result
 }
 return roll(id,new Set())
}

export async function validatePreparationCreatureLinks(campaignId:string,userId:string,ids:string[]){
 if(!ids.length)return
 const {data}=await readPublishedCreation(campaignId,userId)
 const publishedIds=new Set(data.creatureCompendium.map(creature=>creature.id))
 if(ids.some(id=>!publishedIds.has(id)))throw new ApiError(400,"INVALID_NPC_CREATURE","Selecione uma ficha do compêndio publicado desta campanha.")
}
