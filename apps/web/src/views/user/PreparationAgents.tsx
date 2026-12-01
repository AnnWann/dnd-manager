import {useState} from "react"
import {apiClient} from "../../api/api-client"
type Agent={id:string;name:string;writeEnabled:boolean;expiresAt:string;revokedAt?:string|null}
export function PreparationAgents({campaignId}:{campaignId:string}){
 const base="/campaigns/"+encodeURIComponent(campaignId)+"/preparation"
 const [agents,setAgents]=useState<Agent[]>([])
 const [name,setName]=useState("")
 const [write,setWrite]=useState(false)
 const [token,setToken]=useState("")
 const [error,setError]=useState("")
 const [busy,setBusy]=useState(false)
 async function load(){try{setAgents((await apiClient.get<{agents:Agent[]}>(base+"/agents")).data.agents)}catch{setError("Não foi possível consultar integrações.")}}
 async function create(){setBusy(true);setError("");try{const result=await apiClient.post<{agent:Agent;token:string}>(base+"/agents",{name,writeEnabled:write});setToken(result.data.token);setName("");await load()}catch{setError("Não foi possível criar a integração.")}finally{setBusy(false)}}
 async function revoke(id:string){setBusy(true);try{await apiClient.delete(base+"/agents",{data:{id}});setToken("");await load()}catch{setError("Não foi possível revogar.")}finally{setBusy(false)}}
 return <details className="rounded-lg border border-border p-3" onToggle={event=>{if(event.currentTarget.open)void load();else setToken("")}}><summary className="cursor-pointer font-semibold text-sm">Integrações de agentes · MCP experimental</summary><div className="mt-3 grid gap-2"><p className="text-xs text-textMuted">Credenciais válidas por 30 dias, restritas a esta campanha. Clientes MCP com Bearer personalizado podem acessar o endpoint; OAuth ainda não disponível.</p><code className="break-all text-xs">{window.location.origin+"/api"+base+"/mcp"}</code><input className="input-base" placeholder="Nome da integração" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/><label className="flex gap-2 text-xs"><input type="checkbox" checked={write} onChange={e=>setWrite(e.target.checked)}/> Permitir enviar propostas de criação e atualização (revisão obrigatória)</label><button disabled={busy||!name.trim()} className="rounded border border-border p-2 text-sm" onClick={()=>void create()}>Criar credencial</button>{token&&<div className="grid gap-2 rounded border border-border p-2"><p className="text-xs">Copie agora. O segredo não será exibido novamente.</p><code className="break-all text-xs">{token}</code><button className="text-sm text-accent" onClick={()=>void navigator.clipboard.writeText(token).catch(()=>setError("Falha ao copiar."))}>Copiar credencial</button><button className="text-xs" onClick={()=>setToken("")}>Ocultar</button></div>}{agents.map(agent=><div key={agent.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 text-xs"><span>{agent.name} · {agent.revokedAt?"Revogada":new Date(agent.expiresAt)<=new Date()?"Expirada":agent.writeEnabled?"Leitura e propostas":"Somente leitura"}</span>{!agent.revokedAt&&<button disabled={busy} className="text-danger" onClick={()=>void revoke(agent.id)}>Revogar</button>}</div>)}{error&&<p role="alert" className="text-xs text-danger">{error}</p>}</div></details>
}
