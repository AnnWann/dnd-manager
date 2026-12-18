import type { Spell, SpellDamageComponent, SpellNumericScaling, SpellResolution } from "./Spell.js"
import type { MagicCircleLevel } from "./spellDefinitions.js"
import type { DieSides } from "../../dice/Die.js"
import type { Attribute } from "../../sheet/Attribute.js"
import type { ClassName } from "../../sheet/Class.js"
import { SPELL_CLASS_OPTIONS } from "../../../contexts/consts.js"
import { DAMAGE_TYPE_OPTIONS } from "../../combat/Damage.js"

export function newSpell(): Spell {
  return {
    index: crypto.randomUUID(),
    name: "",
    description: "",
    higherLevelText: "",
    homebrew: true,

    slotLevel: 0,
    school: "evocation",
    classes: [],

    rollMode: [],
    resolution: {
      roll: { type: "none" },
      damage: [],
    },

    castingTime: {
      value: 1,
      type: "action",
    },

    range: {
      origin: "target",
      distance: 0,
    },

    duration: {
      value: 0,
      unit: "instantaneous",
    },

    concentration: false,
    ritual: false,
    components: [],

    targeting: {
      kind: "special",
      targetsSelf: false,
      hasAttackRoll: false,
      hasSavingThrow: false,
      affectsArea: false,
    },

    effects: [],
  }
}


export function parseSpellJson(
  text: string,
  current: Pick<Spell, "index" | "homebrew" | "rebalanced">,
  normalizeAppearance?: (value: unknown) => Spell["appearance"],
): Spell {
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    throw new Error("O conteúdo não é um JSON válido.")
  }
  if (!isRecord(parsed)) {
    throw new Error("A magia precisa ser um objeto JSON.")
  }

  const base = newSpell()
  const name = stringField(parsed.name, "name", true)
  const slotLevel = integerInRange(parsed.slotLevel, "slotLevel", 0, 9)
  const school = stringField(parsed.school, "school", true)
  const classes = stringArray(parsed.classes, "classes").filter((className) =>
    SPELL_CLASS_OPTIONS.some((entry) => entry.value === className),
  ) as ClassName[]

  const castingTime = parseCastingTime(parsed.castingTime, base.castingTime)
  const range = parseRange(parsed.range, base.range)
  const duration = parseDuration(parsed.duration, base.duration)
  const components = stringArray(parsed.components, "components").filter(
    (entry): entry is "V" | "S" | "M" =>
      entry === "V" || entry === "S" || entry === "M",
  )
  const resolution = parseResolution(parsed.resolution)
  const firstDamage = resolution.damage?.[0]
  const targeting = buildTargetingFromJson(parsed.targeting, resolution, range)

  return {
    ...base,
    index: current.index,
    homebrew: current.homebrew,
    rebalanced: current.rebalanced,
    appearance: normalizeAppearance?.(parsed.appearance),
    name,
    description: optionalString(parsed.description) ?? "",
    higherLevelText: optionalString(parsed.higherLevelText) ?? "",
    displayName: optionalString(parsed.displayName),
    headcanon: optionalString(parsed.headcanon),
    slotLevel: slotLevel as MagicCircleLevel,
    school,
    classes,
    castingTime,
    range,
    duration,
    concentration: Boolean(parsed.concentration),
    ritual: Boolean(parsed.ritual),
    components,
    material: components.includes("M")
      ? optionalString(parsed.material)
      : undefined,
    resourceCost: parseResourceCost(parsed.resourceCost),
    castDamageTypeChoices: Array.isArray(parsed.castDamageTypeChoices)
      ? DAMAGE_TYPE_OPTIONS.filter(option => (parsed.castDamageTypeChoices as unknown[]).includes(option.value)).map(option => option.value)
      : [],
    onCastAttackRiders: Array.isArray(parsed.onCastAttackRiders) ? structuredClone(parsed.onCastAttackRiders) as Spell["onCastAttackRiders"] : [],
    resolution,
    damageDice: firstDamage?.dice
      ? {
          quantity: Math.max(0, Math.trunc(firstDamage.dice.quantity)),
          sides: firstDamage.dice.sides,
        }
      : undefined,
    rollMode:
      resolution.roll.type === "attack"
        ? ["attack"]
        : resolution.roll.type === "save"
          ? ["save"]
          : [],
    targeting,
    effects: Array.isArray(parsed.effects)
      ? structuredClone(parsed.effects) as Spell["effects"]
      : [],
  }
}

