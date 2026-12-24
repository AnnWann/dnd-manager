import type { WearRequest } from "../shared/creatures/creatureWear"
import { PreparedEncounterLoader } from "../features/initiative/PreparedEncounterLoader"
import type { EncounterPhase,PreparedEncounter } from "../shared/campaign/preparation"
import { Select as SharedSelect } from "../components/ui/Select"
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CirclePlus,
  Grid2X2,
  List,
  Play,
  RotateCcw,
  Shield,
  PanelRightOpen,
  HeartPulse,
  Zap,
  Swords,
  UserPlus,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import { Button } from "../components/ui/Button"
import { Input } from "../components/ui/Input"
import { Modal } from "../components/ui/Modal"
import { useCharacterContext } from "../contexts/characterContext"
import { useCreatureCompendium } from "../contexts/creatureCompendiumContext"
import { useSyncContext } from "../contexts/syncContext"
import {
  quickSheetFromCharacter,
  quickSheetFromCompendiumCreature,
  quickSheetFromInitiativeEntry,
  type CombatQuickSheetData,
} from "../features/creatures/CreatureQuickSheet"
import { InitiativeCards } from "../features/initiative/InitiativeCards"
import { CreatureCompendiumPicker, type CreatureInitiativeSelection } from "../features/initiative/CreatureCompendiumPicker"
import {
  ConditionDialog,
  CustomEntryDialog,
  type CustomInitiativeEntryDraft,
  type InitiativeConditionInput,
} from "../features/initiative/InitiativeDialogs"
import { InitiativeTable } from "../features/initiative/InitiativeTable"
import { InitiativeCombatantInspector } from "../features/initiative/InitiativeCombatantInspector"
import { setInitiativeRollSelection } from "../features/initiative/initiativeRollSelection"
import {
  InitiativeHpActionDialog,
  type InitiativeHpActionMode,
  type InitiativeHpActionPayload,
} from "../features/initiative/InitiativeHpActionDialog"
import { resolveDamage, type DamageAffinity } from "../models/combat/Damage"
import { useOptionalSessionRuntime } from "../features/session-runtime/useSessionRuntime"
import { useInitiativeSession } from "../hooks/useInitiativeSession"
import type { CompendiumCreature } from "../models/creatures/CompendiumCreature"
import { createCreatureInitiativeEntries } from "../models/initiative/creatureInitiativeEntries"
import { getEffectiveArmorClassWithShield } from "../models/items/equipment/Shield"
import { playerInitiativeEntry } from "../models/initiative/playerInitiativeEntry"
import {
  addInitiativeEntries,
  advanceInitiativeTurn,
  applyInitiativeCondition,
  initiativeEntryDisplayName,
  canTradeConsecutiveAllies,
  endInitiativeCombat,
  removeInitiativeCondition,
  removeInitiativeEntry,
  rewindInitiativeTurn,
  rollInitiative,
  synchronizeSharedCombatantState,
  sortInitiativeEntries,
  startInitiativeCombat,
  tradeConsecutiveAllies,
  updateInitiativeEntry,
  type InitiativeEntry,
  type InitiativeSide,
} from "../models/initiative/Initiative"

const COMPENDIUM_SOURCE_PREFIX = "compendium:"
const selectClassName =
  "h-10 w-full rounded-lg border border-border bg-bg px-3 text-sm text-textH shadow-theme-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"

