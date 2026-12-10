import { EntityAppearanceEditor } from "../../components/ui/EntityAppearanceEditor"
import { Select as SharedSelect } from "../../components/ui/Select"
import { Check, ClipboardCopy, FileJson, FormInput } from "lucide-react"
import { useEffect, useState } from "react"
import { useParams } from "react-router-dom"
import { useCustomSystemDefinitions } from "../../lib/customSystems/CustomSystemRegistry"
import { useOptionalCreationEditor } from "../creation/CreationEditorProvider"
import type { CustomFieldDefinition, CustomReferenceSource } from "../../models/customSystems/CustomFieldDefinition"
import type { JsonValue } from "../../models/customSystems/CustomGenerals"
import { createPortal } from "react-dom"
import { CompendiumItemPickerDialog } from "./CompendiumItemPickerDialog"

import { Button } from "../../components/ui/Button"
import { Input } from "../../components/ui/Input"
import { Textarea } from "../../components/ui/Textarea"
import { normalizeItemText } from "../../lib/textNormalization"
import {
  CURRENCY_DEFINITIONS,
  CURRENCY_TYPES,
  isCurrencyType,
  normalizeCurrencyItem,
  type CurrencyItem,
  type CurrencyType,
} from "../../models/items/Currency"
import { withShieldDefaults } from "../../models/items/equipment/Shield"
import type { ItemKind, Itemmable } from "../../models/items/item"
import { getItemCompartment, withQuiverSubcompartments, type Subcompartment } from "../../models/items/itemCompartments"
import { getItemOccupiedSlots } from "../../models/items/itemPocketability"
import { isBagOfHoldingItem } from "../../models/items/item"
import {
  canItemGoInPocket,
  getDefaultPocketableForKind,
  isAutomaticallyPocketableKind,
} from "../../models/items/itemPocketability"
import { ConsumableFields, withConsumableDefaults } from "../characters/inventory/consumableFields"
import { ScrollSpellFields } from "./ScrollSpellFields"
import {
  EquipmentFields,
  EquipmentSpellsFields,
  withEquipmentDefaults,
} from "../characters/inventory/equipmentFields"
import {
  setSupplyPackageQuantity,
  SupplyFields,
  withSupplyDefaults,
} from "../characters/inventory/supplyFields"
import { ThrowableFields, withThrowableDefaults } from "../characters/inventory/throwableFields"
import {
  itemJsonTemplate,
  parseItemJson,
  type ItemJsonAiTemplate,
} from "./itemJsonGuide"

const ITEM_KIND_OPTIONS: Array<{ value: ItemKind; label: string }> = [
  { value: "common", label: "Comum" },
  { value: "supply", label: "Suprimento" },
  { value: "equipment", label: "Equipamento" },
  { value: "shield", label: "Escudo" },
  { value: "ammunition", label: "Munição" },
  { value: "tool", label: "Ferramenta" },
  { value: "focus", label: "Foco" },
  { value: "instrument", label: "Instrumento" },
  { value: "pack", label: "Pacote" },
  { value: "gear", label: "Equipamento geral" },
  { value: "currency", label: "Moeda" },
  { value: "consumable", label: "Consumível" },
  { value: "scroll", label: "Pergaminho" },
  { value: "throwable", label: "Arremessável" },
]

type EditorMode = "form" | "json"

type Props = {
  open: boolean
  title: string
  item?: Itemmable | null
  enableJson?: boolean
  jsonGuide?: ItemJsonAiTemplate | Record<string, unknown>
  saveLabel?: string
  onClose: () => void
  onSave: (item: Itemmable) => void
}

export function createItemDraft(): Itemmable {
  return {
    id: crypto.randomUUID(),
    name: "",
    desc: "",
    notes: "",
    quantity: 1,
    weight: 0,
    pocketable: false,
    kind: "common",
    magicItem: false,
    requiresAttunement: false,
    attuned: false,
    insideBagOfHolding: false,
  }
}

