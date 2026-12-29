import { RollResultValue, nextRollMode, type RollValueAdjustment } from "./RollResultValue"
import { SpellInformation } from "../characters/magic/SpellInformation"
import { MarkdownText } from "../../components/ui/MarkdownText"
import { getProficiencyDisplayName } from "../../models/characters/applyManualProficiencies"
import type { HiddenSpellPublicEntry } from "../../../../../packages/session-protocol/src/hiddenSpellcasting"
import { ChevronDown, ChevronUp, Dices, History, PanelRightClose, PanelRightOpen, Undo2 } from "lucide-react"
import { useEffect, useMemo, useState, type FormEvent } from "react"

import { Select } from "../../components/ui/Select"

import { useCharacterContext } from "../../contexts/characterContext"
import { useInitiativeRollSelection } from "../initiative/initiativeRollSelection"
import { ACTION_ROLL_RESULT_EVENT, DICE_ROLL_RESULT_EVENT, getRollVisibility, requestManualDiceRoll, setRollVisibility } from "../../lib/diceRoller"
import type { SessionRollAdjustmentRequest, SessionDiceRollMode, SessionActionRollResult, SessionDiceRollResult } from "../../shared/session-runtime/diceRollProtocol"
import { DAMAGE_TYPES, damageTypeLabel, type DamageType } from "../../models/combat/Damage"
import { CREATURE_SKILL_OPTIONS, CREATURE_ATTRIBUTE_LABELS } from "../../models/creatures/CreatureRolls"
import type {
  CharacterCustomSystemState,
  CustomAbilityInstance,
  CustomSystemDefinition,
} from "../../models/customSystems/CustomSystemDefinition"
import type { JsonValue } from "../../models/customSystems/CustomGenerals"
import type { BonusRollResolution } from "../../models/bonuses/Bonus"
import { buildAbilityRollFeed, readHiddenAbilityRollIds, saveHiddenAbilityRollIds, type AbilityRollFeedEntry } from "./abilityRollFeed"
import type { SessionCustomSystemOperation } from "../session-runtime/customSystemSessionProtocol"
import { isLatestUndoableSessionLog, type SessionLogRecord } from "../session-runtime/sessionLogProtocol"
import type { SessionSkill } from "../session-runtime/sessionProtocol"
import {
  useOptionalSessionRuntime,
  useOptionalSessionRuntimeLog,
} from "../session-runtime/useSessionRuntime"
import type {
  GameOperation,
  GameOperationRecord,
  InventoryLocation,
} from "../../models/game/GameOperation"

type DisplayRecord =
  | { source: "legacy"; record: GameOperationRecord }
  | { source: "session"; record: SessionLogRecord }

const REST_LEGACY_MATCH_WINDOW_MS = 3_000
const LOG_PAGE_SIZE = 20
const MAX_DICE_ROLLS = 100
const SESSION_PANEL_COLLAPSED_STORAGE_KEY = "dnd-manager:session-right-panel:collapsed"

type PanelView = "logs" | "dice"
type LiveRollFeedEntry =
  | { type: "dice"; result: SessionDiceRollResult }
  | { type: "action"; result: SessionActionRollResult }

type RollFeedEntry = AbilityRollFeedEntry | LiveRollFeedEntry

function rollFeedCreatedAt(entry: RollFeedEntry): number {
  const timestamp = entry.type === "ability" ? entry.createdAt : entry.result.createdAt
  const parsed = Date.parse(timestamp)
  return Number.isFinite(parsed) ? parsed : 0
}

