import { useEffect, useRef, useState } from "react"
import type { EncounterPhase } from "../../web/src/shared/campaign/preparation"
import type { PreparedOwlbearRun } from "./launchPreparedPhase"

type Props = {
  load: () => Promise<PreparedOwlbearRun[]>
  launch: (run: PreparedOwlbearRun, encounter: PreparedOwlbearRun["encounters"][number], phase: EncounterPhase) => Promise<string[]>
}

export function PreparedEncountersPanel({ load, launch }: Props) {
  const [runs, setRuns] = useState<PreparedOwlbearRun[]>([])
  const [runId, setRunId] = useState("")
  const [encounterId, setEncounterId] = useState("")
  const [loading, setLoading] = useState(true)
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const launching = useRef(false)

  useEffect(() => {
    let current = true
    setLoading(true)
    setError("")
    void load().then(result => {
      if (current) setRuns(result)
    }).catch(cause => {
      if (current) {
        setRuns([])
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    }).finally(() => {
      if (current) setLoading(false)
    })
    return () => { current = false }
  }, [load, refresh])

  const run = runs.find(item => item.id === runId) ?? runs[0]
  const prepared = run?.encounters.find(item => item.id === encounterId) ?? run?.encounters[0]
  async function start(phases: EncounterPhase[]) {
    if (!run || !prepared || launching.current) return
    launching.current = true
    setBusy(true)
    setError("")
    setNotice("")
    const notices: string[] = []
    let phaseTitle = ""
    try {
      for (const phase of phases) {
        phaseTitle = phase.title
        const warnings = await launch(run, prepared, phase)
        notices.push(phase.title + " · " + (warnings.length ? warnings.join(" ") : "Lançada no mapa e na iniciativa."))
        setNotice(notices.join("\n"))
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(phaseTitle + " · " + message + " Você pode tentar novamente nesta cena.")
    } finally {
      launching.current = false
      setBusy(false)
    }
  }

  return <section className="mb-3 grid gap-2 rounded-lg border border-border p-3">
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-semibold">Encontros preparados</h2>
      <button type="button" className="text-xs text-accent" disabled={loading || busy} onClick={() => setRefresh(value => value + 1)}>Atualizar</button>
    </div>
    {loading ? <p className="text-xs">Carregando conduções...</p> : run && prepared ? <>
      <label className="grid gap-1 text-xs">Condução
        <select className="input-base" value={run.id} disabled={busy} onChange={event => { setRunId(event.target.value); setEncounterId(""); setNotice(""); setError("") }}>
          {runs.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs">Encontro
        <select className="input-base" value={prepared.id} disabled={busy} onChange={event => { setEncounterId(event.target.value); setNotice(""); setError("") }}>
          {run.encounters.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>
      {prepared.encounter.phases.map(phase => <div key={phase.id} className="grid gap-1 rounded border border-border p-2 text-xs">
        <strong>{phase.title}</strong>
        {phase.notes && <p className="whitespace-pre-wrap">{phase.notes}</p>}
        <span>{phase.members.reduce((count, member) => count + member.quantity, 0)} criaturas previstas</span>
        <button type="button" className="rounded bg-accentBg p-2 text-accent" disabled={busy} onClick={() => void start([phase])}>Lançar fase</button>
      </div>)}
      {prepared.encounter.phases.length > 1 && <button type="button" className="rounded border border-border p-2 text-xs" disabled={busy} onClick={() => {
        if (window.confirm("Lançar todas as fases deste encontro agora?")) void start(prepared.encounter.phases)
      }}>Lançar encontro inteiro</button>}
      {busy && <p role="status" className="text-xs">Lançando na cena e na iniciativa...</p>}
    </> : !error && <p className="text-xs">Inicie a condução de um roteiro com encontros na Central do Mestre.</p>}
    {notice && <p role="status" className="whitespace-pre-wrap text-xs">{notice}</p>}
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
  </section>
}
