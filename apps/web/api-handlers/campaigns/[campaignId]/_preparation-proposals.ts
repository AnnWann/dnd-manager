import {requireSession} from "../../../server/session.js"
import {ApiError,handleApiError,jsonResponse,readJsonObject} from "../../../server/api.js"
import {listPreparationProposals,reviewPreparationProposal} from "../../../server/preparationProposals.js"
type Context={params?:Promise<{campaignId?:string}>}
async function access(request:Request,context?:Context){const session=await requireSession(request);const campaignId=(await context?.params)?.campaignId;if(!campaignId)throw new ApiError(400,"CAMPAIGN_REQUIRED","Informe a campanha.");return {campaignId,userId:session.user.id}}
export async function GET(request:Request,context?:Context){try{const {campaignId,userId}=await access(request,context);return jsonResponse({proposals:await listPreparationProposals(campaignId,userId)})}catch(error){return handleApiError(error)}}
export async function PATCH(request:Request,context?:Context){try{const {campaignId,userId}=await access(request,context);const body=await readJsonObject(request);if(typeof body.id!=="string")throw new ApiError(400,"ID_REQUIRED","Informe a proposta.");return jsonResponse({proposal:await reviewPreparationProposal(campaignId,userId,body.id,body.approvedChangeIds)})}catch(error){return handleApiError(error)}}