export function InitiativeView() {
  const { visibleCharacters } = useCharacterContext()
  const { creatures: localCreatures } = useCreatureCompendium()
  const { userRole } = useSyncContext()
  const runtime = useOptionalSessionRuntime()
  const digitalDiceEnabled =
    runtime?.runtimeConfigSnapshot?.config.diceRollingEnabled !== false
  const creatures = runtime?.runtimeConfigSnapshot
    ? runtime.runtimeConfigSnapshot.config.creatureCompendium
    : localCreatures
  const { session, updateSession, resetSession, hydrated } =
    useInitiativeSession()

  const [selectedCharacterId, setSelectedCharacterId] = useState("")
  const [selectedCharacterSide, setSelectedCharacterSide] =
    useState<InitiativeSide>("ally")
  const [selectedCharacterHidden, setSelectedCharacterHidden] = useState(false)
  const [creaturePickerOpen, setCreaturePickerOpen] = useState(false)
  const [sharedCreatureInitiative, setSharedCreatureInitiative] =
    useState(false)
  const [customOpen, setCustomOpen] = useState(false)
  const [conditionTargetId, setConditionTargetId] = useState<string>()
  const [selectedEntryIds, setSelectedEntryIds] = useState<Set<string>>(() => new Set())
  const [bulkConditionOpen, setBulkConditionOpen] = useState(false)
  const [bulkRemoveOpen, setBulkRemoveOpen] = useState(false)
  const [bulkRemoveConditionName, setBulkRemoveConditionName] = useState("")
  const [renameTargetId, setRenameTargetId] = useState<string>()
  const [renameValue, setRenameValue] = useState("")
  const [inspectedEntryId, setInspectedEntryId] = useState<string>()
  const [inspectorPinned, setInspectorPinned] = useState(false)
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false)
  const [hpAction, setHpAction] = useState<{ entryIds: string[]; mode: InitiativeHpActionMode }>()
  const cardRefs = useRef(new Map<string, HTMLDivElement>())

  const selectedCharacter = visibleCharacters.find(
    (character) => character.get("id") === selectedCharacterId,
  )
  const playerCharacters = visibleCharacters.filter(
    (character) => character.get("sheet").type === "pc",
  )
  const playersMissingFromInitiative = playerCharacters.filter(
    (character) =>
      !session.entries.some(
        (entry) => entry.sourceId === character.get("id"),
      ),
  )
  const initiativeSystemActions = useMemo(() => {
    const snapshot = runtime?.runtimeConfigSnapshot
    if (!snapshot) return []
    const enabledSystems = new Set(
      snapshot.config.characters.flatMap((character) =>
        character.customSystems.filter((installation) => installation.enabled).map((installation) => installation.systemId),
      ),
    )
    return snapshot.config.customSystems.flatMap((system) =>
      enabledSystems.has(system.id)
        ? (system.actions ?? []).flatMap((action) => action.enabled !== false && action.initiative?.enabled ? [{ system, action }] : [])
        : [],
    )
  }, [runtime?.runtimeConfigSnapshot])
  const activeEntry = session.entries.find(
    (entry) => entry.id === session.activeEntryId,
  )
  const conditionTarget = session.entries.find(
    (entry) => entry.id === conditionTargetId,
  )
  const renameTarget = session.entries.find((entry) => entry.id === renameTargetId)
  const inspectedEntry = session.entries.find(
    (entry) => entry.id === inspectedEntryId,
  )

  const quickSheetData = useMemo(
    () =>
      inspectedEntry
        ? resolveQuickSheet(
            inspectedEntry,
            visibleCharacters,
            creatures,
          )
        : undefined,
    [creatures, inspectedEntry, visibleCharacters],
  )
  const quickSheetPrefersImage = Boolean(
    inspectedEntry?.sourceId?.startsWith(COMPENDIUM_SOURCE_PREFIX) &&
      quickSheetData?.sheetImageUrl,
  )

  useEffect(() => {
    if (inspectorPinned) return
    const nextId = session.activeEntryId ?? session.entries[0]?.id
    if (nextId) setInspectedEntryId(nextId)
  }, [inspectorPinned, session.activeEntryId, session.entries])

  useEffect(() => {
    if (!inspectedEntryId) return
    if (session.entries.some((entry) => entry.id === inspectedEntryId)) return
    setInspectedEntryId(session.activeEntryId ?? session.entries[0]?.id)
    setInspectorPinned(false)
  }, [inspectedEntryId, session.activeEntryId, session.entries])

  useEffect(() => {
    if (!inspectedEntry) {
      setInitiativeRollSelection(undefined)
      return
    }

    setInitiativeRollSelection({
      entryId: inspectedEntry.id,
      name: initiativeEntryDisplayName(inspectedEntry, "master"),
    })

    return () => {
      setInitiativeRollSelection(undefined)
    }
  }, [inspectedEntry])

  useEffect(() => {
    if (!session.activeEntryId || session.viewMode !== "cards") return

    cardRefs.current.get(session.activeEntryId)?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "center",
    })
  }, [session.activeEntryId, session.viewMode])

  useEffect(() => {
    if (!selectedCharacter) return
    setSelectedCharacterSide(
      defaultSideForCharacter(selectedCharacter.get("sheet").type),
    )
  }, [selectedCharacter])

  useEffect(() => {
    const ids = new Set(session.entries.map((entry) => entry.id))
    setSelectedEntryIds((current) => {
      const next = new Set(Array.from(current).filter((entryId) => ids.has(entryId)))
      return next.size === current.size ? current : next
    })
  }, [session.entries])

  function patchEntry(entryId: string, patch: Partial<InitiativeEntry>) {
    updateSession((current) => {
      const next = updateInitiativeEntry(current, entryId, (entry) => ({ ...entry, ...patch }))
      return patch.hidden === undefined ? next : synchronizeSharedCombatantState(next, entryId)
    })
  }

  function openRename(entryId: string) {
    const entry = session.entries.find((candidate) => candidate.id === entryId)
    if (!entry) return
    setRenameTargetId(entryId)
    setRenameValue(entry.customName ?? "")
  }

  function addAllPlayers() {
    updateSession((current) => {
      const existingSourceIds = new Set(
        current.entries
          .map((entry) => entry.sourceId)
          .filter((sourceId): sourceId is string => Boolean(sourceId)),
      )

      const entries = playerCharacters
        .filter((character) => !existingSourceIds.has(character.get("id")))
        .map(character => playerInitiativeEntry(character, digitalDiceEnabled))

      return entries.length
        ? addInitiativeEntries(current, entries)
        : current
    })
  }

  function addSelectedCharacter() {
    if (!selectedCharacter) return

    const sourceId = selectedCharacter.get("id")
    const alreadyAdded = session.entries.filter(
      (entry) => entry.sourceId === sourceId,
    ).length

    if (selectedCharacter.get("unique") && alreadyAdded > 0) return

    const initiativeBonus = selectedCharacter.getEffectiveInitiative()
    const baseName = selectedCharacter.get("name")
    const name = selectedCharacter.get("unique")
      ? baseName
      : `${baseName} ${alreadyAdded + 1}`
    const sheet = selectedCharacter.get("sheet")

    updateSession((current) =>
      addInitiativeEntries(current, [
        {
          sourceId,
          sourceType:
            sheet.type === "pc"
              ? "character"
              : sheet.type === "npc"
                ? "npc"
                : "monster",
          name,
          realName: name,
          basicName: name,
          revealRealName: true,
          imageUrl: selectedCharacter.get("profile").imageUrl,
          initiative: digitalDiceEnabled ? rollInitiative(initiativeBonus) : 0,
          initiativeBonus,
          dexterity: selectedCharacter.getEffectiveAttribute("dex"),
          side: selectedCharacterSide,
          hidden: sheet.type !== "pc" && selectedCharacterHidden,
          armorClass: getEffectiveArmorClassWithShield(selectedCharacter),
          currentHp: sheet.HP.current,
          maxHp: selectedCharacter.getEffectiveMaxHp(),
          temporaryHp: selectedCharacter.getEffectiveTemporaryHp(),
        },
      ]),
    )
  }

  function addSelectedCreatures(selections: CreatureInitiativeSelection[], hidden: boolean, wear?: WearRequest) {
    if (!selections.length) return
    // One batch operation also works in authoritative initiative sessions.
    updateSession(current => {
      const entries: Array<Parameters<typeof addInitiativeEntries>[1][number]> = []
      for (const { creature, quantity: requestedQuantity, wear: override } of selections) {
        entries.push(...createCreatureInitiativeEntries(
          creature,
          [...current.entries, ...entries],
          { quantity: requestedQuantity, hidden, sharedInitiative: sharedCreatureInitiative, digitalDiceEnabled, deferHpRoll: Boolean(runtime), rollHp: current.rollCreatureHp === true },
        ).map(entry => ({ ...entry, wearRequest: wear?.safe || wear?.mode || override?.mode ? { ...wear, ...override, mode: override?.mode ?? wear?.mode, manual: (wear?.manual ?? 0) + (override?.manual ?? 0) } : undefined })))
      }
      return entries.length ? addInitiativeEntries(current, entries) : current
    })
  }

  function loadPreparedPhase(phase:EncounterPhase,encounter:PreparedEncounter,first:boolean){
    if(first&&encounter.addPlayers)addAllPlayers()
    updateSession(current=>{
      const entries:Array<Parameters<typeof addInitiativeEntries>[1][number]>=[]
      for(const member of phase.members){
        const creature=creatures.find(c=>c.id===member.creatureId)
        if(!creature)continue
        entries.push(...createCreatureInitiativeEntries({...creature,defaultSide:member.side},[...current.entries,...entries],{quantity:member.quantity,hidden:member.hidden,sharedInitiative:encounter.sharedInitiative,digitalDiceEnabled,deferHpRoll:Boolean(runtime),rollHp:current.rollCreatureHp===true}))
      }
      return entries.length?addInitiativeEntries(current,entries):current
    })
  }

  function addCustomEntries(draft: CustomInitiativeEntryDraft) {
    const existingCopies = session.entries.filter(
      (entry) =>
        entry.name === draft.name || entry.name.startsWith(`${draft.name} `),
    ).length
    const sharedRoll = digitalDiceEnabled && draft.sharedInitiative
      ? rollInitiative(draft.initiativeBonus)
      : undefined

    const entries = Array.from({ length: draft.quantity }, (_, index) => ({
      sourceType: draft.sourceType,
      hidden: draft.hidden,
      name:
        draft.quantity === 1 && existingCopies === 0
          ? draft.name
          : `${draft.name} ${existingCopies + index + 1}`,
      initiative:
        sharedRoll
        ?? (digitalDiceEnabled
          ? rollInitiative(draft.initiativeBonus)
          : 0),
      initiativeBonus: draft.initiativeBonus,
      side: draft.side,
      armorClass: draft.armorClass,
      currentHp: draft.maxHp,
      maxHp: draft.maxHp,
      temporaryHp: 0,
    }))

    updateSession((current) => addInitiativeEntries(current, entries))
    setCustomOpen(false)
  }

  function applyCondition(condition: InitiativeConditionInput) {
    if (!conditionTargetId) return

    updateSession((current) =>
      applyInitiativeCondition(current, conditionTargetId, condition),
    )
    setConditionTargetId(undefined)
  }

  function toggleSelectedEntry(entryId: string, selected: boolean) {
    setSelectedEntryIds((current) => {
      const next = new Set(current)
      if (selected) next.add(entryId)
      else next.delete(entryId)
      return next
    })
  }

  function applyBulkCondition(condition: InitiativeConditionInput) {
    const entryIds = Array.from(selectedEntryIds)
    if (!entryIds.length) return
    if (runtime?.initiativeState?.initialized) {
      runtime.dispatchInitiativeOperation({
        type: "initiative.conditions.bulk",
        characterId: "session",
        entryIds,
        mode: "add",
        condition: condition as unknown as Record<string, unknown>,
      })
    } else {
      updateSession((current) => entryIds.reduce(
        (next, entryId) => applyInitiativeCondition(next, entryId, condition),
        current,
      ))
    }
    setBulkConditionOpen(false)
  }

  function removeBulkCondition() {
    const entryIds = Array.from(selectedEntryIds)
    const conditionName = bulkRemoveConditionName.trim()
    if (!entryIds.length || !conditionName) return
    if (runtime?.initiativeState?.initialized) {
      runtime.dispatchInitiativeOperation({
        type: "initiative.conditions.bulk",
        characterId: "session",
        entryIds,
        mode: "remove",
        conditionName,
      })
    } else {
      const normalized = normalizeLabel(conditionName)
      updateSession((current) => entryIds.reduce((next, entryId) => {
        const entry = next.entries.find((candidate) => candidate.id === entryId)
        if (!entry) return next
        return entry.conditions
          .filter((condition) => normalizeLabel(condition.name) === normalized)
          .reduce((updated, condition) => removeInitiativeCondition(updated, entryId, condition.id), next)
      }, current))
    }
    setBulkRemoveOpen(false)
  }

  function executeInitiativeSystemAction(systemId: string, actionId: string) {
    const entryIds = Array.from(selectedEntryIds)
    if (!runtime?.initiativeState?.initialized || !entryIds.length) return
    runtime.dispatchInitiativeOperation({
      type: "initiative.customAction.execute",
      characterId: "session",
      systemId,
      actionId,
      entryIds,
    })
  }

  function openHpAction(entryIds: string[], mode: InitiativeHpActionMode) {
    if (!entryIds.length) return
    setHpAction({ entryIds, mode })
  }

  function damageAffinitiesForEntry(entry: InitiativeEntry): DamageAffinity[] {
    if (entry.sourceId?.startsWith(COMPENDIUM_SOURCE_PREFIX)) {
      const creatureId = entry.sourceId.slice(COMPENDIUM_SOURCE_PREFIX.length)
      return creatures.find((creature) => creature.id === creatureId)?.damageAffinities ?? []
    }
    if (entry.sourceId) {
      return visibleCharacters.find((character) => character.get("id") === entry.sourceId)?.get("sheet").damageAffinities ?? []
    }
    return []
  }

  function applyHpAction(payload: InitiativeHpActionPayload) {
    if (!hpAction?.entryIds.length) return
    const entryIds = hpAction.entryIds
    if (runtime?.initiativeState?.initialized) {
      runtime.dispatchInitiativeOperation(payload.mode === "damage"
        ? { type: "initiative.hp.apply", characterId: "session", entryIds, mode: "damage", parts: payload.parts }
        : { type: "initiative.hp.apply", characterId: "session", entryIds, mode: payload.mode, amount: payload.amount })
      setHpAction(undefined)
      return
    }

    updateSession((current) => ({
      ...current,
      entries: current.entries.map((entry) => {
        if (!entryIds.includes(entry.id)) return entry
        if (payload.mode === "damage") {
          const applied = payload.parts.reduce((total, part) => total + resolveDamage(part.amount, part.damageType, damageAffinitiesForEntry(entry), { magical: part.magical }).applied, 0)
          const temporary = Math.max(0, entry.temporaryHp ?? 0)
          const absorbed = Math.min(temporary, applied)
          return {
            ...entry,
            temporaryHp: Math.max(0, temporary - absorbed),
            currentHp: entry.currentHp === undefined ? entry.currentHp : Math.max(0, entry.currentHp - Math.max(0, applied - absorbed)),
          }
        }
        if (payload.mode === "heal") {
          if (entry.currentHp === undefined) return entry
          return { ...entry, currentHp: Math.min(entry.maxHp ?? entry.currentHp + payload.amount, entry.currentHp + payload.amount) }
        }
        return { ...entry, temporaryHp: Math.max(0, (entry.temporaryHp ?? 0) + payload.amount) }
      }),
      updatedAt: Date.now(),
    }))
    setHpAction(undefined)
  }

  async function clearCombat() {
    if (!window.confirm("Apagar todo o combate atual?")) return
    await resetSession()
  }

  if (!hydrated) {
    return (
      <div className="rounded-xl border border-border bg-bg p-6 text-sm text-text">
        Carregando iniciativa compartilhada…
      </div>
    )
  }

  if (userRole !== "master") {
    return <MasterOnlyMessage />
  }

  const rosterProps = {
    entries: session.entries,
    activeEntryId: session.activeEntryId,
    roundAnchorEntryId: session.roundAnchorEntryId,
    round: session.round,
    started: session.started,
    patchEntry,
    onOpen: (entryId: string) => {
      setInspectedEntryId(entryId)
      setInspectorCollapsed(false)
    },
    onRename: openRename,
    onHpAction: (entryId: string, mode: InitiativeHpActionMode) => openHpAction([entryId], mode),
    selectedEntryIds,
    onSelectEntry: toggleSelectedEntry,
    onCondition: setConditionTargetId,
    onRemove: (entryId: string) =>
      updateSession((current) => removeInitiativeEntry(current, entryId)),
    onTrade: (entryId: string, direction: -1 | 1) =>
      updateSession((current) =>
        tradeConsecutiveAllies(current, entryId, direction),
      ),
    canTrade: (entryId: string, direction: -1 | 1) =>
      canTradeConsecutiveAllies(session, entryId, direction),
    onRemoveCondition: (entryId: string, conditionId: string) =>
      updateSession((current) =>
        removeInitiativeCondition(current, entryId, conditionId),
      ),
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <PreparedEncounterLoader creatures={creatures} onLoad={loadPreparedPhase}/>
      <InitiativeHeader
        round={session.round}
        activeName={activeEntry ? initiativeEntryDisplayName(activeEntry, "master") : undefined}
        viewMode={session.viewMode}
        onViewMode={(viewMode) =>
          updateSession((current) => ({
            ...current,
            viewMode,
            updatedAt: Date.now(),
          }))
        }
        onClear={clearCombat}
      />

      <details className="rounded-lg border border-border bg-bg p-2" open={!session.started}><summary className="cursor-pointer text-sm font-semibold text-textH">Preparar combate · adicionar participantes</summary><div className="mt-2 grid gap-2">      <section className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-xl border border-border bg-bg p-4 shadow-theme-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-textH">
              <UserPlus className="h-4 w-4 text-accent" />
              Adicionar ficha existente
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={addAllPlayers}
              disabled={playersMissingFromInitiative.length === 0}
              title={
                playersMissingFromInitiative.length === 0
                  ? "Todos os jogadores já estão na iniciativa."
                  : `Adicionar ${playersMissingFromInitiative.length} jogador${playersMissingFromInitiative.length === 1 ? "" : "es"} como aliado${playersMissingFromInitiative.length === 1 ? "" : "s"}.`
              }
            >
              <UserPlus className="h-3.5 w-3.5" />
              Adicionar todos os jogadores
            </Button>
          </div>
          <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_9rem_auto]">
            <SharedSelect
              className={selectClassName}
              value={selectedCharacterId}
              onChange={(event) => setSelectedCharacterId(event.target.value)}
            >
              <option value="">Selecione uma ficha</option>
              {visibleCharacters.map((character) => {
                const alreadyAdded = session.entries.some(
                  (entry) => entry.sourceId === character.get("id"),
                )
                const disabled = character.get("unique") && alreadyAdded

                return (
                  <option
                    key={character.get("id")}
                    value={character.get("id")}
                    disabled={disabled}
                  >
                    {character.get("name")}
                    {disabled ? " — já adicionado" : ""}
                  </option>
                )
              })}
            </SharedSelect>
            <SharedSelect
              className={selectClassName}
              value={selectedCharacterSide}
              onChange={(event) =>
                setSelectedCharacterSide(event.target.value as InitiativeSide)
              }
            >
              <option value="ally">Aliado</option>
              <option value="enemy">Inimigo</option>
              <option value="neutral">Neutro</option>
            </SharedSelect>
            {selectedCharacter && selectedCharacter.get("sheet").type !== "pc" ? (
              <label className="flex items-center gap-2 text-xs text-textMuted">
                <input type="checkbox" checked={selectedCharacterHidden} onChange={event => setSelectedCharacterHidden(event.target.checked)} />
                Entrar oculto para os jogadores
              </label>
            ) : null}
            <Button
              variant="primary"
              onClick={addSelectedCharacter}
              disabled={!selectedCharacter}
            >
              <CirclePlus className="h-4 w-4" />
              Adicionar
            </Button>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-bg p-4 shadow-theme-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <BookOpen className="h-5 w-5 shrink-0 text-accent" />
              <div>
                <h3 className="text-sm font-semibold text-textH">Adicionar do Compêndio de Criaturas</h3>
                <p className="text-xs text-textMuted">Pesquise, navegue pelas pastas e adicione grupos inteiros.</p>
              </div>
            </div>
            <Button variant="primary" onClick={() => setCreaturePickerOpen(true)} disabled={creatures.length === 0}>
              <CirclePlus className="h-4 w-4" /> Escolher criaturas
            </Button>
          </div>
        </div>
      </section>

      {runtime?.role === "MASTER" && (inspectedEntry?.wear || Object.keys(session.wearInstances ?? {}).length > 0) ? (
        <details className="rounded-lg border border-border bg-bg p-3">
          <summary>Condição Inicial da Criatura</summary>
          {inspectedEntry?.wear ? <div className="grid gap-2 pt-2 text-sm">
            <p>{inspectedEntry.name} · {inspectedEntry.wear.condition}</p>
            {inspectedEntry.wear.roll !== undefined ? <p>Rolagem {inspectedEntry.wear.roll}, modificador {inspectedEntry.wear.modifier}, resultado {inspectedEntry.wear.total}</p> : null}
            <p>PV {inspectedEntry.currentHp}/{inspectedEntry.maxHp}</p>
            {inspectedEntry.wear.hitDice ? <p>Dados de Vida disponíveis {inspectedEntry.wear.hitDice.available}/{inspectedEntry.wear.hitDice.maximum}</p> : null}
            {Object.entries(inspectedEntry.creatureSpellResources?.slots ?? {}).map(([circle, slot]) =>
              slot ? <p key={circle}>{circle}º círculo · {slot.current}/{slot.max}</p> : null)}
            {inspectedEntry.wear.modifiers.map(({ name, value }, index) => <p key={index}>{name} ({value})</p>)}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={inspectedEntry.defeated}
                onClick={() => runtime.dispatchInitiativeOperation({
                  type: "initiative.entries.add", characterId: "session", wearOnly: true, wearRest: true,
                  entries: [{ ...inspectedEntry }],
                })}>Registrar descanso longo</Button>
              {(["automatic", "full"] as const).map(mode => <Button key={mode} type="button" size="sm"
                onClick={() => runtime.dispatchInitiativeOperation({
                  type: "initiative.entries.add", characterId: "session", wearOnly: true, resetWear: true,
                  entries: [{ ...inspectedEntry, wearRequest: { mode } }],
                })}>{mode === "automatic" ? "Rolar novamente" : "Restaurar recursos"}</Button>)}
            </div>
          </div> : <p className="pt-2 text-sm text-textMuted">Selecione uma criatura com condição registrada.</p>}
          {Object.entries(session.wearInstances ?? {}).filter(([id]) => !session.entries.some(entry => entry.wearInstanceId === id)).map(([id, entry]) => (
            <div key={id} className="flex items-center gap-2 pt-2">
              <span>{entry.name}</span>
              <Button size="sm" type="button" onClick={() => runtime.dispatchInitiativeOperation({
                type: "initiative.entries.add", characterId: "session",
                entries: [{ ...entry, id: crypto.randomUUID(), wearInstanceId: id }],
              })}>Voltar à iniciativa</Button>
              <Button size="sm" type="button" disabled={entry.defeated} onClick={() => runtime.dispatchInitiativeOperation({
                type: "initiative.entries.add", characterId: "session", wearOnly: true, wearRest: true,
                entries: [{ ...entry, wearInstanceId: id }],
              })}>Registrar descanso</Button>
            </div>
          ))}
        </details>
      ) : null}

      {creaturePickerOpen ? (
        <CreatureCompendiumPicker
          creatures={creatures}
          existingCreatureIds={session.entries
            .filter(entry => entry.sourceId?.startsWith(COMPENDIUM_SOURCE_PREFIX))
            .map(entry => entry.sourceId!.slice(COMPENDIUM_SOURCE_PREFIX.length))}
          sharedInitiative={sharedCreatureInitiative}
          onSharedInitiativeChange={setSharedCreatureInitiative}
          rollCreatureHp={session.rollCreatureHp === true}
          onRollCreatureHpChange={value => updateSession(current => ({ ...current, rollCreatureHp: value, updatedAt: Date.now() }))}
          wearSettings={runtime?.runtimeConfigSnapshot?.config.creatureWear}
          onConfirm={addSelectedCreatures}
          onClose={() => setCreaturePickerOpen(false)}
        />
      ) : null}

      <section className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-bg p-4 shadow-theme-sm">
        <Button onClick={() => setCustomOpen(true)}>
          <Swords className="h-4 w-4" />
          Entrada rápida
        </Button>
        <Button
          onClick={() => updateSession(sortInitiativeEntries)}
          disabled={session.started || session.entries.length < 2}
        >
          Ordenar
        </Button>
        {session.started ? (
          <Button
            variant="danger"
            onClick={() => updateSession(endInitiativeCombat)}
          >
            Encerrar combate
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={() => updateSession(startInitiativeCombat)}
            disabled={session.entries.length === 0}
          >
            <Play className="h-4 w-4" />
            Iniciar combate
          </Button>
        )}
      </section>

