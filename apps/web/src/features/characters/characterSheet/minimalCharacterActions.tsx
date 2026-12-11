import { useEntityFavorites } from "./useEntityFavorites"
import { meetsUnlockRequirements } from "../../../models/magic/spells/grantedSpellUnlocks"
import { abilityNeedsActivationDialog } from "../../../models/abilities/abilityActivationDialog"
import { bindAbilityInputValues, validateAbilityInputValues } from "../../../models/abilities/abilityManualInputs"
import { ManualActionRollFields } from "../../../../../../packages/game-ui/src/ManualActionRollFields"
import { AbilityActivationLevelField } from "../../../../../../packages/game-ui/src/CastActivationFields"
import { ActionRollFeedback } from "../../../../../../packages/game-ui/src/ActionRollFeedback"
import { CharacterActionTabs } from "../../../../../../packages/game-ui/src/CharacterActionTabs"
import { ActionGroup } from "../../../../../../packages/game-ui/src/ActionGroup"
import { getInitiativeRollSelection } from "../../initiative/initiativeRollSelection"
import { useMemo, useState } from "react"

import { Button } from "../../../components/ui/Button"
import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import { optionRequiresWeaponSelection } from "../../../models/combat/AttackRider"
import { getCharacterConditions } from "../../../models/characters/characterConditionStorage"
import { shouldRequestSeparateAbilityActionRoll } from "../../../models/abilities/shouldRollAbilityAction"
import { Modal } from "../../../components/ui/Modal"
import { useMagicContext } from "../../../contexts/magicContext"
import { cn } from "../../../lib/cn"
import {
  getRollVisibility,
  requestActionAnnouncement,
  requestActionRoll,
} from "../../../lib/diceRoller"
import {
  evaluateCustomFormula,
  getCustomAbilityAvailability,
} from "../../../lib/customSystems"
import {
  activateCustomAbilityWithRoll,
  activateCustomSystemActionWithRoll,
  customRollManualDamageCount,
  customRollRequiresManualPrimary,
  type CustomAbilityRollResolution,
} from "../../../lib/customSystems/CustomAbilityRoll"
import {
  getEffectiveCustomAbilityActivation,
} from "../../../lib/customSystems/CustomSystemActions"
import { useCustomSystemDefinitions } from "../../../lib/customSystems/CustomSystemRegistry"
import type {
  Ability,
  AbilityActionKind,
  AbilityResourceSelection,
} from "../../../models/abilities/Ability"
import {
  abilityRequiresActivation,
  endAbilityEffect,
  getAbilityUsageMax,
  getSharedAbilityUsage,
  isAbilityBenefitsActive,
  useAbilityEffect,
} from "../../../models/abilities/abilityActivation"
import {
  canPayAbilityResourceCosts,
  hasAbilityResourceCosts,
  spendAbilityResourceCosts,
} from "../../../models/abilities/abilityResourceCosts"
import { useAbility as useCharacterAbility } from "../../../models/characters/characterAbilities"
import { getChannelDivinityPool } from "../../../models/characters/characterChannelDivinity"
import { getKiPool } from "../../../models/characters/characterKi"
import {
  getSorceryPointPool,
  setSorceryPointCurrent,
} from "../../../models/characters/characterSorceryPoints"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import { listBonusRollRequirements, resolveBonusCollectionRolls } from "../../../models/bonuses/BonusRoll"
import type { CustomAbilityRollDefinition, CustomAbilityResourceChangeDefinition } from "../../../models/customSystems/CustomAbilityDefinition"
import type {
  CharacterCustomSystemState,
  CustomAbilityInstance,
  CustomSystemDefinition,
} from "../../../models/customSystems/CustomSystemDefinition"
import { useOptionalSessionRuntime } from "../../session-runtime/useSessionRuntime"
import { AbilityResourceActivationModal } from "../abilities/abilityResourceActivationModal"

type ActionFilter = "action" | "bonusAction" | "reaction" | "free" | "passive"

type AbilitySource =
  | { type: "character"; abilityId: string }
  | { type: "race"; abilityId: string }
  | { type: "equipment"; itemId: string; abilityId: string }

type CustomAbilitySource = {
  systemId: string
  abilityId: string
  canUse: boolean
}

type CustomSystemActionSource = {
  systemId: string
  actionId: string
}

type CustomAbilityCostPreview = {
  key: string
  name: string
  amount?: number
  current?: number
  sufficient?: boolean
  unavailable?: boolean
}

type ActionEntry = {
  id: string
  name: string
  description: string
  filter: ActionFilter
  source?: string
  ability?: Ability
  abilitySource?: AbilitySource
  customAbilitySource?: CustomAbilitySource
  customAbilityRoll?: CustomAbilityRollDefinition
  customSystemActionSource?: CustomSystemActionSource
  activationLevelBase?: number
  activationLevelMaximum?: number
  activationLevelLabel?: string
  metamagicCost?: number | "spell-level"
  usageRemaining?: number
  usageMaximum?: number
  resourceSummary?: string
}

const FILTER_OPTIONS: Array<{ value: ActionFilter; label: string }> = [
  { value: "action", label: "Ação" },
  { value: "bonusAction", label: "Ação bônus" },
  { value: "reaction", label: "Reação" },
  { value: "free", label: "Ação livre" },
]

const STANDARD_ACTIONS: ActionEntry[] = [
  { id: "attack", name: "Atacar", filter: "action", description: "Realize um ataque corpo a corpo ou à distância. Recursos como Ataque Extra podem permitir mais de um ataque dentro desta mesma ação." },
  { id: "grapple-shove", name: "Agarrar ou empurrar", filter: "action", description: "Faça um ataque especial corpo a corpo para agarrar uma criatura ou empurrá-la. Quando possuir múltiplos ataques, normalmente substitui um deles." },
  { id: "cast-action", name: "Conjurar magia", filter: "action", description: "Conjure uma magia cujo tempo de conjuração seja uma ação, respeitando componentes, alcance, espaços de magia e demais requisitos." },
  { id: "dash", name: "Correr", filter: "action", description: "Ganhe movimento adicional igual ao seu deslocamento atual durante este turno." },
  { id: "disengage", name: "Desengajar", filter: "action", description: "Seu movimento não provoca ataques de oportunidade durante o restante do turno." },
  { id: "dodge", name: "Esquivar", filter: "action", description: "Até o início do seu próximo turno, ataques visíveis contra você têm desvantagem e você tem vantagem em testes de resistência de Destreza, desde que possa agir e se mover." },
  { id: "help", name: "Ajudar", filter: "action", description: "Ajude uma criatura em uma tarefa ou distraia um inimigo próximo, concedendo vantagem ao próximo teste ou ataque apropriado." },
  { id: "hide", name: "Esconder-se", filter: "action", description: "Tente se ocultar realizando um teste de Furtividade quando o ambiente permitir que você não seja claramente visto." },
  { id: "ready", name: "Preparar", filter: "action", description: "Defina um gatilho perceptível e uma ação para executar com sua reação. Preparar uma magia exige concentração até o gatilho ocorrer." },
  { id: "search", name: "Procurar", filter: "action", description: "Procure algo usando um teste apropriado, normalmente Percepção ou Investigação, conforme o que está sendo analisado." },
  { id: "use-object", name: "Usar objeto", filter: "action", description: "Use ou manipule um objeto que exija uma ação além da interação gratuita normalmente disponível no turno." },
  { id: "light-weapon", name: "Ataque com arma leve", filter: "bonusAction", description: "Quando as regras de combate com duas armas forem atendidas, realize o ataque adicional permitido com uma arma leve empunhada." },
  { id: "cast-bonus", name: "Conjurar magia de ação bônus", filter: "bonusAction", description: "Conjure uma magia cujo tempo de conjuração seja uma ação bônus, observando as limitações de conjuração no mesmo turno." },
  { id: "opportunity-attack", name: "Ataque de oportunidade", filter: "reaction", description: "Quando uma criatura visível deixa voluntariamente o seu alcance, use sua reação para realizar um ataque corpo a corpo contra ela." },
  { id: "readied-reaction", name: "Executar ação preparada", filter: "reaction", description: "Quando o gatilho definido pela ação Preparar ocorrer, use sua reação para executar a resposta escolhida ou ignore o gatilho." },
  { id: "cast-reaction", name: "Conjurar magia de reação", filter: "reaction", description: "Conjure uma magia de reação quando o gatilho específico descrito nela acontecer." },
  { id: "interact-object", name: "Interagir com objeto", filter: "free", description: "Realize uma interação simples durante seu turno, como abrir uma porta destrancada, sacar uma arma ou pegar um objeto acessível. Interações adicionais podem exigir a ação Usar objeto." },
  { id: "speak", name: "Falar brevemente", filter: "free", description: "Comunique uma frase curta ou sinais simples durante seu turno, desde que a situação permita." },
  { id: "drop-item", name: "Soltar item", filter: "free", description: "Solte voluntariamente um item que esteja segurando. O item passa para o Inventário do chão quando esse fluxo for usado na ficha." },
  { id: "end-concentration", name: "Encerrar concentração", filter: "free", description: "Encerre voluntariamente a concentração em uma magia ou efeito a qualquer momento, sem gastar ação." },
]

