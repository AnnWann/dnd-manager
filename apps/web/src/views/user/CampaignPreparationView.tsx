import { PreparationShieldHome } from "./PreparationShieldHome"
import { Archive, ArrowLeft, BookOpen, CalendarDays, ChevronRight, Compass, FileText, Flag, FolderOpen, Gem, LayoutGrid, MapPin, Pencil, Plus, RefreshCw, Search, Swords, Users, X } from "lucide-react"
import { DungeonEditor, DungeonRead } from "./PreparationDungeon"
import { CalendarEditor, CalendarRead } from "./PreparationCalendar"
import { PlotEditor, PlotRead } from "./PreparationPlot"
import { PreparationRunLauncher } from "./PreparationRunLauncher"
import { PreparationTableEditor, PreparationTableRead } from "./PreparationTable"
import { SessionPlanEditor, SessionPlanRead } from "./PreparationSessionPlan"
import { EncounterEditor, EncounterRead } from "./PreparationEncounter"
import { usePreparationCreatureCatalogue } from "./usePreparationCreatureCatalogue"
import { CreatureQuickSheet, quickSheetFromCompendiumCreature } from "../../features/creatures/CreatureQuickSheet"
import { Modal } from "../../components/ui/Modal"
import { Select } from "../../components/ui/Select"
import { WorldFieldsEditor, WorldFieldsRead } from "./PreparationWorldFields"
import { PreparationProposals } from "./PreparationProposals"
import { PreparationAgents } from "./PreparationAgents"
import {useEffect,useState,type ReactNode} from "react"
import {Link,useParams,useSearchParams} from "react-router-dom"
import {isAxiosError} from "axios"
import {apiClient} from "../../api/api-client"
import {MarkdownText} from "../../components/ui/MarkdownText"
import {PREPARATION_KINDS,PREPARATION_LABELS,type PreparationEntry,type PreparationInput,type PreparationKind} from "../../shared/campaign/preparation"
const sections = [
 { label: "Mundo", kinds: ["document", "location", "npc", "faction", "plot"] },
 { label: "Sessão", kinds: ["session", "scene", "encounter", "table", "calendar"] },
 { label: "Exploração", kinds: ["dungeon", "room", "treasure"] },
] as const
const icons = {
 all: LayoutGrid, document: FileText, location: MapPin, npc: Users,
 faction: Flag, plot: Compass, session: BookOpen, scene: FileText,
 encounter: Swords, table: LayoutGrid, calendar: CalendarDays,
 dungeon: Compass, room: FolderOpen, treasure: Gem,
}
const action = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
const primary = action + " border border-accentBorder bg-accentBg text-accent hover:bg-bg-subtle"
const secondary = action + " border border-border text-textH hover:bg-bg-subtle"
const blank=(kind:PreparationKind):PreparationInput=>({kind,title:"",body:"",data:{tags:[],links:[]},archived:false})
export function CampaignPreparationView(){
 const {campaignId=""}=useParams()
 const [params]=useSearchParams()
 return params.get("view")==="library"
   ? <Workspace key={campaignId} campaignId={campaignId}/>
   : <PreparationShieldHome key={campaignId} campaignId={campaignId}/>
}
function locationPath(id: string | undefined, locations: Map<string, PreparationEntry>) {
 const path: PreparationEntry[] = []
 const visited = new Set<string>()
 while (id && !visited.has(id)) {
   const entry = locations.get(id)
   if (!entry) break
   path.unshift(entry)
   visited.add(id)
   id = entry.data.parentLocationId
 }
 return path
}

