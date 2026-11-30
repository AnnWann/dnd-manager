import { OWN_SPELL_RESOURCE, spellOwnResourceId } from "./SpellGrant"
import type { Ability } from "../../abilities/Ability"
import { getAbilityUsageMax } from "../../abilities/abilityActivation"
import type { CharacterTemplate } from "../../characters/CharacterTemplate"
import { getCharacterConditions, withCharacterConditions } from "../../characters/characterConditionStorage"
import type { AdditionalSpellResourceCost } from "./SpellGrant"
import type { MagicCircleLevel } from "./spellDefinitions"

type ResourceEntry = { spellIndex?: string; ability: Ability; update: (character: CharacterTemplate, used: number) => CharacterTemplate }

export function validateAdditionalSpellResource(cost: AdditionalSpellResourceCost): string | undefined {
  if (!cost || typeof cost.resourceId !== "string" || !cost.resourceId.trim() || cost.resourceId.length > 200) return "Informe o ID do recurso adicional."
  if (!Number.isSafeInteger(cost.amount) || cost.amount < 1 || cost.amount > 1000) return "O custo adicional deve ser um inteiro entre 1 e 1000."
  if (cost.mode !== undefined && cost.mode !== "all" && cost.mode !== "oneOf" && cost.mode !== "only") return "Escolha espaço e recurso, ou espaço ou recurso."
  return undefined
}

function resourceEntries(character: CharacterTemplate): ResourceEntry[] {
  const result: ResourceEntry[] = []
  const addOwn = (sourceId: string, ability: Ability, update: (c: CharacterTemplate, ability: Ability) => CharacterTemplate) => {
    for (const grant of ability.grantedSpells ?? []) {
      if (grant.additionalResourceCost?.resourceId !== OWN_SPELL_RESOURCE || !grant.ownUsage) continue
      const usage = grant.ownUsage
      result.push({ spellIndex: grant.index, ability: { id: spellOwnResourceId(sourceId, grant.index), name: "Carga própria", usage }, update: (c, used) => update(c, { ...ability, grantedSpells: (ability.grantedSpells ?? []).map(g => g.index === grant.index ? { ...g, ownUsage: { ...usage, used } } : g) }) })
    }
  }
  for (const ability of character.get("abilities") ?? []) result.push({ ability, update: (c, used) => c.updateAbility({ ...ability, usage: { ...ability.usage!, used } }) })
  for (const ability of character.get("sheet").race.naturalAbilities ?? []) result.push({ ability, update: (c, used) => {
    const race = c.get("sheet").race
    return c.withSheet("race", { ...race, naturalAbilities: race.naturalAbilities.map(a => a.id === ability.id ? { ...a, usage: { ...a.usage!, used } } : a) })
  } })
  for (const ability of character.get("abilities") ?? []) addOwn(ability.id, ability, (c, next) => c.updateAbility(next))
  for (const ability of character.get("sheet").race.naturalAbilities ?? []) addOwn(ability.id, ability, (c, next) => { const race = c.get("sheet").race; return c.withSheet("race", { ...race, naturalAbilities: race.naturalAbilities.map(a => a.id === ability.id ? next : a) }) })
  const seen = new Set<string>()
  for (const item of [...character.getEquippedItems(), character.get("equipment").shield].filter(Boolean)) {
    if (!item || seen.has(item.id)) continue
    seen.add(item.id)
    for (const ability of (item as { abilities?: Ability[] }).abilities ?? []) addOwn(`${item.id}:${ability.id}`, ability, (c, next) => c.updateEquipmentAbility(item.id, next))
    for (const ability of (item as { abilities?: Ability[] }).abilities ?? []) result.push({ ability,
      update: (c, used) => c.updateEquipmentAbility(item.id, { ...ability, usage: { ...ability.usage!, used } }),
    })
  }
  for (const condition of getCharacterConditions(character)) for (const ability of condition.grantedAbilities ?? []) result.push({ ability, update: (c, used) =>
    withCharacterConditions(c, getCharacterConditions(c).map(entry => entry.id === condition.id
      ? { ...entry, grantedAbilities: entry.grantedAbilities?.map(a => a.id === ability.id ? { ...a, usage: { ...a.usage!, used } } : a) } : entry)),
  })
  for (const condition of getCharacterConditions(character)) for (const ability of condition.grantedAbilities ?? []) addOwn(`condition:${condition.id}:${ability.id}`, ability, (c, next) => withCharacterConditions(c, getCharacterConditions(c).map(entry => entry.id === condition.id ? { ...entry, grantedAbilities: entry.grantedAbilities?.map(a => a.id === ability.id ? next : a) } : entry)))
  return result.filter(entry => entry.ability.usage && entry.ability.usage.reset !== "spellSlot")
}

