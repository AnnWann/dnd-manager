import type { CharacterMacro } from "./characterMacros"
import type { CharacterBackground } from "./CharacterBackground"

export type CharacterRelationship = {
  id: string
  name: string
  relation: string
  description?: string
}

export type CharacterAlignment =
  | "lawful-good"
  | "neutral-good"
  | "chaotic-good"
  | "lawful-neutral"
  | "true-neutral"
  | "chaotic-neutral"
  | "lawful-evil"
  | "neutral-evil"
  | "chaotic-evil"
  | "unaligned"

export type CharacterProfile = {
  macros?: CharacterMacro[]
  age?: string
  height?: string
  weight?: string
  eyes?: string
  hair?: string
  skin?: string
  gender?: string
  distinguishingMarks?: string
  traits: string
  alignment?: CharacterAlignment
  history: string
  physicalAppearance: string
  imageUrl?: string
  relationships: CharacterRelationship[]
  background?: CharacterBackground
}
