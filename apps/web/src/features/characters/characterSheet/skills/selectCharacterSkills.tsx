import { useCharacterWorkspace } from "../../workspace/CharacterWorkspaceContext"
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
  const sheet = character.get("sheet")
  const proficiency = sheet.skills[skillKey] ?? "none"
  const effectiveProficiency = getEffectiveSkillProficiency(character, skillKey)
  const abilityMod = character.getEffectiveAttributeModifier(ability)

  const baseBonus =
    abilityMod +
    (effectiveProficiency === "proficient" ? profBonus : 0) +
    (effectiveProficiency === "expertise" ? profBonus * 2 : 0)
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
    const proficiencyLabel = effectiveProficiency === "expertise" ? "Especialização" : effectiveProficiency === "proficient" ? "Proficiente" : "Sem proficiência"
    return (
      <button type="button"
        className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-bg-subtle px-2 py-1.5 text-left hover:border-accentBorder hover:bg-accentBg focus-visible:ring-2 focus-visible:ring-accent"
        title={`${proficiencyLabel} · ${rollModifierHint()}`}
        aria-label={`Rolar ${label}: ${formatSigned(bonus)}, ${proficiencyLabel}`}
        onClick={event => requestD20Roll({
          characterId: character.get("id"), label, source: { type: "skill", skill: skillKey },
          mode: rollModeFromEvent(event.nativeEvent),
        })}>
        <span className={effectiveProficiency === "expertise" ? "shrink-0 text-yellow-400" : effectiveProficiency === "proficient" ? "shrink-0 text-blue-400" : "shrink-0 text-textMuted"} aria-hidden="true">
          {effectiveProficiency === "expertise" ? "◆" : effectiveProficiency === "proficient" ? "●" : "○"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-xs font-semibold text-textH">{label}</span>
          <span className="block text-[10px] text-textMuted">{attributeShort(ability)}{effectiveProficiency === "none" ? "" : ` · ${proficiencyLabel}`}</span>
        </span>
        <strong className="shrink-0 text-sm tabular-nums text-textH">{formatSigned(bonus)}</strong>
      </button>
    )
  }

  return (
    <div className="grid grid-cols-[1fr_42px_52px] items-center gap-2 rounded-md border border-border px-2 py-1">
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

      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          title="Proficiência"
          onClick={() =>
            setProficiency(
              effectiveProficiency !== "none" ? "none" : "proficient",
            )
          }
          className={
            effectiveProficiency === "proficient" || effectiveProficiency === "expertise"
              ? "h-3 w-3 rounded-full border border-blue-400 bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.7)]"
              : "h-3 w-3 rounded-full border border-text bg-transparent"
          }
        />

        <button
          type="button"
          title="Especialização"
          onClick={() =>
            setProficiency(
              effectiveProficiency === "expertise" ? "proficient" : "expertise",
            )
          }
          className={
            effectiveProficiency === "expertise"
              ? "h-3 w-3 rounded-full border border-yellow-300 bg-yellow-400 shadow-[0_0_6px_rgba(250,204,21,0.8)]"
              : "h-3 w-3 rounded-full border border-text bg-transparent"
          }
        />
      </div>
    </div>
  )
}
