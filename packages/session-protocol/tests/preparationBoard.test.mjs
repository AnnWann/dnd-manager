import assert from "node:assert/strict"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"

const root = fileURLToPath(new URL("../../../", import.meta.url))
const { outputFiles } = await build({
  stdin: {resolveDir:root, contents:`
    export * from "./apps/web/src/shared/campaign/preparationRuns"
    export * from "./apps/web/src/views/user/preparationGraph"
    export * from "./apps/web/src/views/user/campaignCommunities"
    export {createRun,updateRun} from "./apps/web/server/preparationRuns"
    export {createRelatedPreparation} from "./apps/web/server/preparation"
  `}, bundle:true, platform:"node", format:"esm", write:false,
  plugins:[{name:"db-fixture",setup(b){
    b.onResolve({filter:/(?:^|\/)prisma\.js$/},()=>({path:"db",namespace:"fixture"}))
    b.onResolve({filter:/\/\[campaignId\]\/_creation\.js$/},()=>({path:"creation",namespace:"fixture"}))
    b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({contents:path==="db"
      ?"export const prisma=globalThis.preparationBoardDb":"export const readPublishedCreation=()=>({data:{}})"}))
  }}],
})
const db = globalThis.preparationBoardDb = {}
const model = await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"))
const entry = (id, data={})=>({id,title:id,kind:"document",body:"",archived:false,revision:1,data:{tags:[],links:[],...data}})
const snapshot={title:"Sessão",plan:{summary:"",blocks:[]}}
const legacyProgress={statuses:{},summary:"",events:[]}
const first=model.nextBoardNode("a",[])

test("lazy graph uses incoming, nested and named references and ignores archived entries",()=>{
  const entries=[entry("a",{links:["b","old"],relations:[{targetId:"b",label:"aliado",notes:"segredo"}]}),
    entry("b",{table:{rows:[{referenceId:"c"}]}}),entry("c"),{...entry("old"),archived:true}]
  assert.deepEqual(model.graphEdges(entries).map(e=>[e.from,e.to,e.label]),[["a","b","aliado"],["b","c","Referência"]])
  const b=model.nextBoardNode("b",[first],first)
  const c=model.nextBoardNode("c",[first,b],first)
  assert.ok(b.x>first.x+first.width)
  assert.notDeepEqual([b.x,b.y],[c.x,c.y])
})

test("layout is backward compatible and repositioning never duplicates a node or logs a played scene",()=>{
  function apply(progress,operation){return model.applyRunOperation(snapshot,progress,operation,"dm","now","event")}
  const added=apply(legacyProgress,{type:"placeNode",node:first})
  const moved=apply(added,{type:"placeNode",node:{...first,x:83,expanded:true}})
  assert.equal(moved.board.length,1)
  assert.equal(moved.board[0].x,83)
  assert.deepEqual(moved.events,[])
  assert.equal(added.board[0].x,first.x)
  assert.deepEqual(apply(moved,{type:"hideNode",id:first.id}).board,[])
  for(const invalid of [{x:-1},{height:0},{width:Infinity},{id:""},{expanded:1}]){
    assert.equal(model.parseRunOperation({type:"placeNode",node:{...first,...invalid}}),null)
  }
})

test("dynamic runs require master access, work without a plan, and reject stale or foreign additions",async()=>{
  db.campaign={findUnique:async()=>({ownerId:"dm",members:[]})}
  let run
  db.campaignPreparationRun={
    create:async({data})=>(run={...data,id:"run",status:"ACTIVE",revision:1}),
    findFirst:async()=>run,
    updateMany:async({where,data})=>{
      if(where.revision!==run.revision)return {count:0}
      run={...run,progress:data.progress,revision:run.revision+1};return {count:1}
    },findUniqueOrThrow:async()=>run,
  }
  db.campaignPreparationEntry={findFirst:async({where})=>where.campaignId==="campaign"&&where.id==="a"?entry("a"):null}
  db.$transaction=callback=>callback(db)
  await assert.rejects(model.createRun("campaign","player",null))
  await model.createRun("campaign","dm",null)
  assert.equal(run.planId,null)
  assert.deepEqual(run.progress.board,[])
  const op={type:"placeNode",node:first}
  await assert.rejects(model.updateRun("campaign","dm","run",1,{...op,node:{...first,id:"foreign"}}))
  await model.updateRun("campaign","dm","run",1,op)
  assert.deepEqual(run.progress.board,[first])
  await assert.rejects(model.updateRun("campaign","dm","run",1,{type:"hideNode",id:"a"}))
  await assert.rejects(model.createRun("campaign","dm","missing-plan"))
})

