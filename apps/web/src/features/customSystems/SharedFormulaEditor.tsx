import { useState } from "react"
import { FormulaVariablePicker } from "./FormulaVariablePicker"
import type { CustomFormulaVariable } from "../../lib/customSystems"
export function SharedFormulaEditor({label,value,onChange,variables,error,placeholder,separator=" ",showStatus=false}:{label:string;value:string;onChange:(value:string)=>void;variables:CustomFormulaVariable[];error?:string;placeholder?:string;separator?:string;showStatus?:boolean}){
 const [expanded,setExpanded]=useState(false)
 function format(){onChange(formatFormulaWhitespace(value))}

 const append=(path:string)=>onChange(value+(value.trim()?separator:"")+path)
 return <div className="grid min-w-0 gap-2"><div className="flex flex-wrap items-center justify-between gap-1"><label className="text-xs font-semibold text-textH">{label}</label><button type="button" className="text-xs text-accent" onClick={()=>setExpanded(v=>!v)}>{expanded?"Reduzir":"Expandir editor"}</button><button type="button" className="text-xs text-accent" onClick={format}>Formatar</button></div><textarea aria-label={label} spellCheck={false} className="input-base w-full min-w-0 resize-y font-mono text-sm" rows={expanded?10:2} value={value} placeholder={placeholder} onChange={event=>onChange(event.target.value)}/><div className="flex flex-wrap items-center gap-2"><FormulaVariablePicker variables={variables} onSelect={append}/><details className="text-xs text-textMuted"><summary className="cursor-pointer">Funções</summary><div className="mt-1 flex flex-wrap gap-1">{["min","max","round","floor","ceil","abs","clamp","if"].map(fn=><button key={fn} type="button" onClick={()=>onChange(value+(value.trim()?" ":"")+fn+"(")} className="rounded border border-border px-2 py-1 font-mono">{fn}</button>)}</div></details></div>{error?<div role="status" className="text-xs text-danger">{error}</div>:showStatus&&value.trim()?<div className="text-xs text-success">Fórmula válida.</div>:null}</div>
}

/** Only replaces whitespace at commas, never inside string literals. */
export function formatFormulaWhitespace(value:string):string {
 let quote="",escaped=false,depth=0,result=""
 for(let i=0;i<value.length;i++){
   const char=value[i]
   if(quote){result+=char;if(escaped)escaped=false;else if(char==="\\")escaped=true;else if(char===quote)quote="";continue}
   if(char==="'"||char==='"'){quote=char;result+=char;continue}
   if(char==="(")depth++
   if(char===")")depth=Math.max(0,depth-1)
   if(char===","&&depth>0){result+=",\n"+"  ".repeat(Math.min(depth,12));while(i+1<value.length&&/\s/.test(value[i+1]))i++;continue}
   result+=char
 }
 return result
}
