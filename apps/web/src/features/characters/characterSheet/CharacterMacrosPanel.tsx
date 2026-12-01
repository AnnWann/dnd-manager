import { useState } from "react"
import { Button } from "../../../components/ui/Button"
import { Input } from "../../../components/ui/Input"
import { Textarea } from "../../../components/ui/Textarea"
import { Select } from "../../../components/ui/Select"
import { requestManualDiceRoll } from "../../../lib/diceRoller"
import { parseManualDiceExpression } from "../../../shared/session-runtime/manualDiceExpression"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import { isCharacterMacro, normalizeCharacterMacros, type CharacterMacro } from "../../../models/characters/characterMacros"
import { useCharacterWorkspace } from "../workspace/CharacterWorkspaceContext"
type Props={character:CharacterTemplate;updateCharacter:(id:string,updater:(current:CharacterTemplate)=>CharacterTemplate)=>void;favoritesOnly?:boolean}
const attributes=["str","dex","con","int","wis","cha"] as const
function fresh():CharacterMacro{return {id:crypto.randomUUID(),name:"",description:"",favorite:false,rolls:[{label:"Rolagem",expression:"1d20"}]}}
function resolve(expression:string,character:CharacterTemplate,params:Record<string,string>,mode:string,critical:boolean){
 let value=expression.replace(/\?\{([\w-]+)(?:\|[^{}]*)?\}/g,(_,name:string)=>params[name]??"").replace(/@proficiency\b/g,String(character.getProficiencyBonus())).replace(/@(str|dex|con|int|wis|cha)\.mod\b/g,(_,attr:typeof attributes[number])=>String(character.getEffectiveAttributeModifier(attr))).replace(/\+\s*-/g,"-").replace(/-\s*-/g,"+")
 if(mode!=="normal"&&!/\b[ad]-/.test(value))value=value.replace(/(^|\+)\s*1d20\b/i,(_,prefix:string)=>prefix+(mode==="advantage"?"a-":"d-")+"1d20")
 const parsed=parseManualDiceExpression(value)
 if(!parsed.ok)return parsed
 if(critical){const {terms,modifier}=parsed.value;return parseManualDiceExpression(terms.map(t=>(t.mode==="advantage"?"a-":t.mode==="disadvantage"?"d-":"")+(t.sides===20?t.quantity:t.quantity*2)+"d"+t.sides).join("+")+(modifier<0?String(modifier):"+"+modifier))}
 return parsed
}
function parameters(macro:CharacterMacro){const result=new Map<string,string[]>();for(const row of macro.rolls)for(const match of row.expression.matchAll(/\?\{([\w-]+)(?:\|([^{}]*))?\}/g)){if(!result.has(match[1]))result.set(match[1],(match[2]??"").split("|").filter(Boolean))}return result}
export function CharacterMacrosPanel({character,updateCharacter,favoritesOnly=false}:Props){
 const workspace=useCharacterWorkspace()
 const canEdit=workspace.mode!=="user"||workspace.isEditing===true
 const macros=normalizeCharacterMacros(character.get("profile").macros)
 const [draft,setDraft]=useState<CharacterMacro|null>(null)
 const [running,setRunning]=useState<CharacterMacro|null>(null)
 const [params,setParams]=useState<Record<string,string>>({})
 const [mode,setMode]=useState("normal")
 const [critical,setCritical]=useState(false)
 const [error,setError]=useState("")
 const [textMode,setTextMode]=useState(false)
 const [json,setJson]=useState("")
 const [importOpen,setImportOpen]=useState(false)
 const [scope,setScope]=useState<"character"|"personal">("character")
 const storageKey="dnd-manager:personal-macros"
 const [personal,setPersonal]=useState<CharacterMacro[]>(()=>{try{return normalizeCharacterMacros(JSON.parse(localStorage.getItem(storageKey)??"[]"))}catch{return []}})
 const list=scope==="personal"?personal:macros
 function persist(updater:(current:CharacterMacro[])=>CharacterMacro[]){
  if(scope==="personal"){const next=updater(personal);setPersonal(next);try{localStorage.setItem(storageKey,JSON.stringify(next))}catch{setError("Não foi possível persistir as macros locais.")}return}
  if(!canEdit)return
  updateCharacter(character.get("id"),current=>current.withProfile("macros",updater(normalizeCharacterMacros(current.get("profile").macros))))
 }
 function edit(macro:CharacterMacro){setDraft(structuredClone(macro));setTextMode(false);setError("")}
 function save(){if(!draft||!isCharacterMacro(draft)){setError("Preencha o nome e todas as expressões (até 10 rolagens).");return}if(list.length>=100&&!list.some(m=>m.id===draft.id)){setError("Limite de 100 macros.");return}persist(current=>current.some(m=>m.id===draft.id)?current.map(m=>m.id===draft.id?draft:m):[...current,draft]);setDraft(null);setError("")}
 function start(macro:CharacterMacro){setRunning(macro);setParams(Object.fromEntries([...parameters(macro)].map(([name,options])=>[name,options[0]??"1"])));setMode("normal");setCritical(false);setError("")}
 function roll(){if(!running)return;const results=running.rolls.map(row=>resolve(row.expression,character,params,mode,critical));for(const result of results){if(!result.ok){setError(result.message);return}}results.forEach((result,i)=>{if(result.ok)requestManualDiceRoll({characterId:character.get("id"),label:running.name+" · "+(running.rolls[i].label||"Rolagem"),expression:result.value.expression})});setRunning(null)}
 const displayed=favoritesOnly?macros.filter(m=>m.favorite):list
 if(favoritesOnly&&!displayed.length&&!running)return null
 return <section className="grid min-w-0 gap-2 rounded-lg border border-border bg-bg p-2"><header className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-textH">{favoritesOnly?"Macros favoritas":"Macros personalizadas"}</h3>{!favoritesOnly&&<div className="flex flex-wrap gap-1"><Select aria-label="Biblioteca" value={scope} onChange={e=>{setScope(e.target.value as typeof scope);setDraft(null);setError("")}}><option value="character">Personagem</option><option value="personal">Pessoal (navegador)</option></Select>{(canEdit||scope==="personal")&&<><Button size="sm" onClick={()=>edit(fresh())}>+ Criar macro</Button><Button size="sm" variant="secondary" onClick={()=>setImportOpen(v=>!v)}>Importar JSON</Button></>}</div>}</header>
 {!favoritesOnly&&<p className="text-xs text-textMuted">Rolagens manuais; não gastam recursos nem aplicam efeitos automaticamente.</p>}
 {importOpen&&<div className="grid gap-1"><Textarea value={json} onChange={e=>setJson(e.target.value)} placeholder="JSON de uma macro"/><Button size="sm" onClick={()=>{try{const value=JSON.parse(json);if(!isCharacterMacro(value))throw Error("Macro inválida.");edit({...value,id:crypto.randomUUID()});setImportOpen(false)}catch(e){setError(e instanceof Error?e.message:"JSON inválido.")}}}>Importar para edição</Button></div>}
 <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-2">{displayed.map(m=><article key={m.id} className="grid gap-1 rounded-lg border border-border bg-bg-subtle p-2"><div className="flex items-center justify-between gap-1"><strong className="break-words text-sm text-textH">{m.name}</strong>{!favoritesOnly&&(canEdit||scope==="personal")&&<button type="button" aria-label="Favoritar macro" aria-pressed={m.favorite} onClick={()=>persist(current=>current.map(v=>v.id===m.id?{...v,favorite:!v.favorite}:v))}>{m.favorite?"★":"☆"}</button>}</div>{m.description&&<p className="whitespace-pre-wrap text-xs text-textMuted">{m.description}</p>}{m.rolls.map((r,i)=><div key={i} className="break-all text-xs text-textMuted">{r.label}: {r.expression}</div>)}<div className="flex flex-wrap gap-1"><Button size="sm" variant="primary" onClick={()=>start(m)}>Rolar</Button>{!favoritesOnly&&(canEdit||scope==="personal")&&<><Button size="sm" variant="secondary" onClick={()=>edit(m)}>Editar</Button><Button size="sm" variant="secondary" onClick={()=>edit({...m,id:crypto.randomUUID(),name:m.name+" (cópia)"})}>Duplicar</Button><Button size="sm" variant="secondary" onClick={()=>{void navigator.clipboard.writeText(JSON.stringify(m,null,2)).catch(()=>setError("Não foi possível copiar."))}}>JSON</Button><Button size="sm" variant="danger" onClick={()=>{if(window.confirm("Remover esta macro?"))persist(current=>current.filter(v=>v.id!==m.id))}}>Excluir</Button></>}</div></article>)}</div>
 {!displayed.length&&!favoritesOnly&&<p className="text-xs text-textMuted">Nenhuma macro cadastrada.</p>}
 {draft&&<div className="grid gap-2 rounded-lg border border-accentBorder p-2"><Input aria-label="Nome" placeholder="Nome da macro" maxLength={100} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/><Textarea aria-label="Descrição" placeholder="Descrição opcional" maxLength={2000} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/><div className="flex gap-2"><Button size="sm" variant="secondary" onClick={()=>setTextMode(false)}>Visual</Button><Button size="sm" variant="secondary" onClick={()=>setTextMode(true)}>Expressões</Button></div>{textMode?<Textarea aria-label="Expressões" rows={6} value={draft.rolls.map(r=>r.label+": "+r.expression).join("\n")} onChange={e=>setDraft({...draft,rolls:e.target.value.split("\n").slice(0,10).map(line=>{const index=line.indexOf(":");return {label:index<0?"Rolagem":line.slice(0,index).trim(),expression:index<0?line:line.slice(index+1).trim()}})})}/>:draft.rolls.map((row,index)=><div key={index} className="grid gap-1 sm:grid-cols-[1fr_1fr_auto]"><Input aria-label="Rótulo" maxLength={100} value={row.label} onChange={e=>setDraft({...draft,rolls:draft.rolls.map((r,i)=>i===index?{...r,label:e.target.value}:r)})}/><Input aria-label="Expressão" maxLength={160} value={row.expression} onChange={e=>setDraft({...draft,rolls:draft.rolls.map((r,i)=>i===index?{...r,expression:e.target.value}:r)})}/><Button size="sm" variant="secondary" disabled={draft.rolls.length===1} onClick={()=>setDraft({...draft,rolls:draft.rolls.filter((_,i)=>i!==index)})}>Remover</Button></div>)}<Button size="sm" variant="secondary" disabled={draft.rolls.length>=10} onClick={()=>setDraft({...draft,rolls:[...draft.rolls,{label:"Dano",expression:"1d6"}]})}>+ Rolagem</Button><p className="text-xs text-textMuted">Ex.: 1d20 + @dex.mod + @proficiency · a-1d20 · ?&#123;nivel|1|2|3&#125;d8</p><label className="flex gap-2 text-xs"><input type="checkbox" checked={draft.favorite} onChange={e=>setDraft({...draft,favorite:e.target.checked})}/> Favorita</label><div className="flex justify-end gap-1"><Button size="sm" variant="secondary" onClick={()=>setDraft(null)}>Cancelar</Button><Button size="sm" variant="primary" onClick={save}>Salvar macro</Button></div></div>}
 {running&&<div className="grid gap-2 rounded-lg border border-accentBorder p-2"><strong>{running.name}</strong>{[...parameters(running)].map(([name,options])=><label key={name} className="grid gap-1 text-xs">{name}{options.length?<Select value={params[name]} onChange={e=>setParams({...params,[name]:e.target.value})}>{options.map(option=><option key={option}>{option}</option>)}</Select>:<Input type="number" value={params[name]} onChange={e=>setParams({...params,[name]:e.target.value})}/>}</label>)}<Select value={mode} onChange={e=>setMode(e.target.value)}><option value="normal">Normal</option><option value="advantage">Vantagem (1d20)</option><option value="disadvantage">Desvantagem (1d20)</option></Select><label className="flex gap-2 text-xs"><input type="checkbox" checked={critical} onChange={e=>setCritical(e.target.checked)}/> Dobrar dados que não sejam d20 (crítico manual)</label>{running.rolls.map((r,i)=>{const result=resolve(r.expression,character,params,mode,critical);return <p key={i} className="break-all text-xs text-textMuted">{r.label}: {result.ok?result.value.expression:result.message}</p>})}<div className="flex justify-end gap-1"><Button size="sm" variant="secondary" onClick={()=>setRunning(null)}>Cancelar</Button><Button size="sm" variant="primary" onClick={roll}>Executar rolagens</Button></div></div>}
 {error&&<p role="alert" className="text-xs text-danger">{error}</p>}</section>
}
