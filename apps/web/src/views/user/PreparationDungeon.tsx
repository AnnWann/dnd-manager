import { createPortal } from "react-dom"
import {useId,useState} from "react"
import {Select} from "../../components/ui/Select"
import {MarkdownText} from "../../components/ui/MarkdownText"
import {DUNGEON_ROOM_LABEL_LIMIT,ROOM_STATES,PASSAGE_STATES,roomStateLabels,passageStateLabels,type PreparedDungeon,type DungeonRoom,type DungeonPassage,type RoomState,type PassageState} from "../../shared/campaign/preparationDungeon"
import {PREPARATION_LABELS,type PreparationEntry} from "../../shared/campaign/preparation"
import {WorldFieldsRead} from "./PreparationWorldFields"
import {EncounterRead} from "./PreparationEncounter"
import {PreparationTableRead} from "./PreparationTable"

function compactAxis(values:number[]){
 const coordinates=[...new Set(values)].sort((a,b)=>a-b)
 let position=0
 return new Map(coordinates.map((value,index)=>{
  if(index>0)position+=Math.min(2,value-coordinates[index-1])
  return [value,position]
 }))
}

function roomMapLabel(room:DungeonRoom,title:string|undefined,index:number){
 const code=title?.match(/(?:^| · )([a-z]\d+(?:\.\d+)?)\b(?=\s|$)/i)?.[1]
 return room.label?.trim()||code||String(index+1)
}

