import { randomBytes,createHash } from "node:crypto"
import {prisma} from "./prisma.js"
import {ApiError} from "./api.js"
import {requirePreparationAccess} from "./preparation.js"
const hash=(token:string)=>createHash("sha256").update(token).digest("hex")
export const hashOAuthAccessToken=(token:string,resource:string)=>hash(JSON.stringify(["preparation-oauth-token",token,resource]))
const selection={id:true,name:true,writeEnabled:true,expiresAt:true,revokedAt:true,createdAt:true} as const
export async function listAgents(campaignId:string,userId:string){
 await requirePreparationAccess(campaignId,userId)
 return prisma.campaignPreparationAgent.findMany({where:{campaignId},select:selection,orderBy:{createdAt:"desc"},take:100})
}
export async function createAgent(campaignId:string,userId:string,name:unknown,writeEnabled:unknown){
 await requirePreparationAccess(campaignId,userId)
 if(typeof name!=="string"||!name.trim()||name.length>100||typeof writeEnabled!=="boolean")throw new ApiError(400,"INVALID_AGENT","Nome ou permissões inválidos.")
 const token="dndprep_"+randomBytes(32).toString("hex")
 const agent=await prisma.campaignPreparationAgent.create({data:{campaignId,createdById:userId,name:name.trim(),writeEnabled,tokenHash:hash(token),expiresAt:new Date(Date.now()+30*86400000)},select:selection})
 return {agent,token}
}
export async function revokeAgent(campaignId:string,userId:string,id:string){
 await requirePreparationAccess(campaignId,userId)
 await prisma.campaignPreparationAgent.updateMany({where:{campaignId,id,revokedAt:null},data:{revokedAt:new Date()}})
}
export async function authenticateAgent(request:Request,campaignId:string,resource?:string){
 const token=request.headers.get("authorization")?.match(/^Bearer (dnd(?:prep|oauth)_[a-f0-9]{64})$/i)?.[1]
 if(!token)throw new ApiError(401,"AGENT_AUTH_REQUIRED","Credencial necessária.")
 const tokenHash=token.startsWith("dndoauth_")&&resource?hashOAuthAccessToken(token,resource):hash(token)
 const agent=await prisma.campaignPreparationAgent.findUnique({where:{tokenHash}})
 if(!agent||agent.campaignId!==campaignId||agent.revokedAt||agent.expiresAt<=new Date())throw new ApiError(401,"INVALID_AGENT","Credencial inválida ou expirada.")
 await requirePreparationAccess(campaignId,agent.createdById)
 return agent
}
