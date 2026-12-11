import { useEffect, useRef, useState } from "react"
import { ImagePlus, Trash2, UserRound, Pencil, BookOpen, Users, IdCard } from "lucide-react"
import { Button } from "../../../components/ui/Button"
import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import { Textarea } from "../../../components/ui/Textarea"
import { MarkdownText } from "../../../components/ui/MarkdownText"
import { formatCharacterClassSummary } from "../../../lib/characterClassSummary"
import { formatRaceName } from "../../../lib/raceNames"
import { getCharacterBackground } from "../../../models/characters/characterBackgroundStorage"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import type { CharacterAlignment, CharacterProfile, CharacterRelationship } from "../../../models/characters/characterProfile"
import { CharacterRelationships } from "./CharacterRelationships"
import { useCharacterWorkspace } from "../workspace/CharacterWorkspaceContext"

type Props = {character:CharacterTemplate;updateCharacter:(id:string,updater:(current:CharacterTemplate)=>CharacterTemplate)=>void}

const ALIGNMENT_OPTIONS: Array<{
  value: CharacterAlignment
  label: string
}> = [
  { value: "lawful-good", label: "Leal e Bom" },
  { value: "neutral-good", label: "Neutro e Bom" },
  { value: "chaotic-good", label: "Caótico e Bom" },
  { value: "lawful-neutral", label: "Leal e Neutro" },
  { value: "true-neutral", label: "Neutro" },
  { value: "chaotic-neutral", label: "Caótico e Neutro" },
  { value: "lawful-evil", label: "Leal e Mau" },
  { value: "neutral-evil", label: "Neutro e Mau" },
  { value: "chaotic-evil", label: "Caótico e Mau" },
  { value: "unaligned", label: "Sem alinhamento" },
]


const PHYSICAL_FIELDS = [["age","Idade","Ex.: 160 anos"],["height","Altura","Ex.: 1,60 m"],["weight","Peso","Ex.: 50 kg"],["eyes","Olhos","Ex.: verdes"],["hair","Cabelo","Ex.: preto, longo"],["skin","Pele","Ex.: bronzeada"],["gender","Gênero","Opcional"],["distinguishingMarks","Marcas distintivas","Ex.: cicatriz, tatuagem"]] as const

