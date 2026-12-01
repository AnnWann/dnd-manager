import {requireSession} from "../../../server/session.js"
import {ApiError,handleApiError,jsonResponse,readJsonObject} from "../../../server/api.js"
import {listAgents,createAgent,revokeAgent} from "../../../server/preparationAgents.js"
type Context={params?:Promise<{campaignId?:string}>}
async function access(request:Request,context?:Context){const session=await requireSession(request);const campaignId=(await context?.params)?.campaignId;if(!campaignId)throw new ApiError(400,"CAMPAIGN_REQUIRED","Informe a campanha.");return {campaignId,userId:session.user.id}}
export async function GET(request:Request,context?:Context){try{const {campaignId,userId}=await access(request,context);return jsonResponse({agents:await listAgents(campaignId,userId)})}catch(error){return handleApiError(error)}}
export async function POST(request:Request,context?:Context){try{const {campaignId,userId}=await access(request,context);const body=await readJsonObject(request);return jsonResponse(await createAgent(campaignId,userId,body.name,body.writeEnabled),201)}catch(error){return handleApiError(error)}}
export async function DELETE(request:Request,context?:Context){try{const {campaignId,userId}=await access(request,context);const body=await readJsonObject(request);if(typeof body.id!=="string")throw new ApiError(400,"ID_REQUIRED","Informe a integração.");await revokeAgent(campaignId,userId,body.id);return jsonResponse({ok:true})}catch(error){return handleApiError(error)}}
