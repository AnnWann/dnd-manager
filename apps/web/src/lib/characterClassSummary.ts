import type { CharacterClassInterface, ClassName } from "../models/sheet/Class"
import { CUSTOM_CLASS_CHOICE_KEY, isCustomClassEntry } from "../models/characters/customClassConfig"

const CLASS_LABELS: Partial<Record<ClassName, string>> = {
  artificer: "Artífice", barbarian: "Bárbaro", bard: "Bardo",
  cleric: "Clérigo", druid: "Druida", fighter: "Guerreiro",
  monk: "Monge", paladin: "Paladino", ranger: "Patrulheiro",
  rogue: "Ladino", sorcerer: "Feiticeiro", warlock: "Bruxo", wizard: "Mago",
}

export function formatCharacterClassSummary(classes: readonly CharacterClassInterface[] = []): string {
  if (!classes.length) return "Sem classe definida"
  const total = classes.reduce((sum, entry) => sum + (entry.level ?? 0), 0)
  const details = classes.map(entry => {
    const subclass = entry.subclass?.name?.trim()
    const label = isCustomClassEntry(entry)
      ? entry.levelChoices?.[CUSTOM_CLASS_CHOICE_KEY]?.[0] || "Classe personalizada"
      : CLASS_LABELS[entry.className] ?? String(entry.className)
    return `${label}${subclass ? ` (${subclass})` : ""} ${entry.level}`
  }).join(" / ")
  return `Nível ${total} · ${details}`
}
