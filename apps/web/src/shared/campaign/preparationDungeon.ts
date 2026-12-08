export const ROOM_STATES=["unexplored","visited","cleared"] as const
export const PASSAGE_STATES=["open","closed","locked","secret"] as const
export type RoomState=typeof ROOM_STATES[number]
export type PassageState=typeof PASSAGE_STATES[number]
export const DUNGEON_ROOM_LABEL_LIMIT=8
export type DungeonRoom={roomId:string;label?:string;x:number;y:number;floor:number;state:RoomState;references:string[]}
export type DungeonPassage={id:string;from:string;to:string;state:PassageState;notes:string}
export type PreparedDungeon={rooms:DungeonRoom[];passages:DungeonPassage[];currentRoomId?:string}
export function parseDungeon(raw:unknown):PreparedDungeon|null{
 if(!raw||typeof raw!=="object")return null
 const d=raw as Record<string,unknown>
 if(!Array.isArray(d.rooms)||d.rooms.length>150||!Array.isArray(d.passages)||d.passages.length>400)return null
 const id=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=100
 const integer=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max
 const rooms:DungeonRoom[]=[],passages:DungeonPassage[]=[]
 const roomIds=new Set<string>(),passageIds=new Set<string>()
 for(const r of d.rooms){
  if(!r||!id(r.roomId)||roomIds.has(r.roomId)||!integer(r.x,0,99)||!integer(r.y,0,99)||!integer(r.floor,-20,20)||!ROOM_STATES.includes(r.state)||!Array.isArray(r.references)||r.references.length>30||!r.references.every(id))return null
  if(r.label!==undefined&&(typeof r.label!=="string"||r.label.length>DUNGEON_ROOM_LABEL_LIMIT))return null
  const label=r.label?.trim()
  roomIds.add(r.roomId);rooms.push({roomId:r.roomId,...(label?{label}:{}),x:r.x,y:r.y,floor:r.floor,state:r.state,references:[...new Set<string>(r.references)]})
 }
 for(const p of d.passages){
  if(!p||!id(p.id)||passageIds.has(p.id)||!roomIds.has(p.from)||!roomIds.has(p.to)||p.from===p.to||!PASSAGE_STATES.includes(p.state)||typeof p.notes!=="string"||p.notes.length>10000)return null
  passageIds.add(p.id);passages.push({id:p.id,from:p.from,to:p.to,state:p.state,notes:p.notes})
 }
 if(d.currentRoomId!==undefined&&(!id(d.currentRoomId)||!roomIds.has(d.currentRoomId)))return null
 return {rooms,passages,...(d.currentRoomId?{currentRoomId:d.currentRoomId as string}:{})}
}
export const roomStateLabels:Record<RoomState,string>={unexplored:"Não explorada",visited:"Visitada",cleared:"Concluída"}
export const passageStateLabels:Record<PassageState,string>={open:"Aberta",closed:"Fechada",locked:"Trancada",secret:"Secreta"}
