import { DamageBonusFilterFields } from "./DamageBonusFilterFields"
import { damageBonusFilterLabel, listDamageBonusEntries } from "../../../models/bonuses/DamageBonus"
import { useAbilityFormulaInputs } from "../abilities/AbilityFormulaInputContext"
import { abilityInputPreviewValues } from "../../../models/abilities/abilityManualInputs"
import { useState } from "react"
import { AttackRidersEditor } from "../abilities/AttackRidersEditor"
import { Plus, Pencil, Trash2, X } from "lucide-react"

import { Button } from "../../../components/ui/Button"
import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import type {
  Bonus,
  BonusCollection,
  BonusTarget,
  DamageBonusFilter,
  OnUseHpEffect,
  ScopedBonusKey,
} from "../../../models/bonuses/Bonus"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import {
  DAMAGE_TYPE_OPTIONS,
  damageAffinityLabel,
  damageTypeLabel,
  type DamageAffinity,
  type DamageAffinityKind,
  type DamageAffinityQualifier,
  type DamageType,
} from "../../../models/combat/Damage"
import type { Equipment } from "../../../models/items/equipment/EquipmentSlot"
import type { Itemmable } from "../../../models/items/item"
import type { Attribute } from "../../../models/sheet/Attribute"
import type { Skill } from "../../../models/sheet/Skills"
import { FormulaVariablePicker } from "../../customSystems/FormulaVariablePicker"
import { listCharacterFormulaVariables } from "../../../lib/customSystems/CharacterFormulaVariables"
import { validateCharacterSheetFormula } from "../../../lib/customSystems/CharacterSheetFormula"
import { attributeShort } from "../../../lib/attributeShorts"
import { validateBonusRollDiceExpression } from "../../../models/bonuses/BonusRoll"

const ATTRIBUTES: Array<{ value: Attribute; label: string }> = [
  { value: "str", label: "FOR" },
  { value: "dex", label: "DES" },
  { value: "con", label: "CON" },
  { value: "int", label: "INT" },
  { value: "wis", label: "SAB" },
  { value: "cha", label: "CAR" },
]

const SKILLS: Array<{ value: Skill; label: string }> = [
  { value: "acrobatics", label: "Acrobacia" },
  { value: "arcana", label: "Arcanismo" },
  { value: "athletics", label: "Atletismo" },
  { value: "animalHandling", label: "Lidar com Animais" },
  { value: "performance", label: "Atuação" },
  { value: "deception", label: "Enganação" },
  { value: "stealth", label: "Furtividade" },
  { value: "history", label: "História" },
  { value: "intimidation", label: "Intimidação" },
  { value: "insight", label: "Intuição" },
  { value: "investigation", label: "Investigação" },
  { value: "medicine", label: "Medicina" },
  { value: "nature", label: "Natureza" },
  { value: "perception", label: "Percepção" },
  { value: "persuasion", label: "Persuasão" },
  { value: "sleightOfHand", label: "Prestidigitação" },
  { value: "religion", label: "Religião" },
  { value: "survival", label: "Sobrevivência" },
]

const TARGET_OPTIONS: Array<{ value: BonusTarget; label: string }> = [
  { value: "armorClass", label: "Classe de Armadura" },
  { value: "initiative", label: "Iniciativa" },
  { value: "maxHp", label: "HP máximo" },
  { value: "temporaryHp", label: "HP temporário" },
  { value: "passivePerception", label: "Percepção passiva" },
  { value: "damageAffinity", label: "Afinidade a dano" },
  { value: "attackBonus", label: "Ataques — global" },
  { value: "weaponAttackBonus", label: "Ataques com arma" },
  { value: "spellAttackBonus", label: "Ataques mágicos" },
  { value: "generalTestBonus", label: "Testes gerais" },
  { value: "abilityCheckBonus", label: "Testes de habilidade — todos" },
  { value: "abilityCheckAttributeBonus", label: "Testes de habilidade — atributo" },
  { value: "skillCheckBonus", label: "Testes de habilidade — perícia" },
  { value: "savingThrowBonus", label: "Testes de resistência — global" },
  { value: "savingThrowAttributeBonus", label: "Testes de resistência — atributo" },
  { value: "saveDcBonus", label: "CD — global" },
  { value: "spellSaveDcBonus", label: "CD de magias" },
  { value: "abilitySaveDcBonus", label: "CD de habilidades" },
  { value: "damageBonus", label: "Dano" },
  { value: "speed", label: "Velocidade" },
  { value: "attribute", label: "Valor de atributo" },
  { value: "attributeModifier", label: "Modificador de atributo" },
]

