import { InitiativeRosterTable } from "../../../../../packages/game-ui/src/InitiativeRosterTable"
import { HeartPulse, Pencil, Play, Trash2, Zap } from "lucide-react"

import { Button } from "../../components/ui/Button"
import type { InitiativeEntry } from "../../models/initiative/Initiative"
import {
  ArmorClassEditor,
  ConditionChips,
  DeathSaveCounter,
  EntryIdentity,
  InitiativeVisibilityButton,
  InitiativeDefeatButton,
  HitPointEditor,
  InitiativeEditor,
  TradeControls,
} from "./InitiativeEntryParts"
import type { InitiativeRosterProps } from "./initiativeRosterTypes"

type InitiativeTableProps = InitiativeRosterProps & {
  readOnly?: boolean
  canViewPrivateStats?: (entry: InitiativeEntry) => boolean
  canOpenEntry?: (entry: InitiativeEntry) => boolean
  canViewDeathSaves?: (entry: InitiativeEntry) => boolean
  canEditDeathSaves?: (entry: InitiativeEntry) => boolean
  onDeathSaves?: (entry: InitiativeEntry, deathSaves: { successes: number; failures: number }) => void
}

export function InitiativeTable(props: InitiativeTableProps) {
  return (
    <InitiativeRosterTable
      entries={props.entries}
      getKey={(entry) => entry.id}
      headings={["Turno", "Iniciativa", "Participante", "PV", "CA", "Condições", "Troca", "Ações"]}
      renderRows={(entry) => <TableEntryRows entry={entry} {...props} />}
    />
  )
}

