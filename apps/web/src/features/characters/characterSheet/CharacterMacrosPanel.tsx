import { useState } from "react"
import { Copy, Dices, Eye, Pencil, Plus, Star, X } from "lucide-react"
import { Button } from "../../../components/ui/Button"
import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import { MarkdownText } from "../../../components/ui/MarkdownText"
import { requestActionRoll, rollModeFromEvent, rollModifierHint } from "../../../lib/diceRoller"
import { prepareCharacterMacro } from "../../../models/characters/characterMacroPlan"
import { visualReferences, visualSummary } from "../../../models/characters/macroVisualEditor"
import { CharacterMacroEditor } from "./CharacterMacroEditor"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import { isCharacterMacro, normalizeCharacterMacros, macroRowKind, macroParameters, upgradeCharacterMacro, type CharacterMacro, type CharacterMacroRowKind } from "../../../models/characters/characterMacros"
import { useCharacterWorkspace } from "../workspace/CharacterWorkspaceContext"
import { useOptionalSessionRuntime } from "../../session-runtime/useSessionRuntime"

type Props = { character: CharacterTemplate; updateCharacter: (id: string, updater: (current: CharacterTemplate) => CharacterTemplate) => void; favoritesOnly?: boolean }
const kindNames: Record<CharacterMacroRowKind, string> = { roll: "Rolagem", attack: "Ataque", damage: "Dano", value: "Calcular valor / variável", text: "Mostrar texto" }
function fresh(): CharacterMacro {
  return { version: 2, id: crypto.randomUUID(), name: "", description: "", favorite: false, rolls: [{ key: "rolagem", label: "Rolagem", expression: "1d20", kind: "roll" }] }
}
export function CharacterMacrosPanel({ character, updateCharacter, favoritesOnly = false }: Props) {
  const workspace = useCharacterWorkspace()
  const sessionRuntime = useOptionalSessionRuntime()
  const canEdit = workspace.mode !== "user" || workspace.isEditing === true
  const macros = normalizeCharacterMacros(character.get("profile").macros)
  const [draft, setDraft] = useState<CharacterMacro | null>(null)
  const [error, setError] = useState("")
  const [scope, setScope] = useState<"character" | "personal">("character")
  const [parameterValues, setParameterValues] = useState<Record<string, Record<string, string>>>({})
  const storageKey = "dnd-manager:personal-macros"
  const [personal, setPersonal] = useState<CharacterMacro[]>(() => {
    try { return normalizeCharacterMacros(JSON.parse(localStorage.getItem(storageKey) ?? "[]")) } catch { return [] }
  })
  const list = scope === "personal" ? personal : macros
 function persist(updater:(current:CharacterMacro[])=>CharacterMacro[]):boolean{
  if(scope==="personal"){
   const next=updater(personal)
   try{localStorage.setItem(storageKey,JSON.stringify(next));setPersonal(next);return true}
   catch{setError("Não foi possível persistir as macros locais.");return false}
  }
  if(!canEdit){setError("Ative a edição da ficha para salvar a macro.");return false}
  if(workspace.mode==="campaign"&&sessionRuntime){
   if(sessionRuntime.status!=="connected"){setError("A sessão está desconectada. A macro não foi salva.");return false}
   const sent=sessionRuntime.dispatchProfileOperation({
    type:"character.profile.replace",characterId:character.get("id"),
    profile:{...character.get("profile"),macros:updater(macros)},
   })
   if(!sent){setError("Não foi possível enviar a macro para a sessão. Tente novamente.");return false}
   return true
  }
  updateCharacter(character.get("id"),current=>current.withProfile("macros",updater(normalizeCharacterMacros(current.get("profile").macros))))
  return true
 }
 function save(){if(!draft||!isCharacterMacro(draft)){setError("Dê um nome à macro e confira os campos preenchidos.");return}const plan=prepareCharacterMacro(draft,character,Object.fromEntries([...macroParameters(draft)].map(([name,options])=>[name,options[0]??"1"])),"normal");if(!plan.ok){setError(plan.message);return}if(list.length>=100&&!list.some(m=>m.id===draft.id)){setError("Limite de 100 macros.");return}if(!persist(current=>current.some(m=>m.id===draft.id)?current.map(m=>m.id===draft.id?draft:m):[...current,draft]))return;setDraft(null);setError("")}
  function edit(macro: CharacterMacro) { setDraft(upgradeCharacterMacro(macro)); setError("") }
  function parametersFor(macro: CharacterMacro) {
    const key = `${character.get("id")}:${scope}:${macro.id}`
    return Object.fromEntries([...macroParameters(macro)].map(([name, options]) => [name, parameterValues[key]?.[name] ?? options[0] ?? "1"]))
  }
  function run(macro: CharacterMacro, event: React.MouseEvent) {
    const parameters = parametersFor(macro)
    const mode = rollModeFromEvent(event.nativeEvent)
    const plan = prepareCharacterMacro(macro, character, parameters, mode)
    if (!plan.ok) { setError(plan.message); return }
    if (sessionRuntime && sessionRuntime.status !== "connected") { setError("Conecte-se à sessão para usar a macro."); return }
    setError("")
    requestActionRoll({ characterId: character.get("id"), source: { type: "macro", macro, parameters }, mode })
  }
  const displayed = favoritesOnly ? macros.filter(m => m.favorite) : list
  if (favoritesOnly && !displayed.length) return null
  return <section className="grid min-w-0 content-start self-start gap-3 rounded-lg border border-border bg-bg p-3">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-textH">{favoritesOnly ? "Macros favoritas" : "Macros personalizadas"}</h3>
      {!favoritesOnly && !draft && <div className="flex flex-wrap gap-2">
        <Select aria-label="Biblioteca" value={scope} onChange={e => { setScope(e.target.value as typeof scope); setDraft(null); setError("") }}>
          <option value="character">Personagem</option><option value="personal">Pessoal (navegador)</option>
        </Select>
        {(canEdit || scope === "personal") && <Button size="sm" onClick={() => edit(fresh())}><Plus size={14} />Criar macro</Button>}
      </div>}
    </header>
    {!favoritesOnly && !draft && <p className="text-xs text-textMuted">Um clique publica um cartão na sessão. Shift: vantagem. Alt: desvantagem. Macros não gastam recursos nem aplicam efeitos.</p>}
    {!draft && <div className="grid items-start grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-3">
      {displayed.map(macro => {
        const parameters = parametersFor(macro)
        const key = `${character.get("id")}:${scope}:${macro.id}`
        const preview = prepareCharacterMacro(macro, character, parameters, "normal")
        const displayOnly = macro.rolls.every(row => ["text", "value"].includes(macroRowKind(row)))
        const editable = !favoritesOnly && (canEdit || scope === "personal")
        return <article key={macro.id} className="grid min-w-0 content-start gap-3 rounded-xl border border-border bg-bg-subtle p-3">
          <div className="flex items-start justify-between gap-2">
            <strong className="break-words text-sm text-textH">{macro.name}</strong>
            {editable && <Button size="icon" variant="ghost" aria-label={`Favoritar ${macro.name}`} aria-pressed={macro.favorite} title="Favoritar macro"
              onClick={() => persist(current => current.map(value => value.id === macro.id ? { ...value, favorite: !value.favorite } : value))}><Star size={15} fill={macro.favorite ? "currentColor" : "none"} /></Button>}
          </div>
          {macro.description && <MarkdownText text={macro.description} className="text-xs leading-5 text-textMuted" />}
          <div className="grid gap-1 text-xs text-textMuted">
            {macro.rolls.map((row, index) => ({row,index})).filter(({row}) => !row.hidden).map(({row,index}) => <div key={index} className="flex flex-wrap justify-between gap-x-3 gap-y-1">
              <span className="font-medium">{row.label || kindNames[macroRowKind(row)]}{row.when ? " · Condicional" : row.condition === "critical" ? " · Se crítico" : row.condition === "normal" ? " · Sem crítico" : ""}</span>
              <div className="min-w-0 break-words">{macro.version === 2 && macroRowKind(row) === "text" ? <span>Mensagem com resultados</span> : macroRowKind(row) === "text" ? <MarkdownText text={preview.ok ? preview.rows[index].display ?? row.expression : row.expression} /> : macro.version === 2 ? visualSummary(row.expression,macro,visualReferences(macro,index,character)) : preview.ok ? preview.rows[index].display ?? preview.rows[index].dice?.expression ?? row.expression : row.expression}</div>
            </div>)}
          </div>
          {[...macroParameters(macro)].map(([name, options]) => <label key={name} className="grid gap-1 text-xs text-textMuted">{name}
            {options.length ? <Select value={parameters[name]} onChange={e => setParameterValues(current => ({ ...current, [key]: { ...parameters, [name]: e.target.value } }))}>
              {options.map(option => <option key={option}>{option}</option>)}
            </Select> : <Input value={parameters[name]} onChange={e => setParameterValues(current => ({ ...current, [key]: { ...parameters, [name]: e.target.value } }))} />}
          </label>)}
          <div className="flex items-center gap-1 border-t border-border pt-2">
            <Button size="sm" variant="primary" className="mr-auto" title={rollModifierHint()} onClick={event => run(macro, event)}>
              {displayOnly ? <Eye size={15} /> : <Dices size={15} />}{displayOnly ? "Mostrar" : "Rolar"}
            </Button>
            {editable && <>
              <Button size="icon" variant="ghost" title="Editar macro" aria-label={`Editar ${macro.name}`} onClick={() => edit(macro)}><Pencil size={15} /></Button>
              <Button size="icon" variant="ghost" title="Duplicar macro" aria-label={`Duplicar ${macro.name}`} onClick={() => edit({ ...macro, id: crypto.randomUUID(), name: macro.name + " (cópia)" })}><Copy size={15} /></Button>
              <Button size="icon" variant="ghost" className="text-danger" title="Excluir macro" aria-label={`Excluir ${macro.name}`} onClick={() => {
                if (window.confirm(`Excluir a macro “${macro.name}”?`)) persist(current => current.filter(value => value.id !== macro.id))
              }}><X size={16} /></Button>
            </>}
          </div>
        </article>
      })}
    </div>}
    {!displayed.length && !favoritesOnly && !draft && <p className="text-xs text-textMuted">Nenhuma macro cadastrada.</p>}
    {draft && <CharacterMacroEditor key={draft.id} macro={draft} character={character} onChange={setDraft} onSave={save} onCancel={()=>setDraft(null)}/>}
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
  </section>
}
