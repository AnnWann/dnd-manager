import type { ReactNode } from "react"

/** Inventory surface shared by website and embedded session clients.
 * The host supplies compartment tiles and actions; this view owns no inventory state.
 */
export function InventoryTileGrid({
  children, empty, isEmpty,
}: {
  children: ReactNode
  empty: ReactNode
  isEmpty: boolean
}) {
  return isEmpty ? (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border px-4 py-8 text-center">
      {empty}
    </div>
  ) : (
    <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] items-start gap-1.5 sm:gap-2">
      {children}
    </div>
  )
}
