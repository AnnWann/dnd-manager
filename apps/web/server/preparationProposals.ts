import {prisma} from "./prisma.js"
import {ApiError} from "./api.js"
import {requirePreparationAccess,savePreparationInTransaction} from "./preparation.js"
import {parsePreparationInput,preparationTargets} from "../src/shared/campaign/preparation.js"
import {parseProposalChanges,type ProposedChange} from "../src/shared/campaign/preparationProposals.js"
export async function listPreparationProposals(campaignId:string,userId:string,agentId?:string){
 await requirePreparationAccess(campaignId,userId)
 return prisma.campaignPreparationProposal.findMany({where:{campaignId,...(agentId?{agentId}:{})},orderBy:{createdAt:"desc"},take:100})
}
export async function submitPreparationProposal(campaignId:string,userId:string,agent:{id:string;name:string},title:unknown,description:unknown,raw:unknown){
 await requirePreparationAccess(campaignId,userId)
 const changes=parseProposalChanges(raw)
 if(typeof title!=="string"||!title.trim()||title.length>200||typeof description!=="string"||description.length>10000||!changes)throw new ApiError(400,"INVALID_PROPOSAL","Proposta inválida.")
 return prisma.$transaction(async tx=>{
  const prepared:ProposedChange[]=[]
  for(const change of changes){
   const targets=preparationTargets(change.input.data)
   if(change.entryId&&targets.includes(change.entryId))throw new ApiError(400,"SELF_LINK","Referência circular ao próprio registro.")
   if(targets.length&&await tx.campaignPreparationEntry.count({where:{campaignId,id:{in:targets}}})!==targets.length)throw new ApiError(400,"INVALID_LINKS","Referências devem pertencer à campanha.")
   if(change.entryId){
    const previous=await tx.campaignPreparationEntry.findFirst({where:{campaignId,id:change.entryId,revision:change.baseRevision}})
    const before=previous&&parsePreparationInput(previous)
    if(!before)throw new ApiError(409,"REVISION_CONFLICT","Registro ausente ou revisão desatualizada.")
    prepared.push({...change,before})
   }else prepared.push(change)
  }
  return tx.campaignPreparationProposal.create({data:{campaignId,title:title.trim(),description,agentId:agent.id,agentName:agent.name,createdById:userId,changes:prepared}})
 })
}
export async function reviewPreparationProposal(campaignId:string,userId:string,id:string,approved:unknown){
 await requirePreparationAccess(campaignId,userId)
 if(!Array.isArray(approved)||!approved.every(x=>typeof x==="string")||new Set(approved).size!==approved.length)throw new ApiError(400,"INVALID_REVIEW","Seleção inválida.")
 return prisma.$transaction(async tx=>{
  const proposal=await tx.campaignPreparationProposal.findFirst({where:{id,campaignId,status:"PENDING"}})
  if(!proposal)throw new ApiError(409,"PROPOSAL_CLOSED","Proposta inexistente ou já revisada.")
  const changes=parseProposalChanges(proposal.changes)
  if(!changes||approved.some(x=>!changes.some(c=>c.id===x)))throw new ApiError(400,"INVALID_REVIEW","Alterações inválidas.")
  const status=approved.length===0?"REJECTED":approved.length===changes.length?"APPROVED":"PARTIAL"
  const claimed=await tx.campaignPreparationProposal.updateMany({where:{id,campaignId,status:"PENDING"},data:{status,reviewedAt:new Date(),reviewedById:userId,approvedChangeIds:approved}})
  if(!claimed.count)throw new ApiError(409,"PROPOSAL_CLOSED","Proposta já revisada.")
  const publishedEntries=[]
  for(const change of changes.filter(c=>approved.includes(c.id))){
   const saved=await savePreparationInTransaction(tx,campaignId,userId,change.input,change.entryId,change.baseRevision)
   publishedEntries.push({changeId:change.id,entryId:saved.id,revision:saved.revision})
  }
  return tx.campaignPreparationProposal.update({where:{id},data:{publishedEntries}})
 },{timeout:30000})
}
