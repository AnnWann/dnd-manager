import {useState} from "react"
import {apiClient} from "../../api/api-client"
import {MarkdownText} from "../../components/ui/MarkdownText"
import type {CreatureProposalChange,SpellProposalChange,PreparationProposal} from "../../shared/campaign/preparationProposals"
const labels={PENDING:"Pendente",APPROVED:"Aprovada",PARTIAL:"Aprovada parcialmente",REJECTED:"Rejeitada"}
function SpellComparison({change}:{change:SpellProposalChange}){
 const spells=change.beforeSpell?[change.beforeSpell,change.spell]:[change.spell]
 return <details>
  <summary className="cursor-pointer text-xs text-accent">Comparar magia e mecânicas</summary>
  <div className="mt-2 grid gap-2 md:grid-cols-2">
   {spells.map((spell,index)=><div key={index} className="min-w-0 rounded border border-border p-2">
   <h4 className="text-xs font-semibold">{spell===change.beforeSpell?"Antes":"Proposto"}</h4>
   <h4 className="text-xs font-semibold">{spell.name} · {spell.slotLevel===0?"Truque":`Nível ${spell.slotLevel}`} · {spell.school}</h4>
   <MarkdownText text={spell.description}/>
   {spell.higherLevelText&&<MarkdownText text={spell.higherLevelText}/>}
   <pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify(spell,null,2)}</pre>
   </div>)}
  </div>
 </details>
}
function CreatureComparison({change}:{change:CreatureProposalChange}){
 const sheets=change.beforeCreature?[change.beforeCreature,change.creature]:[change.creature]
 return <details>
  <summary className="cursor-pointer text-xs text-accent">Comparar ficha e retrato</summary>
  <div className="mt-2 grid gap-2 md:grid-cols-2">
   {sheets.map((sheet,index)=><div key={index} className="min-w-0 rounded border border-border p-2">
    <h4 className="text-xs font-semibold">{sheet===change.beforeCreature?"Antes":"Proposto"}</h4>
    {sheet.sheetImageUrl&&<img src={sheet.sheetImageUrl} referrerPolicy="no-referrer" alt={`Retrato de ${sheet.name}`} className="my-2 max-h-32 rounded object-contain"/>}
    <pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify(sheet,null,2)}</pre>
   </div>)}
  </div>
 </details>
}
export function PreparationProposals({campaignId,onPublished}:{campaignId:string;onPublished:()=>void}){
 const url="/campaigns/"+encodeURIComponent(campaignId)+"/preparation/proposals"
 const [proposals,setProposals]=useState<PreparationProposal[]>([])
 const [selected,setSelected]=useState<string>()
 const [approved,setApproved]=useState<string[]>([])
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState("")
 const current=proposals.find(p=>p.id===selected)
 async function load(){try{setProposals((await apiClient.get<{proposals:PreparationProposal[]}>(url)).data.proposals);setError("")}catch{setError("Não foi possível consultar propostas.")}}
 async function review(ids:string[]){if(!current||busy)return;if(!window.confirm(ids.length?"Publicar as alterações selecionadas e rejeitar as demais?":"Rejeitar todas as alterações?"))return;setBusy(true);setError("");try{const {data}=await apiClient.patch<{proposal:PreparationProposal}>(url,{id:current.id,approvedChangeIds:ids});setProposals(old=>old.map(p=>p.id===data.proposal.id?data.proposal:p));if(ids.length)onPublished()}catch{setError("Não foi possível publicar. Uma referência pode estar inválida ou uma revisão mudou. Nenhuma alteração da proposta foi aplicada.")}finally{setBusy(false)}}
 return <details className="rounded-lg border border-border p-3" onToggle={e=>{if(e.currentTarget.open)void load()}}><summary className="cursor-pointer text-sm font-semibold">Propostas de agentes · revisão e publicação</summary><div className="mt-2 grid gap-2"><button type="button" className="justify-self-end text-xs text-accent" onClick={()=>void load()}>Atualizar propostas</button>{!proposals.length&&<p className="text-xs text-textMuted">Nenhuma proposta encontrada.</p>}{proposals.map(p=><button key={p.id} type="button" className="rounded border border-border p-2 text-left" onClick={()=>{setSelected(p.id);setApproved(p.status==="PENDING"?p.changes.map(c=>c.id):p.approvedChangeIds)}}><strong className="text-sm">{p.title}</strong><p className="text-xs text-textMuted">{p.agentName} · {labels[p.status]} · {p.changes.length} alterações</p></button>)}{current&&<section className="grid gap-2 rounded-lg border border-border bg-bg-subtle p-3"><h3 className="text-base font-semibold">{current.title}</h3><MarkdownText text={current.description}/>{current.changes.map(c=><article key={c.id} className="grid gap-2 rounded border border-border bg-bg p-2"><label className="flex gap-2 text-sm"><input type="checkbox" disabled={busy||current.status!=="PENDING"} checked={(current.status==="PENDING"?approved:current.approvedChangeIds).includes(c.id)} onChange={e=>setApproved(old=>e.target.checked?[...old,c.id]:old.filter(id=>id!==c.id))}/>{"creature" in c
 ?`${c.beforeCreature?"Atualizar ficha":"Criar ficha"} · ${c.creature.name}`
 :"spell" in c?`${c.beforeSpell?"Editar magia":"Criar magia"} · ${c.spell.name}`:`${c.entryId?"Atualizar":"Criar"} · ${c.input.title}`}</label>{"creature" in c?<CreatureComparison change={c}/>:"spell" in c?<SpellComparison change={c}/>:<details><summary className="cursor-pointer text-xs text-accent">Comparar conteúdo e dados</summary><div className="mt-2 grid gap-2 md:grid-cols-2">{c.before&&<div className="min-w-0 rounded border border-border p-2"><h4 className="text-xs font-semibold">Antes · revisão {c.baseRevision}</h4><h5>{c.before.title}</h5><MarkdownText text={c.before.body}/><pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify({kind:c.before.kind,archived:c.before.archived,data:c.before.data},null,2)}</pre></div>}<div className="min-w-0 rounded border border-border p-2"><h4 className="text-xs font-semibold">Proposto</h4><h5>{c.input.title}</h5><MarkdownText text={c.input.body}/><pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify({kind:c.input.kind,archived:c.input.archived,data:c.input.data},null,2)}</pre></div></div></details>}</article>)}{current.status==="PENDING"&&<div className="flex flex-wrap justify-end gap-2"><button disabled={busy} className="rounded border border-border px-3 py-2 text-xs text-danger" onClick={()=>void review([])}>Rejeitar proposta</button><button disabled={busy||!approved.length} className="rounded border border-accentBorder bg-accentBg px-3 py-2 text-xs text-accent" onClick={()=>void review(approved)}>Publicar {approved.length} de {current.changes.length}</button></div>}</section>}{error&&<p role="alert" className="text-xs text-danger">{error}</p>}</div></details>
}
