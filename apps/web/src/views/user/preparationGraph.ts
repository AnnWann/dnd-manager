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
