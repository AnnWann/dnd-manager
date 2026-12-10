import type { ReactNode, MouseEvent } from "react"

/** Display-only weapon attack card. Dice, ammunition and mutations are supplied by its host. */
export function WeaponAttackTile({
  name, hands, improvised, attackBonus, damage, onOpen, onUnequip, onRollAttack, onRollDamage, ammunition,
  damageTitle = "Rolar apenas o dano no servidor.",
}: {
  name: string
  hands?: 1 | 2
  improvised: boolean
  attackBonus: string
  damage: string
  onOpen: () => void
  onUnequip?: () => void
  onRollAttack: (event: MouseEvent<HTMLButtonElement>) => void
  onRollDamage: () => void
  ammunition?: ReactNode
  damageTitle?: string
}) {
  return <div className="flex min-w-0 flex-col rounded-lg border border-border bg-bg-subtle transition-colors hover:border-accentBorder">
    <button type="button" onClick={onRollAttack} title="Rolar ataque" aria-label={`Rolar ataque com ${name || "arma"}: ${attackBonus}`}
      className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-t-lg px-2 py-3 text-center hover:bg-accentBg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
      <span className="flex min-w-0 flex-wrap items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-textMuted">
        <span className="break-words">{name || "Arma"}{improvised ? " · imp." : ""}</span>
        {hands && <span className="shrink-0 rounded-full border border-accentBorder bg-accentBg px-1 py-0.5 text-[9px] font-semibold text-accent">{hands}M</span>}
      </span>
      <strong className="text-xl tabular-nums text-textH">{attackBonus}</strong>
      <span className="text-[10px] text-textMuted">Rolar ataque</span>
    </button>
    <div className="grid min-w-0 grid-cols-1 gap-1 border-t border-border p-1.5">
      <button type="button" onClick={onRollDamage} title={damageTitle}
        className="flex min-w-0 w-full items-center justify-between gap-1 rounded-md border border-border bg-bg px-2 py-1.5 text-xs hover:border-accentBorder hover:bg-accentBg">
        <span className="text-textMuted">Dano</span><strong className="min-w-0 break-words text-right text-textH">{damage}</strong>
      </button>
      {ammunition}
      <div className="flex flex-wrap gap-1">
        <button type="button" title="Abrir opções de empunhadura, guardar ou largar" onClick={onOpen}
          className="flex-1 rounded-md border border-border bg-bg px-2 py-1.5 text-[11px] font-semibold text-textH hover:border-accentBorder hover:bg-accentBg">Opções</button>
        {onUnequip && <button type="button" title="Desequipar esta arma e movê-la ao inventário sem equipar outra"
          onClick={onUnequip} className="flex-1 rounded-md border border-border bg-bg px-2 py-1.5 text-[11px] font-semibold text-textH hover:border-accentBorder hover:bg-accentBg">Desequipar</button>}
      </div>
    </div>
  </div>
}
