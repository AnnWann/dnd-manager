import { Select } from "../../components/ui/Select"
import { CampaignWorld } from "./CampaignWorld"
import { CalendarDays, Eye, EyeOff, Settings2 } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { apiClient } from "../../api/api-client"
import type { PreparationEntry } from "../../shared/campaign/preparation"

type Clock = { date: string; id?: string; revision?: number; shared?: boolean }
type CalendarChoice = Pick<PreparationEntry, "id" | "title">
const button = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-border px-2 text-xs font-medium text-textH hover:bg-bg-subtle disabled:opacity-50"
const presets = [[10,"10 min"],[60,"1 h"],[240,"4 h"],[1440,"1 dia"],[10080,"1 semana"]] as const

export function CampaignClock({ campaignId, library, master, compact = false }: { campaignId: string; library: string; master: boolean; compact?: boolean }) {
 const base = "/campaigns/" + encodeURIComponent(campaignId) + "/preparation"
 const [clock, setClock] = useState<Clock | null>(null)
 const [choices, setChoices] = useState<CalendarChoice[]>([])
 const [panel,setPanel] = useState<"calendar"|"world">()
 const calendarPanelId = useId()
 const calendarTrigger = useRef<HTMLButtonElement>(null)
 const [configure, setConfigure] = useState(false)
 const [choicesLoaded, setChoicesLoaded] = useState(false)
 const [calendarId, setCalendarId] = useState("")
 const [shared, setShared] = useState(false)
 const [minutes, setMinutes] = useState("")
 const [busy, setBusy] = useState(false)
 const [error, setError] = useState("")
 const readGeneration = useRef(0)
 const writing = useRef(false)

 useEffect(() => {
   let current = true
   async function refresh() {
     if (document.hidden || writing.current) return
     const generation = ++readGeneration.current
     try {
       const { data } = await apiClient.get<{ clock: Clock | null }>(base + "/clock")
       if (current && generation === readGeneration.current) setClock(data.clock)
     } catch {
       if (current && generation === readGeneration.current) setClock(null)
     }
   }
   const refreshCalendar = (event: Event) => {
     if ((event as CustomEvent<string>).detail === campaignId) void refresh()
   }
   void refresh()
   const timer = window.setInterval(refresh, 20000)
   window.addEventListener("focus", refresh)
   window.addEventListener("preparation-calendar-updated", refreshCalendar)
   return () => {
     current = false
     window.clearInterval(timer)
     window.removeEventListener("focus", refresh)
     window.removeEventListener("preparation-calendar-updated", refreshCalendar)
   }
 }, [base,campaignId])

 async function configureClock() {
   if (configure) { setConfigure(false); return }
   setConfigure(true)
   setCalendarId(clock?.id ?? "")
   setShared(clock?.shared ?? false)
   setChoicesLoaded(false)
   setError("")
   try {
     const { data } = await apiClient.get<{ entries: PreparationEntry[] }>(base)
     setChoices(data.entries.filter(entry => !entry.archived && entry.kind === "calendar" && entry.data.calendar))
     setChoicesLoaded(true)
   } catch { setError("Não foi possível carregar os calendários ativos.") }
 }

 async function update(input: Record<string, unknown>) {
   if (writing.current) return false
   writing.current = true
   ++readGeneration.current
   setBusy(true)
   setError("")
   try {
     const { data } = await apiClient.patch<{ clock: Clock | null }>(base + "/clock", input)
     setClock(data.clock)
     window.dispatchEvent(new CustomEvent("preparation-calendar-updated", { detail: campaignId }))
     return true
   } catch {
     setError("Não foi possível atualizar o calendário. Confira a data antes de tentar novamente.")
     try {
       const { data } = await apiClient.get<{ clock: Clock | null }>(base + "/clock")
       setClock(data.clock)
     } catch { /* Keep the last known date. */ }
     return false
   } finally { writing.current = false; setBusy(false) }
 }

 const advance = (amount: number) => update({ action: "advance", id: clock?.id, revision: clock?.revision, minutes: amount })

 return <div className={compact?"flex min-w-0 flex-wrap items-center gap-2 empty:hidden":undefined}>
 {compact && (master || clock) && (master
   ? <button ref={calendarTrigger} type="button" className={button+" max-w-full"} aria-expanded={panel==="calendar"} aria-controls={calendarPanelId}
       onClick={()=>setPanel(panel==="calendar"?undefined:"calendar")}>
       <CalendarDays size={16} className="shrink-0 text-accent" aria-hidden="true" />
       <span className="truncate">{clock?.date??"Calendário"}</span>
     </button>
   : <span className="flex min-w-0 items-center gap-2 text-xs text-textH"><CalendarDays size={16} className="shrink-0 text-accent" aria-hidden="true"/>{clock?.date}</span>)}
 {(master||clock)&&(!compact||panel==="calendar")&&<section id={calendarPanelId} aria-label="Calendário principal"
   onKeyDown={event=>{if(compact&&event.key==="Escape"&&!event.defaultPrevented){setPanel(undefined);calendarTrigger.current?.focus()}}}
   className={compact?"absolute inset-x-3 top-full z-30 grid max-h-[65dvh] gap-2 overflow-y-auto rounded-xl border border-border bg-bg p-3 shadow-theme-lg sm:left-auto sm:w-[min(40rem,calc(100vw-1.5rem))]":"sticky top-0 z-20 grid gap-2 border-b border-border bg-bg px-3 py-2 sm:px-4"}>
   <div className="flex flex-wrap items-center justify-between gap-2">
     <div className="flex min-w-0 items-center gap-2 text-sm">
       <CalendarDays size={17} className="shrink-0 text-accent" aria-hidden="true" />
       <span aria-live="polite" className="break-words font-medium text-textH">{clock?.date ?? "Calendário principal"}</span>
       {master && clock && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-textMuted">
         {clock.shared ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
         {clock.shared ? "Visível aos jogadores" : "Privado"}
       </span>}
     </div>
     {master && <div className="flex flex-wrap items-center gap-1.5">
       {clock?.id && <div role="group" aria-label="Avançar o tempo" className="flex flex-wrap gap-1">
         {presets.map(([amount,label])=><button key={amount} type="button" className={button} disabled={busy} onClick={()=>void advance(amount)}>+{label}</button>)}
       </div>}
       <button type="button" className={button} aria-expanded={configure} disabled={busy} onClick={()=>void configureClock()}><Settings2 size={14} aria-hidden="true"/> {clock ? "Opções" : "Configurar"}</button>
     </div>}
   </div>
   {master && configure && <div className="grid gap-2 rounded-xl border border-border bg-bg-subtle p-3">
     <form className="flex flex-wrap items-end gap-2" onSubmit={async event=>{
       event.preventDefault()
       if (choicesLoaded && await update({ action:"configure", calendarId:calendarId||null, shared })) setConfigure(false)
     }}>
       <label className="grid gap-1 text-xs">Calendário
         <Select className="input-base" value={calendarId} disabled={busy||!choicesLoaded} onChange={event=>setCalendarId(event.target.value)}>
           <option value="">Nenhum</option>
           {choices.map(entry=><option key={entry.id} value={entry.id}>{entry.title}</option>)}
         </Select>
       </label>
       <label className="flex min-h-8 items-center gap-2 text-xs"><input type="checkbox" checked={shared} disabled={busy||!calendarId} onChange={event=>setShared(event.target.checked)}/> Mostrar data e hora aos jogadores</label>
       <button className={button} type="submit" disabled={busy||!choicesLoaded}>Salvar calendário principal</button>
       <Link className={button} to={library}>Abrir Biblioteca</Link>
     </form>
     {choicesLoaded && !choices.length && <p className="text-xs text-textMuted">Crie e configure um registro do tipo Calendário na Biblioteca.</p>}
     {clock?.id&&<form className="flex flex-wrap items-end gap-2" onSubmit={async event=>{
       event.preventDefault()
       if(Number.isSafeInteger(Number(minutes))&&Number(minutes)>=1&&Number(minutes)<=5256000&&await advance(Number(minutes)))setMinutes("")
     }}>
       <label className="grid gap-1 text-xs">Minutos personalizados
         <input className="input-base w-32" type="number" min={1} max={5256000} step={1} required disabled={busy} value={minutes} onChange={event=>setMinutes(event.target.value)}/>
       </label>
       <button type="submit" className={button} disabled={busy||!minutes}>Avançar</button>
     </form>}
   </div>}
   {error&&<p role="alert" className="text-xs text-danger">{error}</p>}
 </section>}<CampaignWorld campaignId={campaignId} master={master} compact={compact}
   expandedOverride={compact?panel==="world":undefined} onExpandedChange={compact?next=>setPanel(next?"world":undefined):undefined} /></div>
}
