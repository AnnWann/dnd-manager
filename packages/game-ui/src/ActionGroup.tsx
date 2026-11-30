import { GameEntityCard, type EntityAppearance } from "./GameEntityCard"
export type ActionGroupEntry = { id: string; name: string; usageMaximum?: number; usageRemaining?: number; resourceSummary?: string; customAbilityRoll?: { mode: string }; ability?: { appearance?: EntityAppearance }; filter?: string }
export function ActionGroup<T extends ActionGroupEntry>({ title, entries, onSelect, emptyMessage }: {
  title: string; entries: readonly T[]; onSelect: (entry: T) => void; emptyMessage?: string
}) {
  return <div className="mt-2">
    <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-textMuted">{title}</div>
    {entries.length ? <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-4">
      {entries.map(entry => <GameEntityCard key={entry.id} name={entry.name} appearance={entry.ability?.appearance} fallback={entry.filter === "passive" ? "book-open" : entry.filter === "reaction" ? "shield" : "zap"} onSelect={() => onSelect(entry)}>
        {entry.usageMaximum !== undefined ? <span className="mt-1 block text-[10px] font-medium text-textMuted">{entry.usageRemaining ?? 0}/{entry.usageMaximum} usos</span> : null}
        {entry.resourceSummary ? <span className="mt-1 block text-[10px] font-medium text-textMuted">{entry.resourceSummary}</span> : null}
        {entry.customAbilityRoll ? <span className="mt-1 block text-[10px] font-medium text-accent">{entry.customAbilityRoll.mode === "automatic" ? "rolagem automática" : "rolagem manual"}</span> : null}
      </GameEntityCard>)}
    </div> : <p className="rounded-lg border border-dashed border-border bg-bg-subtle px-3 py-3 text-xs text-textMuted">{emptyMessage ?? "Nenhuma ação disponível."}</p>}
  </div>
}