export function SessionActionLog() {
  const { activeCharacter, operationLog, visibleCharacters, partyInventory, groundInventory } = useCharacterContext()
  const runtime = useOptionalSessionRuntime()
  const logRuntime = useOptionalSessionRuntimeLog()
  const initiativeRollSelection = useInitiativeRollSelection()
  const sessionLog = (logRuntime?.hpLog ?? []) as SessionLogRecord[]
  const customSystemDefinitions = runtime?.runtimeConfigSnapshot?.config.customSystems ?? []
  const digitalDiceEnabled =
    runtime?.runtimeConfigSnapshot?.config.diceRollingEnabled !== false
  const isMaster = runtime?.role === "MASTER"
  const [page, setPage] = useState(0)
  const [logQuery,setLogQuery]=useState("")
  const [logCategory,setLogCategory]=useState("all")
  const [panelView, setPanelView] = useState<PanelView>("logs")
  const [rollFeed, setRollFeed] = useState<LiveRollFeedEntry[]>([])
  const [hiddenAbilityRollIds, setHiddenAbilityRollIds] = useState<string[]>(() => readHiddenAbilityRollIds(runtime?.sessionId))
  useEffect(() => { setHiddenAbilityRollIds(readHiddenAbilityRollIds(runtime?.sessionId)) }, [runtime?.sessionId])
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window === "undefined") return false
    return window.localStorage.getItem(SESSION_PANEL_COLLAPSED_STORAGE_KEY) === "1"
  })
  const [mobileOpen, setMobileOpen] = useState(false)
  const [privateRolls, setPrivateRolls] = useState(
    () => getRollVisibility() === "roller-master",
  )
  const activeView: PanelView = isMaster ? panelView : "dice"

  function changePrivateRolls(enabled: boolean) {
    setPrivateRolls(enabled)
    setRollVisibility(enabled ? "roller-master" : "public")
  }

  const characterNames = useMemo(
    () => new Map(visibleCharacters.map((character) => [character.get("id"), character.get("name")])),
    [visibleCharacters],
  )

  const itemNames = useMemo(() => {
    const entries = [
      ...partyInventory,
      ...groundInventory,
      ...visibleCharacters.flatMap((character) => character.get("inventory") ?? []),
    ]
    return new Map(entries.map((item) => [item.id, item.name]))
  }, [groundInventory, partyInventory, visibleCharacters])

  const visibleLegacyRecords = useMemo(() => {
    if (!runtime) return operationLog
    const restRecords = sessionLog.filter(
      (record) => record.operation.type === "character.rest.short" || record.operation.type === "character.rest.long",
    )

    return operationLog.filter((record) => {
      if (record.operation.type === "character.longRest.complete") {
        return !hasMatchingRestRecord(restRecords, record.operation.characterId, record.createdAt, "character.rest.long")
      }
      if (record.operation.type === "character.replace") {
        return !hasMatchingRestRecord(restRecords, record.operation.characterId, record.createdAt, "character.rest.short")
      }
      return true
    })
  }, [operationLog, runtime, sessionLog])

  const hiddenRollRecordIds = useMemo(() => new Set(hiddenAbilityRollIds), [hiddenAbilityRollIds])
  const abilityRolls = useMemo(
    () => buildAbilityRollFeed(sessionLog, hiddenRollRecordIds),
    [sessionLog, hiddenRollRecordIds],
  )
  const displayedRolls = useMemo<RollFeedEntry[]>(() =>
    [...abilityRolls, ...rollFeed]
      .sort((left, right) => rollFeedCreatedAt(right) - rollFeedCreatedAt(left))
      .slice(0, MAX_DICE_ROLLS),
  [abilityRolls, rollFeed])

  function clearDisplayedRolls() {
    setRollFeed([])
    // Clear is a view action: preserve all source session logs for undo/audit.
    const ids = Array.from(new Set([
      ...hiddenAbilityRollIds,
      ...sessionLog.filter(record => record.operation.type === "character.ability.use").map(record => record.id),
    ]))
    setHiddenAbilityRollIds(ids)
    saveHiddenAbilityRollIds(runtime?.sessionId, ids)
  }

  const records = useMemo<DisplayRecord[]>(() => [
    ...visibleLegacyRecords.map((record) => ({ source: "legacy" as const, record })),
    ...sessionLog.map((record) => ({ source: "session" as const, record })),
  ].sort((left, right) => new Date(right.record.createdAt).getTime() - new Date(left.record.createdAt).getTime()), [sessionLog, visibleLegacyRecords])

  const filteredRecords=useMemo(()=>records.filter(({record})=>{const operation=record.operation;const type=operation.type;const category=logCategory==="all"||(logCategory==="combat"&&/hp|initiative|condition/.test(type))||(logCategory==="resources"&&/ability|spellSlot|pactSlot|rest|resource|customSystem/i.test(type))||(logCategory==="inventory"&&/inventory|item|transfer|ammunition/i.test(type));const id="characterId" in operation&&typeof operation.characterId==="string"?operation.characterId:"";return category&&(!logQuery.trim()||`${type} ${characterNames.get(id)??""}`.toLocaleLowerCase("pt-BR").includes(logQuery.trim().toLocaleLowerCase("pt-BR")))}),[records,logQuery,logCategory,characterNames])
  const pageCount = Math.max(1, Math.ceil(filteredRecords.length / LOG_PAGE_SIZE))
  const visibleRecords = useMemo(
    () => filteredRecords.slice(page * LOG_PAGE_SIZE, (page + 1) * LOG_PAGE_SIZE),
    [page, filteredRecords],
  )

  useEffect(() => {
    if (page < pageCount) return
    setPage(Math.max(0, pageCount - 1))
  }, [page, pageCount])

  useEffect(() => {
    function prepend(entry: LiveRollFeedEntry) {
      setRollFeed((current) => [
        entry,
        ...current.filter((candidate) => candidate.result.id !== entry.result.id),
      ].slice(0, MAX_DICE_ROLLS))
    }
    function onDiceRoll(event: Event) {
      const result = (event as CustomEvent<SessionDiceRollResult>).detail
      if (result) prepend({ type: "dice", result })
    }
    function onActionRoll(event: Event) {
      const result = (event as CustomEvent<SessionActionRollResult>).detail
      if (result) prepend({ type: "action", result })
    }

    window.addEventListener(DICE_ROLL_RESULT_EVENT, onDiceRoll)
    window.addEventListener(ACTION_ROLL_RESULT_EVENT, onActionRoll)
    return () => {
      window.removeEventListener(DICE_ROLL_RESULT_EVENT, onDiceRoll)
      window.removeEventListener(ACTION_ROLL_RESULT_EVENT, onActionRoll)
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return
    window.localStorage.setItem(
      SESSION_PANEL_COLLAPSED_STORAGE_KEY,
      collapsed ? "1" : "0",
    )
  }, [collapsed])

  const manualRollTarget = initiativeRollSelection
    ? {
        initiativeEntryId: initiativeRollSelection.entryId,
        label: initiativeRollSelection.name,
      }
    : activeCharacter
      ? {
          characterId: activeCharacter.get("id"),
          label: activeCharacter.get("name"),
        }
      : undefined

  const title = activeView === "logs" ? "Logs da sessão" : "Rolagens"
  const subtitle = activeView === "logs"
    ? `${records.length} ações recentes`
    : `${displayedRolls.length} rolagens recentes`
  const PanelIcon = activeView === "logs" ? History : Dices

  function renderPanelContent() {
    return activeView === "logs" ? (
      <>
        <div className="grid gap-1 border-b border-border p-2"><input aria-label="Buscar logs" placeholder="Personagem ou operação" className="input-base w-full min-w-0" value={logQuery} onChange={event=>{setLogQuery(event.target.value);setPage(0)}}/><Select aria-label="Categoria do log" value={logCategory} onChange={event=>{setLogCategory(event.target.value);setPage(0)}}><option value="all">Todas as ações</option><option value="combat">Combate</option><option value="resources">Recursos e habilidades</option><option value="inventory">Inventário</option></Select><span className="text-xs text-textMuted">{filteredRecords.length} de {records.length} ações</span></div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {filteredRecords.length ? (
            <div className="flex flex-col gap-2">
              {visibleRecords.map((entry) => entry.source === "session" ? (
                <SessionLogEntry
                  key={`session:${entry.record.id}`}
                  record={entry.record}
                  characterNames={characterNames}
                  customSystemDefinitions={customSystemDefinitions}
                  canUndo={isMaster && isLatestUndoableSessionLog(sessionLog, entry.record)}
                  onUndo={() => logRuntime?.undoLog(entry.record.id)}
                />
              ) : (
                <LegacyLogEntry
                  key={`legacy:${entry.record.id}`}
                  record={entry.record}
                  characterNames={characterNames}
                  itemNames={itemNames}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-xs leading-5 text-textMuted">
              {records.length ? "Nenhuma ação corresponde aos filtros." : "As ações realizadas durante a sessão aparecerão aqui."}
            </div>
          )}
        </div>

        {filteredRecords.length > LOG_PAGE_SIZE ? (
          <footer className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-border p-3 text-[11px] text-textMuted">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage((current) => Math.max(0, current - 1))}
              className="rounded-lg border border-border px-2 py-1.5 text-left disabled:cursor-not-allowed disabled:opacity-40 hover:bg-bg-subtle"
            >
              Mais recentes
            </button>
            <span>{page + 1}/{pageCount}</span>
            <button
              type="button"
              disabled={page >= pageCount - 1}
              onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))}
              className="rounded-lg border border-border px-2 py-1.5 text-right disabled:cursor-not-allowed disabled:opacity-40 hover:bg-bg-subtle"
            >
              Mais antigos
            </button>
          </footer>
        ) : null}
      </>
    ) : (
      <DiceRollPanel
        canAdjust={isMaster}
        hiddenSpells={runtime?.hiddenSpellEntries ?? []}
        revealHiddenSpell={isMaster ? (id) => { runtime?.dispatchHiddenSpell({ type: "session.hiddenSpell.reveal", id }) } : undefined}
        entries={displayedRolls}
        characterNames={characterNames}
        manualTarget={manualRollTarget}
        allowAnonymous={isMaster}
        privateRolls={privateRolls}
        digitalDiceEnabled={digitalDiceEnabled}
        onPrivateRollsChange={changePrivateRolls}
        onClear={clearDisplayedRolls}
      />
    )
  }

  function renderViewTabs() {
    if (!isMaster) return null
    return (
      <nav className="grid grid-cols-2 gap-1 border-b border-border bg-bg px-3 py-2" aria-label="Conteúdo do painel da sessão">
        <button
          type="button"
          aria-pressed={activeView === "logs"}
          onClick={() => setPanelView("logs")}
          className={
            activeView === "logs"
              ? "rounded-lg bg-accentBg px-3 py-2 text-xs font-semibold text-textH"
              : "rounded-lg px-3 py-2 text-xs font-medium text-textMuted transition-colors hover:bg-bg-subtle hover:text-textH"
          }
        >
          <span className="inline-flex items-center gap-1.5"><History className="h-3.5 w-3.5" /> Logs</span>
        </button>
        <button
          type="button"
          aria-pressed={activeView === "dice"}
          onClick={() => setPanelView("dice")}
          className={
            activeView === "dice"
              ? "rounded-lg bg-accentBg px-3 py-2 text-xs font-semibold text-textH"
              : "rounded-lg px-3 py-2 text-xs font-medium text-textMuted transition-colors hover:bg-bg-subtle hover:text-textH"
          }
        >
          <span className="inline-flex items-center gap-1.5"><Dices className="h-3.5 w-3.5" /> Dados</span>
        </button>
      </nav>
    )
  }

  return (
    <>
      {collapsed ? (
        <aside className="hidden w-14 shrink-0 flex-col items-center border-l border-border bg-bg-elevated xl:flex">
          <div className="flex h-16 w-full shrink-0 items-center justify-center border-b border-border">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-bg-subtle text-textMuted transition-colors hover:border-accentBorder hover:bg-accentBg hover:text-textH"
              title={`Mostrar ${activeView === "logs" ? "logs" : "rolagens"} da sessão`}
              aria-label={`Mostrar ${activeView === "logs" ? "logs" : "rolagens"} da sessão`}
            >
              <PanelRightOpen className="h-4 w-4" />
            </button>
          </div>
          <PanelIcon className="mt-3 h-4 w-4 text-textMuted" />
        </aside>
      ) : (
        <aside className="hidden w-80 shrink-0 flex-col border-l border-border bg-bg-elevated xl:flex">
          <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border px-4">
            <div className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-bg-subtle text-textMuted">
              <PanelIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-textH">{title}</div>
              <div className="text-xs text-textMuted">{subtitle}</div>
            </div>
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-textMuted transition-colors hover:bg-bg-subtle hover:text-textH"
              title="Ocultar painel da sessão"
              aria-label="Ocultar painel da sessão"
            >
              <PanelRightClose className="h-4 w-4" />
            </button>
          </header>

          {renderViewTabs()}
          {renderPanelContent()}
        </aside>
      )}

      <div className="xl:hidden">
        {mobileOpen ? (
          <button
            type="button"
            className="fixed inset-0 z-40 bg-black/35"
            aria-label="Fechar painel da sessão"
            onClick={() => setMobileOpen(false)}
          />
        ) : null}

        <section
          className={
            mobileOpen
              ? "fixed inset-x-0 bottom-0 z-50 flex max-h-[72dvh] flex-col overflow-hidden rounded-t-2xl border border-b-0 border-border bg-bg-elevated shadow-2xl"
              : "fixed inset-x-0 bottom-0 z-50 border-t border-border bg-bg-elevated shadow-2xl"
          }
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          aria-label={title}
        >
          <button
            type="button"
            onClick={() => setMobileOpen((current) => !current)}
            aria-expanded={mobileOpen}
            className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left"
          >
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border bg-bg-subtle text-textMuted">
              <PanelIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-textH">{title}</div>
              <div className="truncate text-[11px] text-textMuted">{subtitle}</div>
            </div>
            {mobileOpen ? (
              <ChevronDown className="h-5 w-5 shrink-0 text-textMuted" />
            ) : (
              <ChevronUp className="h-5 w-5 shrink-0 text-textMuted" />
            )}
          </button>

          {mobileOpen ? (
            <div className="flex min-h-0 flex-1 flex-col border-t border-border">
              {renderViewTabs()}
              {renderPanelContent()}
            </div>
          ) : null}
        </section>
      </div>
    </>
  )
}

