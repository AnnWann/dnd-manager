import type { MouseEvent } from "react"

/** Display-only unarmed attack. Host supplies modifier, damage and roll execution. */
export function UnarmedAttackTile({ monkLevel, attackBonus, damage, onRollAttack, onRollDamage }: {
  monkLevel: number
  attackBonus: string
  damage: string
  onRollAttack: (event: MouseEvent<HTMLButtonElement>) => void
  onRollDamage: () => void
}) {
  return <div className="flex min-w-0 flex-col rounded-lg border border-border bg-bg-subtle hover:border-accentBorder">
    <button type="button" onClick={onRollAttack} title="Rolar ataque desarmado" aria-label={`Rolar ataque desarmado: ${attackBonus}`}
      className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-t-lg px-2 py-3 text-center hover:bg-accentBg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">Ataque desarmado{monkLevel > 0 ? ` · M${monkLevel}` : ""}</span>
      <strong className="text-xl tabular-nums text-textH">{attackBonus}</strong>
      <span className="text-[10px] text-textMuted">Rolar ataque</span>
    </button>
    <div className="border-t border-border p-1.5">
      <button type="button" onClick={onRollDamage} title="Rolar apenas o dano no servidor."
        className="flex w-full items-center justify-between gap-1 rounded-md border border-border bg-bg px-2 py-1.5 text-xs hover:border-accentBorder hover:bg-accentBg">
        <span className="text-textMuted">Dano</span><strong className="text-textH">{damage}</strong>
      </button>
    </div>
  </div>
}
