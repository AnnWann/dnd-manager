import { ResourcePresentationEditor } from "../features/customSystems/ResourcePresentationEditor"
import { EditorCatalogue, EditorSubtabs } from "../features/customSystems/EditorCatalogue"
import { PanelsEditor, AutomationsEditor, JsonEditor } from "../features/customSystems/AdvancedSystemEditors"
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { CustomSystemItemTypesEditor } from '../features/customSystems/CustomSystemItemTypesEditor'
import { ArrowLeft, Copy, Download, RotateCcw, Save, Trash2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { useCustomSystemsContext } from '../contexts/customSystemsContext'
import { useOptionalCreationEditor } from '../features/creation/CreationEditorProvider'
import { AdvancedSystemEditors } from '../features/customSystems/AdvancedSystemEditors'
import { CustomAbilityConfigurationEditor } from '../features/customSystems/CustomAbilityConfigurationEditor'
import { CustomAbilityLibraryEditor } from '../features/customSystems/CustomAbilityLibraryEditor'
import { CustomAbilityRollEditor } from '../features/customSystems/CustomAbilityRollEditor'
import { CustomResourceActionsEditor } from '../features/customSystems/CustomResourceActionsEditor'
import { CustomResourceBehaviorEditor } from '../features/customSystems/CustomResourceBehaviorEditor'
import {
  CustomSystemFieldsEditor,
  CustomSystemGeneralEditor,
  CustomSystemResourcesEditor,
  validateCustomSystemDefinition,
} from '../features/customSystems/CustomSystemCoreEditors'
import {
  CustomSystemIcon,
  CustomSystemIconPicker,
} from '../features/customSystems/CustomSystemIcon'
import { CustomSystemPlacementEditor } from '../features/customSystems/CustomSystemPlacementEditor'
import { CustomSystemPreviewEditor } from '../features/customSystems/CustomSystemPreviewEditor'
import { CustomSystemCollectionsEditor } from '../features/customSystems/CustomSystemCollectionsEditor'
import { CustomSystemRequirementsEditor } from '../features/customSystems/CustomSystemRequirementsEditor'
import { CustomSystemSheetIntegrationEditor } from '../features/customSystems/CustomSystemSheetIntegrationEditor'
import { sessionCustomSystemPath } from '../lib/campaignRoutes'
import { readLocalStorageJson, removeLocalStorage, writeLocalStorageJson } from '../lib/storage'
import type { CustomSystemDefinition } from '../models/customSystems/CustomSystemDefinition'

export type CustomSystemEditorTab = 'general' | 'fields' | 'resources' | 'abilities' | 'types' | 'collections' | 'sheet' | 'requirements' | 'library' | 'preview' | 'advanced' | 'placement' | 'panels' | 'automations' | 'json' | 'actions'

type LocalCustomSystemDraft = {
  schema: 'dndmm.custom-system-draft'
  version: 1
  systemId: string
  draft: CustomSystemDefinition
  baseDefinition: CustomSystemDefinition
  savedAt: number
}

const TABS: Array<{ id: CustomSystemEditorTab; label: string }> = [
  { id: 'general', label: 'Geral' },
  { id: 'fields', label: 'Campos' },
  { id: 'resources', label: 'Recursos' },
  { id: 'abilities', label: 'Habilidades' },
  { id: 'types', label: 'Tipos' },
  { id: 'collections', label: 'Coleções' },
  { id: 'sheet', label: 'Ficha e ações' },
  { id: 'requirements', label: 'Requisitos' },
  { id: 'library', label: 'Biblioteca de habilidades' },
  { id: 'preview', label: 'Pré-visualização' },
  { id: 'advanced', label: 'Avançado' },
  {id:'placement',label:'Posicionamento'}, {id:'panels',label:'Painéis'}, {id:'automations',label:'Automações'}, {id:'json',label:'JSON'}, {id:'actions',label:'Ações'},
]

export function CustomSystemEditorView() {
  const { campaignId, systemId = '', tab } = useParams<{ campaignId?: string; systemId: string; tab?: string }>()
  const navigate = useNavigate()
  const systems = useCustomSystemsContext()
  const creationEditor = useOptionalCreationEditor()
  const definition = systems.definitions.find((entry) => entry.id === systemId)
  const activeTab = isEditorTab(tab) ? tab : 'general'
  const [selection,setSelection] = useState<Record<string,number>>({})
  const [resourceTab,setResourceTab] = useState('basic')
  const [abilityTab,setAbilityTab] = useState('type')
  const [draft, setDraft] = useState<CustomSystemDefinition | null>(null)
  const [error, setError] = useState('')
  const [savedMessage, setSavedMessage] = useState('')
  const [restoredDraft, setRestoredDraft] = useState(false)

  const listPath = campaignId ? sessionCustomSystemPath(campaignId) : '/custom-systems'
  const pathFor = (targetSystemId: string, targetTab: CustomSystemEditorTab) =>
    campaignId
      ? sessionCustomSystemPath(campaignId, targetSystemId, targetTab)
      : editorPath(targetSystemId, targetTab)

  useEffect(() => {
    if (!definition) return
    const cached = readDraft(systemId)
    const hasUnsavedCachedChanges = cached && !definitionsEqual(cached.draft, cached.baseDefinition)
    setDraft(structuredClone(hasUnsavedCachedChanges ? cached.draft : definition))
    setRestoredDraft(Boolean(hasUnsavedCachedChanges))
    setError('')
  }, [definition, systemId])

  useEffect(() => {
    if (tab === activeTab || !systemId) return
    navigate(pathFor(systemId, activeTab), { replace: true })
  }, [activeTab, campaignId, navigate, systemId, tab])

  const dirty = useMemo(() => Boolean(draft && definition && !definitionsEqual(draft, definition)), [definition, draft])

  useEffect(() => {
    if (dirty) setSavedMessage('')
  }, [dirty])

  useEffect(() => {
    if (!draft || !definition || !systemId) return
    if (!dirty) {
      removeDraft(systemId)
      return
    }
    writeDraft(systemId, draft, definition)
  }, [definition, dirty, draft, systemId])

  if (!systems.canManage) {
    return <Message title="Sistemas personalizados">Apenas o mestre pode editar sistemas da campanha.</Message>
  }

  if (!definition || !draft) {
    if (systems.status.kind === 'loading') return <Message title="Carregando sistema">Aguarde enquanto a definição é carregada.</Message>
    return <section className="mx-auto max-w-3xl rounded-xl border border-border bg-bg p-6 text-center">
      <h1 className="text-xl font-semibold text-textH">Sistema não encontrado</h1>
      <p className="mt-2 text-sm text-text">A definição solicitada não existe ou ainda não foi sincronizada.</p>
      <div className="mt-4"><ActionButton onClick={() => navigate(listPath)}><ArrowLeft className="h-4 w-4" /> Voltar para sistemas</ActionButton></div>
    </section>
  }

  function changeTab(nextTab: CustomSystemEditorTab) {
    navigate(pathFor(systemId, nextTab))
  }

  function goBack() {
    if (dirty && !window.confirm('Há alterações não salvas. Elas continuarão guardadas neste dispositivo. Voltar para a lista?')) return
    navigate(listPath)
  }

  async function saveSystem() {
    if (!draft) return
    const currentDraft = draft
    const validation = validateCustomSystemDefinition(currentDraft)
    if (validation) {
      setError(validation)
      setSavedMessage('')
      return
    }

    const collision = systems.definitions.some(
      (entry) => entry.id === currentDraft.id && entry.id !== systemId,
    )
    if (collision) {
      setError(`Já existe outro sistema com o ID “${currentDraft.id}”.`)
      setSavedMessage('')
      return
    }

    try {
      if (creationEditor?.draft) {
        await creationEditor.updateAndSave((creation) => {
          const withoutPrevious =
            currentDraft.id !== systemId
              ? creation.customSystems.filter(
                  (entry) => entry.id !== systemId,
                )
              : creation.customSystems
          const exists = withoutPrevious.some(
            (entry) => entry.id === currentDraft.id,
          )
          const customSystems = exists
            ? withoutPrevious.map((entry) =>
                entry.id === currentDraft.id
                  ? structuredClone(currentDraft)
                  : entry,
              )
            : [...withoutPrevious, structuredClone(currentDraft)]

          return {
            ...creation,
            customSystems,
            characters: creation.characters.map((character) => ({
              ...character,
              customSystems: character.customSystems.map((installation) =>
                installation.systemId === systemId
                || installation.systemId === currentDraft.id
                  ? {
                      ...installation,
                      systemId: currentDraft.id,
                      systemVersion: currentDraft.version,
                    }
                  : installation,
              ),
            })),
          }
        })
      } else {
        systems.saveDefinition(currentDraft, systemId)
      }

      removeDraft(systemId)
      if (currentDraft.id !== systemId) removeDraft(currentDraft.id)
      setRestoredDraft(false)
      setError('')
      setSavedMessage(
        creationEditor
          ? 'Sistema salvo e publicado na sessão.'
          : 'Sistema salvo. A sincronização remota continuará em segundo plano.',
      )
      if (currentDraft.id !== systemId) {
        navigate(pathFor(currentDraft.id, activeTab), { replace: true })
      }
    } catch (cause) {
      setSavedMessage('')
      setError(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível salvar o sistema.',
      )
    }
  }

  function duplicateSystem() {
    if (dirty && !window.confirm('A duplicação usará a última versão salva e ignorará alterações ainda não salvas. Continuar?')) return
    const copy = systems.duplicateDefinition(systemId)
    if (copy) navigate(pathFor(copy.id, activeTab))
  }

  function discardDraft() {
    if (!definition) return
    if (
      dirty
      && !window.confirm(
        'Descartar o rascunho local e recarregar a última versão salva do sistema? Todas as alterações não publicadas neste dispositivo serão perdidas.',
      )
    ) return

    removeDraft(systemId)
    setDraft(structuredClone(definition))
    setRestoredDraft(false)
    setError('')
    setSavedMessage('Rascunho local removido. A versão salva foi recarregada.')
  }

  function removeSystem() {
    if (!draft) return
    if (!window.confirm(`Remover o sistema “${draft.name}”? O estado já salvo nos personagens continuará preservado.`)) return
    removeDraft(systemId)
    systems.removeDefinition(systemId)
    navigate(listPath, { replace: true })
  }

  const selected = (key:string,length:number) => Math.max(0,Math.min(selection[key]??0,length-1))
  const select = (key:string,index:number) => setSelection(previous=>({...previous,[key]:index}))
  const resourceIndex=selected("resources",draft.resources.length)
  const abilityIndex=selected("abilities",draft.abilityTypes.length)
  const fieldIndex=selected("fields",draft.fields.length)
  const itemIndex=selected("types",draft.itemTypes?.length??0)
  const collectionIndex=selected("collections",draft.collections?.length??0)
  const groups: {label:string;ids:CustomSystemEditorTab[]}[]=[{label:"Sistema",ids:["general","requirements"]},{label:"Estrutura",ids:["fields","resources","abilities","types","collections"]},{label:"Regras",ids:["automations","sheet","actions"]},{label:"Interface",ids:["placement","panels","preview"]},{label:"Ferramentas",ids:["json"]}]
  const counts:Partial<Record<CustomSystemEditorTab,number>>={fields:draft.fields.length,resources:draft.resources.length,abilities:draft.abilityTypes.length,types:draft.itemTypes?.length??0,collections:draft.collections?.length??0,automations:draft.automations.length,panels:draft.panels.length,actions:draft.actions?.length??0}
  return <div className="mx-auto w-full max-w-[1600px]">
    <section className="min-w-0 rounded-xl border border-border bg-bg shadow-theme-sm">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-bg p-3">
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" onClick={goBack} title="Voltar para sistemas" className="rounded-lg border border-border p-2 text-textH hover:bg-accentBg"><ArrowLeft className="h-4 w-4" /></button>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accentBorder bg-accentBg text-lg text-accent"><CustomSystemIcon icon={draft.icon} className="h-5 w-5" /></div>
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-semibold text-textH">{draft.name}</h1>
              <span role="status" className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] ${dirty?"game-state-warning":"border-border text-textMuted"}`}>{dirty?"Alterações não publicadas · rascunho local":"Sem alterações pendentes"}</span>
              {restoredDraft && dirty ? <span className="shrink-0 rounded-full border border-accentBorder bg-accentBg px-2 py-0.5 text-[11px] text-textH">Rascunho restaurado</span> : null}
            </div>
            <p className="mt-1 truncate text-xs text-text">Versão {draft.version}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <details className="relative"><summary className="cursor-pointer rounded-lg border border-border px-3 py-2 text-sm text-textH">Mais opções</summary><div className="absolute right-0 top-full z-30 grid min-w-56 gap-1 rounded-lg border border-borderStrong bg-bg p-2 shadow-theme-lg"><ActionButton onClick={() => exportDefinition(draft)}><Download className="h-4 w-4" /> Exportar</ActionButton>
          <ActionButton onClick={duplicateSystem}><Copy className="h-4 w-4" /> Duplicar</ActionButton>
          {dirty || restoredDraft ? (
            <ActionButton onClick={discardDraft}><RotateCcw className="h-4 w-4" /> Descartar rascunho</ActionButton>
          ) : null}
          <ActionButton danger onClick={removeSystem}><Trash2 className="h-4 w-4" /> Remover</ActionButton></div></details>
          <ActionButton primary onClick={() => void saveSystem()}><Save className="h-4 w-4" /> Salvar e publicar</ActionButton>
        </div>
      </header>

      <div className="grid min-w-0 lg:grid-cols-[190px_minmax(0,1fr)]">
      <nav aria-label="Seções do sistema" className="flex flex-wrap gap-2 border-b border-border p-2 lg:block lg:border-b-0 lg:border-r">{groups.map(group=><div key={group.label} className="min-w-0 lg:mb-3"><div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wide text-textMuted">{group.label}</div><div className="flex flex-wrap gap-1 lg:grid">{group.ids.map(id=><button key={id} type="button" onClick={()=>changeTab(id)} aria-current={activeTab===id?"page":undefined} className={`flex items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-xs ${activeTab===id||(id==="abilities"&&activeTab==="library")?"game-selected font-semibold":"text-text hover:bg-bg-subtle"}`}><span>{id==="types"?"Tipos de itens":id==="sheet"?"Integrações":id==="requirements"?"Instalação":id==="preview"?"Layout e prévia":TABS.find(entry=>entry.id===id)?.label}</span>{counts[id]!==undefined&&<span className="text-textMuted">{counts[id]}</span>}</button>)}</div></div>)}</nav>
      <main className="min-w-0">
      {error ? <div className="mx-4 mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">{error}</div> : null}
      {savedMessage && !error ? <div className="mx-4 mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-300">{savedMessage}</div> : null}

      <div className="p-4 sm:p-5">
        {activeTab === 'general' ? <div className="grid gap-5">
          <CustomSystemGeneralEditor draft={draft} setDraft={setDraft} />
          <CustomSystemIconPicker value={draft.icon} onChange={(icon) => setDraft({ ...draft, icon })} />

        </div> : null}
        {activeTab === 'fields' ? <><EditorCatalogue entries={draft.fields} selected={fieldIndex} onSelect={index=>select("fields",index)} label="Campos"/><CustomSystemFieldsEditor draft={draft} setDraft={setDraft} selectedIndex={fieldIndex} onSelect={index=>select("fields",index)}/></> : null}
        {activeTab === 'resources' ? <><EditorCatalogue entries={draft.resources} selected={resourceIndex} onSelect={index=>select("resources",index)} label="Recursos"/><EditorSubtabs tabs={[{id:"basic",label:"Definição e fórmula"},{id:"behavior",label:"Comportamento e recuperação"},{id:"integration",label:"Integração"},{id:"appearance",label:"Aparência"}]} value={resourceTab} onChange={setResourceTab}/>{resourceTab==="basic"?<CustomSystemResourcesEditor draft={draft} setDraft={setDraft} selectedIndex={resourceIndex} onSelect={index=>select("resources",index)}/>:resourceTab==="behavior"?<CustomResourceBehaviorEditor draft={draft} setDraft={setDraft} selectedIndex={resourceIndex}/>:resourceTab==="appearance"?<ResourcePresentationEditor draft={draft} setDraft={setDraft} resourceId={draft.resources[resourceIndex]?.id}/>:<CustomResourceActionsEditor draft={draft} setDraft={setDraft} selectedIndex={resourceIndex}/>}<button type="button" onClick={()=>changeTab("preview")} className="mt-3 text-xs text-accent underline">Configurar aparência no layout</button></>:null}
        {activeTab === 'abilities' || activeTab === 'library' ? <><EditorCatalogue entries={draft.abilityTypes} selected={abilityIndex} onSelect={index=>select("abilities",index)} label="Tipos de habilidade"/><EditorSubtabs tabs={[{id:"type",label:"Configuração do tipo"},{id:"roll",label:"Rolagens"},{id:"integration",label:"Integração"},{id:"library",label:"Biblioteca"}]} value={activeTab==="library"?"library":abilityTab} onChange={id=>{setAbilityTab(id);if(activeTab==="library")changeTab("abilities")}}/>{(activeTab==="library"||abilityTab==="library")?<CustomAbilityLibraryEditor key={abilityIndex} draft={draft} setDraft={setDraft} selectedIndex={abilityIndex}/>:abilityTab==="roll"?<CustomAbilityRollEditor draft={draft} setDraft={setDraft} selectedIndex={abilityIndex}/>:abilityTab==="integration"?<CustomSystemSheetIntegrationEditor draft={draft} setDraft={setDraft} definitions={systems.definitions} section="abilities" selectedIndex={abilityIndex}/>:<CustomAbilityConfigurationEditor draft={draft} setDraft={setDraft} definitions={systems.definitions} selectedIndex={abilityIndex} onSelect={index=>select("abilities",index)}/>}</>:null}
        {activeTab === 'types' ? <><EditorCatalogue entries={draft.itemTypes??[]} selected={itemIndex} onSelect={index=>select("types",index)} label="Tipos de itens"/><CustomSystemItemTypesEditor draft={draft} setDraft={setDraft} selectedIndex={itemIndex} onSelect={index=>select("types",index)}/></>:null}
        {activeTab === 'collections' ? <><EditorCatalogue entries={draft.collections??[]} selected={collectionIndex} onSelect={index=>select("collections",index)} label="Coleções"/><CustomSystemCollectionsEditor draft={draft} setDraft={setDraft} selectedIndex={collectionIndex} onSelect={index=>select("collections",index)}/></>:null}
        {activeTab === 'sheet' ? <CustomSystemSheetIntegrationEditor draft={draft} setDraft={setDraft} definitions={systems.definitions} section="stats"/>:null}
        {activeTab === 'actions' ? <CustomSystemSheetIntegrationEditor draft={draft} setDraft={setDraft} definitions={systems.definitions} section="actions"/>:null}
        {activeTab === 'placement' ? <CustomSystemPlacementEditor draft={draft} setDraft={setDraft} definitions={systems.definitions}/>:null}
        {activeTab === 'panels' ? <PanelsEditor draft={draft} setDraft={setDraft}/>:null}
        {activeTab === 'automations' ? <AutomationsEditor draft={draft} setDraft={setDraft}/>:null}
        {activeTab === 'json' ? <JsonEditor draft={draft} setDraft={setDraft}/>:null}
        {activeTab === 'requirements' ? <CustomSystemRequirementsEditor draft={draft} setDraft={setDraft} /> : null}
        {activeTab === 'preview' ? <CustomSystemPreviewEditor draft={draft} setDraft={setDraft} /> : null}
        {activeTab === 'advanced' ? <AdvancedSystemEditors draft={draft} setDraft={setDraft} /> : null}
      </div>
      </main></div>
    </section>
  </div>
}

function isEditorTab(value: string | undefined): value is CustomSystemEditorTab {
  return TABS.some((tab) => tab.id === value)
}

function editorPath(systemId: string, tab: CustomSystemEditorTab): string {
  return `/custom-systems/${encodeURIComponent(systemId)}/${tab}`
}

function draftStorageKey(systemId: string): string {
  return `dndmm.customSystemDraft.v1.${encodeURIComponent(systemId)}`
}

function readDraft(systemId: string): LocalCustomSystemDraft | undefined {
  const cached = readLocalStorageJson<LocalCustomSystemDraft>(draftStorageKey(systemId))
  if (cached?.schema !== 'dndmm.custom-system-draft' || cached.version !== 1 || cached.systemId !== systemId) return undefined
  return cached
}

function writeDraft(systemId: string, draft: CustomSystemDefinition, baseDefinition: CustomSystemDefinition): void {
  writeLocalStorageJson(draftStorageKey(systemId), {
    schema: 'dndmm.custom-system-draft',
    version: 1,
    systemId,
    draft,
    baseDefinition,
    savedAt: Date.now(),
  } satisfies LocalCustomSystemDraft)
}

function removeDraft(systemId: string): void {
  removeLocalStorage(draftStorageKey(systemId))
}

function definitionsEqual(left: CustomSystemDefinition, right: CustomSystemDefinition): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function exportDefinition(definition: CustomSystemDefinition) {
  const filename = `${safeFileName(definition.name || definition.id)}.custom-system.json`
  const blob = new Blob([JSON.stringify(definition, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

function safeFileName(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'custom-system'
}

function ActionButton({ children, onClick, primary, danger }: { children: ReactNode; onClick: () => void; primary?: boolean; danger?: boolean }) {
  return <button type="button" onClick={onClick} className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${primary ? 'border-accent bg-accent text-accentText hover:bg-accentHover' : danger ? 'border-red-500/40 text-red-300 hover:bg-red-500/10' : 'border-border text-textH hover:bg-accentBg'}`}>{children}</button>
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rounded-xl border border-border bg-bg p-5"><h1 className="text-lg font-semibold text-textH">{title}</h1><p className="mt-2 text-sm text-text">{children}</p></section>
}