test("creating from a node writes the destination and the correctly directed relationship in one transaction",async()=>{
  const source=entry("a")
  const rows=new Map([[source.id,source]])
  let transactions=0
  db.$transaction=async callback=>{
    transactions++
    const copy=new Map(rows)
    const tx={campaignPreparationEntry:{
      findFirst:async({where})=>{const e=copy.get(where.id);return e&&(!where.revision||where.revision===e.revision)?e:null},
      create:async({data})=>{const e={...data,id:"new",revision:1};copy.set(e.id,e);return e},
      count:async({where})=>where.id.in.filter(id=>copy.has(id)).length,
      updateMany:async({data,where})=>{copy.set(where.id,{...data,id:where.id,revision:where.revision+1});return {count:1}},
      findUniqueOrThrow:async({where})=>copy.get(where.id),
    },campaignPreparationVersion:{create:async()=>({})},$executeRaw:async()=>0}
    const result=await callback(tx)
    for(const [id,e] of copy)rows.set(id,e)
    return result
  }
  const body={sourceId:"a",revision:1,title:"B",kind:"npc",label:"contratou"}
  const {source:updated,entry:created}=await model.createRelatedPreparation("campaign","dm",body)
  assert.equal(transactions,1)
  assert.deepEqual(updated.data.relations,[{targetId:created.id,label:"contratou",notes:""}])
  await assert.rejects(model.createRelatedPreparation("campaign","dm",body))
  assert.equal(rows.size,2)
})

test("library overview includes isolated and connected entries beyond the old board limit, preserving a partial saved layout",()=>{
  const ids=Array.from({length:508},(_,i)=>String(i))
  const edges=[{from:"2",to:"5",label:"aliado",notes:""}]
  const saved={...first,id:"2",x:330,y:200}
  const nodes=model.libraryLayout(ids,edges,[saved,{...first,id:"archived"}])
  assert.equal(nodes.length,508)
  assert.deepEqual(nodes.find(n=>n.id==="2"),saved)
  assert.deepEqual(new Set(nodes.map(n=>n.id)),new Set(ids))
  assert.equal(new Set(nodes.map(n=>n.x+","+n.y)).size,508)
})

test("overview groups by actual relationships, accounts for every external edge and includes isolated records",()=>{
  const ids=["a","b","c","x","y","z","solo"]
  const edges=[["a","b"],["b","c"],["c","a"],["x","y"],["y","z"],["z","x"],["c","x"]]
    .map(([from,to],i)=>({from,to,label:"vínculo",notes:"",relationIndex:i===6?undefined:0}))
  const {groups,owner,links}=model.campaignCommunities(ids,edges)
  assert.deepEqual(groups.map(g=>g.members.length).sort(),[1,3,3])
  assert.deepEqual(groups.find(g=>g.isolated).members,["solo"])
  assert.equal(owner.size,ids.length)
  assert.equal(links.length,1)
  assert.equal(links[0].weight,1)
  for(const width of [320,1100]){
    const {points,height}=model.mapPositions(groups.map(g=>g.id),links,width,190)
    for(const p of points.values())assert.ok(p.x>=0&&p.x<=width&&p.y>=0&&p.y<=height)
  }
})

test("authored title groups do not add fictional relations to the map",()=>{
  const ids=["a","b","c","solo"]
  const titles=new Map([["a","Mirabar · Mina"],["b","Mirabar · Forja"],["c","Mirabar · Portão"]])
  const modelWithTitles=model.campaignCommunities(ids,[],titles)
  assert.equal(modelWithTitles.groups.find(g=>g.title==="Mirabar").members.length,3)
  assert.deepEqual(modelWithTitles.links,[])
  assert.deepEqual(modelWithTitles.groups.find(g=>g.isolated).members,["solo"])
})
