import { prisma } from "./prisma.js"
import { ApiError } from "./api.js"
import { parsePreparationInput, preparationTargets } from "../src/shared/campaign/preparation.js"
export async function requirePreparationAccess(campaignId:string,userId:string){
 const campaign=await prisma.campaign.findUnique({where:{id:campaignId},select:{ownerId:true,members:{where:{userId,status:"ACTIVE",role:"MASTER"},select:{id:true}}}})
 if(!campaign||campaign.ownerId!==userId&&!campaign.members.length)throw new ApiError(403,"PREPARATION_ACCESS_DENIED","A preparação é exclusiva do mestre.")
}
export async function listPreparation(campaignId:string,userId:string){
 await requirePreparationAccess(campaignId,userId)
 return prisma.campaignPreparationEntry.findMany({where:{campaignId},orderBy:{updatedAt:"desc"},take:500})
}
export async function savePreparation(campaignId:string,userId:string,raw:unknown,id?:string,revision?:number){
 await requirePreparationAccess(campaignId,userId)
 const input=parsePreparationInput(raw)
 if(!input)throw new ApiError(400,"INVALID_PREPARATION","Conteúdo inválido.")
 return prisma.$transaction(async tx=>{
  const targets=preparationTargets(input.data)
  if(id&&targets.includes(id))throw new ApiError(400,"SELF_LINK","Um registro não pode referenciar a si mesmo.")
  if(targets.length){
   const count=await tx.campaignPreparationEntry.count({where:{campaignId,id:{in:targets}}})
   if(count!==targets.length)throw new ApiError(400,"INVALID_LINKS","Referências devem pertencer à campanha.")
  }
  if(id){
   if(!Number.isSafeInteger(revision)||!revision)throw new ApiError(400,"REVISION_REQUIRED","Informe a revisão.")
   const previous=await tx.campaignPreparationEntry.findFirst({where:{id,campaignId}})
   if(!previous)throw new ApiError(404,"NOT_FOUND","Registro não encontrado.")
   const result=await tx.campaignPreparationEntry.updateMany({where:{id,campaignId,revision},data:{...input,updatedById:userId,revision:{increment:1}}})
   if(!result.count)throw new ApiError(409,"REVISION_CONFLICT","O registro mudou. Recarregue antes de salvar.")
   const saved=await tx.campaignPreparationEntry.findUniqueOrThrow({where:{id}})
   await tx.campaignPreparationVersion.create({data:{entryId:id,revision:saved.revision,snapshot:input,actorId:userId}})
   return saved
  }
  const saved=await tx.campaignPreparationEntry.create({data:{...input,campaignId,createdById:userId,updatedById:userId}})
  await tx.campaignPreparationVersion.create({data:{entryId:saved.id,revision:saved.revision,snapshot:input,actorId:userId}})
  return saved
 })
}
export async function preparationHistory(campaignId:string,userId:string,id:string){
 await requirePreparationAccess(campaignId,userId)
 return prisma.campaignPreparationVersion.findMany({where:{entryId:id,entry:{campaignId}},orderBy:{revision:"desc"},take:100})
}
