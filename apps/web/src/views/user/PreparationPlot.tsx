import {Select} from "../../components/ui/Select"
import {MarkdownText} from "../../components/ui/MarkdownText"
import type {PreparedPlot,PlotObjective,NarrativeClock,PreparationEntry} from "../../shared/campaign/preparation"

const statusLabels={pending:"Pendente",achieved:"Alcançado",failed:"Fracassado"}
export function PlotEditor({value,entries,onChange}:{value?:PreparedPlot;entries:PreparationEntry[];onChange:(plot:PreparedPlot)=>void}){
 if(!value)return <button type="button" className="rounded border border-border p-2 text-sm" onClick={()=>onChange({objectives:[],clocks:[]})}>Configurar objetivos e relógios</button>
 const plot=value
 function objective(id:string,patch:Partial<PlotObjective>){onChange({...plot,objectives:plot.objectives.map(o=>o.id===id?{...o,...patch}:o)})}
 function clock(id:string,patch:Partial<NarrativeClock>){onChange({...plot,clocks:plot.clocks.map(c=>c.id===id?{...c,...patch}:c)})}
 return <section className="grid gap-3 rounded-lg border border-border p-3">
  <h3 className="text-sm font-semibold">Objetivos das partes envolvidas</h3>
  {plot.objectives.map(o=><article key={o.id} className="grid gap-2 rounded border border-border p-2">
   <input className="input-base" maxLength={200} value={o.title} onChange={e=>objective(o.id,{title:e.target.value})}/>
   <Select value={o.actorId??""} onChange={e=>objective(o.id,{actorId:e.target.value||undefined})}><option value="">Sem responsável definido</option>{entries.filter(e=>e.kind==="npc"||e.kind==="faction"||e.id===o.actorId).map(e=><option key={e.id} value={e.id}>{e.title}</option>)}</Select>
   <Select value={o.status} onChange={e=>objective(o.id,{status:e.target.value as PlotObjective["status"]})}>{Object.entries(statusLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</Select>
   <textarea className="input-base" rows={2} maxLength={10000} placeholder="Consequência caso o objetivo seja alcançado" value={o.consequence} onChange={e=>objective(o.id,{consequence:e.target.value})}/>
   <button type="button" className="text-xs text-danger" onClick={()=>onChange({...plot,objectives:plot.objectives.filter(x=>x.id!==o.id)})}>Remover objetivo</button>
  </article>)}
  <button type="button" disabled={plot.objectives.length>=50} className="rounded border border-border p-2 text-xs" onClick={()=>onChange({...plot,objectives:[...plot.objectives,{id:crypto.randomUUID(),title:"Novo objetivo",status:"pending",consequence:""}]})}>+ Objetivo</button>
  <h3 className="text-sm font-semibold">Relógios narrativos</h3>
  {plot.clocks.map(c=><article key={c.id} className="grid gap-2 rounded border border-border p-2">
   <input className="input-base" maxLength={200} value={c.title} onChange={e=>clock(c.id,{title:e.target.value})}/>
   <div className="grid grid-cols-2 gap-2"><label className="text-xs">Segmentos<input className="input-base w-full" type="number" min={2} max={24} value={c.segments} onChange={e=>{const segments=Math.max(2,Math.min(24,Math.trunc(Number(e.target.value)||2)));clock(c.id,{segments,filled:Math.min(c.filled,segments)})}}/></label><label className="text-xs">Progresso<input className="input-base w-full" type="number" min={0} max={c.segments} value={c.filled} onChange={e=>clock(c.id,{filled:Math.max(0,Math.min(c.segments,Math.trunc(Number(e.target.value)||0)))})}/></label></div>
   <ClockGraphic clock={c}/>
   <textarea className="input-base" rows={2} maxLength={10000} placeholder="Quando avançar ou regredir" value={c.trigger} onChange={e=>clock(c.id,{trigger:e.target.value})}/>
   <textarea className="input-base" rows={2} maxLength={10000} placeholder="Consequência quando completo" value={c.consequence} onChange={e=>clock(c.id,{consequence:e.target.value})}/>
   <button type="button" className="text-xs text-danger" onClick={()=>onChange({...plot,clocks:plot.clocks.filter(x=>x.id!==c.id)})}>Remover relógio</button>
  </article>)}
  <button type="button" disabled={plot.clocks.length>=30} className="rounded border border-border p-2 text-xs" onClick={()=>onChange({...plot,clocks:[...plot.clocks,{id:crypto.randomUUID(),title:"Novo relógio",segments:6,filled:0,trigger:"",consequence:""}]})}>+ Relógio</button>
 </section>
}
function ClockGraphic({clock}:{clock:NarrativeClock}){
 return <svg viewBox="0 0 100 100" className="h-24 w-24" role="img" aria-label={clock.filled+" de "+clock.segments+" segmentos"}>{Array.from({length:clock.segments},(_,i)=>{const a=i*2*Math.PI/clock.segments-Math.PI/2,b=(i+1)*2*Math.PI/clock.segments-Math.PI/2;return <path key={i} d={`M50 50 L${50+44*Math.cos(a)} ${50+44*Math.sin(a)} A44 44 0 0 1 ${50+44*Math.cos(b)} ${50+44*Math.sin(b)} Z`} className={i<clock.filled?"fill-accent":"fill-bg-subtle"} stroke="currentColor" strokeWidth="1"/>})}</svg>
}
type ProgressChange={targetId:string;delta:number}|{targetId:string;status:PlotObjective["status"]}
export function PlotRead({entry,entries,disabled,onProgress}:{entry:PreparationEntry;entries:PreparationEntry[];disabled?:boolean;onProgress?:(change:ProgressChange)=>void}){
 const plot=entry.data.plot
 if(!plot)return null
 return <section className="grid gap-3 rounded-lg border border-border p-3"><h3 className="text-sm font-semibold">Objetivos e relógios</h3>{plot.objectives.map(o=><article key={o.id} className="grid gap-1 rounded border border-border p-2"><strong className="text-sm">{o.title}</strong><p className="text-xs text-textMuted">{entries.find(e=>e.id===o.actorId)?.title??"Sem responsável"} · {statusLabels[o.status]}</p>{onProgress&&<Select disabled={disabled} value={o.status} onChange={e=>onProgress({targetId:o.id,status:e.target.value as PlotObjective["status"]})}>{Object.entries(statusLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</Select>}<MarkdownText text={o.consequence}/></article>)}<div className="grid gap-2 sm:grid-cols-2">{plot.clocks.map(c=><article key={c.id} className="grid justify-items-center gap-2 rounded border border-border p-2"><strong className="text-center text-sm">{c.title}</strong><ClockGraphic clock={c}/><span className="text-xs">{c.filled}/{c.segments} {c.filled===c.segments?"· Completo":""}</span>{onProgress&&<div className="flex gap-2"><button type="button" disabled={disabled||c.filled===0} className="rounded border border-border px-3 py-1" onClick={()=>onProgress({targetId:c.id,delta:-1})}>−</button><button type="button" disabled={disabled||c.filled===c.segments} className="rounded border border-border px-3 py-1" onClick={()=>onProgress({targetId:c.id,delta:1})}>+</button></div>}<div className="w-full text-xs"><p className="font-semibold">Gatilho</p><MarkdownText text={c.trigger}/><p className="font-semibold">Consequência prevista</p><MarkdownText text={c.consequence}/></div></article>)}</div></section>
}
