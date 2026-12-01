import {useEffect,useState} from "react"
import {Link,useParams,useLocation} from "react-router-dom"
import {apiClient} from "../../api/api-client"
import {MarkdownText} from "../../components/ui/MarkdownText"
import {Select} from "../../components/ui/Select"
import {PREPARATION_LABELS,type PreparationEntry} from "../../shared/campaign/preparation"
import {BLOCK_STATUSES,type PreparationRun,type BlockStatus} from "../../shared/campaign/preparationRuns"
import {DungeonRead} from "./PreparationDungeon"
import {CalendarRead} from "./PreparationCalendar"
import {PlotRead} from "./PreparationPlot"
import {EncounterRead} from "./PreparationEncounter"
import {WorldFieldsRead} from "./PreparationWorldFields"
const labels:Record<BlockStatus,string>={pending:"Pendente",active:"Em andamento",completed:"Concluído",skipped:"Ignorado"}
export function PreparationRunView(){const {campaignId="",runId=""}=useParams();return <RunWorkspace key={campaignId+":"+runId} campaignId={campaignId} runId={runId}/>}
function RunWorkspace({campaignId,runId}:{campaignId:string;runId:string}){
 const location=useLocation()
 const preparationPath=(location.pathname.startsWith("/session/")?"/session/":"/user/campaigns/")+encodeURIComponent(campaignId)+"/preparation"
 const sessionBase="/session/"+encodeURIComponent(campaignId)
 const base="/campaigns/"+encodeURIComponent(campaignId)+"/preparation"
 const [run,setRun]=useState<PreparationRun>()
 const [entries,setEntries]=useState<PreparationEntry[]>([])
 const [note,setNote]=useState("")
 const [summary,setSummary]=useState("")
 const [query,setQuery]=useState("")
 const [lookup,setLookup]=useState<string>()
 const [localBlock,setLocalBlock]=useState<string>()
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState("")
 async function reload(){setBusy(true);try{const [r,e]=await Promise.all([apiClient.get<{run:PreparationRun}>(base+"/runs",{params:{id:runId}}),apiClient.get<{entries:PreparationEntry[]}>(base)]);setRun(r.data.run);setEntries(e.data.entries);setSummary(r.data.run.progress.summary);setError("")}catch{setError("Não foi possível acessar a condução.")}finally{setBusy(false)}}
 useEffect(()=>{void reload()},[base,runId])
 async function operate(operation:Record<string,unknown>){if(!run||busy||run.status!=="ACTIVE")return false;setBusy(true);setError("");try{const r=await apiClient.patch<{run:PreparationRun}>(base+"/runs",{id:run.id,revision:run.revision,operation});setRun(r.data.run);return true}catch{setError("Operação não confirmada. Atualize a condução para verificar o estado antes de repetir.");return false}finally{setBusy(false)}}
 const chosen=run?.snapshot.plan.blocks.find(b=>b.id===(run.status==="FINISHED"?localBlock:run.progress.activeBlockId))??run?.snapshot.plan.blocks[0]
 const reference=entries.find(e=>e.id===chosen?.referenceId&&!e.archived)
 const preview=entries.find(e=>e.id===lookup&&!e.archived)??reference
 const closed=run?.status==="FINISHED"
 const disabled=busy||closed
 const done=run?.snapshot.plan.blocks.filter(b=>["completed","skipped"].includes(run.progress.statuses[b.id])).length??0
 const events=run?.progress.events??[]
 return <div className="grid min-w-0 gap-3">
  <header className="flex flex-wrap items-center justify-between gap-2">
   <div><Link to={preparationPath} className="text-xs text-accent">Central do mestre</Link><h1 className="text-xl font-semibold">{run?.snapshot.title??"Condução da sessão"}</h1><p className="text-xs text-textMuted">{closed?"Encerrada":"Condução narrativa"} · roteiro original revisão {run?.planRevision??"—"}</p></div>
   <div className="flex flex-wrap gap-2">{[["Missões","missions"],["Inventário do grupo","party-inventory"],["Recompensas no chão","ground-inventory"]].map(([label,path])=><Link key={path} to={sessionBase+"/"+path} target="_blank" rel="noopener noreferrer" className="rounded border border-border p-2 text-xs">{label} ↗</Link>)}<Link to={"/session/"+encodeURIComponent(campaignId)+"/initiative"} target="_blank" rel="noopener noreferrer" className="rounded border border-border p-2 text-xs">Iniciativa ↗</Link><button disabled={busy} className="rounded border border-border p-2 text-xs" onClick={()=>{if(!run||summary===run.progress.summary||window.confirm("Descartar resumo não salvo?"))void reload()}}>Atualizar</button></div>
  </header>
  {error&&<p role="alert" className="text-sm text-danger">{error}</p>}
  {run&&<>
   <div className="grid gap-2 lg:grid-cols-[220px_minmax(0,1fr)_260px]">
    <nav className="grid content-start gap-1 rounded-lg border border-border p-2"><strong className="text-xs">Roteiro · {done}/{run.snapshot.plan.blocks.length} tratados</strong>{run.snapshot.plan.blocks.map(b=><button key={b.id} disabled={busy} aria-pressed={chosen?.id===b.id} className={`rounded border border-border p-2 text-left ${chosen?.id===b.id?"game-selected":"bg-bg-subtle"}`} onClick={()=>{setLookup(undefined);if(closed)setLocalBlock(b.id);else void operate({type:"select",blockId:b.id})}}><div className="text-xs text-textMuted">{labels[run.progress.statuses[b.id]??"pending"]}{b.optional?" · Opcional":""}</div><strong className="break-words text-sm">{b.title}</strong></button>)}</nav>
    <main className="grid min-w-0 content-start gap-3 rounded-lg border border-border p-3">
     {chosen&&<><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">{chosen.title}</h2><Select aria-label="Estado do bloco" disabled={disabled} value={run.progress.statuses[chosen.id]??"pending"} onChange={e=>void operate({type:"status",blockId:chosen.id,status:e.target.value})}>{BLOCK_STATUSES.map(s=><option key={s} value={s}>{labels[s]}</option>)}</Select></div><MarkdownText text={chosen.body}/></>}
     {preview&&<section className="grid gap-2 rounded-lg border border-border bg-bg-subtle p-2"><h3 className="font-semibold">{preview.title}</h3><WorldFieldsRead entry={preview} entries={entries} onNavigate={setLookup}/><MarkdownText text={preview.body}/>{preview.data.dungeon&&<DungeonRead key={preview.id} entry={preview} entries={entries} campaignId={campaignId} onNavigate={setLookup} disabled={disabled} onProgress={closed?undefined:async change=>{if(await operate({type:"dungeonProgress",entryId:preview.id,entryRevision:preview.revision,...change,...(chosen?{blockId:chosen.id}:{})})){try{const r=await apiClient.get<{entries:PreparationEntry[]}>(base);setEntries(r.data.entries)}catch{setError("Exploração registrada. Atualize a enciclopédia.")}}}} onRollTable={closed?undefined:tableId=>void operate({type:"rollTable",tableId,...(chosen?{blockId:chosen.id}:{})})}/>} {preview.data.calendar&&<CalendarRead entry={preview} entries={entries} onNavigate={setLookup} disabled={disabled} onProgress={closed?undefined:async change=>{if(await operate({type:"calendarProgress",entryId:preview.id,entryRevision:preview.revision,...change,...(chosen?{blockId:chosen.id}:{})})){try{const r=await apiClient.get<{entries:PreparationEntry[]}>(base);setEntries(r.data.entries)}catch{setError("Tempo registrado. Atualize a enciclopédia.")}}}}/>}{preview.data.plot&&<PlotRead entry={preview} entries={entries} disabled={disabled} onProgress={closed?undefined:async change=>{if(await operate({type:"plotProgress",entryId:preview.id,entryRevision:preview.revision,...change,...(chosen?{blockId:chosen.id}:{})})){try{const r=await apiClient.get<{entries:PreparationEntry[]}>(base);setEntries(r.data.entries)}catch{setError("Progresso registrado. Atualize a enciclopédia.")}}}}/>}{!closed&&preview.data.encounter&&<>
      <EncounterRead campaignId={campaignId} entry={preview} newTab/>
      <p className="text-xs text-textMuted">Para lançar no mapa e na iniciativa juntos, abra Compêndio → Encontros preparados na extensão Owlbear da sala vinculada.</p>
     </>}{!closed&&preview.data.table&&<button disabled={disabled} className="rounded bg-accentBg p-2 text-xs text-accent" onClick={()=>void operate({type:"rollTable",tableId:preview.id,...(chosen?{blockId:chosen.id}:{})})}>Rolar tabela e registrar resultado</button>}</section>}
     {!closed&&<section className="grid gap-2"><label className="text-xs">Registrar acontecimento<textarea className="input-base w-full" rows={3} maxLength={10000} value={note} onChange={e=>setNote(e.target.value)}/></label><button disabled={disabled||!note.trim()} className="rounded border border-border p-2 text-xs" onClick={async()=>{if(await operate({type:"note",text:note,...(chosen?{blockId:chosen.id}:{})}))setNote("")}}>Registrar no diário</button></section>}
    </main>
    <aside className="grid content-start gap-2 rounded-lg border border-border p-2"><strong className="text-sm">Consulta rápida</strong><input className="input-base" placeholder="Buscar registro" value={query} onChange={e=>setQuery(e.target.value)}/>{entries.filter(e=>!e.archived&&e.title.toLowerCase().includes(query.toLowerCase())).slice(0,30).map(e=><button key={e.id} className="rounded border border-border p-2 text-left text-xs" onClick={()=>setLookup(e.id)}>{e.title} · {PREPARATION_LABELS[e.kind]}</button>)}<button className="text-xs text-accent" onClick={()=>setLookup(undefined)}>Voltar ao contexto do bloco</button></aside>
   </div>
   <section className="grid gap-2 rounded-lg border border-border p-3"><h3 className="font-semibold">Diário de acontecimentos</h3>{events.length===0&&<p className="text-xs text-textMuted">Nenhum acontecimento registrado.</p>}{[...events].reverse().map(event=><article key={event.id} className="rounded border border-border p-2"><p className="text-xs text-textMuted">{new Date(event.at).toLocaleString("pt-BR")} · {run.snapshot.plan.blocks.find(b=>b.id===event.blockId)?.title??"Geral"} · {event.kind==="status"?"Estado":event.kind==="table"?"Tabela":event.kind==="plot"?"Trama":event.kind==="calendar"?"Calendário":event.kind==="dungeon"?"Exploração":"Anotação"}</p><MarkdownText text={event.kind==="status"?labels[event.text as BlockStatus]??event.text:event.text}/></article>)}</section>
   <section className="grid gap-2 rounded-lg border border-border p-3"><h3 className="font-semibold">Resumo do que aconteceu</h3>{closed?<MarkdownText text={run.progress.summary}/>:<><textarea className="input-base" rows={5} maxLength={30000} value={summary} onChange={e=>setSummary(e.target.value)}/><div className="flex flex-wrap justify-end gap-2"><button disabled={disabled||summary===run.progress.summary} className="rounded border border-border p-2 text-xs" onClick={()=>void operate({type:"summary",text:summary})}>Salvar resumo</button><button disabled={disabled||summary!==run.progress.summary||!!note.trim()} className="rounded bg-accentBg p-2 text-xs text-accent" onClick={()=>{if(window.confirm("Encerrar este registro de condução? O combate e a sessão mecânica não serão alterados."))void operate({type:"finish"})}}>Encerrar condução</button></div></>}</section>
  </>}
 </div>
}