function Workspace({campaignId}:{campaignId:string}){
 const url="/campaigns/"+encodeURIComponent(campaignId)+"/preparation"
 const [entries,setEntries]=useState<PreparationEntry[]>([])
 const [collapsed,setCollapsed]=useState<Set<string>>(()=>new Set())
 const [selected,setSelected]=useState<string>()
 const [kind,setKind]=useState<PreparationKind|"all">("all")
 const [query,setQuery]=useState("")
 const [draft,setDraft]=useState<PreparationInput>()
 const [revision,setRevision]=useState<number>()
 const [loading,setLoading]=useState(true)
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState("")
 const [archived,setArchived]=useState(false)
 const [mobileDetail,setMobileDetail]=useState(false)
 const [notice,setNotice]=useState<{title:string;archived:boolean;id:string;kind:PreparationKind}>()
 const selectedEntry=entries.find(entry=>entry.id===selected)
 async function reload(){setLoading(true);try{const r=await apiClient.get<{entries:PreparationEntry[]}>(url);setEntries(r.data.entries);setError("")}catch{setError("Não foi possível acessar a preparação. Verifique suas permissões.")}finally{setLoading(false)}}
 useEffect(()=>{void reload()},[url])
 const results=entries.filter(e=>e.archived===archived&&(kind==="all"||e.kind===kind)&&[e.title,e.body,...e.data.tags,...Object.values(e.data.fields??{}),...(e.data.table?.rows??[]).map(r=>r.title+" "+r.body),e.data.sessionPlan?.summary??"",...(e.data.sessionPlan?.blocks??[]).map(b=>b.title+" "+b.body),...(e.data.relations??[]).map(r=>r.label+" "+r.notes)].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
 const locations = new Map(entries.filter(entry => entry.kind === "location").map(entry => [entry.id, entry]))
 const parents = [...locations.values()].filter(entry =>
   (!entry.archived || entry.id === draft?.data.parentLocationId) &&
   !locationPath(entry.id, locations).some(ancestor => ancestor.id === selected))
 const children = new Map<string, PreparationEntry[]>()
 const locationResultIds = new Set(results.filter(entry => entry.kind === "location").map(entry => entry.id))
 const nested = new Set<string>()
 if (!query.trim()) {
   for (const entry of results) {
     const parentId = entry.data.parentLocationId
     if (entry.kind === "location" && parentId && locationResultIds.has(parentId)) {
       children.set(parentId, [...(children.get(parentId) ?? []), entry])
       nested.add(entry.id)
     }
   }
 }
 const current=draft?selectedEntry:results.find(entry=>entry.id===selected)
 const currentPath = locationPath(current?.data.parentLocationId, locations)
 const currentChildren = current?.kind === "location"
   ? [...locations.values()].filter(entry => entry.data.parentLocationId === current.id && entry.archived === current.archived)
   : []
 useEffect(()=>{
   if(selected&&!current&&!loading&&!draft){
     setSelected(undefined)
     setMobileDetail(false)
   }
 },[selected,current,loading,draft])

 function navigate(id?:string){
   if(saving || (draft&&!window.confirm("Descartar edição local?")))return
   const target=entries.find(entry=>entry.id===id)
   if(target&&!results.some(entry=>entry.id===target.id)){
     setArchived(target.archived)
     if(kind!=="all")setKind(target.kind)
     setQuery("")
   }
   setDraft(undefined)
   if (target?.kind === "location") {
     expandLocationPath(target.data.parentLocationId)
   }
   setSelected(target?.id)
   setMobileDetail(Boolean(target))
   setError("")
 }

 function edit(){
   if(current&&!saving){
     setDraft(structuredClone(current))
     setRevision(current.revision)
     setNotice(undefined)
   }
 }

 function renderRow(entry: PreparationEntry) {
  const Icon = icons[entry.kind]
  const active = selected === entry.id
  return <button type="button" aria-current={active ? "true" : undefined} disabled={saving}
    onClick={() => navigate(entry.id)}
    className={`group flex min-w-0 flex-1 items-center gap-3 rounded-xl border p-2.5 text-left transition-colors ${active ? "border-accentBorder bg-accentBg" : "border-transparent hover:bg-bg-subtle"}`}>
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-bg-subtle text-accent"><Icon size={16} /></span>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-medium text-textH" title={entry.title}>{entry.title}</span>
      <span className="block text-xs text-textMuted">{PREPARATION_LABELS[entry.kind]}</span>
    </span>
    <ChevronRight size={15} className={active ? "shrink-0 text-accent" : "shrink-0 text-textMuted opacity-0 group-hover:opacity-100"} />
  </button>
 }

 function renderEntry(entry: PreparationEntry): ReactNode {
   const sublocations = children.get(entry.id) ?? []
   const expanded = !collapsed.has(entry.id)
   return <div key={entry.id} className="grid min-w-0 gap-1">
     <div className="flex min-w-0 items-center gap-1">
       {sublocations.length > 0 && <button type="button" aria-expanded={expanded}
         aria-label={(expanded ? "Recolher sublocais de " : "Expandir sublocais de ") + entry.title}
         title={expanded ? "Recolher sublocais" : "Expandir sublocais"}
         className="grid h-9 w-8 shrink-0 place-items-center rounded-lg border border-border text-textH hover:bg-bg-subtle"
         onClick={() => setCollapsed(old => {
           const next = new Set(old)
           if (next.has(entry.id)) next.delete(entry.id)
           else next.add(entry.id)
           return next
         })}><ChevronRight size={16} className={expanded ? "rotate-90" : ""} /></button>}
       {renderRow(entry)}
     </div>
     {expanded && sublocations.length > 0 && <div className="grid min-w-0 gap-1 border-l border-border pl-2">
       {sublocations.map(renderEntry)}
     </div>}
   </div>
 }

 function create(parentLocationId?: string){
   if(saving || (draft&&!window.confirm("Descartar edição local?")))return
   setSelected(undefined)
   setRevision(undefined)
   setMobileDetail(true)
   setNotice(undefined)
   setDraft(parentLocationId
     ? {...blank("location"), data:{tags:[], links:[], parentLocationId}}
     : blank(kind==="all"?"document":kind))
 }

 function expandLocationPath(parentId: string | undefined) {
   const ancestors = new Set(locationPath(parentId, locations).map(entry => entry.id))
   setCollapsed(old => new Set([...old].filter(id => !ancestors.has(id))))
 }

 async function save() {
   if (!draft || saving) return
   setSaving(true)
   try {
     const result = selected
       ? await apiClient.patch<{entry: PreparationEntry}>(url, {id:selected, revision, input:draft})
       : await apiClient.post<{entry: PreparationEntry}>(url, draft)
     const {entry} = result.data
     setEntries(old => [entry, ...old.filter(item => item.id !== entry.id)])
     expandLocationPath(entry.data.parentLocationId)
     setSelected(entry.id)
     setKind(old => old === "all" ? old : entry.kind)
     setArchived(entry.archived)
     setQuery("")
     setDraft(undefined)
     setError("")
   } catch (error) {
     const message = isAxiosError<{error?: {message?: string}}>(error) ? error.response?.data.error?.message : undefined
     setError(message ?? "Não foi possível salvar o registro.")
   } finally {
     setSaving(false)
   }
 }

 async function changeArchive(entry:PreparationEntry){
   if(saving||loading)return
   setSaving(true)
   setError("")
   setNotice(undefined)
   try{
     const {data}=await apiClient.patch<{entry:PreparationEntry}>(url,{
       action:"setArchived",id:entry.id,revision:entry.revision,archived:!entry.archived,
     })
     const updated=data.entry
     setEntries(old=>[updated,...old.filter(item=>item.id!==updated.id)])
     setSelected(undefined)
     setMobileDetail(false)
     setNotice({title:updated.title,archived:updated.archived,id:updated.id,kind:updated.kind})
   }catch{
     setError("Não foi possível alterar o arquivamento. Atualize os registros e tente novamente.")
   }finally{setSaving(false)}
 }

 function openMovedRecord(){
   if(!notice)return
   setArchived(notice.archived)
   setKind(notice.kind)
   setQuery("")
   setSelected(notice.id)
   setMobileDetail(true)
   setNotice(undefined)
 }
 const visible = entries.filter(entry => entry.archived === archived)
 const category = kind === "all" ? "Todos os registros" : PREPARATION_LABELS[kind]
 const related = entries.filter(entry => entry.id !== selected && !entry.archived)
 const categoryButton = (key: PreparationKind | "all") => {
   const Icon = icons[key]
   const active = kind === key
   return <button key={key} type="button" aria-pressed={active} onClick={() => setKind(key)}
     className={`flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors ${active ? "bg-accentBg font-semibold text-accent" : "text-textMuted hover:bg-bg-subtle hover:text-textH"}`}>
     <Icon size={16} aria-hidden="true" />
     <span className="flex-1">{key === "all" ? "Todos os registros" : PREPARATION_LABELS[key]}</span>
     <span className="text-xs tabular-nums">{key === "all" ? visible.length : visible.filter(entry => entry.kind === key).length}</span>
   </button>
 }

 return <div className="mx-auto grid w-full min-w-0 max-w-[1600px] gap-5 pb-6">
   <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
     <div className="min-w-0">
       <Link to="?" className="mb-3 inline-flex items-center gap-1.5 text-sm text-textMuted hover:text-accent"><ArrowLeft size={15} /> Escudo do Mestre</Link>
       <h1 className="text-3xl font-semibold tracking-tight text-textH sm:text-4xl">Biblioteca</h1>
       <p className="mt-1.5 text-sm text-textMuted">Preparação privada da campanha</p>
     </div>
     <div className="flex flex-wrap gap-2"><a href="#preparation-agents" className={secondary}>Agentes e propostas</a><button type="button" className={primary} onClick={()=>create()} disabled={saving}><Plus size={17} /> Novo registro</button></div>
   </header>

   {notice && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accentBorder bg-accentBg px-4 py-3 text-sm text-textH">
     <span>“{notice.title}” {notice.archived?"foi arquivado.":"foi restaurado."}</span>
     <button type="button" className={secondary} disabled={saving||!!draft} onClick={openMovedRecord}>{notice.archived?"Ver em Arquivados":"Ver em Ativos"}</button>
   </div>}
   {error && <div role="alert" className="rounded-xl border border-border bg-bg-subtle px-4 py-3 text-sm text-danger">{error}</div>}

   <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(235px,295px)_minmax(0,1fr)]">
     <aside aria-label="Explorar registros" className={`${mobileDetail ? "hidden lg:grid" : "grid"} min-w-0 gap-4`}>
       <div className="rounded-2xl border border-border bg-bg p-3">
         <div className="relative">
           <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-textMuted" />
           <input type="search" className="input-base min-h-10 w-full rounded-xl pl-9 pr-3 text-sm" aria-label="Pesquisar registros" placeholder="Pesquisar registros" value={query} onChange={event => setQuery(event.target.value)} />
         </div>
         <div className="mt-3 flex items-center justify-between gap-2">
           <div role="group" aria-label="Estado dos registros" className="inline-flex min-w-0 gap-1 rounded-xl border border-border p-0.5">
             {[false,true].map(value=><button key={String(value)} type="button" aria-pressed={archived===value} disabled={saving}
               onClick={()=>setArchived(value)} className={`min-h-9 rounded-lg px-2 text-xs font-medium ${archived===value?"bg-accentBg text-accent":"text-textMuted hover:bg-bg-subtle"}`}>
               {value?"Arquivados":"Ativos"}
             </button>)}
           </div>
           <button type="button" aria-label="Atualizar registros" title="Atualizar registros" className={secondary} disabled={loading || saving} onClick={() => { if (!draft || window.confirm("Recarregar registros mantendo o rascunho local?")) void reload() }}>
             <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
           </button>
         </div>
         <label className="mt-3 grid gap-1 text-sm text-textMuted xl:hidden">Categoria
           <Select value={kind} onChange={event => setKind(event.target.value as PreparationKind | "all")}>
             <option value="all">Todos os registros</option>
             {sections.map(section => <optgroup key={section.label} label={section.label}>
               {section.kinds.map(key => <option key={key} value={key}>{PREPARATION_LABELS[key]}</option>)}
             </optgroup>)}
           </Select>
         </label>
       </div>
       <section className="rounded-2xl border border-border bg-bg">
         <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
           <h2 className="text-sm font-semibold text-textH">{category}</h2>
           <span className="text-xs tabular-nums text-textMuted">{loading ? "…" : results.length}</span>
         </div>
         <div aria-busy={loading} className="grid max-h-[55vh] content-start gap-1 overflow-y-auto p-2">
           {loading ? <p role="status" className="p-3 text-sm text-textMuted">Carregando registros…</p>
             : results.length ? results.filter(entry => !nested.has(entry.id)).map(renderEntry) : <div className="grid gap-2 p-3 text-sm text-textMuted">
               <p>{error ? "Os registros estão indisponíveis." : query.trim() ? "Nenhum resultado para esta busca." : archived ? "Nenhum registro arquivado nesta categoria." : "Nenhum registro nesta categoria."}</p>
               {query.trim() && <button type="button" className="justify-self-start text-accent" onClick={() => setQuery("")}>Limpar busca</button>}
             </div>}
         </div>
       </section>
       <nav aria-label="Categorias de preparação" className="hidden gap-3 rounded-2xl border border-border bg-bg p-3 xl:grid">
         {categoryButton("all")}
         {sections.map(section => <div key={section.label} className="grid gap-0.5">
           <h3 className="px-2.5 pb-1 text-xs font-medium text-textMuted">{section.label}</h3>
           {section.kinds.map(categoryButton)}
         </div>)}
       </nav>
     </aside>

     <div className={`${mobileDetail ? "grid" : "hidden lg:grid"} min-w-0 gap-3`}>
       <button type="button" className={`${secondary} justify-self-start lg:hidden`} onClick={() => setMobileDetail(false)}><ArrowLeft size={16} /> Voltar aos registros</button>
       <main className="grid min-w-0 min-h-[360px] content-start gap-5 rounded-2xl border border-border bg-bg p-4 sm:p-6 lg:p-8">{draft ? <>
         <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
           <h2 className="text-xl font-semibold tracking-tight text-textH">{selected ? "Editar registro" : "Novo registro"}</h2>
           <button type="button" className={secondary} disabled={saving} aria-label="Cancelar edição" onClick={() => { setDraft(undefined); if (!selected) setMobileDetail(false) }}><X size={17} /></button>
         </div>
         <label className="grid gap-1 text-sm">Tipo<Select className="input-base" value={draft.kind} onChange={e=>setDraft({...draft,kind:e.target.value as PreparationKind,data:{...draft.data,fields:{},creatureId:undefined,parentLocationId:undefined,encounter:undefined,sessionPlan:undefined,table:undefined,plot:undefined,calendar:undefined,dungeon:undefined}})}>{PREPARATION_KINDS.map(k=><option key={k} value={k}>{PREPARATION_LABELS[k]}</option>)}</Select></label><input className="input-base min-h-12 text-lg font-medium" aria-label="Título" placeholder="Título do registro" maxLength={200} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/>
         {draft.kind==="npc"&&<NpcCreaturePicker campaignId={campaignId} title={draft.title}
           value={draft.data.creatureId} onChange={creatureId=>setDraft({...draft,data:{...draft.data,creatureId}})}/>}
         {draft.kind==="location"&&<label className="grid gap-1 text-sm">Dentro de
           <Select value={draft.data.parentLocationId??""} onChange={event=>setDraft({...draft,data:{...draft.data,parentLocationId:event.target.value||undefined}})}>
             <option value="">Nenhum local superior</option>
             {parents.map(entry=><option key={entry.id} value={entry.id}>
               {locationPath(entry.id,locations).map(location=>location.title).join(" › ")}{entry.archived?" (arquivado)":""}
             </option>)}
           </Select>
         </label>}
         {draft.kind==="dungeon"&&<DungeonEditor value={draft.data.dungeon} entries={related} onChange={dungeon=>setDraft({...draft,data:{...draft.data,dungeon}})}/>} {draft.kind==="calendar"&&<CalendarEditor value={draft.data.calendar} entries={related} onChange={calendar=>setDraft({...draft,data:{...draft.data,calendar}})}/>} {draft.kind==="plot"&&<PlotEditor value={draft.data.plot} entries={related} onChange={plot=>setDraft({...draft,data:{...draft.data,plot}})}/>} {draft.kind==="table"&&<PreparationTableEditor value={draft.data.table} entries={related} onChange={table=>setDraft({...draft,data:{...draft.data,table}})}/>} {draft.kind==="session"&&<SessionPlanEditor value={draft.data.sessionPlan} entries={related} onChange={sessionPlan=>setDraft({...draft,data:{...draft.data,sessionPlan}})}/>} {draft.kind==="encounter"&&<EncounterEditor campaignId={campaignId} value={draft.data.encounter} onChange={encounter=>setDraft({...draft,data:{...draft.data,encounter}})}/>}<WorldFieldsEditor draft={draft} entries={related} onChange={setDraft}/><label className="grid gap-1 text-xs">Conteúdo Markdown<textarea className="input-base min-h-64 resize-y rounded-xl p-3 font-mono text-sm leading-relaxed" value={draft.body} onChange={e=>setDraft({...draft,body:e.target.value})}/></label><label className="grid gap-1 text-xs">Tags (separadas por vírgula)<input className="input-base" defaultValue={draft.data.tags.join(", ")} onChange={e=>setDraft({...draft,data:{...draft.data,tags:e.target.value.split(",").map(s=>s.trim()).filter(Boolean)}})}/></label><details><summary className="cursor-pointer text-sm">Referências relacionadas</summary>{related.map(e=><label key={e.id} className="flex gap-2 p-1 text-xs"><input type="checkbox" checked={draft.data.links.includes(e.id)} onChange={event=>setDraft({...draft,data:{...draft.data,links:event.target.checked?[...draft.data.links,e.id]:draft.data.links.filter(id=>id!==e.id)}})}/>{e.title}</label>)}</details><div className="flex justify-end gap-2 border-t border-border pt-4"><button type="button" disabled={saving} onClick={()=>{setDraft(undefined);if(!selected)setMobileDetail(false)}} className={secondary}>Cancelar</button><button type="button" disabled={saving||!draft.title.trim()} onClick={()=>void save()} className={primary}>{saving?"Salvando…":"Salvar registro"}</button></div></>:current?<><div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
         <div className="min-w-0">
           <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
             <span className="rounded-full bg-accentBg px-2.5 py-1 font-medium text-accent">{PREPARATION_LABELS[current.kind]}</span>
             {current.archived && <span className="text-textMuted">Arquivado</span>}
           </div>
           <h2 className="break-words text-2xl font-semibold tracking-tight text-textH sm:text-3xl">{current.title}</h2>
         </div>
         <div className="flex flex-wrap gap-2">
           {current.kind==="location"&&!current.archived&&<button type="button" className={secondary} disabled={saving} onClick={()=>create(current.id)}><Plus size={15} /> Novo sublocal</button>}
           <button type="button" className={secondary} disabled={saving} onClick={edit}><Pencil size={15} /> Editar</button>
           <button type="button" className={secondary} disabled={saving||loading} onClick={()=>void changeArchive(current)}><Archive size={15} /> {current.archived?"Restaurar":"Arquivar"}</button>
         </div>
       </div>
       {current.kind==="npc"&&current.data.creatureId&&<NpcCreatureRead key={current.id} campaignId={campaignId} creatureId={current.data.creatureId}/>}
       {currentPath.length>0&&<nav aria-label="Locais superiores" className="flex flex-wrap items-center gap-2 text-sm">
         {currentPath.map(location=><span key={location.id} className="inline-flex items-center gap-2">
           <button type="button" className="text-accent hover:underline" onClick={()=>navigate(location.id)}>{location.title}</button>
           <ChevronRight size={14} aria-hidden="true"/>
         </span>)}
         <span aria-current="page">{current.title}</span>
       </nav>}
       {currentChildren.length>0&&<section className="grid gap-2">
         <h3 className="text-sm font-semibold text-textH">Sublocais</h3>
         <ul className="grid gap-1">
           {currentChildren.map(location=><li key={location.id}>
             <button type="button" className="text-left text-sm text-accent hover:underline" onClick={()=>navigate(location.id)}>{location.title}</button>
           </li>)}
         </ul>
       </section>}
       {current.kind==="dungeon"&&current.data.dungeon&&<DungeonRead key={current.id} entry={current} entries={entries} onNavigate={navigate} campaignId={campaignId}/>} {current.kind==="calendar"&&current.data.calendar&&<CalendarRead entry={current} entries={entries} onNavigate={navigate}/>} {current.kind==="plot"&&current.data.plot&&<PlotRead entry={current} entries={entries}/>} {current.kind==="table"&&current.data.table&&<PreparationTableRead key={current.id+":"+current.revision} campaignId={campaignId} entry={current} onNavigate={navigate}/>} {current.kind==="session"&&current.data.sessionPlan&&<><PreparationRunLauncher key={current.id} campaignId={campaignId} entry={current}/><SessionPlanRead key={current.id} entry={current} entries={entries} campaignId={campaignId} onNavigate={navigate}/></>} {current.kind==="encounter"&&current.data.encounter&&<EncounterRead campaignId={campaignId} entry={current}/>}<WorldFieldsRead entry={current} entries={entries} onNavigate={navigate}/><MarkdownText text={current.body} emptyFallback="Sem conteúdo."/><div className="flex flex-wrap gap-1">{current.data.tags.map(t=><span key={t} className="rounded border border-border px-2 py-1 text-xs">{t}</span>)}</div>{current.data.links.length>0&&<h3 className="text-sm font-semibold text-textH">Referências</h3>}{current.data.links.map(id=><button key={id} className="text-left text-sm text-accent" onClick={()=>navigate(id)}>{entries.find(e=>e.id===id)?.title??"Registro não disponível"}</button>)}</>: <div className="grid min-h-[320px] place-content-center justify-items-center gap-3 px-4 text-center">
         <span className="grid h-14 w-14 place-items-center rounded-2xl bg-accentBg text-accent"><BookOpen size={25} /></span>
         <h2 className="text-xl font-semibold text-textH">{visible.length ? "Abra um registro" : "Prepare sua campanha"}</h2>
         <p className="max-w-xs text-sm text-textMuted">{visible.length ? "Escolha um registro na lista para consultar ou editar." : "Crie um registro para começar."}</p>
         <button type="button" className={secondary} onClick={()=>create()}><Plus size={16} /> Novo registro</button>
       </div>}
       </main>
     </div>
   </div>

   <section id="preparation-agents" aria-label="Ferramentas de agentes" className="grid scroll-mt-4 gap-2">
     <PreparationAgents campaignId={campaignId} />
     <PreparationProposals campaignId={campaignId} onPublished={() => void reload()} />
   </section>
 </div>
}