function parseCastingTime(
  value: unknown,
  fallback: Spell["castingTime"],
): Spell["castingTime"] {
  if (!isRecord(value)) return fallback
  const allowed = ["action", "bonusAction", "reaction", "minute", "hour", "special"]
  const type = typeof value.type === "string" && allowed.includes(value.type)
    ? value.type as Spell["castingTime"]["type"]
    : fallback.type
  return {
    value: Math.max(0, finiteNumber(value.value, fallback.value)),
    type,
    reactionWhen: type === "reaction" ? optionalString(value.reactionWhen) : undefined,
    special: type === "special" ? optionalString(value.special) : undefined,
  }
}

function parseRange(value: unknown, fallback: Spell["range"]): Spell["range"] {
  if (!isRecord(value)) return fallback
  const origins = ["self", "touch", "point", "target", "ally", "enemy"]
  const origin =
    typeof value.origin === "string" && origins.includes(value.origin)
      ? value.origin as Spell["range"]["origin"]
      : fallback.origin
  const area = isRecord(value.area)
    ? {
        shape: parseAreaShape(value.area.shape),
        size: Math.max(0, finiteNumber(value.area.size, 0)),
      }
    : undefined
  return {
    origin,
    distance:
      origin === "self" || origin === "touch"
        ? 0
        : Math.max(0, finiteNumber(value.distance, fallback.distance)),
    area,
  }
}

function parseDuration(
  value: unknown,
  fallback: Spell["duration"],
): Spell["duration"] {
  if (!isRecord(value)) return fallback
  const units = [
    "instantaneous",
    "turn",
    "round",
    "minute",
    "hour",
    "day",
    "special",
    "untilDispelled",
    "short rest",
    "long rest",
    "permanent",
  ]
  const unit =
    typeof value.unit === "string" && units.includes(value.unit)
      ? value.unit as Spell["duration"]["unit"]
      : fallback.unit
  return {
    value: Math.max(0, finiteNumber(value.value, fallback.value)),
    unit,
  }
}

function parseResolution(value: unknown): SpellResolution {
  if (!isRecord(value)) return { roll: { type: "none" }, damage: [] }

  const rollRecord = isRecord(value.roll) ? value.roll : {}
  const rollType =
    rollRecord.type === "attack" || rollRecord.type === "save"
      ? rollRecord.type
      : "none"

  const roll: SpellResolution["roll"] =
    rollType === "attack"
      ? { type: "attack" }
      : rollType === "save"
        ? {
            type: "save",
            attribute: parseAttribute(rollRecord.attribute),
            onSuccess:
              rollRecord.onSuccess === "half" || rollRecord.onSuccess === "full"
                ? rollRecord.onSuccess
                : "none",
          }
        : { type: "none" }

  const damage = Array.isArray(value.damage)
    ? value.damage.map((entry, index) => parseDamage(entry, index, roll.type))
    : []

  const instances = isRecord(value.instances)
    ? {
        base: Math.max(1, Math.trunc(finiteNumber(value.instances.base, 1))),
        scaling: parseScaling(value.instances.scaling),
      }
    : undefined

  return {
    roll,
    instances,
    damage,
  }
}

function parseDamage(
  value: unknown,
  index: number,
  rollType: SpellResolution["roll"]["type"],
): SpellDamageComponent {
  if (!isRecord(value)) {
    throw new Error(`resolution.damage[${index}] precisa ser um objeto.`)
  }

  const diceRecord = isRecord(value.dice) ? value.dice : undefined
  const quantity = diceRecord
    ? Math.max(0, Math.trunc(finiteNumber(diceRecord.quantity, 0)))
    : 0
  const sides = diceRecord ? parseDieSides(diceRecord.sides) : undefined
  const appliesOnValues = ["hit", "failed-save", "successful-save", "always"]
  const fallbackAppliesOn =
    rollType === "attack"
      ? "hit"
      : rollType === "save"
        ? "failed-save"
        : "always"
  const appliesOn =
    typeof value.appliesOn === "string" &&
    appliesOnValues.includes(value.appliesOn)
      ? value.appliesOn as SpellDamageComponent["appliesOn"]
      : fallbackAppliesOn

  return {
    id: optionalString(value.id) || `damage-${index + 1}`,
    label: optionalString(value.label),
    damageType: optionalString(value.damageType),
    dice:
      quantity > 0 && sides
        ? { quantity, sides }
        : undefined,
    flat: value.flat === undefined ? undefined : finiteNumber(value.flat, 0),
    addCastingModifier: Boolean(value.addCastingModifier),
    appliesOn,
    critical:
      value.critical === undefined
        ? rollType === "attack"
        : Boolean(value.critical),
    diceScaling: parseScaling(value.diceScaling),
  }
}

