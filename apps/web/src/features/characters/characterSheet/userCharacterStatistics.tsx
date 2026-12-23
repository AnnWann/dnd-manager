import { useOptionalSessionRuntime } from "../../session-runtime/useSessionRuntime"
import { describeExhaustion, normalizeCampaignRestRules } from "../../../shared/rest/campaignRestRules"
import { CharacterConfigStatCell as StatCell, CharacterConfigStatValue as StatValue, CharacterConfigSaveToggle } from "../../../../../../packages/game-ui/src/CharacterConfigStats"
import { Sparkles } from "lucide-react"

import { Input } from "../../../components/ui/Input"
import { attributeShort } from "../../../lib/attributeShorts"
import { cn } from "../../../lib/cn"
import { formatSigned } from "../../../lib/formatSigned"
import { clampInt } from "../../../lib/numberFormat"
import {
  getCalculatedInitiative,
  getCalculatedMobility,
  getCalculatedPassivePerception,
  getStatAdjustmentKey,
  type CalculatedStatKey,
} from "../../../models/characters/characterStats"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import {
  getCalculatedArmorClassWithShield,
  getEffectiveArmorClassWithShield,
} from "../../../models/items/equipment/Shield"
import { ATTRIBUTE_KEYS, type Attribute } from "../../../models/sheet/Attribute"
import { useCharacterWorkspace } from "../workspace/CharacterWorkspaceContext"

type Props = {
  character: CharacterTemplate
  updateCharacter: (
    characterId: string,
    updater: (character: CharacterTemplate) => CharacterTemplate,
  ) => void
}

type CalculatedStatDefinition = {
  key: CalculatedStatKey
  label: string
  getValue: (character: CharacterTemplate) => number
  getCalculatedValue: (character: CharacterTemplate) => number
}

const CALCULATED_STATS: CalculatedStatDefinition[] = [
  {
    key: "armorClass",
    label: "CA",
    getValue: getEffectiveArmorClassWithShield,
    getCalculatedValue: getCalculatedArmorClassWithShield,
  },
  {
    key: "initiative",
    label: "Iniciativa",
    getValue: (character) => character.getEffectiveInitiative(),
    getCalculatedValue: getCalculatedInitiative,
  },
  {
    key: "mobility",
    label: "Deslocamento",
    getValue: (character) => character.getEffectiveMobility(),
    getCalculatedValue: getCalculatedMobility,
  },
  {
    key: "passive_perception",
    label: "Percepção passiva",
    getValue: (character) => character.getEffectivePassivePerception(),
    getCalculatedValue: getCalculatedPassivePerception,
  },
]

const SAVING_THROWS: Array<{ attribute: Attribute; label: string }> = [
  { attribute: "str", label: "FOR" },
  { attribute: "dex", label: "DES" },
  { attribute: "con", label: "CON" },
  { attribute: "int", label: "INT" },
  { attribute: "wis", label: "SAB" },
  { attribute: "cha", label: "CAR" },
]

