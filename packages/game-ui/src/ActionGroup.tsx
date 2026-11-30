import { GameEntityCard, type EntityAppearance } from "./GameEntityCard"
export type ActionGroupEntry = { id: string; name: string; usageMaximum?: number; usageRemaining?: number; resourceSummary?: string; customAbilityRoll?: { mode: string }; ability?: { appearance?: EntityAppearance }; filter?: string }
export function ActionGroup<T extends ActionGroupEntry>({ title, entries, onSelect, emptyMessage, favoriteIds, onToggleFavorite }: {
  title: string; entries: readonly T[]; onSelect: (entry: T) => void; emptyMessage?: string
  favoriteIds?: readonly string[]
  onToggleFavorite?: (id: string) => void
}) {
  return <div className="mt-2">
    <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-textMuted">{title}</div>
    {entries.length ? <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-4">
      {entries.map(entry => <div key={entry.id} className="flex min-w-0 gap-1"><div className="grid min-w-0 flex-1"><GameEntityCard name={entry.name} appearance={entry.ability?.appearance} fallback={entry.filter === "passive" ? "book-open" : entry.filter === "reaction" ? "shield" : "zap"} onSelect={() => onSelect(entry)}>
        {entry.usageMaximum !== undefined ? <span className="mt-1 block text-[10px] font-medium text-textMuted">{entry.usageRemaining ?? 0}/{entry.usageMaximum} usos</span> : null}
        {entry.resourceSummary ? <span className="mt-1 block text-[10px] font-medium text-textMuted">{entry.resourceSummary}</span> : null}
        {entry.customAbilityRoll ? <span className="mt-1 block text-[10px] font-medium text-accent">{entry.customAbilityRoll.mode === "automatic" ? "rolagem automática" : "rolagem manual"}</span> : null}
      </GameEntityCard></div>{onToggleFavorite && <button type="button" aria-label={`Favoritar ${entry.name}`} aria-pressed={favoriteIds?.includes(entry.id) ?? false} onClick={() => onToggleFavorite(entry.id)} className="shrink-0 rounded-md border border-border px-1 text-sm text-accent">{favoriteIds?.includes(entry.id) ? "★" : "☆"}</button>}</div>)}
    </div> : <p className="rounded-lg border border-dashed border-border bg-bg-subtle px-3 py-3 text-xs text-textMuted">{emptyMessage ?? "Nenhuma ação disponível."}</p>}
  </div>
}
