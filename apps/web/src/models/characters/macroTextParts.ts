import { referenceToken } from "./macroVisualEditor"
export type MacroTextPart={text:string}|{expression:string}
export function macroTextParts(source:string):MacroTextPart[]{
 const parts:MacroTextPart[]=[]
 let at=0,literal=0
 while(at<source.length){
  if(source.startsWith("{{",at)){
   let end=at+2,quote="",braces=0
   for(;end<source.length;end++){
    const c=source[end]
    if(quote){if(c==="\\")end++;else if(c===quote)quote="";continue}
    if(c==="'"||c==='"'){quote=c;continue}
    if(!braces&&source.startsWith("}}",end))break
    if(c==="{")braces++;else if(c==="}"&&braces)braces--
   }
   if(end>=source.length)throw Error("Texto personalizado")
   parts.push({text:source.slice(literal,at)},{expression:source.slice(at+2,end)})
   at=end+2;literal=at;continue
  }
  const legacy=source.slice(at).match(/^@\{([^{}]+)\}|^@(proficiency|(?:str|dex|con|int|wis|cha)\.mod)\b/)
  if(legacy){const path=legacy[1]??(legacy[2]==="proficiency"?"character.proficiencyBonus":`character.attributeModifier.${legacy[2].slice(0,3)}`);parts.push({text:source.slice(literal,at)},{expression:referenceToken(path)});at+=legacy[0].length;literal=at;continue}
  at++
 }
 parts.push({text:source.slice(literal)})
 return parts
}
export const serializeMacroTextParts=(parts:MacroTextPart[])=>parts.map(p=>"text"in p?p.text:`{{${p.expression}}}`).join("")
