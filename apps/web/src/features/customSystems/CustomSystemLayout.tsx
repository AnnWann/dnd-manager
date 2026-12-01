import { useState, type ReactNode, type CSSProperties } from "react"
import type { CustomSystemDefinition, CustomSystemLayoutGroup } from "../../models/customSystems/CustomSystemDefinition"
import type { ResolvedCustomSystemPresentationItem } from "../../lib/customSystems/CustomSystemPresentation"
import { isPresentationItemVisible } from "../../lib/customSystems/CustomSystemPresentation"
import { EntityVisual } from "../../../../../packages/game-ui/src/GameEntityCard"

export function CustomSystemLayout({ definition, items, role, render }: { definition: CustomSystemDefinition; items: ResolvedCustomSystemPresentationItem[]; role: "player" | "master"; render: (item: ResolvedCustomSystemPresentationItem) => ReactNode }) {
  const groups = (definition.presentation?.groups ?? []).slice(0,100)
  const byId = new Map(groups.map(group => [group.id,group]))
  // Reject cycles and missing parents without hiding mechanical elements.
  function parent(id?: string): string | undefined {
    if (!id || !byId.has(id)) return undefined
    const seen = new Set<string>()
    let next: string | undefined = id
    while(next) { if(seen.has(next) || !byId.has(next)) return undefined; seen.add(next); next = byId.get(next)?.parentId }
    return id
  }
  function children(id?: string): ReactNode {
    const leaves = items.filter(item => parent(item.groupId) === id)
    const nested = groups.filter(group => parent(group.parentId) === id)
    return <>{nested.filter(group => isPresentationItemVisible({key:group.id,hiddenForPlayer:group.hiddenForPlayer,hiddenForMaster:group.hiddenForMaster},role)).map(group => <Group key={group.id} group={group}>{children(group.id)}</Group>)}{leaves.filter(item => isPresentationItemVisible(item,role)).map(item => <div key={item.key} className={item.width === "full" || item.kind === "ability" ? "custom-layout-full min-w-0" : "min-w-0"}>{render(item)}</div>)}</>
  }
  return <div className="custom-layout-root">{children()}</div>
}
function Group({group,children}:{group:CustomSystemLayoutGroup;children:ReactNode}) {
  const [collapsed,setCollapsed] = useState(Boolean(group.initiallyCollapsed))
  const style = {"--layout-columns":Math.max(1,Math.min(6,Math.trunc(group.columns || 3))),gap:({none:0,compact:4,normal:8,wide:16})[group.gap ?? "normal"],alignItems:group.align ?? "stretch",justifyContent:group.justify === "between" ? "space-between" : group.justify ?? "start"} as CSSProperties
  return <section className={`custom-layout-group custom-layout-width-${group.width ?? "full"} min-w-0 rounded-lg ${group.border !== false ? "border border-border p-2" : ""} ${group.background ? "bg-bg-subtle p-2" : ""}`}>
    {(group.showTitle !== false || group.collapsible) && <div className="mb-2 flex items-center gap-2">{group.appearance && <EntityVisual appearance={group.appearance} fallback="sparkles"/>}{group.showTitle !== false && <h3 className="min-w-0 flex-1 break-words text-sm font-semibold text-textH">{group.title}</h3>}{group.collapsible && <button type="button" aria-expanded={!collapsed} onClick={()=>setCollapsed(value=>!value)} className="rounded border border-border px-2 py-1 text-xs">{collapsed?"Expandir":"Recolher"}</button>}</div>}
    {!collapsed || !group.collapsible ? <>{group.description && <p className="mb-2 text-xs text-textMuted">{group.description}</p>}<div style={style} className={`custom-layout-children custom-layout-${group.layout} ${group.narrowColumn !== false ? "custom-layout-responsive" : ""}`}>{children}</div></> : null}
  </section>
}
