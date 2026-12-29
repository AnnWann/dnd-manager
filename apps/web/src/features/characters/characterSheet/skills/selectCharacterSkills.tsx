import { SKILL_PROFICIENCY_LABELS, SkillProficiencySelector } from "../../proficiencies/SkillProficiencySelector"
import { skillProficiencyBonus } from "../../../../models/sheet/Skills"
import { useCharacterWorkspace } from "../../workspace/CharacterWorkspaceContext"
import { CharacterCheckRow } from "@dnd-manager/game-ui/character-check-row"
import { attributeShort } from "../../../../lib/attributeShorts"
import { formatSigned } from "../../../../lib/formatSigned"
import { requestD20Roll, rollModeFromEvent, rollModifierHint } from "../../../../lib/diceRoller"
import type { CharacterTemplate } from "../../../../models/characters/CharacterTemplate"
import { getEffectiveSkillProficiency, setManualSkillProficiency } from "../../../../models/characters/characterProficiencies"
import type { Attribute } from "../../../../models/sheet/Attribute"
import type { Skill, SkillProficiency } from "../../../../models/sheet/Skills"

type Props = {
  character: CharacterTemplate
  updateCharacter: (
    characterId: string,
    updater: (c: CharacterTemplate) => CharacterTemplate
  ) => void
  skillKey: Skill
  label: string
  ability: Attribute
  profBonus: number
  readOnly?: boolean
}

export function SelectSkillModule({
  character,
  updateCharacter,
  skillKey,
  label,
  ability,
  profBonus,
  readOnly = false,
}: Props) {
  const { dispatchSkillOperation } = useCharacterWorkspace()
  const effectiveProficiency = getEffectiveSkillProficiency(character, skillKey)
  const abilityMod = character.getEffectiveAttributeModifier(ability)

  const baseBonus = abilityMod + skillProficiencyBonus(effectiveProficiency, profBonus)
  const bonus = character.getEffectiveSkillCheckBonus(
    skillKey,
    ability,
    baseBonus,
  )

  function setProficiency(next: SkillProficiency) {
    if (readOnly) return
    if (dispatchSkillOperation({
      type: "character.skill.set",
      characterId: character.get("id"),
      skill: skillKey,
      proficiency: next,
    })) return

    updateCharacter(character.get("id"), c => setManualSkillProficiency(c, skillKey, next))
  }

  if (readOnly) {
    const proficiencyLabel = SKILL_PROFICIENCY_LABELS[effectiveProficiency]
    return (
      <CharacterCheckRow label={label} bonus={formatSigned(bonus)}
        training={`${attributeShort(ability)} · ${proficiencyLabel}`} trained={effectiveProficiency !== "none"}
        hint={`${proficiencyLabel} · ${rollModifierHint()}`}
        marker={<span className="shrink-0 text-textMuted" aria-hidden="true">
          {{ none: "○", half: "◐", proficient: "●", expertise: "◆" }[effectiveProficiency]}
        </span>}
        onRoll={event => requestD20Roll({
          characterId: character.get("id"), label, source: { type: "skill", skill: skillKey },
          mode: rollModeFromEvent(event.nativeEvent),
        })} />
    )
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_42px_minmax(6rem,9rem)] items-center gap-2 rounded-md border border-border px-2 py-1">
      <div className="min-w-0">
        <div className="truncate text-xs font-medium text-textH">
          {label}
        </div>

        <div className="text-[10px] leading-none text-text">
          {attributeShort(ability)}
        </div>
      </div>

      <button
        type="button"
        className="rounded py-1 text-center text-xs font-semibold text-textH hover:bg-accentBg hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        title={rollModifierHint()}
        onClick={(event) =>
          requestD20Roll({
            characterId: character.get("id"),
            label,
            source: { type: "skill", skill: skillKey },
            mode: rollModeFromEvent(event.nativeEvent),
          })
        }
      >
        {formatSigned(bonus)}
      </button>

      <SkillProficiencySelector
        label={`Proficiência em ${label}`}
        value={effectiveProficiency}
        onChange={setProficiency}
      />
    </div>
  )
}
