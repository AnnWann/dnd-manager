import { useRef, useState, type PointerEvent } from "react"
import { GripVertical, Maximize2 } from "lucide-react"

export function InitiativeWindowHandle({ resize=false,onChange }: { resize?:boolean;onChange:(dx:number,dy:number)=>void }){
 const drag=useRef<{pointerId:number;x:number;y:number}|null>(null)
 const [moving,setMoving]=useState(false)
 function start(event:PointerEvent<HTMLButtonElement>){
  if(event.button!==0)return
  drag.current={pointerId:event.pointerId,x:event.screenX,y:event.screenY}
  event.currentTarget.setPointerCapture(event.pointerId);setMoving(true);event.preventDefault()
 }
 function finish(event:PointerEvent<HTMLButtonElement>){
  const initial=drag.current
  if(!initial||initial.pointerId!==event.pointerId)return
  drag.current=null;setMoving(false)
  if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)
  onChange(event.screenX-initial.x,event.screenY-initial.y)
 }
 return <button type="button" className={resize?"owlbear-initiative-resize":"owlbear-initiative-drag"}
  aria-label={resize?"Redimensionar iniciativa":"Mover iniciativa"}
  title={resize?"Arraste para redimensionar; setas ajustam o tamanho":"Arraste e solte para mover; setas ajustam a posição"}
  onPointerDown={start} onPointerUp={finish} onPointerCancel={()=>{drag.current=null;setMoving(false)}}
  onKeyDown={event=>{
   const step=event.shiftKey?40:10
   const delta=event.key==="ArrowLeft"?[-step,0]:event.key==="ArrowRight"?[step,0]:event.key==="ArrowUp"?[0,-step]:event.key==="ArrowDown"?[0,step]:null
   if(delta){event.preventDefault();onChange(delta[0],delta[1])}
  }}>
  {resize?<Maximize2 aria-hidden="true" size={12}/>:<><GripVertical aria-hidden="true" size={14}/><strong>{moving?"Solte para mover":"Iniciativa"}</strong></>}
 </button>
}