const SCOPED_TARGETS = new Set<BonusTarget>([
  "weaponAttackBonus",
  "spellAttackBonus",
  "abilityCheckAttributeBonus",
  "savingThrowAttributeBonus",
  "weaponDamageBonus",
  "spellDamageBonus",
  "spellSaveDcBonus",
  "abilitySaveDcBonus",
])

function isScopedTarget(target: BonusTarget): target is ScopedBonusKey {
  return SCOPED_TARGETS.has(target)
}

export function EquipmentBonusesFields({
  item,
  onUpdate,
}: {
  item: Itemmable
  onUpdate: (updater: (item: Itemmable) => Itemmable) => void
}) {
  const equipment = item as Equipment

  return (
    <BonusesFields
      bonuses={equipment.bonuses ?? {}}
      description={item.equipSlot === "weapon" ? "Bônus de ataque e dano desta arma se aplicam somente a ela." : "Bônus aplicados enquanto o item estiver equipado."}
      onChange={(bonuses) =>
        onUpdate((current) => ({
          ...(current as Equipment),
          bonuses,
        }))
      }
      owningWeapon={item.equipSlot === "weapon" ? { id: item.id, name: item.name } : undefined}
    />
  )
}

export function BonusesFields({
  bonuses,
  onChange,
  description = "Bônus aplicados enquanto esta habilidade estiver disponível.",
  character,
  owningWeapon,
  allowOnUseHp = false,
  onlyOnUseHp = false,
}: {
  bonuses: BonusCollection
  onChange: (bonuses: BonusCollection) => void
  description?: string
  character?: CharacterTemplate
  owningWeapon?: { id: string; name: string }
  allowOnUseHp?: boolean
  onlyOnUseHp?: boolean
}) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const entries = flattenBonuses(bonuses)
  const editingEntry = entries.find(entry => entry.id === editingId)

  return (
    <section className="grid gap-3 rounded-xl border border-border bg-bg-subtle p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-textH">Modificadores</div>
          <div className="mt-0.5 text-[11px] leading-4 text-textMuted">
            {description}
          </div>
        </div>

        <Button size="sm" variant="secondary" onClick={() => { setEditingId(null); setDialogOpen(true) }}>
          <Plus className="h-4 w-4" />
          Bônus
        </Button>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-bg px-3 py-4 text-center text-xs text-textMuted">
          Nenhum bônus configurado.
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center gap-2 rounded-full border border-border bg-bg py-1 pl-3 pr-1 text-xs text-textH"
            >
              <span>{entry.label}</span>
              <button type="button" aria-label={`Editar ${entry.label}`} onClick={() => { setEditingId(entry.id); setDialogOpen(true) }} className="flex h-6 w-6 items-center justify-center rounded-full text-textMuted hover:bg-accentBg hover:text-accent"><Pencil className="h-3.5 w-3.5" /></button>
              <button
                type="button"
                aria-label={`Remover ${entry.label}`}
                onClick={() => onChange(entry.remove(bonuses))}
                className="flex h-6 w-6 items-center justify-center rounded-full text-textMuted hover:bg-dangerBg hover:text-danger"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {!onlyOnUseHp ? <AttackRidersEditor
        riders={bonuses.attackRiders ?? []}
        character={character}
        onChange={attackRiders => onChange({ ...bonuses, attackRiders })}
      /> : null}
      <AddBonusDialog
        key={`${editingId ?? "new"}:${dialogOpen}`}
        initialEntry={editingEntry?.initialEntry}
        open={dialogOpen}
        character={character}
        owningWeapon={owningWeapon}
        allowOnUseHp={allowOnUseHp}
        onlyOnUseHp={onlyOnUseHp}
        onClose={() => { setDialogOpen(false); setEditingId(null) }}
        onAdd={(entry) => {
          if (editingEntry) {
            onChange(editingEntry.update(bonuses, entry))
          } else if (entry.target === "damageAffinity") {
            onChange({
              ...bonuses,
              damageAffinities: [
                ...(bonuses.damageAffinities ?? []),
                entry.affinity,
              ],
            })
          } else if (entry.target === "onUseHp") {
            onChange({ ...bonuses, onUseHp: [...(bonuses.onUseHp ?? []), entry.effect] })
          } else if (entry.target === "attribute" || entry.target === "attributeModifier") {
            onChange({
              ...bonuses,
              [entry.target]: [
                ...(bonuses[entry.target] ?? []),
                { attribute: entry.attribute, bonus: entry.bonus },
              ],
            })
          } else if (entry.target === "skillCheckBonus") {
            onChange({
              ...bonuses,
              skillCheckBonus: [
                ...(bonuses.skillCheckBonus ?? []),
                { skill: entry.scopeSkill, bonus: entry.bonus },
              ],
            })
          } else if (isScopedTarget(entry.target)) {
            onChange({
              ...bonuses,
              [entry.target]: [
                ...(bonuses[entry.target] ?? []),
                { attribute: entry.scopeAttribute, ...((entry.target === "weaponAttackBonus" || entry.target === "weaponDamageBonus") && entry.scopeWeaponId ? { weaponId: entry.scopeWeaponId } : {}), bonus: entry.bonus },
              ],
            })
          } else {
            onChange({
              ...bonuses,
              [entry.target]: [...(bonuses[entry.target] ?? []), entry.bonus],
            })
          }
          setDialogOpen(false)
          setEditingId(null)
        }}
      />
    </section>
  )
}

