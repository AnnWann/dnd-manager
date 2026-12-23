import type { Ability } from "../abilities/Ability"
import type { CharacterAsi } from "../characters/CharacterAsi"
import type { CharacterMetamagics } from "./metamagic/CharacterMetamagics"
import type { CharacterSpells } from "./spells/CharacterSpells"

export type ChannelDivinityResource = {
  used: number
}

export type KiResource = {
  used: number
}

export interface Magic {
  spells: CharacterSpells
  longRestSpellRecovery?: { interval: number; completed: number }
  metamagic?: CharacterMetamagics
  /** Eldritch invocations are ability-shaped, but belong to magical class configuration. */
  invocations?: Ability[]
  /** Compatibility mirror for top-level character ASI persistence. */
  asi?: CharacterAsi[]
  channelDivinity?: ChannelDivinityResource
  ki?: KiResource
}