export function MinimalCharacterActions({
  character,
  updateCharacter,
}: {
  character: CharacterTemplate
  updateCharacter: (
    characterId: string,
    updater: (character: CharacterTemplate) => CharacterTemplate,
  ) => void
}) {
  const registeredDefinitions = useCustomSystemDefinitions()
  const sessionRuntime = useOptionalSessionRuntime()
  // A connected session must render actions from its authoritative Creation
  // snapshot, not a potentially stale browser/editor custom-system registry.
  const definitions = sessionRuntime?.runtimeConfigSnapshot?.config.customSystems
    ?? registeredDefinitions
  const digitalDiceEnabled =
    sessionRuntime?.runtimeConfigSnapshot?.config.diceRollingEnabled !== false
  const physicalDiceMode = Boolean(sessionRuntime) && !digitalDiceEnabled
  const { getMetamagicsByIds } = useMagicContext()
  const [filter, setFilter] = useState<ActionFilter>("action")
  const favorites = useEntityFavorites(character.get("id"), "actions")
  const [selected, setSelected] = useState<ActionEntry | null>(null)
  const [abilityResourceEntry, setAbilityResourceEntry] = useState<ActionEntry | null>(null)
  const [selectedWeaponId, setSelectedWeaponId] = useState("")
  const [error, setError] = useState("")
  const [variableMetamagicCost, setVariableMetamagicCost] = useState(1)
  const [manualRollValue, setManualRollValue] = useState("")
  const [manualDamageValues, setManualDamageValues] = useState<string[]>([])
  const [customActivationLevel, setCustomActivationLevel] = useState(1)
  const [rollFeedback, setRollFeedback] = useState<Array<{
    label: string
    dice?: string
    diceValue: number
    formulaBonus?: number
    total: number
  }>>([])
  const standardActions = useMemo(
    () => getStandardActions(character, filter, definitions),
    [character, filter, definitions],
  )
  // Custom systems can update the installed ability state while the same
  // CharacterTemplate instance stays mounted (e.g. preparing in another tab).
  // Resolve live rather than memoizing solely by the character object reference.
  const systemActions = getCustomSystemActions(character, filter, definitions)
  const preparedSystemAbilities = getCustomAbilityActions(character, filter, definitions)
  const abilityActions = getAbilityActions(character, filter)
  const metamagicActions = useMemo<ActionEntry[]>(() => {
    const knownIds = character.get("magic")?.metamagic?.metamagics ?? []
    return getMetamagicsByIds(knownIds)
      .map((metamagic) => ({
        id: `metamagic:${metamagic.id}`,
        name: metamagic.name,
        filter: "free" as const,
        source: "Metamagia",
        metamagicCost: metamagic.sorceryPointCost,
        description: [
          ...metamagic.desc,
          `Custo: ${formatMetamagicCost(metamagic.sorceryPointCost)}.`,
          `Momento: ${formatMetamagicTiming(metamagic.timing)}.`,
        ].join("\n"),
      }))
      .sort((left, right) => left.name.localeCompare(right.name, "pt-BR"))
  }, [character, getMetamagicsByIds])
  const channelDivinityActions = abilityActions.filter(
    (entry) => entry.ability?.category === "channelDivinity",
  )
  const martialArtsActions = abilityActions.filter(
    (entry) => entry.ability?.category === "martialArts",
  )
  const regularAbilityActions = abilityActions.filter(
    (entry) =>
      entry.ability?.category !== "channelDivinity" &&
      entry.ability?.category !== "martialArts",
  )
  const passiveAbilities = useMemo(
    () => getPassiveAbilities(character),
    [character],
  )
  // Favorites are resolved from every action category, independently of the active filter.
  const favoriteEntries = favorites.ids.length ? [...new Map([
    ...FILTER_OPTIONS.flatMap(({ value }) => [
      ...getStandardActions(character, value, definitions),
      ...getCustomSystemActions(character, value, definitions),
      ...getCustomAbilityActions(character, value, definitions),
      ...getAbilityActions(character, value),
    ]),
    ...metamagicActions,
    ...passiveAbilities,
  ].filter(entry => favorites.ids.includes(entry.id)).map(entry => [entry.id, entry])).values()] : []
  const selectedCustomAbilityCosts = useMemo(() => {
    if (!selected?.customAbilitySource) return []
    const previewRollValue =
      selected.customAbilityRoll
      && (selected.customAbilityRoll.mode === "manual" || physicalDiceMode)
      && isFiniteInput(manualRollValue)
        ? Number(manualRollValue)
        : undefined
    return resolveCustomAbilityCosts(
      character,
      definitions,
      selected.customAbilitySource,
      previewRollValue,
      selected.activationLevelBase === undefined
        ? undefined
        : customActivationLevel,
    )
  }, [
    character,
    customActivationLevel,
    definitions,
    manualRollValue,
    physicalDiceMode,
    selected,
  ])
  const selectedCustomAbilityCostError = customAbilityCostError(
    selectedCustomAbilityCosts,
  )

  function announce(entry: ActionEntry) {
    if (entry.ability) {
      requestActionRoll({
        characterId: character.get("id"),
        source: {
          type: "ability",
          abilityId: entry.abilitySource?.abilityId ?? entry.ability.id,
        },
        mode: entry.ability.roll?.d20Mode ?? "normal",
        targetEntryId: getInitiativeRollSelection()?.entryId,
      })
      return
    }

    requestActionAnnouncement({
      characterId: character.get("id"),
      title: entry.name,
      subtitle: entry.source
        ? `${filterLabel(entry.filter)} · ${entry.source}`
        : filterLabel(entry.filter),
      description: entry.description,
    })
  }

  function open(entry: ActionEntry) {
    setError("")
    setManualRollValue("")
    setManualDamageValues([])
    setRollFeedback([])
    setSelectedWeaponId("")
    setCustomActivationLevel(entry.activationLevelBase ?? 1)
    if (entry.metamagicCost === "spell-level") setVariableMetamagicCost(1)
    setSelected(entry)
  }

  function changeAbilityState(
    entry: ActionEntry,
    action: "use" | "deactivate",
    optionId?: string,
    resourceSelection?: AbilityResourceSelection,
    bonusRollValues?: Record<string, number>,
    weaponIdFromModal?: string,
    targetRefs?: string[],
    pointLabel?: string,
  ) {
    const source = entry.abilitySource
    if (!source) return
    if (action === "use" && entry.ability) {
      const invalid = validateAbilityInputValues(entry.ability, resourceSelection?.inputValues)
      if (invalid) { setError(invalid); setAbilityResourceEntry(entry); return }
    }
    const boundWeaponId = getCharacterConditions(character)
      .filter(condition => condition.sourceAbilityId === entry.ability?.id && condition.sourceAbilityOptionId?.endsWith(":abilities"))
      .flatMap(condition => condition.grantedAbilities ?? [])
      .flatMap(granted => granted.bonuses?.attackRiders ?? [])
      .find(rider => rider.weaponSelection === "onActivation" && rider.weaponId)?.weaponId
    const activationWeaponId = boundWeaponId || weaponIdFromModal || selectedWeaponId
    if (action === "use" && entry.ability && optionRequiresWeaponSelection(entry.ability, optionId) && !activationWeaponId) {
      setError("Escolha a arma que receberá o efeito.")
      return
    }

    if (
      action === "use" &&
      entry.ability &&
      (hasAbilityResourceCosts(entry.ability) || entry.ability.resourceUpcast?.enabled)
    ) {
      const payment = canPayAbilityResourceCosts(character, entry.ability, resourceSelection)
      if (!payment.ok) {
        setError(payment.reason)
        return
      }
    }

    let resolvedBonusRollValues = bonusRollValues
    if (action === "use" && entry.ability) {
      const requirements = listBonusRollRequirements(entry.ability.bonuses)
      if (
        physicalDiceMode
        && requirements.some((requirement) => {
          const value = bonusRollValues?.[requirement.key]
          return typeof value !== "number" || !Number.isFinite(value)
        })
      ) {
        setAbilityResourceEntry(entry)
        return
      }

      // In a session the server owns the roll. Rolling again here produces
      // a different number in the character dialog and the Dice panel.
      if (!sessionRuntime) {
        try {
          const resolved = resolveBonusCollectionRolls(character, bindAbilityInputValues(entry.ability, resourceSelection?.inputValues).bonuses, bonusRollValues)
          if (resolved.results.length > 0) {
            resolvedBonusRollValues = {
              ...(bonusRollValues ?? {}),
              ...Object.fromEntries(resolved.results.map((result) => [result.key, result.diceValue])),
            }
          }
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : "Não foi possível resolver a rolagem da habilidade.")
          return
        }
      }
    }

    if (sessionRuntime) {
      if (sessionRuntime.status !== "connected") {
        setError("A sessão está desconectada. Não foi possível alterar a habilidade.")
        return
      }

      const sent = sessionRuntime.dispatchAbilityOperation({
        type: action === "use"
          ? "character.ability.use"
          : "character.ability.deactivate",
        characterId: character.get("id"),
        source,
        abilityName: entry.ability?.name,
        ...(action === "use" ? {
          targetRefs: entry.ability?.targeting?.mode === "self" ? [`character:${character.get("id")}`] : targetRefs,
          pointLabel,
        } : {}),
        ...(action === "use" && optionId
          ? { activationOptionId: optionId }
          : {}),
        ...(action === "use" && activationWeaponId ? { selectedWeaponId: activationWeaponId } : {}),
        ...(action === "use" && resourceSelection
          ? { resourceSelection }
          : {}),
        ...(action === "use" && resolvedBonusRollValues
          ? { bonusRollValues: resolvedBonusRollValues }
          : {}),
      })

      if (!sent) {
        setError("Não foi possível enviar a alteração da habilidade para a sessão.")
        return
      }

      if (action === "use" && entry.ability && shouldRequestSeparateAbilityActionRoll(entry.ability, optionId)) {
        announce(entry)
      }
      setAbilityResourceEntry(null)
      setSelected(null)
      return
    }

    updateCharacter(character.get("id"), (current) => {
      let paidCurrent = current
      if (action === "use" && entry.ability) {
        const payment = spendAbilityResourceCosts(current, entry.ability, resourceSelection)
        if (!payment.ok) return current
        paidCurrent = payment.character
      }

      if (source.type === "equipment") {
        return action === "use"
          ? paidCurrent.useEquipmentAbility(source.itemId, source.abilityId, resolvedBonusRollValues, optionId, activationWeaponId, resourceSelection?.damageType, resourceSelection?.weaponAttribute, resourceSelection?.inputValues)
          : current.deactivateEquipmentAbility(source.itemId, source.abilityId)
      }
      if (source.type === "race") {
        const ability = (current.get("sheet").race.naturalAbilities ?? []).find(
          (item) => item.id === source.abilityId,
        )
        if (!ability) return current
        return action === "use"
          ? useAbilityEffect(paidCurrent, ability, { type: "race", sourceLabel: "Raça" }, optionId, resolvedBonusRollValues, activationWeaponId, resourceSelection?.damageType, resourceSelection?.weaponAttribute, resourceSelection?.inputValues)
          : endAbilityEffect(current, ability, { type: "race", sourceLabel: "Raça" })
      }
      return action === "use"
        ? useCharacterAbility(paidCurrent, source.abilityId, optionId, resolvedBonusRollValues, activationWeaponId, resourceSelection?.damageType, resourceSelection?.weaponAttribute, resourceSelection?.inputValues)
        : current.deactivateAbility(source.abilityId)
    })
    setAbilityResourceEntry(null)
    setSelected(null)
  }

  function useCustomSystemAction(entry: ActionEntry) {
    const source = entry.customSystemActionSource
    if (!source) return

    try {
      setError("")
      const activationLevel = resolveEntryActivationLevel(
        entry,
        customActivationLevel,
      )
      const manual = isManualCustomRoll(
        entry.customAbilityRoll,
        physicalDiceMode,
      )
      const inputs = readCustomRollInputs(
        entry.customAbilityRoll,
        manual,
        manualRollValue,
        manualDamageValues,
      )
      if (!inputs.ok) {
        setError(inputs.error)
        return
      }

      if (sessionRuntime) {
        if (sessionRuntime.status !== "connected") {
          setError(
            "A sessão está desconectada. Não foi possível executar esta ação.",
          )
          return
        }

        const sent = sessionRuntime.dispatchAbilityOperation({
          type: "character.customSystem.action.execute",
          characterId: character.get("id"),
          systemId: source.systemId,
          actionId: source.actionId,
          ...(inputs.rollValue !== undefined
            ? { rollValue: inputs.rollValue }
            : {}),
          ...(inputs.damageValues?.length
            ? { rollDamageValues: inputs.damageValues }
            : {}),
          ...(activationLevel !== undefined
            ? { activationLevel }
            : {}),
          visibility: getRollVisibility(),
        })
        if (!sent) {
          setError("Não foi possível enviar esta ação para a sessão.")
          return
        }

        setSelected(null)
        return
      }

      const resolved = activateCustomSystemActionWithRoll(
        character,
        definitions,
        source.systemId,
        source.actionId,
        inputs.rollValue,
        activationLevel,
        inputs.damageValues,
      )
      if (resolved.roll) {
        setRollFeedback(customRollFeedback(resolved.roll, entry.name))
      }

      updateCharacter(
        character.get("id"),
        () => resolved.character,
      )
      if (!resolved.roll) setSelected(null)
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Não foi possível executar esta ação.",
      )
    }
  }

  function useCustomAbility(entry: ActionEntry) {
    const source = entry.customAbilitySource
    if (!source) return

    try {
      setError("")
      const activationLevel = resolveEntryActivationLevel(
        entry,
        customActivationLevel,
      )
      const manual = isManualCustomRoll(
        entry.customAbilityRoll,
        physicalDiceMode,
      )
      const inputs = readCustomRollInputs(
        entry.customAbilityRoll,
        manual,
        manualRollValue,
        manualDamageValues,
      )
      if (!inputs.ok) {
        setError(inputs.error)
        return
      }

      const costError = customAbilityCostError(
        resolveCustomAbilityCosts(
          character,
          definitions,
          source,
          inputs.rollValue,
          activationLevel,
        ),
      )
      if (costError) {
        setError(costError)
        return
      }

      if (sessionRuntime) {
        if (sessionRuntime.status !== "connected") {
          setError(
            "A sessão está desconectada. Não foi possível usar esta habilidade.",
          )
          return
        }

        const sent = sessionRuntime.dispatchAbilityOperation({
          type: "character.customSystem.ability.activate",
          characterId: character.get("id"),
          systemId: source.systemId,
          abilityId: source.abilityId,
          ...(inputs.rollValue !== undefined
            ? { rollValue: inputs.rollValue }
            : {}),
          ...(inputs.damageValues?.length
            ? { rollDamageValues: inputs.damageValues }
            : {}),
          ...(activationLevel !== undefined
            ? { activationLevel }
            : {}),
          visibility: getRollVisibility(),
        })
        if (!sent) {
          setError("Não foi possível enviar esta habilidade para a sessão.")
          return
        }

        setSelected(null)
        return
      }

      const resolved = activateCustomAbilityWithRoll(
        character,
        definitions,
        source.systemId,
        source.abilityId,
        inputs.rollValue,
        activationLevel,
        inputs.damageValues,
      )
      if (resolved.roll) {
        setRollFeedback(customRollFeedback(resolved.roll, entry.name))
      }

      updateCharacter(
        character.get("id"),
        () => resolved.character,
      )
      if (!resolved.roll) setSelected(null)
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Não foi possível usar esta habilidade.",
      )
    }
  }

  function useMetamagic(entry: ActionEntry) {
    if (entry.metamagicCost === undefined) return
    const cost = entry.metamagicCost === "spell-level"
      ? Math.max(1, Math.trunc(variableMetamagicCost || 1))
      : entry.metamagicCost
    const pool = getSorceryPointPool(character)
    if (pool.current < cost) {
      setError(`Pontos de feitiçaria insuficientes. Necessário: ${cost}; disponível: ${pool.current}.`)
      return
    }

    setError("")

    if (sessionRuntime) {
      if (sessionRuntime.status !== "connected") {
        setError("A sessão está desconectada. Não foi possível gastar pontos de feitiçaria.")
        return
      }

      const sent = Array.from({ length: cost }).every(() =>
        sessionRuntime.dispatchMagicOperation({
          type: "character.sorceryPoint.spend",
          characterId: character.get("id"),
        }),
      )
      if (!sent) {
        setError("Não foi possível enviar o gasto de pontos de feitiçaria para a sessão.")
        return
      }

      announce(entry)
      setSelected(null)
      return
    }

    updateCharacter(character.get("id"), (current) => {
      const currentPool = getSorceryPointPool(current)
      if (currentPool.current < cost) return current
      return setSorceryPointCurrent(current, currentPool.current - cost)
    })
    setSelected(null)
  }

  const sorceryPoints = getSorceryPointPool(character)

  // When a session cannot place prepared techniques in the action list,
  // expose the actual filtering reason instead of silently showing "none".
  // This is read-only and does not change preparation or activation rules.
  const sessionPreparedDiagnostics = sessionRuntime && filter === "free"
    && preparedSystemAbilities.length === 0
    ? ((character.get("sheet").customSystems ?? []) as CharacterCustomSystemState[])
      .filter(state => state.enabled !== false)
      .flatMap(state => (state.abilities ?? [])
        .filter(ability => ability.enabled !== false && ability.prepared === true)
        .map(ability => {
          const definition = definitions.find(entry => entry.id === state.systemId)
          const type = definition?.abilityTypes.find(entry => entry.id === ability.abilityTypeId)
          const activation = type && getEffectiveCustomAbilityActivation(type, ability)
          const availability = type && getCustomAbilityAvailability(type, ability, state)
          const name = type
            ? displayValue(ability.values[type.display.titleFieldId]) || type.name
            : ability.predefinedAbilityId || ability.id
          const reason = !definition ? "Definição ausente da sessão"
            : definition.hiddenFromSheet ? "Sistema oculto na ficha"
            : !type ? "Tipo de habilidade ausente"
            : !availability?.canUse ? "Não utilizável pelo estado de aprendizado/preparo"
            : normalizeActionKind(activation?.actionKind) !== filter
              ? `Categoria: ${activation?.actionKind ?? "não configurada"}`
              : "Elegível (verificar projeção da ficha)"
          return { id: ability.id, name, system: definition?.name ?? state.systemId, reason }
        }))
      .slice(0, 20)
    : []

  return (
    <section className="rounded-xl border border-border bg-bg p-3 shadow-theme-sm">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-textH">Ações</h2>

      {favoriteEntries.length > 0 && <div className="mb-3 border-b border-border pb-3">
        <ActionGroup title="Favoritas" entries={favoriteEntries} onSelect={open} favoriteIds={favorites.ids} onToggleFavorite={favorites.toggle} />
      </div>}
      <CharacterActionTabs filters={FILTER_OPTIONS} selected={filter} onSelect={setFilter} />


      <ActionGroup favoriteIds={favorites.ids} onToggleFavorite={favorites.toggle} title="Ações padrão" entries={standardActions} onSelect={open} />
      {filter === "free" && metamagicActions.length ? (
        <ActionGroup favoriteIds={favorites.ids} onToggleFavorite={favorites.toggle} title="Metamagia" entries={metamagicActions} onSelect={open} />
      ) : null}
      {systemActions.length ? (
        <ActionGroup favoriteIds={favorites.ids} onToggleFavorite={favorites.toggle} title="Ações de sistemas" entries={systemActions} onSelect={open} />
      ) : null}
      {preparedSystemAbilities.length ? (
        <ActionGroup favoriteIds={favorites.ids} onToggleFavorite={favorites.toggle} title="Habilidades preparadas" entries={preparedSystemAbilities} onSelect={open} />
      ) : null}
      {channelDivinityActions.length ? (
        <ActionGroup favoriteIds={favorites.ids} onToggleFavorite={favorites.toggle} title="Canalizar Divindade" entries={channelDivinityActions} onSelect={open} />
      ) : null}
      {martialArtsActions.length ? (
        <ActionGroup favoriteIds={favorites.ids} onToggleFavorite={favorites.toggle} title="Artes marciais" entries={martialArtsActions} onSelect={open} />
      ) : null}
      <ActionGroup favoriteIds={favorites.ids} onToggleFavorite={favorites.toggle}
        title="Habilidades do personagem"
        entries={regularAbilityActions}
        onSelect={open}
        emptyMessage={`Nenhuma habilidade configurada como ${filterLabel(filter).toLocaleLowerCase("pt-BR")}.`}
      />
      {sessionPreparedDiagnostics.length > 0 ? (
        <details className="mt-2 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-textMuted">
          <summary className="cursor-pointer">Por que minhas técnicas preparadas não aparecem?</summary>
          <div className="mt-2 space-y-1">
            {sessionPreparedDiagnostics.map(item => (
              <div key={item.id}>
                <strong className="text-textH">{item.name}</strong>
                {" · "}{item.system}{" · "}{item.reason}
              </div>
            ))}
          </div>
        </details>
      ) : null}
      <ActionGroup favoriteIds={favorites.ids} onToggleFavorite={favorites.toggle}
        title="Passivas"
        entries={passiveAbilities}
        onSelect={open}
        emptyMessage="Nenhuma habilidade passiva cadastrada."
      />

      {selected ? (
        <Modal
          title={selected.name}
          onClose={() => {
            setAbilityResourceEntry(null)
            setSelected(null)
          }}
          className="max-w-lg"
        >
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2 text-[10px] font-semibold uppercase tracking-wide text-textMuted">
              <span>{filterLabel(selected.filter)}</span>
              {selected.source ? <span>• {selected.source}</span> : null}
              {selected.ability && (selected.ability.kind ?? "active") === "passive" ? (
                <span>
                  • {abilityRequiresActivation(selected.ability)
                    ? isAbilityBenefitsActive(selected.ability)
                      ? "Ativa"
                      : "Inativa"
                    : "Sempre ativa"}
                </span>
              ) : null}
              {selected.usageMaximum !== undefined ? (
                <span>• {selected.usageRemaining ?? 0}/{selected.usageMaximum} usos</span>
              ) : null}
              {selected.metamagicCost !== undefined ? (
                <span>• {sorceryPoints.current}/{sorceryPoints.max} pontos de feitiçaria</span>
              ) : null}
              {selected.customAbilitySource || selected.customSystemActionSource ? (
                <span>• Sistema personalizado</span>
              ) : null}
              {selectedCustomAbilityCosts.map((cost) => (
                <span key={cost.key}>
                  • Custo: {formatCustomAbilityCost(cost)}
                </span>
              ))}
            </div>
            <p className="whitespace-pre-wrap text-sm leading-6 text-text">{selected.description}</p>
            {selected.customAbilitySource || selected.customSystemActionSource ? <ActionRollFeedback results={rollFeedback} /> : null}
            {selected.activationLevelBase !== undefined ? (
              <AbilityActivationLevelField
                label={selected.activationLevelLabel?.trim() || "Nível de uso"}
                min={selected.activationLevelBase}
                max={selected.activationLevelMaximum}
                value={customActivationLevel}
                onChange={value => setCustomActivationLevel(clampActivationLevel(
                  value, selected.activationLevelBase!, selected.activationLevelMaximum,
                ))}
              />
            ) : null}
            {selected.customAbilityRoll
              && isManualCustomRoll(
                selected.customAbilityRoll,
                physicalDiceMode,
              ) ? (
              <ManualActionRollFields
                primary={customRollRequiresManualPrimary(selected.customAbilityRoll)
                  ? {
                      label: selected.customAbilityRoll.label?.trim() || customRollPrimaryLabel(selected.customAbilityRoll),
                      instructions: customRollPrimaryInstruction(selected.customAbilityRoll, physicalDiceMode),
                      value: manualRollValue,
                    }
                  : undefined}
                damages={(selected.customAbilityRoll.damage ?? []).map((damage, index) => ({
                  id: damage.id,
                  label: damage.label?.trim() || damage.damageType?.trim() || `Dano ${index + 1}`,
                  dice: damage.dice,
                  critical: damage.critical,
                }))}
                attack={(selected.customAbilityRoll.kind ?? "generic") === "attack"}
                physicalDice={physicalDiceMode}
                values={manualDamageValues}
                onPrimaryChange={setManualRollValue}
                onDamageChange={(index, value) => setManualDamageValues(current => {
                  const next = [...current]
                  next[index] = value
                  return next
                })}
              />
            ) : selected.customAbilityRoll?.mode === "automatic"
                && digitalDiceEnabled ? (
              <div className="rounded-xl border border-accentBorder bg-accentBg/30 p-3 text-xs leading-5 text-textMuted">
                <span className="font-semibold text-textH">
                  {customRollAutomaticSummary(
                    selected.customAbilityRoll,
                  )}
                </span>
                <div>
                  O servidor resolve esta rolagem ao confirmar o uso.
                </div>
              </div>
            ) : null}
            {selected.metamagicCost === "spell-level" ? (
              <label className="grid gap-1 rounded-xl border border-border bg-bg-subtle p-3">
                <span className="text-xs font-semibold text-textH">Pontos a gastar</span>
                <span className="text-[11px] leading-4 text-textMuted">
                  Informe o custo desta aplicação. Para Feitiço Duplicado, use o nível da magia; truques custam 1.
                </span>
                <Input
                  type="number"
                  min={1}
                  max={Math.max(1, sorceryPoints.current)}
                  value={variableMetamagicCost}
                  onChange={(event) => setVariableMetamagicCost(Math.max(1, Math.trunc(Number(event.target.value) || 1)))}
                />
              </label>
            ) : null}
            {error || selectedCustomAbilityCostError ? (
              <div className="rounded-lg border border-danger bg-dangerBg px-3 py-2 text-xs text-danger">
                {error || selectedCustomAbilityCostError}
              </div>
            ) : null}

            <div className="flex justify-end border-t border-border pt-3">
              <Button variant="secondary" onClick={() => announce(selected)}>
                Mostrar
              </Button>
            </div>
            {selected.metamagicCost !== undefined ? (
              <div className="flex justify-end border-t border-border pt-3">
                <Button
                  variant="primary"
                  disabled={
                    sorceryPoints.current <
                    (selected.metamagicCost === "spell-level"
                      ? Math.max(1, variableMetamagicCost)
                      : selected.metamagicCost)
                  }
                  onClick={() => useMetamagic(selected)}
                >
                  Usar
                </Button>
              </div>
            ) : selected.customSystemActionSource ? (
              <div className="flex justify-end border-t border-border pt-3">
                <Button
                  variant="primary"
                  disabled={
                    !areCustomRollInputsReady(
                      selected.customAbilityRoll,
                      physicalDiceMode,
                      manualRollValue,
                      manualDamageValues,
                    )
                  }
                  onClick={() => useCustomSystemAction(selected)}
                >Usar</Button>
              </div>
            ) : selected.customAbilitySource ? (
              <div className="flex justify-end border-t border-border pt-3">
                <Button
                  variant="primary"
                  disabled={
                    Boolean(selectedCustomAbilityCostError)
                    || !areCustomRollInputsReady(
                      selected.customAbilityRoll,
                      physicalDiceMode,
                      manualRollValue,
                      manualDamageValues,
                    )
                  }
                  onClick={() => useCustomAbility(selected)}
                >
                  Usar
                </Button>
              </div>
            ) : selected.ability && abilityRequiresActivation(selected.ability) ? (
              <div className="grid gap-2 border-t border-border pt-3">
                {isAbilityBenefitsActive(selected.ability)
                  && !selected.ability.allowOptionSwitching
                  && !selected.ability.allowMultipleWeaponActivations ? (
                  <div className="flex justify-end">
                    <Button variant="ghost" onClick={() => changeAbilityState(selected, "deactivate")}>Encerrar efeito</Button>
                  </div>
                ) : abilityNeedsActivationDialog(selected.ability, physicalDiceMode) ? (
                  <div className="flex justify-end">
                    <Button variant="primary" onClick={() => setAbilityResourceEntry(selected)}>
                      Configurar e usar
                    </Button>
                  </div>
                ) : (
                  <div className="flex justify-end">
                    <Button variant="primary" onClick={() => changeAbilityState(selected, "use")}>
                      {(selected.ability.kind ?? "active") === "active" ? "Usar" : "Acionar"}
                    </Button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {abilityResourceEntry?.ability ? (
        <AbilityResourceActivationModal
          key={abilityResourceEntry.id}
          ability={abilityResourceEntry.ability}
          character={character}
          forceManualRolls={physicalDiceMode}
          onClose={() => setAbilityResourceEntry(null)}
          onConfirm={(optionId, resourceSelection, bonusRollValues, weaponId, targetRefs, pointLabel) =>
            changeAbilityState(abilityResourceEntry, "use", optionId, resourceSelection, bonusRollValues, weaponId, targetRefs, pointLabel)
          }
        />
      ) : null}
    </section>
  )
}

function getStandardActions(
  character: CharacterTemplate,
  filter: ActionFilter,
  definitions: CustomSystemDefinition[],
): ActionEntry[] {
  const states = (character.get("sheet").customSystems ?? []) as CharacterCustomSystemState[]
  const overrides = states
    .filter((state) => state.enabled !== false)
    .flatMap((state) => {
      const definition = definitions.find((entry) => entry.id === state.systemId)
      return definition?.standardActionOverrides ?? []
    })
    .filter((override) => override.enabled !== false)

  return STANDARD_ACTIONS.map((entry) => {
    const applicable = overrides.filter((override) => override.actionId === entry.id)
    return applicable.reduce<ActionEntry>((current, override) => ({
      ...current,
      filter: normalizeActionKind(override.actionKind) ?? current.filter,
      description: override.description?.trim() || current.description,
    }), entry)
  }).filter((entry) => entry.filter === filter)
}

function getCustomSystemActions(
  character: CharacterTemplate,
  filter: ActionFilter,
  definitions: CustomSystemDefinition[],
): ActionEntry[] {
  const states = (character.get("sheet").customSystems ?? []) as CharacterCustomSystemState[]
  const entries: ActionEntry[] = []

  for (const state of states) {
    if (state.enabled === false) continue
    const definition = definitions.find((item) => item.id === state.systemId)
    if (!definition || definition.hiddenFromSheet) continue

    for (const action of definition.actions ?? []) {
      if (action.enabled === false) continue
      if (normalizeActionKind(action.actionKind) !== filter) continue

      entries.push({
        id: `custom-system-action:${definition.id}:${action.id}`,
        name: action.name || "Ação sem nome",
        description: action.description?.trim() || "Esta ação não possui uma descrição cadastrada.",
        filter,
        source: definition.name,
        customAbilityRoll: action.roll,
        resourceSummary: customActionResourceSummary(character, definitions, action.resourceChanges),
        activationLevelBase: action.level
          ? Math.max(1, Math.floor(action.level.baseLevel))
          : undefined,
        activationLevelMaximum:
          action.level?.maximumLevel === undefined
            ? undefined
            : Math.max(
                Math.max(1, Math.floor(action.level.baseLevel)),
                Math.floor(action.level.maximumLevel),
              ),
        activationLevelLabel: action.level?.label,
        customSystemActionSource: {
          systemId: definition.id,
          actionId: action.id,
        },
      })
    }
  }

  return entries.sort((left, right) => left.name.localeCompare(right.name, "pt-BR"))
}

/** Display the current balance of resources actually referenced by a custom action. */
function customActionResourceSummary(
  character: CharacterTemplate,
  definitions: CustomSystemDefinition[],
  changes?: CustomAbilityResourceChangeDefinition[],
): string | undefined {
  const states = (character.get("sheet").customSystems ?? []) as CharacterCustomSystemState[]
  return describeCustomResourceChanges(changes, systemId => ({
    definition: definitions.find(entry => entry.id === systemId),
    state: states.find(entry => entry.systemId === systemId),
  }))
}

function customActionResourceSummaryFromState(
  definition: CustomSystemDefinition,
  state: CharacterCustomSystemState,
  changes?: CustomAbilityResourceChangeDefinition[],
): string | undefined {
  return describeCustomResourceChanges(changes, systemId =>
    systemId === definition.id ? { definition, state } : undefined)
}

function describeCustomResourceChanges(
  changes: CustomAbilityResourceChangeDefinition[] | undefined,
  lookup: (systemId: string) => { definition?: CustomSystemDefinition; state?: CharacterCustomSystemState } | undefined,
): string | undefined {
  const labels = new Set<string>()
  for (const change of changes ?? []) {
    if (change.target.source !== "customSystem") continue
    const target = lookup(change.target.systemId)
    const resource = target?.definition?.resources.find(entry => entry.id === change.target.resourceId)
    const value = target?.state?.resources[change.target.resourceId]
    if (!resource || !value) continue
    const maximum = value.maximum ?? resource.maximum
    const balance = maximum === undefined ? String(value.current) : `${value.current}/${maximum}`
    labels.add(`${resource.name}: ${balance}`)
  }
  return [...labels].join(" · ") || undefined
}

function getAbilityActions(
  character: CharacterTemplate,
  filter: ActionFilter,
): ActionEntry[] {
  const channelDivinity = getChannelDivinityPool(character)
  const ki = getKiPool(character)
  const raceAbilities = (character.get("sheet").race.naturalAbilities ?? []).map((ability) => ({
    ability,
    sourceLabel: "Raça",
    source: { type: "race", abilityId: ability.id } as AbilitySource,
  }))
  const characterAbilities = (character.getCharacterAbilities() ?? []).map((ability) => {
    if ("source" in ability && ability.source === "equipment") {
      return {
        ability,
        sourceLabel: `Equipamento: ${ability.sourceItemName}`,
        source: {
          type: "equipment",
          itemId: ability.sourceItemId,
          abilityId: ability.originalAbilityId,
        } as AbilitySource,
      }
    }
    return {
      ability,
      sourceLabel:
        ability.category === "channelDivinity"
          ? "Canalizar Divindade"
          : ability.category === "martialArts"
            ? "Artes marciais"
            : ability.category === "feat"
              ? "Talento"
              : "Habilidade",
      source: { type: "character", abilityId: ability.id } as AbilitySource,
    }
  })

  const nativeEntries: ActionEntry[] = [...characterAbilities, ...raceAbilities]
    .filter(({ ability }) =>
      meetsUnlockRequirements(character, ability.unlockRequirements) &&
      (ability.kind ?? "active") === "active" &&
      normalizeActionKind(ability.actionKind) === filter,
    )
    .map(({ ability, sourceLabel, source }) => {
      const usesChannelDivinity = source.type === "character" && ability.category === "channelDivinity"
      const usesKi = source.type === "character" && ability.category === "martialArts"
      return {
        id: `ability:${source.type}:${ability.id}`,
        name: ability.name || "Habilidade sem nome",
        description: ability.description?.trim() || "Esta habilidade não possui uma descrição cadastrada.",
        filter,
        source: sourceLabel,
        ability,
        abilitySource: source,
        usageMaximum: usesChannelDivinity
          ? channelDivinity?.max
          : usesKi
            ? ki?.max
            : ability.usage
              ? getAbilityUsageMax(character, getSharedAbilityUsage(character, ability)!)
              : undefined,
        usageRemaining: usesChannelDivinity
          ? channelDivinity?.current
          : usesKi
            ? ki?.current
            : ability.usage
              ? Math.max(0, getAbilityUsageMax(character, getSharedAbilityUsage(character, ability)!) - getSharedAbilityUsage(character, ability)!.used)
              : undefined,
      }
    })

  return nativeEntries
    .sort((left, right) => left.name.localeCompare(right.name, "pt-BR"))
}

function getCustomAbilityActions(
  character: CharacterTemplate,
  filter: ActionFilter,
  definitions: CustomSystemDefinition[],
): ActionEntry[] {
  const states = (character.get("sheet").customSystems ?? []) as CharacterCustomSystemState[]
  const entries: ActionEntry[] = []

  for (const state of states) {
    if (state.enabled === false) continue
    const definition = definitions.find((item) => item.id === state.systemId)
    if (!definition || definition.hiddenFromSheet) continue

    for (const ability of state.abilities ?? []) {
      const entry = customAbilityEntry(definition, state, ability, filter)
      if (entry) entries.push(entry)
    }
  }

  return entries
}

function customAbilityEntry(
  definition: CustomSystemDefinition,
  state: CharacterCustomSystemState,
  ability: CustomAbilityInstance,
  filter: ActionFilter,
): ActionEntry | undefined {
  if (ability.enabled === false) return undefined
  const type = definition.abilityTypes.find((item) => item.id === ability.abilityTypeId)
  if (!type) return undefined

  const activation = getEffectiveCustomAbilityActivation(type, ability)
  if (normalizeActionKind(activation.actionKind) !== filter) return undefined

  const preset = type.predefinedAbilities?.find(
    (item) => item.id === ability.predefinedAbilityId,
  )
  const effectiveType = preset?.acquisition
    ? {
        ...type,
        acquisition: { ...type.acquisition, ...preset.acquisition },
      }
    : type
  const availability = getCustomAbilityAvailability(effectiveType, ability, state)
  if (!availability.canUse) return undefined

  const title = displayValue(ability.values[type.display.titleFieldId]) || type.name
  const description = type.display.descriptionFieldId
    ? displayValue(ability.values[type.display.descriptionFieldId])
    : preset?.description ?? type.description

  const scalableCosts = (activation.resourceChanges ?? []).filter(
    (change) =>
      change.operation === "spend"
      && (change.upcastAmountPerLevel ?? 0) > 0,
  )
  const legacyBase =
    scalableCosts.length > 0
      ? Math.min(
          ...scalableCosts.map((change) =>
            Math.max(1, Math.floor(change.upcastBaseLevel ?? 1)),
          ),
        )
      : undefined
  const activationLevelBase = activation.level
    ? Math.max(1, Math.floor(activation.level.baseLevel))
    : legacyBase
  const activationLevelMaximum =
    activation.level?.maximumLevel === undefined
      ? undefined
      : Math.max(
          Math.max(1, Math.floor(activation.level.baseLevel)),
          Math.floor(activation.level.maximumLevel),
        )

  return {
    id: `custom-ability:${definition.id}:${ability.id}`,
    name: title,
    description: description?.trim() || "Esta habilidade não possui uma descrição cadastrada.",
    filter,
    source: `${definition.name} · ${type.name}`,
    customAbilitySource: {
      systemId: definition.id,
      abilityId: ability.id,
      canUse: true,
    },
    customAbilityRoll: activation.roll,
    resourceSummary: customActionResourceSummaryFromState(definition, state, activation.resourceChanges),
    activationLevelBase,
    activationLevelMaximum,
    activationLevelLabel: activation.level?.label,
  }
}

function resolveCustomAbilityCosts(
  character: CharacterTemplate,
  definitions: CustomSystemDefinition[],
  source: CustomAbilitySource,
  rollValue?: number,
  activationLevel?: number,
): CustomAbilityCostPreview[] {
  const states = (character.get("sheet").customSystems ?? []) as CharacterCustomSystemState[]
  const state = states.find((entry) => entry.systemId === source.systemId)
  const definition = definitions.find((entry) => entry.id === source.systemId)
  const ability = state?.abilities.find((entry) => entry.id === source.abilityId)
  const type = ability && definition?.abilityTypes.find(
    (entry) => entry.id === ability.abilityTypeId,
  )
  if (!state || !definition || !ability || !type) return []

  const activation = getEffectiveCustomAbilityActivation(type, ability)
  return (activation.resourceChanges ?? [])
    .filter((change) => change.operation === "spend")
    .map((change) => {
      const amount = resolveCustomAbilityCostAmount(
        change,
        definition,
        state,
        type,
        ability,
        character,
        rollValue,
        activationLevel,
        activation.level?.baseLevel ?? 1,
      )

      if (change.target.source === "native") {
        const current = nativeResourcePreviewValue(character, change.target.resource)
        const sufficient = amount === undefined
          ? undefined
          : change.target.resource === "hitPoints" || current >= amount
        return {
          key: change.id,
          name: nativeResourcePreviewName(change.target.resource),
          amount,
          current,
          sufficient,
        }
      }

      const targetState = states.find(
        (entry) => entry.systemId === change.target.systemId,
      )
      const targetDefinition = definitions.find(
        (entry) => entry.id === change.target.systemId,
      )
      const resource = targetDefinition?.resources.find(
        (entry) => entry.id === change.target.resourceId,
      )
      const resourceState = targetState?.resources[change.target.resourceId]
      if (!resource || !resourceState) {
        return {
          key: change.id,
          name: resource?.name || "Recurso indisponível",
          amount,
          sufficient: false,
          unavailable: true,
        }
      }

      const minimum = resource.minimum ?? 0
      return {
        key: change.id,
        name: resource.name,
        amount,
        current: resourceState.current,
        sufficient: amount === undefined
          ? undefined
          : resourceState.current - amount >= minimum,
      }
    })
}

function resolveCustomAbilityCostAmount(
  change: NonNullable<ReturnType<typeof getEffectiveCustomAbilityActivation>["resourceChanges"]>[number],
  definition: CustomSystemDefinition,
  state: CharacterCustomSystemState,
  type: NonNullable<CustomSystemDefinition["abilityTypes"]>[number],
  ability: CustomAbilityInstance,
  character: CharacterTemplate,
  rollValue?: number,
  activationLevel?: number,
  activationBaseLevel = 1,
): number | undefined {
  const applyUpcast = (baseAmount: number) => {
    if (change.operation !== "spend") return baseAmount
    const perLevel = Math.max(0, change.upcastAmountPerLevel ?? 0)
    if (perLevel <= 0) return baseAmount
    const baseLevel = Math.max(
      1,
      Math.floor(change.upcastBaseLevel ?? activationBaseLevel),
    )
    const resolvedLevel = Math.max(
      baseLevel,
      Math.floor(activationLevel ?? baseLevel),
    )
    return baseAmount + (resolvedLevel - baseLevel) * perLevel
  }

  if (!change.formula?.trim()) {
    return applyUpcast(Math.max(0, change.amount ?? 0))
  }

  let formula = change.formula
  if (formula.includes("roll.value")) {
    if (rollValue === undefined) return undefined
    formula = formula.replace(
      /(^|[^A-Za-z0-9_.-])roll\.value(?=$|[^A-Za-z0-9_.-])/g,
      (_match, prefix: string) => `${prefix}(${rollValue})`,
    )
  }

  const result = evaluateCustomFormula(
    formula,
    definition,
    state,
    character,
    { type, values: ability.values },
    {
      level: activationLevel ?? activationBaseLevel,
      baseLevel: activationBaseLevel,
      scope: "ability",
    },
  )
  if (!result.ok || typeof result.value !== "number" || !Number.isFinite(result.value)) {
    return undefined
  }
  return applyUpcast(Math.max(0, result.value))
}

function customAbilityCostError(costs: CustomAbilityCostPreview[]): string {
  const unavailable = costs.find((cost) => cost.unavailable)
  if (unavailable) return `O recurso “${unavailable.name}” não está disponível.`
  const insufficient = costs.find((cost) => cost.sufficient === false)
  return insufficient ? `Não há ${insufficient.name} suficiente.` : ""
}

function formatCustomAbilityCost(cost: CustomAbilityCostPreview): string {
  if (cost.amount === undefined) return `variável de ${cost.name}`
  return `${formatResourceAmount(cost.amount)} ${cost.name}`
}

function formatResourceAmount(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : value.toLocaleString("pt-BR", { maximumFractionDigits: 2 })
}

function nativeResourcePreviewName(
  resource: "hitPoints" | "temporaryHitPoints" | "inspiration" | "exhaustion",
): string {
  if (resource === "hitPoints") return "Pontos de Vida"
  if (resource === "temporaryHitPoints") return "Pontos de Vida temporários"
  if (resource === "inspiration") return "Inspiração"
  return "Exaustão"
}

function nativeResourcePreviewValue(
  character: CharacterTemplate,
  resource: "hitPoints" | "temporaryHitPoints" | "inspiration" | "exhaustion",
): number {
  if (resource === "hitPoints") return character.get("sheet").HP.current
  if (resource === "temporaryHitPoints") return character.get("sheet").HP.temporary ?? 0
  if (resource === "inspiration") return character.get("sheet").stats.inspiration ? 1 : 0
  return character.get("sheet").stats.exhaustion ?? 0
}

function getPassiveAbilities(character: CharacterTemplate): ActionEntry[] {
  const raceAbilities = (character.get("sheet").race.naturalAbilities ?? []).map((ability) => ({
    ability,
    sourceLabel: "Raça",
    source: { type: "race", abilityId: ability.id } as AbilitySource,
  }))
  const characterAbilities = (character.getCharacterAbilities() ?? []).map((ability) => {
    if ("source" in ability && ability.source === "equipment") {
      return {
        ability,
        sourceLabel: `Equipamento: ${ability.sourceItemName}`,
        source: {
          type: "equipment",
          itemId: ability.sourceItemId,
          abilityId: ability.originalAbilityId,
        } as AbilitySource,
      }
    }
    return {
      ability,
      sourceLabel:
        ability.category === "martialArts"
          ? "Artes marciais"
          : ability.category === "feat"
            ? "Talento"
            : "Habilidade",
      source: { type: "character", abilityId: ability.id } as AbilitySource,
    }
  })

  return [...characterAbilities, ...raceAbilities]
    .filter(({ ability }) =>
      meetsUnlockRequirements(character, ability.unlockRequirements) &&
      (ability.kind ?? "active") === "passive",
    )
    .map(({ ability, sourceLabel, source }) => ({
      id: `passive:${source.type}:${ability.id}`,
      name: ability.name || "Habilidade sem nome",
      description: ability.description?.trim() || "Esta habilidade não possui uma descrição cadastrada.",
      filter: "passive" as const,
      source: sourceLabel,
      ability,
      abilitySource: source,
    }))
    .sort((left, right) => left.name.localeCompare(right.name, "pt-BR"))
}

function isManualCustomRoll(
  roll: CustomAbilityRollDefinition | undefined,
  physicalDiceMode: boolean,
): boolean {
  return Boolean(
    roll
    && (roll.mode === "manual" || physicalDiceMode),
  )
}

function readCustomRollInputs(
  roll: CustomAbilityRollDefinition | undefined,
  manual: boolean,
  primaryInput: string,
  damageInputs: string[],
):
  | {
      ok: true
      rollValue?: number
      damageValues?: number[]
    }
  | { ok: false; error: string } {
  if (!roll || !manual) return { ok: true }

  let rollValue: number | undefined
  if (customRollRequiresManualPrimary(roll)) {
    if (!isFiniteInput(primaryInput)) {
      return {
        ok: false,
        error: "Informe um resultado numérico válido para a rolagem principal.",
      }
    }
    rollValue = Number(primaryInput)
  }

  const damageCount = customRollManualDamageCount(roll)
  let damageValues: number[] | undefined
  if (damageCount > 0) {
    const values = damageInputs.slice(0, damageCount)
    if (
      values.length < damageCount
      || values.some((value) => !isFiniteInput(value))
    ) {
      return {
        ok: false,
        error: `Informe os ${damageCount} resultado(s) de dano antes de usar.`,
      }
    }
    damageValues = values.map(Number)
  }

  return { ok: true, rollValue, damageValues }
}

function areCustomRollInputsReady(
  roll: CustomAbilityRollDefinition | undefined,
  physicalDiceMode: boolean,
  primaryInput: string,
  damageInputs: string[],
): boolean {
  if (!roll || !isManualCustomRoll(roll, physicalDiceMode)) {
    return true
  }
  return readCustomRollInputs(
    roll,
    true,
    primaryInput,
    damageInputs,
  ).ok
}

function customRollFeedback(
  roll: CustomAbilityRollResolution,
  fallbackLabel: string,
): Array<{
  label: string
  dice?: string
  diceValue: number
  formulaBonus?: number
  total: number
}> {
  const feedback: Array<{
    label: string
    dice?: string
    diceValue: number
    formulaBonus?: number
    total: number
  }> = []

  if (
    roll.kind === "attack"
    || roll.kind === "abilityCheck"
    || roll.kind === "savingThrow"
    || roll.kind === "generic"
  ) {
    feedback.push({
      label:
        roll.kind === "attack"
          ? "Ataque"
          : roll.kind === "abilityCheck"
            ? "Teste"
            : roll.kind === "savingThrow"
              ? "Resistência"
              : fallbackLabel,
      dice: roll.dice,
      diceValue: roll.natural ?? roll.value,
      formulaBonus: roll.modifier ?? (
        (roll.total ?? roll.value) - roll.value
      ),
      total: roll.total ?? roll.value,
    })
  } else if (roll.kind === "targetSave") {
    feedback.push({
      label: `CD ${roll.saveAttribute?.toUpperCase() ?? ""}`.trim(),
      diceValue: roll.dc ?? roll.value,
      total: roll.dc ?? roll.value,
    })
  }

  for (const damage of roll.damages ?? []) {
    feedback.push({
      label:
        damage.label?.trim()
        || damage.damageType?.trim()
        || "Dano",
      dice: damage.dice,
      diceValue: damage.value,
      formulaBonus: damage.modifier,
      total: damage.total,
    })
  }

  return feedback
}

function customRollPrimaryLabel(
  roll: CustomAbilityRollDefinition,
): string {
  switch (roll.kind ?? "generic") {
    case "attack":
      return "Resultado do d20 do ataque"
    case "abilityCheck":
      return "Resultado do d20 do teste"
    case "savingThrow":
      return "Resultado do d20 da resistência"
    default:
      return "Resultado da rolagem"
  }
}

function customRollPrimaryInstruction(
  roll: CustomAbilityRollDefinition,
  physicalDiceMode: boolean,
): string {
  const physical = physicalDiceMode
    ? " com seus dados físicos"
    : ""
  const kind = roll.kind ?? "generic"

  if (
    kind === "attack"
    || kind === "abilityCheck"
    || kind === "savingThrow"
  ) {
    const mode =
      roll.d20Mode === "advantage"
        ? " com vantagem"
        : roll.d20Mode === "disadvantage"
          ? " com desvantagem"
          : ""
    return `Role 1d20${mode}${physical} e informe o valor mantido. O sistema soma os modificadores configurados.`
  }

  return roll.dice?.trim()
    ? `Role ${roll.dice}${physical} e informe o resultado.`
    : "Informe o resultado obtido."
}

function customRollAutomaticSummary(
  roll: CustomAbilityRollDefinition,
): string {
  const kind = roll.kind ?? "generic"
  const damageCount = roll.damage?.length ?? 0
  const base =
    kind === "attack"
      ? "Ataque automático"
      : kind === "abilityCheck"
        ? "Teste automático"
        : kind === "savingThrow"
          ? "Resistência automática"
          : kind === "targetSave"
            ? "CD de resistência do alvo"
            : kind === "damage"
              ? "Dano automático"
              : "Rolagem automática"
  return damageCount > 0
    ? `${base} · ${damageCount} componente(s) de dano`
    : base
}

function resolveEntryActivationLevel(
  entry: ActionEntry,
  requested: number,
): number | undefined {
  if (entry.activationLevelBase === undefined) return undefined
  const level = clampActivationLevel(
    requested,
    entry.activationLevelBase,
    entry.activationLevelMaximum,
  )
  if (!Number.isInteger(level)) {
    throw new Error("O nível de uso precisa ser um número inteiro.")
  }
  return level
}

function clampActivationLevel(
  value: number,
  base: number,
  maximum?: number,
): number {
  const normalizedBase = Math.max(1, Math.floor(base))
  const finite = Number.isFinite(value) ? Math.floor(value) : normalizedBase
  const atLeastBase = Math.max(normalizedBase, finite)
  return maximum === undefined
    ? atLeastBase
    : Math.min(Math.max(normalizedBase, Math.floor(maximum)), atLeastBase)
}

function formatMetamagicCost(cost: number | "spell-level"): string {
  if (cost === "spell-level") return "pontos iguais ao nível da magia (truque = 1)"
  return `${cost} ponto${cost === 1 ? "" : "s"} de feitiçaria`
}

function formatMetamagicTiming(timing: string): string {
  if (timing === "on-cast") return "ao conjurar"
  if (timing === "on-damage-roll") return "ao rolar dano"
  if (timing === "on-miss") return "ao errar"
  return timing
}

function normalizeActionKind(actionKind: AbilityActionKind | undefined): ActionFilter | undefined {
  if (actionKind === "action") return "action"
  if (actionKind === "bonusAction") return "bonusAction"
  if (actionKind === "reaction") return "reaction"
  if (actionKind === "free" || (actionKind as string | undefined) === "freeAction") return "free"
  return undefined
}

function filterLabel(filter: ActionFilter): string {
  if (filter === "passive") return "Passiva"
  return FILTER_OPTIONS.find((option) => option.value === filter)?.label ?? filter
}

function displayValue(value: unknown): string {
  if (typeof value === "string") return value.trim()
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

function isFiniteInput(value: string): boolean {
  if (!value.trim()) return false
  return Number.isFinite(Number(value))
}
