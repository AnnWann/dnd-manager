import type { ReactNode, MouseEvent } from "react"

/** Search and results rendering only. Skill lookup and permission checks stay in the host. */
export function CharacterSheetSkillSearch({
  query, onQueryChange, hasQuery, hasResults, children,
}: {
  query: string
  onQueryChange: (value: string) => void
  hasQuery: boolean
  hasResults: boolean
  children: ReactNode
}) {
  return <>
    <input value={query} aria-label="Buscar perícia pelo nome"
      placeholder="Buscar perícia pelo nome"
      className="h-10 w-full rounded-lg border border-border bg-bg px-3 text-sm text-textH"
      onChange={event => onQueryChange(event.target.value)} />
    {hasQuery
      ? hasResults
        ? <div className="mt-2 grid gap-1 sm:grid-cols-2 xl:grid-cols-3">{children}</div>
        : <p className="mt-2 text-xs text-textMuted">Nenhuma perícia corresponde à busca.</p>
      : <p className="mt-2 text-xs text-textMuted">Digite para localizar uma perícia.</p>}
  </>
}

export function CharacterSheetSpellAttackTile({
  label, attackBonus, saveDc, onRoll,
}: {
  label: string
  attackBonus: string
  saveDc: number
  onRoll: (event: MouseEvent<HTMLButtonElement>) => void
}) {
  return <button type="button" onClick={onRoll} title="Rolar ataque mágico" aria-label={`Rolar ataque mágico de ${label}: ${attackBonus}; CD ${saveDc}`}
    className="grid min-w-0 gap-1.5 rounded-lg border border-border bg-bg-subtle p-2 text-center hover:border-accentBorder hover:bg-accentBg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
    <span className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">{label}</span>
    <span className="grid grid-cols-2 divide-x divide-border">
      <span className="grid gap-0.5"><span className="text-[10px] text-textMuted">Ataque</span><strong className="text-lg tabular-nums text-textH">{attackBonus}</strong></span>
      <span className="grid gap-0.5"><span className="text-[10px] text-textMuted">CD mágica</span><strong className="text-lg tabular-nums text-textH">{saveDc}</strong></span>
    </span>
    <span className="text-[10px] text-textMuted">Rolar ataque mágico</span>
  </button>
}