type FlatBonusEntry = {
  initialEntry: AddBonusEntry
  update: (bonuses: BonusCollection, entry: AddBonusEntry) => BonusCollection
  id: string
  label: string
  remove: (bonuses: BonusCollection) => BonusCollection
}

export function flattenBonuses(
  bonuses: BonusCollection,
): FlatBonusEntry[] {
  const entries: FlatBonusEntry[] = listDamageBonusEntries(bonuses).map(entry => ({
    id: entry.id, initialEntry: { target: "damageBonus", attribute: "str", bonus: entry.bonus }, remove: entry.remove,
    update: (current, next) => next.target === "damageBonus" ? entry.update(current, next.bonus) : current,
    label: `Dano · ${damageBonusFilterLabel(entry.bonus.damageFilter)}: ${formatBonus(entry.bonus)}`,
  }))
  ;(bonuses.onUseHp ?? []).forEach((effect, index) => {
    const value = effect.bonus.roll?.dice ?? effect.bonus.formula?.trim() ?? String(effect.bonus.value)
    const detail = effect.kind === "damage" ? ` (${damageTypeLabel(effect.damageType ?? "fire")})` : ""
    entries.push({
      id: `onUseHp-${index}`,
      initialEntry: { target: "onUseHp", effect },
      update: (current, next) => next.target === "onUseHp" ? {
        ...current,
        onUseHp: (current.onUseHp ?? []).map((saved, i) => i === index ? { ...saved, ...next.effect } : saved),
      } : current,
      label: `${effect.kind === "heal" ? "Cura" : "Dano"} ao usar${detail}: ${value}`,
      remove: (current) => ({
        ...current,
        onUseHp: (current.onUseHp ?? []).filter((_, currentIndex) => currentIndex !== index),
      }),
    })
  })

  for (const option of TARGET_OPTIONS) {
    if (option.value === "damageBonus") continue
    if (option.value === "damageAffinity") {
      const values = bonuses.damageAffinities ?? []
      values.forEach((affinity, index) => {
        const qualifier = affinity.qualifier === "magical"
          ? "mágico"
          : affinity.qualifier === "nonmagical"
            ? "não mágico"
            : "qualquer origem"
        entries.push({
          id: `damageAffinity-${index}`,
          initialEntry: { target: "damageAffinity", affinity },
          update: (current, next) => next.target === "damageAffinity" ? {
            ...current,
            damageAffinities: (current.damageAffinities ?? []).map((saved, i) => i === index ? { ...saved, ...next.affinity } : saved),
          } : current,
          label: `${damageAffinityLabel(affinity.kind)} a ${damageTypeLabel(affinity.damageType)} — ${qualifier}`,
          remove: (current) => ({
            ...current,
            damageAffinities: (current.damageAffinities ?? []).filter(
              (_, currentIndex) => currentIndex !== index,
            ),
          }),
        })
      })
      continue
    }

    const target = option.value as Exclude<BonusTarget, "damageAffinity">

    if (target === "attribute" || target === "attributeModifier") {
      const values = bonuses[target] ?? []
      values.forEach((entry, index) => {
        entries.push({
          id: `${target}-${index}`,
          initialEntry: { target, attribute: entry.attribute, bonus: entry.bonus },
          update: (current, next) => next.target === target ? {
            ...current,
            [target]: (current[target] ?? []).map((saved, i) => i === index ? { ...saved, attribute: next.attribute, bonus: next.bonus } : saved),
          } : current,
          label: `${option.label} ${attributeShort(entry.attribute)}: ${formatBonus(entry.bonus)}`,
          remove: (current) => ({
            ...current,
            [target]: (current[target] ?? []).filter(
              (_, currentIndex) => currentIndex !== index,
            ),
          }),
        })
      })
      continue
    }

    if (target === "skillCheckBonus") {
      const values = bonuses.skillCheckBonus ?? []
      values.forEach((entry, index) => {
        const scope = entry.skill
          ? ` ${SKILLS.find((skill) => skill.value === entry.skill)?.label ?? entry.skill}`
          : " — todas as perícias"
        entries.push({
          id: `${target}-${index}`,
          initialEntry: { target, attribute: "str", scopeSkill: entry.skill, bonus: entry.bonus },
          update: (current, next) => next.target === target ? {
            ...current,
            skillCheckBonus: (current.skillCheckBonus ?? []).map((saved, i) => i === index ? { ...saved, skill: next.scopeSkill, bonus: next.bonus } : saved),
          } : current,
          label: `${option.label}${scope}: ${formatBonus(entry.bonus)}`,
          remove: (current) => ({
            ...current,
            skillCheckBonus: (current.skillCheckBonus ?? []).filter(
              (_, currentIndex) => currentIndex !== index,
            ),
          }),
        })
      })
      continue
    }

    if (isScopedTarget(target)) {
      const values = bonuses[target] ?? []
      values.forEach((entry, index) => {
        const scope = entry.attribute
          ? ` ${attributeShort(entry.attribute)}`
          : " — todos os atributos"
        entries.push({
          id: `${target}-${index}`,
          initialEntry: { target, attribute: "str", scopeAttribute: entry.attribute, scopeWeaponId: entry.weaponId, bonus: entry.bonus },
          update: (current, next) => next.target === target ? {
            ...current,
            [target]: (current[target] ?? []).map((saved, i) => i === index ? {
              ...saved, attribute: next.scopeAttribute, weaponId: next.scopeWeaponId, bonus: next.bonus,
            } : saved),
          } : current,
          label: `${option.label}${scope}${entry.weaponId ? ` — arma ${entry.weaponId}` : ""}: ${formatBonus(entry.bonus)}`,
          remove: (current) => ({
            ...current,
            [target]: (current[target] ?? []).filter(
              (_, currentIndex) => currentIndex !== index,
            ),
          }),
        })
      })
      continue
    }

    const values = bonuses[target] ?? []
    values.forEach((bonus, index) => {
      entries.push({
        id: `${target}-${index}`,
        initialEntry: { target, attribute: "str", bonus },
        update: (current, next) => next.target === target ? {
          ...current,
          [target]: (current[target] ?? []).map((saved, i) => i === index ? next.bonus : saved),
        } : current,
        label: `${option.label}: ${formatBonus(bonus)}`,
        remove: (current) => ({
          ...current,
          [target]: (current[target] ?? []).filter(
            (_, currentIndex) => currentIndex !== index,
          ),
        }),
      })
    })
  }

  return entries
}

