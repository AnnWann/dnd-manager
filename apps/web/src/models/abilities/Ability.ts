import type { EntityAppearance } from "../EntityAppearance"
import type { BonusCollection } from "../bonuses/Bonus"
import type { DamageType } from "../combat/Damage"
import type { AbilityRollDefinition } from "./AbilityRoll"
import type { CharacterAcquisitionMetadata } from "../characters/CharacterAcquisition"
import type {
  CharacterConditionDuration,
  CharacterConditionGrant,
} from "../characters/CharacterCondition"
import type { SpellGrant } from "../magic/spells/SpellGrant"
import type { Attribute } from "../sheet/Attribute"
import type { Proficiency } from "../sheet/Proficiency"

/** Self-inflicted, unpreventable hit-point cost paid when activating an ability. */
/** Optional automated targets. "none" leaves existing manual resolution unchanged. */
export type AbilityTargeting = {
  mode: "none" | "self" | "targets" | "point"
  /** Maximum separate creatures affected in a single use. */
  maxTargets?: number
  /** Informational area radius; selection is explicit, not inferred from an unstored battle map. */
  radiusFeet?: number
}

export interface AbilitySelfDamageCost {
  /** Dice notation, e.g. 1d6 (the blood hunter's hemocraft die at level 5). */
  dice: string
  damageType: DamageType
  /** Ignore damage affinities (resistance, immunity, vulnerability). Defaults to true for legacy costs. */
  ignoreResistance?: boolean
}

export type AbilityActivationOption = {
  id: string
  /** Rótulo exibido no modal de escolha. */
  name: string
  /** Texto curto exibido antes da escolha. */
  description?: string
  /** Bonus effects specific to this activation option. */
  bonuses?: BonusCollection
  /** Legacy self-damage only when this option is selected (migrated on edit). */
  selfDamageOnUse?: AbilitySelfDamageCost
  /** Por quanto tempo as mini-habilidades escolhidas permanecem disponíveis. */
  duration?: CharacterConditionDuration
  /**
   * Mini-habilidades completas concedidas quando esta opção é escolhida.
   * Cada uma mantém seu próprio tipo, ação, gatilho, duração de efeito,
   * contador, bônus, proficiências, magias e condição ao usar.
   */
  abilities?: Ability[]
  /** Formato de uma única mini-habilidade; mantido para compatibilidade. */
  ability?: Ability
  /** Formato legado das primeiras opções; mantido para migração transparente. */
  condition?: CharacterConditionGrant
}

export type AbilityResourceCostKind =
  | "spellSlot"
  | "pactSlot"
  | "ki"
  | "sorceryPoints"
  | "channelDivinity"
  | "customSpellSlot"
  | "customSystem"

export type AbilityResourceCostGroupMode = "all" | "oneOf"

export interface AbilityResourceUpcastDefinition {
  enabled: boolean
  /** Nível de referência da habilidade antes de escalar. */
  baseLevel: number
  /** Limite opcional do nível escolhido na ativação. */
  maximumLevel?: number
}

export interface AbilityResourceCostDefinition {
  id: string
  kind: AbilityResourceCostKind
  /** Quantidade base consumida. Espaços normalmente usam 1. */
  amount: number
  /** Nível do espaço na ativação base. */
  slotLevel?: number
  /** Quantidade adicional consumida por nível de upcast. */
  amountPerLevel?: number
  /** Referência para pools de espaços de uma classe customizada. */
  poolId?: string
  poolName?: string
  /** Referência para recursos de Custom Systems. */
  systemId?: string
  resourceId?: string
  systemName?: string
  resourceName?: string
}

export interface AbilityResourceCostGroup {
  id: string
  /** all = E; oneOf = OU. Todos os grupos, por sua vez, são cumulativos (E). */
  mode: AbilityResourceCostGroupMode
  costs: AbilityResourceCostDefinition[]
}

export type AbilityManualInput = { id: string; label: string; min?: number; max?: number; defaultValue?: number }

export interface AbilityResourceSelection {
  /** External numeric values entered for this activation; no resource is consumed. */
  inputValues?: Record<string, number>
  /** Selected type for riders with configured damageTypeChoices. */
  damageType?: DamageType
  /** Atributo escolhido ao ativar uma alteração temporária de ataques de arma. */
  weaponAttribute?: Attribute
  /** Nível escolhido quando a habilidade permite upcast/escalonamento. */
  activationLevel?: number
  /** Em grupos OU, mapeia groupId para o costId escolhido. */
  alternatives?: Record<string, string>
}

