type Props = {
  side: string
  current: number
  max: number
  onUse: () => void
  onRecover: () => void
  onRemove?: () => void
  compact?: boolean
}
export function HitDiceRow({ side, current, max, onUse, onRecover, onRemove, compact = false }: Props) {
  if (compact) return <div className="min-w-0 rounded-lg border border-border bg-bg-subtle p-1.5 text-center">
    <div className="text-[10px] font-semibold uppercase text-textMuted">{side}</div>
    <div className="text-sm font-bold tabular-nums text-textH">{current}<span className="font-normal text-textMuted"> / {max}</span></div>
    <div className="mt-1 flex flex-wrap gap-1">
      <button type="button" aria-label={`Usar dado ${side}`} disabled={current <= 0} className="flex-1 rounded border border-border px-1 py-1 text-[10px] text-text disabled:opacity-50" onClick={onUse}>Usar</button>
      <button type="button" aria-label={`Recuperar dado ${side}`} disabled={current >= max} className="flex-1 rounded border border-border px-1 py-1 text-[10px] text-text disabled:opacity-50" onClick={onRecover}>Rec.</button>
    </div>
  </div>
  return <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-2">
    <span className="whitespace-nowrap text-sm text-text">{current}{side} / {max}{side}</span>
    <button type="button" disabled={current <= 0} className="rounded-md border border-border px-2 py-1 text-xs text-text disabled:cursor-not-allowed disabled:opacity-50" onClick={onUse}>Usar</button>
    <button type="button" disabled={current >= max} className="rounded-md border border-border px-2 py-1 text-xs text-text disabled:cursor-not-allowed disabled:opacity-50" onClick={onRecover}>Rec.</button>
    {onRemove && <button type="button" aria-label={`Remover dado ${side}`} className="rounded-md border border-border px-2 py-1 text-xs text-text" onClick={onRemove}>✕</button>}
  </div>
}
