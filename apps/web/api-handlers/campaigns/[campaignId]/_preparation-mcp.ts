import {submitCreatureProposal,uploadCreatureImage} from "../../../server/preparationCreatureProposals.js"
import {submitSpellProposal} from "../../../server/preparationSpellProposals.js"
import {spellProposalTool} from "../../../server/preparationSpellTool.js"
import {readPreparationSession} from "../../../server/preparationSessionReads.js"
import {sessionReadTools} from "../../../server/preparationSessionReadTools.js"
import {preparationOAuthEndpoints,preparationScopes} from "../../../server/preparationOAuth.js"
import {searchPreparationCatalogue,getPreparationCatalogueEntry} from "../../../server/preparationCatalogue.js"
import {listRuns,getRun} from "../../../server/preparationRuns.js"
import {authenticateAgent} from "../../../server/preparationAgents.js"
import {ApiError,handleApiError,jsonResponse} from "../../../server/api.js"
import {listPreparationProposals,submitPreparationProposal} from "../../../server/preparationProposals.js"
import {listPreparation,preparationHistory,rollPreparationTable} from "../../../server/preparation.js"
import {PREPARATION_KINDS,WORLD_FIELDS,SESSION_BLOCK_KINDS} from "../../../src/shared/campaign/preparation.js"
type Context={params?:Promise<{campaignId?:string}>}
const string={type:"string"} as const
const inputSchema={type:"object",properties:{kind:{type:"string",enum:PREPARATION_KINDS},title:string,body:string,archived:{type:"boolean"},data:{type:"object",properties:{creatureId:string,parentLocationId:string,tags:{type:"array",items:string},links:{type:"array",items:string},dungeon:{type:"object",properties:{currentRoomId:string,rooms:{type:"array",maxItems:150,items:{type:"object",properties:{roomId:string,x:{type:"integer",minimum:0,maximum:99},y:{type:"integer",minimum:0,maximum:99},floor:{type:"integer",minimum:-20,maximum:20},state:{type:"string",enum:["unexplored","visited","cleared"]},references:{type:"array",items:string,maxItems:30}},required:["roomId","x","y","floor","state","references"]}},passages:{type:"array",maxItems:400,items:{type:"object",properties:{id:string,from:string,to:string,state:{type:"string",enum:["open","closed","locked","secret"]},notes:string},required:["id","from","to","state","notes"]}}},required:["rooms","passages"]},calendar:{type:"object",properties:{epochYear:{type:"integer"},currentMinute:{type:"integer",minimum:0},months:{type:"array",items:{type:"object",properties:{name:string,days:{type:"integer",minimum:1,maximum:365}},required:["name","days"]}},weekdays:{type:"array",items:string},events:{type:"array",items:{type:"object",properties:{id:string,title:string,minute:{type:"integer",minimum:0},notes:string,status:{type:"string",enum:["scheduled","resolved","cancelled"]},referenceId:string},required:["id","title","minute","notes","status"]}}},required:["epochYear","currentMinute","months","weekdays","events"]},plot:{type:"object",properties:{objectives:{type:"array",maxItems:50,items:{type:"object",properties:{id:string,title:string,actorId:string,status:{type:"string",enum:["pending","achieved","failed"]},consequence:string},required:["id","title","status","consequence"]}},clocks:{type:"array",maxItems:30,items:{type:"object",properties:{id:string,title:string,segments:{type:"integer",minimum:2,maximum:24},filled:{type:"integer",minimum:0},trigger:string,consequence:string},required:["id","title","segments","filled","trigger","consequence"]}}},required:["objectives","clocks"]},table:{type:"object",properties:{format:{type:"string",enum:["weighted","hive"]},cells:{type:"array",maxItems:200,items:{type:"object",properties:{rowId:string,q:{type:"integer",minimum:-99,maximum:99},r:{type:"integer",minimum:-99,maximum:99}},required:["rowId","q","r"],additionalProperties:false}},rows:{type:"array",minItems:1,maxItems:200,items:{type:"object",properties:{id:string,weight:{type:"integer",minimum:1,maximum:10000},title:string,body:string,referenceId:string,rollReference:{type:"boolean"}},required:["id","weight","title","body","rollReference"],additionalProperties:false}}},required:["rows"],additionalProperties:false},sessionPlan:{type:"object",properties:{summary:string,blocks:{type:"array",maxItems:100,items:{type:"object",properties:{id:string,kind:{type:"string",enum:SESSION_BLOCK_KINDS},title:string,body:string,referenceId:string,optional:{type:"boolean"}},required:["id","kind","title","body","optional"],additionalProperties:false}}},required:["summary","blocks"],additionalProperties:false},encounter:{type:"object",properties:{sharedInitiative:{type:"boolean"},addPlayers:{type:"boolean"},phases:{type:"array",items:{type:"object",properties:{id:string,title:string,notes:string,members:{type:"array",items:{type:"object",properties:{creatureId:string,quantity:{type:"integer",minimum:1,maximum:50},side:{type:"string",enum:["ally","enemy","neutral"]},hidden:{type:"boolean"}},required:["creatureId","quantity","side","hidden"]}}},required:["id","title","notes","members"]}}},required:["sharedInitiative","addPlayers","phases"]},fields:{type:"object",additionalProperties:string},relations:{type:"array",items:{type:"object",properties:{targetId:string,label:string,notes:string},required:["targetId","label","notes"],additionalProperties:false}}},required:["tags","links"],additionalProperties:false}},required:["kind","title","body","archived","data"],additionalProperties:false}
const schema=(properties:Record<string,unknown>,required:string[]=[])=>({type:"object",properties,required,additionalProperties:false})
const readTools=[
...sessionReadTools,
{name:"search_campaign_catalogue",description:"Search published campaign creatures, items, spells or custom systems. Returns identifiers usable in encounter preparation. Does not read live combat or inventory state. Standard assets absent from the published campaign catalogue are not included.",inputSchema:schema({kind:{type:"string",enum:["creature","item","spell","system"]},query:string,offset:{type:"integer",minimum:0}},["kind"])},
{name:"get_campaign_catalogue_entry",description:"Read a published campaign compendium record using its identifier.",inputSchema:schema({kind:{type:"string",enum:["creature","item","spell","system"]},id:string},["kind","id"])},
{name:"list_session_journals",description:"List narrative session conduct records, optionally filtered by preparation plan ID. This is not the mechanical session state.",inputSchema:schema({planId:string})},
{name:"get_session_journal",description:"Read the original session plan snapshot, narrative progress, diary and final summary of a conduct record.",inputSchema:schema({id:string},["id"])},
{name:"list_my_proposals",description:"List proposals submitted by this integration and their review status.",inputSchema:schema({})},
{name:"roll_preparation_table",description:"Roll a private weighted random table on the server, including nested tables. Does not modify any record or active session.",inputSchema:schema({id:string},["id"])},
{name:"get_preparation_schema",description:"Get allowed structured field keys and labels for each worldbuilding category.",inputSchema:schema({})},
{name:"search_preparation",description:"Search private campaign preparation records by title, body, tags or category. Returns up to 50 summaries.",inputSchema:schema({query:string,kind:{type:"string",enum:PREPARATION_KINDS}})},
{name:"get_preparation",description:"Read one record including Markdown and references.",inputSchema:schema({id:string},["id"])},
{name:"preparation_history",description:"Read version history for one preparation record.",inputSchema:schema({id:string},["id"])}]
const uploadTool="upload_campaign_creature_image"
const writeTools=[
spellProposalTool,
{name:"submit_creature_proposal",description:"Propose new or updated creatures for master approval. Get baseRevision from the published catalogue. Omit creatureId to create. Fields is a creature sheet or a patch; use an empty object and imageUrl to update only the portrait. Existing IDs and character control are preserved.",inputSchema:schema({title:string,description:string,baseRevision:{type:"integer",minimum:0},changes:{type:"array",minItems:1,maxItems:30,items:schema({id:string,creatureId:string,fields:{type:"object",additionalProperties:true},imageUrl:{type:"string",format:"uri"}},["id","fields"])}},["title","description","baseRevision","changes"])},
{name:uploadTool,description:"Upload a PNG, JPEG or WebP image (up to 2 MiB) from base64 bytes or a signed raw file download URL from the Drive connector (sourceUrl, up to 10 MiB) to the public media store. Provide exactly one source. Returns the permanent URL for a creature proposal. Only upload images meant for the public media store.",inputSchema:schema({filename:string,base64:string,sourceUrl:string},["filename"])},
{name:"submit_preparation_proposal",description:"Submit up to 30 proposed creates or updates for master approval. No records are published. Updates require the current entryId and baseRevision; references must already exist in the campaign.",inputSchema:schema({title:string,description:string,changes:{type:"array",minItems:1,maxItems:30,items:schema({id:string,entryId:string,baseRevision:{type:"integer",minimum:1},input:inputSchema},["id","input"])}},["title","description","changes"])}]
function rpc(id:unknown,result:unknown){return jsonResponse({jsonrpc:"2.0",id,result})}
function fail(id:unknown,code:number,message:string){return jsonResponse({jsonrpc:"2.0",id,error:{code,message}})}
function content(value:unknown,isError=false){return {content:[{type:"text",text:JSON.stringify(value)}],isError}}
export async function GET(){return new Response(null,{status:405,headers:{Allow:"POST"}})}
export async function POST(request:Request,context?:Context){
 try{
  const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)throw new ApiError(403,"ORIGIN_DENIED","Origem não autorizada.")
  const campaignId=(await context?.params)?.campaignId;if(!campaignId)throw new ApiError(400,"CAMPAIGN_REQUIRED","Informe a campanha.")
  const oauth=preparationOAuthEndpoints(request,campaignId)
  const agent=await authenticateAgent(request,campaignId,oauth?.resource).catch(error=>{
   if(oauth&&error instanceof ApiError&&error.status===401){
    const response=handleApiError(error)
    const invalidToken=request.headers.has("authorization")?', error="invalid_token"':""
    response.headers.set("WWW-Authenticate",`Bearer resource_metadata="${oauth.resourceMetadata}", scope="${preparationScopes.join(" ")}"${invalidToken}`)
    throw response
   }
   throw error
  })
  const raw=await request.text();if(raw.length>2_800_000)throw new ApiError(413,"REQUEST_TOO_LARGE","Requisição muito grande.")
  let msg;try{msg=JSON.parse(raw)}catch{return fail(null,-32700,"Parse error")}
  if(!msg||Array.isArray(msg)||msg.jsonrpc!=="2.0"||typeof msg.method!=="string")return fail(null,-32600,"Invalid request")
  const id=msg.id??null
  if(msg.id===undefined)return new Response(null,{status:202})
  if(msg.method==="initialize"){const requested=msg.params?.protocolVersion;return rpc(id,{protocolVersion:["2025-03-26","2025-06-18","2025-11-25"].includes(requested)?requested:"2025-11-25",capabilities:{tools:{}},serverInfo:{name:"dnd-manager-preparation",version:"0.1.0"}})}
  if(msg.method==="ping")return rpc(id,{})
  if(msg.method==="tools/list")return rpc(id,{tools:[...readTools.map(tool=>({...tool,annotations:{readOnlyHint:true,...(sessionReadTools.some(read=>read.name===tool.name)?{idempotentHint:true,destructiveHint:false}:{})}})),...(agent.writeEnabled?writeTools.map(tool=>({...tool,annotations:{readOnlyHint:false,destructiveHint:false}})):[])]})
  if(msg.method!=="tools/call")return fail(id,-32601,"Method not found")
  const name=msg.params?.name;const args=msg.params?.arguments??{}
  if(raw.length>150000&&name!==uploadTool)throw new ApiError(413,"REQUEST_TOO_LARGE","Requisição muito grande.")
  if(![...readTools,...(agent.writeEnabled?writeTools:[])].some(tool=>tool.name===name))return fail(id,-32602,"Tool unavailable")
  try{
   const userId=agent.createdById
   if(sessionReadTools.some(tool=>tool.name===name))return rpc(id,content(await readPreparationSession(campaignId,userId,name,args)))
   if(name==="search_campaign_catalogue")return rpc(id,content(await searchPreparationCatalogue(campaignId,userId,args.kind,args.query,args.offset)))
   if(name==="get_campaign_catalogue_entry")return rpc(id,content(await getPreparationCatalogueEntry(campaignId,userId,args.kind,args.id)))
   if(name==="list_session_journals"){if(args.planId!==undefined&&typeof args.planId!=="string")return rpc(id,content({error:"ID inválido."},true));return rpc(id,content(await listRuns(campaignId,userId,args.planId)))}
   if(name==="get_session_journal"){if(typeof args.id!=="string")return rpc(id,content({error:"ID inválido."},true));return rpc(id,content(await getRun(campaignId,userId,args.id)))}
   if(name==="roll_preparation_table"){if(typeof args.id!=="string")return rpc(id,content({error:"ID inválido."},true));return rpc(id,content(await rollPreparationTable(campaignId,userId,args.id)))}
   if(name==="get_preparation_schema")return rpc(id,content({kinds:PREPARATION_KINDS,fields:WORLD_FIELDS,sessionBlockKinds:SESSION_BLOCK_KINDS}))
   if(name==="search_preparation"){const query=typeof args.query==="string"?args.query.toLowerCase():"";const entries=await listPreparation(campaignId,userId);return rpc(id,content(entries.filter(e=>!e.archived&&(!args.kind||e.kind===args.kind)&&(e.title+" "+e.body+" "+JSON.stringify(e.data)).toLowerCase().includes(query)).slice(0,50).map(({id,kind,title,revision,updatedAt})=>({id,kind,title,revision,updatedAt}))))}
   if(name==="get_preparation"){const entries=await listPreparation(campaignId,userId);const entry=entries.find(e=>e.id===args.id);return rpc(id,content(entry??{error:"Registro não encontrado."},!entry))}
   if(name==="preparation_history"){if(typeof args.id!=="string")return rpc(id,content({error:"ID inválido."},true));return rpc(id,content(await preparationHistory(campaignId,userId,args.id)))}
   if(name==="list_my_proposals"){const proposals=await listPreparationProposals(campaignId,userId,agent.id);return rpc(id,content(proposals.map(({id,title,status,createdAt,approvedChangeIds,publishedEntries})=>({id,title,status,createdAt,approvedChangeIds,publishedEntries}))))}
   if(name===uploadTool)return rpc(id,content(await uploadCreatureImage(campaignId,userId,args.filename,args.base64,args.sourceUrl)))
   if(name==="submit_creature_proposal"){
    const proposal=await submitCreatureProposal(campaignId,userId,agent,args.title,args.description,args.baseRevision,args.changes)
    return rpc(id,content({id:proposal.id,title:proposal.title,status:proposal.status}))
   }
   if(name==="submit_spell_proposal"){
    const proposal=await submitSpellProposal(campaignId,userId,agent,args.title,args.description,args.baseRevision,args.changes)
    return rpc(id,content({id:proposal.id,title:proposal.title,status:proposal.status,publication:"requires_master_approval"}))
   }
   if(name==="submit_preparation_proposal"){const proposal=await submitPreparationProposal(campaignId,userId,agent,args.title,args.description,args.changes);return rpc(id,content({id:proposal.id,title:proposal.title,status:proposal.status}))}
   return fail(id,-32602,"Tool unavailable")
  }catch(error){return rpc(id,content({error:error instanceof ApiError?error.message:"Falha na operação."},true))}
 }catch(error){return error instanceof Response?error:handleApiError(error)}
}