export function UserCharacterStatistics({
  character,
  updateCharacter,
}: Props) {
  const {
    isEditing = false,
    mode,
    dispatchStatOperation,
    dispatchAttributeOperation,
    dispatchSavingThrowOperation,
  } = useCharacterWorkspace()
  const canEdit = mode === "campaign" || isEditing
  const characterId = character.get("id")
  const exhaustion = character.get("sheet").stats.exhaustion ?? 0
  const restRuntime = useOptionalSessionRuntime()
  const exhaustionRules = normalizeCampaignRestRules(restRuntime?.runtimeConfigSnapshot?.config.restRules).exhaustion
  const inspiration = character.get("sheet").stats.inspiration ?? false
  const proficiency = character.getProficiencyBonus()

  function dispatchCalculatedStat(
    definition: CalculatedStatDefinition,
    value: number,
    calculatedValue: number,
  ): boolean {
    switch (definition.key) {
      case "armorClass":
        return dispatchStatOperation({
          type: "character.stat.armorClass.set",
          characterId,
          value,
          calculatedValue,
        })
      case "initiative":
        return dispatchStatOperation({
          type: "character.stat.initiative.set",
          characterId,
          value,
          calculatedValue,
        })
      case "mobility":
        return dispatchStatOperation({
          type: "character.stat.mobility.set",
          characterId,
          value,
          calculatedValue,
        })
      case "passive_perception":
        return dispatchStatOperation({
          type: "character.stat.passivePerception.set",
          characterId,
          value,
          calculatedValue,
        })
    }
  }

  function updateCalculatedStat(definition: CalculatedStatDefinition, value: number) {
    if (!canEdit || !Number.isFinite(value)) return

    const calculated = definition.getCalculatedValue(character)
    if (dispatchCalculatedStat(definition, value, calculated)) return

    updateCharacter(characterId, (current) => {
      const currentCalculated = definition.getCalculatedValue(current)
      const adjustmentKey = getStatAdjustmentKey(definition.key)
      const adjustment = cleanNumber(value - currentCalculated)
      return current.withStat(adjustmentKey, adjustment)
    })
  }

  function updateAttribute(attribute: Attribute, requestedValue: number) {
    if (!canEdit || !Number.isFinite(requestedValue)) return

    const currentBase = character.get("sheet").attributes[attribute]
    const currentEffective = character.getEffectiveAttribute(attribute)
    const nextEffective = clampInt(requestedValue, 1, 30)
    const nextBase = clampInt(
      currentBase + nextEffective - currentEffective,
      1,
      30,
    )

    if (dispatchAttributeOperation({
      type: "character.attribute.set",
      characterId,
      attribute,
      value: nextBase,
    })) return

    updateCharacter(characterId, (current) =>
      current.withSheet("attributes", {
        ...current.get("sheet").attributes,
        [attribute]: nextBase,
      }),
    )
  }

  function toggleSavingThrow(attribute: Attribute) {
    if (!canEdit) return
    const proficient = character.isSavingThrowProficient(attribute)

    if (dispatchSavingThrowOperation({
      type: "character.savingThrow.set",
      characterId,
      attribute,
      proficient: !proficient,
    })) return

    updateCharacter(characterId, (current) =>
      current.setSavingThrowProficiency(attribute, !proficient),
    )
  }

  function setExhaustion(value: number) {
    const next = clampInt(value, 0, exhaustionRules.levels.length)
    if (dispatchStatOperation({
      type: "character.stat.exhaustion.set",
      characterId,
      value: next,
    })) return

    updateCharacter(characterId, (current) =>
      current.withStat("exhaustion", next),
    )
  }

  function setInspiration(value: boolean) {
    if (dispatchStatOperation({
      type: "character.stat.inspiration.set",
      characterId,
      value,
    })) return

    updateCharacter(characterId, (current) =>
      current.withStat("inspiration", value),
    )
  }

  return (
    <section className="rounded-xl border border-border bg-bg p-4 shadow-theme-sm">
      <div className="mb-3 text-sm font-semibold text-textH">Estatísticas</div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {CALCULATED_STATS.map((definition) => (
          <StatCell key={definition.key} label={definition.label}>
            {canEdit ? (
              <Input
                type="number"
                step="any"
                className="h-10 text-center text-lg font-semibold"
                value={definition.getValue(character)}
                onChange={(event) =>
                  updateCalculatedStat(definition, Number(event.target.value))
                }
              />
            ) : (
              <StatValue value={formatNumber(definition.getValue(character))} />
            )}
          </StatCell>
        ))}

        <StatCell label="Exaustão">
          {canEdit ? (
            <Input
              type="number"
              min={0}
              max={exhaustionRules.levels.length}
              title={describeExhaustion(exhaustionRules, exhaustion)}
              className="h-10 text-center text-lg font-semibold"
              value={exhaustion}
              onChange={(event) => setExhaustion(Number(event.target.value))}
            />
          ) : (
            <StatValue value={String(exhaustion)} />
          )}
        </StatCell>

        <StatCell label="Inspiração">
          <button
            type="button"
            disabled={!canEdit}
            aria-pressed={inspiration}
            onClick={() => setInspiration(!inspiration)}
            className={cn(
              "flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold",
              inspiration
                ? "border-accentBorder bg-accentBg text-textH"
                : "border-border bg-bg-subtle text-textMuted",
              canEdit && "hover:border-accentBorder",
            )}
          >
            <Sparkles className="h-4 w-4" />
            {inspiration ? "Sim" : "Não"}
          </button>
        </StatCell>

        <StatCell label="Proficiência">
          <StatValue value={formatSigned(proficiency)} />
        </StatCell>
      </div>

      <div className="mt-4 border-t border-border pt-4">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-textMuted">
          Atributos
        </div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {ATTRIBUTE_KEYS.map((attribute) => {
            const score = character.getEffectiveAttribute(attribute)
            const modifier = character.getEffectiveAttributeModifier(attribute)

            return (
              <div
                key={attribute}
                className="rounded-lg border border-border bg-bg-subtle p-2 text-center"
              >
                <div className="text-xs font-bold uppercase tracking-wide text-textH">
                  {attributeShort(attribute)}
                </div>

                {canEdit ? (
                  <Input
                    type="number"
                    min={1}
                    max={30}
                    inputMode="numeric"
                    className="mt-1 h-9 px-1 text-center text-lg font-bold"
                    value={score}
                    onChange={(event) =>
                      updateAttribute(attribute, Number(event.target.value))
                    }
                  />
                ) : (
                  <div className="mt-1 text-xl font-bold text-textH">{score}</div>
                )}

                <div className="mt-0.5 text-xs font-semibold text-textMuted">
                  {formatSigned(modifier)}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="mt-3 border-t border-border pt-3">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-textMuted">
          Testes de Resistência
        </div>

        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {SAVING_THROWS.map(({ attribute, label }) => {
            const proficient = character.isSavingThrowProficient(attribute)
            const bonus = character.getSavingThrowBonus(attribute)

            return (
              <CharacterConfigSaveToggle
                key={attribute}
                label={label}
                bonus={formatSigned(bonus)}
                proficient={proficient}
                disabled={!canEdit}
                onToggle={() => toggleSavingThrow(attribute)}
              />
            )
          })}
        </div>
      </div>
    </section>
  )
}

function cleanNumber(value: number): number {
  return Math.abs(value) < 0.000001 ? 0 : Number(value.toFixed(4))
}

function formatNumber(value: number): string {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
}