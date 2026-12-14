import { LogIn, Unplug } from "lucide-react"

export function OwlbearDisconnectedScreen({ origin, onConnect, busy = false, error = "", sessionOnly = false }: {
  origin: string; onConnect: () => void; busy?: boolean; error?: string; sessionOnly?: boolean
}) {
  const domain = new URL(origin).host
  return <main className="owlbear-shell grid min-h-full place-items-center p-5">
    <section className="grid w-full max-w-sm justify-items-center gap-4 rounded-xl border border-border bg-bg p-5 text-center">
      <Unplug aria-hidden="true" className="h-8 w-8 text-textMuted" />
      <h1 className="text-lg font-semibold text-textH">{sessionOnly ? "Sessão desconectada" : "Conecte sua conta"}</h1>
      <p className="text-sm text-textMuted">{sessionOnly ? "Reconecte para usar as ferramentas da sessão." : "As fichas e ferramentas ficam disponíveis após entrar no D&D Manager."}</p>
      <button type="button" disabled={busy} onClick={onConnect}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-accentBorder bg-accentBg px-4 py-3 text-sm font-semibold text-textH disabled:opacity-50">
        <LogIn aria-hidden="true" className="h-4 w-4" />
        {busy ? "Aguardando login…" : sessionOnly ? "Reconectar" : `Entrar em ${domain}`}
      </button>
      {!sessionOnly && <p className="break-all text-xs text-textMuted">{origin}<br/>O login e a autorização acontecem no próprio site.</p>}
      {error && <p role="alert" className="break-words text-xs text-danger">{error}</p>}
    </section>
  </main>
}
