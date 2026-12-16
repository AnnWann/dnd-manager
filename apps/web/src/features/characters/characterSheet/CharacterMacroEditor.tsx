import { useState } from "react"
import { ArrowDown, ArrowUp, ChevronDown, Dices, Eye, MessageSquare, Plus, Sparkles, Swords, X } from "lucide-react"
import { Button } from "../../../components/ui/Button"
import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import { Textarea } from "../../../components/ui/Textarea"
import { MarkdownText } from "../../../components/ui/MarkdownText"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import { macroRowKind, macroStepKey, type CharacterMacro, type CharacterMacroRow, type CharacterMacroRowKind } from "../../../models/characters/characterMacros"
import { macroFromStarter, readVisualCondition, readVisualFormula, referenceLabel, visualReferences, visualSummary, writeVisualCondition, type MacroStarter } from "../../../models/characters/macroVisualEditor"
import { ConditionBuilder, ConditionFields, FormulaBuilder } from "./MacroVisualFields"
import { AdvancedMacroEditor } from "./AdvancedMacroEditor"
import { MacroTextBuilder } from "./MacroTextBuilder"
import { macroTextParts } from "../../../models/characters/macroTextParts"
import { compileStructuredMacro, macroInitialValues, macroTemplate } from "../../../models/characters/structuredMacro"
import { evaluateMacroExpression } from "../../../../../../packages/game-core/src/macroExpression"