</div></details>
      <details className="rounded-lg border border-border bg-bg p-2" open={selectedEntryIds.size>0}><summary className="cursor-pointer text-sm font-semibold text-textH">Ações em massa · {selectedEntryIds.size} selecionados</summary>      <section className="rounded-xl border border-border bg-bg p-4 shadow-theme-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-textH">Ações em massa</div>
            <div className="mt-1 text-xs text-textMuted">{selectedEntryIds.size} alvo{selectedEntryIds.size === 1 ? "" : "s"} selecionado{selectedEntryIds.size === 1 ? "" : "s"}.</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setSelectedEntryIds(new Set(session.entries.map((entry) => entry.id)))} disabled={!session.entries.length}>Selecionar todos</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedEntryIds(new Set())} disabled={!selectedEntryIds.size}>Limpar seleção</Button>
            <Button size="sm" variant="danger" onClick={() => openHpAction(Array.from(selectedEntryIds), "damage")} disabled={!selectedEntryIds.size}>
              <Zap className="h-3.5 w-3.5" /> Dano
            </Button>
            <Button size="sm" variant="secondary" onClick={() => openHpAction(Array.from(selectedEntryIds), "heal")} disabled={!selectedEntryIds.size}>
              <HeartPulse className="h-3.5 w-3.5" /> Cura
            </Button>
            <Button size="sm" onClick={() => setBulkConditionOpen(true)} disabled={!selectedEntryIds.size}>Aplicar condição</Button>
            <Button size="sm" onClick={() => {
              const first = session.entries.find((entry) => selectedEntryIds.has(entry.id))?.conditions[0]?.name ?? ""
              setBulkRemoveConditionName(first)
              setBulkRemoveOpen(true)
            }} disabled={!selectedEntryIds.size}>Remover condição</Button>
          </div>
        </div>
        {initiativeSystemActions.length ? (
          <div className="mt-3 border-t border-border pt-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-textMuted">Automações de sistemas customizados</div>
            <div className="flex flex-wrap gap-2">
              {initiativeSystemActions.map(({ system, action }) => {
                const targets = session.entries.filter((entry) => selectedEntryIds.has(entry.id))
                const targetSide = action.initiative?.targetSide ?? "any"
                const minimum = Math.max(1, action.initiative?.minimumTargets ?? 1)
                const maximum = Math.max(minimum, action.initiative?.maximumTargets ?? 50)
                const valid = targets.length >= minimum
                  && targets.length <= maximum
                  && (targetSide === "any" || targets.every((entry) => entry.side === targetSide))
                return (
                  <Button
                    key={`${system.id}:${action.id}`}
                    size="sm"
                    variant="secondary"
                    disabled={!valid}
                    title={action.description ?? system.name}
                    onClick={() => executeInitiativeSystemAction(system.id, action.id)}
                  >
                    {action.initiative?.label?.trim() || action.name}
                  </Button>
                )
              })}
            </div>
          </div>
        ) : null}
      </section>

