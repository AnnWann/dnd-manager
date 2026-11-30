import type { ReactNode } from "react"
import { ArrowLeft, Swords, TrendingUp } from "lucide-react"

/** Site character header extracted without changing its visuals or navigation semantics. */
export function CharacterSheetHeader({ name, summary, portrait, experience, onBack, onLevelUp, onCombat, inCombat = false, extra }: {
  name: string
  summary?: string
  portrait?: string
  experience?: { progressPercent: number; experienceRemaining: number; level: number }
  onBack?: () => void
  onLevelUp?: () => void
  onCombat?: () => void
  inCombat?: boolean
  extra?: ReactNode
}) {
  return <header className="relative flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-bg p-3 shadow-theme-sm">
    {onBack ? <button type="button" onClick={onBack}
      className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-textH hover:bg-accentBg">
      <ArrowLeft className="h-4 w-4" /> Selecionar personagem
    </button> : null}
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-accentBorder bg-accentBg font-semibold text-accent">{portrait && /^https:\/\//i.test(portrait) ? <img src={portrait} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : name.trim().split(/\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase()}</span>
      <div className="min-w-0 flex-1 text-left">
      <div className="truncate font-semibold text-textH">{name}</div>
      {summary ? <div className="break-words text-xs text-textMuted">{summary}</div> : null}
      {experience && <div className="mt-1 max-w-64" title={experience.level >= 20 ? "Nível máximo" : `${experience.experienceRemaining} XP restantes`}><div role="progressbar" aria-label="Progresso de experiência" aria-valuenow={Math.round(experience.progressPercent)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 overflow-hidden rounded-full bg-bg-subtle"><div className="h-full rounded-full bg-accent" style={{width:`${experience.progressPercent}%`}} /></div></div>}
    </div>
    </div>
    {inCombat && onCombat ? <button type="button" onClick={onCombat}
      className="order-last mx-auto inline-flex w-full items-center justify-center gap-2 rounded-lg border border-danger bg-dangerBg px-4 py-2 text-sm font-semibold text-danger transition hover:brightness-110 sm:order-none sm:w-auto"
      title="Abrir iniciativa"><Swords className="h-4 w-4"/> Em combate</button> : null}
    {onLevelUp ? <div className="flex shrink-0 items-center gap-2">
      <button type="button" onClick={onLevelUp}
        className="inline-flex items-center gap-2 rounded-lg border border-accentBorder bg-accentBg px-3 py-2 text-sm font-medium text-textH hover:bg-bg-subtle">
        <TrendingUp className="h-4 w-4"/> Subir de nível
      </button>
    </div> : null}
    {extra}
  </header>
}
