export const TOKEN_CREATURE_METADATA = "com.dnd-manager.owlbear/creature-link"
export type TokenCreatureLink = {sessionId: string; entryId: string; tokenId?: string}
export function readTokenCreatureLink(metadata: Record<string, unknown>, tokenId?: string): TokenCreatureLink | null {
 const link = metadata[TOKEN_CREATURE_METADATA]
 if (!link || typeof link !== "object" || Array.isArray(link)) return null
 const data = link as Record<string,unknown>
 if (tokenId && typeof data.tokenId === "string" && data.tokenId !== tokenId) return null
 return typeof data.sessionId === "string" && typeof data.entryId === "string"
   ? {sessionId:data.sessionId,entryId:data.entryId}:null
}
export function stampCreatureTokenIdentity<T extends {id:string;metadata:Record<string,unknown>}>(token:T):T{
 const link=readTokenCreatureLink(token.metadata)
 if(link)token.metadata[TOKEN_CREATURE_METADATA]={...link,tokenId:token.id}
 const catalogKey = "com.dnd-manager.owlbear/compendium-creature"
 const catalog = token.metadata[catalogKey]
 if(catalog && typeof catalog === "object" && !Array.isArray(catalog)) {
   token.metadata[catalogKey] = { ...catalog, tokenId: token.id }
 }
 return token
}

/** Copied token metadata must not copy a physical creature's identity. For
 * legacy duplicate links, retain one deterministic owner until relinked. */
export function readOwnedTokenCreatureLink(token: {id:string;metadata:Record<string,unknown>}, items: readonly {id:string;metadata:Record<string,unknown>}[]): TokenCreatureLink | null {
 const link=readTokenCreatureLink(token.metadata,token.id)
 if(!link)return null
 const peers=items.filter(item=>{
   const other=readTokenCreatureLink(item.metadata,item.id)
   return other?.sessionId===link.sessionId && other.entryId===link.entryId
 })
 const stamped=peers.find(item=>(item.metadata[TOKEN_CREATURE_METADATA] as TokenCreatureLink)?.tokenId===item.id)
 const owner=stamped ?? [...peers].sort((a,b)=>a.id.localeCompare(b.id))[0]
 return !owner||owner.id===token.id ? link : null
}