function DungeonMap({dungeon,entries,floor,selected,onSelect,onPosition,editing=false}:{dungeon:PreparedDungeon;entries:PreparationEntry[];floor:number;selected?:string;onSelect:(id:string)=>void;onPosition?:(x:number,y:number)=>void;editing?:boolean}){
 const gridId=useId()
 const floorRooms=dungeon.rooms.filter(r=>r.floor===floor)
 const columns=compactAxis(floorRooms.map(room=>room.x))
 const rows=compactAxis(floorRooms.map(room=>room.y))
 const rooms=editing?floorRooms:floorRooms.map(room=>({...room,x:columns.get(room.x)!,y:rows.get(room.y)!}))
 const width=Math.max(editing?10:1,...rooms.map(r=>r.x+(editing?2:1)))
 const height=Math.max(editing?7:1,...rooms.map(r=>r.y+(editing?2:1)))
 return <div className="overflow-auto rounded border border-border bg-bg-subtle"><svg viewBox={`0 0 ${width*48} ${height*48}`} style={{width:width*48,height:height*48,minWidth:editing?"100%":undefined}} aria-label="Mapa esquemático privado" onClick={e=>{if(!onPosition)return;const svg=e.currentTarget;const point=svg.createSVGPoint();point.x=e.clientX;point.y=e.clientY;const matrix=svg.getScreenCTM();if(matrix){const p=point.matrixTransform(matrix.inverse());onPosition(Math.max(0,Math.min(99,Math.floor(p.x/48))),Math.max(0,Math.min(99,Math.floor(p.y/48))))}}}>
  <defs><pattern id={gridId} width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0 H0 V48" fill="none" stroke="currentColor" opacity=".15"/></pattern></defs><rect width="100%" height="100%" fill={`url(#${gridId})`}/>
  {dungeon.passages.map(p=>{const a=rooms.find(r=>r.roomId===p.from),b=rooms.find(r=>r.roomId===p.to);if(!a||!b)return null;return <line key={p.id} x1={a.x*48+24} y1={a.y*48+24} x2={b.x*48+24} y2={b.y*48+24} stroke="currentColor" strokeWidth={p.state==="open"?3:2} strokeDasharray={p.state==="secret"?"3 5":p.state==="locked"?"8 4":p.state==="closed"?"2 2":undefined} opacity=".8"><title>{passageStateLabels[p.state]} · {p.notes}</title></line>})}
  {rooms.map(r=>{
   const title=entries.find(e=>e.id===r.roomId)?.title
   const label=roomMapLabel(r,title,dungeon.rooms.findIndex(room=>room.roomId===r.roomId))
   return <g key={r.roomId} role="button" tabIndex={0} aria-label={title??label} className="cursor-pointer" onClick={e=>{e.stopPropagation();onSelect(r.roomId)}} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();onSelect(r.roomId)}}}><rect x={r.x*48+4} y={r.y*48+4} width={40} height={40} rx={6} className={r.roomId===selected?"fill-accentBg":r.state==="cleared"?"fill-accent":"fill-bg"} stroke="currentColor" strokeWidth={r.roomId===dungeon.currentRoomId?4:1.5}/><text x={r.x*48+24} y={r.y*48+29} textAnchor="middle" fontSize={Math.min(12,52/label.length)} fill="currentColor">{label}</text><title>{title??label} · {roomStateLabels[r.state]}</title></g>
  })}
 </svg></div>
}
const integer=(v:string,min:number,max:number)=>Math.max(min,Math.min(max,Math.trunc(Number(v)||0)))
export function DungeonEditor({value,entries,onChange}:{value?:PreparedDungeon;entries:PreparationEntry[];onChange:(dungeon:PreparedDungeon)=>void}){
 const [roomId,setRoomId]=useState(""),[selected,setSelected]=useState(""),[floor,setFloor]=useState(0),[from,setFrom]=useState(""),[to,setTo]=useState("")
 if(!value)return <button type="button" className="rounded border border-border p-2 text-sm" onClick={()=>onChange({rooms:[],passages:[]})}>Configurar mapa e salas</button>
 const dungeon=value,room=dungeon.rooms.find(r=>r.roomId===selected),available=entries.filter(e=>e.kind==="room"&&!dungeon.rooms.some(r=>r.roomId===e.id))
 const name=(id:string)=>entries.find(e=>e.id===id)?.title??"Registro indisponível"
 function patchRoom(id:string,patch:Partial<DungeonRoom>){onChange({...dungeon,rooms:dungeon.rooms.map(r=>r.roomId===id?{...r,...patch}:r)})}
 function patchPassage(id:string,patch:Partial<DungeonPassage>){onChange({...dungeon,passages:dungeon.passages.map(p=>p.id===id?{...p,...patch}:p)})}
 return <section className="grid gap-3 rounded-lg border border-border p-3"><h3 className="text-sm font-semibold">Mapa esquemático e exploração</h3><p className="text-xs text-textMuted">Crie os registros de sala na enciclopédia primeiro. Selecione uma sala e clique em uma célula vazia para posicioná-la.</p><div className="flex flex-wrap gap-2"><Select value={roomId} onChange={e=>setRoomId(e.target.value)}><option value="">Selecionar sala</option>{available.map(e=><option key={e.id} value={e.id}>{e.title}</option>)}</Select><button type="button" disabled={!available.some(e=>e.id===roomId)||dungeon.rooms.length>=150} onClick={()=>{const occupied=new Set(dungeon.rooms.filter(r=>r.floor===floor).map(r=>r.x+":"+r.y));let n=0;while(occupied.has(n%10+":"+Math.floor(n/10)))n++;onChange({...dungeon,rooms:[...dungeon.rooms,{roomId,x:n%10,y:Math.floor(n/10),floor,state:"unexplored",references:[]}]});setSelected(roomId);setRoomId("")}}>+ Sala</button><label className="text-xs">Andar <input className="input-base w-20" type="number" min={-20} max={20} value={floor} onChange={e=>setFloor(integer(e.target.value,-20,20))}/></label></div>
 <DungeonMap editing dungeon={dungeon} entries={entries} floor={floor} selected={selected} onSelect={setSelected} onPosition={room?(x,y)=>patchRoom(room.roomId,{x,y,floor}):undefined}/>
 <Select value={selected} onChange={e=>{setSelected(e.target.value);const r=dungeon.rooms.find(r=>r.roomId===e.target.value);if(r)setFloor(r.floor)}}><option value="">Selecionar sala para editar</option>{dungeon.rooms.map((r,i)=><option key={r.roomId} value={r.roomId}>{roomMapLabel(r,name(r.roomId),i)} · {name(r.roomId)} · andar {r.floor}</option>)}</Select>
 {room&&<article className="grid gap-2 rounded border border-border p-2"><strong className="text-sm">{name(room.roomId)}</strong>
 <label className="grid gap-1 text-xs">Rótulo no mapa
  <input className="input-base w-32" maxLength={DUNGEON_ROOM_LABEL_LIMIT} value={room.label??""}
   placeholder={roomMapLabel({...room,label:undefined},name(room.roomId),dungeon.rooms.indexOf(room))}
   onChange={event=>patchRoom(room.roomId,{label:event.target.value})}/>
 </label><div className="flex flex-wrap gap-2">{(["x","y","floor"] as const).map(k=><label key={k} className="text-xs">{k==="floor"?"Andar":k.toUpperCase()}<input className="input-base w-20" type="number" min={k==="floor"?-20:0} max={k==="floor"?20:99} value={room[k]} onChange={e=>patchRoom(room.roomId,{[k]:integer(e.target.value,k==="floor"?-20:0,k==="floor"?20:99)})}/></label>)}</div><Select value={room.state} onChange={e=>patchRoom(room.roomId,{state:e.target.value as RoomState})}>{ROOM_STATES.map(s=><option key={s} value={s}>{roomStateLabels[s]}</option>)}</Select><details><summary className="cursor-pointer text-xs">Encontros, armadilhas, tesouros e outras referências</summary>{entries.filter(e=>e.id!==room.roomId&&e.kind!=="dungeon").map(e=><label key={e.id} className="flex gap-2 p-1 text-xs"><input type="checkbox" checked={room.references.includes(e.id)} disabled={!room.references.includes(e.id)&&room.references.length>=30} onChange={v=>patchRoom(room.roomId,{references:v.target.checked?[...room.references,e.id]:room.references.filter(id=>id!==e.id)})}/>{e.title} · {PREPARATION_LABELS[e.kind]}</label>)}</details><button type="button" className="text-xs text-danger" onClick={()=>{if(window.confirm("Remover sala e suas passagens do mapa? O registro original será preservado.")){const {currentRoomId,...rest}=dungeon;onChange({...rest,...(currentRoomId&&currentRoomId!==room.roomId?{currentRoomId}:{}),rooms:dungeon.rooms.filter(r=>r.roomId!==room.roomId),passages:dungeon.passages.filter(p=>p.from!==room.roomId&&p.to!==room.roomId)});setSelected("")}}}>Remover sala do mapa</button></article>}
 <h4 className="text-sm font-semibold">Passagens</h4><div className="flex flex-wrap gap-2"><Select value={from} onChange={e=>setFrom(e.target.value)}><option value="">Origem</option>{dungeon.rooms.map(r=><option key={r.roomId} value={r.roomId}>{name(r.roomId)}</option>)}</Select><Select value={to} onChange={e=>setTo(e.target.value)}><option value="">Destino</option>{dungeon.rooms.map(r=><option key={r.roomId} value={r.roomId}>{name(r.roomId)}</option>)}</Select><button type="button" disabled={from===to||!dungeon.rooms.some(r=>r.roomId===from)||!dungeon.rooms.some(r=>r.roomId===to)||dungeon.passages.length>=400} onClick={()=>onChange({...dungeon,passages:[...dungeon.passages,{id:crypto.randomUUID(),from,to,state:"open",notes:""}]})}>+ Conectar</button></div>{dungeon.passages.map(p=><article key={p.id} className="grid gap-1 rounded border border-border p-2"><strong className="text-xs">{name(p.from)} ↔ {name(p.to)}</strong><Select value={p.state} onChange={e=>patchPassage(p.id,{state:e.target.value as PassageState})}>{PASSAGE_STATES.map(s=><option key={s} value={s}>{passageStateLabels[s]}</option>)}</Select><textarea rows={2} maxLength={10000} className="input-base" placeholder="Portas, testes, escadas e condições" value={p.notes} onChange={e=>patchPassage(p.id,{notes:e.target.value})}/><button type="button" className="text-xs text-danger" onClick={()=>onChange({...dungeon,passages:dungeon.passages.filter(v=>v.id!==p.id)})}>Remover passagem</button></article>)}</section>
}
type Change={targetId:string;action:"visit"}|{targetId:string;state:RoomState|PassageState}
export function DungeonRead({entry,entries,campaignId,onNavigate,disabled,onProgress,onRollTable,roomPanel}:{entry:PreparationEntry;entries:PreparationEntry[];campaignId:string;onNavigate:(id:string)=>void;disabled?:boolean;onProgress?:(change:Change)=>void;onRollTable?:(id:string)=>void;roomPanel?:{target:HTMLElement|null;navigation:HTMLElement|null;onOpen:()=>void}}){
 const dungeon=entry.data.dungeon
 const [selected,setSelected]=useState(dungeon?.currentRoomId??dungeon?.rooms[0]?.roomId??"")
 const [floor,setFloor]=useState(dungeon?.rooms.find(r=>r.roomId===selected)?.floor??0)
 if(!dungeon)return null
 const room=dungeon.rooms.find(r=>r.roomId===selected)??(roomPanel?dungeon.rooms[0]:undefined)
 const source=entries.find(e=>e.id===room?.roomId&&!e.archived)
 const name=(id:string)=>entries.find(e=>e.id===id)?.title??"Registro indisponível"
 function select(id:string){setSelected(id);const r=dungeon!.rooms.find(r=>r.roomId===id);if(r){setFloor(r.floor);roomPanel?.onOpen()}}
 const floors=[...new Set(dungeon.rooms.map(r=>r.floor))].sort((a,b)=>a-b)
 const roomDetails=room&&<article className={roomPanel?"grid gap-4":"grid gap-2 rounded border border-border p-2"}><h4 className={roomPanel?"break-words text-2xl font-semibold text-textH sm:text-3xl":"font-semibold"}>{name(room.roomId)}</h4><p className="text-xs">{roomStateLabels[room.state]}</p>{onProgress&&<div className="flex flex-wrap gap-2"><button disabled={disabled||!source} type="button" className="rounded bg-accentBg p-2 text-xs text-accent" onClick={()=>onProgress({targetId:room.roomId,action:"visit"})}>Mover grupo para esta sala</button><Select disabled={disabled||!source} value={room.state} onChange={e=>onProgress({targetId:room.roomId,state:e.target.value as RoomState})}>{ROOM_STATES.map(s=><option key={s} value={s}>{roomStateLabels[s]}</option>)}</Select></div>}{source&&<><MarkdownText text={source.body}/><WorldFieldsRead entry={source} entries={entries} onNavigate={onNavigate}/><button type="button" className="text-left text-xs text-accent" onClick={()=>onNavigate(source.id)}>Abrir registro da sala</button></>}
 {dungeon.passages.filter(p=>p.from===room.roomId||p.to===room.roomId).map(p=>{const target=p.from===room.roomId?p.to:p.from;return <div key={p.id} className="grid gap-1 rounded border border-border p-2"><button type="button" className="text-left text-xs text-accent" onClick={()=>select(target)}>{name(target)} · {passageStateLabels[p.state]}</button><MarkdownText text={p.notes}/>{onProgress&&<Select disabled={disabled} value={p.state} onChange={e=>onProgress({targetId:p.id,state:e.target.value as PassageState})}>{PASSAGE_STATES.map(s=><option key={s} value={s}>{passageStateLabels[s]}</option>)}</Select>}</div>})}
 {room.references.map(id=>{const ref=entries.find(e=>e.id===id&&!e.archived);return <div key={id} className="grid gap-1 rounded border border-border p-2"><button type="button" className="text-left text-xs text-accent" onClick={()=>onNavigate(id)}>{name(id)}</button>{ref&&<MarkdownText text={ref.body}/>} {ref?.data.encounter&&onProgress&&<EncounterRead campaignId={campaignId} entry={ref} newTab/>}{ref?.data.table&&(onRollTable?<button type="button" disabled={disabled} className="rounded bg-accentBg p-2 text-xs" onClick={()=>onRollTable(id)}>Rolar e registrar tabela</button>:!disabled&&<PreparationTableRead campaignId={campaignId} entry={ref} onNavigate={onNavigate}/>)}</div>})}</article>
 return <section className="grid gap-2 rounded-lg border border-border p-2"><header><h3 className="text-sm font-semibold">Exploração · {dungeon.rooms.filter(r=>r.state!=="unexplored").length}/{dungeon.rooms.length} visitadas</h3><p className="text-xs text-textMuted">Posição do grupo: {dungeon.currentRoomId?name(dungeon.currentRoomId):"Não definida"}</p></header><Select value={String(floor)} onChange={e=>setFloor(Number(e.target.value))}>{[...new Set([floor,...dungeon.rooms.map(r=>r.floor)])].sort((a,b)=>a-b).map(n=><option key={n} value={n}>Andar {n}</option>)}</Select><DungeonMap dungeon={dungeon} entries={entries} floor={floor} selected={room?.roomId} onSelect={select}/><Select value={room?.roomId??""} onChange={e=>select(e.target.value)}><option value="">Selecionar sala</option>{dungeon.rooms.map((r,i)=><option key={r.roomId} value={r.roomId}>{roomMapLabel(r,name(r.roomId),i)} · {name(r.roomId)} · {roomStateLabels[r.state]}</option>)}</Select>{roomPanel&&room&&<button type="button" className="rounded border border-border p-2 text-sm text-accent" onClick={roomPanel.onOpen}>Consultar {name(room.roomId)}</button>}{roomPanel ? (roomPanel.target&&createPortal(roomDetails,roomPanel.target)) : roomDetails}
 {roomPanel?.navigation&&createPortal(<details className="grid gap-2 border-t border-border pt-3">
  <summary className="cursor-pointer break-words text-sm font-semibold text-textH">{entry.title}</summary>
  {floors.map(level=><details key={level} className="mt-2">
   <summary className="cursor-pointer text-xs text-textMuted">Andar {level}</summary>
   <div className="mt-1 grid gap-1">
    {dungeon.rooms.filter(candidate=>candidate.floor===level).map(candidate=><button key={candidate.roomId} type="button"
     className="break-words rounded-lg px-2 py-1.5 text-left text-sm hover:bg-bg-subtle aria-pressed:bg-accentBg aria-pressed:text-accent"
     aria-pressed={candidate.roomId===room?.roomId} onClick={()=>select(candidate.roomId)}>{name(candidate.roomId)}</button>)}
   </div>
  </details>)}
 </details>,roomPanel.navigation)}
 </section>
}
