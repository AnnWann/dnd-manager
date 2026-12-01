import {useState} from "react"
import {Select} from "../../components/ui/Select"
import {MarkdownText} from "../../components/ui/MarkdownText"
import {SESSION_BLOCK_KINDS,PREPARATION_LABELS,type SessionBlock,type SessionBlockKind,type PreparedSession,type PreparationEntry} from "../../shared/campaign/preparation"
import {PreparationTableRead} from "./PreparationTable"
import {EncounterRead} from "./PreparationEncounter"

const labels:Record<SessionBlockKind,string>={recap:"Recapitulação",narration:"Narração",scene:"Cena",encounter:"Encontro",npc:"NPC",location:"Local",challenge:"Desafio",table:"Tabela",treasure:"Tesouro",note:"Anotação"}
function newBlock(kind:SessionBlockKind):SessionBlock{return {id:crypto.randomUUID(),kind,title:labels[kind],body:"",optional:false}}
export function SessionPlanEditor({value,entries,onChange}:{value?:PreparedSession;entries:PreparationEntry[];onChange:(value:PreparedSession)=>void}){
 const [nextKind,setNextKind]=useState<SessionBlockKind>("scene")
 const [dragged,setDragged]=useState<string>()
 const [query,setQuery]=useState("")
 if(!value)return <button type="button" className="rounded border border-border p-2 text-sm" onClick={()=>onChange({summary:"",blocks:[newBlock("recap")]})}>Configurar roteiro da sessão</button>
 const plan=value
 function patch(id:string,change:Partial<SessionBlock>){onChange({...plan,blocks:plan.blocks.map(b=>b.id===id?{...b,...change}:b)})}
 function move(id:string,to:number){const from=plan.blocks.findIndex(b=>b.id===id);if(from<0||to<0||to>=plan.blocks.length||from===to)return;const blocks=[...plan.blocks];const [block]=blocks.splice(from,1);blocks.splice(to,0,block);onChange({...plan,blocks})}
 return <section className="grid gap-3 rounded-lg border border-border p-3">
  <header><h3 className="text-sm font-semibold text-textH">Roteiro da sessão</h3><p className="text-xs text-textMuted">Organize situações e opções, sem exigir uma ordem linear.</p></header>
  <label className="grid gap-1 text-xs">Resumo e objetivos<textarea className="input-base" rows={3} maxLength={20000} value={plan.summary} onChange={e=>onChange({...plan,summary:e.target.value})}/></label>
  <input className="input-base" placeholder="Filtrar registros para vincular" value={query} onChange={e=>setQuery(e.target.value)}/>
  {plan.blocks.map((block,index)=><article key={block.id} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(dragged)move(dragged,index);setDragged(undefined)}} className="grid gap-2 rounded-lg border border-border bg-bg-subtle p-2">
   <div className="flex flex-wrap items-center gap-2"><span draggable onDragStart={e=>{setDragged(block.id);e.dataTransfer.setData("text/plain",block.id);e.dataTransfer.effectAllowed="move"}} onDragEnd={()=>setDragged(undefined)} className="cursor-grab select-none text-textMuted" title="Arrastar bloco">⠿</span><span className="text-xs text-textMuted">{index+1}</span><Select aria-label="Tipo de bloco" value={block.kind} onChange={e=>patch(block.id,{kind:e.target.value as SessionBlockKind})}>{SESSION_BLOCK_KINDS.map(k=><option key={k} value={k}>{labels[k]}</option>)}</Select><button type="button" aria-label="Mover para cima" disabled={index===0} onClick={()=>move(block.id,index-1)}>↑</button><button type="button" aria-label="Mover para baixo" disabled={index===plan.blocks.length-1} onClick={()=>move(block.id,index+1)}>↓</button><button type="button" className="text-xs" disabled={plan.blocks.length>=100} onClick={()=>{const blocks=[...plan.blocks];blocks.splice(index+1,0,{...block,id:crypto.randomUUID()});onChange({...plan,blocks})}}>Duplicar</button><button type="button" className="text-xs text-danger" onClick={()=>onChange({...plan,blocks:plan.blocks.filter(b=>b.id!==block.id)})}>Remover</button></div>
   <input className="input-base" aria-label="Título do bloco" maxLength={200} value={block.title} onChange={e=>patch(block.id,{title:e.target.value})}/>
   <textarea className="input-base" rows={3} maxLength={20000} placeholder="Descrição, gatilho, diálogo, notas ou condições" value={block.body} onChange={e=>patch(block.id,{body:e.target.value})}/>
   <Select aria-label="Registro relacionado" value={block.referenceId??""} onChange={e=>patch(block.id,{referenceId:e.target.value||undefined})}><option value="">Sem referência</option>{block.referenceId&&!entries.some(e=>e.id===block.referenceId)&&<option value={block.referenceId}>Registro indisponível ou arquivado</option>}{entries.filter(e=>e.id===block.referenceId||e.title.toLowerCase().includes(query.toLowerCase())).map(e=><option key={e.id} value={e.id}>{e.title} · {PREPARATION_LABELS[e.kind]}</option>)}</Select>
   <label className="flex gap-2 text-xs"><input type="checkbox" checked={block.optional} onChange={e=>patch(block.id,{optional:e.target.checked})}/> Bloco opcional / condicionado às decisões dos jogadores</label>
  </article>)}
  <div className="flex flex-wrap gap-2"><Select value={nextKind} onChange={e=>setNextKind(e.target.value as SessionBlockKind)}>{SESSION_BLOCK_KINDS.map(k=><option key={k} value={k}>{labels[k]}</option>)}</Select><button type="button" disabled={plan.blocks.length>=100} className="rounded border border-border px-3 py-2 text-xs" onClick={()=>onChange({...plan,blocks:[...plan.blocks,newBlock(nextKind)]})}>+ Adicionar bloco</button></div>
 </section>
}
export function SessionPlanRead({entry,entries,campaignId,onNavigate}:{entry:PreparationEntry;entries:PreparationEntry[];campaignId:string;onNavigate:(id:string)=>void}){
 const [active,setActive]=useState<string>()
 const [expanded,setExpanded]=useState(false)
 const plan=entry.data.sessionPlan
 if(!plan)return null
 const chosen=plan.blocks.find(b=>b.id===active)??plan.blocks[0]
 const reference=entries.find(e=>e.id===chosen?.referenceId&&!e.archived)
 return <section className="grid gap-3 rounded-lg border border-border p-3">
  <header><h3 className="text-sm font-semibold text-textH">Roteiro · {plan.blocks.length} blocos</h3><MarkdownText text={plan.summary}/></header>
  <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
   <nav aria-label="Blocos da sessão" className="grid content-start gap-1">{plan.blocks.map((block,index)=><button key={block.id} type="button" aria-pressed={chosen?.id===block.id} onClick={()=>{setActive(block.id);setExpanded(false)}} className={`rounded border border-border p-2 text-left ${chosen?.id===block.id?"game-selected":"bg-bg-subtle"}`}><div className="text-xs text-textMuted">{index+1} · {labels[block.kind]}{block.optional?" · Opcional":""}</div><strong className="break-words text-sm">{block.title}</strong></button>)}</nav>
   <article className="grid min-w-0 content-start gap-2 rounded border border-border bg-bg-subtle p-3">{chosen?<><h4 className="text-base font-semibold">{chosen.title}</h4><MarkdownText text={chosen.body} emptyFallback="Sem notas."/> {reference?<><div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2"><strong className="text-sm">{reference.title}</strong><button type="button" className="text-xs text-accent" onClick={()=>onNavigate(reference.id)}>Abrir registro</button><button type="button" className="text-xs text-accent" onClick={()=>setExpanded(v=>!v)}>{expanded?"Recolher":"Consultar aqui"}</button></div>{expanded&&<MarkdownText text={reference.body}/>} {reference.kind==="table"&&reference.data.table&&<PreparationTableRead key={reference.id+":"+reference.revision} campaignId={campaignId} entry={reference} onNavigate={onNavigate}/>} {reference.kind==="encounter"&&reference.data.encounter&&<EncounterRead campaignId={campaignId} entry={reference}/>}</>:chosen.referenceId?<p className="text-xs text-danger">Referência arquivada ou indisponível.</p>:null}</>:<p className="text-xs text-textMuted">Nenhum bloco preparado.</p>}</article>
  </div>
 </section>
}