export function ItemCreationDialog({
  open,
  title,
  item,
  enableJson = false,
  jsonGuide,
  saveLabel = "Salvar item",
  onClose,
  onSave,
}: Props) {
  const [draft, setDraft] = useState<Itemmable | null>(null)
  const [section,setSection]=useState("basic")
  const [mode, setMode] = useState<EditorMode>("form")
  const [jsonValue, setJsonValue] = useState("")
  const [jsonMessage, setJsonMessage] = useState("")
  const [copied, setCopied] = useState(false)
  const customSystems = useCustomSystemDefinitions()
  const creationEditor = useOptionalCreationEditor()
  const { campaignId } = useParams<{ campaignId?: string }>()

  useEffect(() => {
    if (!open) {
      setDraft(null)
      setMode("form")
      setJsonValue("")
      setJsonMessage("")
      setCopied(false)
      return
    }

    setDraft(item ?? createItemDraft())
    setMode("form")
    setJsonValue("")
    setJsonMessage("")
    setCopied(false)
  }, [item, open])

  if (!open || !draft) return null

  function patch(updater: (item: Itemmable) => Itemmable) {
    setDraft((current) => (current ? updater(current) : current))
  }

  function openJsonEditor() {
    setJsonValue((current) =>
      current.trim() ? current : JSON.stringify(draft, null, 2),
    )
    setJsonMessage("")
    setMode("json")
  }

  function applyJson() {
    try {
      const parsed = parseItemJson(jsonValue)
      setDraft(parsed)
      setJsonMessage("JSON carregado. Revise os campos antes de salvar.")
      setMode("form")
    } catch (error) {
      setJsonMessage(error instanceof Error ? error.message : "JSON inválido.")
    }
  }

  async function copyGuide() {
    try {
      const guide = JSON.stringify(jsonGuide ?? itemJsonTemplate(), null, 2)
      await navigator.clipboard.writeText(guide)
      setJsonValue(guide)
      setCopied(true)
      setJsonMessage("Guia completo copiado para a área de transferência.")
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setJsonMessage("Não foi possível copiar o guia JSON.")
    }
  }

  const automaticPocket = isAutomaticallyPocketableKind(draft.kind)
  const blockedFromPocket =
    draft.kind === "supply" ||
    draft.kind === "pack" ||
    draft.kind === "shield" ||
    draft.kind === "currency"

  return createPortal(
    <div
      className="fixed inset-0 z-[20000] flex max-w-[100vw] items-center justify-center overflow-x-hidden bg-black/65 p-2 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-creation-title"
    >
      <div className="grid max-h-[calc(100dvh-1rem)] w-full min-w-0 max-w-3xl gap-4 overflow-y-auto rounded-xl border border-border bg-bg-elevated p-3 shadow-theme-lg sm:p-4">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div>
            <h2
              id="item-creation-title"
              className="break-words text-sm font-semibold text-textH"
            >
              {title}
            </h2>
            <p className="mt-1 text-xs leading-5 text-textMuted">
              Preencha os campos normalmente ou carregue um item pelo JSON.
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={onClose}>
            Fechar
          </Button>
        </div>

        {enableJson ? (
          <div className="flex gap-2 border-b border-border pb-3">
            <Button
              size="sm"
              variant={mode === "form" ? "primary" : "secondary"}
              onClick={() => setMode("form")}
            >
              <FormInput className="h-4 w-4" />
              Formulário
            </Button>
            <Button
              size="sm"
              variant={mode === "json" ? "primary" : "secondary"}
              onClick={openJsonEditor}
            >
              <FileJson className="h-4 w-4" />
              JSON
            </Button>
          </div>
        ) : null}

        {mode === "json" && enableJson ? (
          <div className="grid gap-3">
            <div>
              <div className="text-xs font-medium text-textH">
                Importar item por JSON
              </div>
              <p className="mt-1 text-xs leading-5 text-textMuted">
                Cole um único item ou o guia completo preenchido. O conteúdo será
                carregado no formulário para revisão antes de salvar.
              </p>
            </div>

            <Textarea
              className="min-h-80 font-mono text-xs"
              value={jsonValue}
              placeholder="Cole o JSON do item"
              onChange={(event) => {
                setJsonValue(event.target.value)
                setJsonMessage("")
              }}
            />

            {jsonMessage ? (
              <div className="rounded-lg border border-border bg-bg-subtle px-3 py-2 text-xs text-text">
                {jsonMessage}
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="secondary" onClick={() => void copyGuide()}>
                {copied ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <ClipboardCopy className="h-4 w-4" />
                )}
                {copied ? "Copiado" : "Copiar guia para IA"}
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={!jsonValue.trim()}
                onClick={applyJson}
              >
                Carregar no formulário
              </Button>
            </div>
          </div>
        ) : (
          <>
            {jsonMessage ? (
              <div className="rounded-lg border border-border bg-bg-subtle px-3 py-2 text-xs text-text">
                {jsonMessage}
              </div>
            ) : null}

            <EntityAppearanceEditor value={draft.appearance} onChange={appearance => patch(current => ({ ...current, appearance }))} fallback="package" />
            <nav aria-label="Seções do item" className="sticky top-0 z-10 flex flex-wrap gap-1 border-b border-border bg-bg-elevated py-2">{[{id:"basic",label:"Identificação"},{id:"storage",label:"Armazenamento"},{id:"properties",label:"Propriedades"},{id:"mechanics",label:"Mecânicas"},{id:"notes",label:"Descrição e notas"}].map(tab=><button key={tab.id} type="button" aria-pressed={section===tab.id} onClick={()=>setSection(tab.id)} className={`rounded-md px-3 py-2 text-xs font-medium ${section===tab.id?"game-selected":"text-textMuted hover:bg-bg-subtle"}`}>{tab.label}</button>)}</nav>
            <div hidden={section!=="basic"}><div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_90px_110px]">              <label className="grid min-w-0 gap-2">
                <span className="text-xs text-text">Item</span>
                <Input
                  value={draft.name}
                  onChange={(event) =>
                    patch((current) => ({
                      ...current,
                      name: event.target.value,
                    }))
                  }
                  placeholder="Nome do item"
                />
              </label>

              <label className="grid min-w-0 gap-2">
                <span className="text-xs text-text">Qtd.</span>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={draft.quantity}
                  onChange={(event) =>
                    patch((current) => {
                      const quantity = Math.max(
                        0,
                        Number(event.target.value) || 0,
                      )
                      return current.kind === "supply"
                        ? setSupplyPackageQuantity(current, quantity)
                        : { ...current, quantity }
                    })
                  }
                />
              </label>

              <label className="grid min-w-0 gap-2">
                <span className="text-xs text-text">Peso</span>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={draft.weight ?? 0}
                  disabled={draft.kind === "currency"}
                  onChange={(event) =>
                    patch((current) => ({
                      ...current,
                      weight: Math.max(0, Number(event.target.value) || 0),
                    }))
                  }
                />
              </label>

              <div className="grid min-w-0 gap-2 md:col-span-3">
                <span className="text-xs text-text">Tipo</span>
                <ItemKindButtons
                  value={draft.kind ?? "common"}
                  customSystems={customSystems}
                  customTypes={draft.customSystemTypes ?? {}}
                  onChange={(kind) =>
                    patch((current) => updateItemKind({ ...current, customSystemTypes: {} }, kind))
                  }
                  onToggleCustomType={(systemId,typeId) =>
                    patch((current) => selectCustomItemType(current, systemId, typeId))
                  }
                />
              </div>

              {draft.kind === "currency" ? (
                <label className="grid min-w-0 gap-2 md:col-span-3">
                  <span className="text-xs text-text">Denominação</span>
                  <SharedSelect
                    className="h-10 rounded-lg border border-border bg-bg px-3 text-sm text-textH shadow-theme-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
                    value={currencyTypeOf(draft)}
                    onChange={(event) =>
                      patch((current) =>
                        changeCurrencyType(
                          current,
                          event.target.value as CurrencyType,
                        ),
                      )
                    }
                  >
                    {CURRENCY_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {CURRENCY_DEFINITIONS[type].label} ({CURRENCY_DEFINITIONS[type].shortLabel})
                      </option>
                    ))}
                  </SharedSelect>
                </label>
              ) : null}

</div></div>
            <div hidden={section!=="storage"}><div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_90px_110px]">              <section className="grid gap-3 rounded-xl border border-border bg-bg-subtle p-3 md:col-span-3">
                <div className="text-xs font-semibold text-textH">Tamanho e compartimento</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-xs text-text">
                    Volume ocupado por unidade (litros)
                    <Input type="number" min={0} step="any" value={draft.volumeLiters ?? 1}
                      onChange={event => patch(current => ({ ...current, volumeLiters: Math.max(0, Number(event.target.value) || 0) }))} />
                  </label>
                  <div className="grid gap-2">
                    <label className="grid gap-1 text-xs text-text">
                      {draft.slotUsageMode === "unit" ? "Slots ocupados por unidade" : "Slots ocupados pela pilha"}
                      <Input type="number" min={0} step="any" value={draft.slotsUsed ?? 1}
                        onChange={event => patch(current => ({ ...current, slotsUsed: Math.max(0, Number(event.target.value) || 0) }))} />
                    </label>
                    <label className="flex items-center gap-2 text-xs text-text">
                      <input type="checkbox" checked={draft.slotUsageMode === "unit"}
                        onChange={event => patch(current => ({ ...current, slotUsageMode: event.target.checked ? "unit" : "stack" }))}/>
                      Contar slots por unidade
                    </label>
                    <p className="text-[11px] text-textMuted">Total desta pilha: {getItemOccupiedSlots(draft).toLocaleString("pt-BR")} slots. Vale também para os bolsos.</p>
                  </div>
                </div>
                <p className="text-[11px] leading-5 text-textMuted">Sem configuração, cada unidade ocupa 1 L e cada pilha ocupa 1 slot. Ao contar por unidade, os slots são multiplicados pela quantidade. O peso continua em kg por unidade.</p>
                <label className="flex items-center gap-2 text-xs text-textH">
                  <input type="checkbox" checked={Boolean(getItemCompartment(draft))}
                    disabled={isBagOfHoldingItem(draft)}
                    onChange={event => patch(current => ({
                      ...current,
                      compartment: event.target.checked
                        ? { unit: "slots", capacity: 10, maxWeightKg: null }
                        : undefined,
                    }))} />
                  Este item é um compartimento (mochila, bolsa, caixa etc.)
                </label>
                {getItemCompartment(draft) ? (
                  <div className="grid gap-3 rounded-lg border border-border bg-bg p-3 sm:grid-cols-2">
                    <label className="grid gap-1 text-xs text-text">Unidade da capacidade principal
                      <SharedSelect value={getItemCompartment(draft)!.unit}
                        disabled={isBagOfHoldingItem(draft)}
                        onChange={event => patch(current => ({
                          ...current,
                          compartment: { ...getItemCompartment(current)!, unit: event.target.value as "slots" | "liters" },
                        }))}>
                        <option value="slots">Slots</option>
                        <option value="liters">Litros</option>
                      </SharedSelect>
                    </label>
                    <label className="grid gap-1 text-xs text-text">Capacidade principal (fora das divisões)
                      <Input type="number" min={0} step="any" value={getItemCompartment(draft)!.capacity}
                        disabled={isBagOfHoldingItem(draft)}
                        onChange={event => patch(current => ({
                          ...current,
                          compartment: { ...getItemCompartment(current)!, capacity: Math.max(0, Number(event.target.value) || 0) },
                        }))} />
                    </label>
                    <label className="flex items-center gap-2 text-xs text-textH sm:col-span-2">
                      <input type="checkbox" checked={getItemCompartment(draft)!.maxWeightKg === null}
                        disabled={isBagOfHoldingItem(draft)}
                        onChange={event => patch(current => ({
                          ...current,
                          compartment: { ...getItemCompartment(current)!, maxWeightKg: event.target.checked ? null : 20 },
                        }))} />
                      Peso máximo ilimitado
                    </label>
                    {getItemCompartment(draft)!.maxWeightKg !== null ? (
                      <label className="grid gap-1 text-xs text-text sm:col-span-2">Peso máximo (kg)
                        <Input type="number" min={0} step="any" value={getItemCompartment(draft)!.maxWeightKg ?? 0}
                          disabled={isBagOfHoldingItem(draft)}
                          onChange={event => patch(current => ({
                            ...current,
                            compartment: { ...getItemCompartment(current)!, maxWeightKg: Math.max(0, Number(event.target.value) || 0) },
                          }))} />
                      </label>
                    ) : null}
                    <label className="flex items-center gap-2 text-xs text-textH sm:col-span-2">
                      <input type="checkbox" checked={Boolean(getItemCompartment(draft)!.ignoreContentsWeight || getItemCompartment(draft)!.extradimensional)}
                        disabled={isBagOfHoldingItem(draft) || getItemCompartment(draft)!.extradimensional}
                        onChange={event => patch(current => ({ ...current, compartment: {
                          ...getItemCompartment(current)!, ignoreContentsWeight: event.target.checked,
                        } }))}/>
                      Ignorar o peso dos conteúdos
                    </label>
                    <p className="text-[11px] text-textMuted sm:col-span-2">O peso do recipiente continua contando. Os limites de espaço e de peso interno continuam valendo.</p>
                    <label className="flex items-center gap-2 text-xs text-textH sm:col-span-2">
                      <input type="checkbox" checked={Boolean(getItemCompartment(draft)!.extradimensional)} disabled={isBagOfHoldingItem(draft)}
                        onChange={event => patch(current => ({ ...current, compartment: { ...getItemCompartment(current)!, extradimensional: event.target.checked } }))}/>
                      Espaço extradimensional: conteúdo não ocupa peso nem volume externo
                    </label>
                    {!isBagOfHoldingItem(draft) && <section className="grid gap-3 border-t border-border pt-3 sm:col-span-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-xs text-textH">Subcompartimentos</strong>
                        <Button variant="secondary" onClick={() => patch(withQuiverSubcompartments)}>Modelo de aljava: 60 / 18 / 6</Button>
                      </div>
                      <p className="text-xs text-textMuted">Cada divisão tem capacidade independente. Unidades conta cada objeto da pilha; Slots usa a configuração de espaço do item.</p>
                      {(getItemCompartment(draft)!.subcompartments ?? []).map((section, index) => <div key={section.id} className="grid min-w-0 gap-2 rounded-lg border border-border p-2 sm:grid-cols-2">
                        <label className="grid gap-1 text-xs text-text sm:col-span-2">Nome
                          <Input value={section.name} maxLength={100} onChange={event => patch(current => ({ ...current, compartment: { ...getItemCompartment(current)!,
                            subcompartments: getItemCompartment(current)!.subcompartments!.map(entry => entry.id === section.id ? { ...entry, name: event.target.value } : entry),
                          } }))}/>
                        </label>
                        <label className="grid gap-1 text-xs text-text">Medida da capacidade
                          <SharedSelect value={section.unit} onChange={event => patch(current => ({ ...current, compartment: { ...getItemCompartment(current)!,
                            subcompartments: getItemCompartment(current)!.subcompartments!.map(entry => entry.id === section.id ? { ...entry, unit: event.target.value as Subcompartment["unit"] } : entry),
                          } }))}>
                            <option value="units">Unidades</option><option value="slots">Slots</option><option value="liters">Litros</option>
                          </SharedSelect>
                        </label>
                        <label className="grid gap-1 text-xs text-text">Capacidade
                          <Input type="number" min={0} step="any" value={section.capacity} onChange={event => patch(current => ({ ...current, compartment: { ...getItemCompartment(current)!,
                            subcompartments: getItemCompartment(current)!.subcompartments!.map(entry => entry.id === section.id ? { ...entry, capacity: Math.max(0, Number(event.target.value) || 0) } : entry),
                          } }))}/>
                        </label>
                        <Button variant="secondary" onClick={() => patch(current => ({ ...current, compartment: { ...getItemCompartment(current)!,
                          subcompartments: getItemCompartment(current)!.subcompartments!.filter(entry => entry.id !== section.id),
                        } }))}>Remover divisão {index + 1}</Button>
                      </div>)}
                      <Button variant="secondary" disabled={(getItemCompartment(draft)!.subcompartments?.length ?? 0) >= 20}
                        onClick={() => patch(current => ({ ...current, compartment: { ...getItemCompartment(current)!,
                          subcompartments: [...(getItemCompartment(current)!.subcompartments ?? []), { id: crypto.randomUUID(), name: "Novo subcompartimento", unit: "slots", capacity: 10 }],
                        } }))}>Adicionar subcompartimento</Button>
                      {Boolean(getItemCompartment(draft)!.subcompartments?.length) && <>
                        <label className="flex items-center gap-2 text-xs text-textH">
                          <input type="checkbox" checked={getItemCompartment(draft)!.allowUnassigned !== false} onChange={event => patch(current => ({ ...current,
                            compartment: { ...getItemCompartment(current)!, allowUnassigned: event.target.checked },
                          }))}/> Permitir itens no espaço principal, fora das divisões
                        </label>
                        <p className="text-xs text-textMuted">Mova os itens de uma divisão antes de removê-la ou reduzir sua capacidade. O modelo de aljava define peso de 0,9 kg e espaço extradimensional.</p>
                      </>}
                    </section>}
                    {isBagOfHoldingItem(draft) ? <p className="text-xs text-textMuted sm:col-span-2">A Bolsa Mágica possui capacidade canônica protegida.</p> : null}
                  </div>
                ) : null}
              </section>

</div></div>
            <div hidden={section!=="properties"}><div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_90px_110px]">              <label className="flex items-start gap-2 rounded-lg border border-border bg-bg-subtle p-3 text-xs text-text md:col-span-3">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={draft.magicItem === true}
                  disabled={draft.kind === "currency"}
                  onChange={(event) =>
                    patch((current) => ({
                      ...current,
                      magicItem: event.target.checked,
                      requiresAttunement: event.target.checked
                        ? current.requiresAttunement ?? false
                        : false,
                    }))
                  }
                />
                <span>
                  <span className="font-medium text-textH">Item mágico</span>
                  <span className="mt-0.5 block text-textMuted">
                    Permite filtrar o item como mágico e habilita a opção de exigir sintonia.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 rounded-lg border border-border bg-bg-subtle p-3 text-xs text-text md:col-span-3">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={draft.requiresAttunement === true}
                  disabled={!draft.magicItem || draft.kind === "currency"}
                  onChange={(event) =>
                    patch((current) => ({
                      ...current,
                      requiresAttunement: event.target.checked,
                    }))
                  }
                />
                <span>
                  <span className="font-medium text-textH">Requer sintonia</span>
                  <span className="mt-0.5 block text-textMuted">
                    O item poderá ocupar um dos três espaços de sintonia do personagem.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 rounded-lg border border-border bg-bg-subtle p-3 text-xs text-text md:col-span-3">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={canItemGoInPocket(draft)}
                  disabled={automaticPocket || blockedFromPocket}
                  onChange={(event) =>
                    patch((current) => ({
                      ...current,
                      pocketable: event.target.checked,
                    }))
                  }
                />
                <span>
                  <span className="font-medium text-textH">Cabe no bolso</span>
                  <span className="mt-0.5 block text-textMuted">
                    {automaticPocket
                      ? "Esta categoria sempre pode ser guardada no bolso."
                      : blockedFromPocket
                        ? "Esta categoria não pode ser colocada no bolso."
                        : "Marque para permitir que este item seja colocado no bolso."}
                  </span>
                </span>
              </label>

