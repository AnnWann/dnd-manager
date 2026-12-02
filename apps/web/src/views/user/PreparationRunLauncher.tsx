import {useEffect,useState} from "react"
import {Link,useNavigate,useLocation} from "react-router-dom"
import {apiClient} from "../../api/api-client"
import type {PreparationEntry} from "../../shared/campaign/preparation"
import type {PreparationRun} from "../../shared/campaign/preparationRuns"
type Summary=Pick<PreparationRun,"id"|"status"|"createdAt"|"planRevision">
export function PreparationRunLauncher({campaignId,entry}:{campaignId:string;entry:PreparationEntry}){
 if(entry.kind!=="session"||!entry.data.sessionPlan)return null
 return <SessionRunLauncher campaignId={campaignId} entry={entry}/>
}
function SessionRunLauncher({campaignId,entry}:{campaignId:string;entry:PreparationEntry}){
 const navigate=useNavigate()
 const url="/campaigns/"+encodeURIComponent(campaignId)+"/preparation/runs"
 const location=useLocation()
 const path=(location.pathname.startsWith("/session/")?"/session/":"/user/campaigns/")+encodeURIComponent(campaignId)+"/preparation/run/"
 const [runs,setRuns]=useState<Summary[]>([])
 const [error,setError]=useState("")
 const [busy,setBusy]=useState(false)
 useEffect(()=>{let live=true;void apiClient.get<{runs:Summary[]}>(url,{params:{planId:entry.id}}).then(r=>{if(live)setRuns(r.data.runs)}).catch(()=>{if(live)setError("Não foi possível consultar conduções.")});return()=>{live=false}},[url,entry.id])
 async function start(){if(busy)return;setBusy(true);try{const r=await apiClient.post<{run:PreparationRun}>(url,{planId:entry.id});navigate(path+encodeURIComponent(r.data.run.id))}catch{setError("Não foi possível iniciar a condução.")}finally{setBusy(false)}}
 return <section className="grid gap-2 rounded-lg border border-accentBorder p-2"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">Condução da sessão</strong><button disabled={busy||entry.archived} className="rounded bg-accentBg px-3 py-2 text-xs text-accent" onClick={()=>void start()}>Iniciar nova condução</button></div>{runs.map(r=><Link key={r.id} to={path+encodeURIComponent(r.id)} className="rounded border border-border p-2 text-xs">{r.status==="ACTIVE"?"Retomar condução":"Consultar histórico"} · {new Date(r.createdAt).toLocaleString("pt-BR")} · revisão {r.planRevision}</Link>)}{error&&<p role="alert" className="text-xs text-danger">{error}</p>}</section>
}