</details>
      <div className={`grid min-w-0 items-start gap-2 ${inspectorCollapsed ? "grid-cols-1" : "xl:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)]"}`}>
        <section className="min-w-0 rounded-xl border border-border bg-bg shadow-theme-sm">
          <div className="sticky top-0 z-10 flex flex-col gap-2 rounded-t-xl border-b border-border bg-bg p-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-sm font-semibold text-textH">
                  {session.entries.length} participante{session.entries.length === 1 ? "" : "s"}
                </div>
                {inspectorCollapsed ? (
                  <Button size="sm" variant="secondary" onClick={() => setInspectorCollapsed(false)}>
                    <PanelRightOpen className="h-4 w-4" /> Mostrar ficha
                  </Button>
                ) : null}
              </div>
              <div className="text-xs text-textMuted">
                A ficha à direita acompanha o turno; clique em outro participante para inspecioná-lo ou fixe a ficha.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold text-accent">Rodada {session.round}</span>
              <Button size="icon" title="Turno anterior" onClick={() => updateSession(rewindInitiativeTurn)} disabled={!session.started}>
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <Button variant="primary" onClick={() => updateSession(advanceInitiativeTurn)} disabled={!session.started}>
                Próximo turno <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {session.entries.length === 0 ? (
            <EmptyRoster />
          ) : session.viewMode === "table" ? (
            <InitiativeTable {...rosterProps} />
          ) : (
            <InitiativeCards {...rosterProps} cardRefs={cardRefs} />
          )}
        </section>

        {!inspectorCollapsed ? (
          <InitiativeCombatantInspector
            entry={inspectedEntry}
            data={quickSheetData}
            pinned={inspectorPinned}
            followingTurn={!inspectorPinned && Boolean(inspectedEntry?.id && inspectedEntry.id === session.activeEntryId)}
            preferImage={quickSheetPrefersImage}
            onTogglePinned={() => {
              if (inspectorPinned) {
                setInspectorPinned(false)
                setInspectedEntryId(session.activeEntryId ?? inspectedEntry?.id)
              } else {
                setInspectorPinned(true)
              }
            }}
            onCollapse={() => setInspectorCollapsed(true)}
            onHpAction={(mode) => inspectedEntry && openHpAction([inspectedEntry.id], mode)}
          />
        ) : null}
      </div>


      <details className="rounded-lg border border-border bg-bg p-2"><summary className="cursor-pointer text-sm font-semibold text-textH">Configurações de combate</summary>      <section className="grid gap-3 rounded-xl border border-border bg-bg p-4 shadow-theme-sm md:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <div className="text-sm font-semibold text-textH">Saves de morte na iniciativa</div>
          <p className="mt-1 text-xs text-textMuted">
            Personagens em 0 PV ficam como Caídos; criaturas não-jogadoras são marcadas como derrotadas automaticamente.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SharedSelect
            className={selectClassName}
            value={session.deathSaveVisibility}
            onChange={(event) =>
              updateSession((current) => ({
                ...current,
                deathSaveVisibility: event.target.value as typeof current.deathSaveVisibility,
                updatedAt: Date.now(),
              }))
            }
          >
            <option value="masterOnly">Oculto dos jogadores</option>
            <option value="owner">Visível apenas ao dono</option>
            <option value="everyone">Visível para todos</option>
          </SharedSelect>
          <label className="flex h-10 items-center gap-2 rounded-lg border border-border bg-bg px-3 text-xs text-textH">
            <input
              type="checkbox"
              checked={session.deathSaveOwnerCanEdit}
              onChange={(event) =>
                updateSession((current) => ({
                  ...current,
                  deathSaveOwnerCanEdit: event.target.checked,
                  updatedAt: Date.now(),
                }))
              }
            />
            Dono pode editar
          </label>
        </div>
      </section>

