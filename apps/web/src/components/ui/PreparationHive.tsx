import type { TableHex } from "../../shared/campaign/preparation"

export function PreparationHive({cells,rows,highlight,activeId,disabled,onChoose,openCells=[],moving,onPlace}:{
 cells:TableHex[]
 rows:Array<{id:string;title:string}>
 highlight:string[]
 openCells?:Array<Pick<TableHex,"q"|"r">>
 moving?:boolean
 onPlace?:(q:number,r:number)=>void
 activeId?:string
 disabled?:boolean
 onChoose:(id:string)=>void
}){
 const positioned=cells.flatMap(cell=>{
   const row=rows.find(candidate=>candidate.id===cell.rowId)
   return row?[{...row,x:cell.q+cell.r/2,y:cell.r}]:[]
 })
 if(!positioned.length)return <p className="mt-2 text-xs text-textMuted">Configure as células da colmeia.</p>
 const empty=openCells.map(cell=>({...cell,x:cell.q+cell.r/2,y:cell.r}))
 const all=[...positioned,...empty]
 const left=Math.min(...all.map(cell=>cell.x))
 const top=Math.min(...all.map(cell=>cell.y))
 const width=(Math.max(...all.map(cell=>cell.x))-left)*82+84
 const height=(Math.max(...all.map(cell=>cell.y))-top)*58+78
 const clipPath="polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)"
 return <div className="mt-2 max-h-72 overflow-auto rounded-lg bg-bg-subtle">
   <div className="relative" style={{width,height}}>
     {positioned.map(cell=>{
       const current=cell.id===activeId
       const neighbor=highlight.includes(cell.id)
       return <button key={cell.id} type="button" disabled={disabled}
         className={"absolute grid h-[76px] w-[80px] place-items-center px-2 text-center text-[10px] font-medium leading-tight hover:brightness-125 focus-visible:brightness-150 "+(current?"bg-accent text-bg":neighbor?"bg-accentBg text-accent":"bg-bg text-textMuted")}
         style={{left:(cell.x-left)*82,top:(cell.y-top)*58,clipPath}}
         aria-current={current?"true":undefined} aria-label={cell.title+(current?", estado atual":neighbor?", transição possível":"")}
         title={cell.title} onClick={()=>onChoose(cell.id)}><span className="line-clamp-3 break-words">{cell.title}</span></button>
     })}
     {empty.map(cell=><button key={cell.q+":"+cell.r} type="button" disabled={disabled}
       className="absolute grid h-[76px] w-[80px] place-items-center bg-bg text-lg text-accent hover:bg-accentBg"
       style={{left:(cell.x-left)*82,top:(cell.y-top)*58,clipPath}}
       aria-label={(moving?"Mover para ":"Adicionar em ")+cell.q+", "+cell.r}
       onClick={()=>onPlace?.(cell.q,cell.r)}>{moving?"↪":"+"}</button>)}
   </div>
 </div>
}
