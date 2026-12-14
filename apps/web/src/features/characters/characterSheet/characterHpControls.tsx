import { HpSummaryGrid } from "../../../../../../packages/game-ui/src/HpSummaryGrid"
import { HpMaximumButton } from "../../../../../../packages/game-ui/src/HpMaximumButton"
import { HpActionButtons } from "../../../../../../packages/game-ui/src/HpActionButtons"
import { HpValue } from "../../../../../../packages/game-ui/src/HpValue"
import { Select as SharedSelect } from "../../../components/ui/Select"
import { useEffect, useState } from "react"

import { Button } from "../../../components/ui/Button"
import { Input } from "../../../components/ui/Input"
import { Modal } from "../../../components/ui/Modal"
import { useOptionalSessionRuntime } from "../../session-runtime/useSessionRuntime"
import { DICE_ROLL_RESULT_EVENT, requestD20Roll, rollModeFromEvent, rollModifierHint } from "../../../lib/diceRoller"
import type { SessionDiceRollResult } from "../../../shared/session-runtime/diceRollProtocol"
import { useCharacterWorkspace } from "../workspace/CharacterWorkspaceContext"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import {
  getCurrentMaxHp,
  getUnreducedEffectiveMaxHp,
  getBaseMaxHpForEffectiveTotal,
  restoreCurrentMaxHp,
  setCurrentMaxHp,
  setMaxHp,
} from "../../../models/characters/characterHp"
import {
  endConcentration,
  getConcentrationCondition,
} from "../../../models/characters/characterConcentration"
import { getEffectiveDamageAffinities } from "../../../models/characters/characterDamageAffinities"
import {
  DAMAGE_TYPE_OPTIONS,
  damageAffinityLabel,
  damageTypeLabel,
  resolveDamage,
  type DamageType,
} from "../../../models/combat/Damage"
import { GroupHitDice } from "./character_info/components/hitdice/groupHitDice"

type Props = {
  character: CharacterTemplate
  updateCharacter: (
    characterId: string,
    updater: (character: CharacterTemplate) => CharacterTemplate,
  ) => void
  compact?: boolean
}

type PendingCheck = {
  damage: number
  dc: number
  spellName?: string
}

type CharacterDamagePart = {
  id: string
  amount: number
  damageType?: DamageType
  magical: boolean
}

type HpModal = "heal" | "damage" | "maximum"
type HealingTarget = "current" | "temporary"

let damagePartSequence = 0

function createDamagePart(): CharacterDamagePart {
  damagePartSequence += 1
  return {
    id: `character-damage-part-${damagePartSequence}`,
    amount: 0,
    magical: false,
  }
}

