import type { Bonus, BonusCollection, DamageBonusContext, DamageBonusFilter, DamageBonusScope, DamageBonusDelivery } from "./Bonus"
import { attributeShort } from "../../lib/attributeShorts"

export const DAMAGE_BONUS_SCOPES: Array<{ value: DamageBonusScope; label: string }> = [
  { value: "all", label: "Qualquer dano" },
  { value: "attack", label: "Todos os ataques" },
  { value: "weapon", label: "Armas" },
  { value: "weaponOrUnarmed", label: "Armas e ataques desarmados" },
  { value: "unarmed", label: "Ataques desarmados" },
  { value: "spell", label: "Magias" },
  { value: "ability", label: "Habilidades" },
]
export const DAMAGE_BONUS_DELIVERIES: Array<{ value: DamageBonusDelivery; label: string }> = [
  { value: "attack", label: "Jogada de ataque" },
  { value: "save", label: "Teste de resistência" },
  { value: "check", label: "Teste de atributo ou perícia" },
  { value: "automatic", label: "Sem ataque ou teste" },
]

export function matchesDamageBonus(filter: DamageBonusFilter | undefined, context: DamageBonusContext): boolean {
  if (context.healing) return false
  if (!filter) return true
  const scopeMatches = filter.scope === "all"
    || (filter.scope === "attack" ? context.delivery === "attack"
      : filter.scope === "ability" ? Boolean(context.abilityId) || context.source === "ability"
        : filter.scope === "weaponOrUnarmed" ? context.source === "weapon" || context.source === "unarmed"
          : filter.scope === context.source)
  return scopeMatches
    && (!filter.delivery || filter.delivery === context.delivery)
    && (!filter.attribute || filter.attribute === context.attribute)
    && (!filter.weaponId || filter.weaponId === context.weaponId)
    && (!filter.spellId || filter.spellId === context.spellId)
    && (!filter.abilityId || filter.abilityId === context.abilityId || filter.abilityId === context.originalAbilityId)
}

export function damageBonusFilterLabel(filter?: DamageBonusFilter): string {
  if (!filter) return "Qualquer dano"
  return [
    DAMAGE_BONUS_SCOPES.find(option => option.value === filter.scope)?.label ?? "Dano",
    filter.attribute ? attributeShort(filter.attribute) : undefined,
    filter.delivery ? DAMAGE_BONUS_DELIVERIES.find(option => option.value === filter.delivery)?.label : undefined,
    filter.weaponId ? "arma específica" : undefined,
    filter.spellId ? "magia específica" : undefined,
    filter.abilityId ? "habilidade específica" : undefined,
  ].filter(Boolean).join(" · ")
}

/** A unified view of saved bonuses, without rewriting legacy data on read. */
export function listDamageBonusEntries(collection: BonusCollection) {
  const direct = (collection.damageBonus ?? []).map((bonus, index) => ({
    id: `damageBonus-${index}`, bonus,
    remove: (current: BonusCollection): BonusCollection => ({ ...current, damageBonus: current.damageBonus?.filter((_, i) => i !== index) }),
    update: (current: BonusCollection, next: Bonus): BonusCollection => ({ ...current, damageBonus: current.damageBonus?.map((entry, i) => i === index ? next : entry) }),
  }))
  const legacy = (["weaponDamageBonus", "spellDamageBonus"] as const).flatMap(key =>
    (collection[key] ?? []).map((entry, index) => {
      const remove = (current: BonusCollection): BonusCollection => ({ ...current, [key]: current[key]?.filter((_, i) => i !== index) })
      return {
        id: `${key}-${index}`,
        bonus: { ...entry.bonus, damageFilter: {
          scope: key === "weaponDamageBonus" ? "weaponOrUnarmed" as const : "spell" as const,
          attribute: entry.attribute, weaponId: entry.weaponId,
        } },
        remove,
        update: (current: BonusCollection, next: Bonus): BonusCollection => ({ ...remove(current), damageBonus: [...(current.damageBonus ?? []), next] }),
      }
    }),
  )
  return [...direct, ...legacy]
}

/** Validate untrusted initiative payloads before retaining a filter. */
export function isDamageBonusFilter(value: unknown): value is DamageBonusFilter {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const filter = value as Record<string, unknown>
  if (!DAMAGE_BONUS_SCOPES.some(option => option.value === filter.scope)) return false
  if (Object.keys(filter).some(key => !["scope", "attribute", "weaponId", "spellId", "abilityId", "delivery"].includes(key))) return false
  if (filter.attribute !== undefined && !["str", "dex", "con", "int", "wis", "cha"].includes(filter.attribute as string)) return false
  if (filter.delivery !== undefined && !DAMAGE_BONUS_DELIVERIES.some(option => option.value === filter.delivery)) return false
  return [filter.weaponId, filter.spellId, filter.abilityId].every(id => id === undefined || typeof id === "string" && id.trim().length > 0 && id.length <= 512)
}
