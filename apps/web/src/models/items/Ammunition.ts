import type { Itemmable } from "./item"
import type { Weapon } from "./equipment/Weapon"

type AmmunitionWeapon = Pick<Weapon, "compatibleAmmunitionKeys" | "selectedAmmunitionKeys" | "selectedAmmunitionKey" | "ammunitionRecovery">

/** An explicitly empty new selection must not reactivate the legacy selection. */
export function getSelectedAmmunitionKeys(weapon: AmmunitionWeapon): string[] {
  const keys = Array.isArray(weapon.selectedAmmunitionKeys)
    ? weapon.selectedAmmunitionKeys
    : weapon.selectedAmmunitionKey ? [weapon.selectedAmmunitionKey] : []
  return [...new Set(keys.filter(key => typeof key === "string" && key.trim()))]
}

export function getWeaponAmmunitionShots(inventory: Itemmable[], weapon: AmmunitionWeapon): number {
  const keys = getSelectedAmmunitionKeys(weapon)
  if (!keys.length || keys.some(key => !weapon.compatibleAmmunitionKeys?.includes(key))) return 0
  return Math.min(...keys.map(key => getAmmunitionQuantity(inventory, key)))
}

/** Plan every component before removing anything: a shortage never spends a partial shot. */
export function planWeaponAmmunitionSpend(inventory: Itemmable[], weapon: AmmunitionWeapon, quantity: number, random: () => number = Math.random, pockets: Itemmable[] = []):
  | { ok: true; inventory: Itemmable[]; pockets: Itemmable[]; recoverable: Itemmable[]; outcomes: Array<{ key: string; name: string; spent: number; destroyed: number; recoverable: number }>; keys: string[]; name: string }
  | { ok: false; code: string; message: string } {
  const keys = getSelectedAmmunitionKeys(weapon)
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    return { ok: false, code: "AMMUNITION_QUANTITY_INVALID", message: "Escolha entre 1 e 100 disparos." }
  }
  if (!keys.length || keys.length > 20 || keys.some(key => !weapon.compatibleAmmunitionKeys?.includes(key))) {
    return { ok: false, code: "AMMUNITION_SELECTION_INVALID", message: "Selecione as munições consumidas por esta arma antes de disparar." }
  }
  for (const key of keys) {
    const rule = weapon.ammunitionRecovery?.[key]
    if (rule && (!["keep", "destroy", "chance"].includes(rule.mode) || (rule.mode === "chance" && (!Number.isFinite(rule.breakChance) || rule.breakChance < 0 || rule.breakChance > 100)))) {
      return { ok: false, code: "AMMUNITION_RECOVERY_INVALID", message: "Configure uma chance de quebra entre 0% e 100%." }
    }
  }
  const carried = [...pockets, ...inventory]
  const missing = keys.filter(key => getAmmunitionQuantity(carried, key) < quantity)
  if (missing.length) {
    const names = missing.map(key => carried.find(item => getAmmunitionKey(item) === key)?.name || "munição selecionada")
    return { ok: false, code: "AMMUNITION_INSUFFICIENT", message: `Munição insuficiente: ${names.join(", ")}. Nenhuma munição foi gasta.` }
  }
  const remaining = new Map(keys.map(key => [key, quantity]))
  const nextInventory: Itemmable[] = [], nextPockets: Itemmable[] = [], recoverable: Itemmable[] = []
  const outcomes = new Map(keys.map(key => [key, { key, name: getAmmunitionRepresentative(carried, key)?.name || "Munição", spent: quantity, destroyed: 0, recoverable: 0 }]))
  // Prefer ready ammunition, then complete the shot from loose inventory stacks.
  // Keep each surviving stack in its original location and preserve its identity.
  for (const [source, next] of [[pockets, nextPockets], [inventory, nextInventory]]) {
    for (const item of source) {
      const key = getAmmunitionKey(item)
      const needed = key ? remaining.get(key) ?? 0 : 0
      if (!needed) { next.push(item); continue }
      const available = Math.max(0, Math.trunc(Number(item.quantity) || 0))
      const taken = Math.min(needed, available)
      if (!taken) { next.push(item); continue }
      remaining.set(key!, needed - taken)
      if (taken < available) next.push({ ...item, quantity: available - taken })
      const rule = weapon.ammunitionRecovery?.[key!]
      let destroyed = rule?.mode === "destroy" ? taken : 0
      if (rule?.mode === "chance") {
        for (let unit = 0; unit < taken; unit++) if (rule.breakChance === 100 || (rule.breakChance > 0 && random() * 100 < rule.breakChance)) destroyed++
      }
      outcomes.get(key!)!.destroyed += destroyed
      outcomes.get(key!)!.recoverable += taken - destroyed
      if (taken > destroyed) recoverable.push({ ...item, id: crypto.randomUUID(), quantity: taken - destroyed, heldHands: undefined, insideBagOfHolding: false, containerId: undefined, containerSectionId: undefined })
    }
  }
  return { ok: true, inventory: nextInventory, pockets: nextPockets, recoverable, outcomes: [...outcomes.values()], keys, name: [...outcomes.values()].map(outcome => outcome.name).join(" + ") }
}

export function getAmmunitionKey(item: Pick<Itemmable, "id" | "kind" | "name" | "desc" | "compendiumItemId">): string | null {
  if (item.kind !== "ammunition") return null
  const compendiumId = item.compendiumItemId?.trim()
  if (compendiumId) return `compendium:${compendiumId}`
  return `custom:${normalize(item.name)}:${normalize(item.desc)}`
}

export function getAmmunitionQuantity(
  inventory: Itemmable[],
  ammunitionKey: string | undefined,
): number {
  if (!ammunitionKey) return 0
  return inventory.reduce((total, item) =>
    getAmmunitionKey(item) === ammunitionKey
      ? total + Math.max(0, Math.trunc(Number(item.quantity) || 0))
      : total,
  0)
}

export function getAmmunitionRepresentative(
  inventory: Itemmable[],
  ammunitionKey: string | undefined,
): Itemmable | undefined {
  if (!ammunitionKey) return undefined
  return inventory.find((item) =>
    getAmmunitionKey(item) === ammunitionKey && Number(item.quantity) > 0,
  )
}

export function groupAmmunitionInventory(inventory: Itemmable[]): Array<{
  key: string
  item: Itemmable
  quantity: number
}> {
  const groups = new Map<string, { item: Itemmable; quantity: number }>()
  for (const item of inventory) {
    const key = getAmmunitionKey(item)
    if (!key) continue
    const quantity = Math.max(0, Math.trunc(Number(item.quantity) || 0))
    if (!quantity) continue
    const current = groups.get(key)
    if (current) current.quantity += quantity
    else groups.set(key, { item, quantity })
  }
  return [...groups.entries()]
    .map(([key, value]) => ({ key, ...value }))
    .sort((left, right) => left.item.name.localeCompare(right.item.name, "pt-BR"))
}

function normalize(value: string): string {
  return value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
}
