import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, BookOpen, Network, Search, Workflow } from "lucide-react"
import { PREPARATION_LABELS, type PreparationEntry } from "../../shared/campaign/preparation"
import { campaignCommunities, mapPositions } from "./campaignCommunities"
import type { GraphEdge } from "./preparationGraph"

const colors=["#ab93e2","#64bfa4","#d7a16b","#769dd2","#d184a7","#9dbb70"]
const button="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-textH hover:border-accentBorder"
const normalize=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase()
type Props={records:Map<string,PreparationEntry>;edges:GraphEdge[];onOpen:(id:string)=>void;onArrange:()=>void}

export function CampaignRelationshipMap({records,edges,onOpen,onArrange}:Props){
  const model=useMemo(()=>campaignCommunities([...records.keys()],edges,new Map([...records].map(([id,e])=>[id,e.title]))),[records,edges])
  const [groupId,setGroup]=useState("")
  const [selected,setSelected]=useState("")
  const [hover,setHover]=useState("")
  const [query,setQuery]=useState("")
  const canvas=useRef<HTMLDivElement>(null)
  const [width,setWidth]=useState(900)
  useLayoutEffect(()=>{
    const box=canvas.current
    if(!box)return
    const observer=new ResizeObserver(()=>{if(box.clientWidth)setWidth(box.clientWidth)})
    observer.observe(box)
    return ()=>observer.disconnect()
  },[])
  const group=model.groups.find(g=>g.id===groupId)
  const groupName=(id:string)=>model.groups.find(g=>g.id===id)?.isolated?"Sem vínculos":model.groups.find(g=>g.id===id)?.title??records.get(id)?.title??""
  const ids=useMemo(()=>group?.members??model.groups.map(g=>g.id),[group,model])
  const internal=useMemo(()=>{
    if(!group)return []
    return edges.filter(e=>model.owner.get(e.from)===group.id&&model.owner.get(e.to)===group.id)
  },[edges,group,model])
  const links=useMemo(()=>group?internal.map(e=>({...e,weight:1})):model.links,[group,internal,model])
  const {points,height}=useMemo(()=>mapPositions(ids,links,width,group?146:190),[ids,links,width,group])
  useLayoutEffect(()=>{
    if(!group&&canvas.current&&ids.length){
      const first=points.get(ids[0])
      if(first)canvas.current.scrollTop=Math.max(0,first.y-canvas.current.clientHeight/2)
    }
  },[group,points,ids])
  const groupIndex=new Map(model.groups.map((g,i)=>[g.id,i]))
  const color=(id:string)=>colors[(groupIndex.get(model.owner.get(id)??id)??0)%colors.length]
  const active=hover||selected
  const entry=records.get(selected)
  const matches=query.trim()?[...records.values()].filter(e=>normalize(e.title).includes(normalize(query.trim()))):[]
  function go(id:string,item=""){
    setGroup(id);setSelected(item);setHover("");setQuery("")
    requestAnimationFrame(()=>{
      const box=canvas.current
      const target=item&&box?.querySelector<HTMLElement>('[data-map-item="'+CSS.escape(item)+'"]')
      if(target&&box)box.scrollTop=Math.max(0,target.offsetTop-box.clientHeight/2)
      else if(box&&id)box.scrollTop=0
    })
  }
  function pick(id:string){if(group)setSelected(id);else go(id)}
  return <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-bg" aria-label="Mapa de relações">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-3">
      <div className="min-w-0"><h2 className="flex items-center gap-2 font-semibold text-textH"><Network size={17} className="shrink-0 text-accent"/>{group?groupName(group.id):"Mapa da campanha"}</h2>
        <p className="text-xs text-textMuted">{group?group.members.length:records.size} registros · {group?internal.length:edges.length} relações {group?"internas":""}</p></div>
      <div className="flex flex-wrap gap-2">{group&&<button className={button} onClick={()=>go("")}><ArrowLeft size={14}/>Visão geral</button>}
        <button className={button} onClick={onArrange}><Workflow size={15}/>Organizar cartões</button></div>
    </header>
    <div className="relative z-20 border-b border-border p-2">
      <label className="flex items-center gap-2 px-2 text-textMuted"><Search size={15}/><input type="search" aria-label="Localizar no mapa" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Localizar um registro…" className="min-w-0 flex-1 bg-transparent p-1 text-sm text-textH"/></label>
      {query.trim()&&<div className="absolute inset-x-2 top-full grid max-h-56 overflow-y-auto rounded-lg border border-border bg-bg shadow-lg">
        {matches.length?matches.map(e=><button key={e.id} className="px-3 py-2 text-left text-sm hover:bg-accentBg" onClick={()=>go(model.owner.get(e.id)!,e.id)}>{e.title} <small className="text-textMuted">· {PREPARATION_LABELS[e.kind]}</small></button>):<p className="p-3 text-sm">Nenhum registro encontrado.</p>}
      </div>}
    </div>
    <div ref={canvas} className="relative max-h-[65dvh] min-h-56 overflow-auto bg-bg-subtle">
      <div className="relative isolate" style={{height,backgroundImage:"radial-gradient(var(--color-border, #64748b44) 1px, transparent 1px)",backgroundSize:"22px 22px"}}>
        <svg width="100%" height={height} aria-hidden="true" className="pointer-events-none absolute inset-0">
          {links.map((edge,i)=>{
            const a=points.get(edge.from),b=points.get(edge.to)
            if(!a||!b)return null
            const hot=active===edge.from||active===edge.to
            return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={hot?color(active):"currentColor"} className="text-textMuted"
              strokeWidth={hot?2:Math.min(3,0.7+Math.log2(edge.weight+1)*0.35)} opacity={hot?0.9:active?0.05:group?0.15:0.22}/>
          })}
        </svg>
        {ids.map(id=>{
          const p=points.get(id)!,g=model.groups[groupIndex.get(id)??0]
          const title=group?records.get(id)!.title:groupName(id)
          const shade=color(id)
          return <button key={id} data-map-item={id} aria-label={(group?"Consultar ":"Explorar ")+title} title={title}
            onMouseEnter={()=>setHover(id)} onMouseLeave={()=>setHover("")} onFocus={()=>setHover(id)} onBlur={()=>setHover("")}
            onClick={()=>pick(id)} className="group absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-xl focus-visible:outline-accent"
            style={{left:p.x,top:p.y,width:group?116:150}}>
            {group?<span className="my-1 block h-5 w-5 rounded-full border-2 bg-bg transition-transform group-hover:scale-125" style={{borderColor:shade,boxShadow:selected===id?'0 0 0 5px '+shade+'55':undefined}}/>:
            <svg aria-hidden="true" width="84" height="51" viewBox="-44 -26 88 52" className="overflow-visible transition-transform group-hover:scale-110">
              <ellipse rx="41" ry="24" fill={shade} fillOpacity="0.09"/>
              {g.members.slice(0,35).map((member,i)=>{
                const angle=i*2.4, r=Math.sqrt(i/Math.max(1,Math.min(34,g.members.length-1)))
                return <circle key={member} cx={Math.cos(angle)*r*35} cy={Math.sin(angle)*r*19} r={i===0?4:2.4} fill={shade} opacity={i===0?1:0.72}/>
              })}
            </svg>}
            <span className="line-clamp-2 rounded bg-bg-subtle px-1 text-center text-xs font-semibold leading-tight text-textH group-hover:text-accent">{title}</span>
            {!group&&<span className="rounded bg-bg-subtle px-1 text-[11px] text-textMuted">{g.members.length} {g.members.length===1?"registro":"registros"}</span>}
          </button>
        })}
        {!ids.length&&<p className="p-5 text-sm text-textMuted">Nenhum registro ativo na biblioteca.</p>}
      </div>
    </div>
    {group&&entry&&<div className="grid gap-2 border-t border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong>{entry.title}</strong>
        <button className={button} onClick={()=>onOpen(entry.id)}><BookOpen size={15}/>Abrir ficha</button></div>
      <div className="flex max-h-36 flex-wrap gap-2 overflow-auto">
        {edges.filter(e=>e.from===entry.id||e.to===entry.id).map((e,i)=>{
          const outgoing=e.from===entry.id,other=outgoing?e.to:e.from
          return <button key={i} className={button+" text-xs"} title={e.notes} onClick={()=>go(model.owner.get(other)!,other)}>
            {outgoing?e.label+" → "+records.get(other)?.title:records.get(other)?.title+" → "+e.label}
          </button>
        })}
      </div>
    </div>}
  </section>
}
