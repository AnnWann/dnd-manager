import { CampaignRelationshipMap } from "./CampaignRelationshipMap"
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react"
import { BookOpen, ChevronRight, Crosshair, Grip, Maximize2, Minus, Network, Plus, X } from "lucide-react"
import { apiClient } from "../../api/api-client"
import { Modal } from "../../components/ui/Modal"
import { Select } from "../../components/ui/Select"
import { MarkdownText } from "../../components/ui/MarkdownText"
import { PREPARATION_KINDS, PREPARATION_LABELS, type PreparationEntry, type PreparationKind } from "../../shared/campaign/preparation"
import { isBoardNode, type BoardNode, type BoardOperation } from "../../shared/campaign/preparationRuns"
import { graphEdges, libraryLayout, nextBoardNode, type GraphEdge } from "./preparationGraph"

const btn = "inline-flex min-h-8 items-center justify-center gap-1 rounded-lg border border-border px-2 text-sm text-textH hover:border-accentBorder hover:bg-accentBg disabled:opacity-40"
const icon = btn + " w-8 shrink-0 px-0"
const tint: Partial<Record<PreparationKind,string>> = {npc:"#ca98ff",location:"#6ccba6",faction:"#ffb974",plot:"#ef91b8",encounter:"#ef9386",dungeon:"#80baf9",table:"#e2c970"}

type Props = {
  campaignId:string; entries:PreparationEntry[]; onEntries:(updates:PreparationEntry[])=>void
  onOpen:(id:string)=>void; disabled?:boolean; readOnly?:boolean
  nodes?:BoardNode[]; onOperation?:(op:BoardOperation)=>Promise<boolean>
  renderActions?:(entry:PreparationEntry)=>ReactNode
}
function loadLayout(key:string):BoardNode[] {
  try {
    const value:unknown=JSON.parse(localStorage.getItem(key)??"null")
    if(Array.isArray(value))return value.filter(isBoardNode)
  } catch { /* Initialize a fresh layout if browser data is unavailable. */ }
  return []
}

type Point={x:number;y:number}
type Picker={locate?:boolean;source?:PreparationEntry; exits?:boolean; drop?:Point; targetId?:string}
type Gesture={node:BoardNode;startX:number;startY:number;resize:boolean}

