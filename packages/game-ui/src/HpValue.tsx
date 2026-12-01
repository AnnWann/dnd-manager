type HpValueProps = { label: string; value: number; variant?: "compact" | "summary"; tone?: "success" | "danger" | "warning" | "info" }

/** Read-only HP value with no session or character dependencies. */
export function HpValue({ label, value, variant = "compact", tone }: HpValueProps) {
  const summary = variant === "summary"
  return (
    <div className={(summary
      ? "flex min-w-0 flex-col items-center rounded-lg border border-border bg-bg-subtle p-3 text-center"
      : "flex min-w-0 flex-col items-center rounded-lg border border-border bg-bg-subtle px-2 py-2 text-center") + (tone ? ` game-state-${tone}` : "")}>
      <div className="flex min-h-[2.5em] w-full flex-1 items-center justify-center text-[10px] leading-tight uppercase tracking-wide text-textMuted break-words">{label}</div>
      <div className={(summary
        ? "mt-1 text-xl tabular-nums font-semibold text-textH"
        : "mt-1 text-lg tabular-nums font-semibold text-textH") + (tone ? " !text-current" : "")}>{value}</div>
    </div>
  )
}
