import {readPublishedCreation,readPublishedCreationCatalogueLabels} from "../api-handlers/campaigns/[campaignId]/_creation.js"
import {requirePreparationAccess} from "./preparation.js"
import {ApiError} from "./api.js"
const domains=["creature","item","spell","system"] as const
type Domain=typeof domains[number]
function domain(value:unknown):Domain{
 if(typeof value!=="string"||!domains.includes(value as Domain))throw new ApiError(400,"INVALID_CATALOGUE","Compêndio inválido.")
 return value as Domain
}
async function catalogue(campaignId:string,userId:string,rawDomain:unknown,ids?:readonly string[]){
 await requirePreparationAccess(campaignId,userId)
 const kind=domain(rawDomain),snapshot=await readPublishedCreation(campaignId,userId,{domain:kind,ids}),data=snapshot.data
 const rows=kind==="creature"?data.creatureCompendium.map(c=>({id:c.id,name:c.name,details:c})):
 kind==="item"?data.itemCompendium.map(c=>({id:c.templateId,name:c.item?.name??c.templateId,details:c})):
 kind==="spell"?data.spells.map(c=>({id:c.index,name:c.displayName??c.name,details:c})):
 data.customSystems.map(c=>({id:c.id,name:c.name,details:c}))
 return {revision:snapshot.revision,rows}
}
export async function searchPreparationCatalogue(campaignId:string,userId:string,kind:unknown,query:unknown,offset:unknown){
 if(query!==undefined&&(typeof query!=="string"||query.length>200))throw new ApiError(400,"INVALID_QUERY","Pesquisa inválida.")
 const start=offset===undefined?0:offset
 if(typeof start!=="number"||!Number.isSafeInteger(start)||start<0)throw new ApiError(400,"INVALID_OFFSET","Página inválida.")
 await requirePreparationAccess(campaignId,userId)
 const {revision,rows}=await readPublishedCreationCatalogueLabels(campaignId,userId,domain(kind))
 const needle=typeof query==="string"?query.trim().toLowerCase():""
 const matches=rows.filter(row=>(row.id+" "+row.name).toLowerCase().includes(needle)).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id))
 return {revision,total:matches.length,nextOffset:start+50<matches.length?start+50:null,entries:matches.slice(start,start+50).map(({id,name})=>({id,name}))}
}
export async function getPreparationCatalogueEntry(campaignId:string,userId:string,kind:unknown,id:unknown){
 if(typeof id!=="string"||!id||id.length>240)throw new ApiError(400,"INVALID_ID","Identificador inválido.")
 const {revision,rows}=await catalogue(campaignId,userId,kind,[id])
 const row=rows.find(e=>e.id===id)
 if(!row)throw new ApiError(404,"CATALOGUE_NOT_FOUND","Registro indisponível no compêndio publicado.")
 return {revision,entry:row}
}
