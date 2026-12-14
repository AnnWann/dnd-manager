export type InitiativeWindowLayout = { x:number; y:number; width:number; height:number; minimized:boolean }
export type WindowBounds = { width:number; height:number }
export type InitiativeWindowChange = {type:"move";dx:number;dy:number}|{type:"resize";dx:number;dy:number}|{type:"minimize"}|{type:"reset"}
const margin=12
export const initiativeWindowKey=(roomId:string,userId:string)=>"dnd-manager:owlbear:initiative-window:v1:"+JSON.stringify([roomId,userId])
export function normalizeInitiativeWindow(value:Partial<InitiativeWindowLayout>|null,bounds:WindowBounds):InitiativeWindowLayout{
 const maxWidth=Math.max(1,bounds.width-2*margin),maxHeight=Math.max(1,bounds.height-2*margin)
 const finite=(n:unknown,fallback:number)=>typeof n==="number"&&Number.isFinite(n)?n:fallback
 const width=Math.min(maxWidth,Math.max(Math.min(280,maxWidth),finite(value?.width,440)))
 const height=Math.min(maxHeight,Math.max(Math.min(112,maxHeight),finite(value?.height,132)))
 const minimized=value?.minimized===true
 const actualHeight=minimized?Math.min(52,maxHeight):height
 const x=Math.min(Math.max(margin,finite(value?.x,(bounds.width-width)/2)),Math.max(margin,bounds.width-width-margin))
 const y=Math.min(Math.max(margin,finite(value?.y,bounds.height-actualHeight-margin)),Math.max(margin,bounds.height-actualHeight-margin))
 return{x,y,width,height,minimized}
}
export function changeInitiativeWindow(current:InitiativeWindowLayout,change:InitiativeWindowChange,bounds:WindowBounds):InitiativeWindowLayout{
 if(change.type==="reset")return normalizeInitiativeWindow(null,bounds)
 if(change.type==="minimize")return normalizeInitiativeWindow({...current,minimized:!current.minimized,y:current.y+(current.minimized?52-current.height:current.height-52)},bounds)
 if(!Number.isFinite(change.dx)||!Number.isFinite(change.dy))return current
 return normalizeInitiativeWindow(change.type==="move"?{...current,x:current.x+change.dx,y:current.y+change.dy}:{...current,width:current.width+change.dx,height:current.height+change.dy,minimized:false},bounds)
}
export function readInitiativeWindow(storage:Pick<Storage,"getItem">,key:string,bounds:WindowBounds):InitiativeWindowLayout{
 try{return normalizeInitiativeWindow(JSON.parse(storage.getItem(key)||"null"),bounds)}catch{return normalizeInitiativeWindow(null,bounds)}
}
