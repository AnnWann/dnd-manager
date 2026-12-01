import {randomUUID} from "node:crypto"
import {prisma} from "./prisma.js"
import {ApiError} from "./api.js"
import {requirePreparationAccess,rollPreparationTable} from "./preparation.js"
import {parsePreparationInput} from "../src/shared/campaign/preparation.js"
import {applyRunOperation,parseRunOperation,type RunSnapshot,type RunProgress,type RunOperation} from "../src/shared/campaign/preparationRuns.js"
export async function listRuns(campaignId:string,userId:string,planId?:string){
 await requirePreparationAccess(campaignId,userId)
 return prisma.campaignPreparationRun.findMany({where:{campaignId,...(planId?{planId}:{})},orderBy:{createdAt:"desc"},take:100,select:{id:true,planId:true,planRevision:true,status:true,revision:true,createdAt:true,updatedAt:true,finishedAt:true}})
}
export async function getRun(campaignId:string,userId:string,id:string){
 await requirePreparationAccess(campaignId,userId)
 const run=await prisma.campaignPreparationRun.findFirst({where:{campaignId,id}})
 if(!run)throw new ApiError(404,"RUN_NOT_FOUND","Condução não encontrada.")
 return run
}
export async function createRun(campaignId:string,userId:string,planId:string){
 await requirePreparationAccess(campaignId,userId)
 const entry=await prisma.campaignPreparationEntry.findFirst({where:{campaignId,id:planId,kind:"session",archived:false}})
 const input=entry&&parsePreparationInput(entry)
 if(!entry||!input?.data.sessionPlan)throw new ApiError(400,"PLAN_REQUIRED","Roteiro indisponível.")
 const snapshot:RunSnapshot={title:input.title,plan:input.data.sessionPlan}
 const first=snapshot.plan.blocks[0]?.id
 const progress:RunProgress={statuses:Object.fromEntries(snapshot.plan.blocks.map(b=>[b.id,"pending"])),events:[],summary:"",...(first?{activeBlockId:first}:{})}
 return prisma.campaignPreparationRun.create({data:{campaignId,planId,planRevision:entry.revision,snapshot,progress,createdById:userId,updatedById:userId}})
}
export async function updateRun(campaignId:string,userId:string,id:string,revision:number,raw:unknown){
 const run=await getRun(campaignId,userId,id)
 if(run.status!=="ACTIVE"||run.revision!==revision)throw new ApiError(409,"RUN_CONFLICT","Condução encerrada ou modificada. Atualize antes de continuar.")
 const snapshot=run.snapshot as unknown as RunSnapshot
 const progress=run.progress as unknown as RunProgress
 let operation:RunOperation|null=parseRunOperation(raw)
 if(!operation&&raw&&typeof raw==="object"){
  const o=raw as Record<string,unknown>
  if(o.type==="rollTable"&&typeof o.tableId==="string"&&o.tableId.length<=100&&(o.blockId===undefined||typeof o.blockId==="string")){
   if(o.blockId&&!snapshot.plan.blocks.some(b=>b.id===o.blockId))throw new ApiError(400,"INVALID_BLOCK","Bloco inexistente.")
   operation={type:"table",tableId:o.tableId,result:await rollPreparationTable(campaignId,userId,o.tableId),...(typeof o.blockId==="string"?{blockId:o.blockId}:{})}
  }
 }
 if(!operation)throw new ApiError(400,"INVALID_OPERATION","Operação inválida.")
 let next:RunProgress
 try{next=applyRunOperation(snapshot,progress,operation,userId,new Date().toISOString(),randomUUID())}catch(e){throw new ApiError(400,"INVALID_PROGRESS",e instanceof Error?e.message:"Progresso inválido.")}
 const finished=operation.type==="finish"
 return prisma.$transaction(async tx=>{
  const claimed=await tx.campaignPreparationRun.updateMany({where:{campaignId,id,revision,status:"ACTIVE"},data:{progress:next,revision:{increment:1},updatedById:userId,...(finished?{status:"FINISHED",finishedAt:new Date()}:{})}})
  if(!claimed.count)throw new ApiError(409,"RUN_CONFLICT","Outra alteração foi registrada.")
  return tx.campaignPreparationRun.findUniqueOrThrow({where:{id}})
 })
}