export interface Ability {
  appearance?: EntityAppearance
  id: string
  name: string
  description?: string
  manualInputs?: AbilityManualInput[]
  usage?: Usage
  /** Custos externos consumidos atomicamente ao ativar a habilidade. */
  resourceCosts?: AbilityResourceCostGroup[]
  /** Unpreventable self-damage rolled on activation; bypasses resistance and temporary HP. */
  selfDamageOnUse?: AbilitySelfDamageCost
  /** Permite escolher um nível maior no momento do uso. */
  resourceUpcast?: AbilityResourceUpcastDefinition
  kind?: AbilityKind
  category?: AbilityCategory
  actionKind?: AbilityActionKind
  effectDuration?: AbilityEffectDuration
  /** Texto livre exibido na condição criada por efeitos duradouros. */
  effectDurationText?: string
  /** Define se os benefícios somem ao término ou permanecem na ficha. */
  effectPersistence?: AbilityEffectPersistence
  trigger?: Trigger
  /** Requirements for the entire ability and all of its effects. */
  unlockRequirements?: import('../magic/spells/grantedSpellUnlocks').UnlockRequirements
  grantedSpells?: SpellGrant[]
  grantedProficiencies?: Proficiency[]
  bonuses?: BonusCollection
  /** Opt-in automatic HP application; unset abilities remain unchanged. */
  targeting?: AbilityTargeting
  /** Configuração autoritativa do ataque, teste ou dano ao usar a habilidade. */
  roll?: AbilityRollDefinition
  /** Condição adicional aplicada ao personagem quando a habilidade é usada. */
  conditionOnUse?: CharacterConditionGrant
  /** Alternativas apresentadas ao jogador antes de concluir a ativação. */
  activationOptions?: AbilityActivationOption[]
  /** Each activation can apply the same option to a different weapon without removing earlier infusions. */
  allowMultipleWeaponActivations?: boolean
  /** An active option can be replaced without ending the ongoing ability. */
  allowOptionSwitching?: boolean
  /** Estado persistido dos benefícios de habilidades que precisam ser acionadas. */
  benefitsActive?: boolean
  /** Campo legado; novos cálculos usam benefitsActive. */
  modifiersActive?: boolean
  /** Metadados presentes nas habilidades projetadas por outras fontes. */
  source?: "equipment" | "race" | "condition" | string
  sourceItemId?: string
  sourceItemName?: string
  sourceConditionId?: string
  sourceConditionName?: string
  originalAbilityId?: string
  /** Audit trail describing when and why the character obtained this ability. */
  acquisition?: CharacterAcquisitionMetadata
}

export interface Usage {
  max: number
  /** Fórmula opcional; quando válida, substitui max nos cálculos. */
  maxFormula?: string
  used: number
  reset: AbilityUsageResetKind
  /** Habilidades com o mesmo id compartilham o mesmo contador de usos. */
  sharedResourceId?: string
  /** Nome amigável exibido na interface para o recurso compartilhado. */
  sharedResourceName?: string
  cooldownAmount?: number
  cooldownUnit?: AbilityUsageCooldownUnit
  cooldownRemaining?: number
}

export type AbilityCategory =
  | 'general'
  | 'asi'
  | 'invocation'
  | 'feat'
  | 'channelDivinity'
  | 'martialArts'

export type AbilityUsageResetKind = 'turn' | 'cooldown' | 'shortRest' | 'longRest' | 'limited' | 'spellSlot'

export type AbilityUsageCooldownUnit = 'turns' | 'minutes' | 'hours' | 'days' | 'tenDays'

export type AbilityKind = 'active' | 'passive' | 'feature'

export type AbilityActionKind = 'action' | 'bonusAction' | 'reaction' | 'legendaryAction' | 'legendaryReaction' | 'legendaryResistance' | 'free'

export type AbilityEffectDuration = 'instant' | 'lasting'

export type AbilityEffectPersistence = 'untilEnd' | 'permanent'

export type AbilityTriggerPreset =
  | 'startTurn'
  | 'endTurn'
  | 'startRound'
  | 'endRound'
  | 'onAttack'
  | 'onHit'
  | 'onCrit'
  | 'onMiss'
  | 'whenHit'
  | 'whenDamaged'
  | 'whenHealed'
  | 'whenTargeted'
  | 'whenConcentrating'
  | 'whenConcentrationEnds'
  | 'onSpellCast'
  | 'onSpellHit'
  | 'onSpellMiss'
  | 'onSave'
  | 'onFailedSave'
  | 'onSuccessfulSave'
  | 'onSkillCheck'
  | 'onInitiative'
  | 'onShortRest'
  | 'onLongRest'
  | 'onDodge'
  | 'onDropToZeroHp'
  | 'onDeathSave'
  | 'onAllyFalls'
  | 'onEnemyApproaches'
  | 'onCreatureEntersReach'
  | 'onCreatureLeavesReach'
  | 'whenBloodied'
  | 'whileMounted'
  | 'whileHidden'
  | 'whileProne'
  | 'whileGrappled'
  | 'whileSurprised'
  | 'always'

export type Trigger = AbilityTriggerPreset | (string & {})
