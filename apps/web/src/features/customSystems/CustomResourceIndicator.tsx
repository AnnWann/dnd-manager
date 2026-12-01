import type { CustomSystemPresentationItem } from "../../models/customSystems/CustomSystemDefinition"

export function CustomResourceIndicator({current,maximum,minimum=0,temporary=0,presentation}: {current:number;maximum?:number;minimum?:number;temporary?:number;presentation?:CustomSystemPresentationItem}) {
  if (maximum === undefined || !Number.isFinite(maximum)) return null
  const range = maximum-minimum
  const fraction = range > 0 ? Math.max(0,Math.min(1,(current-minimum)/range)) : 0
  const visual = presentation?.visual ?? "auto"
  const color = presentation?.appearance?.iconColor
  const fill = color && /^#[0-9a-f]{6}$/i.test(color) ? color : "var(--accent)"
  const discrete = Number.isInteger(range) && range > 0 && range <= 40 && (visual === "charges" || (visual === "auto" && range <= 12))
  return <div className="mt-1 grid min-w-0 gap-1">
    <div className="text-center text-xs tabular-nums text-textMuted">{current} / {maximum}{temporary ? ` · +${temporary} temporário` : ""}</div>
    {visual !== "number" && (discrete ? <div className="grid gap-0.5" style={{gridTemplateColumns:`repeat(${Math.min(range,12)},minmax(0,1fr))`}} aria-hidden="true">{Array.from({length:range},(_,i)=><span key={i} className="h-2 rounded-sm border border-borderStrong" style={{backgroundColor:i<current-minimum?fill:undefined,borderColor:i<current-minimum?fill:undefined}}/>)}</div> : <div role="progressbar" aria-label="Recurso disponível" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction*100)} className="h-2 overflow-hidden rounded-full border border-borderStrong bg-bg-subtle"><div className="h-full rounded-full" style={{width:`${fraction*100}%`,backgroundColor:fill}}/></div>)}
  </div>
}