function parseScaling(value: unknown): SpellNumericScaling | undefined {
  if (!isRecord(value)) return undefined
  const source =
    value.source === "character-level" ? "character-level" : "slot-level"

  if (value.type === "step") {
    return {
      type: "step",
      source,
      startLevel: Math.max(0, Math.trunc(finiteNumber(value.startLevel, 0))),
      interval: Math.max(1, Math.trunc(finiteNumber(value.interval, 1))),
      amountPerStep: Math.trunc(finiteNumber(value.amountPerStep, 1)),
      maxSteps:
        value.maxSteps === undefined
          ? undefined
          : Math.max(0, Math.trunc(finiteNumber(value.maxSteps, 0))),
    }
  }

  if (value.type === "thresholds") {
    const thresholds = Array.isArray(value.thresholds)
      ? value.thresholds.flatMap((entry) => {
          if (!isRecord(entry)) return []
          const level = Math.max(0, Math.trunc(finiteNumber(entry.level, -1)))
          const amount = Math.trunc(finiteNumber(entry.amount, 0))
          return level >= 0 ? [{ level, amount }] : []
        })
      : []
    return {
      type: "thresholds",
      source,
      thresholds,
    }
  }

  return undefined
}

function buildTargetingFromJson(
  value: unknown,
  resolution: SpellResolution,
  range: Spell["range"],
): Spell["targeting"] {
  const record = isRecord(value) ? value : {}
  const kinds = [
    "self",
    "single-creature",
    "multiple-creatures",
    "area",
    "object",
    "special",
  ]
  const kind =
    typeof record.kind === "string" && kinds.includes(record.kind)
      ? record.kind as Spell["targeting"]["kind"]
      : range.area
        ? "area"
        : "special"
  return {
    kind,
    targetsSelf:
      record.targetsSelf === undefined
        ? range.origin === "self"
        : Boolean(record.targetsSelf),
    targetCount:
      record.targetCount === undefined
        ? undefined
        : Math.max(1, Math.trunc(finiteNumber(record.targetCount, 1))),
    canTargetMoreAtHigherLevels: Boolean(record.canTargetMoreAtHigherLevels),
    hasAttackRoll: resolution.roll.type === "attack",
    hasSavingThrow: resolution.roll.type === "save",
    savingThrowAttribute:
      resolution.roll.type === "save"
        ? resolution.roll.attribute
        : undefined,
    affectsArea:
      record.affectsArea === undefined
        ? Boolean(range.area)
        : Boolean(record.affectsArea),
    areaShape: range.area?.shape,
    areaSize: range.area?.size,
  }
}

function parseResourceCost(value: unknown): Spell["resourceCost"] {
  if (!isRecord(value)) return undefined
  const resource =
    value.resource === "ki" ||
    value.resource === "sorceryPoints" ||
    value.resource === "channelDivinity"
      ? value.resource
      : undefined
  if (!resource) return undefined
  return {
    resource,
    amount: Math.max(1, Math.trunc(finiteNumber(value.amount, 1))),
  }
}

function parseAreaShape(value: unknown): NonNullable<Spell["range"]["area"]>["shape"] {
  return value === "square" || value === "cone" || value === "line"
    ? value
    : "circle"
}

function parseAttribute(value: unknown): Attribute {
  return value === "str" ||
    value === "con" ||
    value === "int" ||
    value === "wis" ||
    value === "cha"
    ? value
    : "dex"
}

function parseDieSides(value: unknown): DieSides | undefined {
  return value === "d2" ||
    value === "d3" ||
    value === "d4" ||
    value === "d6" ||
    value === "d8" ||
    value === "d10" ||
    value === "d12" ||
    value === "d20" ||
    value === "d100"
    ? value
    : undefined
}

function stringField(
  value: unknown,
  name: string,
  required: boolean,
): string {
  if (typeof value === "string" && (!required || value.trim())) {
    return value.trim()
  }
  if (required) throw new Error(`O campo "${name}" é obrigatório.`)
  return ""
}

function stringArray(value: unknown, name: string): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    throw new Error(`O campo "${name}" precisa ser um array de textos.`)
  }
  return value
}

function integerInRange(
  value: unknown,
  name: string,
  min: number,
  max: number,
): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new Error(`O campo "${name}" precisa ser um inteiro entre ${min} e ${max}.`)
  }
  return value
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : undefined
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : fallback
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

