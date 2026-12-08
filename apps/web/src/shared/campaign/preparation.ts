import {parseDungeon,type PreparedDungeon} from "./preparationDungeon.js"
import {parseCampaignCalendar,type CampaignCalendar} from "./preparationCalendar.js"
export const PREPARATION_KINDS = ["document","location","npc","faction","session","scene","encounter","table","plot","dungeon","room","calendar","treasure"] as const
export type PreparationKind = typeof PREPARATION_KINDS[number]
export const PREPARATION_LABELS:Record<PreparationKind,string>={document:"Documentos",location:"Locais",npc:"NPCs",faction:"Facções",session:"Sessões",scene:"Cenas",encounter:"Encontros",table:"Tabelas",plot:"Tramas",dungeon:"Dungeons",room:"Salas",calendar:"Calendário",treasure:"Tesouros"}
export const WORLD_FIELDS:Partial<Record<PreparationKind,readonly {key:string;label:string}[]>>={
 npc:[{key:"ancestry",label:"Raça / espécie"},{key:"occupation",label:"Ocupação"},{key:"appearance",label:"Aparência"},{key:"personality",label:"Personalidade"},{key:"goal",label:"Objetivos"},{key:"secret",label:"Segredos"},{key:"status",label:"Estado atual"}],
 location:[{key:"region",label:"Região"},{key:"type",label:"Tipo de local"},{key:"population",label:"População"},{key:"government",label:"Governo"},{key:"economy",label:"Economia"},{key:"laws",label:"Leis e costumes"},{key:"secret",label:"Segredos"}],
 faction:[{key:"ideology",label:"Ideologia"},{key:"leader",label:"Liderança"},{key:"goal",label:"Objetivos"},{key:"resources",label:"Recursos"},{key:"methods",label:"Métodos"},{key:"status",label:"Estado atual"},{key:"secret",label:"Segredos"}],
 plot:[{key:"goal",label:"Conflito central"},{key:"stakes",label:"O que está em jogo"},{key:"status",label:"Estado atual"},{key:"consequences",label:"Consequências possíveis"}],
 dungeon:[{key:"region",label:"Localização"},{key:"theme",label:"Tema"},{key:"hazards",label:"Perigos gerais"}],
 room:[{key:"status",label:"Estado de exploração"},{key:"hazards",label:"Perigos"},{key:"secret",label:"Segredos"}]
}
export type PreparationRelation={targetId:string;label:string;notes:string}
export type EncounterMember={creatureId:string;quantity:number;side:"ally"|"enemy"|"neutral";hidden:boolean}
export type EncounterPhase={id:string;title:string;notes:string;members:EncounterMember[]}
export type PreparedEncounter={sharedInitiative:boolean;addPlayers:boolean;phases:EncounterPhase[]}
export const SESSION_BLOCK_KINDS=["recap","narration","scene","encounter","npc","location","challenge","table","treasure","note"] as const
export type SessionBlockKind=typeof SESSION_BLOCK_KINDS[number]
export type SessionBlock={id:string;kind:SessionBlockKind;title:string;body:string;referenceId?:string;optional:boolean}
export type PreparedSession={summary:string;blocks:SessionBlock[]}
export type PreparationTableRow={id:string;weight:number;title:string;body:string;referenceId?:string;rollReference:boolean}
export type TableHex={rowId:string;q:number;r:number}
export type PreparationTable={rows:PreparationTableRow[];format?:"weighted"|"hive";cells?:TableHex[]}
export type TableRollResult={tableId:string;tableTitle:string;rowId:string;roll:number;totalWeight:number;title:string;body:string;referenceId?:string;referenceTitle?:string;nested?:TableRollResult}
export type PlotObjective={id:string;title:string;actorId?:string;status:"pending"|"achieved"|"failed";consequence:string}
export type NarrativeClock={id:string;title:string;segments:number;filled:number;trigger:string;consequence:string}
export type PreparedPlot={objectives:PlotObjective[];clocks:NarrativeClock[]}
export type PreparationData={creatureId?:string;parentLocationId?:string;dungeon?:PreparedDungeon;calendar?:CampaignCalendar;plot?:PreparedPlot;table?:PreparationTable;sessionPlan?:PreparedSession;encounter?:PreparedEncounter;tags:string[];links:string[];fields?:Record<string,string>;relations?:PreparationRelation[]}
export function preparationTargets(data:PreparationData):string[]{return [...new Set([...data.links,...(data.parentLocationId?[data.parentLocationId]:[]),...(data.dungeon?.rooms??[]).flatMap(r=>[r.roomId,...r.references]),...(data.calendar?.events??[]).flatMap(e=>e.referenceId?[e.referenceId]:[]),...(data.plot?.objectives??[]).flatMap(o=>o.actorId?[o.actorId]:[]),...(data.relations??[]).map(r=>r.targetId),...(data.sessionPlan?.blocks??[]).flatMap(b=>b.referenceId?[b.referenceId]:[]),...(data.table?.rows??[]).flatMap(r=>r.referenceId?[r.referenceId]:[])])]}

