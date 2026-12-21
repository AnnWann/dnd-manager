import type {PreparedSession,TableRollResult} from "./preparation.js"
export const BLOCK_STATUSES=["pending","active","completed","skipped"] as const
export type BlockStatus=typeof BLOCK_STATUSES[number]
export type RunSnapshot={title:string;plan:PreparedSession}
export type RunEvent={id:string;at:string;actorId:string;blockId?:string;kind:"status"|"note"|"table"|"plot"|"calendar"|"dungeon";text:string}
export type BoardNode={id:string;x:number;y:number;width:number;height:number;expanded:boolean}
export function isBoardNode(value:unknown):value is BoardNode {
 if(!value||typeof value!=="object")return false
 const node=value as Record<string,unknown>
 const integer=(v:unknown,min:number,max:number)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max
 return typeof node.id==="string"&&node.id.length>0&&node.id.length<=100&&integer(node.x,0,50000)&&integer(node.y,0,50000)
   &&integer(node.width,200,800)&&integer(node.height,144,800)&&typeof node.expanded==="boolean"
}
export type BoardOperation={type:"placeNode";node:BoardNode}|{type:"hideNode";id:string}
export function updateBoard(board:BoardNode[],op:BoardOperation):BoardNode[]{
 if(op.type==="hideNode")return board.filter(node=>node.id!==op.id)
 if(board.some(node=>node.id===op.node.id))return board.map(node=>node.id===op.node.id?op.node:node)
 if(board.length>=500)throw new Error("Limite de 500 nós no quadro.")
 return [...board,op.node]
}
export type RunProgress={board?:BoardNode[];activeBlockId?:string;statuses:Record<string,BlockStatus>;events:RunEvent[];summary:string}
export type PreparationRun={id:string;planId:string|null;planRevision:number;snapshot:RunSnapshot;progress:RunProgress;revision:number;status:"ACTIVE"|"FINISHED";createdAt:string;updatedAt:string;finishedAt?:string|null}
export type RunOperation=BoardOperation|{type:"dungeon";blockId?:string;text:string}|{type:"calendar";blockId?:string;text:string}|{type:"plot";blockId?:string;text:string}|{type:"select";blockId:string}|{type:"status";blockId:string;status:BlockStatus}|{type:"note";blockId?:string;text:string}|{type:"summary";text:string}|{type:"finish"}|{type:"table";blockId?:string;tableId:string;result:TableRollResult}
export function parseRunOperation(raw:unknown):Exclude<RunOperation,{type:"table"}|{type:"plot"}|{type:"calendar"}|{type:"dungeon"}>|null{
 if(!raw||typeof raw!=="object")return null
 const o=raw as Record<string,unknown>
 const validId=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=100
 if(o.type==="placeNode"&&isBoardNode(o.node))return {type:"placeNode",node:o.node}
 if(o.type==="hideNode"&&validId(o.id))return {type:"hideNode",id:o.id}
 if(o.type==="select"&&validId(o.blockId))return {type:"select",blockId:o.blockId}
 if(o.type==="status"&&validId(o.blockId)&&BLOCK_STATUSES.includes(o.status as BlockStatus))return {type:"status",blockId:o.blockId,status:o.status as BlockStatus}
 if(o.type==="note"&&typeof o.text==="string"&&o.text.trim()&&o.text.length<=10000&&(o.blockId===undefined||validId(o.blockId)))return {type:"note",text:o.text.trim(),...(o.blockId?{blockId:o.blockId as string}:{})}
 if(o.type==="summary"&&typeof o.text==="string"&&o.text.length<=30000)return {type:"summary",text:o.text}
 if(o.type==="finish")return {type:"finish"}
 return null
}
export function applyRunOperation(snapshot:RunSnapshot,progress:RunProgress,op:RunOperation,actorId:string,at:string,eventId:string):RunProgress{
 const next:RunProgress={...progress,statuses:{...progress.statuses},events:[...progress.events]}
 const blockId="blockId" in op?op.blockId:undefined
 if(blockId&&!snapshot.plan.blocks.some(b=>b.id===blockId))throw new Error("Bloco inexistente.")
 function add(kind:RunEvent["kind"],text:string){if(next.events.length>=1000)throw new Error("Limite de 1000 eventos atingido.");next.events.push({id:eventId,at,actorId,kind,text,...(blockId?{blockId}:{})})}
 if(op.type==="placeNode"||op.type==="hideNode")next.board=updateBoard(progress.board??[],op)
 if(op.type==="select")next.activeBlockId=op.blockId
 if(op.type==="status"){next.statuses[op.blockId]=op.status;add("status",op.status)}
 if(op.type==="dungeon")add("dungeon",op.text)
 if(op.type==="calendar")add("calendar",op.text)
 if(op.type==="plot")add("plot",op.text)
 if(op.type==="note")add("note",op.text)
 if(op.type==="summary")next.summary=op.text
 if(op.type==="table"){const lines:string[]=[];let r:TableRollResult|undefined=op.result;while(r){lines.push(r.tableTitle+" · "+r.roll+"/"+r.totalWeight+" — "+r.title+(r.body?"\n"+r.body:""));r=r.nested}add("table",lines.join("\n\n"))}
 return next
}
