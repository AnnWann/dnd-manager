import { useState, type ReactNode } from "react"
import { ChevronRight } from "lucide-react"
import { Modal } from "../../../components/ui/Modal"
import { EntityVisual, itemIcon } from "../../../../../../packages/game-ui/src/GameEntityCard"
import type { Itemmable } from "../../../models/items/item"

export function EquipmentDetailsTile({ item, name, subtitle, children, actions }: { item: Itemmable; name?: string; subtitle?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const label = name || item.name || "Item sem nome"
  return <div className="grid min-w-0 gap-1 rounded-lg border border-border bg-bg-subtle p-1">
    <button type="button" onClick={() => setOpen(true)} className="flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1.5 text-left hover:bg-accentBg focus-visible:ring-2 focus-visible:ring-accent">
      <EntityVisual appearance={item.appearance} fallback={itemIcon(item.kind, item.equipSlot)} />
      <span className="min-w-0 flex-1"><span className="block break-words text-xs font-semibold text-textH">{label}</span>{subtitle && <span className="block break-words text-[10px] text-textMuted">{subtitle}</span>}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-textMuted" />
    </button>
    {actions}
    {open && <Modal title={label} onClose={() => setOpen(false)}>{children}</Modal>}
  </div>
}
