import { Select } from "../../components/ui/Select"
import { PreparationAgents } from "./PreparationAgents"
import {useEffect,useState} from "react"
import {Link,useParams} from "react-router-dom"
import {apiClient} from "../../api/api-client"
import {MarkdownText} from "../../components/ui/MarkdownText"
import {PREPARATION_KINDS,PREPARATION_LABELS,type PreparationEntry,type PreparationInput,type PreparationKind} from "../../shared/campaign/preparation"
const blank=(kind:PreparationKind):PreparationInput=>({kind,title:"",body:"",data:{tags:[],links:[]},archived:false})
export function CampaignPreparationView(){
 const {campaignId=""}=useParams()
 return <Workspace key={campaignId} campaignId={campaignId}/>
}
function Workspace({campaignId}:{campaignId:string}){
 const url="/campaigns/"+encodeURIComponent(campaignId)+"/preparation"
 const [entries,setEntries]=useState<PreparationEntry[]>([])
 const [selected,setSelected]=useState<string>()
 const [kind,setKind]=useState<PreparationKind|"all">("all")
 const [query,setQuery]=useState("")
 const [draft,setDraft]=useState<PreparationInput>()
 const [revision,setRevision]=useState<number>()
 const [loading,setLoading]=useState(true)
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState("")
 const [archived,setArchived]=useState(false)
 const current=entries.find(e=>e.id===selected)
 async function reload(){setLoading(true);try{const r=await apiClient.get<{entries:PreparationEntry[]}>(url);setEntries(r.data.entries);setError("")}catch{setError("Não foi possível acessar a preparação. Verifique suas permissões.")}finally{setLoading(false)}}
 useEffect(()=>{void reload()},[url])
 function navigate(id?:string){if(draft&&!window.confirm("Descartar edição local?"))return;setDraft(undefined);setSelected(id);setError("")}
 function edit(){if(current){setDraft(structuredClone(current));setRevision(current.revision)}}
 function create(){if(draft&&!window.confirm("Descartar edição local?"))return;setSelected(undefined);setRevision(undefined);setDraft(blank(kind==="all"?"document":kind))}
 async function save(){if(!draft||saving)return;setSaving(true);try{const r=selected?await apiClient.patch<{entry:PreparationEntry}>(url,{id:selected,revision,input:draft}):await apiClient.post<{entry:PreparationEntry}>(url,draft);const entry=r.data.entry;setEntries(old=>[entry,...old.filter(e=>e.id!==entry.id)]);setSelected(entry.id);setDraft(undefined);setError("")}catch{setError("Não foi possível salvar. Se houve alteração concorrente, copie seu texto antes de recarregar.")}finally{setSaving(false)}}
 const results=entries.filter(e=>e.archived===archived&&(kind==="all"||e.kind===kind)&&[e.title,e.body,...e.data.tags].join(" ").toLowerCase().includes(query.toLowerCase()))
 return <div className="grid min-w-0 gap-3"><header className="flex flex-wrap items-center justify-between gap-2"><div><Link to="/user/campaigns" className="text-xs text-accent">Campanhas</Link><h1 className="text-xl font-semibold text-textH">Central do mestre</h1><p className="text-xs text-textMuted">Preparação privada · independente da sessão ativa</p></div><button className="rounded-lg border border-accentBorder bg-accentBg px-3 py-2 text-sm text-accent" onClick={create}>+ Novo registro</button></header>
 <PreparationAgents campaignId={campaignId}/>
 {error&&<p role="alert" className="text-sm text-danger">{error}</p>}
 <div className="grid min-w-0 gap-2 lg:grid-cols-[190px_260px_minmax(0,1fr)]"><nav className="grid content-start gap-1 rounded-lg border border-border p-2">{(["all",...PREPARATION_KINDS] as const).map(k=><button key={k} type="button" aria-pressed={kind===k} className={`rounded-md px-2 py-2 text-left text-xs ${kind===k?"game-selected":"text-textMuted"}`} onClick={()=>setKind(k)}>{k==="all"?"Todos os registros":PREPARATION_LABELS[k]} · {entries.filter(e=>!e.archived&&(k==="all"||e.kind===k)).length}</button>)}</nav>
 <aside className="grid content-start gap-2 rounded-lg border border-border p-2"><input className="input-base w-full" aria-label="Pesquisar conteúdo" placeholder="Buscar..." value={query} onChange={e=>setQuery(e.target.value)}/><label className="flex gap-2 text-xs"><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/> Arquivados</label>{loading?<p className="text-xs">Carregando...</p>:results.map(entry=><button key={entry.id} onClick={()=>navigate(entry.id)} className={`rounded-lg border border-border p-2 text-left ${selected===entry.id?"game-selected":"bg-bg-subtle"}`}><div className="text-xs text-textMuted">{PREPARATION_LABELS[entry.kind]}</div><strong className="break-words text-sm">{entry.title}</strong></button>)}{!loading&&!results.length&&<p className="text-xs text-textMuted">Nenhum registro.</p>}</aside>
 <main className="grid min-w-0 content-start gap-3 rounded-lg border border-border bg-bg p-3">{draft?<><label className="grid gap-1 text-xs">Tipo<Select className="input-base" value={draft.kind} onChange={e=>setDraft({...draft,kind:e.target.value as PreparationKind})}>{PREPARATION_KINDS.map(k=><option key={k} value={k}>{PREPARATION_LABELS[k]}</option>)}</Select></label><input className="input-base" aria-label="Título" placeholder="Título" maxLength={200} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/><label className="grid gap-1 text-xs">Conteúdo Markdown<textarea className="input-base min-h-64 font-mono" value={draft.body} onChange={e=>setDraft({...draft,body:e.target.value})}/></label><label className="grid gap-1 text-xs">Tags (separadas por vírgula)<input className="input-base" defaultValue={draft.data.tags.join(", ")} onChange={e=>setDraft({...draft,data:{...draft.data,tags:e.target.value.split(",").map(s=>s.trim()).filter(Boolean)}})}/></label><details><summary className="cursor-pointer text-sm">Referências relacionadas</summary>{entries.filter(e=>e.id!==selected&&!e.archived).map(e=><label key={e.id} className="flex gap-2 p-1 text-xs"><input type="checkbox" checked={draft.data.links.includes(e.id)} onChange={event=>setDraft({...draft,data:{...draft.data,links:event.target.checked?[...draft.data.links,e.id]:draft.data.links.filter(id=>id!==e.id)}})}/>{e.title}</label>)}</details><label className="flex gap-2 text-xs"><input type="checkbox" checked={draft.archived} onChange={e=>setDraft({...draft,archived:e.target.checked})}/> Arquivar</label><div className="flex justify-end gap-2"><button disabled={saving} onClick={()=>setDraft(undefined)} className="px-3 py-2 text-sm">Cancelar</button><button disabled={saving||!draft.title.trim()} onClick={()=>void save()} className="rounded-lg bg-accentBg px-3 py-2 text-sm text-accent">Salvar</button></div></>:current?<><div className="flex flex-wrap justify-between gap-2"><div><div className="text-xs text-textMuted">{PREPARATION_LABELS[current.kind]} · revisão {current.revision}</div><h2 className="break-words text-xl font-semibold">{current.title}</h2></div><button className="rounded border border-border px-3 py-2 text-xs" onClick={edit}>Editar</button></div><MarkdownText text={current.body} emptyFallback="Sem conteúdo."/><div className="flex flex-wrap gap-1">{current.data.tags.map(t=><span key={t} className="rounded border border-border px-2 py-1 text-xs">{t}</span>)}</div><h3 className="text-xs font-semibold">Referências</h3>{current.data.links.map(id=><button key={id} className="text-left text-sm text-accent" onClick={()=>navigate(id)}>{entries.find(e=>e.id===id)?.title??"Registro não disponível"}</button>)}</>:<p className="text-sm text-textMuted">Selecione ou crie um registro de preparação.</p>}</main></div></div>
}
