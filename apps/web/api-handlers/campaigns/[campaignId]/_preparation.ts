import { requireSession } from "../../../server/session.js"
import { ApiError,handleApiError,jsonResponse } from "../../../server/api.js"
import { listPreparation,savePreparation,preparationHistory } from "../../../server/preparation.js"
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
 try{const {campaignId,userId}=await contextFor(request,context);return jsonResponse({entry:await savePreparation(campaignId,userId,await request.json())})}catch(error){return handleApiError(error)}
}
export async function PATCH(request:Request,context?:Context){
 try{const {campaignId,userId}=await contextFor(request,context);const body=await request.json();if(typeof body?.id!=="string")throw new ApiError(400,"ID_REQUIRED","Informe o registro.");return jsonResponse({entry:await savePreparation(campaignId,userId,body.input,body.id,body.revision)})}catch(error){return handleApiError(error)}
}
