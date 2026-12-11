import { ChevronDown } from "lucide-react"
import { MarkdownText } from "../../../components/ui/MarkdownText"
import type { CharacterRelationship } from "../../../models/characters/characterProfile"

export function CharacterRelationships({ relationships }: { relationships: CharacterRelationship[] }) {
  return (
    <div className="grid min-w-0 gap-3">
      {relationships.map(entry => {
        const hasDescription = Boolean(entry.description?.trim())
        const heading = (
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
            <h3 className="min-w-0 break-words text-base font-semibold text-textH">
              {entry.name || "Sem nome"}
            </h3>
            <span className="max-w-full break-words rounded-md bg-accentBg px-2 py-0.5 text-xs text-accent">
              {entry.relation || "Vínculo não definido"}
            </span>
          </div>
        )

        return hasDescription ? (
          <details key={entry.id} className="group min-w-0 overflow-hidden rounded-lg border border-border bg-bg-subtle open:border-accentBorder">
            <summary className="cursor-pointer list-none p-3 transition-colors hover:bg-bg-elevated focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent sm:p-4 [&::-webkit-details-marker]:hidden">
              <div className="flex min-w-0 items-start gap-3">
                {heading}
                <span className="flex shrink-0 items-center gap-1 pt-1 text-xs text-textMuted">
                  <span className="hidden sm:inline group-open:hidden">Ver detalhes</span>
                  <span className="hidden group-open:sm:inline">Recolher</span>
                  <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180" />
                </span>
              </div>
              <div className="mt-2 max-h-12 overflow-hidden text-sm leading-6 text-textMuted group-open:hidden" aria-hidden="true">
                <MarkdownText text={entry.description} className="line-clamp-2 [&>*]:!m-0" />
              </div>
            </summary>
            <div className="min-w-0 border-t border-border p-3 sm:p-4">
              <MarkdownText text={entry.description} className="max-w-prose text-sm leading-relaxed text-text" />
            </div>
          </details>
        ) : (
          <article key={entry.id} className="min-w-0 rounded-lg border border-border bg-bg-subtle p-3 sm:p-4">
            {heading}
            <p className="mt-2 text-xs text-textMuted">Descrição não informada.</p>
          </article>
        )
      })}
    </div>
  )
}
