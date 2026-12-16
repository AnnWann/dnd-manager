import { Plus, X } from "lucide-react"
import { Button } from "../../../components/ui/Button"
import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import type { CharacterMacro } from "../../../models/characters/characterMacros"
import { readVisualCondition, writeVisualCondition, readVisualFormula, writeVisualFormula, type VisualReference, type VisualOperand, type VisualCondition, type VisualBasicFormula } from "../../../models/characters/macroVisualEditor"

export function OperandField({value,onChange,refs,label,allowText=false}:{value:VisualOperand;onChange:(value:VisualOperand)=>void;refs:VisualReference[];label:string;allowText?:boolean}){
 const selected=value.type==="reference"?value.value:`_${value.type}`
 const options=refs.filter(r=>allowText||r.type==="number")
 return <div className="grid min-w-0 gap-1">
  <Select aria-label={label} value={selected} onChange={e=>onChange(e.target.value==="_number"?{type:"number",value:0}:e.target.value==="_boolean"?{type:"boolean",value:true}:e.target.value==="_text"?{type:"text",value:""}:{type:"reference",value:e.target.value})}>
   <option value="_number">Número fixo</option>{allowText&&<option value="_boolean">Verdadeiro / falso</option>}{allowText&&<option value="_text">Texto fixo</option>}
   {value.type==="reference"&&!options.some(r=>r.value===value.value)&&<option value={value.value}>Valor já configurado</option>}
   {["Resultados anteriores","Ficha","Parâmetros"].map(group=><optgroup key={group} label={group}>{options.filter(r=>r.group===group).map(r=><option key={r.value} value={r.value}>{r.label}</option>)}</optgroup>)}
  </Select>
  {value.type==="number"&&<Input type="number" aria-label={`${label}: número`} value={value.value} onChange={e=>onChange({type:"number",value:Number(e.target.value)})}/>}
  {value.type==="boolean"&&<Select aria-label={`${label}: sim ou não`} value={String(value.value)} onChange={e=>onChange({type:"boolean",value:e.target.value==="true"})}><option value="true">Sim / verdadeiro</option><option value="false">Não / falso</option></Select>}
  {value.type==="text"&&<Input aria-label={`${label}: texto`} value={value.value} onChange={e=>onChange({type:"text",value:e.target.value})}/>}
 </div>
}
export function ConditionFields({value,onChange,refs,label="Condição"}:{value:VisualCondition;onChange:(value:VisualCondition)=>void;refs:VisualReference[];label?:string}){
 const defaultClause=()=>({left:{type:"reference" as const,value:refs.find(r=>r.group==="Resultados anteriores"&&r.type==="number")?.value??"character.level"},operator:">=" as const,right:{type:"number" as const,value:10}})
 return <div className="grid min-w-0 gap-2">
  {value.clauses.length>1&&<Select aria-label={`${label}: combinação`} value={value.join} onChange={e=>onChange({...value,join:e.target.value as "&&"|"||"})}><option value="&&">Todas as condições precisam acontecer</option><option value="||">Basta uma das condições acontecer</option></Select>}
  {value.clauses.map((c,index)=><div key={index} className="grid min-w-0 gap-2 rounded-lg border border-border p-2 sm:grid-cols-[minmax(0,1fr)_minmax(7rem,.6fr)_minmax(0,1fr)_auto]">
   <OperandField label={`${label} ${index+1}: resultado`} value={c.left} refs={refs} allowText onChange={left=>onChange({...value,clauses:value.clauses.map((v,i)=>i===index?{...v,left}:v)})}/>
   <Select aria-label={`${label} ${index+1}: comparação`} value={c.operator} onChange={e=>onChange({...value,clauses:value.clauses.map((v,i)=>i===index?{...v,operator:e.target.value as typeof c.operator}:v)})}>
    <option value="==">é igual a</option><option value="!=">é diferente de</option><option value=">=">é pelo menos</option><option value=">">é maior que</option><option value="<=">é no máximo</option><option value="<">é menor que</option>
   </Select>
   <OperandField label={`${label} ${index+1}: valor`} value={c.right} refs={refs} allowText onChange={right=>onChange({...value,clauses:value.clauses.map((v,i)=>i===index?{...v,right}:v)})}/>
   <Button size="icon" variant="ghost" aria-label={`Remover ${label.toLowerCase()} ${index+1}`} onClick={()=>onChange({...value,clauses:value.clauses.filter((_,i)=>i!==index)})}><X size={14}/></Button>
  </div>)}
  <Button size="sm" variant="ghost" className="justify-self-start" onClick={()=>onChange({...value,clauses:[...value.clauses,defaultClause()]})}><Plus size={14}/>{value.clauses.length?"Outra condição":"Adicionar condição"}</Button>
 </div>
}
export function ConditionBuilder({source,onChange,macro,refs,onAdvanced,label="Quando executar"}:{source:string;onChange:(s:string)=>void;macro:CharacterMacro;refs:VisualReference[];onAdvanced:()=>void;label?:string}){
 const condition=readVisualCondition(source,macro)
 if(!condition)return <CustomRule onAdvanced={onAdvanced} label={label}/>
 return <div className="grid gap-2"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-medium text-textH">{label}</span><Select aria-label={label} value={condition.clauses.length?"when":"always"} onChange={e=>onChange(e.target.value==="always"?"":writeVisualCondition({join:"&&",clauses:[{left:{type:"reference",value:refs.find(r=>r.group==="Resultados anteriores"&&r.type==="number")?.value??"character.level"},operator:">=",right:{type:"number",value:10}}]}))}><option value="always">Sempre</option><option value="when">Só quando…</option></Select></div>
  {!!condition.clauses.length&&<ConditionFields label={label} value={condition} refs={refs} onChange={c=>onChange(writeVisualCondition(c))}/>}
 </div>
}
export function CustomRule({onAdvanced,label="Cálculo personalizado"}:{onAdvanced:()=>void;label?:string}){
 return <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-accentBg p-2 text-xs"><span>{label} já configurado</span><Button size="sm" variant="ghost" onClick={onAdvanced}>Editar no avançado</Button></div>
}
function BasicFormulaFields({value,onChange,refs,label,fixedD20=false}:{value:VisualBasicFormula;onChange:(v:VisualBasicFormula)=>void;refs:VisualReference[];label:string;fixedD20?:boolean}){
 return <div className="grid min-w-0 gap-2">
  {value.dice&&fixedD20&&<div className="rounded-lg bg-accentBg px-3 py-2 text-sm font-medium text-textH">1d20{value.dice.mode=== "advantage" ? " · Vantagem" : value.dice.mode=== "disadvantage" ? " · Desvantagem" : ""}</div>}
  {value.dice&&!fixedD20&&<div className="grid grid-cols-2 gap-2"><label className="grid gap-1 text-xs text-textMuted">Quantidade de dados<Input aria-label={`${label}: quantidade`} type="number" min={1} max={200} value={value.dice.count} onChange={e=>onChange({...value,dice:{...value.dice!,count:Math.max(1,Number(e.target.value)||1)}})}/></label><label className="grid gap-1 text-xs text-textMuted">Dado<Select aria-label={`${label}: dado`} value={value.dice.sides} onChange={e=>onChange({...value,dice:{...value.dice!,sides:Number(e.target.value)}})}>{[4,6,8,10,12,20,100].map(n=><option key={n} value={n}>d{n}</option>)}{![4,6,8,10,12,20,100].includes(value.dice.sides)&&<option value={value.dice.sides}>d{value.dice.sides}</option>}</Select></label></div>}
  {value.terms.map((term,index)=><div key={index} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-1">
   <Select aria-label={`${label}: sinal ${index+1}`} className="w-16" value={term.sign} onChange={e=>onChange({...value,terms:value.terms.map((t,i)=>i===index?{...t,sign:Number(e.target.value) as 1|-1}:t)})}><option value={1}>+</option><option value={-1}>−</option></Select>
   <OperandField label={`${label}: bônus ${index+1}`} value={term.operand} refs={refs.filter(r=>r.type==="number")} onChange={operand=>onChange({...value,terms:value.terms.map((t,i)=>i===index?{...t,operand}:t)})}/>
   <Button size="icon" variant="ghost" aria-label={`Remover bônus ${index+1} de ${label}`} onClick={()=>onChange({...value,terms:value.terms.filter((_,i)=>i!==index)})}><X size={14}/></Button>
  </div>)}
  <Button size="sm" variant="ghost" className="justify-self-start" onClick={()=>onChange({...value,terms:[...value.terms,{sign:1,operand:{type:"number",value:0}}]})}><Plus size={14}/>{value.dice?"Bônus":"Valor"}</Button>
 </div>
}
export function FormulaBuilder({source,onChange,macro,refs,label,onAdvanced,fixedD20=false}:{source:string;onChange:(s:string)=>void;macro:CharacterMacro;refs:VisualReference[];label:string;onAdvanced:()=>void;fixedD20?:boolean}){
 const formula=readVisualFormula(source,macro)
 if(!formula)return <CustomRule onAdvanced={onAdvanced}/>
 if(formula.type==="math")return <div className="grid gap-2"><OperandField value={formula.left} refs={refs} label={`${label}: resultado usado`} onChange={left=>onChange(writeVisualFormula({...formula,left}))}/><Select aria-label={`${label}: operação`} value={formula.operator} onChange={e=>onChange(writeVisualFormula({...formula,operator:e.target.value as typeof formula.operator}))}><option value="half">Pegar metade, arredondando para baixo</option><option value="+">Somar</option><option value="-">Subtrair</option><option value="*">Multiplicar</option><option value="/">Dividir</option></Select>{formula.operator!=="half"&&<OperandField value={formula.right} refs={refs} label={`${label}: outro valor`} onChange={right=>onChange(writeVisualFormula({...formula,right}))}/>}</div>
 if(formula.type==="choice")return <div className="grid min-w-0 gap-3"><div className="text-xs font-medium">Usar dados diferentes conforme o resultado</div><ConditionFields label={`${label}: se`} value={formula.condition} refs={refs} onChange={condition=>onChange(writeVisualFormula({...formula,condition}))}/><div className="grid min-w-0 gap-3 sm:grid-cols-2"><div className="grid content-start gap-2 rounded-lg border border-border p-2"><span className="text-xs font-semibold">Se acontecer</span><BasicFormulaFields fixedD20={fixedD20} value={formula.yes} label={`${label}: se acontecer`} refs={refs} onChange={yes=>onChange(writeVisualFormula({...formula,yes}))}/></div><div className="grid content-start gap-2 rounded-lg border border-border p-2"><span className="text-xs font-semibold">Caso contrário</span><BasicFormulaFields fixedD20={fixedD20} value={formula.no} label={`${label}: caso contrário`} refs={refs} onChange={no=>onChange(writeVisualFormula({...formula,no}))}/></div></div></div>
 return <div className="grid gap-2"><BasicFormulaFields fixedD20={fixedD20} value={formula.value} onChange={value=>onChange(writeVisualFormula({type:"basic",value}))} refs={refs} label={label}/><details><summary className="cursor-pointer text-xs text-textMuted">Mudar conforme o resultado</summary><Button className="mt-2" size="sm" onClick={()=>onChange(writeVisualFormula({type:"choice",condition:{join:"&&",clauses:[{left:{type:"reference",value:refs.find(r=>r.group==="Resultados anteriores"&&r.type==="number")?.value??"character.level"},operator:">=",right:{type:"number",value:10}}]},yes:formula.value,no:structuredClone(formula.value)}))}>Adicionar regra com duas opções</Button></details></div>
}
