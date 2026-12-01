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
export type PreparationData={tags:string[];links:string[];fields?:Record<string,string>;relations?:PreparationRelation[]}
export function preparationTargets(data:PreparationData):string[]{return [...new Set([...data.links,...(data.relations??[]).map(r=>r.targetId)])]}

export type PreparationInput={kind:PreparationKind;title:string;body:string;data:PreparationData;archived:boolean}
export type PreparationEntry=PreparationInput&{id:string;revision:number;updatedAt:string}
export function parsePreparationInput(value:unknown):PreparationInput|null{
 if(!value||typeof value!=="object")return null
 const v=value as Record<string,unknown>
 if(!PREPARATION_KINDS.includes(v.kind as PreparationKind)||typeof v.title!=="string"||!v.title.trim()||v.title.length>200||typeof v.body!=="string"||v.body.length>100000||typeof v.archived!=="boolean")return null
 const d=v.data as Record<string,unknown>|undefined
 if(!d||!Array.isArray(d.tags)||!Array.isArray(d.links)||d.tags.length>50||d.links.length>100||!d.tags.every(t=>typeof t==="string"&&t.length<=80)||!d.links.every(t=>typeof t==="string"&&t.length<=100))return null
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
 return {kind:v.kind as PreparationKind,title:v.title.trim(),body:v.body,archived:v.archived,data:{tags:[...new Set(d.tags as string[])],links:[...new Set(d.links as string[])],fields,relations}}
}
