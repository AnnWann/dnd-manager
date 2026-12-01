import { CustomSystemLayout } from "../../customSystems/CustomSystemLayout"
import { Modal } from "../../../components/ui/Modal"
import { EntityVisual } from "../../../../../../packages/game-ui/src/GameEntityCard"
import { Select as SharedSelect } from "../../../components/ui/Select"
import { useEffect, useState, type ReactNode } from 'react'
import { Pencil, Play, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react'
import type { CharacterTemplate } from '../../../models/characters/CharacterTemplate'
import type { CustomAbilityTypeDefinition } from '../../../models/customSystems/CustomAbilityDefinition'
import type { CustomFieldDefinition, CustomReferenceFieldDefinition } from '../../../models/customSystems/CustomFieldDefinition'
import type { Attribute } from '../../../models/sheet/Attribute'
import type { JsonValue } from '../../../models/customSystems/CustomGenerals'
import type {
  CharacterCustomSystemState,
  CustomAbilityInstance,
  CustomSystemDefinition,
} from '../../../models/customSystems/CustomSystemDefinition'
import {
  activateCustomAbility,
  adjustCustomResource,
  countCustomAbilities,
  createCharacterCustomSystemState,
  createCustomCollectionEntry,
  removeCustomCollectionEntry,
  updateCustomCollectionEntryField,
  createCustomAbility,
  getCustomAbilityAvailability,
  getCustomAbilityLimit,
  isPresentationItemVisible,
  listCustomSystemPresentationItems,
  removeCustomAbility,
  resetCustomFieldValue,
  resetCustomResource,
  setCustomAbilityLearned,
  setCustomAbilityPrepared,
  setCustomAbilityUsage,
  setCustomFieldValue,
  setCustomResourceCurrent,
  updateCustomAbilityField,
  type CustomSystemActor,
} from '../../../lib/customSystems'
import { useCustomSystemDefinitions } from '../../../lib/customSystems/CustomSystemRegistry'
import { evaluateCustomFormula } from '../../../lib/customSystems/CustomFormulaEngineWithCharacter'
import { getCustomSystemFormulaOverride, formulaOverrideKey } from '../../../lib/customSystems/CustomSystemFormulaOverrides'
import type { SessionCustomSystemOperation } from '../../session-runtime/customSystemSessionProtocol'
import { useOptionalSessionRuntime } from '../../session-runtime/useSessionRuntime'
import { CustomSystemIcon } from '../../customSystems/CustomSystemIcon'
import { CompendiumItemPickerDialog } from '../../items/CompendiumItemPickerDialog'
import { useCharacterWorkspace } from '../workspace/CharacterWorkspaceContext'
import { useParams } from 'react-router-dom'

const PREDEFINED_MARKER = '__predefinedAbilityId'

type Props = {
  character: CharacterTemplate
  updateCharacter: (
    characterId: string,
    updater: (character: CharacterTemplate) => CharacterTemplate,
  ) => void
  actor: CustomSystemActor
  systemIds?: string[]
}

export function CustomSystemsTab({ character, updateCharacter, actor, systemIds }: Props) {
  const definitions = useCustomSystemDefinitions()
  const runtime = useOptionalSessionRuntime()
  const allStates = character.get('sheet').customSystems ?? []
  const states = systemIds?.length
    ? allStates.filter((state) => systemIds.includes(state.systemId))
    : allStates
  const [selectedSystemId, setSelectedSystemId] = useState(
    states[0]?.systemId ?? definitions[0]?.id ?? '',
  )

  const activeId = states.some(state => state.systemId === selectedSystemId) ? selectedSystemId : states[0]?.systemId ?? selectedSystemId
  const selectedState = states.find((state) => state.systemId === activeId)
  const selectedDefinition = definitions.find(
    (definition) => definition.id === activeId,
  )

  function replaceState(nextState: CharacterCustomSystemState) {
    if (runtime) {
      if (runtime.status !== 'connected') {
        console.warn('[session-runtime] Custom-system change ignored while the authoritative session server is disconnected.')
        return
      }

      const currentState = states.find((state) => state.systemId === nextState.systemId)
      if (!currentState) {
        console.warn('[session-runtime] Custom systems must be installed through Creation configuration.')
        return
      }

      const operation = deriveCustomSystemOperation(
        character.get('id'),
        currentState,
        nextState,
      )
      if (operation) runtime.dispatchCustomSystemOperation(operation)
      return
    }

    updateCharacter(character.get('id'), (current) => {
      const currentStates = current.get('sheet').customSystems ?? []
      const exists = currentStates.some(
        (state) => state.systemId === nextState.systemId,
      )
      const nextStates = exists
        ? currentStates.map((state) =>
            state.systemId === nextState.systemId ? nextState : state,
          )
        : [...currentStates, nextState]

      return current.withSheet('customSystems', nextStates)
    })
  }

  function useAbility(systemId: string, abilityId: string) {
    if (runtime) {
      if (runtime.status !== 'connected') {
        console.warn('[session-runtime] Custom-system ability ignored while the authoritative session server is disconnected.')
        return
      }
      runtime.dispatchCustomSystemOperation({
        type: 'character.customSystem.ability.activate',
        characterId: character.get('id'),
        systemId,
        abilityId,
      })
      return
    }

    // Outside an authoritative session, preserve the local character workflow.
    updateCharacter(character.get('id'), (current) =>
      activateCustomAbility(current, definitions, systemId, abilityId),
    )
  }

  function installSystem(definition: CustomSystemDefinition) {
    if (runtime) return
    if (!states.some((state) => state.systemId === definition.id)) {
      replaceState(createCharacterCustomSystemState(definition))
    }
    setSelectedSystemId(definition.id)
  }

  const availableDefinitions = runtime
    ? []
    : definitions.filter(
        (definition) => !states.some((state) => state.systemId === definition.id),
      )

  return (
    <div className="grid min-w-0 gap-2">
      <aside className="rounded-lg border border-border bg-bg p-2">
        <div className="mb-3 text-sm font-semibold text-textH">Sistemas</div>
        <div className="flex flex-wrap gap-1.5">
          {states.map((state) => {
            const definition = definitions.find(
              (entry) => entry.id === state.systemId,
            )

            return (
              <button
                key={state.systemId}
                type="button"
                aria-pressed={activeId === state.systemId}
                onClick={() => setSelectedSystemId(state.systemId)}
                className={`rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                  activeId === state.systemId
                    ? 'bg-accentBg font-medium text-textH'
                    : 'text-text hover:bg-[color:var(--social-bg)]'
                }`}
              >
                {definition?.name ?? state.systemId}
              </button>
            )
          })}
        </div>

        {actor === 'master' && availableDefinitions.length ? (
          <div className="mt-4 border-t border-border pt-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-text">
              Disponíveis
            </div>
            <div className="grid gap-2">
              {availableDefinitions.map((definition) => (
                <button
                  key={definition.id}
                  type="button"
                  onClick={() => installSystem(definition)}
                  className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-left text-sm text-text hover:bg-[color:var(--social-bg)]"
                >
                  <Plus className="h-4 w-4" /> {definition.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </aside>

      <main className="min-w-0">
        {selectedState && selectedDefinition ? (
          <CustomSystemEditor key={selectedState.systemId}
            character={character}
            definition={selectedDefinition}
            state={selectedState}
            actor={actor}
            onChange={replaceState}
            onUseAbility={(abilityId) =>
              useAbility(selectedDefinition.id, abilityId)
            }
          />
        ) : selectedState ? (
          <MissingDefinition state={selectedState} />
        ) : (
          <EmptySystems hasDefinitions={definitions.length > 0} />
        )}
      </main>
    </div>
  )
}

function CustomSystemEditor({
  character,
  definition,
  state,
  actor,
  onChange,
  onUseAbility,
}: {
  character: CharacterTemplate
  definition: CustomSystemDefinition
  state: CharacterCustomSystemState
  actor: CustomSystemActor
  onChange: (state: CharacterCustomSystemState) => void
  onUseAbility: (abilityId: string) => void
}) {
  const [error, setError] = useState('')
  const [record, setRecord] = useState<{ collectionId: string; entryId: string } | null>(null)
  const role = actor === 'master' ? 'master' : 'player'
  const items = listCustomSystemPresentationItems(definition).filter((item) =>
    isPresentationItemVisible(item, role),
  )

  function run(operation: () => CharacterCustomSystemState) {
    try {
      setError('')
      onChange(operation())
    } catch (caught) {
      setError(errorMessage(caught, 'Não foi possível salvar a alteração.'))
    }
  }

  function useAbility(abilityId: string) {
    try {
      setError('')
      onUseAbility(abilityId)
    } catch (caught) {
      setError(errorMessage(caught, 'Não foi possível usar esta habilidade.'))
    }
  }

  return (
    <section className="grid min-w-0 gap-2">
      <header className="rounded-lg border border-border bg-bg p-2.5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accentBorder bg-accentBg text-accent">
            <CustomSystemIcon icon={definition.icon} className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-textH">{definition.name}</h2>
            {definition.description ? (
              <details className="mt-1 text-xs text-textMuted"><summary className="cursor-pointer">Sobre o sistema</summary><p className="mt-1 whitespace-pre-wrap">{definition.description}</p></details>
            ) : null}
            <div className="mt-2 text-xs text-text">Versão {definition.version}</div>
          </div>
        </div>
      </header>

      {error ? (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      ) : null}

      <CustomSystemLayout definition={definition} items={items} role={role} render={(item) => {
        if (item.kind === 'resource') {
          const resource = definition.resources.find((entry) => entry.id === item.id)
          const resourceState = state.resources[item.id]
          if (!resource || !resourceState) return null
          return (
            <div key={item.key} style={item.width === "full" ? { gridColumn: "1 / -1" } : item.width === "medium" ? { minWidth: 0 } : undefined}><ResourceSection
              presentation={item}
              definition={definition}
              state={state}
              actor={actor}
              resourceId={item.id}
              onRun={run}
            /></div>
          )
        }

        if (item.kind === 'field') {
          const field = definition.fields.find((entry) => entry.id === item.id)
          if (!field) return null
          const masterOnly =
            field.editPermission === 'automaticOnly' || (field.editPermission === 'masterOnly' && actor !== 'master')

          return (
            <section key={item.key} className="min-w-0 rounded-lg border border-border bg-bg p-2" style={item.width === "full" || field.type === "richText" || field.type === "reference" || field.type === "multiSelect" ? { gridColumn: "1 / -1" } : undefined}>
              {item.appearance && <EntityVisual appearance={item.appearance} fallback="sparkles" />}
              <FieldEditor
                field={field}
                value={state.fields[field.id]}
                character={character}
                definition={definition}
                state={state}
                disabled={field.type === 'formula' || masterOnly}
                onReset={masterOnly || field.type === "formula" ? undefined : () =>
                  run(() =>
                    resetCustomFieldValue(definition, state, field.id, actor),
                  )
                }
                onChange={(value) =>
                  run(() =>
                    setCustomFieldValue(
                      definition,
                      state,
                      field.id,
                      value,
                      actor,
                    ),
                  )
                }
              />
            </section>
          )
        }

        return (
          <div key={item.key} className="col-span-full min-w-0"><AbilityTypeSection
            character={character}
            definition={definition}
            state={state}
            abilityTypeId={item.id}
            actor={actor}
            onRun={run}
            onUseAbility={useAbility}
          /></div>
        )
      }} />

      {(definition.collections ?? []).map((collection) => (
        <section key={collection.id} className="rounded-xl border border-border bg-bg p-4">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div><h3 className="font-medium text-textH">{collection.name}</h3>{collection.description ? <p className="mt-1 text-xs text-text">{collection.description}</p> : null}</div>
            <button type="button" onClick={() => run(() => createCustomCollectionEntry(definition, state, collection.id, crypto.randomUUID(), actor))} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs text-textH hover:bg-accentBg"><Plus className="h-4 w-4"/> Adicionar</button>
          </div>
          <div className="grid gap-3">
            {(state.collections?.[collection.id] ?? []).map((entry) => (
              <article key={entry.id} className="rounded-lg border border-border p-2">
                <div className="mb-3 flex items-start justify-between gap-2">
                  <button type="button" onClick={() => setRecord({ collectionId: collection.id, entryId: entry.id })} className="min-w-0 flex-1 break-words text-left text-sm font-semibold text-textH hover:text-accent">{displayJsonValue(entry.values[collection.display?.titleFieldId ?? ""]) || collection.name} <span className="text-xs font-normal text-textMuted">· Detalhes</span></button>
                  <button type="button" onClick={() => run(() => removeCustomCollectionEntry(definition, state, collection.id, entry.id, actor))} className="rounded p-1.5 text-red-300 hover:bg-red-500/10"><Trash2 className="h-4 w-4"/></button>
                </div>
                <div className="grid gap-1.5">
                  {collection.fields.filter(field => field.type === "number" && field.display?.type && field.display.type !== "number").map((field) => field.type === "number" && field.display?.type && field.display.type !== "number"
                    ? <CollectionProgressField key={field.id} field={field} values={entry.values}/>
                    : <FieldEditor key={field.id} field={field} value={entry.values[field.id]} character={character} definition={definition} state={state} disabled={field.type === "formula" || field.editPermission === "automaticOnly" || (field.editPermission === "masterOnly" && actor !== "master")} onChange={(value) => run(() => updateCustomCollectionEntryField(definition, state, collection.id, entry.id, field.id, value, actor))}/>)}
                </div>
                {record?.collectionId === collection.id && record.entryId === entry.id && <Modal title={displayJsonValue(entry.values[collection.display?.titleFieldId ?? ""]) || collection.name} onClose={() => setRecord(null)}><div className="grid min-w-0 gap-3 sm:grid-cols-2">{collection.fields.map(field => <FieldEditor key={field.id} field={field} value={entry.values[field.id]} character={character} definition={definition} state={state} disabled={field.type === "formula" || field.editPermission === "automaticOnly" || (field.editPermission === "masterOnly" && actor !== "master")} onChange={value => run(() => updateCustomCollectionEntryField(definition, state, collection.id, entry.id, field.id, value, actor))} />)}</div></Modal>}
              </article>
            ))}
            {!(state.collections?.[collection.id] ?? []).length ? <div className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-text">Nenhum registro.</div> : null}
          </div>
        </section>
      ))}

      {!items.length && !(definition.collections ?? []).length ? (
        <div className="rounded-xl border border-dashed border-border bg-bg p-8 text-center text-sm text-text">
          Nenhum item está visível para esta função.
        </div>
      ) : null}
    </section>
  )
}

function CollectionProgressField({field,values}:{field:Extract<CustomFieldDefinition,{type:"number"}>;values:Record<string,JsonValue>}) {
  const value=Number(values[field.id])||0
  const dynamicMaximum=field.display?.maximumFieldId ? Number(values[field.display.maximumFieldId]) : undefined
  const maximum=(dynamicMaximum&&dynamicMaximum>0?dynamicMaximum:field.maximum)??100
  const minimum=field.minimum??0
  const percent=Math.max(0,Math.min(100,((value-minimum)/Math.max(1,maximum-minimum))*100))
  return <div className="grid gap-1">
    <div className="flex justify-between text-xs text-text"><span>{field.name}</span>{field.display?.type==="progressBarValue"?<span>{value} / {maximum}</span>:null}</div>
    <div className="h-3 overflow-hidden rounded-full border border-border bg-bg-subtle"><div className="h-full bg-accent transition-[width]" style={{width:`${percent}%`}}/></div>
  </div>
}

function ResourceSection({
  definition,
  state,
  actor,
  resourceId,
  onRun,
  presentation,
}: {
  definition: CustomSystemDefinition
  state: CharacterCustomSystemState
  actor: CustomSystemActor
  resourceId: string
  presentation?: CustomSystemDefinition["presentation"] extends infer P ? NonNullable<P> extends { items: Array<infer I> } ? I : never : never
  onRun: (operation: () => CharacterCustomSystemState) => void
}) {
  const resource = definition.resources.find((entry) => entry.id === resourceId)!
  const resourceState = state.resources[resourceId]
  if (!resource || !resourceState) return null

  const maximum = resourceState.maximum ?? resource.maximum
  const displayedCurrent = resourceState.current
  const canEdit =
    resource.allowManualAdjustment !== false &&
    resource.editPermission !== 'automaticOnly' && !(resource.editPermission === 'masterOnly' && actor !== 'master')
  const canDecrease =
    canEdit && (resource.minimum === undefined || displayedCurrent > resource.minimum)
  const canIncrease =
    canEdit && (maximum === undefined || displayedCurrent < maximum)

  function stageAdjustment(amount: number) {
    const next = clampResourceValue(
      displayedCurrent + amount,
      resource.minimum,
      maximum,
    )
    if (next === displayedCurrent) return
    onRun(() => adjustCustomResource(definition, state, resource.id, amount, actor))
  }

  function stageSet(value: number) {
    const next = clampResourceValue(value, resource.minimum, maximum)
    onRun(() =>
      setCustomResourceCurrent(
        definition,
        state,
        resource.id,
        next,
        actor,
      ),
    )
  }

  function stageReset() {
    const nextState = resetCustomResource(definition, state, resource.id, actor)
    onRun(() => nextState)
  }

  return (
    <section className="min-w-0 rounded-lg border border-border bg-bg p-2">
      <div className="flex items-start justify-between gap-2">
        {presentation?.appearance && <EntityVisual appearance={presentation.appearance} fallback="zap" />}
        <div>
          <h3 className="break-words text-xs font-semibold text-textH">{resource.name}</h3>
          {resource.description ? (
            <details className="text-[10px] text-textMuted"><summary>Descrição</summary>{resource.description}</details>
          ) : null}
        </div>
        <button
          type="button"
          title="Restaurar valor inicial"
          disabled={!canEdit}
          onClick={stageReset}
          className="rounded-lg p-1.5 text-text hover:bg-[color:var(--social-bg)] disabled:opacity-40"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-1.5 flex items-center gap-1">
        <button
          type="button"
          disabled={!canDecrease}
          onClick={() => stageAdjustment(-1)}
          className="h-9 w-9 rounded-lg border border-border text-lg text-textH disabled:opacity-40"
        >
          −
        </button>
        <BufferedNumberInput
          value={displayedCurrent}
          min={resource.minimum}
          max={maximum}
          disabled={!canEdit}
          onCommit={stageSet}
          className="min-w-0 flex-1 rounded-md border border-border bg-transparent px-1 py-1 text-center text-lg font-semibold tabular-nums text-textH"
        />
        <button
          type="button"
          disabled={!canIncrease}
          onClick={() => stageAdjustment(1)}
          className="h-9 w-9 rounded-lg border border-border text-lg text-textH disabled:opacity-40"
        >
          +
        </button>
      </div>
      {maximum !== undefined ? (
        <div className="mt-1 grid gap-1"><div className="text-center text-[10px] text-textMuted">{displayedCurrent} / {maximum}{resourceState.temporary ? ` · +${resourceState.temporary} temporário` : ""}</div>{presentation?.visual !== "number" && <div className="flex gap-0.5" aria-hidden="true">{presentation?.visual !== "progress" && Number.isInteger(maximum) && maximum > 0 && maximum <= 12 && (resource.minimum ?? 0) === 0 ? Array.from({length: maximum}, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-sm ${i < displayedCurrent ? "bg-accent" : "bg-bg-subtle border border-border"}`} style={i < displayedCurrent && /^#[0-9a-f]{6}$/i.test(presentation?.appearance?.iconColor ?? "") ? { backgroundColor: presentation?.appearance?.iconColor } : undefined} />) : <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle"><div className="h-full bg-accent" style={{width: `${Math.max(0, Math.min(100, (displayedCurrent - (resource.minimum ?? 0)) / Math.max(1, maximum - (resource.minimum ?? 0)) * 100))}%`}} /></div>}</div>}</div>
      ) : null}
    </section>
  )
}

function clampResourceValue(value: number, minimum?: number, maximum?: number): number {
  const lowerBounded = minimum === undefined ? value : Math.max(minimum, value)
  return maximum === undefined ? lowerBounded : Math.min(maximum, lowerBounded)
}

function AbilityTypeSection({
  character,
  definition,
  state,
  abilityTypeId,
  actor,
  onRun,
  onUseAbility,
}: {
  character: CharacterTemplate
  definition: CustomSystemDefinition
  state: CharacterCustomSystemState
  abilityTypeId: string
  actor: CustomSystemActor
  onRun: (operation: () => CharacterCustomSystemState) => void
  onUseAbility: (abilityId: string) => void
}) {
  const abilityType = definition.abilityTypes.find(
    (entry) => entry.id === abilityTypeId,
  )
  const abilities = state.abilities.filter(
    (ability) => ability.abilityTypeId === abilityTypeId,
  )
  if (!abilityType) return null

  const learnedLimit = getCustomAbilityLimit(
    definition,
    state,
    abilityType,
    'learned',
    character,
  )
  const preparedLimit = getCustomAbilityLimit(
    definition,
    state,
    abilityType,
    'prepared',
    character,
  )
  const learnedCount = countCustomAbilities(state, abilityType.id, 'learned')
  const preparedCount = countCustomAbilities(state, abilityType.id, 'prepared')

  return (
    <section className="rounded-xl border border-border bg-bg p-4">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-textH">{abilityType.name}</h3>
          {abilityType.description ? (
            <p className="mt-1 text-xs leading-5 text-text">{abilityType.description}</p>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            {usesLearned(abilityType) ? (
              <LimitBadge label="Aprendidas" current={learnedCount} maximum={learnedLimit} />
            ) : null}
            {usesPrepared(abilityType) ? (
              <LimitBadge label="Preparadas" current={preparedCount} maximum={preparedLimit} />
            ) : null}
          </div>
        </div>

        {actor !== 'automation' ? (
          <button
            type="button"
            onClick={() =>
              onRun(() =>
                createCustomAbility(
                  definition,
                  state,
                  abilityType.id,
                  crypto.randomUUID(),
                  actor,
                ),
              )
            }
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium text-textH hover:bg-[color:var(--social-bg)]"
          >
            <Plus className="h-4 w-4" /> Adicionar
          </button>
        ) : null}
      </div>

      <div className="grid gap-3">
        {!abilities.length ? (
          <div className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-text">
            Nenhuma habilidade cadastrada.
          </div>
        ) : (
          abilities.map((ability) => (
            <AbilityEditor
              key={ability.id}
              character={character}
              definition={definition}
              abilityType={abilityType}
              ability={ability}
              state={state}
              actor={actor}
              learnedCount={learnedCount}
              learnedLimit={learnedLimit}
              preparedCount={preparedCount}
              preparedLimit={preparedLimit}
              onRun={onRun}
              onUse={() => onUseAbility(ability.id)}
            />
          ))
        )}
      </div>
    </section>
  )
}

function AbilityEditor({
  character,
  definition,
  abilityType,
  ability,
  state,
  actor,
  learnedCount,
  learnedLimit,
  preparedCount,
  preparedLimit,
  onRun,
  onUse,
}: {
  character: CharacterTemplate
  definition: CustomSystemDefinition
  abilityType: CustomAbilityTypeDefinition
  ability: CustomAbilityInstance
  state: CharacterCustomSystemState
  actor: CustomSystemActor
  learnedCount: number
  learnedLimit: number | undefined
  preparedCount: number
  preparedLimit: number | undefined
  onRun: (operation: () => CharacterCustomSystemState) => void
  onUse: () => void
}) {
  const [editing, setEditing] = useState(false)
  const preset = abilityType.predefinedAbilities?.find(
    (entry) => entry.id === ability.predefinedAbilityId,
  )
  const effectiveType = preset?.acquisition
    ? {
        ...abilityType,
        acquisition: { ...abilityType.acquisition, ...preset.acquisition },
      }
    : abilityType
  const availability = getCustomAbilityAvailability(effectiveType, ability, state)
  const libraryAbility = isLibraryAbility(ability)
  const canEdit = actor !== 'automation' && !libraryAbility
  const display = getAbilityDisplay(abilityType, ability)
  const remaining =
    ability.usage?.maximum === undefined
      ? undefined
      : Math.max(0, ability.usage.maximum - ability.usage.used)
  const learnedLimitReached =
    learnedLimit !== undefined && learnedCount >= learnedLimit
  const preparedLimitReached =
    preparedLimit !== undefined && preparedCount >= preparedLimit
  const canLearn = availability.learned || !learnedLimitReached
  const canPrepare =
    availability.prepared ||
    (availability.learned && !preparedLimitReached)
  const canUse = availability.canUse && remaining !== 0

  return (
    <article className="rounded-2xl border border-border bg-bg p-4">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start gap-3">
            {abilityType.icon ? (
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accentBorder bg-accentBg text-xl"
                aria-hidden="true"
              >
                {abilityType.icon}
              </div>
            ) : null}
            <div className="min-w-0">
              <h4 className="break-words text-base font-semibold leading-snug text-textH">
                {display.title}
              </h4>
              {display.subtitles.length ? (
                <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs text-textMuted">
                  {display.subtitles.map((subtitle, index) => (
                    <span key={`${subtitle}-${index}`}>{subtitle}</span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {libraryAbility ? <MetaBadge>Biblioteca</MetaBadge> : null}
            {usesLearned(effectiveType) ? (
              <MetaBadge>{availability.learned ? 'Aprendida' : 'Não aprendida'}</MetaBadge>
            ) : null}
            {usesPrepared(effectiveType) ? (
              <MetaBadge accent={availability.prepared}>
                {availability.prepared ? 'Preparada' : 'Não preparada'}
              </MetaBadge>
            ) : null}
            {remaining !== undefined ? (
              <MetaBadge>{remaining}/{ability.usage?.maximum} usos</MetaBadge>
            ) : null}
            {display.badges.map((badge, index) => (
              <MetaBadge key={`${badge}-${index}`}>{badge}</MetaBadge>
            ))}
          </div>
        </div>

        <div className="flex w-full flex-wrap gap-2 border-t border-border pt-3 sm:w-auto sm:shrink-0 sm:justify-end sm:border-0 sm:pt-0">
          {actor !== 'automation' ? (
            <button
              type="button"
              disabled={!canUse}
              title={
                !availability.canUse
                  ? 'A habilidade precisa estar aprendida e preparada para ser usada.'
                  : remaining === 0
                    ? 'A habilidade não possui usos restantes.'
                    : 'Usar habilidade'
              }
              onClick={onUse}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-accent bg-accentBg px-3 py-2 text-xs font-semibold text-textH hover:bg-bg disabled:cursor-not-allowed disabled:border-border disabled:bg-transparent disabled:opacity-45 sm:flex-none"
            >
              <Play className="h-3.5 w-3.5" /> Usar
            </button>
          ) : null}

          {usesLearned(effectiveType) ? (
            <button
              type="button"
              disabled={!canLearn}
              onClick={() =>
                onRun(() =>
                  setCustomAbilityLearned(
                    definition,
                    state,
                    ability.id,
                    !availability.learned,
                    character,
                  ),
                )
              }
              className="flex-1 rounded-lg border border-border px-3 py-2 text-xs font-medium text-textH hover:bg-accentBg disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
            >
              {availability.learned ? 'Desaprender' : 'Aprender'}
            </button>
          ) : null}

          {usesPrepared(effectiveType) ? (
            <button
              type="button"
              disabled={!canPrepare}
              onClick={() =>
                onRun(() =>
                  setCustomAbilityPrepared(
                    definition,
                    state,
                    ability.id,
                    !availability.prepared,
                    character,
                  ),
                )
              }
              className="flex-1 rounded-lg border border-accentBorder px-3 py-2 text-xs font-medium text-textH hover:bg-accentBg disabled:cursor-not-allowed disabled:border-border disabled:opacity-50 sm:flex-none"
            >
              {availability.prepared ? 'Despreparar' : 'Preparar'}
            </button>
          ) : null}

          {canEdit ? (
            <button
              type="button"
              onClick={() => setEditing((current) => !current)}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium text-textH hover:bg-accentBg sm:flex-none"
            >
              <Pencil className="h-3.5 w-3.5" />
              {editing ? 'Concluir' : 'Editar'}
            </button>
          ) : null}

          {actor !== 'automation' ? (
            <button
              type="button"
              onClick={() =>
                onRun(() => removeCustomAbility(definition, state, ability.id, actor))
              }
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium text-text hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 sm:flex-none"
            >
              <Trash2 className="h-3.5 w-3.5" /> Remover
            </button>
          ) : null}
        </div>
      </div>

      {display.description ? (
        <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-text">
          {display.description}
        </p>
      ) : preset?.description ? (
        <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-text">
          {preset.description}
        </p>
      ) : null}

      {display.details.length ? (
        <dl className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {display.details.map((detail) => (
            <div
              key={detail.id}
              className="rounded-xl border border-border bg-bg-subtle px-3 py-2"
            >
              <dt className="text-[10px] font-medium uppercase tracking-wide text-textMuted">
                {detail.label}
              </dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-textH">
                {detail.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {editing && canEdit ? (
        <div className="mt-4 rounded-xl border border-accentBorder bg-bg-subtle p-4">
          <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-textMuted">
            Editar habilidade personalizada
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {abilityType.fields.map((field) => (
              <FieldEditor
                key={field.id}
                field={field}
                value={ability.values[field.id]}
                character={character}
                definition={definition}
                state={state}
                disabled={
                  field.type === 'formula' ||
                  (field.editPermission === 'masterOnly' && actor !== 'master')
                }
                onChange={(value) =>
                  onRun(() =>
                    updateCustomAbilityField(
                      definition,
                      state,
                      ability.id,
                      field.id,
                      value,
                      actor,
                    ),
                  )
                }
              />
            ))}
          </div>

          {ability.usage ? (
            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-border pt-3">
              <label className="text-xs text-text">Usos consumidos</label>
              <BufferedNumberInput
                min={0}
                max={ability.usage.maximum}
                value={ability.usage.used}
                onCommit={(value) =>
                  onRun(() =>
                    setCustomAbilityUsage(
                      definition,
                      state,
                      ability.id,
                      value,
                      actor,
                    ),
                  )
                }
                className="w-24 rounded-lg border border-border bg-bg px-3 py-2 text-sm text-textH"
              />
              {ability.usage.maximum !== undefined ? (
                <span className="text-xs text-text">de {ability.usage.maximum}</span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

function LimitBadge({
  label,
  current,
  maximum,
}: {
  label: string
  current: number
  maximum: number | undefined
}) {
  const reached = maximum !== undefined && current >= maximum
  return (
    <span
      className={`rounded-md border px-2 py-1 text-xs ${
        reached
          ? 'border-accentBorder bg-accentBg text-accent'
          : 'border-border text-text'
      }`}
    >
      {label}: {current}{maximum === undefined ? '' : `/${maximum}`}
    </span>
  )
}

function MetaBadge({
  children,
  accent = false,
}: {
  children: ReactNode
  accent?: boolean
}) {
  return (
    <span
      className={`rounded-full border px-2.5 py-1 text-[11px] ${
        accent
          ? 'border-accentBorder bg-accentBg font-medium text-accent'
          : 'border-border bg-bg-subtle text-textMuted'
      }`}
    >
      {children}
    </span>
  )
}

function FieldEditor({
  field,
  value,
  disabled,
  onChange,
  onReset,
  character,
  definition,
  state,
}: {
  field: CustomFieldDefinition
  value: JsonValue | undefined
  character?: CharacterTemplate
  definition?: CustomSystemDefinition
  state?: CharacterCustomSystemState
  disabled?: boolean
  onChange: (value: JsonValue) => void
  onReset?: () => void
}) {
  const commonClass =
    'w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-textH disabled:cursor-not-allowed disabled:opacity-60'
  // A persisted calculated value can be stale if the character is loaded before
  // the system definition. Always render system fields from the live formula.
  const isSystemFormula = field.type === 'formula'
    && definition?.fields.some((entry) => entry.id === field.id && entry.type === 'formula')
  const computed = isSystemFormula && definition && state
    ? evaluateCustomFormula(
        getCustomSystemFormulaOverride(state, formulaOverrideKey('field', field.id)) ?? (field.type === 'formula' ? field.formula : ''),
        definition, state, character,
      )
    : undefined

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-textH">{field.name}</label>
        {onReset && !disabled && field.type !== 'formula' ? (
          <button
            type="button"
            title="Restaurar valor padrão"
            onClick={onReset}
            className="rounded p-1 text-text hover:bg-[color:var(--social-bg)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {field.type === 'number' ? (
        <BufferedNumberInput
          className={commonClass}
          value={typeof value === 'number' ? value : 0}
          min={field.minimum}
          max={field.maximum}
          step={field.step}
          disabled={disabled}
          emptyWhenUndefined={value === undefined}
          onCommit={onChange}
        />
      ) : field.type === 'boolean' ? (
        <label className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-text">
          <input
            type="checkbox"
            checked={value === true}
            disabled={disabled}
            onChange={(event) => onChange(event.target.checked)}
          />
          {value === true ? 'Ativo' : 'Inativo'}
        </label>
      ) : field.type === 'select' ? (
        <SharedSelect
          className={commonClass}
          value={typeof value === 'string' ? value : ''}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Selecione</option>
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </SharedSelect>
      ) : field.type === 'attribute' ? (
        <SharedSelect
          className={commonClass}
          value={typeof value === 'string' ? value : ''}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Selecione</option>
          {getAllowedAttributeOptions(field).map(([attribute, label]) => (
            <option key={attribute} value={attribute}>{label}</option>
          ))}
        </SharedSelect>
      ) : field.type === 'multiSelect' ? (
        <SharedSelect
          multiple
          className={`${commonClass} min-h-28`}
          value={Array.isArray(value) ? value.map(String) : []}
          disabled={disabled}
          onChange={(event) =>
            onChange(
              Array.from(event.target.selectedOptions).map((option) => option.value),
            )
          }
        >
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </SharedSelect>
      ) : field.type === 'richText' ? (
        <BufferedTextArea
          className={`${commonClass} min-h-28 resize-y`}
          value={typeof value === 'string' ? value : ''}
          placeholder={'placeholder' in field ? field.placeholder : undefined}
          disabled={disabled}
          onCommit={onChange}
        />
      ) : field.type === 'dice' ? (
        <SharedSelect
          className={commonClass}
          value={typeof value === 'string' ? value : ''}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Selecione</option>
          {(field.allowedDice ?? ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100']).map(
            (die) => <option key={die} value={die}>{die}</option>,
          )}
        </SharedSelect>
      ) : field.type === 'reference' ? (
        <ReferencePicker field={field} value={value} disabled={disabled} character={character} definition={definition} state={state} onChange={onChange} />
      ) : field.type === 'formula' ? (
        <div className="break-words text-center text-xl font-semibold tabular-nums text-textH">
          {computed && computed.ok
            ? displayJsonValue(computed.value)
            : displayJsonValue(value) || field.formula}
          {computed && !computed.ok ? (
            <p role="alert" className="mt-1 text-xs text-danger">{computed.error}</p>
          ) : null}
        </div>
      ) : field.type === 'text' ? (
        <BufferedTextInput
          className={commonClass}
          value={typeof value === 'string' ? value : ''}
          placeholder={'placeholder' in field ? field.placeholder : undefined}
          disabled={disabled}
          onCommit={onChange}
        />
      ) : (
        <div className="rounded-lg border border-border bg-bg-subtle px-3 py-2 text-xs text-textMuted">
          Este tipo de campo é editado em seu componente estruturado.
        </div>
      )}

      {field.description ? (
        <div className="mt-1 text-xs text-text">{field.description}</div>
      ) : null}
    </div>
  )
}

function ReferencePicker({field,value,disabled,character,definition,state,onChange}:{field:CustomReferenceFieldDefinition,value:JsonValue|undefined,disabled?:boolean,character?:CharacterTemplate,definition?:CustomSystemDefinition,state?:CharacterCustomSystemState,onChange:(value:JsonValue)=>void}) {
  const { campaignId } = useParams<{campaignId?:string}>()
  const [open,setOpen]=useState(false)
  const [compendiumOpen,setCompendiumOpen]=useState(false)
  const targets=field.targets ?? (field.target ? [{type:field.target}] : [])
  const refs=Array.isArray(value)?value:(value&&typeof value==="object"?[value]:[])
  const inventoryAllowed=targets.some((target)=>target.type==="inventoryItem")
  const itemTypeTarget=targets.find((target)=>target.type==="itemType")
  const compendiumAllowed=targets.some((target)=>target.type==="compendiumItem") || (!inventoryAllowed && Boolean(itemTypeTarget))
  const collectionTargets=targets.filter((target):target is Extract<(typeof targets)[number],{type:"collection"}>=>target.type==="collection")
  const add=(ref:JsonValue)=>{ if(field.multiple) onChange([...refs,ref]); else {onChange(ref);setOpen(false)} }
  const remove=(index:number)=>onChange(field.multiple?refs.filter((_,i)=>i!==index):null)
  const inventory=character?.get("inventory") ?? []
  const matchesItemType=(item:{customSystemTypes?:Record<string,string[]>})=>!itemTypeTarget||!("itemTypeId" in itemTypeTarget)||(item.customSystemTypes?.[itemTypeTarget.systemId??definition?.id??""]??[]).includes(itemTypeTarget.itemTypeId)
  const choices=[
    ...(inventoryAllowed?inventory.filter(matchesItemType).map((item)=>({label:item.name||"Item sem nome",detail:"Inventário",ref:{type:"inventoryItem",scope:"character",characterId:character?.get("id")??"",itemId:item.id} as JsonValue})):[]),
    ...collectionTargets.flatMap((target)=>(state?.collections?.[target.collectionId]??[]).map((entry)=>({label:displayJsonValue(entry.values[definition?.collections?.find((c)=>c.id===target.collectionId)?.display?.titleFieldId??""])||entry.id,detail:`Coleção: ${definition?.collections?.find((c)=>c.id===target.collectionId)?.name??target.collectionId}`,ref:{type:"collectionEntry",systemId:definition?.id??"",collectionId:target.collectionId,entryId:entry.id} as JsonValue}))),
  ]
  return <div className="grid gap-2">
    <div className="flex flex-wrap gap-2">{refs.map((ref,index)=><span key={index} className="inline-flex items-center gap-1 rounded-lg border border-border bg-bg-subtle px-2 py-1 text-xs text-textH">{referenceLabel(ref,choices)}{!disabled?<button type="button" onClick={()=>remove(index)}><X className="h-3 w-3"/></button>:null}</span>)}</div>
    <button type="button" disabled={disabled} onClick={()=>setOpen(true)} className="flex w-full items-center gap-2 rounded-lg border border-border px-3 py-2 text-left text-sm text-textH disabled:opacity-60"><Search className="h-4 w-4"/>{refs.length?"Alterar referência":"Selecionar referência"}</button>
    {open?<div className="fixed inset-0 z-[20000] flex items-center justify-center bg-black/65 p-4"><div className="w-full max-w-xl rounded-xl border border-border bg-bg-elevated p-4 shadow-theme-lg"><div className="mb-3 flex items-center justify-between"><strong className="text-textH">Selecionar {field.name}</strong><button type="button" onClick={()=>setOpen(false)}><X className="h-5 w-5"/></button></div><div className="grid max-h-[60vh] gap-2 overflow-y-auto">{choices.map((choice,index)=><button key={index} type="button" onClick={()=>add(choice.ref)} className="rounded-lg border border-border p-3 text-left hover:bg-bg-subtle"><div className="text-sm font-medium text-textH">{choice.label}</div><div className="text-xs text-textMuted">{choice.detail}</div></button>)}{compendiumAllowed&&campaignId?<button type="button" onClick={()=>setCompendiumOpen(true)} className="rounded-lg border border-accentBorder bg-accentBg p-3 text-left text-sm font-medium text-textH">Escolher item do compêndio…</button>:null}{!choices.length&&!compendiumAllowed?<div className="p-4 text-center text-sm text-textMuted">Nenhuma referência disponível.</div>:null}</div></div></div>:null}
    {compendiumAllowed&&campaignId?<CompendiumItemPickerDialog open={compendiumOpen} campaignId={campaignId} itemFilter={itemTypeTarget ? matchesItemType : undefined} onClose={()=>setCompendiumOpen(false)} onSelect={(item)=>{add({type:"compendiumItem",itemId:item.compendiumItemId??item.id,name:item.name,item:JSON.parse(JSON.stringify(item))});setCompendiumOpen(false)}}/>:null}
  </div>
}
function referenceLabel(ref:JsonValue,choices:Array<{label:string,detail:string,ref:JsonValue}>):string {
  const serialized=JSON.stringify(ref); return choices.find((choice)=>JSON.stringify(choice.ref)===serialized)?.label ?? (ref&&typeof ref==="object"&&!Array.isArray(ref)&&typeof ref.name==="string"?ref.name:"Referência")
}

function BufferedNumberInput({
  value,
  min,
  max,
  step,
  disabled,
  className,
  emptyWhenUndefined = false,
  onCommit,
}: {
  value: number
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  className: string
  emptyWhenUndefined?: boolean
  onCommit: (value: number) => void
}) {
  const externalValue = emptyWhenUndefined ? '' : String(value)
  const [draft, setDraft] = useState(externalValue)

  useEffect(() => {
    setDraft(externalValue)
  }, [externalValue])

  function commit() {
    if (draft.trim() === '') {
      setDraft(externalValue)
      return
    }
    const next = Number(draft)
    if (!Number.isFinite(next)) {
      setDraft(externalValue)
      return
    }
    if (next !== value || emptyWhenUndefined) onCommit(next)
  }

  return (
    <input
      type="number"
      value={draft}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          setDraft(externalValue)
          event.currentTarget.blur()
        }
      }}
      className={className}
    />
  )
}

function BufferedTextInput({
  value,
  placeholder,
  disabled,
  className,
  onCommit,
}: {
  value: string
  placeholder?: string
  disabled?: boolean
  className: string
  onCommit: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])

  return (
    <input
      type="text"
      className={className}
      value={draft}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          setDraft(value)
          event.currentTarget.blur()
        }
      }}
    />
  )
}

function BufferedTextArea({
  value,
  placeholder,
  disabled,
  className,
  onCommit,
}: {
  value: string
  placeholder?: string
  disabled?: boolean
  className: string
  onCommit: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])

  return (
    <textarea
      className={className}
      value={draft}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft)
      }}
    />
  )
}

function MissingDefinition({ state }: { state: CharacterCustomSystemState }) {
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
      <div className="font-semibold text-textH">Definição indisponível</div>
      <p className="mt-1 text-sm text-text">
        O estado de <strong>{state.systemId}</strong> foi preservado, mas a definição do sistema não está registrada neste cliente.
      </p>
    </div>
  )
}

function EmptySystems({ hasDefinitions }: { hasDefinitions: boolean }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-bg p-8 text-center">
      <div className="font-semibold text-textH">Nenhum sistema personalizado</div>
      <p className="mt-2 text-sm text-text">
        {hasDefinitions
          ? 'O mestre pode instalar um dos sistemas disponíveis para este personagem.'
          : 'Nenhuma definição de sistema foi registrada no aplicativo.'}
      </p>
    </div>
  )
}

function getAbilityDisplay(
  type: CustomAbilityTypeDefinition,
  ability: CustomAbilityInstance,
) {
  const reservedIds = new Set(
    [
      type.display.titleFieldId,
      type.display.descriptionFieldId,
      ...(type.display.subtitleFieldIds ?? []),
      ...(type.display.badgeFieldIds ?? []),
    ].filter((value): value is string => Boolean(value)),
  )
  const title =
    displayJsonValue(ability.values[type.display.titleFieldId]) || type.name
  const subtitles = (type.display.subtitleFieldIds ?? [])
    .map((fieldId) => displayJsonValue(ability.values[fieldId]))
    .filter(Boolean)
  const badges = (type.display.badgeFieldIds ?? [])
    .map((fieldId) => displayJsonValue(ability.values[fieldId]))
    .filter(Boolean)
  const description = type.display.descriptionFieldId
    ? displayJsonValue(ability.values[type.display.descriptionFieldId])
    : ''
  const details = type.fields.flatMap((field) => {
    if (reservedIds.has(field.id)) return []
    const value = formatFieldValue(field, ability.values[field.id])
    return value ? [{ id: field.id, label: field.name, value }] : []
  })

  return { title, subtitles, badges, description, details }
}

const CUSTOM_ATTRIBUTE_OPTIONS: ReadonlyArray<readonly [Attribute, string]> = [
  ['str', 'Força'],
  ['dex', 'Destreza'],
  ['con', 'Constituição'],
  ['int', 'Inteligência'],
  ['wis', 'Sabedoria'],
  ['cha', 'Carisma'],
]

function getAllowedAttributeOptions(
  field: Extract<CustomFieldDefinition, { type: 'attribute' }>,
): ReadonlyArray<readonly [Attribute, string]> {
  const allowed = field.allowedAttributes?.length
    ? new Set(field.allowedAttributes)
    : undefined
  return allowed
    ? CUSTOM_ATTRIBUTE_OPTIONS.filter(([attribute]) => allowed.has(attribute))
    : CUSTOM_ATTRIBUTE_OPTIONS
}

function formatFieldValue(
  field: CustomFieldDefinition,
  value: JsonValue | undefined,
): string {
  if (field.type === 'select' && typeof value === 'string') {
    return field.options.find((option) => option.value === value)?.label ?? value
  }

  if (field.type === 'attribute' && typeof value === 'string') {
    return CUSTOM_ATTRIBUTE_OPTIONS.find(
      ([attribute]) => attribute === value,
    )?.[1] ?? value.toUpperCase()
  }

  if (field.type === 'multiSelect' && Array.isArray(value)) {
    return value
      .map((entry) => {
        const stringValue = String(entry)
        return field.options.find((option) => option.value === stringValue)?.label ?? stringValue
      })
      .join(', ')
  }

  if (field.type === 'boolean' && typeof value === 'boolean') {
    return value ? 'Sim' : 'Não'
  }

  return displayJsonValue(value)
}

function deriveCustomSystemOperation(
  characterId: string,
  before: CharacterCustomSystemState,
  after: CharacterCustomSystemState,
): SessionCustomSystemOperation | null {
  if (before.systemId !== after.systemId) return null
  const systemId = before.systemId

  for (const fieldId of new Set([...Object.keys(before.fields), ...Object.keys(after.fields)])) {
    const previous = before.fields[fieldId]
    const next = after.fields[fieldId]
    if (sameJson(previous, next)) continue
    if (!(fieldId in after.fields)) {
      return {
        type: 'character.customSystem.field.remove',
        characterId,
        systemId,
        fieldId,
      }
    }
    return {
      type: 'character.customSystem.field.set',
      characterId,
      systemId,
      fieldId,
      value: next,
    }
  }

  for (const resourceId of new Set([...Object.keys(before.resources), ...Object.keys(after.resources)])) {
    const previous = before.resources[resourceId]
    const next = after.resources[resourceId]
    if (!next || sameJson(previous, next)) continue
    if (
      previous &&
      previous.maximum === next.maximum &&
      previous.temporary === next.temporary &&
      Math.abs(next.current - previous.current) === 1
    ) {
      return {
        type: 'character.customSystem.resource.adjust',
        characterId,
        systemId,
        resourceId,
        amount: next.current - previous.current,
      }
    }
    return {
      type: 'character.customSystem.resource.set',
      characterId,
      systemId,
      resourceId,
      state: next,
    }
  }

  for (const collectionId of new Set([...Object.keys(before.collections ?? {}), ...Object.keys(after.collections ?? {})])) {
    const beforeEntries = before.collections?.[collectionId] ?? []
    const afterEntries = after.collections?.[collectionId] ?? []
    const beforeMap = new Map(beforeEntries.map((entry) => [entry.id, entry]))
    const afterMap = new Map(afterEntries.map((entry) => [entry.id, entry]))
    const added = afterEntries.find((entry) => !beforeMap.has(entry.id))
    if (added) return { type: 'character.customSystem.collection.entry.add', characterId, systemId, collectionId, entryId: added.id }
    const removed = beforeEntries.find((entry) => !afterMap.has(entry.id))
    if (removed) return { type: 'character.customSystem.collection.entry.remove', characterId, systemId, collectionId, entryId: removed.id }
    for (const nextEntry of afterEntries) {
      const previous = beforeMap.get(nextEntry.id)
      if (!previous) continue
      for (const fieldId of new Set([...Object.keys(previous.values), ...Object.keys(nextEntry.values)])) {
        if (sameJson(previous.values[fieldId], nextEntry.values[fieldId])) continue
        return { type: 'character.customSystem.collection.entry.field.set', characterId, systemId, collectionId, entryId: nextEntry.id, fieldId, value: nextEntry.values[fieldId] }
      }
    }
  }

  const beforeById = new Map(before.abilities.map((ability) => [ability.id, ability]))
  const afterById = new Map(after.abilities.map((ability) => [ability.id, ability]))
  const added = after.abilities.find((ability) => !beforeById.has(ability.id))
  if (added) {
    return {
      type: 'character.customSystem.ability.add',
      characterId,
      systemId,
      ability: added,
    }
  }
  const removed = before.abilities.find((ability) => !afterById.has(ability.id))
  if (removed) {
    return {
      type: 'character.customSystem.ability.remove',
      characterId,
      systemId,
      abilityId: removed.id,
    }
  }

  for (const nextAbility of after.abilities) {
    const previous = beforeById.get(nextAbility.id)
    if (!previous || sameJson(previous, nextAbility)) continue

    if (previous.learned !== nextAbility.learned) {
      return {
        type: 'character.customSystem.ability.learned.set',
        characterId,
        systemId,
        abilityId: nextAbility.id,
        learned: nextAbility.learned === true,
      }
    }
    if (previous.prepared !== nextAbility.prepared) {
      return {
        type: 'character.customSystem.ability.prepared.set',
        characterId,
        systemId,
        abilityId: nextAbility.id,
        prepared: nextAbility.prepared === true,
      }
    }
    if (previous.usage?.used !== nextAbility.usage?.used && nextAbility.usage) {
      return {
        type: 'character.customSystem.ability.usage.set',
        characterId,
        systemId,
        abilityId: nextAbility.id,
        used: nextAbility.usage.used,
      }
    }

    for (const fieldId of new Set([...Object.keys(previous.values), ...Object.keys(nextAbility.values)])) {
      if (sameJson(previous.values[fieldId], nextAbility.values[fieldId])) continue
      return {
        type: 'character.customSystem.ability.field.set',
        characterId,
        systemId,
        abilityId: nextAbility.id,
        fieldId,
        value: nextAbility.values[fieldId],
      }
    }
  }

  return null
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function isLibraryAbility(ability: CustomAbilityInstance): boolean {
  const marker = ability.values[PREDEFINED_MARKER]
  return Boolean(
    ability.predefinedAbilityId ||
      (typeof marker === 'string' && marker.trim()),
  )
}

function usesLearned(type: { acquisition?: { mode?: string } }): boolean {
  return (
    type.acquisition?.mode === 'learned' ||
    type.acquisition?.mode === 'learnedAndPrepared'
  )
}

function usesPrepared(type: { acquisition?: { mode?: string } }): boolean {
  return (
    type.acquisition?.mode === 'prepared' ||
    type.acquisition?.mode === 'learnedAndPrepared'
  )
}

function displayJsonValue(value: JsonValue | undefined): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(displayJsonValue).filter(Boolean).join(', ')
  return JSON.stringify(value)
}

function errorMessage(caught: unknown, fallback: string): string {
  return caught instanceof Error ? caught.message : fallback
}
