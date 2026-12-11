import { PreparationHive } from "../../components/ui/PreparationHive"
import { defaultWorldCells, freeHexNeighbors, worldNeighbors } from "../../shared/campaign/preparationWorld"
import {useState} from "react"
import { isAxiosError } from "axios"
import {Select} from "../../components/ui/Select"
import {MarkdownText} from "../../components/ui/MarkdownText"
import {apiClient} from "../../api/api-client"
import {tableRanges,PREPARATION_LABELS,type PreparationTable,type PreparationTableRow,type PreparationEntry,type TableRollResult} from "../../shared/campaign/preparation"

const newRow=():PreparationTableRow=>({id:crypto.randomUUID(),weight:1,title:"Novo resultado",body:"",rollReference:false})
export function PreparationTableEditor({value,entries,onChange}:{value?:PreparationTable;entries:PreparationEntry[];onChange:(v:PreparationTable)=>void}){
 const [selected,setSelected]=useState<string>()
 const [moving,setMoving]=useState(false)
 if(!value)return <div className="flex flex-wrap gap-2">
   <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm" onClick={()=>onChange({format:"weighted",rows:[newRow()]})}>Criar tabela ponderada</button>
   <button type="button" className="rounded-lg border border-accentBorder bg-accentBg px-3 py-2 text-sm text-accent" onClick={()=>{
     const row=newRow()
     onChange({format:"hive",rows:[row],cells:[{rowId:row.id,q:0,r:0}]})
   }}>Criar tabela hexagonal</button>
 </div>
 const table=value
 const hive=table.format==="hive"
 const cells=table.cells??[]
 const active=table.rows.find(row=>row.id===selected)??table.rows[0]
 const origin=cells.find(cell=>cell.rowId===active?.id)
 const available=hive&&origin?freeHexNeighbors(cells,origin):[]
 const total=table.rows.reduce((n,r)=>n+r.weight,0)
 function patch(id:string,change:Partial<PreparationTableRow>){onChange({...table,rows:table.rows.map(r=>r.id===id?{...r,...change}:r)})}
 function move(index:number,offset:number){const rows=[...table.rows];const target=index+offset;if(target<0||target>=rows.length)return;[rows[index],rows[target]]=[rows[target],rows[index]];onChange({...table,rows})}
 function place(q:number,r:number){
   if(moving&&origin){
     onChange({...table,cells:cells.map(cell=>cell.rowId===origin.rowId?{...cell,q,r}:cell)})
     setMoving(false)
   }else if(table.rows.length<200){
     const row=newRow()
     onChange({...table,rows:[...table.rows,row],cells:[...cells,{rowId:row.id,q,r}]})
     setSelected(row.id)
   }
 }
 const ranges=tableRanges(table)
 return <section className="grid gap-3 rounded-xl border border-border p-3">
 <header className="flex flex-wrap items-end justify-between gap-2">
   <div><h3 className="text-sm font-semibold">Tabela de resultados</h3><p className="text-xs text-textMuted">{hive?"Escolha um hexágono para editar. Use + para criar um vizinho.":"Peso total: "+total+" · 1d"+total}</p></div>
   <label className="grid gap-1 text-xs">Formato<Select value={hive?"hive":"weighted"} onChange={event=>{
     setMoving(false)
     onChange(event.target.value==="hive"?{...table,format:"hive",cells:defaultWorldCells(table)}:{rows:table.rows,format:"weighted"})
   }}><option value="weighted">Ponderada</option><option value="hive">Colmeia hexagonal</option></Select></label>
 </header>
 {hive&&<>
   <PreparationHive rows={table.rows} cells={cells} activeId={active?.id}
     highlight={origin?worldNeighbors(table,cells,{result:{rowId:active.id,title:active.title}}).map(row=>row.id):[]}
     openCells={table.rows.length<200||moving?available:[]} moving={moving}
     onChoose={id=>{
       if(moving&&origin&&id!==origin.rowId){
         const target=cells.find(cell=>cell.rowId===id)
         if(target)onChange({...table,cells:cells.map(cell=>cell.rowId===origin.rowId
           ?{...cell,q:target.q,r:target.r}:cell.rowId===id?{...cell,q:origin.q,r:origin.r}:cell)})
       }else setSelected(id)
       setMoving(false)
     }} onPlace={place} />
   {moving&&<p className="text-xs text-textMuted">Escolha uma posição livre ou outro hexágono para trocar de lugar.</p>}
   <button type="button" className="justify-self-start rounded-lg border border-border px-3 py-2 text-xs" disabled={!available.length&&cells.length<2} aria-pressed={moving} onClick={()=>setMoving(!moving)}>{moving?"Cancelar movimentação":"Mover hexágono selecionado"}</button>
 </>}
 {(hive?ranges.filter(({row})=>row.id===active?.id):ranges).map(({row,start,end})=>{
 const index=table.rows.findIndex(item=>item.id===row.id)
 return <article key={row.id} className="grid gap-2 rounded border border-border bg-bg-subtle p-2">
  <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-xs">{hive?"Resultado selecionado":(start===end?start:start+"–"+end)+" · "+(100*row.weight/total).toLocaleString("pt-BR",{maximumFractionDigits:2})+"%"}</strong><div className="flex gap-2 text-xs">
   {!hive&&<><button type="button" disabled={index===0} onClick={()=>move(index,-1)}>↑</button><button type="button" disabled={index===table.rows.length-1} onClick={()=>move(index,1)}>↓</button><button type="button" disabled={table.rows.length>=200} onClick={()=>{const rows=[...table.rows];rows.splice(index+1,0,{...row,id:crypto.randomUUID()});onChange({...table,rows})}}>Duplicar</button></>}
   <button type="button" disabled={table.rows.length===1} className="text-danger" onClick={()=>{setMoving(false);onChange({...table,rows:table.rows.filter(result=>result.id!==row.id),...(hive?{cells:cells.filter(cell=>cell.rowId!==row.id)}:{})})}}>Remover</button>
  </div></div>
  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_100px]"><label className="grid gap-1 text-xs">Resultado<input className="input-base" maxLength={200} value={row.title} onChange={e=>patch(row.id,{title:e.target.value})}/></label><label className="grid gap-1 text-xs">Peso<input className="input-base" type="number" min={1} max={10000} value={row.weight} onChange={e=>patch(row.id,{weight:Math.max(1,Math.min(10000,Math.trunc(Number(e.target.value)||1)))})}/></label></div>
  <textarea className="input-base" rows={2} maxLength={10000} placeholder="Descrição do resultado (Markdown)" value={row.body} onChange={e=>patch(row.id,{body:e.target.value})}/>
  <Select aria-label="Registro relacionado" value={row.referenceId??""} onChange={e=>patch(row.id,{referenceId:e.target.value||undefined,rollReference:false})}><option value="">Sem referência</option>{row.referenceId&&!entries.some(e=>e.id===row.referenceId)&&<option value={row.referenceId}>Registro indisponível</option>}{entries.map(e=><option key={e.id} value={e.id}>{e.title} · {PREPARATION_LABELS[e.kind]}</option>)}</Select>
  {entries.some(e=>e.id===row.referenceId&&e.kind==="table")&&<label className="flex gap-2 text-xs"><input type="checkbox" checked={row.rollReference} onChange={e=>patch(row.id,{rollReference:e.target.checked})}/> Rolar também a tabela referenciada</label>}
 </article>})}
 {!hive&&<button type="button" disabled={table.rows.length>=200} className="rounded border border-border p-2 text-xs" onClick={()=>onChange({...table,rows:[...table.rows,newRow()]})}>+ Adicionar resultado</button>}</section>
}
function Result({result,onNavigate}:{result:TableRollResult;onNavigate:(id:string)=>void}){
 return <div className="grid gap-1 rounded border border-accentBorder bg-bg-subtle p-2"><div className="text-xs text-textMuted">{result.tableTitle} · {result.roll}/{result.totalWeight}</div><strong className="text-sm">{result.title}</strong><MarkdownText text={result.body}/>{result.referenceId&&<button type="button" className="text-left text-xs text-accent" onClick={()=>onNavigate(result.referenceId!)}>Abrir {result.referenceTitle}</button>}{result.nested&&<Result result={result.nested} onNavigate={onNavigate}/>}</div>
}
export function PreparationTableRead({campaignId,entry,onNavigate}:{campaignId:string;entry:PreparationEntry;onNavigate:(id:string)=>void}){
 const [result,setResult]=useState<TableRollResult>()
 const [origin,setOrigin]=useState<string>()
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState("")
 const [publication,setPublication]=useState<"private"|"public"|"unconfirmed">("private")
 const table=entry.data.table
 if(!table)return null
 async function roll(visibility:"private"|"public"){
   if(busy)return
   setBusy(true);setError("")
   try{
     const r=await apiClient.post<{result:TableRollResult;published?:boolean;warning?:string}>("/campaigns/"+encodeURIComponent(campaignId)+"/preparation",{
       action:"rollTable",id:entry.id,visibility,...(visibility==="public"?{requestId:crypto.randomUUID()}:{}),
       ...(table?.format==="hive"&&origin?{fromRowId:origin}:{}),
     })
     setResult(r.data.result);setOrigin(r.data.result.rowId)
     setPublication(r.data.published===true?"public":visibility==="public"?"unconfirmed":"private")
     if(r.data.warning)setError(r.data.warning)
   }catch(error){
     setError(isAxiosError(error)&&typeof error.response?.data?.error?.message==="string"?error.response.data.error.message:"Não foi possível rolar. Verifique a conexão, as referências e possíveis ciclos de tabelas.")
   }finally{setBusy(false)}
 }
 return <section className="grid gap-2 rounded-lg border border-border p-2"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{table.format==="hive"?"Colmeia hexagonal":"Tabela · 1d"+table.rows.reduce((n,r)=>n+r.weight,0)}</strong><div className="flex flex-wrap gap-2"><button type="button" disabled={busy||entry.archived} className="rounded border border-border px-3 py-2 text-xs text-textMuted" onClick={()=>void roll("private")}>Rolar em segredo</button><button type="button" disabled={busy||entry.archived} className="rounded border border-accentBorder bg-accentBg px-3 py-2 text-xs text-accent" onClick={()=>void roll("public")}>Rolar publicamente</button></div></div>{busy&&<p role="status" className="text-xs text-textMuted">Rolando...</p>}{table.format==="hive"&&<PreparationHive rows={table.rows} cells={table.cells??[]} activeId={origin} disabled={busy} onChoose={setOrigin}
 highlight={worldNeighbors(table,table.cells??[],origin?{result:{rowId:origin,title:""}}:undefined).map(row=>row.id)}/>}
 {result&&<><p role="status" className="text-xs text-textMuted">{publication==="public"?"Publicado no registro da sessão para todos.":publication==="unconfirmed"?"Publicação não confirmada.":"Resultado exibido somente aqui."}</p><Result result={result} onNavigate={onNavigate}/></>} {error&&<p role="alert" className="text-xs text-danger">{error}</p>}<details><summary className="cursor-pointer text-xs text-textMuted">Consultar {table.rows.length} resultados</summary><div className="mt-2 grid gap-1">{tableRanges(table).map(({row,start,end})=><div key={row.id} className="flex gap-2 rounded border border-border p-2 text-xs"><span className="w-16 shrink-0 tabular-nums">{start===end?start:start+"–"+end}</span><span className="break-words">{row.title}{row.rollReference?" · Tabela aninhada":""}</span></div>)}</div></details></section>
}
