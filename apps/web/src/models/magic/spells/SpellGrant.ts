import type { CharacterAcquisitionMetadata } from "../../characters/CharacterAcquisition"
import type { Attribute } from "../../sheet/Attribute"
import type { SpellResourceCost } from "./Spell"

export type SpellGrantCastingMode = "source" | "known"

export type AdditionalSpellResourceCost = { resourceId: string; amount: number; mode?: "all" | "oneOf" | "only" }

export type SpellGrant = {
  /** Counter payment: cumulative by default; oneOf allows slots OR this counter. */
  additionalResourceCost?: AdditionalSpellResourceCost
  /** Independent counter belonging only to this spell grant. */
  ownUsage?: { max: number; used: number; reset: "shortRest" | "longRest" | "limited" }
  index: string
  /** Cargas do contador da habilidade consumidas por conjuração (padrão: 1). */
  abilityChargeCost?: number
  /** Requirements that must all be met before this spell becomes available. */
  unlockRequirements?: {
    minimumCharacterLevel?: number
    attribute?: Attribute
    minimumAttributeScore?: number
  }
  castingMode?: SpellGrantCastingMode
  attribute?: Attribute
  /**
   * Custo próprio desta concessão. Quando definido, substitui o contador da
   * habilidade/origem e os espaços normais para esta cópia da magia.
   */
  resourceCost?: SpellResourceCost
  acquisition?: CharacterAcquisitionMetadata
}

export function getSpellGrantCastingMode(
  grant: SpellGrant,
): SpellGrantCastingMode {
  return grant.additionalResourceCost ? "known" : grant.castingMode ?? "source"
}

export const OWN_SPELL_RESOURCE = "@spell-own"
export const GRANTING_ABILITY_RESOURCE = "@granting-ability"
export function spellOwnResourceId(sourceId: string, index: string): string {
  return "@spell-own:" + JSON.stringify([sourceId, index])
}