function NpcCreaturePicker({campaignId,title,value,onChange}:{
 campaignId:string;title:string;value?:string;onChange:(id?:string)=>void
}){
 const {creatures,error}=usePreparationCreatureCatalogue(campaignId)
 const [query,setQuery]=useState("")
 const current=creatures.find(creature=>creature.id===value)
 const exact=creatures.filter(creature=>creature.name.trim().toLowerCase()===title.trim().toLowerCase())
 const suggestion=exact.length===1&&exact[0].id!==value?exact[0]:undefined
 const options=creatures.filter(creature=>creature.id===value||creature.name.toLowerCase().includes(query.trim().toLowerCase()))
 return <section className="grid gap-2 rounded-lg border border-border p-3">
   {error&&<p role="status" className="text-sm text-danger">{error}</p>}
   <input className="input-base" aria-label="Pesquisar fichas do compêndio" placeholder="Pesquisar fichas do compêndio"
     value={query} onChange={event=>setQuery(event.target.value)}/>
   <label className="grid gap-1 text-sm">Ficha do compêndio
     <Select value={value??""} onChange={event=>onChange(event.target.value||undefined)}>
       <option value="">Sem ficha vinculada</option>
       {value&&!current&&<option value={value}>Ficha vinculada indisponível</option>}
       {options.map(creature=><option key={creature.id} value={creature.id}>{creature.name} · ND {creature.challengeRating}</option>)}
     </Select>
   </label>
   {suggestion&&<button type="button" className="justify-self-start text-sm text-accent hover:underline"
     onClick={()=>onChange(suggestion.id)}>Usar ficha de {suggestion.name}</button>}
 </section>
}

function NpcCreatureRead({campaignId,creatureId}:{campaignId:string;creatureId:string}){
 const {creatures,error,loading}=usePreparationCreatureCatalogue(campaignId)
 const [open,setOpen]=useState(false)
 const creature=creatures.find(item=>item.id===creatureId)
 return <section className="grid gap-1">
   <h3 className="text-sm font-semibold text-textH">Ficha do compêndio</h3>
   {creature?<button type="button" className="justify-self-start text-sm text-accent hover:underline"
     onClick={()=>setOpen(true)}>Abrir ficha de {creature.name}</button>
     : <p role="status" className="text-sm text-textMuted">{error||(loading?"Carregando ficha…":"Ficha vinculada indisponível.")}</p>}
   {open&&creature&&<Modal title={`Ficha rápida — ${creature.name}`} onClose={()=>setOpen(false)} className="max-w-5xl">
     <CreatureQuickSheet data={quickSheetFromCompendiumCreature(creature)} preferImage={Boolean(creature.sheetImageUrl)}/>
   </Modal>}
 </section>
}
