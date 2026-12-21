import { PreparationBoard } from "./PreparationBoard"
import { PreparationNpcSheet } from "./PreparationNpcSheet"
import { SessionPlanRead } from "./PreparationSessionPlan"
import { useInitiativeSession } from "../../hooks/useInitiativeSession"
import { advanceInitiativeTurn, initiativeEntryDisplayName, startInitiativeCombat } from "../../models/initiative/Initiative"
import { CampaignClock } from "../../features/session/CampaignClock"
import { ArrowLeft, BookOpen, ChevronRight, Compass, Dice5, FileText, MapPin, Pin, RefreshCw, ScrollText, Swords, Wrench, X } from "lucide-react"
import {useEffect,useRef,useState} from "react"
import {Link,useParams,useLocation} from "react-router-dom"
import {apiClient} from "../../api/api-client"
import {MarkdownText} from "../../components/ui/MarkdownText"
import {Select} from "../../components/ui/Select"
import {PREPARATION_LABELS,preparationTargets,tableRanges,type PreparationEntry} from "../../shared/campaign/preparation"
import type {WorldState} from "../../shared/campaign/preparationWorld"
import {BLOCK_STATUSES,type PreparationRun,type BlockStatus} from "../../shared/campaign/preparationRuns"
import {DungeonRead} from "./PreparationDungeon"
import {CalendarRead} from "./PreparationCalendar"
import {PlotRead} from "./PreparationPlot"
import {EncounterRead} from "./PreparationEncounter"
import {WorldFieldsRead} from "./PreparationWorldFields"
const panel = "min-w-0 rounded-2xl border border-border bg-bg p-4 sm:p-5"
const control = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border px-3 text-sm font-medium text-textH transition-colors hover:bg-bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"

function readPins(key: string): string[] {
 try {
   const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "[]")
   return Array.isArray(stored) ? [...new Set(stored.filter((value): value is string => typeof value === "string"))] : []
 } catch { return [] }
}