function findResource(character: CharacterTemplate, cost: AdditionalSpellResourceCost) {
  const invalid = validateAdditionalSpellResource(cost)
  if (invalid) return { error: invalid }
  const id = cost.resourceId.trim()
  const entries = resourceEntries(character)
  const shared = entries.filter(entry => entry.ability.usage?.sharedResourceId?.trim() === id)
  const direct = entries.filter(entry => entry.ability.id === id)
  if (!shared.length && direct.length !== 1) return { error: "Recurso não encontrado ou ambíguo. Confira o vínculo com o contador." }
  const sharedId = shared.length ? id : direct[0].ability.usage?.sharedResourceId?.trim()
  const matches = sharedId ? entries.filter(entry => entry.ability.usage?.sharedResourceId?.trim() === sharedId) : direct
  return { matches }
}

export function getAdditionalSpellResourceName(
  character: CharacterTemplate,
  cost: AdditionalSpellResourceCost,
  spellName?: string,
): string {
  const resource = findResource(character, cost)
  const matches = resource.matches
  if (!matches?.length) return "Recurso indisponível"
  if (matches[0].spellIndex) return spellName ? `Carga própria: ${spellName}` : "Carga própria"
  return matches.find(entry => entry.ability.usage?.sharedResourceName?.trim())
    ?.ability.usage?.sharedResourceName?.trim()
    || matches.find(entry => entry.ability.name?.trim())?.ability.name.trim()
    || "Recurso sem nome"
}

/** Recovery belongs to the linked counter, even when it has no uses remaining. */
export function getAdditionalSpellResourceRecovery(character: CharacterTemplate, cost: AdditionalSpellResourceCost): string {
  const resource = findResource(character, cost)
  if (!resource.matches) return "Recurso não encontrado. Configure um contador na aba Recurso da habilidade e use seu ID aqui."
  const usage = resource.matches[0].ability.usage!
  switch (usage.reset) {
    case "shortRest": return "Descanso curto ou longo."
    case "longRest": return "Descanso longo."
    case "turn": return "A cada turno."
    case "cooldown": return `Após o cooldown de ${usage.cooldownAmount ?? 1} ${({ turns: "turno(s)", minutes: "minuto(s)", hours: "hora(s)", days: "dia(s)", tenDays: "dezena(s) de dias" })[usage.cooldownUnit ?? "turns"]}.`
    case "limited": return "Reposição manual; não recupera ao descansar."
    default: return "Conforme a configuração do contador de origem."
  }
}

function resolveResource(character: CharacterTemplate, cost: AdditionalSpellResourceCost) {
  const resource = findResource(character, cost)
  if (!resource.matches) return resource
  const { matches } = resource
  const max = getAbilityUsageMax(character, matches[0].ability.usage!)
  const used = Math.max(...matches.map(entry => Math.max(0, entry.ability.usage!.used)))
  if (!Number.isFinite(used) || max - used < cost.amount) return { error: `Não há usos suficientes no recurso “${getAdditionalSpellResourceName(character, cost)}”.` }
  return { matches, used, error: undefined }
}

export function additionalSpellResourceError(character: CharacterTemplate, cost?: AdditionalSpellResourceCost): string | undefined {
  return cost ? resolveResource(character, cost).error : undefined
}

