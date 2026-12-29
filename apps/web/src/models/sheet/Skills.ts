import type { SessionSkillProficiency } from "@dnd-manager/session-protocol/session-core"

export type Skill = 
  |  'acrobatics' 
  | 'arcana' 
  | 'athletics' 
  | 'animalHandling'
  | 'performance' 
  | 'deception' 
  | 'stealth' 
  | 'history' 
  | 'intimidation' 
  | 'insight' 
  | 'investigation' 
  | 'medicine' 
  | 'nature' 
  | 'perception' 
  | 'persuasion' 
  | 'sleightOfHand' 
  | 'religion' 
  | 'survival'


export type SkillProficiency = SessionSkillProficiency

export const SKILL_PROFICIENCY_MULTIPLIER: Record<SkillProficiency, number> = {
  none: 0,
  half: 0.5,
  proficient: 1,
  expertise: 2,
}

export function skillProficiencyBonus(level: SkillProficiency, bonus: number): number {
  return Math.floor(bonus * (SKILL_PROFICIENCY_MULTIPLIER[level] ?? 0))
}

export function strongerSkillProficiency(first: SkillProficiency, second: SkillProficiency): SkillProficiency {
  return SKILL_PROFICIENCY_MULTIPLIER[second] > SKILL_PROFICIENCY_MULTIPLIER[first] ? second : first
}