const labels:Record<BlockStatus,string>={pending:"Pendente",active:"Em andamento",completed:"Concluído",skipped:"Ignorado"}
export function PreparationRunView(){const {campaignId="",runId=""}=useParams();return <RunWorkspace key={campaignId+":"+runId} campaignId={campaignId} runId={runId}/>}
function RunWorkspace({campaignId,runId}:{campaignId:string;runId:string}){
 const location=useLocation()
 const preparationPath=(location.pathname.startsWith("/session/")?"/session/":"/user/campaigns/")+encodeURIComponent(campaignId)+"/preparation"
 const sessionBase="/session/"+encodeURIComponent(campaignId)
 const base="/campaigns/"+encodeURIComponent(campaignId)+"/preparation"
 const [showBoard,setShowBoard]=useState<boolean>()
 const [run,setRun]=useState<PreparationRun>()
 const [entries,setEntries]=useState<PreparationEntry[]>([])
 const [notes,setNotes]=useState<Record<string,string>>({})
 const [summary,setSummary]=useState("")
 const [query,setQuery]=useState("")
 const [lookup,setLookup]=useState<string>()
 const [mapId,setMapId]=useState<string>()
 const [tool,setTool]=useState<"map"|"notes"|"references"|"initiative">("map")
 const [exploring,setExploring]=useState(false)
 const [roomTarget,setRoomTarget]=useState<HTMLDivElement|null>(null)
 const [roomNavigation,setRoomNavigation]=useState<HTMLDivElement|null>(null)
 const inSession=location.pathname.startsWith("/session/")
 const [tableQuery,setTableQuery]=useState("")
 const [tableId,setTableId]=useState("")
 const [worldTableIds,setWorldTableIds]=useState<string[]>([])
 const pinKey = "dnd-manager:prep-pins:" + campaignId
 const [pins,setPins]=useState(() => readPins(pinKey))
 const dialog=useRef<HTMLDialogElement>(null)
 function togglePin(id: string) {
   const next = pins.includes(id) ? pins.filter(value => value !== id) : [...pins, id]
   setPins(next)
   try { localStorage.setItem(pinKey, JSON.stringify(next)) } catch { /* Pins remain usable in memory. */ }
 }
 function openRecord(id: string) {
   if (!entries.some(entry => entry.id === id && !entry.archived)) return
   setLookup(id)
   if (!dialog.current?.open) dialog.current?.showModal()
 }
 const [localBlock,setLocalBlock]=useState<string>()
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState("")
 async function reload(){setBusy(true);try{const [r,e]=await Promise.all([apiClient.get<{run:PreparationRun}>(base+"/runs",{params:{id:runId}}),apiClient.get<{entries:PreparationEntry[]}>(base)]);setRun(r.data.run);setEntries(e.data.entries);setSummary(r.data.run.progress.summary);setError("")}catch{setError("Não foi possível acessar a condução.")}finally{setBusy(false)}}
 useEffect(()=>{void reload()},[base,runId])
 async function operate(operation:Record<string,unknown>){if(!run||busy||run.status!=="ACTIVE")return false;setBusy(true);setError("");try{const r=await apiClient.patch<{run:PreparationRun}>(base+"/runs",{id:run.id,revision:run.revision,operation});setRun(r.data.run);return true}catch{setError("Operação não confirmada. Atualize a condução para verificar o estado antes de repetir.");return false}finally{setBusy(false)}}
 useEffect(()=>{
   let active=true
   async function refreshWorldTables(){
     if(document.hidden)return
     try{
       const {data}=await apiClient.get<{state?:WorldState}>(base+"/world")
       if(active)setWorldTableIds(data.state?.rules.map(rule=>rule.tableId)??[])
     }catch{/* Keep the last confirmed world configuration. */}
   }
   void refreshWorldTables()
   const timer=window.setInterval(refreshWorldTables,20000)
   window.addEventListener("focus",refreshWorldTables)
   function refreshCalendar(event:Event){
     if((event as CustomEvent<string>).detail!==campaignId)return
     void apiClient.get<{entries:PreparationEntry[]}>(base).then(response=>{
       if(active)setEntries(response.data.entries)
     }).catch(()=>{if(active)setError("Atualize a condução para consultar o calendário.")})
   }
   window.addEventListener("preparation-calendar-updated",refreshCalendar)
   return ()=>{active=false;window.clearInterval(timer);window.removeEventListener("focus",refreshWorldTables);window.removeEventListener("preparation-calendar-updated",refreshCalendar)}
 },[base,campaignId])
 const liveEntries=entries.filter(entry=>!entry.archived)
 const tables=liveEntries.filter(entry=>entry.data.table)
 const tableIds=new Set(tables.map(entry=>entry.id))
 const blocks=run?.snapshot.plan.blocks??[]
 const tableBlocks=blocks.filter(block=>block.kind==="table"&&block.referenceId&&tableIds.has(block.referenceId))
 const shownScenes=blocks.filter(block=>!tableBlocks.includes(block))
 const activeBlockId=run?.status==="FINISHED"?localBlock:run?.progress.activeBlockId
 const chosen=shownScenes.find(block=>block.id===activeBlockId)??shownScenes[0]
 const noteKey=chosen?.id??""
 const note=notes[noteKey]??""
 const setNote=(text:string)=>setNotes(current=>({...current,[noteKey]:text}))
 const reference=entries.find(e=>e.id===chosen?.referenceId&&!e.archived)
 const preview=entries.find(e=>e.id===lookup&&!e.archived)
 const linked=reference
   ? [...new Set([...reference.data.links,...(reference.data.relations??[]).map(relation=>relation.targetId),
       ...liveEntries.filter(entry=>entry.data.links.includes(reference.id)||entry.data.relations?.some(relation=>relation.targetId===reference.id)).map(entry=>entry.id)])]
       .filter(id=>id!==reference.id)
       .flatMap(id=>{const entry=liveEntries.find(candidate=>candidate.id===id);return entry?[entry]:[]})
   : []
 const pinned=pins.flatMap(id=>{const entry=liveEntries.find(candidate=>candidate.id===id);return entry&&!entry.data.table?[entry]:[]})
 const plan=liveEntries.find(entry=>entry.id===run?.planId)
 const planTargets=new Set([
   reference?.id,
   ...linked.map(entry=>entry.id),
   ...(plan?preparationTargets(plan.data):[]),
   ...(run?.snapshot.plan.blocks.map(block=>block.referenceId)??[]),
 ])
 const dungeons=liveEntries.filter(entry=>entry.data.dungeon)
 const relevantMaps=dungeons.filter(entry=>planTargets.has(entry.id)
   || entry.data.dungeon?.rooms.some(room=>planTargets.has(room.roomId)||room.references.some(id=>planTargets.has(id))))
 const activeMap=dungeons.find(entry=>entry.id===mapId)??relevantMaps[0]
 const contextual=[...(reference?[reference]:[]),...linked].filter(entry=>!pins.includes(entry.id)&&(
   entry.id!==activeMap?.id&&(entry.data.calendar || entry.data.plot || entry.data.dungeon || entry.data.encounter)
 ))
 const matches=query.trim()?liveEntries.filter(entry=>entry.title.toLowerCase().includes(query.trim().toLowerCase())).slice(0,30):[]
 const normalizeSearch=(value:string)=>value.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim()
 const manualTables=tables.filter(entry=>!worldTableIds.includes(entry.id))
 const tableMatches=manualTables.filter(entry=>normalizeSearch(entry.title).includes(normalizeSearch(tableQuery)))
 const pinnedTables=tableMatches.filter(entry=>pins.includes(entry.id))
 const sessionTables=tableMatches.filter(entry=>!pins.includes(entry.id)&&planTargets.has(entry.id))
 const otherTables=tableMatches.filter(entry=>!pins.includes(entry.id)&&!planTargets.has(entry.id))
 const selectedTable=tableMatches.find(entry=>entry.id===tableId)
   ??tableMatches.find(entry=>entry.id===tableBlocks.find(block=>block.id===activeBlockId)?.referenceId)
   ??pinnedTables[0]??sessionTables[0]??otherTables[0]
 const tableInstructions=tableBlocks.find(block=>block.referenceId===selectedTable?.id)?.body
   ??plan?.data.sessionPlan?.blocks.find(block=>block.kind==="table"&&block.referenceId===selectedTable?.id)?.body
 const closed=run?.status==="FINISHED"
 const disabled=busy||closed
 const done=shownScenes.filter(block=>["completed","skipped"].includes(run?.progress.statuses[block.id]??"pending")).length
 const events=run?.progress.events??[]
 const recentRoll=[...events].reverse().find(event=>event.kind==="table")
 function rollTable(id:string){
   return operate({type:"rollTable",tableId:id,...(chosen?{blockId:chosen.id}:{})})
 }
 function dungeonView(entry:PreparationEntry,shield=false){
   return <DungeonRead key={entry.id} entry={entry} entries={entries} campaignId={campaignId} onNavigate={openRecord}
     disabled={disabled}
     roomPanel={shield?{target:roomTarget,navigation:roomNavigation,onOpen:()=>setExploring(true)}:undefined}
     onProgress={closed?undefined:async change=>{
       if(!await operate({type:"dungeonProgress",entryId:entry.id,entryRevision:entry.revision,...change,...(chosen?{blockId:chosen.id}:{})}))return
       try{
         const response=await apiClient.get<{entries:PreparationEntry[]}>(base)
         setEntries(response.data.entries)
       }catch{setError("Exploração registrada. Atualize a enciclopédia.")}
     }}
     onRollTable={closed?undefined:tableId=>void rollTable(tableId)}/>
 }
 const recordButton=(entry: PreparationEntry)=> <button key={entry.id} type="button" onClick={()=>openRecord(entry.id)}
   className="group flex w-full min-w-0 items-center gap-2.5 rounded-xl border border-border bg-bg-subtle p-2.5 text-left hover:border-accentBorder">
   <FileText size={16} className="shrink-0 text-accent" aria-hidden="true"/>
   <span className="min-w-0 flex-1 break-words"><strong className="block text-sm text-textH">{entry.title}</strong><span className="text-xs text-textMuted">{PREPARATION_LABELS[entry.kind]}</span></span>
   <ChevronRight size={15} className="shrink-0 text-textMuted" aria-hidden="true"/>
 </button>

 return <div className="mx-auto grid w-full min-w-0 max-w-[1800px] gap-5 pb-6" data-preparation-shield>
  <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
   <div className="min-w-0">
    <Link to={preparationPath} className="inline-flex items-center gap-1.5 text-sm text-accent"><ArrowLeft size={15}/> Central do Mestre</Link>
    <h1 className="mt-2 break-words text-3xl font-semibold tracking-tight text-textH">{run?.snapshot.title??"Escudo do Mestre"}</h1>
    <p className="mt-1 text-sm text-textMuted">{closed?"Condução encerrada":"Escudo do Mestre"}</p>
   </div>
   <div className="flex flex-wrap gap-2">
    {run&&<button type="button" className={control} aria-pressed={showBoard??!run.planId} onClick={()=>setShowBoard(!(showBoard??!run.planId))}>{(showBoard??!run.planId)?"Recolher quadro":"Abrir quadro de nós"}</button>}
    {run&&<a href="#preparation-run-tools" className={control+" border-accentBorder bg-accentBg text-accent"} onClick={()=>setTool("initiative")}><Swords size={16}/> Abrir iniciativa</a>}
    <Link to={preparationPath+"?view=library"} className={control}><BookOpen size={16}/> Biblioteca</Link>
    <button type="button" disabled={busy} className={control} onClick={()=>{if(!run||summary===run.progress.summary||window.confirm("Descartar resumo não salvo?"))void reload()}}><RefreshCw size={16}/> Atualizar</button>
   </div>
  </header>
  {!location.pathname.startsWith("/session/")&&<CampaignClock campaignId={campaignId} master library={preparationPath+"?view=library"}/>}
  {error&&<p role="alert" className="rounded-xl border border-border bg-bg-subtle p-3 text-sm text-danger">{error}</p>}
  {!run&&busy&&<p role="status" className="text-sm text-textMuted">Carregando condução…</p>}
  {run&&<>
   {(showBoard??!run.planId)&&<PreparationBoard campaignId={campaignId} entries={entries} nodes={run.progress.board??[]}
     onEntries={updates=>setEntries(old=>[...updates,...old.filter(e=>!updates.some(u=>u.id===e.id))])}
     onOpen={openRecord} disabled={busy} readOnly={closed} onOperation={operate}
     renderActions={entry=><>
       {entry.kind==="npc"&&entry.data.creatureId&&<button className={control} onClick={()=>openRecord(entry.id)}>Consultar ficha</button>}
       {entry.data.table&&!closed&&!worldTableIds.includes(entry.id)&&<button className={control} disabled={busy} onClick={()=>void rollTable(entry.id)}>Rolar no diário</button>}
       {entry.data.encounter&&!closed&&<EncounterRead campaignId={campaignId} entry={entry} newTab/>}
     </>}/>}
   <div className={!run.planId&&!activeMap?"grid gap-4":"grid min-w-0 items-start gap-4 md:grid-cols-[minmax(155px,210px)_minmax(0,1fr)] lg:grid-cols-[minmax(155px,1fr)_minmax(0,3fr)_minmax(225px,1.45fr)]"}>
    <aside hidden={!run.planId&&!activeMap} className={panel+" grid gap-3 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto"} aria-label="Navegação da sessão">
     {shownScenes.length>0&&<nav className="grid gap-3" aria-label="Cenas do roteiro">
      <div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-sm font-semibold text-textH"><ScrollText size={17} className="text-accent"/> Roteiro</h2><span className="text-xs text-textMuted">{done}/{shownScenes.length} tratados</span></div>
      <div className="grid gap-2">
       {shownScenes.map(block=><button type="button" key={block.id} disabled={busy} aria-pressed={chosen?.id===block.id}
        className={`min-w-0 rounded-xl border p-3 text-left ${chosen?.id===block.id?"border-accentBorder bg-accentBg":"border-border bg-bg-subtle hover:border-accentBorder"}`}
        onClick={()=>{setExploring(false);if(closed)setLocalBlock(block.id);else if(chosen?.id!==block.id)void operate({type:"select",blockId:block.id})}}>
        <strong className="block max-w-52 break-words text-sm text-textH">{block.title}</strong>
        <span className="text-xs text-textMuted">{labels[run.progress.statuses[block.id]??"pending"]}{block.optional?" · Opcional":""}</span>
       </button>)}
      </div>
     </nav>}
     <div ref={setRoomNavigation} hidden={!activeMap}/>
    </aside>

    <section hidden={!run.planId&&!activeMap} className={panel+" order-first grid content-start gap-4 md:order-none"} aria-label="Cena em jogo">
     {chosen&&(!exploring||!activeMap)&&<section aria-labelledby="current-scene" className="grid gap-3 rounded-xl border border-border bg-bg-subtle p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
       <p className="flex items-center gap-2 text-sm font-medium text-accent"><MapPin size={15}/> {closed?"Cena consultada":"Cena em foco"}</p>
       <Select aria-label="Estado do bloco" disabled={disabled} value={run.progress.statuses[chosen.id]??"pending"} onChange={e=>void operate({type:"status",blockId:chosen.id,status:e.target.value})}>{BLOCK_STATUSES.map(status=><option key={status} value={status}>{labels[status]}</option>)}</Select>
      </div>
      <h2 id="current-scene" className="break-words text-2xl font-semibold tracking-tight text-textH sm:text-3xl">{chosen.title}</h2>
      <MarkdownText text={chosen.body}/>
      {reference&&<button type="button" className={control+" justify-self-start"} onClick={()=>openRecord(reference.id)}><FileText size={16}/> Abrir referência</button>}
     </section>}
     {exploring&&activeMap&&<div className="flex flex-wrap items-center justify-between gap-2">
      <p className="flex items-center gap-2 text-sm font-medium text-accent"><Compass size={16}/> {activeMap.title}</p>
      {chosen&&<button type="button" className={control} onClick={()=>setExploring(false)}>Voltar ao roteiro</button>}
     </div>}
     <div ref={setRoomTarget} hidden={!exploring||!activeMap}/>
    </section>

    <aside id="preparation-run-tools" tabIndex={-1} className={panel+" grid scroll-mt-4 content-start gap-4 md:col-span-2 lg:sticky lg:top-4 lg:col-span-1 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto"} aria-label="Ferramentas da sessão">
     <h2 className="flex items-center gap-2 font-semibold text-textH"><Wrench size={18} className="text-accent"/> Ferramentas</h2>
     <div className="grid grid-cols-2 gap-2">
      {([["map","Mapa"],["notes","Notas"],["references","Referências"],["initiative","Iniciativa"]] as const).map(([id,label])=>
       <button key={id} type="button" aria-pressed={tool===id} className={control+(tool===id?" border-accentBorder bg-accentBg text-accent":"")} onClick={()=>setTool(id)}>{label}</button>)}
     </div>
     <div hidden={tool!=="map"}>
     {dungeons.length>0?<section aria-labelledby="session-dungeon-map" className="grid min-w-0 gap-2">
      <h2 id="session-dungeon-map" className="flex items-center gap-2 font-semibold text-textH"><Compass size={17} className="text-accent" aria-hidden="true"/> Mapa da dungeon</h2>
      {(dungeons.length>1||!activeMap)&&<Select aria-label="Dungeon" value={activeMap?.id??""} onChange={event=>setMapId(event.target.value)}>
       {!activeMap&&<option value="">Selecionar dungeon</option>}
       {dungeons.map(entry=><option key={entry.id} value={entry.id}>{entry.title}</option>)}
      </Select>}
      {activeMap&&dungeonView(activeMap,true)}
     </section>:<p className="text-sm text-textMuted">Nenhuma dungeon disponível nesta campanha.</p>}
     </div>
     {tool==="notes"&&<section className="grid gap-3" aria-label="Notas da sessão">
      <p className="text-sm text-textMuted">{chosen?.title??"Notas gerais"}</p>
     {!closed&&<form className="grid gap-2 border-t border-border pt-4" onSubmit={async event=>{event.preventDefault();if(note.trim()&&await operate({type:"note",text:note,...(chosen?{blockId:chosen.id}:{})}))setNote("")}}>
      <label htmlFor="preparation-quick-note" className="text-sm font-medium text-textH">Nota rápida</label>
      <div className="flex flex-wrap items-end gap-2">
       <textarea id="preparation-quick-note" className="input-base w-full min-w-0 resize-y" rows={2} maxLength={10000} disabled={busy} value={note} onChange={event=>setNote(event.target.value)}/>
       <button type="submit" disabled={disabled||!note.trim()} className={control+" border-accentBorder bg-accentBg text-accent"}>Registrar no diário</button>
      </div>
     </form>}
      {[...events].reverse().filter(event=>event.kind==="note"&&event.blockId===chosen?.id).map(event=>
       <article key={event.id} className="rounded-lg border border-border p-2"><MarkdownText text={event.text}/></article>)}
     </section>}
     {tool==="initiative"&&<section className="grid gap-3" aria-label="Iniciativa da sessão">
      {inSession&&<ShieldInitiative/>}
      <Link to={sessionBase+"/initiative"} target="_blank" rel="noopener noreferrer" className={control}>Iniciativa completa ↗</Link>
     </section>}
     {tool==="references"&&<section className="grid gap-3" aria-label="Referências e tabelas">
     <div className="grid gap-0 rounded-xl border border-border bg-bg-subtle p-3" style={{backgroundImage:"radial-gradient(circle, currentColor 0.6px, transparent 0.7px)",backgroundSize:"18px 18px",color:"var(--color-border)"}}>
      {reference ? <button type="button" className="flex items-center gap-2 rounded-xl border border-accentBorder bg-bg px-3 py-2 text-left text-sm font-semibold text-accent" onClick={()=>openRecord(reference.id)}><MapPin size={17} className="shrink-0"/><span className="break-words">{reference.title}</span></button>
       : <p className="rounded-xl border border-border bg-bg p-2.5 text-sm text-textH">{chosen?.title??"Cena sem referência"}</p>}
      {linked.length>0&&<ul className="ml-3 grid border-l border-accentBorder pl-3 pt-3">
       {linked.map(entry=><li key={entry.id} className="relative pb-2 last:pb-0 before:absolute before:-left-3 before:top-5 before:w-3 before:border-t before:border-accentBorder">{recordButton(entry)}</li>)}
      </ul>}
     </div>
     {!linked.length&&<p className="text-xs text-textMuted">Os registros relacionados à cena aparecem aqui.</p>}
     <div className="grid gap-2">
      <label className="grid gap-1 text-sm font-medium text-textH">Consulta rápida<input type="search" className="input-base w-full" placeholder="Buscar por título" value={query} onChange={event=>setQuery(event.target.value)}/></label>
      {matches.map(recordButton)}
      {query.trim()&&!matches.length&&<p className="text-xs text-textMuted">Nenhum registro encontrado.</p>}
     </div>
     {manualTables.length>0&&<section aria-labelledby="preparation-run-tables" className="grid min-w-0 gap-2">
      <h3 id="preparation-run-tables" className="flex items-center gap-2 text-sm font-semibold text-textH"><Dice5 size={16} className="text-accent"/> Tabelas</h3>
      <label className="grid gap-1 text-xs text-textMuted">Buscar tabela
       <input type="search" className="input-base w-full min-w-0" value={tableQuery} onChange={event=>setTableQuery(event.target.value)}/>
      </label>
      {selectedTable?<div className="grid min-w-0 gap-2">
       <Select aria-label="Tabela para rolar" value={selectedTable.id} onChange={event=>setTableId(event.target.value)}>
        {[{label:"Fixadas",entries:pinnedTables},{label:"Da sessão",entries:sessionTables},{label:"Da campanha",entries:otherTables}].filter(group=>group.entries.length>0).map(group=>
         <optgroup key={group.label} label={group.label}>{group.entries.map(entry=><option key={entry.id} value={entry.id}>{entry.title}</option>)}</optgroup>)}
       </Select>
       {tableInstructions&&<div className="text-xs text-textMuted"><MarkdownText text={tableInstructions}/></div>}
       <div className="flex flex-wrap gap-2">
        {!closed&&<button type="button" className={control+" border-accentBorder bg-accentBg text-accent"} disabled={disabled} onClick={()=>void rollTable(selectedTable.id)}><Dice5 size={15}/> Rolar</button>}
        <button type="button" className={control} onClick={()=>openRecord(selectedTable.id)}>Consultar</button>
        <button type="button" className={control} aria-label={pins.includes(selectedTable.id)?"Desafixar tabela":"Fixar tabela"} aria-pressed={pins.includes(selectedTable.id)} onClick={()=>togglePin(selectedTable.id)}><Pin size={15} className={pins.includes(selectedTable.id)?"text-accent":""}/></button>
       </div>
      </div>:<p className="text-xs text-textMuted">Nenhuma tabela encontrada.</p>}
     </section>}
     {pinned.length>0&&<section className="grid gap-2">
      <h3 className="flex items-center gap-2 text-sm font-medium text-textH"><Pin size={15} className="text-accent"/> Fixadas</h3>
      {pinned.map(recordButton)}
     </section>}
     {contextual.length>0&&<section className="grid gap-2"><h3 className="text-sm font-medium text-textH">Nesta cena</h3>{contextual.map(recordButton)}</section>}
     {recentRoll&&<section aria-live="polite" className="grid gap-2 rounded-xl border border-border bg-bg-subtle p-3"><h3 className="flex items-center gap-2 text-sm font-medium text-textH"><Dice5 size={16}/> Última rolagem</h3><MarkdownText text={recentRoll.text}/></section>}
     <div className="grid gap-1.5 border-t border-border pt-3">{[["Missões","missions"],["Inventário do grupo","party-inventory"],["Recompensas no chão","ground-inventory"]].map(([label,path])=><Link key={path} to={sessionBase+"/"+path} target="_blank" rel="noopener noreferrer" className="rounded-lg px-2 py-1.5 text-sm text-textMuted hover:bg-bg-subtle hover:text-textH">{label} ↗</Link>)}</div>
     </section>}
    </aside>
   </div>
   <dialog ref={dialog} onClose={()=>setLookup(undefined)} onClick={event=>{if(event.target===event.currentTarget)event.currentTarget.close()}}
     aria-labelledby="preparation-reference-title" className="my-auto ml-auto mr-0 max-h-[95dvh] w-[min(96vw,700px)] overflow-auto rounded-2xl border border-border bg-bg p-0 text-text backdrop:bg-black/70">
     {error&&<p role="alert" className="px-5 pt-4 text-sm text-danger">{error}</p>}
     {preview&&<section className="grid gap-4 p-5 sm:p-6">
       <header className="flex items-start justify-between gap-3">
         <div className="min-w-0"><p className="text-xs text-accent">{PREPARATION_LABELS[preview.kind]}</p><h2 id="preparation-reference-title" className="break-words text-xl font-semibold text-textH">{preview.title}</h2></div>
         <div className="flex shrink-0 gap-2">
           <button type="button" className={control} aria-label={pins.includes(preview.id)?"Desafixar registro":"Fixar registro no escudo"} aria-pressed={pins.includes(preview.id)} onClick={()=>togglePin(preview.id)}><Pin size={16}/></button>
           <button type="button" className={control} aria-label="Fechar referência" onClick={()=>dialog.current?.close()}><X size={16}/></button>
         </div>
       </header>
       {preview.data.creatureId&&<PreparationNpcSheet campaignId={campaignId} creatureId={preview.data.creatureId} inline/>}
       {preview.data.sessionPlan&&<SessionPlanRead entry={preview} entries={entries} campaignId={campaignId} onNavigate={openRecord}/>}
       {preview.data.tags.length>0&&<p className="text-xs text-textMuted">{preview.data.tags.join(" · ")}</p>}
       {preview.data.links.map(id=>{const target=liveEntries.find(e=>e.id===id);return target&&recordButton(target)})}
       <WorldFieldsRead entry={preview} entries={entries} onNavigate={openRecord}/><MarkdownText text={preview.body}/>{preview.data.dungeon&&dungeonView(preview)} {preview.data.calendar&&<CalendarRead entry={preview} entries={entries} onNavigate={openRecord} disabled={disabled} onProgress={closed?undefined:async change=>{if(await operate({type:"calendarProgress",entryId:preview.id,entryRevision:preview.revision,...change,...(chosen?{blockId:chosen.id}:{})})){try{const r=await apiClient.get<{entries:PreparationEntry[]}>(base);setEntries(r.data.entries)}catch{setError("Tempo registrado. Atualize a enciclopédia.")}window.dispatchEvent(new CustomEvent("preparation-calendar-updated",{detail:campaignId}))}}}/>}{preview.data.plot&&<PlotRead entry={preview} entries={entries} disabled={disabled} onProgress={closed?undefined:async change=>{if(await operate({type:"plotProgress",entryId:preview.id,entryRevision:preview.revision,...change,...(chosen?{blockId:chosen.id}:{})})){try{const r=await apiClient.get<{entries:PreparationEntry[]}>(base);setEntries(r.data.entries)}catch{setError("Progresso registrado. Atualize a enciclopédia.")}}}}/>}{!closed&&preview.data.encounter&&<>
      <EncounterRead campaignId={campaignId} entry={preview} newTab/>
      <p className="text-xs text-textMuted">Para lançar no mapa e na iniciativa juntos, abra Compêndio → Encontros preparados na extensão Owlbear da sala vinculada.</p>
     </>}{preview.data.table&&<section className="grid gap-2" aria-label="Resultados possíveis">
      {!closed&&!worldTableIds.includes(preview.id)&&<button type="button" disabled={disabled} className={control+" justify-self-start bg-accentBg text-accent"} onClick={()=>void rollTable(preview.id)}>Rolar e registrar no diário</button>}
      {tableRanges(preview.data.table).map(({row,start,end})=><details key={row.id} className="rounded-lg border border-border p-2">
       <summary className="cursor-pointer break-words text-sm text-textH">{start===end?start:start+"–"+end} · {row.title}</summary>
       <MarkdownText text={row.body}/>
       {row.referenceId&&<button type="button" className="text-sm text-accent" onClick={()=>{if(row.referenceId)openRecord(row.referenceId)}}>Abrir referência</button>}
      </details>)}
     </section>}</section>}

   </dialog>
   <section className="grid gap-2 rounded-lg border border-border p-3"><h3 className="font-semibold">Diário de acontecimentos</h3>{events.length===0&&<p className="text-xs text-textMuted">Nenhum acontecimento registrado.</p>}{[...events].reverse().map(event=><article key={event.id} className="rounded border border-border p-2"><p className="text-xs text-textMuted">{new Date(event.at).toLocaleString("pt-BR")} · {run.snapshot.plan.blocks.find(b=>b.id===event.blockId)?.title??"Geral"} · {event.kind==="status"?"Estado":event.kind==="table"?"Tabela":event.kind==="plot"?"Trama":event.kind==="calendar"?"Calendário":event.kind==="dungeon"?"Exploração":"Anotação"}</p><MarkdownText text={event.kind==="status"?labels[event.text as BlockStatus]??event.text:event.text}/></article>)}</section>
   <section className="grid gap-2 rounded-lg border border-border p-3"><h3 className="font-semibold">Resumo do que aconteceu</h3>{closed?<MarkdownText text={run.progress.summary}/>:<><textarea className="input-base" rows={5} maxLength={30000} value={summary} onChange={e=>setSummary(e.target.value)}/><div className="flex flex-wrap justify-end gap-2"><button disabled={disabled||summary===run.progress.summary} className="rounded border border-border p-2 text-xs" onClick={()=>void operate({type:"summary",text:summary})}>Salvar resumo</button><button disabled={disabled||summary!==run.progress.summary||Object.values(notes).some(draft=>draft.trim())} className="rounded bg-accentBg p-2 text-xs text-accent" onClick={()=>{if(window.confirm("Encerrar este registro de condução? O combate e a sessão mecânica não serão alterados."))void operate({type:"finish"})}}>Encerrar condução</button></div></>}</section>
  </>}
 </div>
}


function ShieldInitiative(){
 const {session,updateSession,hydrated,readOnly}=useInitiativeSession()
 if(!hydrated)return <p role="status" className="text-sm text-textMuted">Carregando iniciativa…</p>
 if(!session.entries.length)return <p className="text-sm text-textMuted">Adicione combatentes na iniciativa completa.</p>
 return <>
  <ol className="grid gap-1">
   {session.entries.map(entry=><li key={entry.id} aria-current={entry.id===session.activeEntryId?"step":undefined}
    className={"flex justify-between gap-2 rounded-lg px-2 py-1 text-sm "+(entry.id===session.activeEntryId?"bg-accentBg text-accent":"text-text")}>
    <span className="min-w-0 break-words">{initiativeEntryDisplayName(entry,"master")}</span>
    <strong>{entry.initiative}</strong>
   </li>)}
  </ol>
  {!readOnly&&<button type="button" className={control+" border-accentBorder bg-accentBg text-accent"}
   onClick={()=>updateSession(session.started?advanceInitiativeTurn:startInitiativeCombat)}>
   {session.started?"Próximo turno":"Iniciar combate"}
  </button>}
 </>
}