function TableEntryRows({
  entry,
  activeEntryId,
  roundAnchorEntryId,
  round,
  started,
  patchEntry,
  onOpen,
  onRename,
  onHpAction,
  selectedEntryIds,
  onSelectEntry,
  onCondition,
  onRemove,
  onTrade,
  canTrade,
  onRemoveCondition,
  readOnly = false,
  canViewPrivateStats,
  canOpenEntry,
  canViewDeathSaves,
  canEditDeathSaves,
  onDeathSaves,
}: InitiativeTableProps & { entry: InitiativeEntry }) {
  const active = entry.id === activeEntryId
  const showPrivateStats = !readOnly || Boolean(canViewPrivateStats?.(entry))
  const canOpen = !readOnly || Boolean(canOpenEntry?.(entry))

  return (
    <>
      {started && entry.id === roundAnchorEntryId ? (
        <tr>
          <td colSpan={8} className="p-0">
            <div className="flex items-center gap-3 border-t-2 border-danger px-3 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-danger">
              <span>Início da rodada {round}</span>
              <span className="h-px flex-1 bg-danger" />
            </div>
          </td>
        </tr>
      ) : null}

      <tr
        className={[
          "border-t border-border transition-colors",
          active ? "bg-accentBg ring-1 ring-inset ring-accentBorder" : "hover:bg-bg-subtle",
          entry.defeated ? "opacity-55" : "",
        ].join(" ")}
      >
        <td className="px-2 py-2">
          <div className="flex items-center gap-2">
            {onSelectEntry ? (
              <input
                type="checkbox"
                checked={selectedEntryIds?.has(entry.id) ?? false}
                onChange={(event) => onSelectEntry(entry.id, event.target.checked)}
                aria-label={`Selecionar ${entry.name}`}
              />
            ) : null}
          {active ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-1 text-xs font-semibold text-white">
              <Play className="h-3 w-3" /> Atual
            </span>
          ) : (
            <span className="text-textMuted">{entry.order + 1}</span>
          )}
          </div>
        </td>
        <td className="px-2 py-2">
          {readOnly ? <span className="font-semibold text-textH">{entry.initiative}</span> : (
            <InitiativeEditor entry={entry} started={started} patchEntry={patchEntry} />
          )}
        </td>
        <td className="px-2 py-2">
          <EntryIdentity entry={entry} onOpen={canOpen ? () => onOpen(entry.id) : undefined} showTemporaryHp={showPrivateStats} viewer={readOnly ? "player" : "master"} />{!readOnly && <span className={`text-[10px] font-medium ${entry.side==="enemy"?"text-danger":entry.side==="ally"?"text-success":"text-textMuted"}`}>{entry.defeated?"Derrotado":entry.side==="enemy"?"Inimigo":entry.side==="ally"?"Aliado":"Neutro"}</span>}
        </td>
        <td className="px-2 py-2">
          {showPrivateStats ? (
            <div className="grid gap-2">
              {readOnly ? (
                <span className="font-semibold text-textH">
                  {entry.currentHp === undefined ? "—" : `${entry.currentHp}${entry.maxHp === undefined ? "" : ` / ${entry.maxHp}`}${entry.temporaryHp ? ` (+${entry.temporaryHp})` : ""}`}
                </span>
              ) : (
                <HitPointEditor entry={entry} patchEntry={patchEntry} />
              )}
              {!readOnly && entry.currentHp !== undefined && entry.maxHp !== undefined && entry.maxHp > 0 && <div className="h-1.5 overflow-hidden rounded-full bg-bg-subtle" aria-hidden="true"><div className={`h-full ${entry.currentHp/entry.maxHp<=.25?"bg-danger":entry.currentHp/entry.maxHp<=.5?"bg-warning":"bg-success"}`} style={{width:`${Math.max(0,Math.min(100,entry.currentHp/entry.maxHp*100))}%`}}/></div>}
              {!readOnly && onHpAction ? (
                <div className="flex gap-1">
                  <Button size="sm" variant="danger" title="Aplicar dano" disabled={entry.currentHp === undefined} onClick={() => onHpAction(entry.id, "damage")}>
                    <Zap className="h-3.5 w-3.5" /> −
                  </Button>
                  <Button size="sm" variant="secondary" title="Aplicar cura" disabled={entry.currentHp === undefined} onClick={() => onHpAction(entry.id, "heal")}>
                    <HeartPulse className="h-3.5 w-3.5" /> +
                  </Button>
                </div>
              ) : null}
              {(!readOnly || canViewDeathSaves?.(entry)) ? (
                <DeathSaveCounter
                  entry={entry}
                  editable={!readOnly || Boolean(canEditDeathSaves?.(entry))}
                  onChange={(deathSaves) => readOnly ? onDeathSaves?.(entry, deathSaves) : patchEntry(entry.id, { deathSaves })}
                />
              ) : null}
            </div>
          ) : <span className="text-textMuted">—</span>}
        </td>
        <td className="px-2 py-2">
          {showPrivateStats ? (
            readOnly ? <span className="font-semibold text-textH">{entry.armorClass ?? "—"}</span> : <ArmorClassEditor entry={entry} patchEntry={patchEntry} />
          ) : <span className="text-textMuted">—</span>}
        </td>
        <td className="max-w-sm px-2 py-2">
          {readOnly ? (
            <div className="flex flex-wrap gap-1.5">
              {entry.conditions.map((condition) => (
                <span key={condition.id} className="rounded-full border border-border bg-bg-subtle px-2 py-1 text-xs text-textH">
                  {condition.name}
                </span>
              ))}
            </div>
          ) : (
            <ConditionChips entry={entry} onAdd={() => onCondition(entry.id)} onRemove={(conditionId) => onRemoveCondition(entry.id, conditionId)} />
          )}
        </td>
        <td className="px-2 py-2">
          {readOnly ? null : <TradeControls entry={entry} onTrade={onTrade} canTrade={canTrade} />}
        </td>
        <td className="px-2 py-2">
          {!readOnly ? <div className="flex justify-end gap-1">
            {entry.sourceType !== "character" ? <InitiativeVisibilityButton entry={entry} onChange={hidden => patchEntry(entry.id, { hidden })} /> : null}
            {onRename ? (
              <Button size="icon" variant="ghost" title="Nome no combate" onClick={() => onRename(entry.id)}>
                <Pencil className="h-4 w-4" />
              </Button>
            ) : null}
            <InitiativeDefeatButton entry={entry} onChange={patch => patchEntry(entry.id, patch)} />
            <Button
              size="icon"
              variant="ghost"
              title="Remover"
              onClick={() => onRemove(entry.id)}
            >
              <Trash2 className="h-4 w-4 text-danger" />
            </Button>
          </div> : null}
        </td>
      </tr>
    </>
  )
}
