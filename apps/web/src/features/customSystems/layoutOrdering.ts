import type { CustomSystemLayoutGroup,CustomSystemPresentationItem } from "../../models/customSystems/CustomSystemDefinition"
export function layoutParent(groups:CustomSystemLayoutGroup[],id?:string):string|undefined {
 const seen=new Set<string>();let cursor=id
 while(cursor){if(seen.has(cursor))return undefined;seen.add(cursor);const group=groups.find(g=>g.id===cursor);if(!group)return undefined;cursor=group.parentId}
 return id
}
export function layoutNodes<T extends CustomSystemPresentationItem>(groups:CustomSystemLayoutGroup[],items:T[],parent?:string){
 return [...groups.filter(g=>layoutParent(groups,g.parentId)===parent).map(group=>({kind:"group" as const,key:"group:"+group.id,group,order:group.order})),...items.filter(item=>layoutParent(groups,item.groupId)===parent).map(item=>({kind:"item" as const,key:item.key,item,order:item.order}))].sort((a,b)=>(a.order??Number.MAX_SAFE_INTEGER)-(b.order??Number.MAX_SAFE_INTEGER))
}
export function moveLayoutNode(groups:CustomSystemLayoutGroup[],items:CustomSystemPresentationItem[],key:string,parent?:string,before?:string){
 const source=key.startsWith("group:")?groups.find(g=>"group:"+g.id===key):undefined
 if(source&&parent){let cursor:string|undefined=parent;const seen=new Set<string>();while(cursor){if(cursor===source.id||seen.has(cursor))return undefined;seen.add(cursor);cursor=groups.find(g=>g.id===cursor)?.parentId}}
 if(parent&&!groups.some(g=>g.id===parent))return undefined
 if(!source&&!items.some(item=>item.key===key))return undefined
 const nextGroups=groups.map(g=>source?.id===g.id?{...g,parentId:parent}:g)
 const nextItems=items.map(item=>item.key===key?{...item,groupId:parent}:item)
 const siblings=layoutNodes(nextGroups,nextItems,parent).filter(n=>n.key!==key).map(n=>n.key)
 const index=before?siblings.indexOf(before):-1;siblings.splice(index<0?siblings.length:index,0,key)
 return {groups:nextGroups.map(g=>siblings.includes("group:"+g.id)?{...g,order:siblings.indexOf("group:"+g.id)}:g),items:nextItems.map(item=>siblings.includes(item.key)?{...item,order:siblings.indexOf(item.key)}:item)}
}
