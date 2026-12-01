import { AbilityCatalogue } from "./AbilityCatalogue"
import { abilityNeedsActivationDialog } from "../../../models/abilities/abilityActivationDialog"
import { getInitiativeRollSelection } from "../../initiative/initiativeRollSelection"
import { useEffect, useMemo, useState } from "react"
import { meetsUnlockRequirements } from "../../../models/magic/spells/grantedSpellUnlocks"

import { Button } from "../../../components/ui/Button"
import { requestActionRoll } from "../../../lib/diceRoller"
import { Card, CardContent, CardHeader } from "../../../components/ui/Card"
import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import { useOptionalSessionRuntime } from "../../session-runtime/useSessionRuntime"
import type { SessionAbilitySource } from "../../session-runtime/abilitySessionProtocol"
import type { Ability, AbilityResourceSelection } from "../../../models/abilities/Ability"
import {
  endAbilityEffect,
  useAbilityEffect,
  getAbilityUsageMax,
  restoreAbilityUse,
} from "../../../models/abilities/abilityActivation"
import { useAbility as useCharacterAbility } from "../../../models/characters/characterAbilities"
import { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import { AbilityCard } from "./abilityCard"
import { AbilityDialog } from "./abilityDialog"
import { AbilityResourceActivationModal } from "./abilityResourceActivationModal"
import { spendAbilityResourceCosts } from "../../../models/abilities/abilityResourceCosts"
import { shouldRequestSeparateAbilityActionRoll } from "../../../models/abilities/shouldRollAbilityAction"
import { CompactAbilityCard } from "./compactAbilityCard"

type Props = {
  character: CharacterTemplate
  updateCharacter: (
    characterId: string,
    updater: (c: CharacterTemplate) => CharacterTemplate,
  ) => void
}

type EquipmentAbility = Ability & {
  source: "equipment"
  sourceItemId: string
  sourceItemName: string
  originalAbilityId: string
}

type RaceAbility = Ability & {
  source: "race"
  originalAbilityId: string
}

type ConditionAbility = Ability & {
  source: "condition"
  sourceConditionId: string
  sourceConditionName: string
  originalAbilityId: string
}

type AbilitySourceFilter =
  | "all"
  | "character"
  | "asi"
  | "race"
  | "condition"
  | "weapon"
  | "equipment"
  | "invocation"
  | "feat"
  | "channelDivinity"
  | "martialArts"

type AbilityKindFilter = "all" | "active" | "passive" | "feature"
type AbilityListViewMode = "detailed" | "compact"

const ABILITY_LIST_VIEW_STORAGE_KEY = "dnd-manager:ability-catalogue-view-v2"

export function CharacterAbilitiesTab({ character, updateCharacter }: Props) {
  const sessionRuntime = useOptionalSessionRuntime()
  const authoritative = sessionRuntime?.abilitiesByCharacterId[character.get("id")]
  const digitalDiceEnabled =
    sessionRuntime?.runtimeConfigSnapshot?.config.diceRollingEnabled !== false
  const displayCharacter = useMemo(() => {
    if (!authoritative?.initialized) return character
    try {
      return CharacterTemplate.fromJSON(authoritative.character)
    } catch {
      return character
    }
  }, [authoritative, character])

  const [editingAbility, setEditingAbility] = useState<Ability | null>(null)
  const [creating, setCreating] = useState(false)
  const [sourceFilter, setSourceFilter] = useState<AbilitySourceFilter>("all")
  const [kindFilter, setKindFilter] = useState<AbilityKindFilter>("all")
  const [search, setSearch] = useState("")
  const [groupBySource, setGroupBySource] = useState(false)
  const [managing, setManaging] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [activationChoice, setActivationChoice] = useState<Ability | null>(null)
  const [viewMode, setViewMode] = useState<AbilityListViewMode>(loadAbilityListViewMode)

  useEffect(() => {
    saveAbilityListViewMode(viewMode)
  }, [viewMode])

  const raceAbilities: RaceAbility[] = (
    displayCharacter.get("sheet").race.naturalAbilities ?? []
  ).map((ability) => ({
    ...ability,
    id: `race:${ability.id}`,
    source: "race",
    originalAbilityId: ability.id,
  }))

  const abilities = [
    ...(displayCharacter.getCharacterAbilities() ?? []),
    ...raceAbilities,
  ]

  const weaponIds = new Set(
    displayCharacter.get("equipment").weapons.map((weapon) => weapon.id),
  )

  const filteredAbilities = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase()

    return abilities
      .filter((ability) => meetsUnlockRequirements(displayCharacter, ability.unlockRequirements))
      .filter((ability) => {
        const equipmentAbility = isEquipmentAbility(ability)
        const raceAbility = isRaceAbility(ability)
        const conditionAbility = isConditionAbility(ability)
        const isWeaponAbility = equipmentAbility && weaponIds.has(ability.sourceItemId)

        const matchesSource = (() => {
          switch (sourceFilter) {
            case "character": return !equipmentAbility && !raceAbility && !conditionAbility
            case "asi": return ability.category === "asi" || ability.source === "asi"
            case "race": return raceAbility
            case "condition": return conditionAbility
            case "weapon": return isWeaponAbility
            case "equipment": return equipmentAbility
            case "invocation": return ability.category === "invocation"
            case "feat": return ability.category === "feat"
            case "channelDivinity": return ability.category === "channelDivinity"
            case "martialArts": return ability.category === "martialArts"
            default: return true
          }
        })()

        const matchesKind = kindFilter === "all" || (ability.kind ?? "active") === kindFilter
        const matchesSearch =
          !normalizedSearch ||
          ability.name.toLocaleLowerCase().includes(normalizedSearch) ||
          ability.description?.toLocaleLowerCase().includes(normalizedSearch)

        return matchesSource && matchesKind && matchesSearch
      })
      .sort((left, right) => left.name.localeCompare(right.name, "pt-BR"))
  }, [abilities, displayCharacter, kindFilter, search, sourceFilter, weaponIds])

  function dispatchSessionAbility(
    operation: Parameters<NonNullable<typeof sessionRuntime>["dispatchAbilityOperation"]>[0],
  ): boolean {
    if (!sessionRuntime) return false
    if (sessionRuntime.status !== "connected") {
      console.warn("[session-runtime] Ability change ignored while the authoritative session server is disconnected.")
      return true
    }
    sessionRuntime.dispatchAbilityOperation(operation)
    return true
  }

  function saveAbility(ability: Ability) {
    if (!dispatchSessionAbility({
      type: "character.ability.save",
      characterId: displayCharacter.get("id"),
      ability,
    })) {
      updateCharacter(displayCharacter.get("id"), (current) => current.saveAbility(ability))
    }
    setCreating(false)
    setEditingAbility(null)
  }

  function removeAbility(id: string) {
    if (dispatchSessionAbility({
      type: "character.ability.remove",
      characterId: displayCharacter.get("id"),
      abilityId: id,
    })) return

    updateCharacter(displayCharacter.get("id"), (current) => current.removeAbility(id))
  }

  function requestUseAbility(ability: Ability) {
    if (abilityNeedsActivationDialog(ability, Boolean(sessionRuntime) && !digitalDiceEnabled)) {
      setActivationChoice(ability)
      return
    }
    useAbility(ability.id)
  }

  function useAbility(id: string, optionId?: string, resourceSelection?: AbilityResourceSelection, bonusRollValues?: Record<string, number>, selectedWeaponId?: string, targetRefs?: string[], pointLabel?: string) {
    const ability = abilities.find((entry) => entry.id === id)
    if (ability) {
      const source = toSessionAbilitySource(ability)
      if (dispatchSessionAbility({
        type: "character.ability.use",
        characterId: displayCharacter.get("id"),
        source,
        abilityName: ability.name,
        activationOptionId: optionId,
        targetRefs: ability.targeting?.mode === "self" ? [`character:${displayCharacter.get("id")}`] : targetRefs,
        pointLabel,
        resourceSelection,
        bonusRollValues,
        selectedWeaponId,
      })) {
        // Bonus/HP dice are already rolled during the authoritative ability use.
        // A second action roll is only valid when the ability explicitly defines one.
        if (shouldRequestSeparateAbilityActionRoll(ability, optionId)) {
          requestActionRoll({
            characterId: displayCharacter.get("id"),
            source: {
              type: "ability",
              abilityId: ability.originalAbilityId ?? ability.id,
            },
            mode: ability.roll?.d20Mode ?? "normal",
            targetEntryId: getInitiativeRollSelection()?.entryId,
            targetRefs: ability.targeting?.mode === "self" ? [`character:${displayCharacter.get("id")}`] : targetRefs,
            pointLabel,
          })
        }
        setActivationChoice(null)
        return
      }
    }

    updateCharacter(displayCharacter.get("id"), (current) => {
      const payment = ability
        ? spendAbilityResourceCosts(current, ability, resourceSelection)
        : { ok: true as const, character: current, costs: [] }
      if (!payment.ok) return current
      const paidCharacter = payment.character

      if (ability && isEquipmentAbility(ability)) {
        return paidCharacter.useEquipmentAbility(ability.sourceItemId, ability.originalAbilityId, bonusRollValues, optionId, selectedWeaponId, resourceSelection?.damageType, resourceSelection?.weaponAttribute, resourceSelection?.inputValues)
      }

      if (ability && isRaceAbility(ability)) {
        return updateRaceAbilityState(
          paidCharacter,
          ability.originalAbilityId,
          "use",
          optionId,
          bonusRollValues,
          selectedWeaponId,
          resourceSelection?.damageType,
          resourceSelection?.weaponAttribute,
          resourceSelection?.inputValues,
        )
      }

      return useCharacterAbility(paidCharacter, id, optionId, bonusRollValues, selectedWeaponId, resourceSelection?.damageType, resourceSelection?.weaponAttribute, resourceSelection?.inputValues)
    })
    setActivationChoice(null)
  }

  function deactivateAbility(id: string) {
    const ability = abilities.find((entry) => entry.id === id)
    if (ability && dispatchSessionAbility({
      type: "character.ability.deactivate",
      characterId: displayCharacter.get("id"),
      source: toSessionAbilitySource(ability),
    })) return

    updateCharacter(displayCharacter.get("id"), (current) => {
      if (!ability) return current

      if (isEquipmentAbility(ability)) {
        return current.deactivateEquipmentAbility(ability.sourceItemId, ability.originalAbilityId)
      }
      if (isRaceAbility(ability)) {
        return updateRaceAbilityState(current, ability.originalAbilityId, "deactivate")
      }
      return current.deactivateAbility(id)
    })
  }

  function restoreAbility(id: string) {
    const ability = abilities.find((entry) => entry.id === id)
    if (ability && dispatchSessionAbility({
      type: "character.ability.restore",
      characterId: displayCharacter.get("id"),
      source: toSessionAbilitySource(ability),
    })) return

    updateCharacter(displayCharacter.get("id"), (current) => {
      if (ability && isEquipmentAbility(ability)) {
        return current.restoreEquipmentAbility(ability.sourceItemId, ability.originalAbilityId)
      }
      if (ability && isRaceAbility(ability)) {
        return updateRaceAbilityState(current, ability.originalAbilityId, "restore")
      }
      return current.restoreAbility(id)
    })
  }

  const manageable = filteredAbilities.filter(ability => !isEquipmentAbility(ability) && !isRaceAbility(ability) && !isConditionAbility(ability) && ability.source !== "asi")
  const selectedManageable = manageable.filter(ability => selectedIds.includes(ability.id))
  const catalogueSource = (ability: Ability) => getAbilitySourceLabel(ability, isEquipmentAbility(ability), isRaceAbility(ability), isConditionAbility(ability), weaponIds)

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <div className="text-sm font-semibold text-textH">Habilidades</div>
              <div className="mt-1 text-xs text-text">
                Filtre habilidades próprias, ASIs, temporárias, raciais, de armas, equipamentos, evocações, talentos, Canalizar Divindade e habilidades marciais.
              </div>
            </div>
            <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => { setManaging(!managing); setSelectedIds([]) }}>{managing ? "Concluir" : "Gerenciar"}</Button><Button size="sm" variant="secondary" onClick={() => setCreating(true)}>+ Adicionar habilidade</Button></div>
          </div>

          <div className="mt-3 grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-2">
            <Input value={search} placeholder="Buscar habilidade..." onChange={(event) => setSearch(event.target.value)} />
            <Select value={viewMode} aria-label="Visualização das habilidades" onChange={(event) => setViewMode(event.target.value as AbilityListViewMode)}>
              <option value="detailed">Completa</option>
              <option value="compact">Compacta</option>
            </Select>
            <Select value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value as AbilitySourceFilter)}>
              <option value="all">Todas as origens</option>
              <option value="character">Habilidades próprias</option>
              <option value="asi">ASI</option>
              <option value="condition">Habilidades temporárias</option>
              <option value="race">Habilidades raciais</option>
              <option value="weapon">Habilidades de armas</option>
              <option value="equipment">Todos os equipamentos</option>
              <option value="invocation">Evocações</option>
              <option value="feat">Talentos</option>
              <option value="channelDivinity">Canalizar Divindade</option>
              <option value="martialArts">Habilidades marciais</option>
            </Select>
            <Select value={kindFilter} onChange={(event) => setKindFilter(event.target.value as AbilityKindFilter)}>
              <option value="all">Ativas, passivas e características</option>
              <option value="active">Somente ativas</option>
              <option value="passive">Somente passivas</option>
              <option value="feature">Somente características</option>
            </Select>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-xs text-textMuted"><input type="checkbox" checked={groupBySource} onChange={event => setGroupBySource(event.target.checked)} /> Agrupar por origem</label><span className="text-xs text-textMuted">{filteredAbilities.length} habilidades</span></div>
        </CardHeader>

        <CardContent>
          {managing && <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2 text-xs text-textMuted"><span>{selectedManageable.length} selecionadas</span><Button size="sm" variant="secondary" disabled={!selectedManageable.length} onClick={() => { if (window.confirm(`Remover ${selectedManageable.length} habilidade(s)?`)) { selectedManageable.forEach(ability => removeAbility(ability.id)); setSelectedIds([]) } }}>Remover selecionadas</Button></div>}
          {filteredAbilities.length === 0 ? (
            <p className="text-xs text-text">Nenhuma habilidade corresponde aos filtros selecionados.</p>
          ) : (
            <AbilityCatalogue abilities={filteredAbilities} compact={managing || viewMode === "compact"} groupBySource={groupBySource} sourceLabel={catalogueSource} render={(ability) => {
                const equipmentAbility = isEquipmentAbility(ability)
                const raceAbility = isRaceAbility(ability)
                const conditionAbility = isConditionAbility(ability)
                const asiAbility = ability.source === "asi"
                const grantedAbility =
                  equipmentAbility || raceAbility || conditionAbility || asiAbility
                const usageMax = ability.usage ? getAbilityUsageMax(displayCharacter, ability.usage) : undefined
                const sourceLabel = getAbilitySourceLabel(
                  ability,
                  equipmentAbility,
                  raceAbility,
                  conditionAbility,
                  weaponIds,
                )
                const editAbility = grantedAbility && !asiAbility ? undefined : () => setEditingAbility(ability)
                const deleteAbility = grantedAbility ? undefined : () => { if (window.confirm(`Remover “${ability.name}”?`)) removeAbility(ability.id) }
                const onUse = () => requestUseAbility(ability)

                if (managing || viewMode === "compact") {
                  return (
                    <CompactAbilityCard
                      key={ability.id}
                      ability={ability}
                      sourceLabel={sourceLabel}
                      usageMax={usageMax}
                      managing={managing}
                      selected={selectedIds.includes(ability.id)}
                      onToggleSelected={deleteAbility ? () => setSelectedIds(ids => ids.includes(ability.id) ? ids.filter(id => id !== ability.id) : [...ids, ability.id]) : undefined}
                      onEdit={editAbility}
                      onRemove={deleteAbility}
                      onUse={onUse}
                      onDeactivate={() => deactivateAbility(ability.id)}
                      onRestore={() => restoreAbility(ability.id)}
                      onAnnounce={() =>
                        requestActionRoll({
                          characterId: displayCharacter.get("id"),
                          source: {
                            type: "ability",
                            abilityId: ability.originalAbilityId ?? ability.id,
                          },
                        })
                      }
                    />
                  )
                }

                return (
                  <AbilityCard
                    key={ability.id}
                    ability={ability}
                    sourceLabel={sourceLabel}
                    usageMax={usageMax}
                    onEdit={editAbility}
                    onRemove={deleteAbility}
                    onUse={onUse}
                    onDeactivate={() => deactivateAbility(ability.id)}
                    onRestore={() => restoreAbility(ability.id)}
                    onAnnounce={() =>
                      requestActionRoll({
                        characterId: displayCharacter.get("id"),
                        source: {
                          type: "ability",
                          abilityId: ability.originalAbilityId ?? ability.id,
                        },
                      })
                    }
                  />
                )
              }} />
          )}
        </CardContent>
      </Card>

      <AbilityDialog
        open={creating || editingAbility !== null}
        ability={editingAbility}
        character={displayCharacter}
        onClose={() => {
          setCreating(false)
          setEditingAbility(null)
        }}
        onSave={saveAbility}
      />

      {activationChoice ? (
        <AbilityResourceActivationModal
          ability={activationChoice}
          character={displayCharacter}
          forceManualRolls={Boolean(sessionRuntime) && !digitalDiceEnabled}
          onClose={() => setActivationChoice(null)}
          onConfirm={(optionId, resourceSelection, bonusRollValues, selectedWeaponId, targetRefs, pointLabel) => useAbility(activationChoice.id, optionId, resourceSelection, bonusRollValues, selectedWeaponId, targetRefs, pointLabel)}
        />
      ) : null}
    </>
  )
}

