import { PreparationHive } from "../../components/ui/PreparationHive"
import { Select } from "../../components/ui/Select"
import { useEffect, useId, useRef, useState } from "react"
import { apiClient } from "../../api/api-client"
import { MarkdownText } from "../../components/ui/MarkdownText"
import type { PreparationEntry } from "../../shared/campaign/preparation"
import { effectiveWorldRules, tableWorldLayout, worldNeighbors, worldSlot, type WorldRule, type WorldState } from "../../shared/campaign/preparationWorld"

type PublicCondition = { label: string; title: string }
type Response = { state?: WorldState; revision?: number; minute?: number | null; visible?: PublicCondition[] }
const style = "rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-bg-subtle disabled:opacity-50"
const newRule = (): WorldRule => ({
 id: crypto.randomUUID(), label:"", locationId:null, tableId:"", mode:"table",
 interval:120, onEntry:false, event:"", shared:false, cells:[],
})

export function CampaignWorld({campaignId,master,compact=false,expandedOverride,onExpandedChange}:{
 campaignId:string;master:boolean;compact?:boolean;expandedOverride?:boolean;onExpandedChange?:(expanded:boolean)=>void
}) {
 const base="/campaigns/"+encodeURIComponent(campaignId)+"/preparation"
 const [data,setData]=useState<Response>({})
 const [catalog,setCatalog]=useState<PreparationEntry[]>([])
 const [localExpanded,setLocalExpanded]=useState(false)
 const expanded=expandedOverride??localExpanded
 const panelId=useId()
 const trigger=useRef<HTMLButtonElement>(null)
 function setExpanded(next:boolean){
   if(onExpandedChange)onExpandedChange(next)
   else setLocalExpanded(next)
 }
 const [editing,setEditing]=useState<WorldRule>()
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState("")
 const version=useRef(0)
 const writing=useRef(false)

 useEffect(()=>{
   let active=true
   const refresh=async ()=>{
     if(writing.current||document.hidden)return
     const request=++version.current
     try{
       const response=await apiClient.get<Response>(base+"/world")
       if(active&&request===version.current)setData(response.data)
     }catch{if(active&&request===version.current)setData({})}
   }
   const clock=(event:Event)=>{if((event as CustomEvent<string>).detail===campaignId)void refresh()}
   void refresh()
   const timer=window.setInterval(refresh,20000)
   window.addEventListener("focus",refresh)
   window.addEventListener("preparation-calendar-updated",clock)
   return ()=>{
     active=false
     window.clearInterval(timer)
     window.removeEventListener("focus",refresh)
     window.removeEventListener("preparation-calendar-updated",clock)
   }
 },[base,campaignId])

 async function loadCatalog(){
   setError("")
   try{
     const {data}=await apiClient.get<{entries:PreparationEntry[]}>(base)
     setCatalog(data.entries.filter(entry=>!entry.archived))
   }catch{setError("Não foi possível consultar os locais e as tabelas da Biblioteca.")}
 }

 async function mutate(operation:Record<string,unknown>){
   if(writing.current||data.revision===undefined)return false
   writing.current=true
   ++version.current
   setBusy(true)
   setError("")
   try{
     const response=await apiClient.patch<Response>(base+"/world",{...operation,revision:data.revision})
     setData(response.data)
     return true
   }catch(error){
     const response=error as {response?:{data?:{error?:{message?:string}}}}
     setError(response.response?.data?.error?.message??"Não foi possível atualizar as condições do mundo.")
     try{setData((await apiClient.get<Response>(base+"/world")).data)}catch{/* Keep the last confirmed state. */}
     return false
   }finally{writing.current=false;setBusy(false)}
 }

 if(!master)return data.visible?.length ? <div aria-label="Condições do mundo" className={compact?"flex min-w-0 flex-wrap gap-1 text-xs":"flex flex-wrap gap-2 border-b border-border px-3 py-2 text-xs"}>
   {data.visible.map(value=><span key={value.label} className="rounded-lg border border-border px-2 py-1"><strong>{value.label}</strong> · {value.title}</span>)}
 </div>:null

 const state=data.state
 const rules=state?effectiveWorldRules(state.rules,state.locationId):[]
 const locations=catalog.filter(entry=>entry.kind==="location")
 const tables=catalog.filter(entry=>entry.kind==="table"&&entry.data.table)
 const events=[...new Set(rules.map(rule=>rule.event).filter(Boolean))]

 return <section aria-label="Estado do mundo" className={compact?"min-w-0":"grid gap-2 border-b border-border bg-bg px-3 py-2 sm:px-4"}>
   <div className="flex flex-wrap items-center gap-2">
     <button ref={trigger} type="button" className={style} aria-expanded={expanded} aria-controls={panelId} onClick={()=>{setExpanded(!expanded);if(!expanded)void loadCatalog()}}>Estado do mundo</button>
     {!compact&&rules.map(rule=>{
       const value=state?.values.find(item=>worldSlot(item.label)===worldSlot(rule.label))
       return value&&<span key={rule.id} className="rounded-lg border border-border px-2 py-1 text-xs"><strong>{rule.label}</strong> · {value.result.title}</span>
     })}
   </div>
   {expanded&&<div id={panelId} onKeyDown={event=>{if(compact&&event.key==="Escape"&&!event.defaultPrevented){setExpanded(false);trigger.current?.focus()}}}
     className={compact?"absolute inset-x-3 top-full z-30 grid max-h-[65dvh] gap-3 overflow-y-auto rounded-xl border border-border bg-bg p-3 shadow-theme-lg sm:left-auto sm:w-[min(56rem,calc(100vw-1.5rem))]":"grid gap-3 rounded-xl border border-border bg-bg-subtle p-3"}>
     {data.revision===undefined&&<p className="text-sm text-textMuted">Estado do mundo indisponível.</p>}
     <label className="grid max-w-sm gap-1 text-xs">Local atual do grupo
       <Select value={state?.locationId??""} className="input-base" disabled={busy||data.revision===undefined} onChange={event=>void mutate({action:"move",locationId:event.target.value||null})}>
         <option value="">Sem local específico</option>
         {state?.locationId&&!locations.some(entry=>entry.id===state.locationId)&&<option value={state.locationId}>Local indisponível</option>}
         {locations.map(entry=><option key={entry.id} value={entry.id}>{entry.title}</option>)}
       </Select>
     </label>
     <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
       {rules.map(rule=>{
         const value=state?.values.find(item=>worldSlot(item.label)===worldSlot(rule.label))
         const table=tables.find(entry=>entry.id===rule.tableId)?.data.table
         const cells=table?tableWorldLayout(table,rule):null
         const neighbors=table&&cells?worldNeighbors(table,cells,value):[]
         const next=rule.interval&&data.minute!=null?rule.interval-data.minute%rule.interval:null
         return <article key={rule.id} className="grid content-start gap-2 rounded-xl border border-border bg-bg p-3">
           <h3 className="text-sm font-semibold text-textH">{rule.label} <span className="text-xs font-normal text-textMuted">· {rule.shared?"Compartilhado":"Privado"}</span></h3>
           <p className="text-sm text-accent">{value?.result.title??"Aguardando rolagem"}</p>
           {value&&[value.result,value.result.nested].flatMap(result=>result?[<div key={result.tableId} className="text-xs">{result!==value.result&&<strong>{result.title}</strong>}<MarkdownText text={result.body}/></div>]:[])}
           {value?.minute!=null&&data.minute!=null&&<p className="text-xs text-textMuted">Atualizado há {Math.max(0,data.minute-value.minute)} min de jogo</p>}
           {next!==null&&<p className="text-xs text-textMuted">Próxima rolagem em {next} min de jogo</p>}
           {table&&cells&&<details>
             <summary className="cursor-pointer text-xs">Colmeia e transições</summary>
             <PreparationHive cells={cells} rows={table.rows} highlight={neighbors.map(row=>row.id)}
               activeId={value?.result.rowId} disabled={busy} onChoose={rowId=>void mutate({action:"roll",id:rule.id,rowId})}/>
           </details>}
           <button type="button" className={style+" justify-self-start"} disabled={busy} onClick={()=>void mutate({action:"roll",id:rule.id})}>Rolar agora</button>
         </article>
       })}
     </div>
     {events.length>0&&<div className="flex flex-wrap gap-2">{events.map(event=><button key={event} type="button" className={style} disabled={busy} onClick={()=>void mutate({action:"event",event})}>Acionar: {event}</button>)}</div>}
     {!!state?.history.length&&<details className="text-xs">
       <summary className="cursor-pointer">Últimas transições</summary>
       <ul className="mt-2 grid gap-1">{state.history.map((value,index)=><li key={index}>{value.label} → {value.result.title}</li>)}</ul>
     </details>}

     <details className="border-t border-border pt-2" open={editing?true:undefined}>
       <summary className="cursor-pointer text-sm font-medium">Configurar regras</summary>
       <div className="mt-2 grid gap-2">
         <p className="text-xs text-textMuted">Uma regra de local com o mesmo nome substitui a regra geral enquanto o grupo estiver lá.</p>
         {state?.rules.map(rule=><div key={rule.id} className="flex flex-wrap items-center gap-2 text-xs">
           <span className="flex-1">{rule.label} · {rule.locationId ? locations.find(entry=>entry.id===rule.locationId)?.title??"Local indisponível" : "Regra geral"}</span>
           <button className={style} type="button" onClick={()=>setEditing(rule)} disabled={busy}>Editar</button>
           <button className={style+" text-danger"} type="button" disabled={busy} onClick={()=>{if(window.confirm("Remover esta regra de estado?")){if(editing?.id===rule.id)setEditing(undefined);void mutate({action:"remove",id:rule.id})}}}>Remover</button>
         </div>)}
         <button type="button" className={style+" justify-self-start"} disabled={busy||!tables.length} onClick={()=>setEditing(newRule())}>Nova regra</button>
         {!tables.length&&<p className="text-xs text-textMuted">Crie uma tabela com resultados na Biblioteca para montar uma regra.</p>}
         {editing&&<form className="grid gap-3 rounded-xl border border-border bg-bg p-3" onSubmit={async event=>{
           event.preventDefault()
           if(await mutate({action:"rule",...editing}))setEditing(undefined)
         }}>
           <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
             <label className="grid gap-1 text-xs">Nome da condição<input className="input-base" required maxLength={80} placeholder="Clima, maré, alerta…" value={editing.label} onChange={e=>setEditing({...editing,label:e.target.value})}/></label>
             <label className="grid gap-1 text-xs">Região<Select className="input-base" value={editing.locationId??""} onChange={e=>setEditing({...editing,locationId:e.target.value||null})}>
               <option value="">Regra geral</option>{locations.map(entry=><option key={entry.id} value={entry.id}>{entry.title}</option>)}
             </Select></label>
             <label className="grid gap-1 text-xs">Tabela<Select className="input-base" required value={editing.tableId} onChange={e=>setEditing({...editing,tableId:e.target.value})}><option value="">Escolha uma tabela</option>{tables.map(entry=><option key={entry.id} value={entry.id}>{entry.title}{entry.data.table?.format==="hive"?" · Hexagonal":""}</option>)}</Select></label>
             <label className="grid gap-1 text-xs">Intervalo em minutos (0 para desativar)<input className="input-base" type="number" min={0} max={5256000} step={1} required value={editing.interval} onChange={e=>setEditing({...editing,interval:Number(e.target.value)})}/></label>
             <label className="grid gap-1 text-xs">Evento do calendário ou gatilho manual<input className="input-base" maxLength={80} value={editing.event} onChange={e=>setEditing({...editing,event:e.target.value})}/></label>
           </div>
           <label className="flex gap-2 text-xs"><input type="checkbox" checked={editing.onEntry} onChange={e=>setEditing({...editing,onEntry:e.target.checked})}/> Rolar ao mudar de local</label>
           <label className="flex gap-2 text-xs"><input type="checkbox" checked={editing.shared} onChange={e=>setEditing({...editing,shared:e.target.checked})}/> Mostrar o resultado aos jogadores</label>

           <div className="flex gap-2"><button className={style+" bg-accentBg text-accent"} type="submit" disabled={busy}>Salvar regra</button><button className={style} type="button" onClick={()=>setEditing(undefined)}>Cancelar</button></div>
         </form>}
       </div>
     </details>
     {error&&<p role="alert" className="text-xs text-danger">{error}</p>}
   </div>}
 </section>
}

