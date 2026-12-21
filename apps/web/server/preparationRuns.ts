import {advanceWorldTime} from "./preparationWorld.js"
import {ROOM_STATES,PASSAGE_STATES,roomStateLabels,passageStateLabels,type RoomState,type PassageState} from "../src/shared/campaign/preparationDungeon.js"
import {advanceCalendar,formatCalendarDate} from "../src/shared/campaign/preparationCalendar.js"
import {randomUUID} from "node:crypto"
import {prisma} from "./prisma.js"
import {ApiError} from "./api.js"
import {requirePreparationAccess,rollPreparationTable,savePreparationInTransaction} from "./preparation.js"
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
export async function createRun(campaignId:string,userId:string,planId:string|null){
 await requirePreparationAccess(campaignId,userId)
 if(planId===null){
   const snapshot:RunSnapshot={title:"Sessão dinâmica",plan:{summary:"",blocks:[]}}
   const progress:RunProgress={statuses:{},events:[],summary:"",board:[]}
   return prisma.campaignPreparationRun.create({data:{campaignId,planId:null,planRevision:0,snapshot,progress,createdById:userId,updatedById:userId}})
 }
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
 if(raw&&typeof raw==="object"){
  const o=raw as Record<string,unknown>
  if(o.type==="dungeonProgress"){
   if(typeof o.entryId!=="string"||typeof o.entryRevision!=="number"||!Number.isSafeInteger(o.entryRevision)||typeof o.targetId!=="string"||(o.blockId!==undefined&&typeof o.blockId!=="string"))throw new ApiError(400,"INVALID_DUNGEON","Alteração de exploração inválida.")
   const entryId=o.entryId,entryRevision=o.entryRevision,targetId=o.targetId,blockId=typeof o.blockId==="string"?o.blockId:undefined
   return prisma.$transaction(async tx=>{
    const entry=await tx.campaignPreparationEntry.findFirst({where:{campaignId,id:entryId,kind:"dungeon",archived:false,revision:entryRevision}})
    const input=entry&&parsePreparationInput(entry)
    if(!input?.data.dungeon)throw new ApiError(409,"DUNGEON_CONFLICT","Dungeon indisponível ou modificada.")
    const dungeon=input.data.dungeon,room=dungeon.rooms.find(r=>r.roomId===targetId),passage=dungeon.passages.find(p=>p.id===targetId)
    let text:string
    if(room&&(o.action==="visit"||ROOM_STATES.includes(o.state as RoomState))){
     const source=await tx.campaignPreparationEntry.findFirst({where:{campaignId,id:room.roomId,kind:"room",archived:false},select:{title:true}})
     if(!source)throw new ApiError(404,"ROOM_NOT_FOUND","Sala indisponível.")
     if(o.action==="visit"){dungeon.currentRoomId=room.roomId;if(room.state==="unexplored")room.state="visited";text=input.title+" · grupo em "+source.title}
     else{room.state=o.state as RoomState;text=input.title+" · "+source.title+": "+roomStateLabels[room.state]}
    }else if(passage&&PASSAGE_STATES.includes(o.state as PassageState)){
     passage.state=o.state as PassageState
     const endpoints=await tx.campaignPreparationEntry.findMany({where:{campaignId,id:{in:[passage.from,passage.to]}},select:{id:true,title:true}})
     text=input.title+" · passagem "+(endpoints.find(e=>e.id===passage.from)?.title??passage.from)+" ↔ "+(endpoints.find(e=>e.id===passage.to)?.title??passage.to)+": "+passageStateLabels[passage.state]
    }else throw new ApiError(400,"INVALID_DUNGEON","Sala ou passagem inválida.")
    let next:RunProgress
    try{next=applyRunOperation(snapshot,progress,{type:"dungeon",text,...(blockId?{blockId}:{})},userId,new Date().toISOString(),randomUUID())}catch{throw new ApiError(400,"INVALID_PROGRESS","Não foi possível registrar a exploração.")}
    const claimed=await tx.campaignPreparationRun.updateMany({where:{campaignId,id,revision,status:"ACTIVE"},data:{progress:next,revision:{increment:1},updatedById:userId}})
    if(!claimed.count)throw new ApiError(409,"RUN_CONFLICT","Outra alteração foi registrada.")
    await savePreparationInTransaction(tx,campaignId,userId,input,entryId,entryRevision)
    return tx.campaignPreparationRun.findUniqueOrThrow({where:{id}})
   })
  }
  if(o.type==="calendarProgress"){
   if(typeof o.entryId!=="string"||typeof o.entryRevision!=="number"||!Number.isSafeInteger(o.entryRevision)||(o.blockId!==undefined&&typeof o.blockId!=="string"))throw new ApiError(400,"INVALID_CALENDAR","Alteração de calendário inválida.")
   const entryId=o.entryId,entryRevision=o.entryRevision,blockId=typeof o.blockId==="string"?o.blockId:undefined
   return prisma.$transaction(async tx=>{
    const entry=await tx.campaignPreparationEntry.findFirst({where:{campaignId,id:entryId,kind:"calendar",archived:false,revision:entryRevision}})
    const input=entry&&parsePreparationInput(entry)
    if(!input?.data.calendar)throw new ApiError(409,"CALENDAR_CONFLICT","Calendário indisponível ou modificado.")
    const calendar=input.data.calendar
    let crossed: ReturnType<typeof advanceCalendar>["crossed"]=[]
    let text:string
    if(typeof o.minutes==="number"){
     try{const advanced=advanceCalendar(calendar,o.minutes);input.data.calendar=advanced.calendar;crossed=advanced.crossed;text=input.title+" · "+formatCalendarDate(calendar)+" → "+formatCalendarDate(advanced.calendar);if(advanced.crossed.length)text+="\nEventos que chegaram ao horário: "+advanced.crossed.map(e=>e.title).join("; ")}catch{throw new ApiError(400,"INVALID_TIME","Avanço inválido.")}
    }else if(typeof o.eventId==="string"&&(o.status==="scheduled"||o.status==="resolved"||o.status==="cancelled")){
     const event=calendar.events.find(e=>e.id===o.eventId)
     if(!event)throw new ApiError(404,"EVENT_NOT_FOUND","Evento não encontrado.")
     event.status=o.status;text=input.title+" · "+event.title+": "+({scheduled:"Agendado",resolved:"Resolvido",cancelled:"Cancelado"}[o.status])
    }else throw new ApiError(400,"INVALID_CALENDAR","Operação inválida.")
    await savePreparationInTransaction(tx,campaignId,userId,input,entryId,entryRevision)
    if(typeof o.minutes==="number"){
     const rolls=await advanceWorldTime(tx,campaignId,entryId,calendar.currentMinute,input.data.calendar!.currentMinute,crossed)
     if(rolls.length)text+="\nCondições: "+rolls.map(value=>value.label+" → "+value.result.title).join("; ")
    }
    let next:RunProgress
    try{next=applyRunOperation(snapshot,progress,{type:"calendar",text,...(blockId?{blockId}:{})},userId,new Date().toISOString(),randomUUID())}catch{throw new ApiError(400,"INVALID_PROGRESS","Não foi possível registrar o acontecimento.")}
    const claimed=await tx.campaignPreparationRun.updateMany({where:{campaignId,id,revision,status:"ACTIVE"},data:{progress:next,revision:{increment:1},updatedById:userId}})
    if(!claimed.count)throw new ApiError(409,"RUN_CONFLICT","Outra alteração foi registrada.")
    return tx.campaignPreparationRun.findUniqueOrThrow({where:{id}})
   })
  }
  if(o.type==="plotProgress"){
   if(typeof o.entryId!=="string"||typeof o.entryRevision!=="number"||!Number.isSafeInteger(o.entryRevision)||typeof o.targetId!=="string"||(o.blockId!==undefined&&typeof o.blockId!=="string"))throw new ApiError(400,"INVALID_PLOT","Alteração de trama inválida.")
   const entryId=o.entryId,entryRevision=o.entryRevision,targetId=o.targetId
   const blockId=typeof o.blockId==="string"?o.blockId:undefined
   return prisma.$transaction(async tx=>{
    const entry=await tx.campaignPreparationEntry.findFirst({where:{campaignId,id:entryId,kind:"plot",archived:false,revision:entryRevision}})
    const input=entry&&parsePreparationInput(entry)
    if(!input?.data.plot)throw new ApiError(409,"PLOT_CONFLICT","Trama indisponível ou modificada.")
    const plot=input.data.plot
    let text=""
    const clock=plot.clocks.find(c=>c.id===targetId)
    const objective=plot.objectives.find(c=>c.id===targetId)
    if(clock&&(o.delta===1||o.delta===-1)){
     const before=clock.filled;clock.filled=Math.max(0,Math.min(clock.segments,before+o.delta))
     if(clock.filled===before)throw new ApiError(400,"CLOCK_BOUNDARY","Relógio já está no limite.")
     text=input.title+" · "+clock.title+": "+before+" → "+clock.filled+"/"+clock.segments
     if(clock.filled===clock.segments)text+="\nConsequência prevista: "+clock.consequence
    }else if(objective&&(o.status==="pending"||o.status==="achieved"||o.status==="failed")){
     objective.status=o.status;text=input.title+" · "+objective.title+": "+o.status
     if(o.status==="achieved")text+="\nConsequência prevista: "+objective.consequence
    }else throw new ApiError(400,"INVALID_PLOT","Objetivo ou relógio inválido.")
    let next:RunProgress
    try{next=applyRunOperation(snapshot,progress,{type:"plot",text,...(blockId?{blockId}:{})},userId,new Date().toISOString(),randomUUID())}catch{throw new ApiError(400,"INVALID_PROGRESS","Não foi possível registrar o acontecimento.")}
    const claimed=await tx.campaignPreparationRun.updateMany({where:{campaignId,id,revision,status:"ACTIVE"},data:{progress:next,revision:{increment:1},updatedById:userId}})
    if(!claimed.count)throw new ApiError(409,"RUN_CONFLICT","Outra alteração foi registrada.")
    await savePreparationInTransaction(tx,campaignId,userId,input,entryId,entryRevision)
    return tx.campaignPreparationRun.findUniqueOrThrow({where:{id}})
   })
  }
 }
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
 if(operation.type==="placeNode"&&!progress.board?.some(node=>node.id===operation.node.id)){
   const entry=await prisma.campaignPreparationEntry.findFirst({where:{campaignId,id:operation.node.id,archived:false},select:{id:true}})
   if(!entry)throw new ApiError(404,"ENTRY_NOT_FOUND","Registro indisponível.")
 }
 const finished=operation.type==="finish"
 return prisma.$transaction(async tx=>{
  const claimed=await tx.campaignPreparationRun.updateMany({where:{campaignId,id,revision,status:"ACTIVE"},data:{progress:next,revision:{increment:1},updatedById:userId,...(finished?{status:"FINISHED",finishedAt:new Date()}:{})}})
  if(!claimed.count)throw new ApiError(409,"RUN_CONFLICT","Outra alteração foi registrada.")
  return tx.campaignPreparationRun.findUniqueOrThrow({where:{id}})
 })
}
