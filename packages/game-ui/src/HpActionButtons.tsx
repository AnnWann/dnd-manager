import { HeartPulse, Swords } from "lucide-react"
type Props = {
  compact?: boolean
  onHeal: () => void
  onDamage: () => void
}

/** Presentation-only HP actions; the host owns permissions and mutations. */
export function HpActionButtons({ compact = false, onHeal, onDamage }: Props) {
  return (
    <div className={compact ? "grid grid-cols-2 gap-2" : "grid grid-cols-2 gap-3"}>
      <button type="button" onClick={onHeal}
        className="flex items-center justify-center gap-2 rounded-lg border game-state-success px-3 py-2 text-xs font-semibold transition-colors">
        <HeartPulse className="h-4 w-4" aria-hidden="true" /> Curar
      </button>
      <button type="button" onClick={onDamage}
        className="flex items-center justify-center gap-2 rounded-lg border game-state-danger px-3 py-2 text-xs font-semibold transition-colors">
        <Swords className="h-4 w-4" aria-hidden="true" /> Dano
      </button>
    </div>
  )
}