type Draft = Pick<CharacterProfile,typeof PHYSICAL_FIELDS[number][0]|"traits"|"physicalAppearance"|"history"|"alignment"|"imageUrl"|"relationships">
function snapshot(profile:CharacterProfile):Draft {
 return {age:profile.age,height:profile.height,weight:profile.weight,eyes:profile.eyes,hair:profile.hair,skin:profile.skin,gender:profile.gender,distinguishingMarks:profile.distinguishingMarks,traits:profile.traits,physicalAppearance:profile.physicalAppearance,history:profile.history,alignment:profile.alignment,imageUrl:profile.imageUrl,relationships:profile.relationships.map(entry=>({...entry}))}
}
export function CharacterProfileTab(props:Props){return <ProfileEditor key={props.character.get("id")} {...props}/>}
function ProfileEditor({character,updateCharacter}:Props){
 const workspace=useCharacterWorkspace()
 const canEdit=workspace.mode!=="user"||workspace.isEditing===true
 const profile=character.get("profile")
 const [draft,setDraft]=useState<Draft>(()=>snapshot(profile))
 const [baseline,setBaseline]=useState<Draft>(()=>snapshot(profile))
 const [editing,setEditing]=useState(false)
 const [uploading,setUploading]=useState(false)
 const [uploadError,setUploadError]=useState("")
 const imageInput=useRef<HTMLInputElement>(null)
 const uploadGeneration=useRef(0)
 const dirty=JSON.stringify(draft)!==JSON.stringify(baseline)
 useEffect(()=>{if(!editing){const next=snapshot(profile);setDraft(next);setBaseline(next)}},[profile,editing])
 const shown=editing?draft:profile
 const race=character.get("sheet").race
 const raceName=[race.customName||formatRaceName(race.race),race.subrace].filter(Boolean).join(" · ")
 const background=getCharacterBackground(character)
 const alignment=ALIGNMENT_OPTIONS.find(option=>option.value===shown.alignment)?.label??"Não definido"
 function patch<K extends keyof Draft>(key:K,value:Draft[K]){setDraft(current=>({...current,[key]:value}))}
 function begin(){const next=snapshot(profile);setBaseline(next);setDraft(next);setEditing(true);setUploadError("")}
 function cancel(){uploadGeneration.current++;setUploading(false);setEditing(false);setUploadError("")}
 function save(){
  if(!canEdit||uploading)return
  // Commit changed keys together; preserve unrelated profile fields (including background).
  const changes:Partial<Draft>={}
  for(const key of Object.keys(draft) as (keyof Draft)[]){
    if(JSON.stringify(draft[key])!==JSON.stringify(baseline[key]))Object.assign(changes,{[key]:draft[key]})
  }
  if(Object.keys(changes).length)updateCharacter(character.get("id"),current=>current.withPatch({profile:{...current.get("profile"),...changes}}))
  setEditing(false)
 }
 function updateRelationship(id:string,patch:Partial<CharacterRelationship>){setDraft(current=>({...current,relationships:current.relationships.map(entry=>entry.id===id?{...entry,...patch}:entry)}))}
 async function uploadImage(file?:File){
   if(!file||!canEdit||!editing)return
   if(!file.type.startsWith("image/")){setUploadError("Selecione uma imagem.");return}
   const generation=++uploadGeneration.current
   setUploading(true);setUploadError("")
   try{
     const response=await fetch(`/api/images/upload?filename=${encodeURIComponent(file.name)}`,{method:"POST",headers:{"content-type":file.type},body:file})
     if(!response.ok){const error=await response.json().catch(()=>null);throw new Error(error?.error??"Falha ao enviar imagem.")}
     const result=await response.json() as {url:string}
     if(generation===uploadGeneration.current)patch("imageUrl",result.url)
   }catch(error){if(generation===uploadGeneration.current)setUploadError(error instanceof Error?error.message:"Falha ao enviar imagem.")}
   finally{if(generation===uploadGeneration.current)setUploading(false)}
 }
 return <div className="grid min-w-0 gap-3">
   <section className="overflow-hidden rounded-xl border border-border bg-bg shadow-theme-sm">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-bg-subtle px-3 py-2"><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-textMuted"><IdCard className="h-4 w-4 text-accent"/> Identidade do personagem</div>{canEdit&&!editing&&<Button size="sm" variant="secondary" onClick={begin}><Pencil className="h-4 w-4"/> Editar perfil</Button>}{editing&&<div className="flex flex-wrap items-center gap-2"><span className="text-xs text-textMuted">{dirty?"Alterações locais":"Modo de edição"}</span><Button size="sm" variant="secondary" onClick={cancel}>Cancelar</Button><Button size="sm" variant="primary" disabled={!canEdit||uploading||!dirty} onClick={save}>Salvar perfil</Button></div>}</header>
    <div className="grid min-w-0 items-start gap-3 p-3 sm:grid-cols-[minmax(100px,180px)_minmax(0,1fr)]">
     <div className="grid gap-2"><div className="mx-auto flex aspect-[3/4] w-full max-w-[180px] items-center justify-center overflow-hidden rounded-lg border border-border bg-bg-subtle">{shown.imageUrl?<img src={shown.imageUrl} alt={`Retrato de ${character.get("name")}`} className="h-full w-full object-cover"/>:<UserRound className="h-12 w-12 text-textMuted"/>}</div>
      {editing&&<><input ref={imageInput} type="file" accept="image/*" hidden onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value="";void uploadImage(file)}}/><Button size="sm" variant="secondary" disabled={uploading} onClick={()=>imageInput.current?.click()}><ImagePlus className="h-4 w-4"/>{uploading?"Enviando…":"Alterar retrato"}</Button>{shown.imageUrl&&<Button size="sm" variant="secondary" disabled={uploading} onClick={()=>patch("imageUrl",undefined)}>Remover imagem</Button>}{uploadError&&<p role="alert" className="text-xs text-danger">{uploadError}</p>}</>}
     </div>
     <div className="grid min-w-0 gap-3"><div><div className="text-[10px] uppercase tracking-widest text-textMuted">Nome</div><h2 className="break-words text-xl font-bold text-textH">{character.get("name")||"Sem nome"}</h2><p className="mt-1 break-words text-sm text-accent">{formatCharacterClassSummary(character.get("sheet").classes)}</p></div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-x-4 gap-y-3 border-y border-border py-3">
        <IdentityField label="Raça / linhagem" value={raceName}/>
        <IdentityField label="Antecedente" value={background?.name??"Não definido"}/>
        <div className="min-w-0"><dt className="text-[10px] uppercase tracking-wide text-textMuted">Alinhamento</dt><dd className="mt-1 text-sm font-semibold text-textH">{editing?<Select aria-label="Alinhamento" value={draft.alignment??""} onChange={event=>patch("alignment",event.target.value?event.target.value as CharacterAlignment:undefined)}><option value="">Não definido</option>{ALIGNMENT_OPTIONS.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</Select>:alignment}</dd></div>
      </dl>
      <div className="grid gap-2"><h3 className="text-xs font-semibold uppercase tracking-wide text-textMuted">Características físicas</h3><dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-4 gap-y-2">{PHYSICAL_FIELDS.map(([key,label,placeholder])=>editing?<div key={key} className="min-w-0"><dt className="text-[10px] uppercase tracking-wide text-textMuted">{label}</dt><dd className="mt-1"><Input aria-label={label} maxLength={200} value={draft[key]??""} placeholder={placeholder} onChange={event=>patch(key,event.target.value||undefined)}/></dd></div>:<IdentityField key={key} label={label} value={shown[key]??"Não informado"}/>)}</dl></div>
      <NarrativeField label="Descrição física complementar" value={shown.physicalAppearance} editing={editing} onChange={value=>patch("physicalAppearance",value)} placeholder="Altura, olhos, cabelo, roupas, marcas…"/>
      <NarrativeField label="Traços de personalidade" value={shown.traits} editing={editing} onChange={value=>patch("traits",value)} placeholder="Como o personagem age, fala e pensa?"/>
     </div>
    </div>
   </section>
   <section className="rounded-xl border border-border bg-bg p-3 sm:p-4"><header className="mb-3 flex items-center gap-2 border-b border-border pb-2"><BookOpen className="h-4 w-4 text-accent"/><h2 className="font-semibold text-textH">História</h2></header><NarrativeField label="História do personagem" value={shown.history} editing={editing} onChange={value=>patch("history",value)} placeholder="Origem, eventos, conflitos e objetivos…" long hideLabel/></section>
   <section className="min-w-0 rounded-xl border border-border bg-bg p-3 sm:p-4">
     <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
       <div className="flex items-center gap-2">
         <Users className="h-4 w-4 text-accent"/>
         <h2 className="font-semibold text-textH">Relações</h2>
         <span className="text-xs text-textMuted">{shown.relationships.length}</span>
       </div>
       {editing && <Button size="sm" variant="secondary" onClick={() => setDraft(current => ({
         ...current, relationships: [...current.relationships, { id: crypto.randomUUID(), name: "", relation: "", description: "" }],
       }))}>+ Adicionar relação</Button>}
     </header>
     {!shown.relationships.length ? (
       <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-textMuted">Nenhuma relação cadastrada.</p>
     ) : !editing ? (
       <CharacterRelationships relationships={shown.relationships} />
     ) : (
       <div className="grid min-w-0 items-start gap-3">
         {shown.relationships.map(entry => (
           <article key={entry.id} className="grid min-w-0 content-start gap-3 rounded-lg border border-border bg-bg-subtle p-3 sm:p-4">
             <div className="flex min-w-0 items-end gap-2">
               <label className="grid min-w-0 flex-1 gap-1 text-xs text-textMuted">
                 Nome
                 <Input value={entry.name} onChange={event => updateRelationship(entry.id, { name: event.target.value })}/>
               </label>
               <button type="button" aria-label="Remover relação" className="rounded p-2 text-danger"
                 onClick={() => setDraft(current => ({ ...current, relationships: current.relationships.filter(value => value.id !== entry.id) }))}>
                 <Trash2 className="h-4 w-4"/>
               </button>
             </div>
             <label className="grid gap-1 text-xs text-textMuted">
               Vínculo
               <Input value={entry.relation} onChange={event => updateRelationship(entry.id, { relation: event.target.value })}/>
             </label>
             <NarrativeField label="Descrição" value={entry.description ?? ""} editing
               onChange={value => updateRelationship(entry.id, { description: value })}
               placeholder="Como essa pessoa se conecta ao personagem?"/>
           </article>
         ))}
       </div>
     )}
   </section>
   {editing&&<div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 rounded-lg border border-border bg-bg-elevated p-2"><span className="mr-auto text-xs text-textMuted">{dirty?"Alterações locais não salvas":"Nenhuma alteração"}</span><Button size="sm" variant="secondary" onClick={cancel}>Cancelar</Button><Button size="sm" variant="primary" disabled={!canEdit||uploading||!dirty} onClick={save}>Salvar perfil</Button></div>}
 </div>
}
function IdentityField({label,value}:{label:string;value:string}){return <div className="min-w-0"><dt className="text-[10px] uppercase tracking-wide text-textMuted">{label}</dt><dd className="mt-1 break-words text-sm font-semibold text-textH">{value||"Não definido"}</dd></div>}
function NarrativeField({label,value,editing,onChange,placeholder,long=false,hideLabel=false}:{label:string;value:string;editing:boolean;onChange:(value:string)=>void;placeholder:string;long?:boolean;hideLabel?:boolean}){
 const [preview,setPreview]=useState(false)
 return <div className="grid min-w-0 gap-2">{(!hideLabel||editing)&&<div className="flex flex-wrap items-center justify-between gap-1"><h3 className="text-xs font-semibold text-textH">{label}</h3>{editing&&<button type="button" className="text-xs text-accent" onClick={()=>setPreview(v=>!v)}>{preview?"Editar Markdown":"Prévia Markdown"}</button>}</div>}{editing&&!preview?<><Textarea aria-label={label} className={long?"min-h-64 font-mono":"min-h-24"} value={value} onChange={event=>onChange(event.target.value)} placeholder={placeholder}/><p className="text-[10px] text-textMuted">Markdown: # título · **negrito** · *itálico* · - lista · &gt; citação</p></>:<MarkdownText text={value} emptyFallback="Não informado." className="text-sm leading-relaxed text-text"/>}</div>
}
