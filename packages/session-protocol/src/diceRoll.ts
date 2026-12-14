import type { SessionAttribute as Attribute, SessionSkill as Skill } from "./sessionCore.ts"
import type { CharacterMacro } from "./characterMacros.ts"

export type SessionDiceRollMode = "normal" | "advantage" | "disadvantage"
export type SessionRollVisibility = "public" | "roller-master"

export type SessionDiceRollKind =
  | "ability"
  | "skill"
  | "save"
  | "initiative"
  | "attack"
  | "damage"
  | "spell-attack"
  | "manual"

export type SessionDiceD20Source =
  | { type: "ability"; attribute: Attribute }
  | { type: "skill"; skill: Skill }
  | { type: "save"; attribute: Attribute }
  | { type: "initiative" }
  | { type: "weapon-attack"; weaponId: string }
  | { type: "unarmed-attack" }
  | { type: "spell-attack"; attribute: Attribute }

export type SessionDiceDamageSource =
  | { type: "weapon-damage"; weaponId: string }
  | { type: "unarmed-damage" }

export type SessionDiceManualSource =
  | { type: "manual"; expression: string; initiativeEntryId?: string }

export type SessionDiceRollSource =
  | SessionDiceD20Source
  | SessionDiceDamageSource
  | SessionDiceManualSource

export type SessionDiceRollRequest = {
  requestId: string
  characterId?: string
  label: string
  mode: SessionDiceRollMode
  visibility?: SessionRollVisibility
  source: SessionDiceRollSource
  targetEntryId?: string
  /** Targets of an opt-in automated ability damage/healing roll. */
  targetRefs?: string[]
  pointLabel?: string
}

export type SessionDiceRollGroupResult = {
  quantity: number
  sides: number
  rolls: number[]
  kept?: number
  mode?: SessionDiceRollMode
}

export type SessionDiceRollResult = {
  id: string
  requestId: string
  actorId: string
  characterId?: string
  sourceName?: string
  label: string
  kind: SessionDiceRollKind
  mode: SessionDiceRollMode
  groups: SessionDiceRollGroupResult[]
  modifier: number
  total: number
  natural?: number
  visibility?: SessionRollVisibility
  damages?: SessionResolvedDamageRoll[]
  damageType?: string
  critical?: boolean
  normalDamage?: SessionResolvedDamageRoll["normalDamage"]
  createdAt: string
}


export type SessionActionRollSource =
  | { type: "macro"; macro: CharacterMacro; parameters?: Record<string, string> }
  | { type: "weapon"; weaponId: string }
  | { type: "unarmed" }
  | { type: "ability"; abilityId: string }
  | {
      type: "announcement"
      title: string
      subtitle?: string
      description?: string
    }

export type SessionActionRollRequest = {
  requestId: string
  characterId: string
  mode: SessionDiceRollMode
  visibility?: SessionRollVisibility
  source: SessionActionRollSource
  /** Initiative combatant selected as the target of this attack. */
  targetEntryId?: string
  /** Optional recipients for automatic damage/healing. */
  targetRefs?: string[]
  pointLabel?: string
}

export type SessionResolvedD20Roll = {
  mode: SessionDiceRollMode
  groups: SessionDiceRollGroupResult[]
  modifier: number
  total: number
  natural: number
}

export type SessionResolvedDamageRoll = {
  groups: SessionDiceRollGroupResult[]
  modifier: number
  total: number
  critical: boolean
  /** Preserved before applying the campaign critical formula. */
  normalDamage?: { groups: SessionDiceRollGroupResult[]; modifier: number; total: number }
  label?: string
  damageType?: string
  magical?: boolean
  ignoreResistance?: boolean
  /** Original effective dice expression, useful for manual/physical rolls. */
  expression?: string
}

export type SessionResolvedPrimaryRoll = {
  kind: "generic" | "abilityCheck" | "savingThrow"
  label: string
  mode: SessionDiceRollMode
  groups: SessionDiceRollGroupResult[]
  modifier: number
  total: number
  natural?: number
  /** Original effective dice expression when this is not a d20 roll. */
  expression?: string
}

