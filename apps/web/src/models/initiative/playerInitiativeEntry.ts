import type { CharacterTemplate } from "../characters/CharacterTemplate"
import { getEffectiveArmorClassWithShield } from "../items/equipment/Shield"
import { rollInitiative, type NewInitiativeEntry } from "./Initiative"

export function playerInitiativeEntry(character: CharacterTemplate, digitalDiceEnabled: boolean): NewInitiativeEntry {
  const name = character.get("name")
  const initiativeBonus = character.getEffectiveInitiative()
  return {
    sourceId: character.get("id"),
    sourceType: "character",
    name,
    realName: name,
    basicName: name,
    revealRealName: true,
    imageUrl: character.get("profile").imageUrl,
    initiative: digitalDiceEnabled ? rollInitiative(initiativeBonus) : 0,
    initiativeBonus,
    dexterity: character.getEffectiveAttribute("dex"),
    side: "ally",
    armorClass: getEffectiveArmorClassWithShield(character),
    currentHp: character.get("sheet").HP.current,
    maxHp: character.getEffectiveMaxHp(),
    temporaryHp: character.getEffectiveTemporaryHp(),
  }
}
