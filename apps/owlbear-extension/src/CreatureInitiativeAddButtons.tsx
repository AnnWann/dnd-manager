import { EyeOff } from "lucide-react"

export function CreatureInitiativeAddButtons({ disabled, pending, onAdd }: {
  disabled: boolean
  pending: boolean
  onAdd: (hidden: boolean) => void
}) {
  return <div className="grid gap-2">
    <button type="button" disabled={disabled || pending} onClick={() => onAdd(false)}
      className="rounded-lg border border-accentBorder bg-accentBg px-3 py-2 text-sm font-semibold disabled:opacity-40">
      Adicionar à iniciativa
    </button>
    <button type="button" disabled={disabled || pending} onClick={() => onAdd(true)}
      className="inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-bg-subtle px-3 py-2 text-sm font-semibold disabled:opacity-40">
      <EyeOff aria-hidden="true" className="h-4 w-4 shrink-0" />
      Adicionar à iniciativa oculto
    </button>
    {pending && <p role="status" className="text-xs text-textMuted">Aguardando confirmação...</p>}
  </div>
}
