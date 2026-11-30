type Props = { value: number; reduced: boolean; onClick: () => void }

/** UI-only maximum HP control; callers own authorization and mutations. */
export function HpMaximumButton({ value, reduced, onClick }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-0 flex-col items-center rounded-lg border border-border bg-bg-subtle px-2 py-2 text-center transition-colors hover:border-accentBorder hover:bg-accentBg"
    >
      <div className="flex min-h-[2.5em] w-full flex-1 items-center justify-center text-[10px] leading-tight uppercase tracking-wide text-textMuted break-words">Vida máxima</div>
      <div className="relative mt-1 text-lg tabular-nums font-semibold text-textH">{value}{reduced ? <span title="Vida máxima reduzida" aria-label="Vida máxima reduzida" className="absolute -right-2 top-0 text-[9px] text-danger">↓</span> : null}</div>
    </button>
  )
}
