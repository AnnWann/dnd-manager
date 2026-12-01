import { layoutNodes, moveLayoutNode } from "./layoutOrdering"
import type { DragEvent, HTMLAttributes } from "react"
import { CustomResourceIndicator } from "./CustomResourceIndicator"
import { EntityVisual } from "../../../../../packages/game-ui/src/GameEntityCard"
import { CustomSystemLayout } from "./CustomSystemLayout"
import type { CustomSystemLayoutGroup } from "../../models/customSystems/CustomSystemDefinition"
import { EntityAppearanceEditor } from "../../components/ui/EntityAppearanceEditor"
import { Select as SharedSelect } from "../../components/ui/Select"
import { useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GripVertical,
  Monitor,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react'
import { CustomSystemIcon } from './CustomSystemIcon'
import {
  isPresentationItemVisible,
  listCustomSystemPresentationItems,
  setCustomSystemPresentationItems,
} from '../../lib/customSystems'
import type { CustomFieldDefinition } from '../../models/customSystems/CustomFieldDefinition'
import type { Attribute } from '../../models/sheet/Attribute'
import type {
  CustomSystemDefinition,
  CustomSystemPresentationItem,
} from '../../models/customSystems/CustomSystemDefinition'

export function CustomSystemPreviewEditor({
  draft,
  setDraft,
}: {
  draft: CustomSystemDefinition
  setDraft: (definition: CustomSystemDefinition) => void
}) {
  const [device,setDevice] = useState<'desktop'|'mobile'|'owlbear'>('desktop')
  const [focus,setFocus] = useState('')
  const [dragKey,setDragKey] = useState('')
  const [editingCanvas,setEditingCanvas]=useState(true)
  const [role, setRole] = useState<'player' | 'master'>('player')
  const resolved = useMemo(() => listCustomSystemPresentationItems(draft), [draft])
  const visible = resolved.filter((item) => isPresentationItemVisible(item, role))

  function commit(items: CustomSystemPresentationItem[]) {
    setDraft(setCustomSystemPresentationItems(draft, items))
  }

  function toggleVisibility(index: number) {
    const next = resolved.map(({ kind, id, name, ...item }, current) => current !== index ? item : role === "master" ? { ...item, hiddenForMaster: !item.hiddenForMaster } : { ...item, hiddenForPlayer: !item.hiddenForPlayer })
    commit(next)
  }

  function patchItem(key: string, patch: Partial<CustomSystemPresentationItem>) {
    commit(resolved.map(({ kind, id, name, ...item }) => item.key === key ? { ...item, ...patch } : item))
  }
  const groups = draft.presentation?.groups ?? []
  function effectiveParent(id?:string):string|undefined{if(!id)return undefined;const seen=new Set<string>();let cursor:string|undefined=id;while(cursor){if(seen.has(cursor))return undefined;seen.add(cursor);const group=groups.find(entry=>entry.id===cursor);if(!group)return undefined;cursor=group.parentId}return id}
  function patchGroup(id: string, patch: Partial<CustomSystemLayoutGroup>) {
    setDraft({...draft,presentation:{...draft.presentation,items:resolved.map(({kind,id,name,...item})=>item),groups:groups.map(group=>group.id===id?{...group,...patch}:group)}})
  }
  function addGroup() {
    setDraft({...draft,presentation:{...draft.presentation,items:resolved.map(({kind,id,name,...item})=>item),groups:[...groups,{id:crypto.randomUUID(),title:"Novo agrupamento",layout:"row",border:true,narrowColumn:true}]}})
  }
  function removeGroup(id: string) {
    const parentId = groups.find(group=>group.id===id)?.parentId
    setDraft({...draft,presentation:{...draft.presentation,items:resolved.map(({kind,id: itemId,name,...item})=>item.groupId===id?{...item,groupId:parentId}:item),groups:groups.filter(group=>group.id!==id).map(group=>group.parentId===id?{...group,parentId}:group)}})
  }
  function validParents(id: string) {
    return groups.filter(group=>{let cursor: string|undefined=group.id;const seen=new Set<string>();while(cursor){if(cursor===id||seen.has(cursor))return false;seen.add(cursor);cursor=groups.find(candidate=>candidate.id===cursor)?.parentId}return true})
  }
  function relocate(key:string,parent?:string,before?:string){
    const result=moveLayoutNode(groups,resolved.map(({kind,id,name,...item})=>item),key,parent,before)
    if(result)setDraft({...draft,presentation:{...draft.presentation,...result}})
  }
  function reorder(key:string,direction:-1|1){
    const group=groups.find(g=>"group:"+g.id===key)
    const parent=effectiveParent(group?group.parentId:resolved.find(item=>item.key===key)?.groupId)
    const siblings=layoutNodes(groups,resolved,parent).map(node=>node.key)
    const index=siblings.indexOf(key),target=index+direction
    if(target<0||target>=siblings.length)return
    relocate(key,parent,direction===-1?siblings[target]:siblings[target+1])
  }
  function drop(event:DragEvent<HTMLElement>,target:string){
    event.preventDefault();event.stopPropagation()
    const key=event.dataTransfer.getData("text/plain")||dragKey
    if(!key||key===target)return
    const group=groups.find(g=>"group:"+g.id===target)
    const rect=event.currentTarget.getBoundingClientRect()
    const fraction=(event.clientY-rect.top)/Math.max(1,rect.height)
    if(group&&fraction>0.25&&fraction<0.75){relocate(key,group.id);setDragKey("");return}
    const parent=effectiveParent(group?group.parentId:resolved.find(item=>item.key===target)?.groupId)
    const siblings=layoutNodes(groups,resolved,parent).map(node=>node.key).filter(k=>k!==key)
    relocate(key,parent,fraction<0.5?target:siblings[siblings.indexOf(target)+1]);setDragKey("")
  }
  function dragProps(key:string):HTMLAttributes<HTMLElement>{return {draggable:true,onDragStart:event=>{event.stopPropagation();event.dataTransfer.setData("text/plain",key);event.dataTransfer.effectAllowed="move";setDragKey(key)},onDragEnd:()=>setDragKey(""),onDragOver:event=>{event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect="move"},onDrop:event=>drop(event,key)}}
  function reset() {
    if (!window.confirm('Restaurar a ordem padrão e tornar todos os itens visíveis para jogador e mestre?')) return
    setDraft({ ...draft, presentation: undefined })
  }

  function renderTree(parent?:string):import("react").ReactNode{return <div className="grid min-w-0 gap-1">{layoutNodes(groups,resolved,parent).map(node=>node.kind==="group"?(()=>{const group=node.group;return <section key={group.id} {...dragProps("group:"+group.id)} style={{marginLeft:parent?4:0}} className="rounded-lg border border-accentBorder bg-bg-subtle p-2"><button type="button" onClick={()=>setFocus(focus===`group:${group.id}`?"":`group:${group.id}`)} className="w-full break-words text-left text-sm font-semibold text-textH">{group.title} · {group.layout}</button><div className="flex gap-1"><button type="button" onClick={()=>reorder("group:"+group.id,-1)} aria-label="Subir agrupamento">↑</button><button type="button" onClick={()=>reorder("group:"+group.id,1)} aria-label="Descer agrupamento">↓</button></div>{focus===`group:${group.id}` && <div className="mt-2 grid gap-2 text-xs text-textMuted">
              <label>Título<input className="w-full rounded border border-border bg-bg p-1.5" value={group.title} onChange={event=>patchGroup(group.id,{title:event.target.value})}/></label>
              <label>Descrição<textarea className="w-full rounded border border-border bg-bg p-1.5" value={group.description ?? ""} onChange={event=>patchGroup(group.id,{description:event.target.value})}/></label>
              <label>Agrupamento pai<SharedSelect value={group.parentId ?? ""} onChange={event=>patchGroup(group.id,{parentId:event.target.value || undefined})}><option value="">Raiz</option>{validParents(group.id).map(parent=><option key={parent.id} value={parent.id}>{parent.title}</option>)}</SharedSelect></label>
              <label>Largura do agrupamento<SharedSelect value={group.width ?? "full"} onChange={event=>patchGroup(group.id,{width:event.target.value as CustomSystemLayoutGroup["width"]})}><option value="full">Completa (100%)</option><option value="half">Metade (50%)</option><option value="third">Um terço (33%)</option><option value="twoThirds">Dois terços (67%)</option><option value="auto">Automática</option></SharedSelect></label>
              <label>Largura personalizada (%)<input type="number" min={10} max={100} className="input-base w-full" value={group.widthPercent??""} placeholder="Usar padrão" onChange={event=>patchGroup(group.id,{widthPercent:event.target.value?Math.max(10,Math.min(100,Number(event.target.value))):undefined})}/></label>
              <label>Disposição<SharedSelect value={group.layout} onChange={event=>patchGroup(group.id,{layout:event.target.value as CustomSystemLayoutGroup["layout"]})}><option value="row">Linha</option><option value="column">Coluna</option><option value="grid">Grade fixa</option><option value="auto">Grade automática</option></SharedSelect></label>
              {group.layout==="grid" && <label>Colunas<input type="number" min={1} max={6} className="w-full rounded border border-border bg-bg p-1.5" value={group.columns ?? 3} onChange={event=>patchGroup(group.id,{columns:Math.min(6,Math.max(1,Number(event.target.value)||1))})}/></label>}
              <label>Espaçamento<SharedSelect value={group.gap ?? "normal"} onChange={event=>patchGroup(group.id,{gap:event.target.value as CustomSystemLayoutGroup["gap"]})}>{["none","compact","normal","wide"].map(value=><option key={value} value={value}>{({none:"Nenhum",compact:"Compacto",normal:"Normal",wide:"Amplo"})[value as "none"|"compact"|"normal"|"wide"]}</option>)}</SharedSelect></label>
              <label>Alinhamento<SharedSelect value={group.align ?? "stretch"} onChange={event=>patchGroup(group.id,{align:event.target.value as CustomSystemLayoutGroup["align"]})}><option value="stretch">Esticar</option><option value="start">Início</option><option value="center">Centro</option><option value="end">Fim</option></SharedSelect></label>
              <label>Distribuição<SharedSelect value={group.justify ?? "start"} onChange={event=>patchGroup(group.id,{justify:event.target.value as CustomSystemLayoutGroup["justify"]})}><option value="start">Início</option><option value="center">Centro</option><option value="end">Fim</option><option value="between">Distribuída</option></SharedSelect></label>
              {([{key:"showTitle",label:"Exibir título",default:true},{key:"border",label:"Borda",default:true},{key:"background",label:"Fundo destacado",default:false},{key:"collapsible",label:"Recolhível",default:false},{key:"initiallyCollapsed",label:"Inicialmente recolhido",default:false},{key:"narrowColumn",label:"Coluna em painel estreito",default:true},{key:"hiddenForPlayer",label:"Ocultar do jogador",default:false},{key:"hiddenForMaster",label:"Ocultar do mestre",default:false}] as const).map(option=><label key={option.key} className="flex items-center gap-2"><input type="checkbox" checked={group[option.key] ?? option.default} onChange={event=>patchGroup(group.id,{[option.key]:event.target.checked})}/>{option.label}</label>)}
              <EntityAppearanceEditor value={group.appearance} onChange={appearance=>patchGroup(group.id,{appearance})} fallback="sparkles"/>
              <div className="flex gap-1"><button type="button" onClick={()=>removeGroup(group.id)} className="ml-auto text-danger">Desagrupar</button></div>
            </div>}{renderTree(group.id)}</section>})():(()=>{const item=node.item;const index=resolved.findIndex(entry=>entry.key===item.key)
              const itemVisible = isPresentationItemVisible(item, role)
              return (
                <article key={item.key} {...dragProps(item.key)} style={{marginLeft:parent?4:0}} className={`flex flex-wrap items-center gap-2 rounded-lg border p-2 ${itemVisible ? 'border-border' : 'border-dashed border-border opacity-60'}`}>
                  <GripVertical className="h-4 w-4 shrink-0 text-text" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={()=>setFocus(focus===item.key?"":item.key)} className="w-full break-words text-left text-sm font-medium text-textH">{item.name}</button>
                    <div className="mt-0.5 text-[11px] text-text">{kindLabel(item.kind)}</div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <IconButton label="Mover para cima" onClick={() => reorder(item.key, -1)}><ChevronUp className="h-4 w-4" /></IconButton>
                    <IconButton label="Mover para baixo" onClick={() => reorder(item.key, 1)}><ChevronDown className="h-4 w-4" /></IconButton>
                    <IconButton label={itemVisible ? `Esconder para ${roleLabel(role)}` : `Mostrar para ${roleLabel(role)}`} onClick={() => toggleVisibility(index)}>
                      {itemVisible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    </IconButton>
                  </div>
                  {focus===item.key && groups.length > 0 && <label className="w-full text-xs text-textMuted">Agrupamento<SharedSelect value={item.groupId ?? ""} onChange={event=>patchItem(item.key,{groupId:event.target.value || undefined})}><option value="">Sem agrupamento</option>{groups.map(group=><option key={group.id} value={group.id}>{group.title}</option>)}</SharedSelect></label>}
                  {focus===item.key && item.kind !== "ability" && <details open className="w-full text-xs text-textMuted"><summary className="cursor-pointer">Apresentação</summary><div className="mt-2 grid gap-2"><label>Largura<SharedSelect value={item.width ?? "compact"} onChange={event => patchItem(item.key, { width: event.target.value as CustomSystemPresentationItem["width"] })}><option value="compact">Compacta</option><option value="full">Completa</option></SharedSelect></label><label>Largura personalizada (%)<input type="number" min={10} max={100} className="input-base w-full" value={item.widthPercent??""} onChange={event=>patchItem(item.key,{widthPercent:event.target.value?Math.max(10,Math.min(100,Number(event.target.value))):undefined})}/></label>{item.kind === "resource" && <label>Indicador<SharedSelect value={item.visual ?? "auto"} onChange={event => patchItem(item.key, { visual: event.target.value as CustomSystemPresentationItem["visual"] })}><option value="auto">Automático</option><option value="number">Somente número</option><option value="progress">Barra</option><option value="charges">Cargas</option></SharedSelect></label>}<EntityAppearanceEditor value={item.appearance} onChange={appearance => patchItem(item.key, { appearance })} fallback={item.kind === "resource" ? "zap" : "sparkles"} />{item.kind === "resource" && <label className="flex items-center gap-2"><input type="checkbox" checked={draft.resources.find(resource => resource.id === item.id)?.showInActions === true} onChange={event => setDraft({ ...draft, resources: draft.resources.map(resource => resource.id === item.id ? { ...resource, showInActions: event.target.checked } : resource) })} /> Exibir em Recursos da ficha</label>}</div></details>}
                </article>
              )
            })())}</div>}
  return (
    <div className="grid gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-textH">Pré-visualização da ficha</h2>
          <p className="mt-1 text-sm text-text">
            Veja como o sistema será exibido e organize a experiência de jogador e mestre separadamente.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <RoleButton active={role === 'player'} onClick={() => setRole('player')} icon={<Monitor className="h-4 w-4" />}>Jogador</RoleButton>
          <RoleButton active={role === 'master'} onClick={() => setRole('master')} icon={<ShieldCheck className="h-4 w-4" />}>Mestre</RoleButton>
          <button type="button" onClick={reset} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-textH hover:bg-accentBg">
            <RotateCcw className="h-4 w-4" /> Restaurar
          </button>
        </div>
      </header>

      <div className="grid min-w-0 gap-3 xl:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="min-w-0 rounded-xl border border-border bg-bg p-3">
          <div className="mb-3">
            <div className="flex flex-wrap items-center justify-between gap-1"><h3 className="font-medium text-textH">Organização</h3><button type="button" onClick={addGroup} className="rounded-md border border-accentBorder px-2 py-1 text-xs text-accent">+ Agrupamento</button></div>
            <p className="mt-1 text-xs text-text">
              Arraste para cima ou para baixo de um elemento para ordenar; solte no centro de um grupo para inserir nele.
            </p>
          </div>
          <div className="grid gap-2">
            {renderTree()}
            {!resolved.length ? <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-text">Crie campos, recursos ou tipos de habilidade para montar a prévia.</div> : null}
          </div>
        </aside>

        <main className="min-w-0 overflow-hidden rounded-xl border border-border bg-[color:var(--social-bg)] p-3 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3 text-xs text-text">
            <span>Visualização de {roleLabel(role)}</span><SharedSelect value={device} onChange={event=>setDevice(event.target.value as typeof device)}><option value="desktop">Desktop</option><option value="mobile">Mobile · 375px</option><option value="owlbear">Owlbear · 320px</option></SharedSelect>
            <span>{visible.length} de {resolved.length} item(ns) visível(is)</span>
          </div>
          <section style={{maxWidth:device==="mobile"?375:device==="owlbear"?320:undefined}} className="mx-auto grid w-full min-w-0 gap-3 rounded-xl border border-border bg-bg p-3">
            <header className="flex items-start gap-3 border-b border-border pb-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accentBorder bg-accentBg text-accent">
                <CustomSystemIcon icon={draft.icon} className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="truncate text-lg font-semibold text-textH">{draft.name || 'Sistema personalizado'}</h3>
                <p className="mt-1 text-sm text-text">{draft.description || 'A descrição do sistema aparecerá aqui.'}</p>
                {role === 'master' ? <span className="mt-2 inline-flex rounded-full border border-accentBorder bg-accentBg px-2 py-0.5 text-[11px] text-textH">Visão do mestre</span> : null}
              </div>
            </header>

            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={editingCanvas} onChange={event=>setEditingCanvas(event.target.checked)}/> Editar diretamente na prévia</label><div className="min-w-0" onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();relocate(event.dataTransfer.getData("text/plain")||dragKey);setDragKey("")}}><CustomSystemLayout definition={draft} items={resolved} role={role} drag={editingCanvas?dragProps:undefined} render={item=><PreviewItem definition={draft} item={item} role={role}/>}/></div>
            {!visible.length ? <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-text">Todos os itens estão escondidos nesta visualização.</div> : null}
          </section>
        </main>
      </div>
    </div>
  )
}

function PreviewItem({
  definition,
  item,
  role,
}: {
  definition: CustomSystemDefinition
  item: ReturnType<typeof listCustomSystemPresentationItems>[number]
  role: 'player' | 'master'
}) {
  if (item.kind === 'resource') {
    const resource = definition.resources.find((entry) => entry.id === item.id)
    if (!resource) return null
    const maximum = resource.maximum ?? 10
    const current = Math.min(maximum, resource.initialValue ?? Math.ceil(maximum / 2))
    return <section className="min-w-0 rounded-lg border border-border bg-bg p-2">
      <div className="flex items-start justify-between gap-3">
        {item.appearance && <EntityVisual appearance={item.appearance} fallback="zap"/>}<div className="min-w-0 flex-1"><h4 className="break-words text-xs font-semibold text-textH">{resource.name}</h4>{resource.description ? <p className="mt-1 text-xs text-text">{resource.description}</p> : null}</div>
        {resource.editPermission === 'masterOnly' ? <MasterBadge /> : null}
      </div>
      <div className="mt-1.5 flex items-center gap-1"><button type="button" disabled className="h-9 w-9 rounded-lg border border-border text-textH">−</button><div className="min-w-0 flex-1 rounded-md border border-border px-1 py-1 text-center text-lg font-semibold tabular-nums text-textH">{current}</div><button type="button" disabled className="h-9 w-9 rounded-lg border border-border text-textH">+</button></div>
      <CustomResourceIndicator current={current} maximum={maximum} minimum={resource.minimum} presentation={item}/>
    </section>
  }

  if (item.kind === 'field') {
    const field = definition.fields.find((entry) => entry.id === item.id)
    if (!field) return null
    return <section className="min-w-0 rounded-lg border border-border bg-bg p-2">
      <div className="mb-2 flex items-center justify-between gap-2">{item.appearance && <EntityVisual appearance={item.appearance} fallback="sparkles"/>}<h4 className="min-w-0 flex-1 break-words text-xs font-medium text-textH">{field.name}</h4>{field.editPermission === 'masterOnly' ? <MasterBadge /> : null}</div>
      <MockField field={field} disabled={role === 'player' && field.editPermission === 'masterOnly'} />
      {field.description ? <p className="mt-2 text-xs text-text">{field.description}</p> : null}
    </section>
  }

  const ability = definition.abilityTypes.find((entry) => entry.id === item.id)
  if (!ability) return null
  const sample = ability.predefinedAbilities?.[0]
  const titleValue = sample?.values[ability.display.titleFieldId]
  const title = typeof titleValue === 'string' && titleValue.trim() ? titleValue : `Exemplo de ${ability.name}`
  return <section className="rounded-xl border border-border p-4">
    <div className="flex items-start justify-between gap-3"><div><h4 className="font-medium text-textH">{ability.name}</h4>{ability.description ? <p className="mt-1 text-xs text-text">{ability.description}</p> : null}</div><button type="button" disabled className="rounded-lg border border-border px-3 py-2 text-xs text-textH">Adicionar</button></div>
    <article className="mt-3 rounded-lg border border-border p-3"><div className="font-medium text-textH">{title}</div><div className="mt-1 text-xs text-text">{sample?.description || 'Descrição e informações da habilidade.'}</div>{ability.acquisition?.mode === 'learnedAndPrepared' || ability.acquisition?.mode === 'prepared' ? <div className="mt-3 flex gap-3 text-xs text-textH"><label className="inline-flex items-center gap-1.5"><input type="checkbox" checked readOnly /> Aprendida</label><label className="inline-flex items-center gap-1.5"><input type="checkbox" readOnly /> Preparada</label></div> : null}</article>
  </section>
}

function MockField({ field, disabled }: { field: CustomFieldDefinition; disabled: boolean }) {
  const className = 'w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-textH disabled:opacity-60'
  if (field.type === 'boolean') return <label className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-textH"><input type="checkbox" disabled={disabled} readOnly /> Não</label>
  if (field.type === 'select') return <SharedSelect className={className} disabled={disabled} defaultValue=""><option value="">Selecione</option>{field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</SharedSelect>
  if (field.type === 'attribute') {
    const allowed = field.allowedAttributes?.length
      ? new Set(field.allowedAttributes)
      : undefined
    const options: ReadonlyArray<readonly [Attribute, string]> = [
      ['str', 'Força'], ['dex', 'Destreza'], ['con', 'Constituição'],
      ['int', 'Inteligência'], ['wis', 'Sabedoria'], ['cha', 'Carisma'],
    ]
    return <SharedSelect className={className} disabled={disabled} defaultValue=""><option value="">Selecione</option>{options.filter(([attribute]) => !allowed || allowed.has(attribute)).map(([attribute, label]) => <option key={attribute} value={attribute}>{label}</option>)}</SharedSelect>
  }
  if (field.type === 'multiSelect') return <SharedSelect className={`${className} min-h-24`} multiple disabled={disabled}>{field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</SharedSelect>
  if (field.type === 'richText') return <textarea className={`${className} min-h-24`} disabled={disabled} placeholder={field.placeholder || 'Texto longo'} />
  if (field.type === 'formula') return <div className="break-words text-center text-lg font-semibold text-textH">—</div>
  if (field.type === 'number') return <input className={className} type="number" disabled={disabled} placeholder="0" />
  return <input className={className} disabled={disabled} placeholder={'placeholder' in field ? field.placeholder : field.name} />
}

function RoleButton({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${active ? 'border-accent bg-accentBg font-medium text-textH' : 'border-border text-text hover:bg-accentBg'}`}>{icon}{children}</button>
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" title={label} aria-label={label} disabled={disabled} onClick={onClick} className="rounded-md border border-border p-1.5 text-text hover:bg-accentBg disabled:opacity-30">{children}</button>
}

function MasterBadge() {
  return <span className="shrink-0 rounded-full border border-accentBorder bg-accentBg px-2 py-0.5 text-[10px] text-textH">Só mestre edita</span>
}

function kindLabel(kind: 'field' | 'resource' | 'ability') {
  if (kind === 'field') return 'Campo'
  if (kind === 'resource') return 'Recurso'
  return 'Tipo de habilidade'
}

function roleLabel(role: 'player' | 'master') {
  return role === 'master' ? 'mestre' : 'jogador'
}