export function CharacterHpControls({ character, updateCharacter, compact = false }: Props) {
  const { dispatchGameOperation, mode } = useCharacterWorkspace()
  const runtime = useOptionalSessionRuntime()
  const authoritativeHp = mode === "campaign" ? runtime : null
  const [modal, setModal] = useState<HpModal | null>(null)
  const [amountText, setAmountText] = useState("")
  const [realMaxText, setRealMaxText] = useState("")
  const [healingTarget, setHealingTarget] = useState<HealingTarget>("current")
  const [damageParts, setDamageParts] = useState<CharacterDamagePart[]>(() => [createDamagePart()])
  const [pendingCheck, setPendingCheck] = useState<PendingCheck | null>(null)
  const [concentrationRollRequestId, setConcentrationRollRequestId] = useState<string | null>(null)
  const [concentrationRollResult, setConcentrationRollResult] = useState<SessionDiceRollResult | null>(null)
  const [concentrationRollError, setConcentrationRollError] = useState<string | null>(null)
  const concentration = getConcentrationCondition(character)
  const characterId = character.get("id")
  const hp = character.get("sheet").HP
  const currentMax = getCurrentMaxHp(character)
  const effectiveMax = character.getEffectiveMaxHp()
  const realMaximum = getUnreducedEffectiveMaxHp(character)
  const effectiveDamageAffinities = getEffectiveDamageAffinities(character)
  const damageResolutions = damageParts.map((part) => ({
    part,
    resolution: resolveDamage(
      Math.max(0, Math.trunc(part.amount || 0)),
      part.damageType,
      effectiveDamageAffinities,
      { magical: part.magical },
    ),
  }))
  const requestedDamage = damageResolutions.reduce(
    (total, entry) => total + entry.resolution.requested,
    0,
  )
  const appliedDamage = damageResolutions.reduce(
    (total, entry) => total + entry.resolution.applied,
    0,
  )
  const absorbedTemporaryHp = Math.min(Math.max(0, hp.temporary), appliedDamage)
  const hpDamage = Math.max(0, appliedDamage - absorbedTemporaryHp)
  const resultingTemporaryHp = Math.max(0, hp.temporary - absorbedTemporaryHp)
  const resultingCurrentHp = Math.max(0, hp.current - hpDamage)

  useEffect(() => {
    if (!pendingCheck || !concentrationRollRequestId) return

    const receiveRoll = (event: Event) => {
      const result = (event as CustomEvent<SessionDiceRollResult>).detail
      if (result?.requestId !== concentrationRollRequestId
        || result.characterId !== characterId || result.kind !== "save") return
      setConcentrationRollResult(result)
      setConcentrationRollRequestId(null)
      setConcentrationRollError(null)
    }
    window.addEventListener(DICE_ROLL_RESULT_EVENT, receiveRoll)
    const timeout = window.setTimeout(() => {
      setConcentrationRollRequestId(null)
      setConcentrationRollError("A rolagem não foi confirmada pelo servidor. Tente novamente ou registre o resultado manualmente.")
    }, 20000)
    return () => {
      window.removeEventListener(DICE_ROLL_RESULT_EVENT, receiveRoll)
      window.clearTimeout(timeout)
    }
  }, [pendingCheck, concentrationRollRequestId, characterId])

  function closeConcentrationCheck() {
    setPendingCheck(null)
    setConcentrationRollRequestId(null)
    setConcentrationRollResult(null)
    setConcentrationRollError(null)
  }

  function rollConcentrationCheck(event: React.MouseEvent<HTMLButtonElement>) {
    if (!pendingCheck || concentrationRollRequestId || runtime?.status !== "connected") return
    setConcentrationRollResult(null)
    setConcentrationRollError(null)
    setConcentrationRollRequestId(requestD20Roll({
      characterId,
      label: `Concentração · CD ${pendingCheck.dc}`,
      source: { type: "save", attribute: "con" },
      mode: rollModeFromEvent(event.nativeEvent),
    }))
  }

  function parseAmount(value: string): number {
    return Math.max(0, Math.trunc(Number(value) || 0))
  }

  function sendAuthoritativeHp(operation: Parameters<NonNullable<typeof runtime>["dispatchHpOperation"]>[0]): boolean {
    if (!authoritativeHp) return false
    if (authoritativeHp.status !== "connected") {
      console.warn("[session-runtime] HP change ignored while the authoritative session server is disconnected.")
      return true
    }
    authoritativeHp.dispatchHpOperation(operation)
    return true
  }

  function openModal(next: HpModal) {
    setModal(next)
    setAmountText("")
    setRealMaxText(next === "maximum" ? String(realMaximum) : "")
    setHealingTarget("current")
    if (next === "damage") setDamageParts([createDamagePart()])
  }

  function closeModal() {
    setModal(null)
    setAmountText("")
    setRealMaxText("")
    setDamageParts([createDamagePart()])
  }

  function updateDamagePart(
    partId: string,
    updater: (part: CharacterDamagePart) => CharacterDamagePart,
  ) {
    setDamageParts((current) =>
      current.map((part) => (part.id === partId ? updater(part) : part)),
    )
  }

  function applyDamage() {
    const amount = appliedDamage
    if (requestedDamage <= 0) return

    const concentrationBeforeDamage = getConcentrationCondition(character)
    const concentrationDc = Math.max(10, Math.floor(amount / 2))

    if (amount > 0) {
      const runtimeHandled = sendAuthoritativeHp({
        type: "character.hp.damage",
        characterId,
        amount,
        requiresConcentrationCheck: Boolean(concentrationBeforeDamage),
        concentrationDc: concentrationBeforeDamage ? concentrationDc : undefined,
        concentrationSource: concentrationBeforeDamage?.source || undefined,
      })

      if (!runtimeHandled) {
        if (dispatchGameOperation) {
          dispatchGameOperation({
            type: "character.hp.damage",
            characterId,
            amount,
            requiresConcentrationCheck: Boolean(concentrationBeforeDamage),
            concentrationDc: concentrationBeforeDamage ? concentrationDc : undefined,
            concentrationSource: concentrationBeforeDamage?.source || undefined,
          })
        } else {
          updateCharacter(characterId, (current) => current.takeDamage(amount))
        }
      }
    }
    closeModal()

    if (concentrationBeforeDamage && amount > 0) {
      closeConcentrationCheck()
      setPendingCheck({
        damage: amount,
        dc: concentrationDc,
        spellName: concentrationBeforeDamage.source || undefined,
      })
    }
  }

  function applyHealing() {
    const amount = parseAmount(amountText)
    if (amount <= 0) return

    const runtimeHandled = sendAuthoritativeHp(
      healingTarget === "temporary"
        ? { type: "character.hp.temporary.add", characterId, amount }
        : { type: "character.hp.heal", characterId, amount },
    )

    if (!runtimeHandled) {
      updateCharacter(characterId, (current) => {
        if (healingTarget === "temporary") {
          return current.setTemporaryHp(current.get("sheet").HP.temporary + amount)
        }
        return current.heal(amount)
      })
    }
    closeModal()
  }

  function updateRealMaximum() {
    const nextMax = getBaseMaxHpForEffectiveTotal(character, Number(realMaxText))
    if (nextMax === null) return
    if (sendAuthoritativeHp({ type: "character.hp.max.set", characterId, value: nextMax })) return
    updateCharacter(characterId, (current) => {
      const base = getBaseMaxHpForEffectiveTotal(current, Number(realMaxText))
      return base === null ? current : setMaxHp(current, base)
    })
  }

  function changeCurrentMaximum(direction: "increase" | "reduce") {
    const amount = parseAmount(amountText)
    if (amount <= 0) return

    if (sendAuthoritativeHp({
      type: "character.hp.currentMax.adjust",
      characterId,
      amount: direction === "increase" ? amount : -amount,
    })) {
      setAmountText("")
      return
    }

    updateCharacter(characterId, (current) => {
      const base = getCurrentMaxHp(current)
      return setCurrentMaxHp(
        current,
        direction === "increase" ? base + amount : base - amount,
      )
    })
    setAmountText("")
  }

  function restoreMaximum() {
    if (!sendAuthoritativeHp({ type: "character.hp.currentMax.restore", characterId })) {
      updateCharacter(characterId, restoreCurrentMaxHp)
    }
    setAmountText("")
  }

  function failConcentration() {
    if (authoritativeHp?.status === "connected") {
      authoritativeHp.dispatchConcentrationOperation({
        type: "character.concentration.end",
        characterId,
        reason: "failed-save",
      })
    } else if (!authoritativeHp) {
      updateCharacter(characterId, endConcentration)
    } else {
      console.warn("[session-runtime] Concentration change ignored while the authoritative session server is disconnected.")
    }
    closeConcentrationCheck()
  }

  const amount = parseAmount(amountText)
  const realMaxValue = Number(realMaxText)
  const realMaxBase = modal === "maximum" ? getBaseMaxHpForEffectiveTotal(character, realMaxValue) : null

  return (
    <>
      <div className="grid gap-2">
        <div className="grid grid-cols-3 gap-2">
          <HpValue label="Vida atual" value={hp.current} tone={hp.current <= 0 ? "danger" : hp.current <= effectiveMax / 4 ? "danger" : hp.current <= effectiveMax / 2 ? "warning" : "success"} />
          <HpMaximumButton
            value={effectiveMax}
            reduced={currentMax < hp.max}
            onClick={() => openModal("maximum")}
          />
          <HpValue label="Vida temporária" value={hp.temporary} tone={hp.temporary > 0 ? "info" : undefined} />
        </div>

        <HpActionButtons compact={compact} onHeal={() => openModal("heal")} onDamage={() => openModal("damage")} />

        {compact ? (
          <div className="mt-1 border-t border-border pt-2">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-textMuted">
              Dados de vida
            </div>
            <GroupHitDice
              compact
              character={character}
              updateCharacter={updateCharacter}
            />
          </div>
        ) : null}
      </div>

      {modal === "heal" ? (
        <Modal title="Curar" onClose={closeModal} className="max-w-md">
          <div className="grid gap-4">
            <HpSummaryGrid>
              <HpValue variant="summary" label="Vida atual" value={hp.current} />
              <HpValue variant="summary" label="Vida temporária" value={hp.temporary} />
            </HpSummaryGrid>

            <label className="grid gap-1 text-xs text-textMuted">
              Valor da cura
              <Input
                autoFocus
                type="number"
                min={0}
                inputMode="numeric"
                value={amountText}
                placeholder="0"
                onChange={(event) => setAmountText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") applyHealing()
                }}
              />
            </label>

            <label className="grid gap-1 text-xs text-textMuted">
              Aplicar em
              <SharedSelect
                className="h-10 rounded-lg border border-border bg-bg px-3 text-sm text-textH"
                value={healingTarget}
                onChange={(event) => setHealingTarget(event.target.value as HealingTarget)}
              >
                <option value="current">Vida atual</option>
                <option value="temporary">Vida temporária</option>
              </SharedSelect>
            </label>

            <div className="flex justify-end border-t border-border pt-3">
              <Button variant="primary" onClick={applyHealing} disabled={amount <= 0}>
                Curar
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {modal === "damage" ? (
        <Modal
          title="Aplicar dano"
          description="Adicione os componentes do dano para aplicar automaticamente resistências, imunidades e vulnerabilidades."
          onClose={closeModal}
          className="max-w-3xl"
        >
          <div className="grid gap-4">
            <HpSummaryGrid wide>
              <HpValue variant="summary" label="Vida atual" value={hp.current} />
              <HpValue variant="summary" label="Vida temporária" value={hp.temporary} />
              <HpValue variant="summary" label="Dano informado" value={requestedDamage} />
              <HpValue variant="summary" label="Dano aplicado" value={appliedDamage} />
            </HpSummaryGrid>

            <section className="grid gap-2 rounded-xl border border-border bg-bg-subtle p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-textH">Componentes do dano</div>
                  <div className="mt-0.5 text-[11px] text-textMuted">
                    Informe o valor, tipo e se o dano é mágico.
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setDamageParts((current) => [...current, createDamagePart()])}
                >
                  + Componente
                </Button>
              </div>

              <div className="grid gap-2">
                {damageResolutions.map(({ part, resolution }, index) => (
                  <div
                    key={part.id}
                    className="grid gap-2 rounded-lg border border-border bg-bg p-3 md:grid-cols-[110px_minmax(180px,1fr)_auto_auto] md:items-end"
                  >
                    <label className="grid gap-1 text-xs text-textMuted">
                      Dano
                      <Input
                        autoFocus={index === 0}
                        type="number"
                        min={0}
                        inputMode="numeric"
                        value={part.amount || ""}
                        placeholder="0"
                        onChange={(event) =>
                          updateDamagePart(part.id, (current) => ({
                            ...current,
                            amount: Math.max(0, Math.trunc(Number(event.target.value) || 0)),
                          }))
                        }
                      />
                    </label>

                    <label className="grid gap-1 text-xs text-textMuted">
                      Tipo
                      <SharedSelect
                        value={part.damageType ?? ""}
                        onChange={(event) =>
                          updateDamagePart(part.id, (current) => ({
                            ...current,
                            damageType: event.target.value
                              ? event.target.value as DamageType
                              : undefined,
                          }))
                        }
                      >
                        <option value="">Sem tipo</option>
                        {DAMAGE_TYPE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </SharedSelect>
                    </label>

                    <label className="flex h-10 items-center gap-2 rounded-lg border border-border bg-bg-subtle px-3 text-xs text-textH">
                      <input
                        type="checkbox"
                        checked={part.magical}
                        onChange={(event) =>
                          updateDamagePart(part.id, (current) => ({
                            ...current,
                            magical: event.target.checked,
                          }))
                        }
                      />
                      Mágico
                    </label>

                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={damageParts.length === 1}
                      onClick={() =>
                        setDamageParts((current) =>
                          current.filter((currentPart) => currentPart.id !== part.id),
                        )
                      }
                    >
                      Remover
                    </Button>

                    {part.amount > 0 && part.damageType ? (
                      <div className="text-[11px] text-textMuted md:col-span-4">
                        {damageTypeLabel(part.damageType)}: {resolution.requested} → {resolution.applied}
                        {resolution.affinity
                          ? ` (${damageAffinityLabel(resolution.affinity)})`
                          : ""}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>

            {effectiveDamageAffinities.length > 0 ? (
              <section className="rounded-xl border border-border bg-bg-subtle p-3">
                <div className="text-xs font-semibold text-textH">Afinidades efetivas</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {effectiveDamageAffinities.map((affinity, index) => (
                    <span
                      key={`${affinity.kind}:${affinity.damageType}:${affinity.qualifier ?? "any"}:${index}`}
                      className="rounded-full border border-border bg-bg px-2 py-1 text-[10px] text-textMuted"
                    >
                      {damageAffinityLabel(affinity.kind)} · {damageTypeLabel(affinity.damageType)}
                      {affinity.qualifier === "nonmagical"
                        ? " · não mágico"
                        : affinity.qualifier === "magical"
                          ? " · mágico"
                          : ""}
                    </span>
                  ))}
                </div>
              </section>
            ) : null}

            <HpSummaryGrid>
              <HpValue variant="summary" label="Vida após" value={resultingCurrentHp} />
              <HpValue variant="summary" label="Vida temporária após" value={resultingTemporaryHp} />
            </HpSummaryGrid>

            {concentration && appliedDamage > 0 ? (
              <div className="rounded-lg border border-accentBorder bg-accentBg px-3 py-2 text-xs text-text">
                Este personagem está concentrando{concentration.source ? ` em ${concentration.source}` : ""}. Ao sofrer {appliedDamage} de dano, será solicitado um teste de concentração CD {Math.max(10, Math.floor(appliedDamage / 2))}.
              </div>
            ) : null}

            <div className="flex justify-end border-t border-border pt-3">
              <Button variant="primary" onClick={applyDamage} disabled={requestedDamage <= 0}>
                Aplicar {appliedDamage} de dano
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {modal === "maximum" ? (
        <Modal title="Pontos de vida máximos" onClose={closeModal} className="max-w-md">
          <div className="grid gap-4">
            <HpSummaryGrid>
              <div className="grid gap-1">
                <HpValue variant="summary" label="Máximo real" value={realMaximum} />
                <p className="text-center text-xs text-textMuted">Sem bônus: {hp.max} PV</p>
              </div>
              <div className="grid gap-1">
                <HpValue variant="summary" label="Máximo atual" value={effectiveMax} />
                <p className="text-center text-xs text-textMuted">Sem bônus: {currentMax} PV</p>
              </div>
            </HpSummaryGrid>

            <label className="grid gap-1 text-xs text-textMuted">
              Máximo real com bônus
              <Input
                type="number"
                min={1}
                inputMode="numeric"
                aria-invalid={realMaxText !== "" && realMaxBase === null}
                aria-describedby="real-maximum-detail"
                value={realMaxText}
                onChange={(event) => setRealMaxText(event.target.value)}
              />
            </label>

            <p id="real-maximum-detail" className="text-xs text-textMuted">
              {realMaxBase === null
                ? "Informe um total válido para os bônus atuais. Efeitos que fixam o máximo precisam ser alterados na origem."
                : `Base sem bônus: ${realMaxBase} PV · Bônus incluídos: ${realMaximum - hp.max >= 0 ? "+" : ""}${realMaximum - hp.max} PV.`}
            </p>

            <Button
              variant="secondary"
              onClick={updateRealMaximum}
              disabled={realMaxBase === null || realMaxValue === realMaximum}
            >
              Atualizar máximo real
            </Button>

            <div className="border-t border-border pt-4">
              <div className="mb-2 text-xs font-semibold text-textH">
                Alteração temporária do máximo
              </div>
              <div className="grid grid-cols-[1fr_auto_auto] gap-2">
                <Input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={amountText}
                  placeholder="0"
                  onChange={(event) => setAmountText(event.target.value)}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => changeCurrentMaximum("increase")}
                  disabled={amount <= 0}
                >
                  +
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => changeCurrentMaximum("reduce")}
                  disabled={amount <= 0}
                >
                  −
                </Button>
              </div>
              {currentMax !== hp.max ? (
                <Button className="mt-2 w-full" variant="ghost" onClick={restoreMaximum}>
                  Restaurar máximo real
                </Button>
              ) : null}
            </div>
          </div>
        </Modal>
      ) : null}

      {pendingCheck ? (
        <Modal
          title="Teste de concentração"
          onClose={closeConcentrationCheck}
          className="max-w-md"
        >
          <div className="grid gap-4">
            <div className="rounded-lg border border-accentBorder bg-accentBg p-3 text-sm text-text">
              O personagem sofreu {pendingCheck.damage} de dano e precisa realizar um teste de Constituição CD {pendingCheck.dc}{pendingCheck.spellName ? ` para manter ${pendingCheck.spellName}` : ""}.
            </div>
            <Button
              variant="secondary"
              className="w-full"
              disabled={Boolean(concentrationRollRequestId) || runtime?.status !== "connected"}
              title={rollModifierHint()}
              onClick={rollConcentrationCheck}
            >
              {concentrationRollRequestId ? "Aguardando resultado..." : "Rolar teste de Constituição"}
            </Button>
            {runtime?.status !== "connected" ? (
              <p className="text-xs text-textMuted">
                Conecte-se à sessão para rolar no servidor. Você ainda pode registrar o resultado manualmente.
              </p>
            ) : null}
            {concentrationRollResult ? (
              <div
                role="status"
                className={`rounded-lg border p-3 text-sm ${
                  concentrationRollResult.total >= pendingCheck.dc
                    ? "border-emerald-500/50 bg-emerald-500/10 text-textH"
                    : "border-danger/50 bg-danger/10 text-textH"
                }`}
              >
                <strong>{concentrationRollResult.total >= pendingCheck.dc ? "Sucesso" : "Falha"}</strong>
                {" · "}d20 {concentrationRollResult.natural ?? "—"}
                {" + "}{concentrationRollResult.modifier} = {concentrationRollResult.total}
                {" (CD "}{pendingCheck.dc}{")"}
              </div>
            ) : null}
            {concentrationRollError ? <p role="alert" className="text-xs text-danger">{concentrationRollError}</p> : null}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={closeConcentrationCheck}>
                Passou
              </Button>
              <Button variant="primary" onClick={failConcentration}>
                Falhou
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  )
}




