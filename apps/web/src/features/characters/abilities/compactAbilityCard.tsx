import { ChevronRight, Pencil } from "lucide-react"
import { abilityCatalogueIcon } from "./AbilityCatalogue"
import { EntityVisual } from "../../../../../../packages/game-ui/src/GameEntityCard"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"

import { Button } from "../../../components/ui/Button"
import type { Ability } from "../../../models/abilities/Ability"
import {
  abilityRequiresActivation,
  isAbilityBenefitsActive,
} from "../../../models/abilities/abilityActivation"
import { AbilityCard } from "./abilityCard"

type Props = {
  ability: Ability
  sourceLabel?: string
  usageMax?: number
  onEdit?: () => void
  onRemove?: () => void
  onUse?: () => void
  onDeactivate?: () => void
  onRestore?: () => void
  onAnnounce?: () => void
  managing?: boolean
  selected?: boolean
  onToggleSelected?: () => void
}

export function CompactAbilityCard({
  ability,
  sourceLabel,
  usageMax,
  onEdit,
  onRemove,
  onUse,
  onDeactivate,
  onRestore,
  onAnnounce,
  managing = false,
  selected = false,
  onToggleSelected,
}: Props) {
  const [open, setOpen] = useState(false)
  const abilityName = ability.name || "Habilidade sem nome"
  const kindLabel = ability.kind === "passive"
    ? "Passiva"
    : ability.kind === "feature"
      ? "Característica"
      : "Ativa"
  const compactLabel = sourceLabel ? `${kindLabel} • ${sourceLabel}` : kindLabel
  const usage = ability.usage
  const resolvedMax = usage ? Math.max(0, usageMax ?? usage.max) : null
  const remaining = usage && resolvedMax !== null
    ? Math.max(0, resolvedMax - usage.used)
    : null
  const requiresActivation = abilityRequiresActivation(ability)
  const benefitsActive = isAbilityBenefitsActive(ability)
  useEffect(() => {
    if (!open) return
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", closeOnEscape)
    return () => window.removeEventListener("keydown", closeOnEscape)
  }, [open])

  return (
    <>
      <article className="flex min-w-0 items-center gap-1.5 rounded-lg border border-border bg-bg px-2 py-1.5">
        {managing && onToggleSelected && <input type="checkbox" aria-label={`Selecionar ${abilityName}`} checked={selected} onChange={onToggleSelected} className="h-4 w-4 shrink-0" />}
        <button type="button" onClick={() => setOpen(true)} className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1 text-left hover:bg-accentBg">
          <EntityVisual appearance={ability.appearance} fallback={abilityCatalogueIcon(ability)} />
          <span className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold text-textH">{abilityName}</span><span className="block break-words text-[11px] text-textMuted">{compactLabel}{requiresActivation ? benefitsActive ? " · Ativa" : " · Inativa" : ""}{usage && resolvedMax !== null ? ` · ${remaining}/${resolvedMax} usos` : ""}</span></span>
          <ChevronRight className="h-4 w-4 shrink-0 text-textMuted" />
        </button>
        {onEdit && <button type="button" aria-label={`Editar ${abilityName}`} title="Editar" onClick={onEdit} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-textMuted hover:bg-accentBg"><Pencil className="h-4 w-4" /></button>}
      </article>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Detalhes de ${abilityName}`}
              className="fixed inset-0 z-[12000] flex h-screen w-screen items-center justify-center bg-black/80 p-3 sm:p-4"
              onMouseDown={(event) => {
                if (event.currentTarget === event.target) setOpen(false)
              }}
            >
              <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-bg shadow-xl sm:max-h-[calc(100dvh-2rem)]">
                <header className="flex shrink-0 items-start justify-between gap-3 border-b border-accentBorder bg-bg/95 p-4 backdrop-blur">
                  <div className="min-w-0">
                    <h2 className="truncate font-heading text-lg text-textH" title={abilityName}>{abilityName}</h2>
                    <div className="mt-1 truncate text-xs text-textMuted" title={compactLabel}>{compactLabel}</div>
                  </div>
                  <Button className="shrink-0" size="sm" variant="secondary" onClick={() => setOpen(false)}>Fechar</Button>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
                  <AbilityCard
                    ability={ability}
                    sourceLabel={sourceLabel}
                    usageMax={usageMax}
                    onEdit={onEdit ? () => { setOpen(false); onEdit() } : undefined}
                    onRemove={onRemove ? () => { setOpen(false); onRemove() } : undefined}
                    onUse={onUse}
                    onDeactivate={onDeactivate}
                    onRestore={onRestore}
                    onAnnounce={onAnnounce}
                  />
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