</div></div>
            <div hidden={section!=="notes"}><div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_90px_110px]">              <label className="grid min-w-0 gap-2 md:col-span-3">
                <span className="text-xs text-text">Descrição</span>
                <Textarea
                  rows={2}
                  value={draft.desc ?? ""}
                  onChange={(event) =>
                    patch((current) => ({
                      ...current,
                      desc: event.target.value,
                    }))
                  }
                />
              </label>

              <label className="grid min-w-0 gap-2 md:col-span-3">
                <span className="text-xs text-text">Notas</span>
                <Textarea
                  rows={2}
                  value={draft.notes ?? ""}
                  onChange={(event) =>
                    patch((current) => ({
                      ...current,
                      notes: event.target.value,
                    }))
                  }
                />
              </label>

</div></div>
            <div hidden={section!=="mechanics"}><div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_90px_110px]">              <CustomItemTypesFields
                item={draft}
                systems={customSystems}
                compendiumItems={(creationEditor?.draft?.itemCompendium ?? []).flatMap((entry) => entry.item ? [entry.item] : [])}
                campaignId={campaignId}
                onChange={(next) => setDraft(next)}
              />

              {draft.kind === "equipment" || draft.kind === "shield" ? (
                <EquipmentFields item={draft} onUpdate={patch} />
              ) : draft.kind !== "currency" && draft.kind !== "scroll" ? (
                <div className="grid gap-3 md:col-span-3 rounded-xl border border-border bg-bg-subtle p-3">
                  <div>
                    <div className="text-xs font-semibold text-textH">
                      Magias enquanto estiver ativo
                    </div>
                    <p className="mt-1 text-[11px] leading-5 text-textMuted">
                      Estas magias ficam disponíveis quando o item estiver sendo
                      segurado na mão. O item não precisa ser uma arma nem ter o tipo
                      Equipamento.
                    </p>
                  </div>
                  <EquipmentSpellsFields item={draft} onUpdate={patch} />
                </div>
              ) : null}
              {draft.kind === "scroll" ? (
                <ScrollSpellFields item={draft} onUpdate={patch} />
              ) : null}
              {draft.kind === "consumable" ? (
                <ConsumableFields item={draft} onUpdate={patch} />
              ) : null}
              {draft.kind === "throwable" ? (
                <ThrowableFields item={draft} onUpdate={patch} />
              ) : null}
              {draft.kind === "supply" ? (
                <SupplyFields item={draft} onUpdate={patch} />
              ) : null}
