import OBR, { isImage } from "@owlbear-rodeo/sdk"
import { TOKEN_CREATURE_METADATA, readOwnedTokenCreatureLink, type TokenCreatureLink } from "./tokenCreatureIdentity"
export * from "./tokenCreatureIdentity"

export const TOKEN_CHARACTER_METADATA = "com.dnd-manager.owlbear/character-link"
export type TokenCharacterLink = { sessionId: string; characterId: string }
export function readTokenCharacterLink(metadata: Record<string, unknown>): TokenCharacterLink | null {
  const value = metadata[TOKEN_CHARACTER_METADATA]
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const link = value as Record<string, unknown>
  return typeof link.sessionId === "string" && typeof link.characterId === "string"
    ? {sessionId: link.sessionId, characterId: link.characterId} : null
}
export async function setTokenCharacterLink(tokenId: string, link: TokenCharacterLink | null) {
  await OBR.scene.items.updateItems([tokenId], draft => {
    for (const item of draft) {
      item.metadata[TOKEN_CHARACTER_METADATA] = link
    }
  })
}
export async function readSelectedToken() {
  const ids = await OBR.player.getSelection()
  if (!ids?.length) return null
  const items = await OBR.scene.items.getItems(ids)
  return items.find(item => item.layer === "CHARACTER" || isImage(item)) ?? null
}

export async function setTokenCreatureLink(tokenId:string,link:TokenCreatureLink|null){
 if(link){
   const existing=await OBR.scene.items.getItems()
   if(existing.some(item=>item.id!==tokenId && (()=>{
     const other=readOwnedTokenCreatureLink(item,existing)
     return other?.sessionId===link.sessionId && other.entryId===link.entryId
   })()))throw Error("Esta entrada já está vinculada a outro token. Adicione este token como uma nova criatura na iniciativa.")
 }
 await OBR.scene.items.updateItems([tokenId], items=>{
   for(const item of items){
     item.metadata[TOKEN_CREATURE_METADATA]=link ? {...link, tokenId:item.id} : null
     if(link)item.metadata[TOKEN_CHARACTER_METADATA]=null
   }
 })
}

export const TOKEN_COMPENDIUM_CREATURE_METADATA = "com.dnd-manager.owlbear/compendium-creature"
export function readTokenCompendiumCreature(metadata: Record<string, unknown>): Record<string,unknown> | null {
 const value=metadata[TOKEN_COMPENDIUM_CREATURE_METADATA]
 return value && typeof value==="object"&&!Array.isArray(value) ? value as Record<string,unknown>:null
}
export async function setTokenCompendiumCreature(tokenId:string,creature:Record<string,unknown>|null) {
 await OBR.scene.items.updateItems([tokenId],items=>{
   for(const item of items){
     item.metadata[TOKEN_COMPENDIUM_CREATURE_METADATA]=creature
     if(creature){
       item.metadata[TOKEN_CREATURE_METADATA]=null
       item.metadata[TOKEN_CHARACTER_METADATA]=null
     }
   }
 })
}
