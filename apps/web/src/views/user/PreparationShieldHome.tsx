import { CampaignClock } from "../../features/session/CampaignClock"
import { BookOpen, Play, Shield, ScrollText } from "lucide-react"
import { useEffect, useState } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { apiClient } from "../../api/api-client"
import type { PreparationEntry } from "../../shared/campaign/preparation"
import type { PreparationRun } from "../../shared/campaign/preparationRuns"

type RunSummary = Pick<PreparationRun, "id" | "planId" | "status" | "createdAt">

export function PreparationShieldHome({ campaignId }: { campaignId: string }) {
 const url = "/campaigns/" + encodeURIComponent(campaignId) + "/preparation"
 const navigate = useNavigate()
 const { pathname } = useLocation()
 const runPath = (pathname.startsWith("/session/") ? "/session/" : "/user/campaigns/")
   + encodeURIComponent(campaignId) + "/preparation/run/"
 const [starting, setStarting] = useState(false)
 const [startError, setStartError] = useState("")
 const [plans, setPlans] = useState<PreparationEntry[]>([])
 const [runs, setRuns] = useState<RunSummary[]>([])
 const [state, setState] = useState<"loading" | "ready" | "error">("loading")

 useEffect(() => {
   let current = true
   void Promise.all([
     apiClient.get<{ entries: PreparationEntry[] }>(url),
     apiClient.get<{ runs: RunSummary[] }>(url + "/runs"),
   ]).then(([entries, history]) => {
     if (!current) return
     setPlans(entries.data.entries.filter(entry => entry.kind === "session" && !entry.archived && entry.data.sessionPlan))
     setRuns(history.data.runs)
     setState("ready")
   }).catch(() => { if (current) setState("error") })
   return () => { current = false }
 }, [url])

 async function start(planId?: string) {
   setStarting(true)
   setStartError("")
   try {
     const { data } = await apiClient.post<{ run: PreparationRun }>(url + "/runs", planId ? { planId } : { mode: "dynamic" })
     navigate(runPath + encodeURIComponent(data.run.id))
   } catch {
     setStartError("Não foi possível iniciar a condução. Confira se ela foi criada antes de tentar de novo.")
   } finally { setStarting(false) }
 }

 const active = runs.filter(run => run.status === "ACTIVE")

 return <div className="mx-auto grid w-full max-w-[1400px] gap-5 pb-6">
   <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
     <div>
       <Link to="/user/campaigns" className="text-sm text-accent">Campanhas</Link>
       <h1 className="mt-2 text-3xl font-semibold tracking-tight text-textH">Central do Mestre</h1>
     </div>
     <Link to="?view=library" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-accentBorder bg-accentBg px-4 text-sm font-medium text-accent">
       <BookOpen size={17} aria-hidden="true" /> Biblioteca
     </Link>
   </header>
   {!pathname.startsWith("/session/") && <CampaignClock campaignId={campaignId} master library="?view=library" />}
   <section aria-labelledby="shield-title" className="grid gap-5 rounded-2xl border border-accentBorder bg-bg p-5 sm:p-8">
     <div className="flex items-center gap-3">
       <span className="grid h-11 w-11 place-items-center rounded-xl bg-accentBg text-accent"><Shield size={22} aria-hidden="true" /></span>
       <h2 id="shield-title" className="text-2xl font-semibold text-textH">Escudo do Mestre</h2>
     </div>
     {state === "loading" && <p role="status" className="text-sm text-textMuted">Carregando roteiros e conduções…</p>}
     {startError && <p role="alert" className="text-sm text-danger">{startError}</p>}
     {state === "error" && <p role="alert" className="text-sm text-danger">Não foi possível consultar os roteiros e as conduções da campanha.</p>}
     {state === "ready" && <button type="button" disabled={starting} onClick={() => void start()}
       className="justify-self-start rounded-xl border border-accentBorder bg-accentBg px-4 py-2 text-accent">Iniciar sessão dinâmica</button>}
     {active.length > 0 && <div className="grid gap-2">
       <h3 className="font-medium text-textH">Conduções em andamento</h3>
       {active.map(run => <Link key={run.id} to={runPath + encodeURIComponent(run.id)} className="flex items-center gap-3 rounded-xl border border-border bg-bg-subtle p-3 text-sm hover:border-accentBorder">
         <Play size={16} className="shrink-0 text-accent" aria-hidden="true" />
         <span className="min-w-0 flex-1 break-words font-medium text-textH">{plans.find(plan => plan.id === run.planId)?.title ?? (run.planId ? "Condução da sessão" : "Sessão dinâmica")}</span>
         <time className="text-xs text-textMuted" dateTime={run.createdAt}>{new Date(run.createdAt).toLocaleDateString("pt-BR")}</time>
       </Link>)}
     </div>}
     {plans.length > 0 && <div className="grid gap-3 md:grid-cols-2">
       {plans.map(plan => <article key={plan.id} className="grid min-w-0 content-start gap-3 rounded-xl border border-border bg-bg-subtle p-4">
         <h3 className="flex items-center gap-2 break-words font-medium text-textH"><ScrollText size={17} className="shrink-0 text-accent" aria-hidden="true" />{plan.title}</h3>
         <button type="button" disabled={starting} onClick={() => void start(plan.id)} className="justify-self-start rounded-lg border border-accentBorder bg-accentBg px-3 py-2 text-sm font-medium text-accent disabled:opacity-50">
           Iniciar condução
         </button>
       </article>)}
     </div>}
     {runs.some(run => run.status === "FINISHED" && !run.planId) && <details>
       <summary className="cursor-pointer">Sessões dinâmicas encerradas</summary>
       {runs.filter(run => run.status === "FINISHED" && !run.planId).map(run =>
         <Link key={run.id} className="block p-2 text-accent" to={runPath + encodeURIComponent(run.id)}>
           Sessão dinâmica · {new Date(run.createdAt).toLocaleString("pt-BR")}
         </Link>)}
     </details>}
   </section>
 </div>
}