function formatBonus(bonus: Bonus): string {
  const value = bonus.formula?.trim() || String(bonus.value)
  if (bonus.type === "flat") return `definir ${value}`
  if (bonus.type === "sub") return `- (${value})`
  return `+ (${value})`
}

type BonusDialogTarget = BonusTarget | "onUseDamage" | "onUseHeal"

type AddBonusEntry =
  | {
      target: "damageAffinity"
      affinity: DamageAffinity
    }
  | {
      target: "onUseHp"
      effect: OnUseHpEffect
    }
  | {
      target: Exclude<BonusTarget, "damageAffinity">
      attribute: Attribute
      scopeAttribute?: Attribute
      scopeSkill?: Skill
      scopeWeaponId?: string
      bonus: Bonus
    }

function AddBonusDialog({
  open,
  initialEntry,
  character,
  owningWeapon,
  allowOnUseHp = false,
  onlyOnUseHp = false,
  onClose,
  onAdd,
}: {
  initialEntry?: AddBonusEntry
  open: boolean
  character?: CharacterTemplate
  owningWeapon?: { id: string; name: string }
  allowOnUseHp?: boolean
  onlyOnUseHp?: boolean
  onClose: () => void
  onAdd: (entry: AddBonusEntry) => void
}) {
  const manualInputs = useAbilityFormulaInputs()
  const initialHp = initialEntry?.target === "onUseHp" ? initialEntry.effect : undefined
  const initialAffinity = initialEntry?.target === "damageAffinity" ? initialEntry.affinity : undefined
  const initialBonus = initialEntry && initialEntry.target !== "damageAffinity"
    ? initialEntry.target === "onUseHp" ? initialEntry.effect.bonus : initialEntry.bonus
    : undefined
  const initialNumeric = initialEntry && initialEntry.target !== "damageAffinity" && initialEntry.target !== "onUseHp" ? initialEntry : undefined
  const [target, setTarget] = useState<BonusDialogTarget>(
    initialEntry?.target === "onUseHp" ? initialEntry.effect.kind === "heal" ? "onUseHeal" : "onUseDamage"
      : initialEntry?.target ?? (onlyOnUseHp ? "onUseDamage" : "armorClass"),
  )
  const [attribute, setAttribute] = useState<Attribute>(initialNumeric?.attribute ?? "str")
  const [scopeAttribute, setScopeAttribute] = useState<"all" | Attribute>(initialNumeric?.scopeAttribute ?? "all")
  const [scopeSkill, setScopeSkill] = useState<"all" | Skill>(initialNumeric?.scopeSkill ?? "all")
  const [scopeWeaponId, setScopeWeaponId] = useState(initialNumeric?.scopeWeaponId ?? "all")
  const [damageFilter, setDamageFilter] = useState<DamageBonusFilter>(initialBonus?.damageFilter ?? (owningWeapon ? { scope: "weapon" } : { scope: "all" }))
  const [type, setType] = useState<Bonus["type"]>(initialBonus?.type ?? "add")
  const [value, setValue] = useState(initialBonus?.value ?? 1)
  const [useFormula, setUseFormula] = useState(Boolean(initialBonus?.formula?.trim()))
  const [formula, setFormula] = useState(initialBonus?.formula ?? "")
  const [damageType, setDamageType] = useState<DamageType>(initialHp?.damageType ?? initialAffinity?.damageType ?? "fire")
  const [useDice, setUseDice] = useState(Boolean(initialHp?.bonus.roll))
  const [dice, setDice] = useState(initialHp?.bonus.roll?.dice ?? "1d6")
  const [ignoreResistance, setIgnoreResistance] = useState(Boolean(initialHp?.ignoreResistance))
  const [magical, setMagical] = useState(Boolean(initialHp?.magical))
  const [bypassTemporaryHp, setBypassTemporaryHp] = useState(Boolean(initialHp?.bypassTemporaryHp))
  const [affinityKind, setAffinityKind] = useState<DamageAffinityKind>(initialAffinity?.kind ?? "resistance")
  const [affinityQualifier, setAffinityQualifier] = useState<DamageAffinityQualifier>(initialAffinity?.qualifier ?? "any")

  if (!open) return null

  const isDamageAffinity = target === "damageAffinity"
  const isHpOnUse = target === "onUseDamage" || target === "onUseHeal"
  const diceError = isHpOnUse && useDice ? validateBonusRollDiceExpression(dice) : undefined
  const needsAttribute =
    target === "attribute" || target === "attributeModifier"
  const supportsAttributeScope = !isHpOnUse && isScopedTarget(target as BonusTarget)
  const supportsSkillScope = target === "skillCheckBonus"
  const formulaError = !isDamageAffinity && !useDice && useFormula
    ? validateCharacterSheetFormula(formula, character, abilityInputPreviewValues(manualInputs))
    : undefined

  function close() {
    setDamageFilter(owningWeapon ? { scope: "weapon" } : { scope: "all" })
    setTarget(onlyOnUseHp ? "onUseDamage" : "armorClass")
    setAttribute("str")
    setScopeAttribute("all")
    setScopeSkill("all")
    setScopeWeaponId("all")
    setType("add")
    setValue(1)
    setUseFormula(false)
    setFormula("")
    setDamageType("fire")
    setUseDice(false)
    setDice("1d6")
    setIgnoreResistance(false)
    setMagical(false)
    setBypassTemporaryHp(false)
    setAffinityKind("resistance")
    setAffinityQualifier("any")
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-border bg-bg-elevated p-4 shadow-theme-lg"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
          <div>
            <h2 className="text-base font-semibold text-textH">{initialEntry ? "Editar bônus" : "Adicionar bônus"}</h2>
            <p className="mt-1 text-xs text-textMuted">
              Escolha o valor afetado e como o modificador será aplicado.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={close}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-textMuted hover:bg-bg-subtle hover:text-textH"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid gap-3 py-4">
          <label className="grid gap-1">
            <span className="text-xs font-medium text-textH">Afeta</span>
            <Select aria-label="Afeta" disabled={Boolean(initialEntry)} value={target} onChange={(event) => setTarget(event.target.value as BonusDialogTarget)}>
              {(!onlyOnUseHp || initialNumeric || initialAffinity) ? TARGET_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              )) : null}
              {(allowOnUseHp || initialHp) ? <option value="onUseDamage">Dano (ao usar a habilidade)</option> : null}
              {(allowOnUseHp || initialHp) ? <option value="onUseHeal">Cura (ao usar a habilidade)</option> : null}
            </Select>
          </label>

          {isHpOnUse ? (
            <div className="grid gap-3">
              <p className="text-[11px] text-textMuted">
                Efeito instantâneo aplicado ao personagem que usa a habilidade, uma vez por ativação.
              </p>
              {target === "onUseDamage" ? (
                <>
                  <label className="grid gap-1 text-xs text-textMuted">
                    Tipo de dano
                    <Select value={damageType} onChange={event => setDamageType(event.target.value as DamageType)}>
                      {DAMAGE_TYPE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </Select>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-textH">
                    <input type="checkbox" checked={magical} onChange={event => setMagical(event.target.checked)} />
                    Dano mágico (para resistências a dano não mágico)
                  </label>
                  <label className="flex items-center gap-2 text-xs text-textH">
                    <input type="checkbox" checked={ignoreResistance} onChange={event => setIgnoreResistance(event.target.checked)} />
                    Ignorar resistência, imunidade e vulnerabilidade
                  </label>
                  <label className="flex items-center gap-2 text-xs text-textH">
                    <input type="checkbox" checked={bypassTemporaryHp} onChange={event => setBypassTemporaryHp(event.target.checked)} />
                    Descontar diretamente dos PV (ignorar PV temporários)
                  </label>
                </>
              ) : null}
              <label className="flex items-center gap-2 text-xs text-textH">
                <input type="checkbox" checked={useDice} onChange={event => setUseDice(event.target.checked)} />
                Rolar dados ao ativar
              </label>
              {useDice ? (
                <label className="grid gap-1 text-xs text-textMuted">
                  Dados
                  <Input value={dice} placeholder="1d6" onChange={event => setDice(event.target.value)} />
                  {diceError ? <span className="text-danger">{diceError}</span> : null}
                </label>
              ) : (
                <>
                  <label className="flex items-center gap-2 text-xs text-textH">
                    <input type="checkbox" checked={useFormula} onChange={event => setUseFormula(event.target.checked)} />
                    Calcular valor por fórmula
                  </label>
                  {useFormula ? (
                    <div className="grid gap-2 text-xs text-textMuted">
                      <label className="grid gap-1">Fórmula
                        <Input value={formula} onChange={event => setFormula(event.target.value)} />
                      </label>
                      <FormulaVariablePicker
                        variables={[...listCharacterFormulaVariables(character), ...manualInputs.map(input => ({ path: `input.${input.id}`, label: input.label, valueType: "number" as const }))]}
                        onSelect={path => setFormula(current => current ? current + " " + path : path)} />
                      {formulaError ? <span className="text-danger">{formulaError}</span> : null}
                    </div>
                  ) : (
                    <label className="grid gap-1 text-xs text-textMuted">
                      Valor fixo
                      <Input type="number" min={0} value={value} onChange={event => setValue(Math.max(0, Number(event.target.value) || 0))} />
                    </label>
                  )}
                </>
              )}
            </div>
          ) : isDamageAffinity ? (
            <div className="grid gap-3">
              <label className="grid gap-1">
                <span className="text-xs font-medium text-textH">Afinidade</span>
                <Select
                  value={affinityKind}
                  onChange={(event) => setAffinityKind(event.target.value as DamageAffinityKind)}
                >
                  <option value="resistance">Resistência</option>
                  <option value="immunity">Imunidade</option>
                  <option value="vulnerability">Vulnerabilidade</option>
                </Select>
              </label>

              <label className="grid gap-1">
                <span className="text-xs font-medium text-textH">Tipo de dano</span>
                <Select
                  value={damageType}
                  onChange={(event) => setDamageType(event.target.value as DamageType)}
                >
                  {DAMAGE_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </Select>
              </label>

              <label className="grid gap-1">
                <span className="text-xs font-medium text-textH">Origem</span>
                <Select
                  value={affinityQualifier}
                  onChange={(event) => setAffinityQualifier(event.target.value as DamageAffinityQualifier)}
                >
                  <option value="any">Qualquer origem</option>
                  <option value="nonmagical">Somente não mágico</option>
                  <option value="magical">Somente mágico</option>
                </Select>
              </label>

              <p className="text-[11px] leading-5 text-textMuted">
                Em habilidades e condições, esta afinidade só vale enquanto os benefícios da fonte estiverem ativos.
              </p>
            </div>
          ) : (
            <>
              {target === "damageBonus" ? <DamageBonusFilterFields filter={damageFilter} onChange={setDamageFilter} character={character} owningWeapon={owningWeapon} /> : null}
              {needsAttribute ? (
                <label className="grid gap-1">
                  <span className="text-xs font-medium text-textH">Atributo</span>
                  <Select value={attribute} onChange={(event) => setAttribute(event.target.value as Attribute)}>
                    {ATTRIBUTES.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </Select>
                </label>
              ) : null}

              {supportsAttributeScope ? (
                <label className="grid gap-1">
                  <span className="text-xs font-medium text-textH">Limitar ao atributo</span>
                  <Select
                    value={scopeAttribute}
                    onChange={(event) =>
                      setScopeAttribute(event.target.value as "all" | Attribute)
                    }
                  >
                    <option value="all">Todos os atributos</option>
                    {ATTRIBUTES.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </Select>
                </label>
              ) : null}

              {(target === "weaponAttackBonus" || target === "weaponDamageBonus") && owningWeapon ? (
                <label className="grid gap-1">
                  <span className="text-xs font-medium text-textH">Limitar à arma</span>
                  <Select value={owningWeapon.id} disabled>
                    <option value={owningWeapon.id}>{owningWeapon.name} (esta arma)</option>
                  </Select>
                </label>
              ) : null}
              {(target === "weaponAttackBonus" || target === "weaponDamageBonus") && character && !owningWeapon ? (
                <label className="grid gap-1">
                  <span className="text-xs font-medium text-textH">Limitar à arma</span>
                  <Select value={scopeWeaponId} onChange={(event) => setScopeWeaponId(event.target.value)}>
                    <option value="all">Todas as armas</option>
                    {(character.get("equipment").weapons ?? []).map((weapon) => (
                      <option key={weapon.id} value={weapon.id}>{weapon.name}</option>
                    ))}
                    {scopeWeaponId !== "all" && !(character.get("equipment").weapons ?? []).some(weapon => weapon.id === scopeWeaponId) ? (
                      <option value={scopeWeaponId}>Arma selecionada (fora do equipamento)</option>
                    ) : null}
                  </Select>
                </label>
              ) : null}

              {supportsSkillScope ? (
                <label className="grid gap-1">
                  <span className="text-xs font-medium text-textH">Limitar à perícia</span>
                  <Select
                    value={scopeSkill}
                    onChange={(event) =>
                      setScopeSkill(event.target.value as "all" | Skill)
                    }
                  >
                    <option value="all">Todas as perícias</option>
                    {SKILLS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </Select>
                </label>
              ) : null}

              <label className="flex items-center gap-2 text-xs font-medium text-textH">
                <input
                  type="checkbox"
                  checked={useFormula}
                  onChange={(event) => setUseFormula(event.target.checked)}
                />
                Calcular o valor por fórmula
              </label>

              <div className="grid grid-cols-[1fr_120px] gap-2">
                <label className="grid gap-1">
                  <span className="text-xs font-medium text-textH">Operação</span>
                  <Select value={type} onChange={(event) => setType(event.target.value as Bonus["type"])}>
                    <option value="add">Somar</option>
                    <option value="sub">Subtrair</option>
                    <option value="flat">Definir valor</option>
                  </Select>
                </label>
                {!useFormula ? (
                  <label className="grid gap-1">
                    <span className="text-xs font-medium text-textH">Valor</span>
                    <Input type="number" value={value} onChange={(event) => setValue(Number(event.target.value) || 0)} />
                  </label>
                ) : null}
              </div>

              {useFormula ? (
                <div className="grid gap-2">
                  <label className="grid gap-1">
                    <span className="text-xs font-medium text-textH">Fórmula</span>
                    <Input
                      value={formula}
                      placeholder="Ex.: character.level * 2 + character.proficiencyBonus"
                      onChange={(event) => setFormula(event.target.value)}
                    />
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <FormulaVariablePicker
                      variables={[...listCharacterFormulaVariables(character), ...manualInputs.map(input => ({ path: `input.${input.id}`, label: input.label, valueType: "number" as const }))]}
                      onSelect={(path) => setFormula((current) => current ? current + " " + path : path)}
                    />
                    {formulaError ? (
                      <span className="text-xs text-danger">{formulaError}</span>
                    ) : (
                      <span className="text-xs text-success">Fórmula válida</span>
                    )}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button variant="secondary" onClick={close}>Cancelar</Button>
          <Button
            variant="primary"
            disabled={Boolean(formulaError || diceError)}
            onClick={() => {
              if (isDamageAffinity) {
                onAdd({
                  target: "damageAffinity",
                  affinity: {
                    kind: affinityKind,
                    damageType,
                    qualifier: affinityQualifier,
                  },
                })
                return
              }

              if (isHpOnUse) {
                onAdd({
                  target: "onUseHp",
                  effect: {
                    ...initialHp,
                    kind: target === "onUseHeal" ? "heal" : "damage",
                    bonus: {
                      ...initialBonus,
                      type: "add",
                      value: Math.max(0, value),
                      formula: !useDice && useFormula ? formula.trim() : undefined,
                      roll: useDice ? { ...initialBonus?.roll, mode: initialBonus?.roll?.mode ?? "automatic", dice: dice.trim() } : undefined,
                    },
                    damageType: target === "onUseDamage" ? damageType : undefined,
                    magical: target === "onUseDamage" ? magical : undefined,
                    ignoreResistance: target === "onUseDamage" ? ignoreResistance : undefined,
                    bypassTemporaryHp: target === "onUseDamage" ? bypassTemporaryHp : undefined,
                  },
                })
                return
              }

              onAdd({
                target: target as Exclude<BonusTarget, "damageAffinity">,
                attribute,
                scopeAttribute: scopeAttribute === "all" ? undefined : scopeAttribute,
                scopeSkill: scopeSkill === "all" ? undefined : scopeSkill,
                scopeWeaponId: scopeWeaponId === "all" ? undefined : scopeWeaponId,
                bonus: {
                  ...initialBonus,
                  ...(target === "damageBonus" ? { damageFilter } : {}),
                  type,
                  value: initialEntry ? value : target === "damageBonus" ? value : Math.abs(value),
                  formula: useFormula ? formula.trim() : undefined,
                },
              })
            }}
          >
            {initialEntry ? "Salvar bônus" : "Adicionar"}
          </Button>
        </div>
      </div>
    </div>
  )
}