export type PreparationInput={kind:PreparationKind;title:string;body:string;data:PreparationData;archived:boolean}
export type PreparationEntry=PreparationInput&{id:string;revision:number;updatedAt:string}
export function parsePreparationInput(value:unknown):PreparationInput|null{
 if(!value||typeof value!=="object")return null
 const v=value as Record<string,unknown>
 if(!PREPARATION_KINDS.includes(v.kind as PreparationKind)||typeof v.title!=="string"||!v.title.trim()||v.title.length>200||typeof v.body!=="string"||v.body.length>100000||typeof v.archived!=="boolean")return null
 const d=v.data as Record<string,unknown>|undefined
 if(!d||!Array.isArray(d.tags)||!Array.isArray(d.links)||d.tags.length>50||d.links.length>100||!d.tags.every(t=>typeof t==="string"&&t.length<=80)||!d.links.every(t=>typeof t==="string"&&t.length<=100))return null
 const creatureId=d.creatureId
 if(creatureId!==undefined&&(v.kind!=="npc"||typeof creatureId!=="string"||!creatureId.trim()||creatureId.length>240))return null
 const parentLocationId=d.parentLocationId
 if(parentLocationId!==undefined&&(v.kind!=="location"||typeof parentLocationId!=="string"||!parentLocationId.trim()||parentLocationId.length>100))return null
 const fields:Record<string,string>={}
 if(d.fields!==undefined){
  if(!d.fields||typeof d.fields!=="object"||Array.isArray(d.fields))return null
  const allowed=new Set((WORLD_FIELDS[v.kind as PreparationKind]??[]).map(field=>field.key))
  for(const [key,val] of Object.entries(d.fields)){if(!allowed.has(key)||typeof val!=="string"||val.length>5000)return null;fields[key]=val}
 }
 const relations:PreparationRelation[]=[]
 if(d.relations!==undefined){
  if(!Array.isArray(d.relations)||d.relations.length>100)return null
  for(const r of d.relations){if(!r||typeof r!=="object"||typeof r.targetId!=="string"||!r.targetId||r.targetId.length>100||typeof r.label!=="string"||!r.label.trim()||r.label.length>120||typeof r.notes!=="string"||r.notes.length>2000)return null;relations.push({targetId:r.targetId,label:r.label.trim(),notes:r.notes})}
 }
 let encounter:PreparedEncounter|undefined
 if(d.encounter!==undefined){
  if(v.kind!=="encounter"||!d.encounter||typeof d.encounter!=="object")return null
  const x=d.encounter as Record<string,unknown>
  if(typeof x.sharedInitiative!=="boolean"||typeof x.addPlayers!=="boolean"||!Array.isArray(x.phases)||x.phases.length<1||x.phases.length>30)return null
  const phases:EncounterPhase[]=[];const ids=new Set<string>()
  for(const p of x.phases){
   if(!p||typeof p!=="object"||typeof p.id!=="string"||!p.id||p.id.length>100||ids.has(p.id)||typeof p.title!=="string"||!p.title.trim()||p.title.length>200||typeof p.notes!=="string"||p.notes.length>10000||!Array.isArray(p.members)||p.members.length>100)return null
   ids.add(p.id);const members:EncounterMember[]=[]
   for(const m of p.members){if(!m||typeof m!=="object"||typeof m.creatureId!=="string"||!m.creatureId||m.creatureId.length>100||!Number.isInteger(m.quantity)||m.quantity<1||m.quantity>50||!["ally","enemy","neutral"].includes(m.side)||typeof m.hidden!=="boolean")return null;members.push({creatureId:m.creatureId,quantity:m.quantity,side:m.side,hidden:m.hidden})}
   if(members.reduce((n,m)=>n+m.quantity,0)>200)return null
   phases.push({id:p.id,title:p.title.trim(),notes:p.notes,members})
  }
  encounter={sharedInitiative:x.sharedInitiative,addPlayers:x.addPlayers,phases}
 }
 let sessionPlan:PreparedSession|undefined
 if(d.sessionPlan!==undefined){
  if(v.kind!=="session"||!d.sessionPlan||typeof d.sessionPlan!=="object")return null
  const p=d.sessionPlan as Record<string,unknown>
  if(typeof p.summary!=="string"||p.summary.length>20000||!Array.isArray(p.blocks)||p.blocks.length>100)return null
  const ids=new Set<string>();const blocks:SessionBlock[]=[]
  for(const b of p.blocks){
   if(!b||typeof b!=="object"||typeof b.id!=="string"||!b.id||b.id.length>100||ids.has(b.id)||!SESSION_BLOCK_KINDS.includes(b.kind)||typeof b.title!=="string"||!b.title.trim()||b.title.length>200||typeof b.body!=="string"||b.body.length>20000||typeof b.optional!=="boolean"||(b.referenceId!==undefined&&(typeof b.referenceId!=="string"||!b.referenceId||b.referenceId.length>100)))return null
   ids.add(b.id);blocks.push({id:b.id,kind:b.kind,title:b.title.trim(),body:b.body,optional:b.optional,...(b.referenceId?{referenceId:b.referenceId}:{})})
  }
  sessionPlan={summary:p.summary,blocks}
 }
 let table:PreparationTable|undefined
 if(d.table!==undefined){
  if(v.kind!=="table"||!d.table||typeof d.table!=="object")return null
  const t=d.table as Record<string,unknown>
  if(!Array.isArray(t.rows)||t.rows.length<1||t.rows.length>200)return null
  const ids=new Set<string>();const rows:PreparationTableRow[]=[]
  for(const r of t.rows){
   if(!r||typeof r!=="object"||typeof r.id!=="string"||!r.id||r.id.length>100||ids.has(r.id)||!Number.isInteger(r.weight)||r.weight<1||r.weight>10000||typeof r.title!=="string"||!r.title.trim()||r.title.length>200||typeof r.body!=="string"||r.body.length>10000||typeof r.rollReference!=="boolean"||(r.referenceId!==undefined&&(typeof r.referenceId!=="string"||!r.referenceId||r.referenceId.length>100))||(r.rollReference&&!r.referenceId))return null
   ids.add(r.id);rows.push({id:r.id,weight:r.weight,title:r.title.trim(),body:r.body,rollReference:r.rollReference,...(r.referenceId?{referenceId:r.referenceId}:{})})
  }
  if(t.format!==undefined&&t.format!=="weighted"&&t.format!=="hive")return null
  if(t.format==="hive"){
   if(!Array.isArray(t.cells)||t.cells.length!==rows.length)return null
   const placed=new Set<string>(),positions=new Set<string>()
   const cells:TableHex[]=[]
   for(const cell of t.cells){
    if(!cell||!ids.has(cell.rowId)||placed.has(cell.rowId)||!Number.isSafeInteger(cell.q)||!Number.isSafeInteger(cell.r)||Math.abs(cell.q)>99||Math.abs(cell.r)>99)return null
    const position=cell.q+":"+cell.r
    if(positions.has(position))return null
    placed.add(cell.rowId);positions.add(position);cells.push({rowId:cell.rowId,q:cell.q,r:cell.r})
   }
   table={rows,format:"hive",cells}
  }else table={rows,...(t.format==="weighted"?{format:"weighted" as const}:{})}
 }
 let plot:PreparedPlot|undefined
 if(d.plot!==undefined){
  if(v.kind!=="plot"||!d.plot||typeof d.plot!=="object")return null
  const p=d.plot as Record<string,unknown>
  if(!Array.isArray(p.objectives)||p.objectives.length>50||!Array.isArray(p.clocks)||p.clocks.length>30)return null
  const objectives:PlotObjective[]=[],clocks:NarrativeClock[]=[]
  const ids=new Set<string>()
  const validId=(id:unknown)=>typeof id==="string"&&id.length>0&&id.length<=100&&!ids.has(id)
  for(const o of p.objectives){
   if(!o||!validId(o.id)||typeof o.title!=="string"||!o.title.trim()||o.title.length>200||!["pending","achieved","failed"].includes(o.status)||typeof o.consequence!=="string"||o.consequence.length>10000||(o.actorId!==undefined&&(typeof o.actorId!=="string"||!o.actorId||o.actorId.length>100)))return null
   ids.add(o.id);objectives.push({id:o.id,title:o.title.trim(),status:o.status,consequence:o.consequence,...(o.actorId?{actorId:o.actorId}:{})})
  }
  for(const c of p.clocks){
   if(!c||!validId(c.id)||typeof c.title!=="string"||!c.title.trim()||c.title.length>200||!Number.isInteger(c.segments)||c.segments<2||c.segments>24||!Number.isInteger(c.filled)||c.filled<0||c.filled>c.segments||typeof c.trigger!=="string"||c.trigger.length>10000||typeof c.consequence!=="string"||c.consequence.length>10000)return null
   ids.add(c.id);clocks.push({id:c.id,title:c.title.trim(),segments:c.segments,filled:c.filled,trigger:c.trigger,consequence:c.consequence})
  }
  plot={objectives,clocks}
 }
 const calendar=d.calendar===undefined?undefined:parseCampaignCalendar(d.calendar)
 if(d.calendar!==undefined&&(v.kind!=="calendar"||!calendar))return null
 const dungeon=d.dungeon===undefined?undefined:parseDungeon(d.dungeon)
 if(d.dungeon!==undefined&&(v.kind!=="dungeon"||!dungeon))return null
 return {kind:v.kind as PreparationKind,title:v.title.trim(),body:v.body,archived:v.archived,data:{tags:[...new Set(d.tags as string[])],links:[...new Set(d.links as string[])],fields,relations,...(typeof creatureId==="string"?{creatureId}:{}),...(typeof parentLocationId==="string"?{parentLocationId}:{}),...(encounter?{encounter}:{}),...(sessionPlan?{sessionPlan}:{}),...(table?{table}:{}),...(plot?{plot}:{}),...(calendar?{calendar}:{}),...(dungeon?{dungeon}:{})}}
}

/** A weight represents this many equally likely outcomes in the table. */
export function tableRanges(table:PreparationTable){
 let end=0
 return table.rows.map(row=>{const start=end+1;end+=row.weight;return {row,start,end}})
}
export function selectTableRow(table:PreparationTable,roll:number){
 if(!Number.isSafeInteger(roll)||roll<1)return undefined
 return tableRanges(table).find(range=>roll>=range.start&&roll<=range.end)?.row
}