export type SessionActionInstanceResult = {
  label: string
  primary?: SessionResolvedPrimaryRoll
  display?: string
  attack?: SessionResolvedD20Roll
  damages?: SessionResolvedDamageRoll[]
}

export type SessionActionRollResult = {
  id: string
  requestId: string
  actorId: string
  characterId: string
  sourceName?: string
  sourceType: "weapon" | "unarmed" | "spell" | "ability" | "creature" | "announcement" | "macro"
  title: string
  subtitle?: string
  description?: string
  spellInformation?: Array<{ label: string; value: string }>
  descriptionVisibility?: "master"
  details?: string[]
  attack?: SessionResolvedD20Roll
  /** Generic/check/save roll used by custom systems and similar actions. */
  primary?: SessionResolvedPrimaryRoll
  save?: {
    attribute: Attribute
    dc: number
    onSuccess?: "none" | "half" | "full"
  }
  /** Target ability or skill check; the target rolls separately. */
  check?: {
    attribute?: Attribute
    skill?: Skill
    dc: number
    onSuccess?: "none" | "half" | "full"
  }
  /** Legacy/single damage block used by weapons and simple actions. */
  damage?: SessionResolvedDamageRoll
  /** Structured spell damage when one action can contain multiple components. */
  damages?: SessionResolvedDamageRoll[]
  /** Multi-attack/projectile spells expose one resolved instance per attack. */
  instances?: SessionActionInstanceResult[]
  castLevel?: number
  critical: boolean
  visibility?: SessionRollVisibility
  createdAt: string
}


export type SessionCreatureRollSource =
  | { type: "ability"; attribute: Attribute }
  | { type: "save"; attribute: Attribute }
  | { type: "skill"; skill: Skill }
  | { type: "initiative" }
  | {
      type: "spell"
      spellIndex: string
      castLevel: number
      intent?: "resolve" | "announce"
      counterspelled?: boolean
      hiddenResolution?: boolean
      preResolvedResult?: Record<string, unknown>
    }
  | {
      type: "feature"
      featureId: string
      intent?: "resolve" | "announce"
      /** Indices of explicitly enabled optional damage components. Required damage is always included. */
      enabledOptionalDamageIndices?: number[]
    }

export type SessionCreatureRollRequest = {
  requestId: string
  creatureId: string
  initiativeEntryId?: string
  mode: SessionDiceRollMode
  visibility?: SessionRollVisibility
  hideDescription?: boolean
  source: SessionCreatureRollSource
}


/** Master-only corrections to an existing server result. */
export type SessionRollAdjustmentRequest = {
  rollId: string
  target: "dice" | "attack" | "primary" | "damage"
  instanceIndex?: number
  damageIndex?: number
  mode?: SessionDiceRollMode
  critical?: boolean
}

export function parseRollAdjustment(value: unknown): SessionRollAdjustmentRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const r = value as Record<string, unknown>
  if (typeof r.rollId !== "string" || !r.rollId.trim() || r.rollId.length > 200) return null
  if (typeof r.target !== "string" || !["dice", "attack", "primary", "damage"].includes(r.target)) return null
  for (const field of ["instanceIndex", "damageIndex"]) {
    if (r[field] !== undefined && (!Number.isInteger(r[field]) || Number(r[field]) < 0 || Number(r[field]) > 100)) return null
  }
  if (r.target === "damage") {
    if (typeof r.critical !== "boolean" || r.mode !== undefined) return null
  } else if (typeof r.mode !== "string" || !["normal", "advantage", "disadvantage"].includes(r.mode) || r.critical !== undefined || r.damageIndex !== undefined) return null
  return { rollId: r.rollId, target: r.target, mode: r.mode, critical: r.critical,
    instanceIndex: r.instanceIndex, damageIndex: r.damageIndex } as SessionRollAdjustmentRequest
}
