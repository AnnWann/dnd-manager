import { SKILL_PROFICIENCY_LEVELS, isSkillProficiency } from "@dnd-manager/session-protocol/session-core"
import { Select } from "../../../components/ui/Select"
import type { SkillProficiency } from "../../../models/sheet/Skills"

export const SKILL_PROFICIENCY_LABELS: Record<SkillProficiency, string> = {
  none: "Sem proficiência",
  half: "Meia proficiência",
  proficient: "Proficiência",
  expertise: "Especialização",
}

export function SkillProficiencySelector({ value, onChange, label, allowNone = true }: {
  value: SkillProficiency
  onChange: (level: SkillProficiency) => void
  label: string
  allowNone?: boolean
}) {
  return (
    <Select
      aria-label={label}
      value={value}
      onChange={event => {
        const level = event.target.value
        if (isSkillProficiency(level) && (allowNone || level !== "none")) onChange(level)
      }}
    >
      {SKILL_PROFICIENCY_LEVELS.filter(level => allowNone || level !== "none").map(level => (
        <option key={level} value={level}>{SKILL_PROFICIENCY_LABELS[level]}</option>
      ))}
    </Select>
  )
}