function toSessionAbilitySource(ability: Ability): SessionAbilitySource {
  if (isEquipmentAbility(ability)) {
    return {
      type: "equipment",
      itemId: ability.sourceItemId,
      abilityId: ability.originalAbilityId,
    }
  }
  if (isRaceAbility(ability)) {
    return {
      type: "race",
      abilityId: ability.originalAbilityId,
    }
  }
  if (isConditionAbility(ability)) {
    return {
      type: "condition",
      conditionId: ability.sourceConditionId,
      abilityId: ability.originalAbilityId,
    }
  }
  return { type: "character", abilityId: ability.id }
}

function getAbilitySourceLabel(
  ability: Ability,
  equipmentAbility: boolean,
  raceAbility: boolean,
  conditionAbility: boolean,
  weaponIds: Set<string>,
): string | undefined {
  if (equipmentAbility && isEquipmentAbility(ability)) {
    return `${weaponIds.has(ability.sourceItemId) ? "Arma" : "Equipamento"}: ${ability.sourceItemName}`
  }
  if (conditionAbility && isConditionAbility(ability)) {
    return `Condição: ${ability.sourceConditionName}`
  }
  if (raceAbility) return "Raça"
  if (ability.source === "asi") return "ASI"
  return getCategoryLabel(ability)
}