export function PreparationBoard({campaignId,entries,onEntries,onOpen,disabled=false,readOnly=false,nodes:remote,onOperation,renderActions}:Props) {
  const key="dnd-manager:library-board:"+campaignId
  const url="/campaigns/"+encodeURIComponent(campaignId)+"/preparation"
  const [local,setLocal]=useState(()=>remote ? [] : loadLayout(key))
  const [overview,setOverview]=useState(remote===undefined)
  const [zoom,setZoom]=useState(1)
  const [picker,setPicker]=useState<Picker>()
  const [search,setSearch]=useState("")
  const [kind,setKind]=useState<PreparationKind>("npc")
  const [label,setLabel]=useState("Relacionado a")
  const [edgeDetail,setEdgeDetail]=useState<{edge:GraphEdge;source:PreparationEntry}>()
  const [edgeNotes,setEdgeNotes]=useState("")
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState("")
  const [highlight,setHighlight]=useState("")
  const [draft,setDraft]=useState<BoardNode>()
  const [wire,setWire]=useState<{start:Point;end:Point}>()
  const wireStart=useRef<Point|null>(null)
  const boardElement=useRef<HTMLDivElement>(null)
  const gesture=useRef<Gesture|null>(null)
  const pan=useRef<{x:number;y:number;left:number;top:number}|null>(null)
  const viewport=useRef<HTMLDivElement>(null)
  const records=useMemo(()=>new Map(entries.filter(e=>!e.archived).map(e=>[e.id,e])),[entries])
  const edges=useMemo(()=>graphEdges(entries),[entries])
  const nodes=useMemo(()=>remote??libraryLayout([...records.keys()],edges,local),[remote,records,edges,local])
  const adjacent=useMemo(()=>{
    const result=new Map<string,Map<string,GraphEdge>>()
    function add(id:string,target:string,edge:GraphEdge){
      let group=result.get(id)
      if(!group){group=new Map();result.set(id,group)}
      group.set(target,edge)
    }
    for(const edge of edges){add(edge.from,edge.to,edge);add(edge.to,edge.from,edge)}
    return result
  },[edges])
  const visible=nodes.filter(n=>records.has(n.id)).map(n=>draft?.id===n.id?draft:n)
  const positions=new Map(visible.map(n=>[n.id,n]))
  const width=Math.max(remote===undefined?1:900,...visible.map(node=>node.x+node.width+90))
  const height=Math.max(remote===undefined?1:460,...visible.map(node=>node.y+node.height+90))
  const autoFit=useRef(true)
  function fit(){
    const box=viewport.current
    if(!box?.clientWidth||!box.clientHeight)return
    setZoom(Math.min(1,box.clientWidth/width,box.clientHeight/height))
    box.scrollTo(0,0)
  }
  useLayoutEffect(()=>{
    const box=viewport.current
    if(remote!==undefined||!box)return
    const resize=()=>{if(autoFit.current)fit()}
    resize()
    const observer=new ResizeObserver(resize)
    observer.observe(box)
    return ()=>observer.disconnect()
  },[remote,width,height,overview])
  const locked=disabled||readOnly||busy
  async function apply(op:BoardOperation) {
    if(onOperation)return onOperation(op)
    if(op.type!=="placeNode")return false
    const next=nodes.filter(node=>node.id!==op.node.id).concat(op.node)
    setLocal(next)
    try {localStorage.setItem(key,JSON.stringify(next))} catch {setError("Quadro alterado. O navegador não conseguiu guardar as posições.")}
    return true
  }
  function center(n:BoardNode){
    setHighlight(n.id)
    const targetZoom=remote===undefined?Math.max(zoom,0.85):zoom
    autoFit.current=false
    setZoom(targetZoom)
    requestAnimationFrame(()=>{const box=viewport.current
      box?.scrollTo({left:(n.x+n.width/2)*targetZoom-box.clientWidth/2,top:(n.y+n.height/2)*targetZoom-box.clientHeight/2,behavior:"smooth"})
    })
  }
  async function reveal(id:string,origin?:string,drop?:Point){
    const existing=positions.get(id)
    if(existing){center(existing);return true}
    const node=nextBoardNode(id,visible,origin?positions.get(origin):undefined)
    if(drop&&!visible.some(n=>drop.x<n.x+n.width+16&&drop.x+node.width+16>n.x&&drop.y<n.y+n.height+16&&drop.y+node.height+16>n.y)){
      node.x=drop.x;node.y=drop.y
    }
    if(await apply({type:"placeNode",node})){center(node);return true}
    return false
  }
  function showPicker(value:Picker){
    setPicker(value);setSearch("");setLabel("Relacionado a");setError("")
  }
  function boardPoint(e:PointerEvent){
    const bounds=boardElement.current!.getBoundingClientRect()
    return {x:Math.round(Math.min(50000,Math.max(0,(e.clientX-bounds.left)/zoom))),y:Math.round(Math.min(50000,Math.max(0,(e.clientY-bounds.top)/zoom)))}
  }
  function connectionHandle(entry:PreparationEntry){
    return {
      onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>{
        if(locked||e.button!==0)return
        e.currentTarget.setPointerCapture(e.pointerId);wireStart.current=boardPoint(e)
      },
      onPointerMove:(e:PointerEvent<HTMLButtonElement>)=>{
        if(!wireStart.current)return
        const end=boardPoint(e),start=wireStart.current
        if(Math.hypot(end.x-start.x,end.y-start.y)>6)setWire({start,end})
      },
      onPointerUp:(e:PointerEvent<HTMLButtonElement>)=>{
        const start=wireStart.current
        wireStart.current=null;setWire(undefined)
        if(!start)return
        const end=boardPoint(e)
        const target=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>("[data-board-node]")?.dataset.boardNode
        showPicker({source:entry,...(target&&target!==entry.id?{targetId:target}:Math.hypot(end.x-start.x,end.y-start.y)>6?{drop:end}:{})})
      },
      onPointerCancel:()=>{wireStart.current=null;setWire(undefined)},
      onClick:(e:React.MouseEvent)=>{if(e.detail===0)showPicker({source:entry})},
    }
  }
  async function choose(target?:PreparationEntry){
    if(!picker||locked)return
    const source=picker.source
    setBusy(true);setError("")
    try{
      let selected=target
      if(!selected){
        const fields={title:search.trim(),kind}
        const payload=source?{action:"createRelated",sourceId:source.id,revision:source.revision,label,...fields}
          :{...fields,body:"",archived:false,data:{tags:[],links:[]}}
        const {data}=await apiClient.post<{entry:PreparationEntry;source?:PreparationEntry}>(url,payload)
        selected=data.entry
        onEntries(data.source?[selected,data.source]:[selected])
      }else if(source&&!picker.exits&&!source.data.relations?.some(r=>r.targetId===target?.id&&r.label===label.trim())){
        const relations=[...(source.data.relations??[]),{targetId:selected.id,label,notes:""}]
        const {data}=await apiClient.patch<{entry:PreparationEntry}>(url,{id:source.id,revision:source.revision,input:{...source,data:{...source.data,relations}}})
        onEntries([data.entry])
      }
      setPicker(undefined)
      if(!await reveal(selected.id,source?.id,picker.drop))setError("O registro está na biblioteca. Atualize a sessão e adicione-o ao quadro.")
    }catch{setError("Não foi possível confirmar a alteração. Atualize os registros antes de repetir.")}
    finally{setBusy(false)}
  }
  function inspect(edge:GraphEdge){
    setEdgeDetail({edge,source:records.get(edge.from)!});setLabel(edge.label);setEdgeNotes(edge.notes);setError("")
  }
  async function saveEdge(remove=false){
    if(!edgeDetail||locked)return
    const {edge,source}=edgeDetail
    if(edge.relationIndex===undefined)return
    setBusy(true)
    try{
      const relations=(source.data.relations??[]).flatMap((r,i)=>i!==edge.relationIndex?[r]:remove?[]:[{...r,label:label.trim(),notes:edgeNotes}])
      const {data}=await apiClient.patch<{entry:PreparationEntry}>(url,{id:source.id,revision:source.revision,input:{...source,data:{...source.data,relations}}})
      onEntries([data.entry]);setEdgeDetail(undefined)
    }catch{setError("A relação não foi salva. Atualize o quadro e tente novamente.")}
    finally{setBusy(false)}
  }
  function startGesture(e:PointerEvent<HTMLButtonElement>,node:BoardNode,resize:boolean){
    if(locked||e.button!==0)return
    e.currentTarget.setPointerCapture(e.pointerId)
    gesture.current={node,startX:e.clientX,startY:e.clientY,resize}
    setHighlight(node.id)
  }
  function moved(e:PointerEvent<HTMLButtonElement>){
    const g=gesture.current
    if(!g)return
    const dx=Math.round((e.clientX-g.startX)/zoom),dy=Math.round((e.clientY-g.startY)/zoom)
    const clamp=(n:number,max:number,min=0)=>Math.min(max,Math.max(min,n))
    return g.resize?{...g.node,width:clamp(g.node.width+dx,800,200),height:clamp(g.node.height+dy,800,144)}
      :{...g.node,x:clamp(g.node.x+dx,50000),y:clamp(g.node.y+dy,50000)}
  }
  function handle(node:BoardNode,resize=false){
    return {onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>startGesture(e,node,resize),
      onPointerMove:(e:PointerEvent<HTMLButtonElement>)=>{if(gesture.current)setDraft(moved(e))},
      onPointerUp:(e:PointerEvent<HTMLButtonElement>)=>{
        const original=gesture.current?.node,next=moved(e);gesture.current=null;setDraft(undefined)
        if(next&&original&&(next.x!==original.x||next.y!==original.y||next.width!==original.width||next.height!==original.height))void apply({type:"placeNode",node:next})
      },
      onPointerCancel:()=>{gesture.current=null;setDraft(undefined)}}
  }
  const choices=[...records.values()].filter(entry=>entry.id!==picker?.source?.id
    &&(!picker?.targetId||entry.id===picker.targetId)
    &&(!picker?.exits||(adjacent.get(picker.source!.id)?.has(entry.id)&&!positions.has(entry.id)))
    &&entry.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  const edgeCount=new Map<string,number>()
  if(overview&&remote===undefined)return <CampaignRelationshipMap records={records} edges={edges} onOpen={onOpen} onArrange={()=>setOverview(false)}/>
  return <section aria-label="Quadro de relações" className="min-w-0 overflow-hidden rounded-2xl border border-border bg-bg">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
      <h2 className="flex items-center gap-2 font-semibold text-textH"><Network size={17} className="text-accent"/>Quadro de relações</h2>
      <div className="flex items-center gap-1">
        <button className={icon} aria-label="Diminuir zoom" disabled={zoom<=0.03} onClick={()=>{autoFit.current=false;setZoom(z=>Math.max(0.03,z/1.35))}}><Minus size={14}/></button>
        <button className={btn} title="Restaurar zoom" onClick={()=>{autoFit.current=false;setZoom(1)}}>{Math.round(zoom*100)}%</button>
        <button className={icon} aria-label="Aumentar zoom" disabled={zoom>=2} onClick={()=>{autoFit.current=false;setZoom(z=>Math.min(2,z*1.35))}}><Plus size={14}/></button>
        {remote===undefined&&<>
          <button className={btn} onClick={()=>setOverview(true)}>Mapa da campanha</button>
          <button className={btn} onClick={()=>{autoFit.current=true;fit()}}>Enquadrar tudo</button>
          <button className={btn} onClick={()=>showPicker({locate:true})}>Localizar</button>
        </>}
        {!readOnly&&<button className={btn+" bg-accentBg text-accent"} disabled={locked} onClick={()=>showPicker({})}><Plus size={15}/>Adicionar nó</button>}
      </div>
    </header>
    {!!error&&!picker&&!edgeDetail&&<p role="alert" className="p-2 text-sm text-danger">{error}</p>}
    <div ref={viewport} className="relative h-[min(62vh,650px)] min-h-72 overflow-auto overscroll-contain bg-bg-subtle">
      {!visible.length&&<p className="pointer-events-none absolute left-5 top-5 z-10 text-sm text-textMuted">{readOnly?"Nenhum nó nesta sessão.":"Adicione o primeiro nó para explorar suas referências."}</p>}
      <div style={{width:width*zoom,height:height*zoom}} className="relative overflow-hidden">
        <div ref={boardElement} style={{width,height,transform:"scale("+zoom+")",transformOrigin:"top left",backgroundImage:"radial-gradient(var(--color-border, #66708555) 1px, transparent 1px)",backgroundSize:"20px 20px"}}
          className="relative isolate" onPointerDown={e=>{
            if(e.target!==e.currentTarget||e.pointerType==="touch"||e.button!==0||!viewport.current)return
            e.currentTarget.setPointerCapture(e.pointerId)
            pan.current={x:e.clientX,y:e.clientY,left:viewport.current.scrollLeft,top:viewport.current.scrollTop}
          }} onPointerMove={e=>{if(pan.current)viewport.current?.scrollTo(pan.current.left+pan.current.x-e.clientX,pan.current.top+pan.current.y-e.clientY)}}
          onPointerUp={()=>{pan.current=null}} onPointerCancel={()=>{pan.current=null}}>
          <svg width={width} height={height} className="pointer-events-none absolute inset-0">
            {edges.map((edge,i)=>{
              const a=positions.get(edge.from),b=positions.get(edge.to)
              if(!a||!b)return null
              const pair=[a.id,b.id].sort().join(":")
              const lane=edgeCount.get(pair)??0;edgeCount.set(pair,lane+1)
              const ax=a.x+a.width/2,ay=a.y+a.height/2,bx=b.x+b.width/2,by=b.y+b.height/2
              const dx=bx-ax,dy=by-ay,length=Math.hypot(dx,dy)||1
              const offset=(lane%2===0?1:-1)*Math.ceil(lane/2)*56*(a.id<b.id?1:-1)
              const cx=(ax+bx)/2-dy/length*offset,cy=(ay+by)/2+dx/length*offset
              const path='M '+ax+' '+ay+' Q '+cx+' '+cy+' '+bx+' '+by
              const active=highlight===a.id||highlight===b.id
              return <g key={i} className={active?"text-accent":"text-textMuted"}>
                <path d={path} fill="none" stroke="currentColor" strokeWidth={active?3:2} opacity={active?1:0.65}/>
                <path d={path} fill="none" stroke="transparent" strokeWidth="16" className="pointer-events-auto cursor-pointer" onClick={()=>inspect(edge)}/>
                <text x={(ax+2*cx+bx)/4} y={(ay+2*cy+by)/4-4} textAnchor="middle" fontSize="11" fill="currentColor"
                  className="pointer-events-auto cursor-pointer" role="button" tabIndex={0} aria-label={records.get(a.id)?.title+" · "+edge.label+" → "+records.get(b.id)?.title}
                  onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();inspect(edge)}}} onClick={()=>inspect(edge)}>
                  {dx<0?"← ":""}{edge.label}{dx>=0?" →":""}
                </text>
              </g>
            })}
            {wire&&<line x1={wire.start.x} y1={wire.start.y} x2={wire.end.x} y2={wire.end.y} stroke="currentColor" strokeWidth="3" strokeDasharray="6 4" className="text-accent"/>}
          </svg>
          {visible.map(node=>{
            const entry=records.get(node.id)!
            const exits=[...(adjacent.get(node.id)??[])].filter(([id])=>!positions.has(id))
            const synopsis=entry.body||Object.values(entry.data.fields??{}).find(Boolean)||entry.data.sessionPlan?.summary
            return <article key={node.id} data-board-node={node.id} onMouseEnter={()=>setHighlight(node.id)} onFocus={()=>setHighlight(node.id)}
              style={{left:node.x,top:node.y,width:node.width,height:node.height,borderTopColor:tint[entry.kind]??"#84a8d9"}}
              className="group absolute flex flex-col rounded-xl border border-t-[3px] border-border bg-bg shadow-md transition-transform hover:z-10 hover:scale-[1.025] focus-within:z-10 motion-reduce:transform-none">
              <div className="flex items-center gap-1 px-2 pt-1">
                <button className="touch-none cursor-grab rounded p-1 text-textMuted active:cursor-grabbing" disabled={locked} aria-label={"Mover "+entry.title+" (setas)"} {...handle(node)}
                  onKeyDown={e=>{const shift:Record<string,[number,number]>={ArrowLeft:[-24,0],ArrowRight:[24,0],ArrowUp:[0,-24],ArrowDown:[0,24]}
                    if(shift[e.key]){e.preventDefault();const [dx,dy]=shift[e.key];void apply({type:"placeNode",node:{...node,x:Math.max(0,Math.min(50000,node.x+dx)),y:Math.max(0,Math.min(50000,node.y+dy))}})}}}><Grip size={16}/></button>
                <span className="flex-1 text-xs text-textMuted">{PREPARATION_LABELS[entry.kind]}</span>
                {!readOnly&&<><button className="touch-none cursor-crosshair rounded p-1 text-accent" disabled={locked} title="Clique ou arraste para vincular" aria-label={"Vincular a "+entry.title} {...connectionHandle(entry)}><Plus size={16}/></button>
                {remote!==undefined&&<button className="rounded p-1 text-textMuted" disabled={locked} title="Recolher nó do quadro" aria-label={"Recolher "+entry.title} onClick={()=>void apply({type:"hideNode",id:node.id})}><X size={14}/></button>}</>}
              </div>
              <button onClick={()=>onOpen(entry.id)} className="mx-3 mt-1 min-h-8 shrink-0 text-left text-sm font-semibold leading-tight text-textH hover:text-accent" title={entry.title}><span className="line-clamp-2">{entry.title}</span></button>
              {node.expanded?<div className="mx-3 min-h-0 flex-1 overflow-y-auto text-xs text-textMuted">
                <MarkdownText text={synopsis??""}/>{renderActions?.(entry)}
              </div>:<button aria-label={"Consultar "+entry.title} onClick={()=>onOpen(entry.id)} className="mx-3 min-h-0 flex-1 overflow-hidden text-left text-xs text-textMuted">
                <span className="line-clamp-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">{synopsis}</span>
              </button>}
              <div className="flex shrink-0 items-center gap-1 px-2 pb-2">
                {!readOnly&&exits.length>0&&(exits.length===1?<button disabled={locked} className={btn+" min-w-0 flex-1"} title={exits[0][1].label} onClick={()=>void reveal(exits[0][0],entry.id)}><ChevronRight size={14}/><span className="truncate">{records.get(exits[0][0])?.title}</span></button>
                :<button disabled={locked} className={btn+" flex-1"} onClick={()=>showPicker({source:entry,exits:true})}>{exits.length} saídas</button>)}
                <button className={icon+" ml-auto"} title="Abrir ficha" aria-label={"Abrir ficha de "+entry.title} onClick={()=>onOpen(entry.id)}><BookOpen size={14}/></button>
                {!readOnly&&<button className={icon} disabled={locked} aria-pressed={node.expanded} title="Fixar conteúdo aberto" aria-label={"Fixar conteúdo de "+entry.title} onClick={()=>void apply({type:"placeNode",node:{...node,expanded:!node.expanded,height:node.expanded?154:Math.max(node.height,275)}})}><Maximize2 size={13}/></button>}
              </div>
              {!readOnly&&node.expanded&&<button className="absolute -bottom-1 -right-1 touch-none cursor-se-resize rounded bg-bg p-1 text-accent" aria-label={"Redimensionar "+entry.title} disabled={locked} {...handle(node,true)}><Crosshair size={12}/></button>}
            </article>
          })}
        </div>
      </div>
    </div>
    {picker&&<Modal title={picker.locate?"Localizar no mapa":picker.exits?"Revelar referência":picker.source?"Vincular a "+picker.source.title:"Adicionar nó"} onClose={()=>{if(!busy)setPicker(undefined)}}>
      <div className="grid gap-3">
        {!picker.targetId&&<input autoFocus className="input-base" aria-label="Nome do registro" placeholder="Nome do registro" maxLength={200} value={search} onChange={e=>setSearch(e.target.value)}/>}
        {picker.source&&!picker.exits&&<label className="grid gap-1 text-sm">Relação a partir de {picker.source.title}<input className="input-base" maxLength={120} value={label} onChange={e=>setLabel(e.target.value)}/></label>}
        <div className="grid max-h-56 gap-1 overflow-y-auto">{choices.map(entry=><button key={entry.id} className={btn+" justify-between text-left"} disabled={locked||!!picker.source&&!label.trim()} onClick={()=>void choose(entry)}><span>{entry.title}</span><small>{picker.exits?adjacent.get(picker.source!.id)?.get(entry.id)?.label:PREPARATION_LABELS[entry.kind]}</small></button>)}</div>
        {!choices.length&&<p className="text-sm text-textMuted">Nenhum registro encontrado.</p>}
        {!picker.locate&&!picker.exits&&!picker.targetId&&<div className="flex flex-wrap gap-2 border-t border-border pt-3">
          <Select aria-label="Tipo do novo registro" value={kind} onChange={e=>setKind(e.target.value as PreparationKind)}>{PREPARATION_KINDS.map(type=><option key={type} value={type}>{PREPARATION_LABELS[type]}</option>)}</Select>
          <button className={btn+" bg-accentBg text-accent"} disabled={locked||!search.trim()||!!picker.source&&!label.trim()} onClick={()=>void choose()}><Plus size={15}/>Criar {search.trim()?"“"+search.trim()+"”":"registro"}</button>
        </div>}
        {error&&<p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Modal>}
    {edgeDetail&&<Modal title="Relação" onClose={()=>{if(!busy)setEdgeDetail(undefined)}}>
      <div className="grid gap-3"><p className="text-sm">{edgeDetail.source.title} → {records.get(edgeDetail.edge.to)?.title}</p>
        {edgeDetail.edge.relationIndex!==undefined&&!readOnly?<><label className="grid gap-1 text-sm">Relação<input className="input-base" maxLength={120} value={label} onChange={e=>setLabel(e.target.value)}/></label>
          <label className="grid gap-1 text-sm">Notas<textarea className="input-base" maxLength={2000} value={edgeNotes} onChange={e=>setEdgeNotes(e.target.value)}/></label>
          <div className="flex justify-between"><button className={btn} disabled={locked} onClick={()=>void saveEdge(true)}>Remover relação</button><button className={btn} disabled={locked||!label.trim()} onClick={()=>void saveEdge()}>Salvar relação</button></div>
        </>:<><strong>{edgeDetail.edge.label}</strong><MarkdownText text={edgeDetail.edge.notes}/></>}
        {error&&<p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Modal>}
  </section>
}
