export const PREPARATION_KINDS = ["document","location","npc","faction","session","scene","encounter","table","plot","dungeon","room","calendar","treasure"] as const
export type PreparationKind = typeof PREPARATION_KINDS[number]
export const PREPARATION_LABELS:Record<PreparationKind,string>={document:"Documentos",location:"Locais",npc:"NPCs",faction:"Facções",session:"Sessões",scene:"Cenas",encounter:"Encontros",table:"Tabelas",plot:"Tramas",dungeon:"Dungeons",room:"Salas",calendar:"Calendário",treasure:"Tesouros"}
export type PreparationData={tags:string[];links:string[]}
export type PreparationInput={kind:PreparationKind;title:string;body:string;data:PreparationData;archived:boolean}
export type PreparationEntry=PreparationInput&{id:string;revision:number;updatedAt:string}
export function parsePreparationInput(value:unknown):PreparationInput|null{
 if(!value||typeof value!=="object")return null
 const v=value as Record<string,unknown>
 if(!PREPARATION_KINDS.includes(v.kind as PreparationKind)||typeof v.title!=="string"||!v.title.trim()||v.title.length>200||typeof v.body!=="string"||v.body.length>100000||typeof v.archived!=="boolean")return null
 const d=v.data as Record<string,unknown>|undefined
 if(!d||!Array.isArray(d.tags)||!Array.isArray(d.links)||d.tags.length>50||d.links.length>100||!d.tags.every(t=>typeof t==="string"&&t.length<=80)||!d.links.every(t=>typeof t==="string"&&t.length<=100))return null
 return {kind:v.kind as PreparationKind,title:v.title.trim(),body:v.body,archived:v.archived,data:{tags:[...new Set(d.tags as string[])],links:[...new Set(d.links as string[])]}}
}
