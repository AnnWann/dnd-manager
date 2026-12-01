import {useState} from "react"
import {Select} from "../../components/ui/Select"
import {MarkdownText} from "../../components/ui/MarkdownText"
import {apiClient} from "../../api/api-client"
import {tableRanges,PREPARATION_LABELS,type PreparationTable,type PreparationTableRow,type PreparationEntry,type TableRollResult} from "../../shared/campaign/preparation"

const newRow=():PreparationTableRow=>({id:crypto.randomUUID(),weight:1,title:"Novo resultado",body:"",rollReference:false})
export function PreparationTableEditor({value,entries,onChange}:{value?:PreparationTable;entries:PreparationEntry[];onChange:(v:PreparationTable)=>void}){
 if(!value)return <button type="button" className="rounded border border-border p-2 text-sm" onClick={()=>onChange({rows:[newRow()]})}>Configurar tabela aleatória</button>
 const total=value.rows.reduce((n,r)=>n+r.weight,0)
 function patch(id:string,change:Partial<PreparationTableRow>){onChange({rows:value!.rows.map(r=>r.id===id?{...r,...change}:r)})}
 function move(index:number,offset:number){const rows=[...value!.rows];const target=index+offset;if(target<0||target>=rows.length)return;[rows[index],rows[target]]=[rows[target],rows[index]];onChange({rows})}
 return <section className="grid gap-2 rounded-lg border border-border p-3"><header><h3 className="text-sm font-semibold">Tabela de resultados</h3><p className="text-xs text-textMuted">O peso define a quantidade de resultados equiprováveis. Total: {total} · 1d{total}</p></header>
 {tableRanges(value).map(({row,start,end},index)=><article key={row.id} className="grid gap-2 rounded border border-border bg-bg-subtle p-2">
  <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-xs">{start===end?start:start+"–"+end} · {(100*row.weight/total).toLocaleString("pt-BR",{maximumFractionDigits:2})}%</strong><div className="flex gap-2 text-xs"><button type="button" disabled={index===0} onClick={()=>move(index,-1)}>↑</button><button type="button" disabled={index===value.rows.length-1} onClick={()=>move(index,1)}>↓</button><button type="button" disabled={value.rows.length>=200} onClick={()=>{const rows=[...value.rows];rows.splice(index+1,0,{...row,id:crypto.randomUUID()});onChange({rows})}}>Duplicar</button><button type="button" disabled={value.rows.length===1} className="text-danger" onClick={()=>onChange({rows:value.rows.filter(r=>r.id!==row.id)})}>Remover</button></div></div>
  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_100px]"><label className="grid gap-1 text-xs">Resultado<input className="input-base" maxLength={200} value={row.title} onChange={e=>patch(row.id,{title:e.target.value})}/></label><label className="grid gap-1 text-xs">Peso<input className="input-base" type="number" min={1} max={10000} value={row.weight} onChange={e=>patch(row.id,{weight:Math.max(1,Math.min(10000,Math.trunc(Number(e.target.value)||1)))})}/></label></div>
  <textarea className="input-base" rows={2} maxLength={10000} placeholder="Descrição do resultado (Markdown)" value={row.body} onChange={e=>patch(row.id,{body:e.target.value})}/>
  <Select aria-label="Registro relacionado" value={row.referenceId??""} onChange={e=>patch(row.id,{referenceId:e.target.value||undefined,rollReference:false})}><option value="">Sem referência</option>{row.referenceId&&!entries.some(e=>e.id===row.referenceId)&&<option value={row.referenceId}>Registro indisponível</option>}{entries.map(e=><option key={e.id} value={e.id}>{e.title} · {PREPARATION_LABELS[e.kind]}</option>)}</Select>
  {entries.some(e=>e.id===row.referenceId&&e.kind==="table")&&<label className="flex gap-2 text-xs"><input type="checkbox" checked={row.rollReference} onChange={e=>patch(row.id,{rollReference:e.target.checked})}/> Rolar também a tabela referenciada</label>}
 </article>)}
 <button type="button" disabled={value.rows.length>=200} className="rounded border border-border p-2 text-xs" onClick={()=>onChange({rows:[...value.rows,newRow()]})}>+ Adicionar resultado</button></section>
}
function Result({result,onNavigate}:{result:TableRollResult;onNavigate:(id:string)=>void}){
 return <div className="grid gap-1 rounded border border-accentBorder bg-bg-subtle p-2"><div className="text-xs text-textMuted">{result.tableTitle} · {result.roll}/{result.totalWeight}</div><strong className="text-sm">{result.title}</strong><MarkdownText text={result.body}/>{result.referenceId&&<button type="button" className="text-left text-xs text-accent" onClick={()=>onNavigate(result.referenceId!)}>Abrir {result.referenceTitle}</button>}{result.nested&&<Result result={result.nested} onNavigate={onNavigate}/>}</div>
}
export function PreparationTableRead({campaignId,entry,onNavigate}:{campaignId:string;entry:PreparationEntry;onNavigate:(id:string)=>void}){
 const [result,setResult]=useState<TableRollResult>()
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState("")
 const table=entry.data.table
 if(!table)return null
 async function roll(){setBusy(true);setError("");setResult(undefined);try{const r=await apiClient.post<{result:TableRollResult}>("/campaigns/"+encodeURIComponent(campaignId)+"/preparation",{action:"rollTable",id:entry.id});setResult(r.data.result)}catch{setError("Não foi possível rolar. Verifique as referências e possíveis ciclos de tabelas.")}finally{setBusy(false)}}
 return <section className="grid gap-2 rounded-lg border border-border p-2"><div className="flex items-center justify-between gap-2"><strong className="text-sm">Tabela · 1d{table.rows.reduce((n,r)=>n+r.weight,0)}</strong><button type="button" disabled={busy||entry.archived} className="rounded border border-accentBorder bg-accentBg px-3 py-2 text-xs text-accent" onClick={()=>void roll()}>{busy?"Rolando...":"Rolar em segredo"}</button></div>{result&&<Result result={result} onNavigate={onNavigate}/>} {error&&<p role="alert" className="text-xs text-danger">{error}</p>}<details><summary className="cursor-pointer text-xs text-textMuted">Consultar {table.rows.length} resultados</summary><div className="mt-2 grid gap-1">{tableRanges(table).map(({row,start,end})=><div key={row.id} className="flex gap-2 rounded border border-border p-2 text-xs"><span className="w-16 shrink-0 tabular-nums">{start===end?start:start+"–"+end}</span><span className="break-words">{row.title}{row.rollReference?" · Tabela aninhada":""}</span></div>)}</div></details></section>
}
