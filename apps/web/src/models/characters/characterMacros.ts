export type CharacterMacro = {id:string;name:string;description:string;favorite:boolean;rolls:{label:string;expression:string}[]}
export function isCharacterMacro(value:unknown):value is CharacterMacro {
 if(!value||typeof value!=="object")return false
 const v=value as Record<string,unknown>
 return typeof v.id==="string"&&v.id.length>0&&v.id.length<=100&&typeof v.name==="string"&&v.name.trim().length>0&&v.name.length<=100&&typeof v.description==="string"&&v.description.length<=2000&&typeof v.favorite==="boolean"&&Array.isArray(v.rolls)&&v.rolls.length>0&&v.rolls.length<=10&&v.rolls.every(r=>r&&typeof r==="object"&&typeof r.label==="string"&&r.label.length<=100&&typeof r.expression==="string"&&r.expression.trim().length>0&&r.expression.length<=160)
}
export function normalizeCharacterMacros(value:unknown):CharacterMacro[]{
 if(!Array.isArray(value))return []
 const ids=new Set<string>()
 return value.filter(isCharacterMacro).filter(m=>{if(ids.has(m.id))return false;ids.add(m.id);return true}).slice(0,100)
}
