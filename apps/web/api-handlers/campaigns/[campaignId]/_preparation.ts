import { requireSession } from "../../../server/session.js"
import { ApiError,handleApiError,jsonResponse,readJsonObject } from "../../../server/api.js"
import { listPreparation,savePreparation,setPreparationArchived,preparationHistory,rollPreparationTable } from "../../../server/preparation.js"
type Context={params?:Promise<{campaignId?:string}>}
async function contextFor(request:Request,context?:Context){
 const session=await requireSession(request);const campaignId=(await context?.params)?.campaignId
 if(!campaignId)throw new ApiError(400,"CAMPAIGN_REQUIRED","Informe a campanha.")
 return {campaignId,userId:session.user.id}
}
export async function GET(request:Request,context?:Context){
 try{const {campaignId,userId}=await contextFor(request,context);const id=new URL(request.url).searchParams.get("history");return jsonResponse(id?{versions:await preparationHistory(campaignId,userId,id)}:{entries:await listPreparation(campaignId,userId)})}catch(error){return handleApiError(error)}
}
export async function POST(request:Request,context?:Context){
 try{const {campaignId,userId}=await contextFor(request,context);const body=await readJsonObject(request);if(body.action==="rollTable"){if(typeof body.id!=="string")throw new ApiError(400,"ID_REQUIRED","Informe a tabela.");return jsonResponse({result:await rollPreparationTable(campaignId,userId,body.id,typeof body.fromRowId==="string"?body.fromRowId:undefined)})}return jsonResponse({entry:await savePreparation(campaignId,userId,body)})}catch(error){return handleApiError(error)}
}
export async function PATCH(request:Request,context?:Context){
 try{const {campaignId,userId}=await contextFor(request,context);const body=await readJsonObject(request);if(typeof body.id!=="string"||typeof body.revision!=="number")throw new ApiError(400,"ID_REQUIRED","Informe o registro.");if(body.action==="setArchived"){
   if(typeof body.archived!=="boolean")throw new ApiError(400,"INVALID_ARCHIVE_STATE","Informe o estado de arquivamento.")
   return jsonResponse({entry:await setPreparationArchived(campaignId,userId,body.id,body.revision,body.archived)})
 }return jsonResponse({entry:await savePreparation(campaignId,userId,body.input,body.id,body.revision)})}catch(error){return handleApiError(error)}
}
