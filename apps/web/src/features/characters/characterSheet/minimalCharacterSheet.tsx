import { UnarmedAttackTile } from "../../../../../../packages/game-ui/src/UnarmedAttackTile"
import { WeaponAttackTile } from "../../../../../../packages/game-ui/src/WeaponAttackTile"
import { WeaponSwapDialog } from "../../../../../../packages/game-ui/src/WeaponSwapDialog"
import { CharacterSheetSkillSearch, CharacterSheetSpellAttackTile } from "../../../../../../packages/game-ui/src/CharacterSheetSkillAndSpell"
import {
  CharacterSheetSection as CompactSection,
  CharacterSheetNumberField as CompactNumberField,
  CharacterSheetReadOnlyStat as ReadOnlyStat,
  CharacterSheetDerivedTile as DerivedTile,
  CharacterSheetAttributeCard,
  CharacterSheetSaveCard,
} from "../../../../../../packages/game-ui/src/CharacterSheetFields"
import { getInitiativeRollSelection } from "../../initiative/initiativeRollSelection"
import { useState, type ReactNode } from "react"

import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import { attributeShort } from "../../../lib/attributeShorts"
import { cn } from "../../../lib/cn"
import { formatSigned } from "../../../lib/formatSigned"
import { clampInt } from "../../../lib/numberFormat"
import { requestActionRoll, requestD20Roll, requestDamageRoll, rollModeFromEvent, rollModifierHint } from "../../../lib/diceRoller"
import { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import { getCharacterWeaponAttackAttribute } from "../../../models/combat/AttackRider"
import {
  formatUnarmedDamage,
  getUnarmedAttackProfile,
} from "../../../models/characters/unarmedAttack"
import {
  getWeaponDamageDie,
  isWeaponImprovisedGrip,
  type Weapon,
} from "../../../models/items/equipment/Weapon"
import {
  getCalculatedInitiative,
  getCalculatedMobility,
  getCalculatedPassivePerception,
  getStatAdjustment,
  getStatAdjustmentKey,
  type CalculatedStatKey,
} from "../../../models/characters/characterStats"
import {
  getCalculatedArmorClassWithShield,
  getEffectiveArmorClassWithShield,
} from "../../../models/items/equipment/Shield"
import {
  ATTRIBUTE_KEYS,
  type Attribute,
} from "../../../models/sheet/Attribute"
import { CharacterHpControls } from "./characterHpControls"
import { SpellcastingHandsWarning } from "./spellcastingHandsWarning"
import {
  HandItemActionsDialog,
  type HandItemActionsDialogState,
} from "./weaponAttackCardActionsDialog"
import { WeaponAmmunitionQuickControl } from "./weaponAmmunitionQuickControl"
import type { Skill } from "../../../models/sheet/Skills"
import { SelectSkillModule } from "./skills/selectCharacterSkills"
import { MinimalCharacterActions } from "./minimalCharacterActions"
import { useCharacterWorkspace } from "../workspace/CharacterWorkspaceContext"
import { useOptionalSessionRuntime } from "../../session-runtime/useSessionRuntime"
import { swapPocketWeaponWithRules } from "../../../models/characters/characterEquipmentInteractions"

type Props = {
  magicActions?: ReactNode
  resources?: ReactNode
  conditions?: ReactNode
  character: CharacterTemplate
  updateCharacter: (
    characterId: string,
    updater: (character: CharacterTemplate) => CharacterTemplate,
  ) => void
}

const SAVING_THROWS: Array<{ attribute: Attribute; label: string }> = [
  { attribute: "str", label: "Força" },
  { attribute: "dex", label: "Destreza" },
  { attribute: "con", label: "Constituição" },
  { attribute: "int", label: "Inteligência" },
  { attribute: "wis", label: "Sabedoria" },
  { attribute: "cha", label: "Carisma" },
]

const SKILLS: Array<{ key: Skill; label: string; ability: Attribute }> = [
  { key: "acrobatics", label: "Acrobacia", ability: "dex" },
  { key: "arcana", label: "Arcanismo", ability: "int" },
  { key: "athletics", label: "Atletismo", ability: "str" },
  { key: "performance", label: "Atuação", ability: "cha" },
  { key: "deception", label: "Enganação", ability: "cha" },
  { key: "stealth", label: "Furtividade", ability: "dex" },
  { key: "history", label: "História", ability: "int" },
  { key: "intimidation", label: "Intimidação", ability: "cha" },
  { key: "insight", label: "Intuição", ability: "wis" },
  { key: "investigation", label: "Investigação", ability: "int" },
  { key: "animalHandling", label: "Lidar com Animais", ability: "wis" },
  { key: "medicine", label: "Medicina", ability: "wis" },
  { key: "nature", label: "Natureza", ability: "int" },
  { key: "perception", label: "Percepção", ability: "wis" },
  { key: "persuasion", label: "Persuasão", ability: "cha" },
  { key: "sleightOfHand", label: "Prestidigitação", ability: "dex" },
  { key: "religion", label: "Religião", ability: "int" },
  { key: "survival", label: "Sobrevivência", ability: "wis" },
]

export function MinimalCharacterSheet({
  character,
  updateCharacter,
  magicActions,
  resources,
  conditions,
}: Props) {
  const {
    dispatchStatOperation,
    dispatchAttributeOperation,
    dispatchSavingThrowOperation,
    moveEquippedItem,
  } = useCharacterWorkspace()
  const sessionRuntime = useOptionalSessionRuntime()
  const [skillQuery, setSkillQuery] = useState("")
  const [playTab, setPlayTab] = useState("attacks")
  const playTabs = [
    { id: "attacks", label: "Ataques" },
    { id: "actions", label: "Ações" },
    ...(magicActions ? [{ id: "magic", label: "Magias" }] : []),
    { id: "checks", label: "Testes e perícias" },
    ...(resources ? [{ id: "resources", label: "Recursos" }] : []),
    ...(conditions ? [{ id: "conditions", label: "Condições" }] : []),
  ]
  const activePlayTab = playTabs.some(tab => tab.id === playTab) ? playTab : "attacks"
  const [handDialog, setHandDialog] =
    useState<HandItemActionsDialogState | null>(null)
  const [selectedPocketWeaponId, setSelectedPocketWeaponId] = useState("")
  const [selectedEquippedWeaponId, setSelectedEquippedWeaponId] = useState("")
  const [weaponSwapOpen, setWeaponSwapOpen] = useState(false)
  const sheet = character.get("sheet")
  const characterId = character.get("id")
  const proficiency = character.getProficiencyBonus()
  const normalizedSkillQuery = normalizeSearchText(skillQuery)
  const matchingSkills = normalizedSkillQuery
    ? SKILLS.filter((skill) =>
        normalizeSearchText(skill.label).includes(normalizedSkillQuery),
      )
    : []

  let automaticAttributeCharacter = character
  const automaticSnapshot = sessionRuntime?.abilitiesByCharacterId[characterId]
  if (automaticSnapshot?.initialized) {
    try {
      const snapshotCharacter = CharacterTemplate.fromJSON(
        automaticSnapshot.character,
      )
      automaticAttributeCharacter = character.withPatch({
        sheet: {
          ...sheet,
          attributes: {
            ...snapshotCharacter.get("sheet").attributes,
          },
        },
      })
    } catch {
      automaticAttributeCharacter = character
    }
  }

  const pocketWeapons = character.get("equipment").pockets.flatMap(
    (item, index) =>
      item.kind === "equipment" && item.equipSlot === "weapon"
        ? [{ item: item as Weapon, index }]
        : [],
  )
  const equippedWeapons = character.get("equipment").weapons
  const selectedPocketWeapon =
    pocketWeapons.find(({ item }) => item.id === selectedPocketWeaponId)
    ?? pocketWeapons[0]
  const selectedEquippedWeapon =
    equippedWeapons.find((weapon) => weapon.id === selectedEquippedWeaponId)
    ?? equippedWeapons[0]

  function wieldSelectedPocketWeapon(hands: 1 | 2) {
    if (!selectedPocketWeapon) return

    const currentIndex = character.get("equipment").pockets.findIndex(
      (item) => item.id === selectedPocketWeapon.item.id,
    )
    if (currentIndex < 0) return

    if (sessionRuntime) {
      sessionRuntime.dispatchEquipmentOperation({
        type: "character.equipment.pocket.wield",
        characterId,
        index: currentIndex,
        replaceWeaponId: selectedEquippedWeapon?.id,
        hands,
      })
      setWeaponSwapOpen(false)
      return
    }

    updateCharacter(characterId, (current) =>
      swapPocketWeaponWithRules(current, currentIndex, {
        replaceWeaponId: selectedEquippedWeapon?.id,
        hands,
      }),
    )
    setWeaponSwapOpen(false)
  }

  function stowSelectedWeapon() {
    if (!selectedEquippedWeapon) return
    moveEquippedItem(
      characterId,
      { type: "weapon", itemId: selectedEquippedWeapon.id },
      "pocket",
    )
    setWeaponSwapOpen(false)
  }

  function unequipWeapon(weaponId: string) {
    moveEquippedItem(
      characterId,
      { type: "weapon", itemId: weaponId },
      "inventory",
    )
  }

  function unequipSelectedWeapon() {
    if (!selectedEquippedWeapon) return
    unequipWeapon(selectedEquippedWeapon.id)
    setWeaponSwapOpen(false)
  }

  function updateDerivedStat(
    statKey: CalculatedStatKey,
    desiredValue: number,
    calculate: (current: CharacterTemplate) => number,
  ) {
    if (!Number.isFinite(desiredValue)) return

    const calculatedValue = calculate(character)
    let dispatched = false
    switch (statKey) {
      case "armorClass":
        dispatched = dispatchStatOperation({ type: "character.stat.armorClass.set", characterId, value: desiredValue, calculatedValue })
        break
      case "initiative":
        dispatched = dispatchStatOperation({ type: "character.stat.initiative.set", characterId, value: desiredValue, calculatedValue })
        break
      case "mobility":
        dispatched = dispatchStatOperation({ type: "character.stat.mobility.set", characterId, value: desiredValue, calculatedValue })
        break
      case "passive_perception":
        dispatched = dispatchStatOperation({ type: "character.stat.passivePerception.set", characterId, value: desiredValue, calculatedValue })
        break
    }
    if (dispatched) return

    updateCharacter(characterId, (current) => {
      const adjustmentKey = getStatAdjustmentKey(statKey)
      const automaticValue = calculate(current)
      const adjustment = Number((desiredValue - automaticValue).toFixed(4))
      return current.withStat(adjustmentKey, adjustment)
    })
  }

  function setExhaustion(value: number) {
    const next = Math.max(0, Math.min(6, Math.trunc(value) || 0))
    if (dispatchStatOperation({ type: "character.stat.exhaustion.set", characterId, value: next })) return
    updateCharacter(characterId, (current) => current.withStat("exhaustion", next))
  }

  function setInspiration(value: boolean) {
    if (dispatchStatOperation({ type: "character.stat.inspiration.set", characterId, value })) return
    updateCharacter(characterId, (current) => current.withStat("inspiration", value))
  }

  function updateAttribute(attribute: Attribute, desiredScore: number) {
    const requestedScore = clampInt(desiredScore, 1, 30)
    const attributes = character.get("sheet").attributes
    const baseScore = attributes[attribute]
    const nextBase = clampInt(
      baseScore + requestedScore - character.getEffectiveAttribute(attribute),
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

  return (
    <div className="grid min-w-0 gap-2">
      <div className="grid min-w-0 gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <CompactSection title="Pontos de vida">
        <CharacterHpControls character={character} updateCharacter={updateCharacter} compact />
      </CompactSection>

      <CompactSection title="Estatísticas">
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
          <CompactNumberField
            label="CA"
            value={getEffectiveArmorClassWithShield(character)}
            automaticValue={getCalculatedArmorClassWithShield(character)}
            adjustment={getStatAdjustment(character, "armorClassAdjustment")}
            onChange={(value) => updateDerivedStat("armorClass", value, getCalculatedArmorClassWithShield)}
          />
          <CompactNumberField
            label="Iniciativa"
            value={character.getEffectiveInitiative()}
            automaticValue={getCalculatedInitiative(character)}
            adjustment={getStatAdjustment(character, "initiativeAdjustment")}
            signed
            onChange={(value) => updateDerivedStat("initiative", value, getCalculatedInitiative)}
          />
          <CompactNumberField
            label="Desloc."
            value={character.getEffectiveMobility()}
            automaticValue={getCalculatedMobility(character)}
            adjustment={getStatAdjustment(character, "mobilityAdjustment")}
            onChange={(value) => updateDerivedStat("mobility", value, getCalculatedMobility)}
          />
          <CompactNumberField
            label="Percepção Passiva"
            value={character.getEffectivePassivePerception()}
            automaticValue={getCalculatedPassivePerception(character)}
            adjustment={getStatAdjustment(character, "passivePerceptionAdjustment")}
            onChange={(value) => updateDerivedStat("passive_perception", value, getCalculatedPassivePerception)}
          />
          <CompactNumberField label="Exaustão" value={sheet.stats.exhaustion ?? 0} min={0} max={6} onChange={setExhaustion} />
          <ReadOnlyStat label="Proficiência" value={formatSigned(proficiency)} />
          <button
            type="button"
            className="min-h-16 rounded-lg border border-border bg-bg-subtle px-2 py-2 text-center transition-colors hover:border-accentBorder hover:bg-accentBg"
            title={rollModifierHint()}
            onClick={(event) =>
              requestD20Roll({
                characterId,
                label: "Iniciativa",
                source: { type: "initiative" },
                mode: rollModeFromEvent(event.nativeEvent),
              })
            }
          >
            <div className="text-[10px] uppercase tracking-wide text-textMuted">Iniciativa</div>
            <div className="mt-1 text-sm font-bold text-textH">Rolar</div>
          </button>
          <button
            type="button"
            aria-pressed={sheet.stats.inspiration ?? false}
            onClick={() => setInspiration(!(sheet.stats.inspiration ?? false))}
            className={cn(
              "min-h-16 rounded-lg border px-2 py-2 text-center transition-colors",
              sheet.stats.inspiration ? "border-accentBorder bg-accentBg text-textH" : "border-border bg-bg-subtle text-textMuted hover:border-borderStrong",
            )}
          >
            <div className="text-[10px] uppercase tracking-wide">Inspiração</div>
            <div className="mt-1 text-sm font-bold text-textH">{sheet.stats.inspiration ? "Disponível" : "Gasta"}</div>
          </button>
        </div>
      </CompactSection>

      </div>
      <nav aria-label="Ferramentas de jogo" className="flex flex-wrap gap-1 rounded-lg border border-border bg-bg p-1">
        {playTabs.map(tab => (
          <button key={tab.id} type="button" aria-pressed={activePlayTab === tab.id}
            onClick={() => setPlayTab(tab.id)}
            className={cn("flex-1 whitespace-nowrap rounded-md px-2 py-2 text-xs font-semibold",
              activePlayTab === tab.id ? "bg-accentBg text-textH" : "text-textMuted hover:bg-bg-subtle hover:text-textH")}>
            {tab.label}
          </button>
        ))}
      </nav>
      <div hidden={activePlayTab !== "attacks"} className={activePlayTab === "attacks" ? "grid gap-2" : "hidden"}>
      <CompactSection title="Ataques e CDs">
        <div className="grid gap-3">
          <SpellcastingHandsWarning character={character} />

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">
                Armas equipadas
              </div>
              <button
                type="button"
                className="h-8 rounded-md border border-border bg-bg-subtle px-3 text-[11px] font-semibold text-textH transition-colors hover:border-accentBorder hover:bg-accentBg"
                onClick={() => setWeaponSwapOpen(true)}
              >
                Trocar Arma
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {character.get("equipment").weapons.length ? (
                character.get("equipment").weapons.map((weapon, index) => {
                  const attribute = getCharacterWeaponAttackAttribute(character, weapon)
                  const baseAttack = character.getEffectiveAttributeModifier(attribute) + (weapon.proficient && !isWeaponImprovisedGrip(weapon) ? proficiency : 0)
                  const attack = character.getEffectiveWeaponAttackBonus(weapon, baseAttack, attribute)
                  const damageBonus = character.getEffectiveWeaponDamageBonus(weapon, character.getEffectiveAttributeModifier(attribute), attribute)
                  return (
                    <CompactWeaponTile
                      key={`${weapon.id}-${index}`}
                      character={character}
                      weapon={weapon}
                      attack={attack}
                      damageBonus={damageBonus}
                      updateCharacter={updateCharacter}
                      onClick={() => setHandDialog({ itemId: weapon.id })}
                      onUnequip={() => unequipWeapon(weapon.id)}
                    />
                  )
                })
              ) : null}
              <CompactUnarmedTile character={character} />
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-textMuted">Magias</div>
            <div className="grid grid-cols-3 gap-2">
              {(["int", "wis", "cha"] as Attribute[]).map((attribute) => {
                const modifier = character.getEffectiveAttributeModifier(attribute)
                return (
                  <CharacterSheetSpellAttackTile
                    key={attribute}
                    label={attributeShort(attribute)}
                    attackBonus={formatSigned(character.getEffectiveSpellAttackBonus(attribute, modifier + proficiency))}
                    saveDc={character.getEffectiveSpellSaveDc(attribute, 8 + modifier + proficiency)}
                    onRoll={(event) => requestD20Roll({
                      characterId,
                      label: `Ataque mágico (${attributeShort(attribute)})`,
                      source: { type: "spell-attack", attribute },
                      mode: rollModeFromEvent(event.nativeEvent),
                    })}
                  />
                )
              })}
            </div>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {ATTRIBUTE_KEYS.map((attribute) => (
            <span key={attribute} className="rounded-full border border-border bg-bg px-2 py-1 text-[10px] text-text">
              CD {attributeShort(attribute)}{" "}
              {character.getEffectiveAbilitySaveDc(attribute, 8 + character.getEffectiveAttributeModifier(attribute) + proficiency)}
            </span>
          ))}
        </div>
      </CompactSection>

      </div>
      <div hidden={activePlayTab !== "actions"} className={activePlayTab === "actions" ? "min-w-0" : "hidden"}>
        <MinimalCharacterActions character={character} updateCharacter={updateCharacter} />
      </div>
      {magicActions && <div hidden={activePlayTab !== "magic"} className={activePlayTab === "magic" ? "min-w-0" : "hidden"}>{magicActions}</div>}
      <div hidden={activePlayTab !== "checks"} className={activePlayTab === "checks" ? "grid gap-2" : "hidden"}>
      <CompactSection title="Atributos">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {ATTRIBUTE_KEYS.map((attribute) => {
            const effectiveScore = character.getEffectiveAttribute(attribute)
            const automaticScore =
              automaticAttributeCharacter.getEffectiveAttribute(attribute)

            return (
              <CharacterSheetAttributeCard
                key={attribute}
                label={attributeShort(attribute)}
                value={effectiveScore}
                automaticValue={automaticScore}
                modifier={formatSigned(character.getEffectiveAbilityCheckBonus(attribute))}
                onChange={(value) => updateAttribute(attribute, value)}
                onRoll={(event) => requestD20Roll({
                  characterId,
                  label: `Teste de ${attributeShort(attribute)}`,
                  source: { type: "ability", attribute },
                  mode: rollModeFromEvent(event.nativeEvent),
                })}
              />
            )
          })}
        </div>
      </CompactSection>

      <CompactSection title="Testes de Resistência">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {SAVING_THROWS.map(({ attribute, label }) => {
            const proficient = character.isSavingThrowProficient(attribute)
            return (
              <CharacterSheetSaveCard
                key={attribute}
                label={attributeShort(attribute)}
                proficient={proficient}
                bonus={formatSigned(character.getSavingThrowBonus(attribute))}
                onToggle={() => toggleSavingThrow(attribute)}
                onRoll={(event) => requestD20Roll({
                  characterId,
                  label: `Resistência de ${label}`,
                  source: { type: "save", attribute },
                  mode: rollModeFromEvent(event.nativeEvent),
                })}
              />
            )
          })}
        </div>
      </CompactSection>

      <CompactSection title="Perícias">
        <CharacterSheetSkillSearch
          query={skillQuery}
          onQueryChange={setSkillQuery}
          hasQuery={Boolean(normalizedSkillQuery)}
          hasResults={matchingSkills.length > 0}
        >
          {matchingSkills.map((skill) => (
            <SelectSkillModule key={skill.key} character={character} updateCharacter={updateCharacter}
              skillKey={skill.key} label={skill.label} ability={skill.ability} profBonus={proficiency} />
          ))}
        </CharacterSheetSkillSearch>
      </CompactSection>

      </div>
      {resources && <div hidden={activePlayTab !== "resources"} className={activePlayTab === "resources" ? "min-w-0" : "hidden"}>{resources}</div>}
      {conditions && <div hidden={activePlayTab !== "conditions"} className={activePlayTab === "conditions" ? "min-w-0" : "hidden"}>{conditions}</div>}
      <HandItemActionsDialog character={character} state={handDialog} onClose={() => setHandDialog(null)} />
      <WeaponSwapDialog
        open={weaponSwapOpen}
        pocketWeapons={pocketWeapons}
        equippedWeapons={equippedWeapons}
        selectedPocketWeaponId={selectedPocketWeapon?.item.id ?? ""}
        selectedEquippedWeaponId={selectedEquippedWeapon?.id ?? ""}
        pocketsFull={character.get("equipment").pockets.length >= 8}
        onSelectedPocketWeaponChange={setSelectedPocketWeaponId}
        onSelectedEquippedWeaponChange={setSelectedEquippedWeaponId}
        onWield={wieldSelectedPocketWeapon}
        onStow={stowSelectedWeapon}
        onUnequip={unequipSelectedWeapon}
        onClose={() => setWeaponSwapOpen(false)}
      />
    </div>
  )
}

function CompactWeaponTile({ character, weapon, attack, damageBonus, updateCharacter, onClick, onUnequip }: {
  character: CharacterTemplate
  weapon: Weapon
  attack: number
  damageBonus: number
  updateCharacter: Props["updateCharacter"]
  onClick: () => void
  onUnequip: () => void
}) {
  const die = getWeaponDamageDie(weapon) ?? weapon.damage
  const damage = `${die.quantity}${die.sides}${damageBonus !== 0 ? ` ${formatSigned(damageBonus)}` : ""}`
  return <WeaponAttackTile
    name={weapon.name || "Arma"}
    hands={weapon.wieldedTwoHanded ? 2 : 1}
    improvised={isWeaponImprovisedGrip(weapon)}
    attackBonus={formatSigned(attack)}
    damage={damage}
    onOpen={onClick}
    onUnequip={onUnequip}
    onRollAttack={event => requestActionRoll({
      characterId: character.get("id"),
      source: { type: "weapon", weaponId: weapon.id },
      targetEntryId: getInitiativeRollSelection()?.entryId,
      mode: rollModeFromEvent(event.nativeEvent),
    })}
    onRollDamage={() => requestDamageRoll({
      characterId: character.get("id"),
      label: `${weapon.name || "Arma"} — dano`,
      source: { type: "weapon-damage", weaponId: weapon.id },
      targetEntryId: getInitiativeRollSelection()?.entryId,
    })}
    ammunition={<WeaponAmmunitionQuickControl character={character} weapon={weapon} updateCharacter={updateCharacter} />}
  />
}

function CompactUnarmedTile({ character }: { character: CharacterTemplate }) {
  const profile = getUnarmedAttackProfile(character)
  return <UnarmedAttackTile
    monkLevel={profile.monkLevel}
    attackBonus={formatSigned(profile.attack)}
    damage={formatUnarmedDamage(profile)}
    onRollAttack={event => requestActionRoll({
      characterId: character.get("id"),
      source: { type: "unarmed" },
      targetEntryId: getInitiativeRollSelection()?.entryId,
      mode: rollModeFromEvent(event.nativeEvent),
    })}
    onRollDamage={() => requestDamageRoll({
      characterId: character.get("id"),
      label: "Ataque desarmado — dano",
      source: { type: "unarmed-damage" },
      targetEntryId: getInitiativeRollSelection()?.entryId,
    })}
  />
}

function normalizeSearchText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim()
}