/** One transaction in the model: all checks happen before either resource is changed. */
export function paySpellSlotAndAdditionalResource(
  character: CharacterTemplate,
  spell: { slotLevel: number },
  cost: AdditionalSpellResourceCost,
  castLevel: number,
  payment: { type: string; pool?: string; level?: number },
): { ok: true; character: CharacterTemplate } | { ok: false; code: string; message: string } {
  const invalid = validateAdditionalSpellResource(cost)
  if (invalid) return { ok: false, code: "SPELL_ADDITIONAL_RESOURCE_UNAVAILABLE", message: invalid }
  if (!Number.isInteger(castLevel) || castLevel < spell.slotLevel || castLevel > 9) return { ok: false, code: "SPELL_SLOT_PAYMENT_INVALID", message: "Nível de conjuração inválido." }
  const alternative = cost.mode === "oneOf" || cost.mode === "only"
  if (cost.mode === "only" && payment.type !== "linked-resource") return { ok: false, code: "SPELL_RESOURCE_PAYMENT_INVALID", message: "Esta magia exige sua carga própria." }
  const useResourceOnly = alternative && payment.type === "linked-resource"
  if (useResourceOnly && castLevel !== spell.slotLevel) return { ok: false, code: "SPELL_RESOURCE_PAYMENT_INVALID", message: "O recurso substitui o espaço apenas no nível original da magia." }
  const resource = !alternative || useResourceOnly ? resolveResource(character, cost) : undefined
  if (resource && (resource.error || !resource.matches)) return { ok: false, code: "SPELL_ADDITIONAL_RESOURCE_UNAVAILABLE", message: resource.error! }
  if (useResourceOnly) {
    let next = character
    for (const entry of resource!.matches!) next = entry.update(next, resource!.used! + cost.amount)
    return { ok: true, character: next }
  }
  let next = character
  if (spell.slotLevel === 0) {
    if (payment.type !== "none" || castLevel !== 0) return { ok: false, code: "SPELL_SLOT_PAYMENT_INVALID", message: "Truques não consomem espaços, mas exigem o recurso adicional." }
  } else {
    if (payment.type !== "slot" || payment.level !== castLevel) return { ok: false, code: "SPELL_SLOT_PAYMENT_REQUIRED", message: alternative ? "Escolha espaço de magia ou o recurso vinculado." : "Esta magia exige espaço de magia e o recurso adicional." }
    if (payment.pool === "pact") {
      const pact = character.getPactSlots()
      if (!pact || pact.level !== castLevel || pact.current < 1) return { ok: false, code: "PACT_SLOT_UNAVAILABLE", message: "Espaço de pacto indisponível." }
      next = character.spendPactSlot()
    } else {
      if (payment.pool !== "normal" || (character.getSpellSlots()[castLevel as MagicCircleLevel]?.current ?? 0) < 1) return { ok: false, code: "SPELL_SLOT_UNAVAILABLE", message: "Espaço de magia indisponível." }
      next = character.spendSpellSlot(castLevel as MagicCircleLevel)
    }
  }
  for (const entry of resource?.matches ?? []) next = entry.update(next, resource!.used! + cost.amount)
  return { ok: true, character: next }
}

/** The same scoped counters used by casting; no separate mutable UI state. */
export function getOwnSpellResourcePools(character: CharacterTemplate) {
  return resourceEntries(character).flatMap(entry => {
    if (!entry.spellIndex || !entry.ability.usage) return []
    const max = getAbilityUsageMax(character, entry.ability.usage)
    return max > 0 ? [{ id: entry.ability.id, spellIndex: entry.spellIndex, max, current: Math.max(0, max - entry.ability.usage.used) }] : []
  })
}

export function adjustOwnSpellResource(character: CharacterTemplate, resourceId: string, delta: -1 | 1): CharacterTemplate {
  if (delta !== -1 && delta !== 1) return character
  const matches = resourceEntries(character).filter(entry => entry.spellIndex && entry.ability.id === resourceId)
  if (matches.length !== 1) return character
  const entry = matches[0], usage = entry.ability.usage!
  const max = getAbilityUsageMax(character, usage)
  const used = Math.max(0, Math.min(max, usage.used - delta))
  return used === usage.used ? character : entry.update(character, used)
}
