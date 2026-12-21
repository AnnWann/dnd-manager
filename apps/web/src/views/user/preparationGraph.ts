import { preparationTargets, type PreparationEntry } from "../../shared/campaign/preparation"
import type { BoardNode } from "../../shared/campaign/preparationRuns"

export type GraphEdge = {from:string; to:string; label:string; notes:string; relationIndex?:number}

export function graphEdges(entries:PreparationEntry[]):GraphEdge[] {
  const ids = new Set(entries.filter(entry => !entry.archived).map(entry => entry.id))
  const edges:GraphEdge[] = []
  for (const entry of entries) {
    if (!ids.has(entry.id)) continue
    const named = new Set<string>()
    for (const [relationIndex, relation] of (entry.data.relations ?? []).entries()) {
      if (!ids.has(relation.targetId)) continue
      named.add(relation.targetId)
      edges.push({from:entry.id, to:relation.targetId, label:relation.label, notes:relation.notes, relationIndex})
    }
    for (const room of entry.data.dungeon?.rooms ?? []) {
      for (const to of room.references) {
        if (ids.has(room.roomId) && ids.has(to)) edges.push({from:room.roomId,to,label:"Referência da sala",notes:""})
      }
    }
    for (const passage of entry.data.dungeon?.passages ?? []) {
      if (ids.has(passage.from) && ids.has(passage.to)) edges.push({from:passage.from,to:passage.to,label:"Passagem",notes:passage.notes})
    }
    for (const to of preparationTargets(entry.data)) {
      if (!named.has(to) && ids.has(to)) {
        edges.push({from:entry.id, to, label:to === entry.data.parentLocationId ? "Dentro de" : "Referência", notes:""})
      }
    }
  }
  return edges
}

export function nextBoardNode(id:string, nodes:BoardNode[], origin?:BoardNode):BoardNode {
  const width = 238, height = 154
  const startX = origin ? Math.min(49000, origin.x + origin.width + 90) : 28
  const startY = origin?.y ?? 28
  // Search nearby slots without moving previously arranged nodes.
  for (let ring = 0; ; ring++) {
    for (let row = 0; row <= ring; row++) {
      for (let column = 0; column <= ring; column++) {
        if (Math.max(column, row) !== ring) continue
        const x = startX + column * (width + 64), y = startY + row * (height + 50)
        if (x > 50000 || y > 50000) continue
        if (!nodes.some(n => x < n.x+n.width+20 && x+width+20 > n.x && y < n.y+n.height+20 && y+height+20 > n.y)) {
          return {id,x,y,width,height,expanded:false}
        }
      }
    }
    if (ring === 30 && origin) return nextBoardNode(id,nodes)
  }
}

// Keep manually arranged cards and place all remaining entries in connected groups.
export function libraryLayout(ids:string[],edges:GraphEdge[],saved:BoardNode[]):BoardNode[] {
  const neighbors=new Map(ids.map(id=>[id,new Set<string>()]))
  for(const {from,to} of edges){
    neighbors.get(from)?.add(to)
    neighbors.get(to)?.add(from)
  }
  const ordered=ids.slice().sort((a,b)=>neighbors.get(b)!.size-neighbors.get(a)!.size||a.localeCompare(b))
  const positions=new Map(saved.filter(n=>neighbors.has(n.id)).map(n=>[n.id,n]))
  const occupied=new Set<string>()
  const cellW=324,cellH=208,margin=24
  function reserve(n:BoardNode){
    for(let x=Math.floor((n.x-margin)/cellW);x<=Math.floor((n.x+n.width+margin)/cellW);x++)
      for(let y=Math.floor((n.y-margin)/cellH);y<=Math.floor((n.y+n.height+margin)/cellH);y++)occupied.add(x+","+y)
  }
  for(const n of positions.values())reserve(n)
  const columns=Math.max(1,Math.ceil(Math.sqrt(ids.length*0.95)))
  let slot=0
  const visited=new Set<string>()
  for(const root of ordered){
    if(visited.has(root))continue
    const queue=[root]
    visited.add(root)
    for(let i=0;i<queue.length;i++){
      const id=queue[i]
      for(const neighbor of neighbors.get(id)??[]){
        if(!visited.has(neighbor)){visited.add(neighbor);queue.push(neighbor)}
      }
      if(positions.has(id))continue
      while(occupied.has((slot%columns)+","+Math.floor(slot/columns)))slot++
      const node={id,x:margin+(slot%columns)*cellW,y:margin+Math.floor(slot/columns)*cellH,width:238,height:154,expanded:false}
      positions.set(id,node)
      slot++
    }
  }
  return [...positions.values()]
}