const kindNames:Record<CharacterMacroRowKind,string>={attack:"Ataque",damage:"Dano",roll:"Rolagem",value:"Valor / CD",text:"Mensagem"}
const starters=[{type:"attack" as const,title:"Ataque e dano",description:"Bônus de ataque, dados de dano e crítico.",icon:Swords},{type:"roll" as const,title:"Rolagem simples",description:"Dados e bônus para qualquer teste.",icon:Dices},{type:"dc" as const,title:"Mostrar CD",description:"Calcula e mostra um valor, sem rolar.",icon:Eye},{type:"text" as const,title:"Mensagem",description:"Um cartão com texto e resultados.",icon:MessageSquare}]
function previewRows(macro:CharacterMacro,character:CharacterTemplate){
 let steps:ReturnType<typeof compileStructuredMacro>=[],values=new Map()
 try{steps=compileStructuredMacro(macro,character);values=macroInitialValues(macro,character,{},steps)}catch{}
 return macro.rolls.flatMap((row,index)=>{
  const kind=macroRowKind(row),refs=visualReferences(macro,index,character),step=steps[index]
  let content=kind==="text"?"Mensagem com resultados":visualSummary(row.expression,macro,refs)
  try{
   if(kind==="text")content=macroTextParts(row.expression).map(p=>"text"in p?p.text:`〈${referenceLabel(p.expression,refs,character)}〉`).join("")
   if(step?.expression&&!step.expression.hasDice&&step.kind==="value"&&!step.when){const value=evaluateMacroExpression(step.expression,values).value;content=String(value);values.set(step.key,value);values.set(`${step.key}.value`,value);values.set(`${step.key}.executed`,true)}
   if(step?.template&&!step.when)content=macroTemplate(step.template,values)
  }catch{}
  return row.hidden?[]:[{label:row.label||kindNames[kind],content,conditional:Boolean(row.when)}]
 })
}
export function CharacterMacroEditor({macro,character,onChange,onSave,onCancel}:{macro:CharacterMacro;character:CharacterTemplate;onChange:(v:CharacterMacro)=>void;onSave:()=>void;onCancel:()=>void}){
 const [started,setStarted]=useState(Boolean(macro.name)),[mode,setMode]=useState<"visual"|"advanced">("visual"),[open,setOpen]=useState(0)
 function start(type:MacroStarter){const next=macroFromStarter(macro.id,type);onChange({...next,favorite:macro.favorite});setStarted(true);setOpen(0)}
 function patch(index:number,changes:Partial<CharacterMacroRow>){onChange({...macro,rolls:macro.rolls.map((r,i)=>i===index?{...r,...changes}:r)})}
 function move(index:number,delta:number){const rows=[...macro.rolls];if(index+delta<0||index+delta>=rows.length)return;[rows[index],rows[index+delta]]=[rows[index+delta],rows[index]];onChange({...macro,rolls:rows});setOpen(index+delta)}
 function add(kind:CharacterMacroRowKind){const names=new Set(macro.rolls.flatMap((r,i)=>[macroStepKey(r,i),...(r.captures??[]).map(c=>c.name)]));let n=1;while(names.has(`parte${n}`))n++;onChange({...macro,rolls:[...macro.rolls,{key:`parte${n}`,kind,label:kindNames[kind],expression:kind==="text"?"Sua mensagem aqui.":kind==="value"?"0":kind==="damage"?"1d6":"1d20"}]});setOpen(macro.rolls.length)}
 if(!started)return <section aria-label="Criar macro" className="grid gap-4 rounded-xl border border-accentBorder bg-bg-subtle p-4"><div><h3 className="font-semibold text-textH">Como quer começar?</h3><p className="mt-1 text-sm text-textMuted">Escolha um modelo. Depois, ajuste os campos e acrescente o que precisar.</p></div><div className="grid gap-3 sm:grid-cols-2">{starters.map(({type,title,description,icon:Icon})=><button type="button" key={type} onClick={()=>start(type)} className="flex items-start gap-3 rounded-xl border border-border bg-bg p-4 text-left transition hover:border-accent hover:bg-accentBg"><Icon size={22} className="mt-1 shrink-0 text-accent"/><span><strong className="block text-sm text-textH">{title}</strong><span className="mt-1 block text-xs leading-5 text-textMuted">{description}</span></span></button>)}</div><Button size="sm" variant="ghost" className="justify-self-start" onClick={onCancel}>Cancelar</Button></section>
 return <section aria-label="Editor de macro" className="grid min-w-0 gap-4 rounded-xl border border-accentBorder bg-bg-subtle p-3 sm:p-4">
  <header className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-textH">{macro.name||"Nova macro"}</h3><div className="flex gap-1" role="group" aria-label="Modo do editor"><Button size="sm" variant={mode==="visual"?"primary":"ghost"} aria-pressed={mode==="visual"} onClick={()=>setMode("visual")}>Visual</Button><Button size="sm" variant={mode==="advanced"?"primary":"ghost"} aria-pressed={mode==="advanced"} onClick={()=>setMode("advanced")}>Avançado</Button></div></header>
  <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(15rem,.6fr)]">
   <div className="grid min-w-0 gap-3"><label className="grid gap-1 text-xs text-textMuted">Nome<Input autoFocus aria-label="Nome" value={macro.name} maxLength={100} placeholder="Ex.: Toque Vampírico" onChange={e=>onChange({...macro,name:e.target.value})}/></label>
    <details className="rounded-lg border border-border p-2"><summary className="cursor-pointer text-xs text-textMuted">Descrição opcional</summary><Textarea className="mt-2" aria-label="Descrição" value={macro.description} maxLength={2000} onChange={e=>onChange({...macro,description:e.target.value})}/></details>
    {mode==="advanced"?<AdvancedMacroEditor draft={macro} onChange={onChange} character={character}/>:<>
     <div className="grid min-w-0 gap-2">{macro.rolls.map((row,index)=>{
      const refs=visualReferences(macro,index,character),kind=macroRowKind(row),expanded=open===index
      const condition=readVisualCondition(row.expression,macro),formula=readVisualFormula(row.expression,macro)
      const calculation=kind==="value"&&!formula&&condition
      return <section key={index} aria-label={`Parte ${index+1}`} className="min-w-0 overflow-hidden rounded-xl border border-border bg-bg">
       <div className="flex items-center gap-1 p-3"><button type="button" className="flex min-w-0 flex-1 items-start gap-2 text-left" aria-expanded={expanded} onClick={()=>setOpen(expanded?-1:index)}><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accentBg text-xs font-semibold text-accent">{index+1}</span><span className="min-w-0"><strong className="block break-words text-sm text-textH">{row.label||kindNames[kind]}{row.hidden&&<span className="ml-2 text-[10px] font-normal text-textMuted">Somente cálculo</span>}</strong>{!expanded&&<span className="mt-1 block break-words text-xs text-textMuted">{kind==="text"?"Texto com resultados":visualSummary(row.expression,macro,refs)}{row.when?" · Condicional":""}</span>}</span><ChevronDown size={16} className={`ml-auto shrink-0 ${expanded?"rotate-180":""}`}/></button><Button size="icon" variant="ghost" aria-label={`Remover parte ${index+1}`} disabled={macro.rolls.length===1} onClick={()=>{onChange({...macro,rolls:macro.rolls.filter((_,i)=>i!==index)});setOpen(-1)}}><X size={15}/></Button></div>
       {expanded&&<div className="grid min-w-0 gap-3 border-t border-border p-3">
        <div className="grid gap-2 sm:grid-cols-2"><label className="grid gap-1 text-xs text-textMuted">Nome no cartão<Input aria-label={`Nome da parte ${index+1}`} maxLength={100} value={row.label} onChange={e=>patch(index,{label:e.target.value})}/></label><label className="grid gap-1 text-xs text-textMuted">O que faz<Select aria-label={`Tipo da parte ${index+1}`} value={kind} onChange={e=>{const next=e.target.value as CharacterMacroRowKind;let expression=row.expression;if(next!==kind){if(next==="text")expression="Sua mensagem aqui.";else if(next==="attack"&&!(formula?.type==="basic"&&formula.value.dice?.sides===20&&formula.value.dice.count===1))expression="1d20";else if(next==="roll"&&!(formula?.type==="basic"&&formula.value.dice||formula?.type==="choice"))expression="1d20";else if(next==="damage"&&!(formula?.type==="basic"&&formula.value.dice))expression="1d6";else if(next==="value"&&(kind!=="value"))expression="0"}patch(index,{kind:next,expression,...(next!=="damage"?{criticalWhen:undefined}:{})})}}>{Object.entries(kindNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></label></div>
        {kind==="text"?<MacroTextBuilder value={row.expression} refs={refs} label={`Mensagem da parte ${index+1}`} onChange={expression=>patch(index,{expression})}/>:<>
         {kind==="value"&&<label className="grid gap-1 text-xs text-textMuted">Como calcular<Select aria-label={`Cálculo da parte ${index+1}`} value={calculation?"condition":formula?.type==="math"?"math":formula?.type==="basic"?"sum":"custom"} onChange={e=>{
          const source=refs.find(r=>r.group==="Resultados anteriores"&&r.type==="number")?.value??"character.level"
          if(e.target.value==="sum")patch(index,{expression:"0"})
          if(e.target.value==="math")patch(index,{expression:`floor(${source} / 2)`})
          if(e.target.value==="condition")patch(index,{expression:`${source} >= 10`})
         }}><option value="sum">Somar valores e bônus</option><option value="math">Calcular com um resultado</option><option value="condition">Comparar um resultado (sim ou não)</option>{!formula&&!condition&&<option value="custom">Cálculo personalizado</option>}</Select></label>}
         {calculation?<ConditionFields value={condition} refs={refs} label={`Comparação da parte ${index+1}`} onChange={c=>patch(index,{expression:writeVisualCondition(c)||"true"})}/>:<FormulaBuilder fixedD20={kind==="attack"} source={row.expression} macro={macro} refs={refs} label={row.label||`Parte ${index+1}`} onChange={expression=>patch(index,{expression,...(kind==="damage"&&formula?.type!=="choice"&&readVisualFormula(expression,macro)?.type==="choice"?{criticalWhen:""}:{})})} onAdvanced={()=>setMode("advanced")}/>}
        </>}
        <ConditionBuilder label={`Executar ${row.label||kindNames[kind]}`} source={row.when??""} macro={macro} refs={refs} onChange={when=>patch(index,{when})} onAdvanced={()=>setMode("advanced")}/>
        {kind==="damage"&&<details className="rounded-lg border border-border p-2"><summary className="cursor-pointer text-xs text-textH">Crítico{row.criticalWhen?" automático":" (opcional)"}</summary><div className="mt-2 grid gap-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" aria-label={`Usar crítico em ${row.label}`} checked={Boolean(row.criticalWhen)} onChange={e=>patch(index,{criticalWhen:e.target.checked?(refs.find(r=>r.value.endsWith(".natural"))?`${refs.find(r=>r.value.endsWith(".natural"))!.value} == 20`:"true"):""})}/>Usar a regra de crítico da campanha</label>{row.criticalWhen&&<ConditionBuilder label="Aplicar crítico" source={row.criticalWhen} onChange={criticalWhen=>patch(index,{criticalWhen:criticalWhen||"true"})} macro={macro} refs={refs} onAdvanced={()=>setMode("advanced")}/>}</div></details>}
        <details><summary className="cursor-pointer text-xs text-textMuted">Mais opções</summary><div className="mt-2 flex flex-wrap items-center gap-2"><label className="mr-auto flex items-center gap-2 text-xs"><input type="checkbox" checked={!row.hidden} onChange={e=>patch(index,{hidden:!e.target.checked})}/>Mostrar no cartão</label><Button size="sm" variant="ghost" disabled={index===0} aria-label={`Subir parte ${index+1}`} onClick={()=>move(index,-1)}><ArrowUp size={14}/>Subir</Button><Button size="sm" variant="ghost" disabled={index===macro.rolls.length-1} aria-label={`Descer parte ${index+1}`} onClick={()=>move(index,1)}><ArrowDown size={14}/>Descer</Button></div></details>
       </div>}
      </section>
     })}</div>
     <div className="flex flex-wrap gap-1 rounded-lg border border-dashed border-border p-2"><span className="mr-1 flex items-center text-xs text-textMuted">Adicionar:</span>{(["attack","damage","value","text"] as const).map(kind=><Button key={kind} size="sm" variant="ghost" disabled={macro.rolls.length>=40} onClick={()=>add(kind)}><Plus size={13}/>{kindNames[kind]}</Button>)}</div>
    </>}
   </div>
   <aside aria-label="Prévia do cartão" className="grid min-w-0 gap-2 xl:sticky xl:top-3"><div className="flex items-center gap-2 text-xs text-textMuted"><Sparkles size={14}/>Prévia do cartão · sem rolar</div><article className="overflow-hidden rounded-xl border border-accentBorder bg-bg"><header className="border-b border-border bg-accentBg px-3 py-3 font-semibold text-textH">{macro.name||"Nome da macro"}</header><div className="grid gap-2 p-3">{previewRows(macro,character).map((row,i)=><div key={i} className="rounded-lg border border-border bg-bg-subtle p-2"><div className="mb-1 text-[10px] font-semibold uppercase text-textMuted">{row.label}{row.conditional?" · quando acontecer":""}</div><MarkdownText text={row.content} className="text-xs leading-5 text-textH"/></div>)}{macro.description&&<MarkdownText text={macro.description} className="text-xs text-textMuted"/>}</div></article><p className="text-[11px] text-textMuted">Os resultados dos dados aparecem ao executar a macro.</p></aside>
  </div>
  <footer className="sticky bottom-0 z-10 rounded-lg bg-bg-subtle flex flex-wrap items-center gap-2 border-t border-border pt-3"><label className="mr-auto flex items-center gap-2 text-xs"><input type="checkbox" checked={macro.favorite} onChange={e=>onChange({...macro,favorite:e.target.checked})}/>Favorita</label><Button size="sm" variant="ghost" onClick={onCancel}>Cancelar</Button><Button size="sm" variant="primary" onClick={onSave}>Salvar macro</Button></footer>
 </section>
}
