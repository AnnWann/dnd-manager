import { layoutNodes } from "./layoutOrdering"
import { useState, type ReactNode, type CSSProperties, type HTMLAttributes } from "react"
import type { CustomSystemDefinition, CustomSystemLayoutGroup } from "../../models/customSystems/CustomSystemDefinition"
import type { ResolvedCustomSystemPresentationItem } from "../../lib/customSystems/CustomSystemPresentation"
import { isPresentationItemVisible } from "../../lib/customSystems/CustomSystemPresentation"
import { EntityVisual } from "../../../../../packages/game-ui/src/GameEntityCard"

type DragProps = (key:string)=>HTMLAttributes<HTMLElement>
function widthStyle(percent?:number):CSSProperties|undefined {return percent&&Number.isFinite(percent)?{"--custom-percent":Math.max(10,Math.min(100,percent))+"%"} as CSSProperties:undefined}
export function CustomSystemLayout({ definition, items, role, render, drag }: { definition: CustomSystemDefinition; items: ResolvedCustomSystemPresentationItem[]; role: "player" | "master"; render: (item: ResolvedCustomSystemPresentationItem) => ReactNode; drag?:DragProps }) {
  const groups = (definition.presentation?.groups ?? []).slice(0,100)
  function children(id?:string):ReactNode {
    return layoutNodes(groups,items,id).map(node=>node.kind==="group"?isPresentationItemVisible({key:node.key,hiddenForPlayer:node.group.hiddenForPlayer,hiddenForMaster:node.group.hiddenForMaster},role)?<Group key={node.key} group={node.group} drag={drag}>{children(node.group.id)}</Group>:null:isPresentationItemVisible(node.item,role)?<div key={node.key} data-layout-key={node.key} className={`min-w-0 ${node.item.widthPercent ? "custom-layout-percent" : node.item.width==="full"||node.item.kind==="ability"?"custom-layout-full":""}`} style={widthStyle(node.item.widthPercent)} {...drag?.(node.key)}>{render(node.item)}</div>:null)
  }
  return <div className="custom-layout-root">{children()}</div>
}
function Group({group,children,drag}:{group:CustomSystemLayoutGroup;children:ReactNode;drag?:DragProps}) {
  const [collapsed,setCollapsed] = useState(Boolean(group.initiallyCollapsed))
  const style = {"--layout-columns":Math.max(1,Math.min(6,Math.trunc(group.columns || 3))),gap:({none:0,compact:4,normal:8,wide:16})[group.gap ?? "normal"],alignItems:group.align ?? "stretch",justifyContent:group.justify === "between" ? "space-between" : group.justify ?? "start"} as CSSProperties
  return <section data-layout-key={"group:"+group.id} style={widthStyle(group.widthPercent)} {...drag?.("group:"+group.id)} className={`custom-layout-group ${group.widthPercent?"custom-layout-percent":`custom-layout-width-${group.width ?? "full"}`} min-w-0 rounded-lg ${group.border !== false ? "border border-border p-2" : ""} ${group.background ? "bg-bg-subtle p-2" : ""}`}>
    {(group.showTitle !== false || group.collapsible) && <div className="mb-2 flex items-center gap-2">{group.appearance && <EntityVisual appearance={group.appearance} fallback="sparkles"/>}{group.showTitle !== false && <h3 className="min-w-0 flex-1 break-words text-sm font-semibold text-textH">{group.title}</h3>}{group.collapsible && <button type="button" aria-expanded={!collapsed} onClick={()=>setCollapsed(value=>!value)} className="rounded border border-border px-2 py-1 text-xs">{collapsed?"Expandir":"Recolher"}</button>}</div>}
    {!collapsed || !group.collapsible ? <>{group.description && <p className="mb-2 text-xs text-textMuted">{group.description}</p>}<div style={style} className={`custom-layout-children custom-layout-${group.layout} ${group.narrowColumn !== false ? "custom-layout-responsive" : ""}`}>{children}</div></> : null}
  </section>
}
