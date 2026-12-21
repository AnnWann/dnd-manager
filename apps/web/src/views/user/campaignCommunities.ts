import type { GraphEdge } from "./preparationGraph"

export type CampaignGroup = { id:string; members:string[]; isolated:boolean; title?:string }
export type GroupLink = { from:string; to:string; weight:number }

// Merge neighboring communities by modularity gain. Named relations carry more
// weight than an ordinary reference when deciding which records belong together.
export function campaignCommunities(ids:string[], edges:GraphEdge[], titles?:Map<string,string>) {
  const indices=new Map([...ids].sort().map((id,i)=>[id,i]))
  const members=[...indices.keys()].map(id=>[id])
  const neighbors=members.map(()=>new Map<number,number>())
  const degree=members.map(()=>0)
  let total=0
  for(const edge of edges){
    const a=indices.get(edge.from), b=indices.get(edge.to)
    if(a===undefined||b===undefined||a===b)continue
    const weight=edge.relationIndex===undefined?1:3
    neighbors[a].set(b,(neighbors[a].get(b)??0)+weight)
    neighbors[b].set(a,(neighbors[b].get(a)??0)+weight)
    degree[a]+=weight; degree[b]+=weight; total+=2*weight
  }
  const individualDegree=degree.slice()
  // Campaign authors often name a series "Mirabar · …". Seed those explicit
  // collections before clustering, without inventing relationships in the map.
  const buckets=new Map<string,number[]>()
  for(const [id,i] of indices){
    const prefix=titles?.get(id)?.match(/^(.{2,64}?)\s+[·—–]\s+/u)?.[1]?.trim()
    if(prefix){const bucket=buckets.get(prefix)??[];bucket.push(i);buckets.set(prefix,bucket)}
  }
  const names=new Map<number,string>()
  function merge(source:number,target:number){
    members[source].push(...members[target])
    members[target]=[]
    degree[source]+=degree[target]
    neighbors[source].delete(target)
    for(const [other,w] of neighbors[target]){
      neighbors[other].delete(target)
      if(other===source)continue
      const joined=(neighbors[source].get(other)??0)+w
      neighbors[source].set(other,joined);neighbors[other].set(source,joined)
    }
    neighbors[target].clear()
    if(names.has(target))names.set(source,names.get(target)!)
    names.delete(target)
  }
  for(const [name,group] of buckets){
    if(group.length<3)continue
    const [first,...rest]=group
    names.set(first,name)
    for(const i of rest)merge(first,i)
  }
  while(total){
    let best=0, source=-1, target=-1
    for(let a=0;a<neighbors.length;a++){
      for(const [b,w] of neighbors[a]){
        if(b<=a||(names.has(a)&&names.has(b))||members[a].length+members[b].length>70)continue
        const gain=w-degree[a]*degree[b]/total
        if(gain>best){best=gain;source=a;target=b}
      }
    }
    if(source<0)break
    merge(source,target)
  }
  const groups:CampaignGroup[]=[], isolated:string[]=[]
  for(const [i,group] of members.entries()){
    if(!group.length)continue
    group.sort((a,b)=>individualDegree[indices.get(b)!]-individualDegree[indices.get(a)!]||a.localeCompare(b))
    if(!names.has(i)&&!individualDegree[indices.get(group[0])!])isolated.push(...group)
    else groups.push({id:group[0],members:group,isolated:false,title:names.get(i)})
  }
  groups.sort((a,b)=>b.members.length-a.members.length||a.id.localeCompare(b.id))
  if(isolated.length)groups.push({id:isolated[0],members:isolated,isolated:true})
  const owner=new Map(groups.flatMap(group=>group.members.map(id=>[id,group.id] as const)))
  const between=new Map<string,GroupLink>()
  for(const edge of edges){
    const a=owner.get(edge.from),b=owner.get(edge.to)
    if(!a||!b||a===b)continue
    const [from,to]=[a,b].sort(),key=JSON.stringify([from,to])
    const link=between.get(key)
    if(link)link.weight++
    else between.set(key,{from,to,weight:1})
  }
  return {groups,owner,links:[...between.values()]}
}

// An elliptical spiral provides deterministic initial positions; weighted springs
// bring related points together and collision spacing reserves room for labels.
export function mapPositions(ids:string[],links:GroupLink[],width:number,spacing:number){
  const columns=Math.max(1,Math.min(ids.length,Math.floor(width/spacing)))
  const height=Math.max(240,Math.ceil(ids.length/columns)*spacing*.84)
  const padX=Math.min(spacing*.43,width/2),padY=spacing*.4
  const rx=Math.max(0,width/2-padX),ry=height/2-padY
  const points=ids.map((_,i)=>{
    const r=Math.sqrt(i/Math.max(1,ids.length-1)),theta=i*2.39996
    return {x:width/2+rx*r*Math.cos(theta),y:height/2+ry*r*Math.sin(theta)}
  })
  const index=new Map(ids.map((id,i)=>[id,i]))
  // Isolated records can form a large collection. Tile that collection as it
  // has no topology to relax and no edges to draw.
  if(!links.length&&ids.length>36){
    points.forEach((p,i)=>{p.x=(i%columns+.5)*width/columns;p.y=(Math.floor(i/columns)+.5)*height/Math.ceil(ids.length/columns)})
  }else{
    const springs=links.flatMap(({from,to,weight})=>{
      const a=index.get(from),b=index.get(to)
      return a===undefined||b===undefined?[]:[{a,b,weight}]
    })
    for(let pass=0;pass<100;pass++){
      if(pass<65){
        for(const {a,b,weight} of springs){
          const dx=points[b].x-points[a].x,dy=points[b].y-points[a].y
          const distance=Math.max(1,Math.hypot(dx,dy))
          const force=Math.min(.07,.013*Math.sqrt(weight))*Math.max(0,distance-spacing)/distance
          points[a].x+=dx*force;points[a].y+=dy*force
          points[b].x-=dx*force;points[b].y-=dy*force
        }
      }
      for(let a=0;a<points.length;a++){
        for(let b=a+1;b<points.length;b++){
          const dx=(points[b].x-points[a].x)/spacing
          const dy=(points[b].y-points[a].y)/(spacing*.58)
          const distance=Math.hypot(dx,dy)
          if(distance>=.96)continue
          const force=(.96-distance)*.42/Math.max(distance,.001)
          const x=(dx||.001)*spacing*force,y=(dy||.001)*spacing*.58*force
          points[a].x-=x;points[b].x+=x;points[a].y-=y;points[b].y+=y
        }
      }
      for(const p of points){
        p.x=Math.max(padX,Math.min(width-padX,p.x))
        p.y=Math.max(padY,Math.min(height-padY,p.y))
      }
    }
  }
  return {points:new Map(ids.map((id,i)=>[id,points[i]])),height}
}
