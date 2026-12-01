import type { ReactNode } from "react"
import { ChevronDown } from "lucide-react"
import type { Ability } from "../../../models/abilities/Ability"

export function AbilityCatalogue({ abilities, groupBySource, sourceLabel, render, compact = true }: {
  abilities: Ability[]
  groupBySource: boolean
  sourceLabel: (ability: Ability) => string | undefined
  render: (ability: Ability) => ReactNode
  compact?: boolean
}) {
  const grid = compact ? "grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] items-start gap-1.5" : "grid min-w-0 gap-2"
  if (!groupBySource) return <div className={grid}>{abilities.map(render)}</div>
  const groups = new Map<string, Ability[]>()
  for (const ability of abilities) {
    const label = sourceLabel(ability) || "Habilidades próprias"
    const entries = groups.get(label) ?? []
    entries.push(ability)
    groups.set(label, entries)
  }
  return <div className="grid min-w-0 gap-2">{[...groups].map(([label, entries]) => <details key={label} open className="group rounded-lg border border-border p-2">
    <summary className="flex cursor-pointer list-none items-center gap-2 py-1 text-xs font-semibold text-textH"><ChevronDown className="h-4 w-4 shrink-0 text-textMuted group-open:rotate-180" /><span className="min-w-0 flex-1 break-words">{label}</span><span className="text-textMuted">{entries.length}</span></summary>
    <div className={grid}>{entries.map(render)}</div>
  </details>)}</div>
}
export function abilityCatalogueIcon(ability: Ability) {
  if (ability.category === "feat") return "star" as const
  if (ability.category === "martialArts") return "swords" as const
  if (ability.actionKind === "reaction") return "shield" as const
  if (ability.kind === "passive" || ability.kind === "feature") return "book-open" as const
  return "zap" as const
}
