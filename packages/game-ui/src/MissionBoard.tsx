import type { ReactNode } from "react"

export type BoardColumn<TStatus extends string, TItem> = {
  status: TStatus
  label: string
  description: string
  emptyMessage: string
  icon?: ReactNode
  items: readonly TItem[]
}

/** Presentation-only board. The host owns permissions, persistence and commands. */
export function MissionBoard<TStatus extends string, TItem>({
  columns,
  getItemKey,
  renderItem,
}: {
  columns: readonly BoardColumn<TStatus, TItem>[]
  getItemKey: (item: TItem) => string
  renderItem: (item: TItem, status: TStatus) => ReactNode
}) {
  return (
    <div className="grid min-w-0 items-start gap-2 lg:grid-cols-3">
      {columns.map((column) => (
        <section key={column.status} className="overflow-hidden rounded-xl border border-border bg-bg">
          <header className="border-b border-border bg-bg-subtle p-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {column.icon}
                <h2 className="text-sm font-semibold text-textH">{column.label}</h2>
              </div>
              <span className="rounded-full border border-border bg-bg px-2.5 py-1 text-xs font-semibold text-textH">
                {column.items.length}
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-textMuted">{column.description}</p>
          </header>
          <div className="grid gap-2 p-2">
            {column.items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-2 py-4 text-center text-xs text-textMuted">
                {column.emptyMessage}
              </div>
            ) : column.items.map((item) => (
              <div key={getItemKey(item)}>{renderItem(item, column.status)}</div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
