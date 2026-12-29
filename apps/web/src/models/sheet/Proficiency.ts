import type { SkillProficiency } from "./Skills"

export type Proficiency = {
  id: string
  name: string
  category: ProficiencyCategory
  notes?: string
  /** Doubles the proficiency bonus when this is a skill proficiency. */
  expertise?: boolean
  halfProficiency?: boolean
}

export type ProficiencyCategory =
  | "armor"
  | "shield"
  | "weapon"
  | "tool"
  | "vehicle"
  | "mount"
  | "language"
  | "instrument"
  | "game"
  | "skill"
  | "saving-throw"
  | "other"

export function getGrantedSkillProficiency(proficiency: Proficiency): Exclude<SkillProficiency, "none"> {
  return proficiency.expertise ? "expertise" : proficiency.halfProficiency ? "half" : "proficient"
}

export function skillGrantFlags(level: SkillProficiency): Pick<Proficiency, "expertise" | "halfProficiency"> {
  return { expertise: level === "expertise" || undefined, halfProficiency: level === "half" || undefined }
}
