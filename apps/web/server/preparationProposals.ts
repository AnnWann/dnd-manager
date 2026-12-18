import {prisma} from "./prisma.js"
import {ApiError} from "./api.js"
import {requirePreparationAccess,savePreparationInTransaction,validatePreparationCreatureLinks} from "./preparation.js"
import {parsePreparationInput,preparationTargets} from "../src/shared/campaign/preparation.js"
import {publishCreatureChanges} from "./preparationCreatureProposals.js"
import {publishSpellChanges} from "./preparationSpellProposals.js"
import {parseProposalChanges,type CreatureProposalChange,type SpellProposalChange,type ProposedChange} from "../src/shared/campaign/preparationProposals.js"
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
  await validatePreparationCreatureLinks(campaignId,userId,changedCreatureIds(prepared))
  return tx.campaignPreparationProposal.create({data:{campaignId,title:title.trim(),description,agentId:agent.id,agentName:agent.name,createdById:userId,changes:prepared}})
 })
}
export async function reviewPreparationProposal(campaignId:string,userId:string,id:string,approved:unknown){
 await requirePreparationAccess(campaignId,userId)
 if(!Array.isArray(approved)||!approved.every(x=>typeof x==="string")||new Set(approved).size!==approved.length)throw new ApiError(400,"INVALID_REVIEW","Seleção inválida.")
 return prisma.$transaction(async tx=>{
  const proposal=await tx.campaignPreparationProposal.findFirst({where:{id,campaignId,status:"PENDING"}})
  if(!proposal)throw new ApiError(409,"PROPOSAL_CLOSED","Proposta inexistente ou já revisada.")
  const creatureChanges=Array.isArray(proposal.changes)&&proposal.changes.length>0
    &&proposal.changes.every(change=>change&&typeof change==="object"&&"creature" in change)
    ?proposal.changes as unknown as CreatureProposalChange[]:undefined
  const spellChanges=Array.isArray(proposal.changes)&&proposal.changes.length>0
    &&proposal.changes.every(change=>change&&typeof change==="object"&&"spell" in change)
    ?proposal.changes as unknown as SpellProposalChange[]:undefined
  const changes=creatureChanges||spellChanges?[]:parseProposalChanges(proposal.changes)
  const total=creatureChanges??spellChanges??changes
  if(!changes||!total||approved.some(x=>!total.some(c=>c.id===x)))throw new ApiError(400,"INVALID_REVIEW","Alterações inválidas.")
  const accepted=changes.filter(c=>approved.includes(c.id))
  const linked=accepted.filter(change=>change.input.data.creatureId)
  if(linked.length){
   const previous=await tx.campaignPreparationEntry.findMany({
    where:{campaignId,id:{in:linked.flatMap(change=>change.entryId?[change.entryId]:[])}},
    select:{id:true,kind:true,title:true,body:true,data:true,archived:true},
   })
   const byId=new Map(previous.map(entry=>[entry.id,parsePreparationInput(entry)]))
   await validatePreparationCreatureLinks(campaignId,userId,changedCreatureIds(linked.map(change=>({
    ...change,before:change.entryId?byId.get(change.entryId)??undefined:undefined,
   }))))
  }
  const status=approved.length===0?"REJECTED":approved.length===total.length?"APPROVED":"PARTIAL"
  const claimed=await tx.campaignPreparationProposal.updateMany({where:{id,campaignId,status:"PENDING"},data:{status,reviewedAt:new Date(),reviewedById:userId,approvedChangeIds:approved}})
  if(!claimed.count)throw new ApiError(409,"PROPOSAL_CLOSED","Proposta já revisada.")
  const selectedCreatures=creatureChanges?.filter(change=>approved.includes(change.id))
  const selectedSpells=spellChanges?.filter(change=>approved.includes(change.id))
  if(selectedSpells?.length){
   const publishedEntries=await publishSpellChanges(tx,campaignId,userId,selectedSpells)
   return tx.campaignPreparationProposal.update({where:{id},data:{publishedEntries}})
  }
  if(selectedCreatures?.length){
   const publishedEntries=await publishCreatureChanges(tx,campaignId,userId,selectedCreatures)
   return tx.campaignPreparationProposal.update({where:{id},data:{publishedEntries}})
  }
  const publishedEntries=[]
  for(const change of accepted){
   const saved=await savePreparationInTransaction(tx,campaignId,userId,change.input,change.entryId,change.baseRevision)
   publishedEntries.push({changeId:change.id,entryId:saved.id,revision:saved.revision})
  }
  return tx.campaignPreparationProposal.update({where:{id},data:{publishedEntries}})
 },{timeout:30000})
}


function changedCreatureIds(changes:ProposedChange[]):string[]{
 return changes.flatMap(({input,before})=>{
  const id=input.data.creatureId
  return id&&id!==before?.data.creatureId?[id]:[]
 })
}
