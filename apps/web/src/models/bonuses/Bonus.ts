import type { DamageAffinity, DamageType } from "../combat/Damage"
import type { AttackRider } from "../combat/AttackRider"
import type { Attribute } from "../sheet/Attribute"
import type { Skill } from "../sheet/Skills"

export type BonusRollDefinition = {
  mode: "automatic" | "manual"
  /** Notação simples de dados, por exemplo 1d6, 2d8+1 ou 1d10-1. */
  dice: string
  /** Parcela calculada com a ficha e somada ao resultado dos dados. */
  formula?: string
}

export type BonusRollResolution = {
  /** Chave estável dentro da coleção de bônus usada para rolagens manuais. */
  key: string
  label: string
  mode: BonusRollDefinition["mode"]
  dice: string
  /** Resultado somente dos dados (incluindo modificador escrito na notação). */
  diceValue: number
  /** Parcela adicional calculada pela fórmula da rolagem. */
  formulaBonus: number
  /** Valor final usado pelo bônus. */
  total: number
}

export type DamageBonusScope = "all" | "attack" | "weapon" | "weaponOrUnarmed" | "unarmed" | "spell" | "ability"
export type DamageBonusDelivery = "attack" | "save" | "check" | "automatic"

/** All supplied restrictions must match the damage being resolved. */
export type DamageBonusFilter = {
  scope: DamageBonusScope
  attribute?: Attribute
  weaponId?: string
  spellId?: string
  abilityId?: string
  delivery?: DamageBonusDelivery
}

export type DamageBonusContext = {
  source: "weapon" | "unarmed" | "spell" | "ability"
  delivery: DamageBonusDelivery
  attribute?: Attribute
  weaponId?: string
  spellId?: string
  abilityId?: string
  originalAbilityId?: string
  healing?: boolean
}

export type Bonus = {
  /** Only meaningful in damageBonus; absent preserves the legacy global bonus. */
  damageFilter?: DamageBonusFilter
  /** Frozen manual values for this activation. Original formulas remain reusable. */
  activationInputs?: Record<string, number>
  type: "add" | "sub" | "flat"
  /** Fallback numérico e compatibilidade com bônus antigos. */
  value: number
  /** Fórmula recalculada com as variáveis atuais da ficha. */
  formula?: string
  /** Rolagem resolvida quando a habilidade que concede este bônus é usada. */
  roll?: BonusRollDefinition
  /** Última resolução autoritativa; é substituída a cada novo uso. */
  rollResult?: BonusRollResolution
  label?: string
}

/** An instant HP change to the ability user, applied once per activation. */
export type OnUseHpEffect = {
  kind: "damage" | "heal"
  bonus: Bonus
  damageType?: DamageType
  /** Whether the damage counts as magical for affinity qualifiers. */
  magical?: boolean
  /** When true, bypass resistance, immunity and vulnerability. */
  ignoreResistance?: boolean
  /** Damage paid directly from current HP, without using temporary HP. */
  bypassTemporaryHp?: boolean
}

export type AttributeScopedBonus = {
  /** Ausente significa todos os atributos válidos para o escopo. */
  attribute?: Attribute
  /** Restrict weapon attack/damage bonuses to one weapon instance. */
  weaponId?: string
  bonus: Bonus
}

export type SkillScopedBonus = {
  /** Ausente significa todas as perícias. */
  skill?: Skill
  bonus: Bonus
}

export type BonusCollection = {
  /** Instant healing or damage applied only when the ability is activated. */
  onUseHp?: OnUseHpEffect[]
  /** Typed on-hit dice and temporary attack/weapon transformations. */
  attackRiders?: AttackRider[]
  armorClass?: Bonus[]
  initiative?: Bonus[]
  maxHp?: Bonus[]
  temporaryHp?: Bonus[]
  passivePerception?: Bonus[]
  /** Afinidades de dano concedidas enquanto a fonte deste conjunto de bônus estiver ativa. */
  damageAffinities?: DamageAffinity[]
  /** Bônus global aplicado a qualquer jogada de ataque. */
  attackBonus?: Bonus[]
  /** Bônus aplicado apenas a ataques com armas. */
  weaponAttackBonus?: AttributeScopedBonus[]
  /** Bônus aplicado apenas a ataques mágicos. */
  spellAttackBonus?: AttributeScopedBonus[]
  /** Bônus global aplicado a qualquer teste geral: atributo, perícia ou resistência. */
  generalTestBonus?: Bonus[]
  /** Bônus global aplicado a testes de habilidade (atributo puro e perícias). */
  abilityCheckBonus?: Bonus[]
  /** Bônus aplicado a testes de habilidade ligados a um atributo específico. */
  abilityCheckAttributeBonus?: AttributeScopedBonus[]
  /** Bônus aplicado apenas a uma perícia específica (ou todas, quando sem perícia). */
  skillCheckBonus?: SkillScopedBonus[]
  /** Bônus global aplicado a qualquer teste de resistência. */
  savingThrowBonus?: Bonus[]
  /** Bônus aplicado a testes de resistência de um atributo específico (ou todos, quando sem atributo). */
  savingThrowAttributeBonus?: AttributeScopedBonus[]
  /** Bônus global aplicado a qualquer CD calculada. */
  saveDcBonus?: Bonus[]
  /** Bônus aplicado apenas a CDs de magia. */
  spellSaveDcBonus?: AttributeScopedBonus[]
  /** Bônus aplicado apenas a CDs de habilidades e efeitos. */
  abilitySaveDcBonus?: AttributeScopedBonus[]
  /** Bônus global aplicado a qualquer rolagem de dano. */
  damageBonus?: Bonus[]
  /** Bônus aplicado apenas a danos com armas. */
  weaponDamageBonus?: AttributeScopedBonus[]
  /** Bônus aplicado apenas a danos mágicos. */
  spellDamageBonus?: AttributeScopedBonus[]
  speed?: Bonus[]
  attribute?: Array<{
    attribute: Attribute
    bonus: Bonus
  }>
  attributeModifier?: Array<{
    attribute: Attribute
    bonus: Bonus
  }>
  attack?: {
    type: "always" | "equipment" | "conditional"
    condition?: string
    bonus: Bonus
  }
  damage?: {
    type: "always" | "equipment" | "conditional"
    condition?: string
    bonus: Bonus
  }
}

export type NormalBonusKey =
  | "armorClass"
  | "initiative"
  | "maxHp"
  | "temporaryHp"
  | "passivePerception"
  | "attackBonus"
  | "generalTestBonus"
  | "abilityCheckBonus"
  | "savingThrowBonus"
  | "saveDcBonus"
  | "damageBonus"
  | "speed"

export type ScopedBonusKey =
  | "weaponAttackBonus"
  | "spellAttackBonus"
  | "abilityCheckAttributeBonus"
  | "savingThrowAttributeBonus"
  | "weaponDamageBonus"
  | "spellDamageBonus"
  | "spellSaveDcBonus"
  | "abilitySaveDcBonus"

export type BonusTarget =
  | NormalBonusKey
  | ScopedBonusKey
  | "skillCheckBonus"
  | "attribute"
  | "attributeModifier"
  | "damageAffinity"