</details>
      {bulkConditionOpen && selectedEntryIds.size ? (
        <ConditionDialog
          targetName={`${selectedEntryIds.size} participantes`}
          targetEntryId={Array.from(selectedEntryIds)[0]}
          entries={session.entries}
          activeEntryId={session.activeEntryId}
          onClose={() => setBulkConditionOpen(false)}
          onApply={applyBulkCondition}
        />
      ) : null}

      {bulkRemoveOpen ? (
        <Modal title="Remover condição em massa" onClose={() => setBulkRemoveOpen(false)} className="max-w-md">
          <div className="grid gap-3">
            <label className="grid gap-1 text-xs text-textMuted">
              Condição
              <SharedSelect className={selectClassName} value={bulkRemoveConditionName} onChange={(event) => setBulkRemoveConditionName(event.target.value)}>
                <option value="">Selecione</option>
                {Array.from(new Set(session.entries.filter((entry) => selectedEntryIds.has(entry.id)).flatMap((entry) => entry.conditions.map((condition) => condition.name)))).map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </SharedSelect>
            </label>
            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button variant="ghost" onClick={() => setBulkRemoveOpen(false)}>Cancelar</Button>
              <Button variant="danger" disabled={!bulkRemoveConditionName.trim()} onClick={removeBulkCondition}>Remover dos selecionados</Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {renameTarget ? (
        <Modal title="Nome no combate" onClose={() => setRenameTargetId(undefined)} className="max-w-md">
          <div className="grid gap-3">
            <div className="text-xs text-textMuted">
              Nome verdadeiro: <strong className="text-textH">{renameTarget.realName ?? renameTarget.name}</strong>
              {renameTarget.basicName ? (
                <> · nome básico: <strong className="text-textH">{renameTarget.basicName}</strong></>
              ) : null}
            </div>
            <label className="grid gap-1 text-xs text-textMuted">
              Nome personalizado neste combate
              <Input
                value={renameValue}
                placeholder="Ex.: Snik, o goblin"
                onChange={(event) => setRenameValue(event.target.value)}
              />
            </label>
            {renameTarget.realName && renameTarget.basicName && renameTarget.realName !== renameTarget.basicName ? (
              <label className="flex items-center gap-2 rounded-lg border border-border bg-bg-subtle p-3 text-xs text-textH">
                <input
                  type="checkbox"
                  checked={Boolean(renameTarget.revealRealName)}
                  onChange={(event) => patchEntry(renameTarget.id, { revealRealName: event.target.checked })}
                />
                Revelar nome verdadeiro aos jogadores
              </label>
            ) : null}
            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button
                variant="ghost"
                onClick={() => {
                  patchEntry(renameTarget.id, { customName: undefined })
                  setRenameValue("")
                }}
              >
                Limpar nome de combate
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  patchEntry(renameTarget.id, { customName: renameValue.trim() || undefined })
                  setRenameTargetId(undefined)
                }}
              >
                Salvar
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {customOpen ? (
        <CustomEntryDialog
          onClose={() => setCustomOpen(false)}
          onAdd={addCustomEntries}
        />
      ) : null}

      {conditionTarget ? (
        <ConditionDialog
          targetName={initiativeEntryDisplayName(conditionTarget, "master")}
          targetEntryId={conditionTarget.id}
          entries={session.entries}
          activeEntryId={session.activeEntryId}
          onClose={() => setConditionTargetId(undefined)}
          onApply={applyCondition}
        />
      ) : null}

      {hpAction ? (
        <InitiativeHpActionDialog
          targets={session.entries
            .filter((entry) => hpAction.entryIds.includes(entry.id))
            .map((entry) => ({ entry, affinities: damageAffinitiesForEntry(entry) }))}
          initialMode={hpAction.mode}
          onClose={() => setHpAction(undefined)}
          onApply={applyHpAction}
        />
      ) : null}
    </div>
  )
}

function InitiativeHeader({
  round,
  activeName,
  viewMode,
  onViewMode,
  onClear,
}: {
  round: number
  activeName?: string
  viewMode: "table" | "cards"
  onViewMode: (mode: "table" | "cards") => void
  onClear: () => void
}) {
  return (
    <section className="rounded-xl border border-border bg-bg p-4 shadow-theme-sm">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-xl font-semibold text-textH">
              Iniciativa
            </h1>
            <span className="rounded-full border border-border bg-bg-subtle px-2.5 py-1 text-xs font-medium text-textMuted">
              Compartilhada na sessão
            </span>
            <span className="rounded-full border border-accentBorder bg-accentBg px-2.5 py-1 text-xs font-semibold text-accent">
              Rodada {round}
            </span>
          </div>
          <p className="mt-1 text-sm text-text">
            {activeName
              ? `Turno atual: ${activeName}`
              : "Adicione os participantes e inicie o combate."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={viewMode === "table" ? "primary" : "secondary"}
            size="sm"
            onClick={() => onViewMode("table")}
          >
            <List className="h-4 w-4" />
            Tabela
          </Button>
          <Button
            variant={viewMode === "cards" ? "primary" : "secondary"}
            size="sm"
            onClick={() => onViewMode("cards")}
          >
            <Grid2X2 className="h-4 w-4" />
            Cartões
          </Button>
          <Button variant="ghost" size="sm" onClick={onClear}>
            <RotateCcw className="h-4 w-4" />
            Limpar
          </Button>
        </div>
      </div>
    </section>
  )
}

function MasterOnlyMessage() {
  return (
    <div className="mx-auto max-w-xl rounded-xl border border-border bg-bg p-6">
      <div className="flex items-center gap-3">
        <Shield className="h-6 w-6 text-accent" />
        <div>
          <h1 className="font-heading text-lg font-semibold text-textH">
            Iniciativa do mestre
          </h1>
          <p className="mt-1 text-sm text-text">
            O combate compartilhado só pode ser controlado pelo mestre.
          </p>
        </div>
      </div>
    </div>
  )
}

function EmptyRoster() {
  return (
    <div className="p-10 text-center">
      <Swords className="mx-auto h-10 w-10 text-textMuted" />
      <div className="mt-3 text-sm font-semibold text-textH">
        Nenhum participante
      </div>
      <div className="mt-1 text-sm text-text">
        Adicione fichas, criaturas do compêndio ou entradas rápidas.
      </div>
    </div>
  )
}

function resolveQuickSheet(
  entry: InitiativeEntry,
  characters: ReturnType<typeof useCharacterContext>["visibleCharacters"],
  creatures: CompendiumCreature[],
): CombatQuickSheetData {
  if (entry.sourceId?.startsWith(COMPENDIUM_SOURCE_PREFIX)) {
    const creatureId = entry.sourceId.slice(COMPENDIUM_SOURCE_PREFIX.length)
    const creature = creatures.find((candidate) => candidate.id === creatureId)
    if (creature) {
      return quickSheetFromCompendiumCreature(creature, entry, {
        enableRolls: true,
      })
    }
  }

  if (entry.sourceId) {
    const character = characters.find(
      (candidate) => candidate.get("id") === entry.sourceId,
    )
    if (character) return quickSheetFromCharacter(character, entry)
  }

  return quickSheetFromInitiativeEntry(entry)
}

function defaultSideForCharacter(type: string): InitiativeSide {
  if (type === "pc") return "ally"
  if (type === "npc") return "neutral"
  return "enemy"
}

function normalizeLabel(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR")
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) return minimum
  return Math.min(maximum, Math.max(minimum, value))
}