function DiceRollPanel({
  canAdjust = false,
  hiddenSpells,
  revealHiddenSpell,
  entries,
  characterNames,
  manualTarget,
  allowAnonymous,
  privateRolls,
  digitalDiceEnabled,
  onPrivateRollsChange,
  onClear,
}: {
  canAdjust?: boolean
  hiddenSpells: HiddenSpellPublicEntry[]
  revealHiddenSpell?: (id: string) => void
  entries: RollFeedEntry[]
  characterNames: ReadonlyMap<string, string>
  manualTarget?: {
    characterId?: string
    initiativeEntryId?: string
    label: string
  }
  allowAnonymous: boolean
  privateRolls: boolean
  digitalDiceEnabled: boolean
  onPrivateRollsChange: (enabled: boolean) => void
  onClear: () => void
}) {
  const [manualExpression, setManualExpression] = useState("")
  const [manualError, setManualError] = useState("")
  const [attributionMode, setAttributionMode] = useState<"selected" | "none">("selected")

  function submitManualRoll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const anonymous = allowAnonymous && attributionMode === "none"
    if (!anonymous && !manualTarget) {
      setManualError("Nenhum personagem ou participante da iniciativa está selecionado.")
      return
    }

    const result = requestManualDiceRoll({
      characterId: anonymous ? undefined : manualTarget?.characterId,
      initiativeEntryId: anonymous ? undefined : manualTarget?.initiativeEntryId,
      expression: manualExpression,
    })
    if (!result.ok) {
      setManualError(result.message)
      return
    }

    setManualExpression(result.value.expression)
    setManualError("")
  }

  return (
    <>
      <div className="border-b border-border bg-bg px-3 py-2.5">
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-[11px] font-semibold text-textH">
              Ocultar dos outros jogadores
            </span>
            <span className="mt-0.5 block text-[9px] leading-4 text-textMuted">
              Quando ativo, só quem rolou e o mestre recebem a rolagem.
            </span>
          </span>
          <input
            type="checkbox"
            checked={privateRolls}
            onChange={(event) => onPrivateRollsChange(event.target.checked)}
            className="h-4 w-4 shrink-0 accent-current"
          />
        </label>
      </div>

      {digitalDiceEnabled ? (
      <form
        className="grid gap-2 border-b border-border bg-bg px-3 py-3"
        onSubmit={submitManualRoll}
      >
        <div className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">
          Rolagem manual
        </div>
        <div className="grid gap-1">
          <label className="text-[9px] font-medium uppercase tracking-wide text-textMuted">
            Identificação
          </label>
          {allowAnonymous ? (
            <Select
              value={attributionMode}
              onChange={(event) => {
                setAttributionMode(event.target.value as "selected" | "none")
                if (manualError) setManualError("")
              }}
              className="h-8 w-full text-[11px]"
            >
              <option value="selected" disabled={!manualTarget}>
                {manualTarget?.label ?? "Nenhum participante selecionado"}
              </option>
              <option value="none">Sem identificador</option>
            </Select>
          ) : (
            <div className="rounded-lg border border-border bg-bg-subtle px-2 py-1.5 text-[11px] text-textH">
              {manualTarget?.label ?? "Personagem"}
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={manualExpression}
            onChange={(event) => {
              setManualExpression(event.target.value)
              if (manualError) setManualError("")
            }}
            placeholder="1d6 + 2d8 + 6"
            aria-label="Expressão de dados"
            className="min-w-0 flex-1 rounded-lg border border-border bg-bg-subtle px-3 py-2 text-xs text-textH outline-none transition-colors placeholder:text-textMuted focus:border-accentBorder"
          />
          <button
            type="submit"
            disabled={
              !manualExpression.trim()
              || (attributionMode === "selected" && !manualTarget)
            }
            className="shrink-0 rounded-lg border border-accentBorder bg-accentBg px-3 py-2 text-xs font-semibold text-textH transition-colors hover:bg-bg-subtle disabled:cursor-not-allowed disabled:opacity-40"
          >
            Rolar
          </button>
        </div>
        <div className="text-[9px] leading-4 text-textMuted">
          Ex.: 1d20 + 5 · a-1d20 + 5 para vantagem · d-1d20 + 5 para desvantagem
        </div>
        {manualError ? (
          <div className="rounded-lg border border-danger bg-dangerBg px-2.5 py-2 text-[10px] leading-4 text-danger">
            {manualError}
          </div>
        ) : null}
      </form>
      ) : (
        <div className="border-b border-border bg-bg px-3 py-3">
          <div className="rounded-xl border border-accentBorder bg-accentBg/20 px-3 py-3 text-[11px] leading-5 text-textMuted">
            <span className="font-semibold text-textH">Dados físicos ativos.</span>{" "}
            Ações, habilidades e magias aparecem aqui sem rolagens digitais.
          </div>
        </div>
      )}

      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-[11px] text-textMuted">
          Resultados confirmados pelo servidor
        </span>
        {entries.length ? (
          <button
            type="button"
            onClick={onClear}
            className="rounded px-2 py-1 text-[10px] font-medium text-textMuted transition-colors hover:bg-bg-subtle hover:text-textH"
          >
            Limpar
          </button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {hiddenSpells.some(cast => cast.status !== "revealed") ? (
          <div className="mb-2 flex flex-col gap-2">
            {hiddenSpells.slice().reverse().filter(cast => cast.status !== "revealed").map(cast => (
              <article key={cast.id} className="rounded-xl border border-border bg-bg p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-textH">
                      {cast.actorLabel} — {cast.status === "revealed" ? cast.spellName : "Conjuração oculta"}
                    </div>
                    <div className="text-[10px] text-textMuted">
                      {cast.status === "revealed" ? `${cast.castLevel}º círculo` : "Magia, círculo e dados ocultos"}
                    </div>
                  </div>
                  {cast.status !== "revealed" && revealHiddenSpell ? (
                    <button type="button" onClick={() => revealHiddenSpell(cast.id)}
                      className="shrink-0 rounded-lg border border-border px-2 py-1 text-xs font-semibold text-textH">
                      Exibir
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        ) : null}
        {entries.length ? (
          <div className="flex flex-col gap-2">
            {entries.map((entry) => entry.type === "ability" ? (
              <AbilityRollEntry
                key={entry.id}
                entry={entry}
                characterName={characterNames.get(entry.characterId) ?? entry.characterId}
              />
            ) : entry.type === "action" ? (
              <ActionRollEntry
                key={entry.result.id}
                roll={entry.result}
                canAdjust={canAdjust}
                characterName={
                  (entry.result.characterId
                    ? characterNames.get(entry.result.characterId)
                    : undefined)
                  ?? entry.result.sourceName
                }
              />
            ) : (
              <DiceRollEntry
                key={entry.result.id}
                roll={entry.result}
                canAdjust={canAdjust}
                characterName={
                  (entry.result.characterId
                    ? characterNames.get(entry.result.characterId)
                    : undefined)
                  ?? entry.result.sourceName
                }
              />
            ))}
          </div>
        ) : !hiddenSpells.some(cast => cast.status !== "revealed") ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-xs leading-5 text-textMuted">
            As rolagens da sessão aparecerão aqui.
          </div>
        ) : null}
      </div>
    </>
  )
}

function AbilityRollEntry({ entry, characterName }: {
  entry: AbilityRollFeedEntry
  characterName: string
}) {
  return (
    <article className="overflow-hidden rounded-xl border border-accentBorder bg-bg">
      <header className="border-b border-border bg-accentBg px-3 py-2.5">
        <div className="truncate text-sm font-bold text-textH">{entry.title}</div>
        <div className="mt-0.5 text-[10px] text-textMuted">Habilidade · Rolagem ao usar</div>
      </header>
      <div className="grid gap-2 p-3">
        {entry.rolls.map((roll, index) => (
          <div key={`${roll.key}:${index}`} className="rounded-lg border border-border bg-bg-subtle p-3">
            <div className="text-[11px] font-semibold text-textH">{roll.label}</div>
            <div className="mt-1 text-[10px] text-textMuted">
              {roll.dice} → {roll.diceValue}
              {roll.formulaBonus !== 0 ? ` ${roll.formulaBonus >= 0 ? "+" : "−"} ${Math.abs(roll.formulaBonus)} (fórmula)` : ""}
            </div>
            <div className="mt-2 text-lg font-bold text-textH">
              {roll.total} <span className="text-xs font-medium text-textMuted">total</span>
            </div>
          </div>
        ))}
        <div className="flex items-center justify-between gap-2 text-[10px] text-textMuted">
          <span className="truncate">{characterName}</span>
          <time dateTime={entry.createdAt}>{formatTime(entry.createdAt)}</time>
        </div>
      </div>
    </article>
  )
}

export function ActionRollEntry({
  canAdjust = false,
  onAdjust,
  roll,
  characterName,
}: {
  roll: SessionActionRollResult
  canAdjust?: boolean
  onAdjust?: (request: SessionRollAdjustmentRequest) => void
  characterName?: string
}) {
  const attack = roll.attack
  const damage = roll.damage
  const adjustMode = (target: "attack" | "primary", mode: SessionDiceRollMode, instanceIndex?: number) =>
    canAdjust && roll.sourceType !== "macro" ? { rollId: roll.id, target, mode: nextRollMode(mode), instanceIndex } : undefined
  const adjustDamage = (critical: boolean, damageIndex: number, instanceIndex?: number) =>
    canAdjust && roll.sourceType !== "macro" ? { rollId: roll.id, target: "damage" as const, critical: !critical, damageIndex, instanceIndex } : undefined

  return (
    <article className="overflow-hidden rounded-xl border border-accentBorder bg-bg">
      <header className="border-b border-border bg-accentBg px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-textH">{roll.title}</div>
            {roll.subtitle ? <div className="mt-0.5 text-[10px] text-textMuted">{roll.subtitle}</div> : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {roll.visibility === "roller-master" ? (
              <span className="rounded-full border border-border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-textMuted">
                Privada
              </span>
            ) : null}
            {roll.critical ? (
              <span className="rounded-full border border-success px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-success">
                Crítico
              </span>
            ) : null}
          </div>
        </div>
        {roll.details?.length ? (
          <div className="mt-2 flex flex-wrap gap-1">
            {roll.details.map((detail) => (
              <span key={detail} className="rounded-full border border-border bg-bg px-2 py-0.5 text-[9px] text-textMuted">
                {detail}
              </span>
            ))}
          </div>
        ) : null}
      </header>

      <div className="grid gap-2 p-3">
        {roll.instances?.length ? (
          <div className="grid gap-2">
            {roll.instances.map((instance, index) => (
              <div key={`${instance.label}:${index}`} className="grid gap-2 rounded-lg border border-border bg-bg-subtle p-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">
                  {instance.label}
                </div>
                {instance.attack ? <ResolvedAttackBlock attack={instance.attack} adjustment={adjustMode("attack", instance.attack.mode, index)} onAdjust={onAdjust} /> : null}
                {instance.primary ? <ResolvedPrimaryRollBlock primary={instance.primary} /> : null}
                {instance.display !== undefined ? <MarkdownText text={instance.display} className="text-sm leading-5 text-textH" /> : null}
                {instance.damages?.map((entry, damageIndex) => (
                  <ResolvedDamageBlock
                    key={`${entry.label ?? "damage"}:${damageIndex}`}
                    damage={entry}
                    adjustment={entry.damageType !== "healing" ? adjustDamage(entry.critical, damageIndex, index) : undefined}
                    onAdjust={onAdjust}
                  />
                ))}
              </div>
            ))}
          </div>
        ) : attack ? (
          <ResolvedAttackBlock attack={attack} adjustment={adjustMode("attack", attack.mode)} onAdjust={onAdjust} />
        ) : null}

        {roll.primary ? (
          <ResolvedPrimaryRollBlock primary={roll.primary} adjustment={roll.primary.natural !== undefined && roll.primary.groups.length === 1 && roll.primary.groups[0].sides === 20 ? adjustMode("primary", roll.primary.mode) : undefined} onAdjust={onAdjust} />
        ) : null}

        {roll.save ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-bg-subtle px-3 py-2">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">Teste de resistência</div>
              {roll.save.onSuccess ? (
                <div className="mt-0.5 text-[10px] text-textMuted">
                  Sucesso: {roll.save.onSuccess === "half" ? "metade do dano" : roll.save.onSuccess === "full" ? "dano completo" : "sem dano"}
                </div>
              ) : null}
            </div>
            <div className="text-sm font-black text-textH">CD {roll.save.dc} · {CREATURE_ATTRIBUTE_LABELS[roll.save.attribute]}</div>
          </div>
        ) : null}

        {roll.check ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-bg-subtle px-3 py-2">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">Teste do alvo contra CD</div>
              {roll.check.onSuccess ? (
                <div className="mt-0.5 text-[10px] text-textMuted">
                  Sucesso: {roll.check.onSuccess === "half" ? "metade do dano" : roll.check.onSuccess === "full" ? "dano completo" : "sem dano"}
                </div>
              ) : null}
            </div>
            <div className="text-sm font-black text-textH">
              CD {roll.check.dc} · {roll.check.skill
                ? CREATURE_SKILL_OPTIONS.find(option => option.skill === roll.check!.skill)?.label ?? roll.check.skill
                : roll.check.attribute ? CREATURE_ATTRIBUTE_LABELS[roll.check.attribute] : "Teste"}
            </div>
          </div>
        ) : null}

        {damage ? <ResolvedDamageBlock damage={damage} adjustment={damage.damageType !== "healing" ? adjustDamage(damage.critical, 0) : undefined} onAdjust={onAdjust} /> : null}

        {roll.damages?.map((entry, index) => (
          <ResolvedDamageBlock
            key={`${entry.label ?? "damage"}:${index}`}
            damage={entry}
            adjustment={entry.damageType !== "healing" ? adjustDamage(entry.critical, index + (damage ? 1 : 0)) : undefined}
            onAdjust={onAdjust}
            halfOnSave={
              (roll.save?.onSuccess === "half" || roll.check?.onSuccess === "half")
                ? Math.floor(entry.total / 2)
                : undefined
            }
          />
        ))}

        <TotalDamage damages={[
          ...(damage ? [damage] : []),
          ...(roll.damages ?? []),
          ...(roll.instances?.flatMap(instance => instance.damages ?? []) ?? []),
        ]} />

        {roll.spellInformation?.length ? <SpellInformation entries={roll.spellInformation} /> : null}

        {roll.description ? (
          roll.sourceType === "macro" ? (
            <MarkdownText text={roll.description} className="rounded-lg border border-border bg-bg-subtle px-3 py-2 text-xs leading-5 text-text" />
          ) : roll.sourceType === "announcement" ? (
            <div className="whitespace-pre-wrap break-words rounded-lg border border-border bg-bg-subtle px-3 py-2 text-xs leading-5 text-text">
              {roll.description}
            </div>
          ) : (
            <details className="rounded-lg border border-border bg-bg-subtle px-3 py-2">
              <summary className="cursor-pointer text-[11px] font-semibold text-textH">Ver descrição</summary>
              <div className="mt-2 whitespace-pre-wrap break-words text-[11px] leading-5 text-text">{roll.description}</div>
            </details>
          )
        ) : null}

        <div className="flex items-center justify-between gap-2 text-[10px] text-textMuted">
          <span className="truncate">{characterName || "Personagem"}</span>
          <time dateTime={roll.createdAt}>{formatTime(roll.createdAt)}</time>
        </div>
      </div>
    </article>
  )
}

function ResolvedPrimaryRollBlock({
  adjustment, onAdjust,
  primary,
}: {
  primary: NonNullable<SessionActionRollResult["primary"]>
} & RollValueAdjustment) {
  const naturalClass = primary.natural === 20
    ? "text-success"
    : primary.natural === 1
      ? "text-danger"
      : "text-textH"
  const modeLabel =
    primary.mode === "advantage"
      ? " · Vantagem"
      : primary.mode === "disadvantage"
        ? " · Desvantagem"
        : ""

  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-lg border border-border bg-bg px-3 py-2">
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">
          {primary.label}{modeLabel}
        </div>
        <div className="mt-0.5 text-[10px] text-textMuted">
          {formatResolvedPrimary(primary)}
        </div>
      </div>
      <RollResultValue className={`text-2xl font-black ${naturalClass}`} adjustment={adjustment} onAdjust={onAdjust}>
        {primary.total}
      </RollResultValue>
    </div>
  )
}

function ResolvedAttackBlock({
  adjustment, onAdjust,
  attack,
}: {
  attack: NonNullable<SessionActionRollResult["attack"]>
} & RollValueAdjustment) {
  const attackClass = attack.natural === 20
    ? "text-success"
    : attack.natural === 1
      ? "text-danger"
      : "text-textH"

  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-lg border border-border bg-bg px-3 py-2">
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">
          Ataque{attack.mode === "advantage" ? " · Vantagem" : attack.mode === "disadvantage" ? " · Desvantagem" : ""}
        </div>
        <div className="mt-0.5 text-[10px] text-textMuted">{formatResolvedD20(attack)}</div>
      </div>
      <RollResultValue className={`text-2xl font-black ${attackClass}`} adjustment={adjustment} onAdjust={onAdjust}>{attack.total}</RollResultValue>
    </div>
  )
}

function TotalDamage({ damages }: { damages: { total: number; damageType?: string }[] }) {
  const components = damages.filter(damage => damage.damageType !== "healing")
  if (!components.length) return null
  const total = components.reduce((sum, damage) => sum + damage.total, 0)
  return <div className="flex items-center justify-between gap-3 rounded-lg border border-accentBorder bg-accentBg px-3 py-2">
    <span className="text-[11px] font-semibold text-textH">Dano total</span>
    <span className="text-2xl font-black text-textH">{total}</span>
  </div>
}

function ResolvedDamageBlock({
  adjustment, onAdjust,
  damage,
  halfOnSave,
}: {
  damage: NonNullable<SessionActionRollResult["damage"]>
  halfOnSave?: number
} & RollValueAdjustment) {
  const label = damage.label?.trim() || (damage.critical ? "Dano crítico" : "Dano")
  const rawType = damage.damageType?.trim()
  const type = rawType
    ? rawType === "healing" ? "Cura" : DAMAGE_TYPES.includes(rawType as DamageType)
      ? damageTypeLabel(rawType as DamageType)
      : rawType
    : undefined
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-lg border border-border bg-bg px-3 py-2">
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">
          {damage.damageType === "healing" && !damage.label?.trim() ? "Cura" : label}{type ? ` · ${type}` : ""}
        </div>
        <div className="mt-0.5 text-[10px] text-textMuted">{formatResolvedDamage(damage)}</div>
        {halfOnSave !== undefined ? (
          <div className="mt-0.5 text-[10px] font-medium text-textMuted">
            Em sucesso: {halfOnSave}
          </div>
        ) : null}
      </div>
      <RollResultValue className={damage.critical ? "text-2xl font-black text-success" : "text-2xl font-black text-textH"} adjustment={adjustment} onAdjust={onAdjust}>
        {damage.total}
      </RollResultValue>
    </div>
  )
}

function formatResolvedD20(roll: NonNullable<SessionActionRollResult["attack"]>) {
  if (!roll) return ""
  const group = roll.groups[0]
  const d20 = group.rolls.length > 1
    ? `[${group.rolls.join(", ")}] → ${group.kept}`
    : String(group.kept ?? group.rolls[0])
  return `${d20}${roll.modifier ? ` ${formatDiceModifier(roll.modifier)}` : ""}`
}

function formatResolvedDamage(
  damage: NonNullable<SessionActionRollResult["damage"]>,
) {
  const breakdown = formatResolvedGroups(
    damage.groups,
    damage.expression,
    "normal",
    damage.total - damage.modifier,
  )
  return `${breakdown}${damage.modifier ? ` ${formatDiceModifier(damage.modifier)}` : ""}`
    || String(damage.total)
}

function formatResolvedPrimary(
  primary: NonNullable<SessionActionRollResult["primary"]>,
): string {
  const breakdown = formatResolvedGroups(
    primary.groups,
    primary.expression,
    primary.mode,
    primary.total - primary.modifier,
  )
  return `${breakdown}${primary.modifier ? ` ${formatDiceModifier(primary.modifier)}` : ""}`
    || String(primary.total)
}

function formatResolvedGroups(
  groups: SessionDiceRollResult["groups"],
  expression?: string,
  mode: SessionDiceRollResult["mode"] = "normal",
  suppliedValue?: number,
): string {
  if (!groups.length) {
    return expression?.trim()
      ? suppliedValue !== undefined && Number.isFinite(suppliedValue)
        ? `${expression.trim()}: ${suppliedValue} (informado)`
        : `${expression.trim()} = valor informado`
      : suppliedValue !== undefined && Number.isFinite(suppliedValue)
        ? String(suppliedValue)
        : ""
  }

  return groups.map((group) => {
    const groupMode = group.mode ?? mode
    const advantagePrefix =
      group.kept !== undefined && group.sides === 20
        ? groupMode === "advantage"
          ? "a-"
          : groupMode === "disadvantage"
            ? "d-"
            : ""
        : ""
    const quantity =
      group.kept !== undefined ? 1 : group.quantity
    const dice = `${advantagePrefix}${quantity}d${group.sides}`
    const values =
      group.kept !== undefined
        ? group.rolls.length > 1
          ? `[${group.rolls.join(", ")}] → ${group.kept}`
          : String(group.kept)
        : group.rolls.length === 1
          ? String(group.rolls[0])
          : `[${group.rolls.join(", ")}]`
    return `${dice}: ${values}`
  }).join(" + ")
}

export function DiceRollEntry({
  canAdjust = false,
  onAdjust,
  roll,
  characterName,
}: {
  roll: SessionDiceRollResult
  canAdjust?: boolean
  onAdjust?: (request: SessionRollAdjustmentRequest) => void
  characterName?: string
}) {
  const naturalClass = roll.natural === 20
    ? "text-success"
    : roll.natural === 1
      ? "text-danger"
      : "text-textH"

  return (
    <article className="rounded-lg border border-border bg-bg px-3 py-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <div className="truncate text-xs font-semibold text-textH">{roll.label}</div>
            {roll.visibility === "roller-master" ? (
              <span className="shrink-0 rounded-full border border-border px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-textMuted">
                Privada
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 text-[10px] uppercase tracking-wide text-textMuted">
            {diceModeLabel(roll)}{roll.critical ? " · Crítico" : ""}
          </div>
        </div>
        <RollResultValue className={`shrink-0 text-2xl font-black ${naturalClass}`} onAdjust={onAdjust}
          adjustment={!canAdjust ? undefined : roll.kind === "damage" && roll.damageType !== "healing"
            ? { rollId: roll.id, target: "damage", damageIndex: 0, critical: !roll.critical }
            : roll.natural !== undefined && roll.groups.length === 1 && roll.groups[0].sides === 20
              ? { rollId: roll.id, target: "dice", mode: nextRollMode(roll.mode) } : undefined}>
          {roll.total}
        </RollResultValue>
      </div>

      <div className="mt-1 text-[10px] text-textMuted">
        {formatDiceBreakdown(roll)}
        {roll.damageType ? ` · ${DAMAGE_TYPES.includes(roll.damageType as DamageType) ? damageTypeLabel(roll.damageType as DamageType) : roll.damageType}` : ""}
      </div>
      {roll.damages?.length ? <div className="mt-2 grid gap-2">
        {roll.damages.map((damage, index) => <ResolvedDamageBlock key={`${damage.label ?? "rider"}:${index}`} damage={damage} onAdjust={onAdjust} adjustment={canAdjust && damage.damageType !== "healing" ? { rollId: roll.id, target: "damage", damageIndex: index + (roll.kind === "damage" ? 1 : 0), critical: !damage.critical } : undefined} />)}
      </div> : null}

      <TotalDamage damages={[
        ...(roll.kind === "damage" ? [roll] : []),
        ...(roll.damages ?? []),
      ]} />

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2 text-[10px] text-textMuted">
        <span className="truncate">
          {characterName || (roll.kind === "manual" && !roll.characterId ? "Sem identificador" : "Personagem")}
        </span>
        <time dateTime={roll.createdAt}>{formatTime(roll.createdAt)}</time>
      </div>
    </article>
  )
}

function diceModeLabel(roll: SessionDiceRollResult): string {
  if (roll.kind === "damage") return "Dano"
  if (roll.kind === "manual") {
    if (roll.mode === "advantage") return "Manual · Vantagem"
    if (roll.mode === "disadvantage") return "Manual · Desvantagem"
    return "Rolagem manual"
  }
  if (roll.mode === "advantage") return "Vantagem"
  if (roll.mode === "disadvantage") return "Desvantagem"
  return "Rolagem"
}

function formatDiceBreakdown(roll: SessionDiceRollResult): string {
  if (!roll.groups.length) return String(roll.total)

  if (roll.kind === "manual") {
    const dice = roll.groups.map((group) => {
      const advantagePrefix = group.kept !== undefined && group.sides === 20
        ? roll.mode === "advantage"
          ? "a-"
          : roll.mode === "disadvantage"
            ? "d-"
            : ""
        : ""
      const expressionQuantity = group.kept !== undefined ? 1 : group.quantity
      const label = `${advantagePrefix}${expressionQuantity}d${group.sides}`
      const values = group.kept !== undefined
        ? `[${group.rolls.join(", ")}] → ${group.kept}`
        : group.rolls.length === 1
          ? String(group.rolls[0])
          : `[${group.rolls.join(", ")}]`
      return `${label}: ${values}`
    }).join(" + ")
    return `${dice}${roll.modifier ? ` ${formatDiceModifier(roll.modifier)}` : ""}`
  }

  if (roll.kind === "damage") {
    const dice = roll.groups
      .flatMap((group) => group.rolls)
      .join(" + ")
    return `(${dice})${roll.modifier ? ` ${formatDiceModifier(roll.modifier)}` : ""}`
  }

  const group = roll.groups[0]
  const d20 = group.rolls.length > 1
    ? `[${group.rolls.join(", ")}] → ${group.kept}`
    : String(group.kept ?? group.rolls[0])

  return `${d20}${roll.modifier ? ` ${formatDiceModifier(roll.modifier)}` : ""}`
}

function formatDiceModifier(value: number): string {
  return value >= 0 ? `+${value}` : String(value)
}

function hasMatchingRestRecord(
  records: SessionLogRecord[],
  characterId: string,
  legacyCreatedAt: string,
  restType: "character.rest.short" | "character.rest.long",
): boolean {
  const legacyTime = new Date(legacyCreatedAt).getTime()
  if (!Number.isFinite(legacyTime)) return false
  return records.some((record) => {
    if (record.operation.type !== restType || record.operation.characterId !== characterId) return false
    const restTime = new Date(record.createdAt).getTime()
    return Number.isFinite(restTime) && Math.abs(restTime - legacyTime) <= REST_LEGACY_MATCH_WINDOW_MS
  })
}

function SessionLogEntry({ record, characterNames, customSystemDefinitions, canUndo, onUndo }: {
  record: SessionLogRecord
  characterNames: ReadonlyMap<string, string>
  customSystemDefinitions: CustomSystemDefinition[]
  canUndo: boolean
  onUndo: () => void
}) {
  const description = describeSessionOperation(record, characterNames, customSystemDefinitions)
  const timestamp = formatTime(record.createdAt)
  return (
    <article className={`rounded-lg border border-border bg-bg px-3 py-2.5 ${record.undoneAt ? "opacity-55" : ""}`}>
      <div className={record.undoneAt ? "text-xs leading-5 text-textMuted line-through" : "text-xs leading-5 text-textH"}>{description}</div>
      {record.undoneAt ? <div className="mt-1 text-[10px] font-medium text-textMuted">Desfeito por {record.undoneBy || "MASTER"}.</div> : null}
      <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-textMuted">
        <span className="truncate" title={record.actorId}>{record.actorName?.trim() || record.actorId}</span>
        <div className="flex items-center gap-2">
          {canUndo ? (
            <button type="button" onClick={onUndo} className="inline-flex items-center gap-1 rounded px-1.5 py-1 font-medium text-textMuted hover:bg-bg-subtle hover:text-textH" title="Desfazer esta alteração">
              <Undo2 className="h-3 w-3" /> Desfazer
            </button>
          ) : null}
          <time dateTime={record.createdAt}>{timestamp}</time>
        </div>
      </div>
    </article>
  )
}

function LegacyLogEntry({ record, characterNames, itemNames }: {
  record: GameOperationRecord
  characterNames: ReadonlyMap<string, string>
  itemNames: ReadonlyMap<string, string>
}) {
  const description = describeOperation(record.operation, characterNames, itemNames)
  return (
    <article className="rounded-lg border border-border bg-bg px-3 py-2.5">
      <div className="text-xs leading-5 text-textH">{description}</div>
      <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-textMuted">
        <span className="truncate" title={record.actorId}>{record.actorId}</span>
        <time dateTime={record.createdAt}>{formatTime(record.createdAt)}</time>
      </div>
    </article>
  )
}

function describeSessionOperation(
  record: SessionLogRecord,
  characterNames: ReadonlyMap<string, string>,
  customSystemDefinitions: CustomSystemDefinition[],
): string {
  const operation = record.operation
  const characterName = characterNames.get(operation.characterId) ?? "Personagem"
  switch (operation.type) {
    case "character.hp.set": return `Definiu os PV de ${characterName} para ${operation.value}.`
    case "character.hp.temporary.set": return `Definiu os PV temporários de ${characterName} para ${operation.value}.`
    case "character.hp.temporary.add": return `${characterName} recebeu ${operation.amount} PV temporários.`
    case "character.hp.damage": return `${characterName} sofreu ${operation.amount} de dano.`
    case "character.hp.heal": return `${characterName} recuperou ${operation.amount} PV.`
    case "character.hp.max.set": return `Definiu o máximo real de ${characterName} para ${operation.value} PV.`
    case "character.hp.currentMax.adjust": return operation.amount > 0 ? `Aumentou o máximo atual de ${characterName} em ${operation.amount} PV.` : `Reduziu o máximo atual de ${characterName} em ${Math.abs(operation.amount)} PV.`
    case "character.hp.currentMax.restore": return `Restaurou o máximo atual de ${characterName}.`
    case "character.hitDice.use": return `${characterName} usou ${operation.amount} ${operation.side} de vida.`
    case "character.hitDice.recover": return `${characterName} recuperou ${operation.amount} ${operation.side} de vida.`
    case "character.hitDice.add": return `Adicionou ${operation.amount} ${operation.side} de vida a ${characterName}.`
    case "character.hitDice.remove": return `Removeu o pool ${operation.side} de dados de vida de ${characterName}.`
    case "character.attribute.set": return `Definiu ${attributeLabel(operation.attribute)} de ${characterName} para ${operation.value}.`
    case "character.savingThrow.set": return operation.proficient ? `${characterName} ganhou proficiência no teste de resistência de ${attributeLabel(operation.attribute)}.` : `${characterName} perdeu proficiência no teste de resistência de ${attributeLabel(operation.attribute)}.`
    case "character.skill.set": {
      const skill = skillLabel(operation.skill)
      if (operation.proficiency === "half") return `${characterName} ganhou meia proficiência em ${skill}.`
      if (operation.proficiency === "expertise") return `${characterName} ganhou especialização em ${skill}.`
      if (operation.proficiency === "proficient") return `${characterName} ganhou proficiência em ${skill}.`
      return `${characterName} perdeu a proficiência manual em ${skill}.`
    }
    case "character.condition.add": return `Adicionou a condição ${operation.condition.name} a ${characterName}.`
    case "character.condition.update": return `Editou a condição ${operation.condition.name} de ${characterName}.`
    case "character.condition.remove": return `Removeu uma condição de ${characterName}.`
    case "character.concentration.start": return `${characterName} começou a concentrar em ${operation.spellName}.`
    case "character.concentration.end": return operation.reason === "failed-save" ? `${characterName} falhou no teste e perdeu a concentração.` : `${characterName} encerrou a concentração.`
    case "character.stat.armorClass.set": return `Definiu a CA de ${characterName} para ${formatStat(operation.value)}.`
    case "character.stat.initiative.set": return `Definiu a iniciativa de ${characterName} para ${formatSignedStat(operation.value)}.`
    case "character.stat.mobility.set": return `Definiu a mobilidade de ${characterName} para ${formatStat(operation.value)}.`
    case "character.stat.passivePerception.set": return `Definiu a percepção passiva de ${characterName} para ${formatStat(operation.value)}.`
    case "character.stat.exhaustion.set": return `Definiu a exaustão de ${characterName} para ${operation.value}.`
    case "character.stat.inspiration.set": return operation.value ? `${characterName} recebeu inspiração.` : `${characterName} gastou a inspiração.`
    case "character.stat.experience.set": return `Definiu a experiência de ${characterName} para ${operation.value.toLocaleString("pt-BR")} XP.`
    case "character.rest.short": {
      const rolls = operation.hitDiceRolls?.map(die => `d${die.sides}: ${die.value}`).join(", ")
      return `${characterName} concluiu um descanso curto (${operation.healing} PV de cura${rolls ? `; ${rolls}` : ""}).`
    }
    case "character.rest.long":
      return operation.resourceFree
        ? `O mestre concedeu a ${characterName} um descanso longo completo sem consumir suprimentos.`
        : `${characterName} concluiu um descanso longo${operation.recovery === "partial" ? " parcial" : ""}.`
    case "character.ability.save": return `Atualizou ${operation.ability.name || "uma habilidade"} de ${characterName}.`
    case "character.ability.remove": return `Removeu ${operation.abilityName || "uma habilidade"} de ${characterName}.`
    case "character.ability.use": return `${characterName} usou ${operation.abilityName || "uma habilidade"}.${formatBonusRollResults(operation.bonusRollResults)}`
    case "character.ability.usage.spend": return `${characterName} gastou um uso de ${operation.abilityName || "uma habilidade"}.`
    case "character.ability.restore": return `Restaurou uma carga de ${operation.abilityName || "habilidade"} de ${characterName}.`
    case "character.ability.deactivate": return `Desativou ${operation.abilityName || "uma habilidade"} de ${characterName}.`
    case "character.ability.effect.remove": return `Removeu um efeito de arma ativo de ${characterName}.`
    case "character.damageAffinities.set": return `Atualizou as afinidades de dano de ${characterName}.`
    case "character.customSystem.field.set":
    case "character.customSystem.field.remove":
    case "character.customSystem.resource.set":
    case "character.customSystem.resource.adjust":
    case "character.customSystem.resource.reset":
    case "character.customSystem.ability.add":
    case "character.customSystem.ability.remove":
    case "character.customSystem.ability.field.set":
    case "character.customSystem.ability.learned.set":
    case "character.customSystem.ability.prepared.set":
    case "character.customSystem.ability.usage.set":
    case "character.customSystem.ability.activate":
    case "character.customSystem.action.execute":
    case "character.customSystem.automation.execute":
      return describeCustomSystemOperation(record, characterName, customSystemDefinitions)
    case "character.spell.cast": return `${characterName} conjurou ${operation.spellIndex}${operation.castLevel > 0 ? ` no nível ${operation.castLevel}` : ""}.`
    case "character.spell.prepare": return `${operation.prepared ? "Preparou" : "Despreparou"} ${operation.spellIndex} para ${characterName}.`
    case "character.spell.add": return `Adicionou uma magia à lista de ${characterName}.`
    case "character.spell.remove": return `Removeu ${operation.spellIndex} da lista de ${characterName}.`
    case "character.spell.castingDescription.add": return `Adicionou uma descrição de conjuração para ${operation.spellIndex} de ${characterName}.`
    case "character.spell.castingDescription.update": return `Editou uma descrição de conjuração de ${operation.spellIndex} de ${characterName}.`
    case "character.spell.castingDescription.remove": return `Removeu uma descrição de conjuração de ${operation.spellIndex} de ${characterName}.`
    case "character.spellSlot.spend": return `${characterName} gastou um espaço de magia de nível ${operation.level}.`
    case "character.spellSlot.restore": return `${characterName} recuperou um espaço de magia de nível ${operation.level}.`
    case "character.pactSlot.spend": return `${characterName} gastou um espaço de Pacto.`
    case "character.pactSlot.restore": return `${characterName} recuperou um espaço de Pacto.`
    case "character.customSpellSlot.spend": return `${characterName} gastou um espaço de magia customizado de nível ${operation.level}.`
    case "character.customSpellSlot.restore": return `${characterName} recuperou um espaço de magia customizado de nível ${operation.level}.`
    case "character.metamagic.add": return `Adicionou a metamagia ${operation.metamagicId} a ${characterName}.`
    case "character.metamagic.remove": return `Removeu a metamagia ${operation.metamagicId} de ${characterName}.`
    case "character.sorceryPoint.spend": return `${characterName} gastou 1 ponto de feitiçaria.`
    case "character.sorceryPoint.restore": return `${characterName} recuperou 1 ponto de feitiçaria.`
    case "character.ki.spend": return `${characterName} gastou 1 ponto de Ki.`
    case "character.ki.restore": return `${characterName} recuperou 1 ponto de Ki.`
    case "character.channelDivinity.spend": return `${characterName} gastou 1 uso de Canalizar Divindade.`
    case "character.channelDivinity.restore": return `${characterName} recuperou 1 uso de Canalizar Divindade.`
    case "character.equipment.item.update": return `Atualizou um equipamento de ${characterName}.`
    case "character.equipment.move": return `Moveu um equipamento de ${characterName} para ${operation.destination === "pocket" ? "o bolso" : "o inventário"}.`
    case "character.equipment.attunement.toggle": return `Alterou a sintonia de um item de ${characterName}.`
    case "character.equipment.pocket.unequip": return `${characterName} tirou um item do bolso.`
    case "character.equipment.pocket.wield": return `${characterName} empunhou uma arma do bolso.`
    case "character.equipment.pocket.use": return `${characterName} usou um item do bolso.`
    case "character.inventory.item.add": return `Adicionou um item ao inventário de ${characterName}.`
    case "character.inventory.item.update": return `Atualizou um item do inventário de ${characterName}.`
    case "character.inventory.item.remove": return `Removeu um item do inventário de ${characterName}.`
    case "character.inventory.item.consume": return `${characterName} consumiu um item.`
    case "character.ammunition.spend": {
      const outcomes = (operation as typeof operation & { ammunitionOutcomes?: Array<{ name: string; destroyed: number; recoverable: number }> }).ammunitionOutcomes
      return `${characterName} gastou munição de ${operation.quantity} disparo(s): ${operation.ammunitionName || "munição"}.`
        + (Array.isArray(outcomes) ? " " + outcomes.map(outcome => `${outcome.name}: ${outcome.destroyed} destruída(s), ${outcome.recoverable} recuperável(is).`).join(" ") : "")
    }
    case "character.inventory.item.equip": return `${characterName} equipou um item do inventário.`
    case "character.inventory.bag.toggle": return `${characterName} moveu um item para dentro/fora da Bolsa Mágica.`
    case "character.inventory.currenciesBag.set": return `${characterName} ${operation.insideBagOfHolding ? "guardou" : "retirou"} as moedas da Bolsa Mágica.`
    case "character.inventory.attunement.toggle": return `${characterName} alterou a sintonia de um item.`
    case "inventory.item.transfer": return `Transferiu ${operation.request.quantity}× item de ${locationLabel(operation.request.from, characterNames)} para ${locationLabel(operation.request.to, characterNames)}.`
    case "party.depot.create": return `Criou o depósito “${operation.name}”.`
    case "party.depot.update": return "Atualizou as configurações de um depósito do grupo."
    case "party.supplies.day.consume": return "Consumiu os suprimentos de um dia de todo o grupo.";
    case "party.item.add": return `Adicionou um item ao inventário do grupo.`
    case "party.item.update": return `Atualizou um item do inventário do grupo.`
    case "party.item.remove": return `Removeu um item do inventário do grupo.`
    case "party.settings.carryCapacity.set": return `Definiu a capacidade de transporte do grupo para ${formatStat(operation.value)}.`
    case "party.settings.additionalSupplyConsumption.set": return `Definiu o consumo adicional do grupo para ${formatStat(operation.value)} porções por descanso.`
    case "ground.item.add": return `Adicionou um item ao chão.`
    case "ground.item.update": return `Atualizou um item no chão.`
    case "ground.item.remove": return `Removeu um item no chão.`
    case "character.equipment.move.ground": return `${characterName} colocou um equipamento no chão.`
    case "mission.add": return `Adicionou a missão “${operation.mission.title || "Sem título"}”.`
    case "mission.update": return `Atualizou a missão “${operation.mission.title || "Sem título"}”.`
    case "mission.delete": return `Excluiu uma missão da sessão.`
    case "mission.status.set": return `Moveu uma missão para ${missionStatusLabel(operation.status)}.`
    case "mission.objective.toggle": return `Alterou o estado de um objetivo de missão.`
    case "initiative.entries.add": return operation.entries.length === 1 ? `Adicionou um participante à iniciativa.` : `Adicionou ${operation.entries.length} participantes à iniciativa.`
    case "initiative.entry.update":
      return operation.experienceAward
        ? `Confirmou a derrota e concedeu ${operation.experienceAward.perCharacter} XP para cada um dos ${operation.experienceAward.recipientCount} personagens jogadores na iniciativa.`
        : "Atualizou um participante da iniciativa."
    case "initiative.entry.remove": return `Removeu um participante da iniciativa.`
    case "initiative.sort": return `Ordenou a iniciativa.`
    case "initiative.combat.start": return `Iniciou o combate.`
    case "initiative.combat.end": return `Encerrou o combate.`
    case "initiative.turn.next": return `Avançou para o próximo turno da iniciativa.`
    case "initiative.turn.previous": return `Voltou para o turno anterior da iniciativa.`
    case "initiative.allies.trade": return `Trocou a ordem de dois aliados na iniciativa.`
    case "initiative.viewMode.set": return `Alterou a visualização da iniciativa para ${operation.viewMode === "cards" ? "cartões" : "tabela"}.`
    case "initiative.settings.update": return `Alterou as configurações de saves de morte da iniciativa.`
    case "initiative.deathSaves.set": return `Atualizou os saves de morte de um personagem na iniciativa (${operation.successes} sucessos, ${operation.failures} falhas).`
    case "initiative.conditions.bulk": return operation.mode === "add" ? `Aplicou uma condição em ${operation.entryIds.length} participantes da iniciativa.` : `Removeu ${operation.conditionName || "uma condição"} de ${operation.entryIds.length} participantes da iniciativa.`
    case "initiative.spellSlot.restore": return `Recuperou 1 espaço de magia de ${operation.level}º círculo pela iniciativa.`
    case "initiative.hp.apply": {
      const count = operation.entryIds.length
      if (operation.mode === "damage") {
        const requested = operation.parts.reduce((total, part) => total + part.amount, 0)
        return `Aplicou ${requested} de dano em ${count} alvo${count === 1 ? "" : "s"} pela iniciativa.`
      }
      if (operation.mode === "heal") return `Curou ${count} alvo${count === 1 ? "" : "s"} pela iniciativa.`
      return `Adicionou PV temporários a ${count} alvo${count === 1 ? "" : "s"} pela iniciativa.`
    }
    case "initiative.customAction.execute": {
      const definition = customSystemDefinitions.find((entry) => entry.id === operation.systemId)
      const action = definition?.actions?.find((entry) => entry.id === operation.actionId)
      return `Executou ${action?.name ?? operation.actionId} em ${operation.entryIds.length} alvo${operation.entryIds.length === 1 ? "" : "s"} da iniciativa${definition ? ` — ${definition.name}` : ""}.`
    }
    case "initiative.reset": return `Limpou o combate atual.`
    case "character.proficiency.add": return `${characterName} ganhou a proficiência ${getProficiencyDisplayName(operation.proficiency)}.`
    case "character.proficiency.remove": return `${characterName} perdeu a proficiência ${operation.proficiencyName || "selecionada"}.`
    case "character.race.replace": return `${characterName} atualizou a raça.`
    case "character.race.spells.replace": return `${characterName} atualizou as magias raciais.`
    case "character.profile.replace": return `${characterName} atualizou o perfil.`
    case "character.profile.background.save": return `${characterName} atualizou o antecedente.`
    case "character.profile.background.remove": return `${characterName} removeu o antecedente.`
    case "character.session.add": return `Adicionou ${characterName} à sessão.`
    case "character.session.remove": return `Removeu ${characterName} da sessão.`
    case "character.session.owner.set": return `Alterou o jogador responsável por ${characterName}.`
    case "character.session.resync": return `Ressincronizou ${characterName} com a sessão.`
    case "character.hp.undo": return `Desfez uma alteração de ${characterName}.`
  }
  return "Registrou uma ação na sessão."
}

function describeCustomSystemOperation(
  record: SessionLogRecord,
  characterName: string,
  definitions: CustomSystemDefinition[],
): string {
  const operation = record.operation as SessionCustomSystemOperation
  const definition = definitions.find((entry) => entry.id === operation.systemId)
  const systemName = definition?.name ?? operation.systemId
  const previous = previousCustomSystemState(record, operation.systemId)
  const suffix = ` — ${systemName}.`

  switch (operation.type) {
    case "character.customSystem.field.set": {
      const fieldName = definition?.fields.find((field) => field.id === operation.fieldId)?.name ?? operation.fieldId
      const previousValue = previous?.fields[operation.fieldId]
      return previousValue === undefined
        ? `${characterName} definiu ${fieldName} como ${formatLogValue(operation.value)}${suffix}`
        : `${characterName} alterou ${fieldName} de ${formatLogValue(previousValue)} para ${formatLogValue(operation.value)}${suffix}`
    }
    case "character.customSystem.field.remove": {
      const fieldName = definition?.fields.find((field) => field.id === operation.fieldId)?.name ?? operation.fieldId
      return `${characterName} removeu o valor de ${fieldName}${suffix}`
    }
    case "character.customSystem.resource.set": {
      const resourceName = definition?.resources.find((resource) => resource.id === operation.resourceId)?.name ?? operation.resourceId
      const previousValue = previous?.resources[operation.resourceId]?.current
      return previousValue === undefined
        ? `${characterName} definiu ${resourceName} como ${operation.state.current}${suffix}`
        : `${characterName} alterou ${resourceName} de ${previousValue} para ${operation.state.current}${suffix}`
    }
    case "character.customSystem.resource.adjust": {
      const resourceName = definition?.resources.find((resource) => resource.id === operation.resourceId)?.name ?? operation.resourceId
      const previousValue = previous?.resources[operation.resourceId]?.current
      if (previousValue !== undefined) {
        return `${characterName} alterou ${resourceName} de ${previousValue} para ${previousValue + operation.amount}${suffix}`
      }
      return `${characterName} ${operation.amount > 0 ? "aumentou" : "reduziu"} ${resourceName} em ${Math.abs(operation.amount)}${suffix}`
    }
    case "character.customSystem.resource.reset": {
      const resourceName = definition?.resources.find((resource) => resource.id === operation.resourceId)?.name ?? operation.resourceId
      return `${characterName} restaurou ${resourceName}${suffix}`
    }
    case "character.customSystem.collection.entry.add": {
      const collectionName = definition?.collections?.find((entry) => entry.id === operation.collectionId)?.name ?? operation.collectionId
      return `${characterName} adicionou um registro em ${collectionName}${suffix}`
    }
    case "character.customSystem.collection.entry.remove": {
      const collectionName = definition?.collections?.find((entry) => entry.id === operation.collectionId)?.name ?? operation.collectionId
      return `${characterName} removeu um registro de ${collectionName}${suffix}`
    }
    case "character.customSystem.collection.entry.field.set": {
      const collection = definition?.collections?.find((entry) => entry.id === operation.collectionId)
      const fieldName = collection?.fields.find((field) => field.id === operation.fieldId)?.name ?? operation.fieldId
      return `${characterName} alterou ${fieldName} em ${collection?.name ?? operation.collectionId} para ${formatLogValue(operation.value)}${suffix}`
    }
    case "character.customSystem.ability.add": {
      const abilityName = customAbilityName(definition, operation.ability, previous)
      return `${characterName} adicionou a habilidade ${abilityName}${suffix}`
    }
    case "character.customSystem.ability.remove": {
      const abilityName = customAbilityNameById(definition, previous, operation.abilityId)
      return `${characterName} removeu a habilidade ${abilityName}${suffix}`
    }
    case "character.customSystem.ability.field.set": {
      const ability = previous?.abilities.find((entry) => entry.id === operation.abilityId)
      const abilityName = customAbilityName(definition, ability, previous)
      const fieldName = customAbilityFieldName(definition, ability, operation.fieldId)
      return `${characterName} alterou ${fieldName} de ${abilityName} para ${formatLogValue(operation.value)}${suffix}`
    }
    case "character.customSystem.ability.learned.set": {
      const abilityName = customAbilityNameById(definition, previous, operation.abilityId)
      return `${characterName} ${operation.learned ? "aprendeu" : "desaprendeu"} ${abilityName}${suffix}`
    }
    case "character.customSystem.ability.prepared.set": {
      const abilityName = customAbilityNameById(definition, previous, operation.abilityId)
      return `${characterName} ${operation.prepared ? "preparou" : "despreparou"} ${abilityName}${suffix}`
    }
    case "character.customSystem.ability.usage.set": {
      const abilityName = customAbilityNameById(definition, previous, operation.abilityId)
      const oldUsed = previous?.abilities.find((entry) => entry.id === operation.abilityId)?.usage?.used
      return oldUsed === undefined
        ? `${characterName} definiu os usos consumidos de ${abilityName} para ${operation.used}${suffix}`
        : `${characterName} alterou os usos consumidos de ${abilityName} de ${oldUsed} para ${operation.used}${suffix}`
    }
    case "character.customSystem.ability.activate": {
      const abilityName = customAbilityNameById(definition, previous, operation.abilityId)
      return `${characterName} usou ${abilityName}${customRollDetails(operation)}${suffix}`
    }
    case "character.customSystem.action.execute": {
      const actionName = definition?.actions?.find((action) => action.id === operation.actionId)?.name ?? operation.actionId
      return `${characterName} executou ${actionName}${customRollDetails(operation)}${suffix}`
    }
    case "character.customSystem.automation.execute": {
      const automationName = definition?.automations.find((automation) => automation.id === operation.automationId)?.name ?? operation.automationId
      return `${characterName} executou a automação ${automationName}${suffix}`
    }
  }
}

function formatBonusRollResults(results: BonusRollResolution[] | undefined): string {
  if (!results?.length) return ""
  return ` Rolagem: ${results.map((result) => {
    const formula = result.formulaBonus !== 0
      ? ` ${result.formulaBonus >= 0 ? "+" : "−"} ${Math.abs(result.formulaBonus)} fórmula`
      : ""
    return `${result.dice} = ${result.diceValue}${formula}; total ${result.total}`
  }).join(" · ")}.`
}

function customRollDetails(
  operation: Extract<SessionCustomSystemOperation, {
    type: "character.customSystem.ability.activate" | "character.customSystem.action.execute"
  }>,
): string {
  if (operation.rollSummary?.length) {
    return ` — ${operation.rollSummary.join(" · ")}`
  }
  if (operation.rollValue === undefined) return ""
  const dice = operation.rollDice?.trim()
  const base = dice
    ? ` — rolagem ${dice} = ${operation.rollValue}`
    : ` — rolagem = ${operation.rollValue}`
  if (
    operation.rollTotal === undefined
    || operation.rollTotal === operation.rollValue
  ) {
    return base
  }
  return `${base}; total com fórmula ${operation.rollTotal}`
}

function previousCustomSystemState(
  record: SessionLogRecord,
  systemId: string,
): CharacterCustomSystemState | undefined {
  const reverse = record.reverseOperation as {
    type?: string
    snapshot?: {
      ability?: {
        character?: {
          sheet?: { customSystems?: CharacterCustomSystemState[] }
        }
      }
    }
  }
  if (reverse.type !== "character.ability.restore") return undefined
  return reverse.snapshot?.ability?.character?.sheet?.customSystems?.find(
    (state) => state.systemId === systemId,
  )
}

function customAbilityNameById(
  definition: CustomSystemDefinition | undefined,
  state: CharacterCustomSystemState | undefined,
  abilityId: string,
): string {
  return customAbilityName(
    definition,
    state?.abilities.find((ability) => ability.id === abilityId),
    state,
  )
}

function customAbilityName(
  definition: CustomSystemDefinition | undefined,
  ability: CustomAbilityInstance | undefined,
  _state: CharacterCustomSystemState | undefined,
): string {
  if (!ability) return "uma habilidade"
  const type = definition?.abilityTypes.find((entry) => entry.id === ability.abilityTypeId)
  if (!type) return ability.id
  const title = ability.values[type.display.titleFieldId]
  const formatted = formatLogValue(title)
  return formatted === "—" ? type.name : formatted
}

function customAbilityFieldName(
  definition: CustomSystemDefinition | undefined,
  ability: CustomAbilityInstance | undefined,
  fieldId: string,
): string {
  const type = definition?.abilityTypes.find((entry) => entry.id === ability?.abilityTypeId)
  return type?.fields.find((field) => field.id === fieldId)?.name ?? fieldId
}

function formatLogValue(value: JsonValue | undefined): string {
  if (value === undefined || value === null) return "—"
  if (typeof value === "boolean") return value ? "Sim" : "Não"
  if (typeof value === "string" || typeof value === "number") return String(value)
  if (Array.isArray(value)) return value.map((entry) => formatLogValue(entry)).join(", ")
  return JSON.stringify(value)
}

function describeOperation(operation: GameOperation, characterNames: ReadonlyMap<string, string>, itemNames: ReadonlyMap<string, string>): string {
  const characterName = (id: string) => characterNames.get(id) ?? "Personagem"
  switch (operation.type) {
    case "character.add": return `Adicionou ${operation.character.name || "um personagem"} à sessão.`
    case "character.replace": return `Atualizou a ficha de ${characterName(operation.characterId)}.`
    case "character.delete": return `Removeu ${characterName(operation.characterId)} da sessão.`
    case "character.longRest.complete": return `${characterName(operation.characterId)} concluiu um descanso longo.`
    case "character.hp.set": return `Definiu os PV de ${characterName(operation.characterId)} para ${operation.value}.`
    case "character.hp.temporary.set": return `Definiu os PV temporários de ${characterName(operation.characterId)} para ${operation.value}.`
    case "character.hp.damage": return `${characterName(operation.characterId)} sofreu ${operation.amount} de dano.`
    case "character.hp.heal": return `${characterName(operation.characterId)} recuperou ${operation.amount} PV.`
    case "character.ability.add": return `Adicionou ${operation.ability.name || "uma habilidade"} a ${characterName(operation.characterId)}.`
    case "character.ability.save": return `Atualizou ${operation.ability.name || "uma habilidade"} de ${characterName(operation.characterId)}.`
    case "character.ability.remove": return `Removeu uma habilidade de ${characterName(operation.characterId)}.`
    case "character.ability.use": return `${characterName(operation.characterId)} usou uma habilidade.`
    case "character.ability.restore": return `Restaurou uma carga de habilidade de ${characterName(operation.characterId)}.`
    case "character.ability.reset": return `Restaurou as habilidades de ${characterName(operation.characterId)}.`
    case "character.spellSlot.spend": return `${characterName(operation.characterId)} gastou um espaço de magia de nível ${operation.level}.`
    case "character.spellSlot.restore": return `${characterName(operation.characterId)} recuperou um espaço de magia de nível ${operation.level}.`
    case "character.pactSlot.spend": return `${characterName(operation.characterId)} gastou um espaço de Pacto.`
    case "character.pactSlot.restore": return `${characterName(operation.characterId)} recuperou um espaço de Pacto.`
    case "party.item.add": return `Adicionou ${operation.item.name} ao Inventário do grupo.`
    case "party.item.update": return `Atualizou ${operation.item.name} no Inventário do grupo.`
    case "party.item.remove": return `Removeu ${itemNames.get(operation.itemId) ?? "um item"} do Inventário do grupo.`
    case "ground.item.add": return `Colocou ${operation.item.name} no chão.`
    case "ground.item.update": return `Atualizou ${operation.item.name} no chão.`
    case "ground.item.remove": return `Removeu ${itemNames.get(operation.itemId) ?? "um item"} do chão.`
    case "inventory.item.transfer": {
      const itemName = itemNames.get(operation.request.itemId) ?? "Item"
      return `Moveu ${operation.request.quantity}× ${itemName} de ${locationLabel(operation.request.from, characterNames)} para ${locationLabel(operation.request.to, characterNames)}.`
    }
  }
}

function attributeLabel(attribute: "str" | "dex" | "con" | "int" | "wis" | "cha"): string {
  return ({ str: "FOR", dex: "DES", con: "CON", int: "INT", wis: "SAB", cha: "CAR" })[attribute]
}

function skillLabel(skill: SessionSkill): string {
  const labels: Record<SessionSkill, string> = {
    acrobatics: "Acrobacia",
    arcana: "Arcanismo",
    athletics: "Atletismo",
    animalHandling: "Lidar com Animais",
    performance: "Atuação",
    deception: "Enganação",
    stealth: "Furtividade",
    history: "História",
    intimidation: "Intimidação",
    insight: "Intuição",
    investigation: "Investigação",
    medicine: "Medicina",
    nature: "Natureza",
    perception: "Percepção",
    persuasion: "Persuasão",
    sleightOfHand: "Prestidigitação",
    religion: "Religião",
    survival: "Sobrevivência",
  }
  return labels[skill]
}

function missionStatusLabel(status: "available" | "accepted" | "completed"): string {
  return ({ available: "Disponíveis", accepted: "Aceitas", completed: "Concluídas" })[status]
}

function locationLabel(location: InventoryLocation, characterNames: ReadonlyMap<string, string>): string {
  if (location.type === "party") return "Inventário do grupo"
  if (location.type === "ground") return "Chão"
  return characterNames.get(location.characterId) ?? "um personagem"
}

function formatStat(value: number): string {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 2 })
}

function formatSignedStat(value: number): string {
  return `${value >= 0 ? "+" : ""}${formatStat(value)}`
}

function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
}