function getCategoryLabel(ability: Ability): string | undefined {
  if (ability.category === "asi") return "ASI"
  if (ability.category === "invocation") return "Evocação"
  if (ability.category === "feat") return "Talento"
  if (ability.category === "channelDivinity") return "Canalizar Divindade"
  if (ability.category === "martialArts") return "Habilidade marcial"
  return undefined
}

function loadAbilityListViewMode(): AbilityListViewMode {
  if (typeof window === "undefined") return "compact"
  try {
    return window.localStorage.getItem(ABILITY_LIST_VIEW_STORAGE_KEY) === "detailed" ? "detailed" : "compact"
  } catch {
    return "compact"
  }
}

function saveAbilityListViewMode(viewMode: AbilityListViewMode) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(ABILITY_LIST_VIEW_STORAGE_KEY, viewMode)
  } catch {
    // Storage may be unavailable in private or restricted browser contexts.
  }
}

function updateRaceAbilityState(
  character: CharacterTemplate,
  abilityId: string,
  action: "use" | "restore" | "deactivate",
  optionId?: string,
  bonusRollValues?: Record<string, number>,
  selectedWeaponId?: string,
  selectedDamageType?: import("../../../models/combat/Damage").DamageType,
  selectedWeaponAttribute?: import("../../../models/sheet/Attribute").Attribute,
  inputValues?: Record<string, number>,
): CharacterTemplate {
  const race = character.get("sheet").race
  const ability = (race.naturalAbilities ?? []).find((current) => current.id === abilityId)
  if (!ability) return character

  if (action === "use") {
    return useAbilityEffect(character, ability, {
      type: "race",
      sourceLabel: "Raça",
    }, optionId, bonusRollValues, selectedWeaponId, selectedDamageType, selectedWeaponAttribute, inputValues)
  }
  if (action === "deactivate") {
    return endAbilityEffect(character, ability, {
      type: "race",
      sourceLabel: "Raça",
    })
  }

  return character.withSheet("race", {
    ...race,
    naturalAbilities: (race.naturalAbilities ?? []).map((current) =>
      current.id === abilityId ? restoreAbilityUse(current) : current,
    ),
  })
}

function isEquipmentAbility(ability: Ability): ability is EquipmentAbility {
  return "source" in ability && ability.source === "equipment"
}

function isRaceAbility(ability: Ability): ability is RaceAbility {
  return "source" in ability && ability.source === "race"
}

function isConditionAbility(ability: Ability): ability is ConditionAbility {
  return "source" in ability && ability.source === "condition"
}
