import { getPartyDepots, getDailyDepotSupplies } from "../../../models/items/PartyDepot"
import { useOptionalCharacterContext } from "../../../contexts/characterContext"
import {
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import { Coffee, Moon, Sparkles, X } from "lucide-react"

import { Button } from "../../../components/ui/Button"
import { usePartyInventorySettings } from "../../../contexts/partyInventorySettingsContext"
import { Input } from "../../../components/ui/Input"
import { getShortRestHealingBounds, normalizeCampaignRestRules, resolveSpellRecoveryInterval, rollShortRestHealing } from "../../../shared/rest/campaignRestRules"
import { useOptionalSessionRuntime } from "../../session-runtime/useSessionRuntime"
import type {
  SessionDieSides,
  SessionHitDiceState,
  SessionRestOperation,
} from "../../session-runtime/sessionProtocol"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import {
  takeShortRest,
  type HitDiceConsumption,
} from "../../../models/characters/characterRest"
import type { DieSides } from "../../../models/dice/Die"
import type { Itemmable } from "../../../models/items/item"
import {
  isSupplyItem,
  type SupplyItem,
} from "../../../models/items/SupplyItem"
import {
  createAutomaticLongRestSelection,
  getLongRestSupplyRequirements,
  getSupplySelectionTotals,
  getTotalSupplyPortions,
  hasEnoughLongRestSupplies,
  type LongRestSupplySelection,
} from "../../../models/supplies/partySupply"
import {
  formatSupplyPhysicalAmount,
  normalizeLongRestSupplySettings,
  type LongRestSupplyResourceRule,
  type LongRestSupplySettings,
} from "../../../shared/rest/longRestSupplySettings"

const DIE_ORDER: DieSides[] = [
  "d2",
  "d3",
  "d4",
  "d6",
  "d8",
  "d10",
  "d12",
  "d20",
  "d100",
]

const QUANTITY_STEP = 1
const PERCENTAGE_STEPS = [0, 25, 50, 75, 100] as const
const PORTION_EPSILON = 0.000001

type BarrelSelection = {
  quantity: number
  percentage: number
}

type Props = {
  compact?: boolean
  character: CharacterTemplate
  partyInventory: Itemmable[]
  updateCharacter: (
    characterId: string,
    updater: (character: CharacterTemplate) => CharacterTemplate,
  ) => void
  completeLongRest: (
    characterId: string,
    selection: LongRestSupplySelection[],
  ) => void
}

export function CharacterRestControls({
  character,
  partyInventory,
  updateCharacter,
  completeLongRest,
  compact = false,
}: Props) {
  const runtime = useOptionalSessionRuntime()
  const localCharacters = useOptionalCharacterContext()
  const { inventoryAccessible: localPartyInventoryAccessible } =
    usePartyInventorySettings()
  const [shortRestOpen, setShortRestOpen] = useState(false)
  const [longRestOpen, setLongRestOpen] = useState(false)
  const characterId = character.get("id")
  const recoveryRules = normalizeCampaignRestRules(runtime?.runtimeConfigSnapshot?.config.restRules)
  const restInterval = resolveSpellRecoveryInterval(recoveryRules, character.get("sheet").classes?.reduce((sum, entry) => sum + entry.level, 0) ?? 0)
  const spellRecovery = character.get("magic")?.longRestSpellRecovery
  const spellRecoveryProgress = spellRecovery?.interval === restInterval
    ? spellRecovery.completed
    : 0
  const hasSpentSpellSlots = Object.values(character.getSpellSlots()).some(slot => slot && slot.current < slot.max)
  const authoritativeHitDice = runtime?.hpByCharacterId[characterId]?.hitDice
  const longRestSupplySettings = normalizeLongRestSupplySettings(
    runtime?.runtimeConfigSnapshot?.config.longRestSupplies,
  )
  const supplyState = useMemo(() => runtime?.inventoryState ?? localCharacters?.partyDepotState ?? { partyInventory, partyInventoryAccessible: localPartyInventoryAccessible }, [runtime?.inventoryState, localCharacters?.partyDepotState, partyInventory, localPartyInventoryAccessible])
  const partyInventoryAccessible = getPartyDepots(supplyState).some(depot => depot.visibility !== "master" && depot.accessible && depot.useForDailySupplies)
  const sharedRestSupplies = useMemo(() => getDailyDepotSupplies(supplyState), [supplyState])
  const longRestInventory = partyInventoryAccessible ? sharedRestSupplies : character.get("inventory")

  function completeShortRest(
    hitDiceConsumption: HitDiceConsumption,
    physicalHealing?: number,
  ) {
    if (runtime) {
      if (runtime.status === "connected") {
        runtime.dispatchHpOperation({
          type: "character.rest.short",
          characterId,
          healing: physicalHealing ?? 0,
          rollHitDice: physicalHealing === undefined,
          hitDiceConsumption: Object.fromEntries(
            Object.entries(hitDiceConsumption).map(([side, amount]) => [
              side as SessionDieSides,
              Math.max(0, Math.trunc(amount ?? 0)),
            ]),
          ),
        })
      } else {
        console.warn("[session-runtime] Short rest ignored by the authoritative session server while disconnected.")
      }
    } else {
      updateCharacter(characterId, (current) =>
        takeShortRest(current, rollShortRestHealing(
          hitDiceConsumption,
          current.getEffectiveAttributeModifier("con"),
          sides => 1 + Math.floor(Math.random() * sides),
          recoveryRules.formulas?.shortHealing,
        ), hitDiceConsumption),
      )
    }

    setShortRestOpen(false)
  }

  function confirmLongRest(selection: LongRestSupplySelection[]) {
    if (runtime) {
      if (runtime.status === "connected") {
        const requirements = getLongRestSupplyRequirements(
          character.get("sheet").race,
          longRestSupplySettings,
        )
        const totals = getSupplySelectionTotals(longRestInventory, selection)
        const recovery =
          !longRestSupplySettings.enabled
          || hasEnoughLongRestSupplies(totals, requirements)
            ? "full" as const
            : "partial" as const
        const operation = {
          type: "character.rest.long" as const,
          characterId,
          recovery,
          selection,
        } satisfies SessionRestOperation & {
          type: "character.rest.long"
          selection: LongRestSupplySelection[]
        }
        runtime.dispatchHpOperation(operation)
      } else {
        console.warn("[session-runtime] Long rest ignored by the authoritative session server while disconnected.")
      }
    } else {
      completeLongRest(characterId, selection)
    }
    setLongRestOpen(false)
  }

  function grantResourceFreeLongRest() {
    if (!runtime || runtime.role !== "MASTER") return

    if (runtime.status !== "connected") {
      console.warn(
        "[session-runtime] Resource-free long rest ignored while the authoritative session server is disconnected.",
      )
      return
    }

    runtime.dispatchHpOperation({
      type: "character.rest.long",
      characterId,
      recovery: "full",
      selection: [],
      resourceFree: true,
    })
    setLongRestOpen(false)
  }

  return (
    <>
      <section className={compact ? "grid gap-2 border-t border-border pt-2" : "flex flex-col gap-3 rounded-xl border border-border bg-bg p-3 shadow-theme-sm sm:flex-row sm:items-center sm:justify-between"}>
        <div>
          <h2 className={compact ? "text-[10px] font-semibold uppercase tracking-wide text-textMuted" : "text-sm font-semibold text-textH"}>Descanso</h2>
          {!compact && <p className="mt-0.5 text-[11px] text-textMuted">
            Recupere vida, dados de vida, habilidades e recursos mágicos.
          </p>}
        </div>

        <div className={compact ? "grid grid-cols-1 gap-1.5 min-[440px]:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2" : "flex flex-wrap gap-2"}>
          <Button size="sm" variant="secondary" onClick={() => setShortRestOpen(true)}>
            <Coffee className="h-4 w-4" />
            Descanso curto
          </Button>
          <Button size="sm" variant="primary" onClick={() => setLongRestOpen(true)}>
            <Moon className="h-4 w-4" />
            Descanso longo
          </Button>
          {runtime?.role === "MASTER" ? (
            <Button
              size="sm"
              variant="secondary"
              className={compact ? "col-span-full" : undefined}
              disabled={runtime.status !== "connected"}
              title="Concede um descanso longo completo sem consumir comida, água ou outros suprimentos."
              onClick={grantResourceFreeLongRest}
            >
              <Sparkles className="h-4 w-4" />
              Conceder descanso sem recursos
            </Button>
          ) : null}
        </div>
      </section>

      <ShortRestDialog
        open={shortRestOpen}
        character={character}
        authoritativeHitDice={authoritativeHitDice}
        unavailable={Boolean(runtime && runtime.status !== "connected")}
        usePhysicalDice={runtime?.runtimeConfigSnapshot?.config.diceRollingEnabled === false}
        healingFormula={recoveryRules.formulas?.shortHealing}
        onClose={() => setShortRestOpen(false)}
        onConfirm={completeShortRest}
      />

      <LongRestDialog
        open={longRestOpen}
        character={character}
        partyInventory={longRestInventory}
        settings={longRestSupplySettings}
        spellRecoveryProgress={hasSpentSpellSlots && (recoveryRules.spellSlots !== "none" || recoveryRules.formulas?.spellSlots?.trim())
          && restInterval > 1
          ? `${spellRecoveryProgress}/${restInterval} descansos completos para recuperar espaços de magia.`
          : undefined}
        inventorySource={
          partyInventoryAccessible ? "group" : "character"
        }
        onClose={() => setLongRestOpen(false)}
        onConfirm={confirmLongRest}
      />
    </>
  )
}

function ShortRestDialog({
  open,
  character,
  authoritativeHitDice,
  unavailable,
  usePhysicalDice,
  healingFormula,
  onClose,
  onConfirm,
}: {
  open: boolean
  character: CharacterTemplate
  authoritativeHitDice?: SessionHitDiceState
  unavailable: boolean
  usePhysicalDice: boolean
  healingFormula?: string
  onClose: () => void
  onConfirm: (selection: HitDiceConsumption, physicalHealing?: number) => void
}) {
  const [selection, setSelection] = useState<HitDiceConsumption>({})
  const [physicalHealing, setPhysicalHealing] = useState("")
  const constitutionModifier = character.getEffectiveAttributeModifier("con")
  const localHitDice = character.get("sheet").HP.hitDice
  const available = DIE_ORDER.flatMap(side => {
    const current = authoritativeHitDice
      ? authoritativeHitDice[side]?.current ?? 0
      : localHitDice[side]?.current.quantity ?? 0
    return current > 0 ? [{ side, current }] : []
  })
  const dice = Object.fromEntries(available.map(({ side, current }) => [
    side, Math.min(current, selection[side] ?? 0),
  ]))
  const total = Object.values(dice).reduce((sum, amount) => sum + amount, 0)
  const { min: minHealing, max: maxHealing } = usePhysicalDice
    ? getShortRestHealingBounds(dice, constitutionModifier, healingFormula)
    : { min: 0, max: 0 }
  const enteredHealing = Number(physicalHealing)
  const validPhysicalHealing = physicalHealing.trim() !== "" && Number.isInteger(enteredHealing)
    && enteredHealing >= minHealing && enteredHealing <= maxHealing

  if (!open) return null

  function close() {
    setSelection({})
    setPhysicalHealing("")
    onClose()
  }

  return (
    <ModalShell onClose={close} maxWidth="max-w-lg" fitContent>
      <DialogHeader
        id="short-rest-title"
        title="Descanso curto"
        description={usePhysicalDice
          ? "Escolha todos os dados antes de rolá-los fisicamente. Informe a cura total e confirme para concluir."
          : "Escolha todos os dados antes de confirmar. A confirmação rola o lote, aplica a cura e restaura os recursos de descanso curto."}
        onClose={close}
      />
      <div className="grid gap-3 py-4">
        {available.map(({ side, current }) => (
          <label key={side} className="flex items-center justify-between gap-3">
            <span className="text-sm text-textH">{side} · {current} disponíveis</span>
            <Input
              type="number"
              min={0}
              max={current}
              className="w-24 text-center"
              value={dice[side]}
              aria-label={`Quantidade de dados ${side}`}
              onChange={(event) => {
                const count = Math.max(0, Math.min(current, Math.trunc(Number(event.target.value) || 0)))
                setSelection(value => ({ ...value, [side]: count }))
                setPhysicalHealing("")
              }}
            />
          </label>
        ))}
        <p className="text-xs text-textMuted">
          {total} dado(s) selecionado(s) · CON {constitutionModifier >= 0 ? "+" : ""}{constitutionModifier} por dado
        </p>
        {usePhysicalDice && total > 0 ? (
          <label className="grid gap-1 text-sm text-textH">
            Cura total dos dados físicos
            {healingFormula?.trim() ? <code>{healingFormula}</code> : null}
            <Input type="number" min={minHealing} max={maxHealing} value={physicalHealing}
              onChange={event => setPhysicalHealing(event.target.value)} />
          </label>
        ) : null}
      </div>
      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Button size="sm" variant="secondary" onClick={close}>Cancelar</Button>
        <Button size="sm" variant="primary" disabled={unavailable || usePhysicalDice && total > 0 && !validPhysicalHealing}
          onClick={() => {
            onConfirm(dice, usePhysicalDice ? (total ? enteredHealing : 0) : undefined)
            close()
          }}>
          {total && !usePhysicalDice ? "Rolar e concluir" : "Concluir descanso"}
        </Button>
      </div>
    </ModalShell>
  )
}

function LongRestDialog({
  open,
  character,
  partyInventory,
  settings,
  spellRecoveryProgress,
  inventorySource,
  onClose,
  onConfirm,
}: {
  open: boolean
  character: CharacterTemplate
  partyInventory: Itemmable[]
  settings: LongRestSupplySettings
  spellRecoveryProgress?: string
  inventorySource: "group" | "character"
  onClose: () => void
  onConfirm: (selection: LongRestSupplySelection[]) => void
}) {
  const requirements = useMemo(
    () => getLongRestSupplyRequirements(character.get("sheet").race, settings),
    [character, settings],
  )
  const supplies = useMemo(
    () => partyInventory.filter(
      (item): item is SupplyItem =>
        isSupplyItem(item) && item.supplyCategory !== "other" && getTotalSupplyPortions(item) > 0,
    ),
    [partyInventory],
  )
  const [portionsByItem, setPortionsByItem] = useState<Record<string, number>>({})
  const [barrelSelectionByItem, setBarrelSelectionByItem] = useState<Record<string, BarrelSelection>>({})

  useEffect(() => {
    if (!open) return
    const automaticSelection = createAutomaticLongRestSelection(partyInventory, requirements)
    setPortionsByItem(selectionToPortions(automaticSelection))
    setBarrelSelectionByItem(selectionToBarrelSelections(automaticSelection, supplies))
  }, [open, partyInventory, requirements, supplies])

  const selection = useMemo<LongRestSupplySelection[]>(
    () => supplies.map((item) => {
      const available = getTotalSupplyPortions(item)
      if (isBarrelSupply(item)) {
        const barrelSelection = barrelSelectionByItem[item.id] ?? { quantity: 0, percentage: 100 }
        return {
          itemId: item.id,
          portions: Math.min(available, Math.max(0, barrelSelection.quantity * (barrelSelection.percentage / 100))),
        }
      }
      return {
        itemId: item.id,
        portions: Math.min(available, Math.max(0, portionsByItem[item.id] ?? 0)),
      }
    }).filter((entry) => entry.portions > 0),
    [barrelSelectionByItem, portionsByItem, supplies],
  )

  const totals = useMemo(() => getSupplySelectionTotals(partyInventory, selection), [partyInventory, selection])
  if (!open) return null

  const enoughSupplies =
    !settings.enabled || hasEnoughLongRestSupplies(totals, requirements)
  const isPartial = settings.enabled && !enoughSupplies
  const restBlocked =
    isPartial && settings.shortageMode === "block"

  function setDirectQuantity(item: SupplyItem, value: number) {
    const quantity = clampWholeQuantity(value, getTotalSupplyPortions(item))
    setPortionsByItem((current) => ({ ...current, [item.id]: quantity }))
  }

  function setBarrelQuantity(item: SupplyItem, value: number) {
    const quantity = clampWholeQuantity(value, getTotalSupplyPortions(item))
    setBarrelSelectionByItem((current) => ({
      ...current,
      [item.id]: { quantity, percentage: current[item.id]?.percentage ?? 100 },
    }))
  }

  function setBarrelPercentage(item: SupplyItem, value: number) {
    const percentage = Math.max(0, Math.min(100, Math.round(value / 25) * 25))
    setBarrelSelectionByItem((current) => ({
      ...current,
      [item.id]: { quantity: current[item.id]?.quantity ?? 0, percentage },
    }))
  }

  function autoSelect() {
    const automaticSelection = createAutomaticLongRestSelection(partyInventory, requirements)
    setPortionsByItem(selectionToPortions(automaticSelection))
    setBarrelSelectionByItem(selectionToBarrelSelections(automaticSelection, supplies))
  }

  function clearSelection() {
    setPortionsByItem({})
    setBarrelSelectionByItem({})
  }

  function resetAndClose() {
    clearSelection()
    onClose()
  }

  function confirm() {
    if (restBlocked) return
    onConfirm(settings.enabled ? selection : [])
    clearSelection()
  }

  return (
    <ModalShell onClose={resetAndClose} maxWidth="max-w-2xl">
      <DialogHeader
        id="long-rest-title"
        title="Preparar descanso longo"
        description={
          settings.enabled
            ? inventorySource === "group"
              ? "Selecione comida e bebida do inventário do grupo para cumprir as regras de descanso desta campanha."
              : "O inventário do grupo está inacessível. Este personagem só pode usar os suprimentos que carrega no próprio inventário."
            : "Esta campanha não exige suprimentos para completar um descanso longo."
        }
        onClose={resetAndClose}
      />

      <div className="grid min-h-0 gap-4 overflow-y-auto py-4 pr-1">
        {spellRecoveryProgress ? <p className="text-sm text-textMuted">{spellRecoveryProgress}</p> : null}
        {settings.enabled ? (
          <div className="grid gap-3">
            {settings.food.enabled ? (
              <SupplyBalanceBar
                label={settings.food.label}
                required={requirements.foodPortions}
                selected={totals.selectedFoodPortions}
                rule={settings.food}
              />
            ) : null}
            {settings.drink.enabled ? (
              <SupplyBalanceBar
                label={settings.drink.label}
                required={requirements.drinkPortions}
                selected={totals.selectedDrinkPortions}
                rule={settings.drink}
              />
            ) : null}
          </div>
        ) : (
          <div className="rounded-xl border border-accentBorder bg-accentBg p-3 text-xs leading-5 text-textH">
            Nenhum suprimento será consumido neste descanso longo.
          </div>
        )}

        {settings.enabled ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button className="w-full sm:w-auto" size="sm" variant="secondary" onClick={clearSelection}>Limpar seleção</Button>
          <Button className="w-full sm:w-auto" size="sm" variant="secondary" onClick={autoSelect}>Seleção automática</Button>
        </div>
        ) : null}

        {settings.enabled && supplies.length > 0 ? (
          <div className="grid gap-2">
            {supplies.map((item) => {
              const available = getTotalSupplyPortions(item)
              const isBarrel = isBarrelSupply(item)
              const directQuantity = Math.min(available, Math.max(0, portionsByItem[item.id] ?? 0))
              const barrelSelection = barrelSelectionByItem[item.id] ?? { quantity: 0, percentage: 100 }
              const selectedPortionsForBarrel = Math.min(available, Math.max(0, barrelSelection.quantity))
              const percentage = barrelSelection.percentage
              const consumedPortions = isBarrel ? selectedPortionsForBarrel * (percentage / 100) : directQuantity

              return (
                <div key={item.id} className="grid min-w-0 gap-4 rounded-xl border border-border bg-bg-subtle p-3">
                  <div className="min-w-0">
                    <div className="break-words text-sm font-semibold text-textH">{item.name || "Suprimento sem nome"}</div>
                    <div className="mt-1 break-words text-[11px] leading-4 text-textMuted">
                      {supplyCategoryLabel(item)} • {formatPortions(available)} disponíveis
                      {formatItemPhysicalAvailability(item, available, settings)}
                    </div>
                  </div>

                  {isBarrel ? (
                    <>
                      <WholeQuantityControl label="Porções selecionadas" value={selectedPortionsForBarrel} maximum={available} onChange={(value) => setBarrelQuantity(item, value)} />
                      <label className="grid min-w-0 gap-2 border-t border-border pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-textH">Percentual das porções selecionadas</span>
                          <span className="rounded-md border border-border bg-bg px-2 py-1 font-semibold text-textH">{formatPercentage(percentage)}</span>
                        </div>
                        <input type="range" min={0} max={100} step={25} value={percentage} onChange={(event) => setBarrelPercentage(item, Number(event.target.value))} className="w-full cursor-pointer" />
                        <div className="flex justify-between text-[10px] text-textMuted">
                          {PERCENTAGE_STEPS.map((step) => <span key={step}>{step}%</span>)}
                        </div>
                      </label>
                      <div className="rounded-lg border border-accentBorder bg-accentBg px-3 py-2 text-xs text-textH">
                        Consumo resultante: {formatPortions(consumedPortions)}
                        <span className="ml-1 text-textMuted">({formatCompactNumber(selectedPortionsForBarrel)} × {formatPercentage(percentage)})</span>
                      </div>
                    </>
                  ) : (
                    <WholeQuantityControl label="Porções a consumir" value={directQuantity} maximum={available} onChange={(value) => setDirectQuantity(item, value)} />
                  )}
                </div>
              )
            })}
          </div>
        ) : settings.enabled ? (
          <div className="rounded-xl border border-dashed border-border bg-bg-subtle px-3 py-6 text-center text-xs leading-5 text-textMuted">
            O inventário do grupo não possui suprimentos disponíveis.
          </div>
        ) : null}

        {restBlocked ? (
          <div className="rounded-xl border border-danger bg-dangerBg p-3 text-xs leading-5 text-danger">
            Faltam suprimentos obrigatórios. Esta campanha bloqueia o descanso longo enquanto comida ou bebida estiverem abaixo do requisito.
          </div>
        ) : isPartial ? (
          <div className="rounded-xl border border-danger bg-dangerBg p-3 text-xs leading-5 text-danger">
            O suprimento selecionado está abaixo do necessário. O personagem recuperará metade dos recursos e ganhará 1 nível de exaustão.
          </div>
        ) : settings.enabled ? (
          <div className="rounded-xl border border-accentBorder bg-accentBg p-3 text-xs leading-5 text-textH">
            A seleção cobre os requisitos de comida e bebida para um descanso completo.
          </div>
        ) : null}
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
        <Button className="w-full sm:w-auto" size="sm" variant="secondary" onClick={resetAndClose}>Cancelar</Button>
        <Button
          className="w-full sm:w-auto"
          size="sm"
          variant="primary"
          disabled={restBlocked}
          onClick={confirm}
        >
          {restBlocked
            ? "Suprimentos insuficientes"
            : isPartial
              ? "Consumir e descansar parcialmente"
              : settings.enabled
                ? "Consumir e descansar"
                : "Concluir descanso"}
        </Button>
      </div>
    </ModalShell>
  )
}

