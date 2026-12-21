import { requireSession } from "../../../server/session.js"
import { ApiError,handleApiError,jsonResponse,readJsonObject } from "../../../server/api.js"
import { libraryPage,listPreparation,savePreparation,createRelatedPreparation,setPreparationArchived,preparationHistory,rollPreparationTable } from "../../../server/preparation.js"
import { publicTableRollDestination, publishPreparationTableRoll } from "../../../server/preparationPublicRoll.js"
type Context={params?:Promise<{campaignId?:string}>}
async function contextFor(request:Request,context?:Context){
 const session=await requireSession(request);const campaignId=(await context?.params)?.campaignId
 if(!campaignId)throw new ApiError(400,"CAMPAIGN_REQUIRED","Informe a campanha.")
 return {campaignId,userId:session.user.id,userName:session.user.name}
}
export async function GET(request:Request,context?:Context){
 try{const {campaignId,userId}=await contextFor(request,context);const params=new URL(request.url).searchParams;if(params.get("view")==="library")return jsonResponse(await libraryPage(campaignId,userId,params.get("after")));const id=params.get("history");return jsonResponse(id?{versions:await preparationHistory(campaignId,userId,id)}:{entries:await listPreparation(campaignId,userId)})}catch(error){return handleApiError(error)}
}
export async function POST(request:Request,context?:Context){
 try {
   const {campaignId,userId,userName}=await contextFor(request,context)
   const body=await readJsonObject(request)
   if(body.action==="createRelated")return jsonResponse(await createRelatedPreparation(campaignId,userId,body),201)
   if(body.action==="rollTable"){
     if(typeof body.id!=="string")throw new ApiError(400,"ID_REQUIRED","Informe a tabela.")
     if(body.visibility!==undefined && body.visibility!=="public" && body.visibility!=="private")throw new ApiError(400,"INVALID_VISIBILITY","Visibilidade inválida.")
     const shared=body.visibility==="public"
     if(shared){
       if(typeof body.requestId!=="string" || !/^[\w-]{1,64}$/.test(body.requestId))throw new ApiError(400,"REQUEST_ID_REQUIRED","Informe a identificação da rolagem.")
       publicTableRollDestination(campaignId)
     }
     const result=await rollPreparationTable(campaignId,userId,body.id,typeof body.fromRowId==="string"?body.fromRowId:undefined)
     if(shared){
       try{await publishPreparationTableRoll(campaignId,userId,userName,String(body.requestId),result)}
       catch{return jsonResponse({result,published:false,warning:"O resultado foi rolado, mas a publicação não foi confirmada. Confira o registro da sessão antes de rolar novamente."})}
     }
     return jsonResponse({result,published:shared})
   }
   return jsonResponse({entry:await savePreparation(campaignId,userId,body)})
 }catch(error){return handleApiError(error)}
}
export async function PATCH(request:Request,context?:Context){
 try{const {campaignId,userId}=await contextFor(request,context);const body=await readJsonObject(request);if(typeof body.id!=="string"||typeof body.revision!=="number")throw new ApiError(400,"ID_REQUIRED","Informe o registro.");if(body.action==="setArchived"){
   if(typeof body.archived!=="boolean")throw new ApiError(400,"INVALID_ARCHIVE_STATE","Informe o estado de arquivamento.")
   return jsonResponse({entry:await setPreparationArchived(campaignId,userId,body.id,body.revision,body.archived)})
 }return jsonResponse({entry:await savePreparation(campaignId,userId,body.input,body.id,body.revision)})}catch(error){return handleApiError(error)}
}