</div></div>

            <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 border-t border-border bg-bg-elevated py-2 sm:flex-row sm:justify-end">
              <Button size="sm" variant="secondary" onClick={onClose}>
                Cancelar
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={!draft.name.trim() || (draft.kind === "scroll" && !draft.scrollSpellIndex)}
                onClick={() => onSave(normalizeEditorItem(draft))}
              >
                {saveLabel}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}

function ItemKindButtons({
  value,
  customSystems,
  customTypes,
  onChange,
  onToggleCustomType,
}: {
  value: ItemKind
  customSystems: ReturnType<typeof useCustomSystemDefinitions>
  customTypes: Record<string,string[]>
  onChange: (value: ItemKind) => void
  onToggleCustomType: (systemId:string,typeId:string) => void
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {ITEM_KIND_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          className={
            value === option.value
              ? "rounded-md border border-accentBorder bg-accentBg px-2 py-2 text-xs font-medium text-textH"
              : "rounded-md border border-border px-2 py-2 text-xs text-text hover:bg-[color:var(--social-bg)]"
          }
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
      {customSystems.flatMap(system=>(system.itemTypes??[]).map(type=>({system,type}))).map(({system,type}) => {
        const selected=(customTypes[system.id]??[]).includes(type.id)
        return <button
          key={`custom:${system.id}:${type.id}`}
          type="button"
          className={selected
            ? "rounded-md border border-accentBorder bg-accentBg px-2 py-2 text-xs font-medium text-textH"
            : "rounded-md border border-border px-2 py-2 text-xs text-text hover:bg-[color:var(--social-bg)]"}
          onClick={()=>onToggleCustomType(system.id,type.id)}
        >
          {type.name}
        </button>
      })}
    </div>
  )
}

function selectCustomItemType(item:Itemmable,systemId:string,typeId:string):Itemmable {
  return {
    ...updateItemKind(item, "common"),
    customSystemTypes: { [systemId]: [typeId] },
  }
}

function updateItemKind(item: Itemmable, kind: ItemKind): Itemmable {
  if (kind === "equipment") {
    return withEquipmentDefaults(item, item.equipSlot ?? "weapon")
  }
  if (kind === "shield") return withShieldDefaults(item)
  if (kind === "consumable") return withConsumableDefaults(item)
  if (kind === "scroll") return { ...item, kind: "scroll", magicItem: true, pocketable: true, equippable: false, equipSlot: undefined, scrollSpellIndex: item.scrollSpellIndex ?? "", scrollCastingAttribute: item.scrollCastingAttribute ?? "int" }
  if (kind === "throwable") return withThrowableDefaults(item)
  if (kind === "supply") return withSupplyDefaults(item)
  if (kind === "currency") {
    return normalizeCurrencyItem({
      ...item,
      kind: "currency",
      currencyType: "gold",
      quantity: Math.max(1, Math.trunc(Number(item.quantity) || 1)),
    } as CurrencyItem)
  }

  return {
    ...item,
    kind,
    equippable: false,
    equipSlot: undefined,
    pocketable: getDefaultPocketableForKind(kind),
    insideBagOfHolding: false,
  }
}

function currencyTypeOf(item: Itemmable): CurrencyType {
  const value = (item as Partial<CurrencyItem>).currencyType
  return isCurrencyType(value) ? value : "gold"
}

function changeCurrencyType(
  item: Itemmable,
  currencyType: CurrencyType,
): Itemmable {
  return normalizeCurrencyItem({
    ...item,
    kind: "currency",
    currencyType,
  } as CurrencyItem)
}

function normalizeEditorItem(item: Itemmable): Itemmable {
  const normalized = normalizeItemText(item)
  return normalized.kind === "currency"
    ? normalizeCurrencyItem(normalized)
    : normalized
}


function CustomItemTypesFields({item,systems,compendiumItems,campaignId,onChange}:{item:Itemmable;systems:ReturnType<typeof useCustomSystemDefinitions>;compendiumItems:Itemmable[];campaignId?:string;onChange:(item:Itemmable)=>void}) {
  const assigned=item.customSystemTypes??{}
  const active=systems.flatMap(system=>(system.itemTypes??[]).filter(type=>(assigned[system.id]??[]).includes(type.id)).map(type=>({system,type})))
  if(!active.length) return null
  return <div className="grid gap-3 md:col-span-3">
    {active.map(({system,type})=><div key={"fields:"+system.id+":"+type.id} className="grid gap-2 rounded-lg border border-border bg-bg-subtle p-3">
      <strong className="text-xs text-textH">{type.name}</strong>
      <CustomItemFieldList fields={type.fields} value={(item.customSystemData?.[system.id]??{}) as Record<string,unknown>} systemId={system.id} compendiumItems={compendiumItems} campaignId={campaignId} onChange={value=>onChange({...item,customSystemData:{...(item.customSystemData??{}),[system.id]:value}})}/>
    </div>)}
  </div>
}

function CustomItemFieldList({fields,value,systemId,compendiumItems,campaignId,onChange}:{fields:CustomFieldDefinition[];value:Record<string,unknown>;systemId:string;compendiumItems:Itemmable[];campaignId?:string;onChange:(value:Record<string,unknown>)=>void}) {
  const set=(id:string,next:unknown)=>onChange({...value,[id]:next})
  return <div className="grid gap-2">{fields.map(field=>{
    if(field.type==="text"||field.type==="richText") return <label key={field.id} className="grid gap-1 text-xs text-text"><span>{field.name}</span><Input value={String(value[field.id]??"")} onChange={e=>set(field.id,e.target.value)}/></label>
    if(field.type==="number") return <label key={field.id} className="grid gap-1 text-xs text-text"><span>{field.name}</span><Input type="number" value={Number(value[field.id]??field.defaultValue??0)} onChange={e=>set(field.id,Number(e.target.value)||0)}/></label>
    if(field.type==="boolean") return <label key={field.id} className="inline-flex items-center gap-2 text-xs text-text"><input type="checkbox" checked={value[field.id]===true} onChange={e=>set(field.id,e.target.checked)}/><span>{field.name}</span></label>
    if(field.type==="reference") return <ItemReferenceInput key={field.id} label={field.name} targets={field.targets??[]} value={value[field.id]} systemId={systemId} items={compendiumItems} campaignId={campaignId} onChange={next=>set(field.id,next)}/>
    if(field.type==="quantityReference") {
      const rows=Array.isArray(value[field.id])?value[field.id] as Array<{reference?:unknown;quantity?:number}>:[]
      return <div key={field.id} className="grid gap-2"><span className="text-xs text-text">{field.name}</span>{rows.map((row,index)=><div key={index} className="grid grid-cols-[1fr_90px_auto] gap-2"><ItemReferenceInput label="" targets={field.targets} value={row.reference} systemId={systemId} items={compendiumItems} campaignId={campaignId} onChange={reference=>set(field.id,rows.map((r,i)=>i===index?{...r,reference}:r))}/><Input type="number" min={field.minimumQuantity??1} value={row.quantity??1} onChange={e=>set(field.id,rows.map((r,i)=>i===index?{...r,quantity:Math.max(field.minimumQuantity??1,Number(e.target.value)||1)}:r))}/><Button size="sm" variant="secondary" onClick={()=>set(field.id,rows.filter((_,i)=>i!==index))}>Remover</Button></div>)}<Button size="sm" variant="secondary" onClick={()=>set(field.id,[...rows,{reference:null,quantity:field.minimumQuantity??1}])}>Adicionar</Button></div>
    }
    if(field.type==="collectionGroup") {
      const rows=Array.isArray(value[field.id])?value[field.id] as Record<string,unknown>[]:[]
      return <div key={field.id} className="grid gap-2"><span className="text-xs text-text">{field.name}</span>{rows.map((row,index)=><div key={index} className="grid gap-2 rounded border border-border p-2"><CustomItemFieldList fields={field.fields} value={row} systemId={systemId} compendiumItems={compendiumItems} campaignId={campaignId} onChange={next=>set(field.id,rows.map((r,i)=>i===index?next:r))}/><Button size="sm" variant="secondary" onClick={()=>set(field.id,rows.filter((_,i)=>i!==index))}>Remover</Button></div>)}<Button size="sm" variant="secondary" onClick={()=>set(field.id,[...rows,{}])}>Adicionar</Button></div>
    }
    return null
  })}</div>
}

function ItemReferenceInput({label,targets,value,systemId,items,campaignId,onChange}:{label:string;targets:CustomReferenceSource[];value:unknown;systemId:string;items:Itemmable[];campaignId?:string;onChange:(value:JsonValue)=>void}) {
  const [pickerOpen,setPickerOpen]=useState(false)
  const typeTarget=targets.find(target=>target.type==="itemType")
  const accepts=(candidate:Itemmable)=>!typeTarget||!("itemTypeId" in typeTarget)||(candidate.customSystemTypes?.[typeTarget.systemId??systemId]??[]).includes(typeTarget.itemTypeId)
  const filtered=items.filter(accepts)
  const ref=value&&typeof value==="object"&&!Array.isArray(value)?value as {itemId?:unknown;name?:unknown}:null
  const currentId=ref?.itemId?String(ref.itemId):""
  const current=filtered.find(item=>(item.compendiumItemId??item.id)===currentId)
  const currentName=current?.name??(typeof ref?.name==="string"?ref.name:"")
  const choose=(selected:Itemmable)=>onChange({type:"compendiumItem",itemId:selected.compendiumItemId??selected.id,name:selected.name,item:JSON.parse(JSON.stringify(selected))} as JsonValue)
  return <label className="grid gap-1 text-xs text-text">{label?<span>{label}</span>:null}
    <Button size="sm" variant="secondary" className="h-10 w-full justify-between" onClick={()=>setPickerOpen(true)}>{currentName||"Selecionar..."}</Button>
    {!campaignId&&filtered.length?<SharedSelect className="h-10" value={currentId} onChange={e=>{const selected=filtered.find(item=>(item.compendiumItemId??item.id)===e.target.value);if(selected)choose(selected)}}><option value="">Selecionar...</option>{filtered.map(candidate=><option key={candidate.compendiumItemId??candidate.id} value={candidate.compendiumItemId??candidate.id}>{candidate.name}</option>)}</SharedSelect>:null}
    {campaignId?<CompendiumItemPickerDialog open={pickerOpen} campaignId={campaignId} onClose={()=>setPickerOpen(false)} itemFilter={accepts} onSelect={selected=>{choose(selected);setPickerOpen(false)}}/>:null}
  </label>
}