function WholeQuantityControl({ label, value, maximum, onChange }: {
  label: string
  value: number
  maximum: number
  onChange: (value: number) => void
}) {
  return (
    <label className="grid min-w-0 gap-2">
      <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_110px] sm:items-end">
        <div className="min-w-0">
          <div className="text-xs font-medium text-textH">{label}</div>
          <div className="mt-1 text-[11px] text-textMuted">Máximo disponível: {formatCompactNumber(maximum)}</div>
        </div>
        <Input type="number" min={0} max={maximum} step={QUANTITY_STEP} value={value} className="text-center" onChange={(event) => onChange(Number(event.target.value) || 0)} />
      </div>
      <input type="range" min={0} max={maximum} step={QUANTITY_STEP} value={value} onChange={(event) => onChange(Number(event.target.value))} className="w-full cursor-pointer" />
      <div className="flex justify-between text-[10px] text-textMuted">
        <span>0</span><span>{formatCompactNumber(maximum / 2)}</span><span>{formatCompactNumber(maximum)}</span>
      </div>
    </label>
  )
}

function SupplyBalanceBar({
  label,
  required,
  selected,
  rule,
}: {
  label: string
  required: number
  selected: number
  rule: LongRestSupplyResourceRule
}) {
  const displayMaximum = Math.max(required * 1.5, selected, 1)
  const selectedWidth = Math.min(100, (selected / displayMaximum) * 100)
  const requiredPosition = Math.min(100, (required / displayMaximum) * 100)
  const difference = selected - required

  return (
    <section className="grid gap-3 rounded-xl border border-border bg-bg-subtle p-4">
      <div className="text-xs font-semibold text-textH">{label}</div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">
            Necessário
          </div>
          <div className="mt-1 text-xl font-bold text-textH">
            {formatPortions(required)}
          </div>
          <div className="text-[11px] text-textMuted">
            {formatSupplyPhysicalAmount(required, rule)}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">
            Selecionado
          </div>
          <div className="mt-1 text-xl font-bold text-textH">
            {formatPortions(selected)}
          </div>
          <div className="text-[11px] text-textMuted">
            {formatSupplyPhysicalAmount(selected, rule)}
          </div>
        </div>
      </div>
      <div className="relative h-4 overflow-hidden rounded-full bg-bg">
        <div
          className={
            difference < -PORTION_EPSILON
              ? "h-full rounded-full bg-danger"
              : "h-full rounded-full bg-accent"
          }
          style={{ width: `${selectedWidth}%` }}
        />
        <div
          aria-label="Quantidade necessária"
          className="absolute inset-y-0 w-0.5 bg-danger"
          style={{ left: `calc(${requiredPosition}% - 1px)` }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="text-textMuted">
          A linha vermelha marca o necessário para o descanso completo.
        </span>
        <span
          className={
            difference < -PORTION_EPSILON
              ? "font-semibold text-danger"
              : "font-semibold text-textH"
          }
        >
          {formatSupplyDifference(difference)}
        </span>
      </div>
    </section>
  )
}

function formatItemPhysicalAvailability(
  item: SupplyItem,
  portions: number,
  settings: LongRestSupplySettings,
): string {
  if (item.supplyCategory === "food") {
    return ` · ${formatSupplyPhysicalAmount(portions, settings.food)}`
  }
  if (item.supplyCategory === "drink") {
    return ` · ${formatSupplyPhysicalAmount(portions, settings.drink)}`
  }
  if (item.supplyCategory === "mixed") {
    return ` · ${formatSupplyPhysicalAmount(portions, settings.food)} + ${formatSupplyPhysicalAmount(portions, settings.drink)}`
  }
  return ""
}

function ModalShell({
  children,
  onClose,
  maxWidth,
  fitContent = false,
}: {
  children: ReactNode
  onClose: () => void
  maxWidth: string
  fitContent?: boolean
}) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-x-hidden bg-black/65 p-2 backdrop-blur-sm sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className={`grid max-h-[94vh] w-full min-w-0 ${maxWidth} overflow-hidden rounded-xl border border-border bg-bg-elevated p-3 text-text shadow-theme-lg sm:p-4 ${fitContent ? "h-fit auto-rows-max content-start" : ""}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>
  )
}

function selectionToPortions(selection: LongRestSupplySelection[]): Record<string, number> {
  return Object.fromEntries(selection.map((entry) => [entry.itemId, entry.portions]))
}

function selectionToBarrelSelections(selection: LongRestSupplySelection[], supplies: SupplyItem[]): Record<string, BarrelSelection> {
  const selectedByItem = new Map(selection.map((entry) => [entry.itemId, entry.portions]))
  return Object.fromEntries(
    supplies.filter(isBarrelSupply).map((item) => {
      const available = getTotalSupplyPortions(item)
      const selected = Math.min(available, Math.max(0, selectedByItem.get(item.id) ?? 0))
      if (selected > 0 && selected < 1 && available >= 1) {
        const percentage = Math.max(25, Math.min(100, Math.round(selected * 4) * 25))
        return [item.id, { quantity: 1, percentage }]
      }
      return [item.id, { quantity: Math.round(selected), percentage: 100 }]
    }),
  )
}

function isBarrelSupply(item: SupplyItem): boolean {
  return item.supplyPackage === "barrel" || item.supplyUnitsPerItem === 40
}

function clampWholeQuantity(value: number, maximum: number): number {
  const integerValue = Math.round(Number(value) || 0)
  return Math.max(0, Math.min(maximum, integerValue))
}

function supplyCategoryLabel(item: SupplyItem): string {
  if (item.supplyCategory === "food") return "Comida"
  if (item.supplyCategory === "drink") return "Bebida"
  if (item.supplyCategory === "mixed") return "Comida e bebida"
  return "Outro"
}

function formatSupplyDifference(difference: number): string {
  if (Math.abs(difference) <= PORTION_EPSILON) return "Quantidade exata"
  return difference < 0 ? `${formatPortions(Math.abs(difference))} abaixo` : `${formatPortions(difference)} acima`
}

function DialogHeader({ id, title, description, onClose }: { id: string; title: string; description: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
      <div className="min-w-0">
        <h2 id={id} className="break-words text-base font-semibold text-textH">{title}</h2>
        <p className="mt-1 max-w-full break-words text-xs leading-5 text-textMuted">{description}</p>
      </div>
      <button type="button" aria-label="Fechar" onClick={onClose} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-transparent text-textMuted transition-colors hover:border-border hover:bg-bg-subtle hover:text-textH">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

function formatPercentage(value: number): string {
  const normalized = Math.max(0, Math.min(100, value))
  return `${normalized.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`
}

function formatCompactNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toLocaleString("pt-BR", { maximumFractionDigits: 2 })
}

function formatPortions(value: number): string {
  const normalized = Math.max(0, value)
  const formatted = formatCompactNumber(normalized)
  return `${formatted} ${normalized === 1 ? "porção" : "porções"}`
}
