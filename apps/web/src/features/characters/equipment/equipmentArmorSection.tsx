import { getUsedPocketSlots } from "../../../models/items/itemPocketability"
import { EmptyEquipmentSlot } from "./EmptyEquipmentSlot"
import { Scale, Shield } from "lucide-react"

import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import type { Armor } from "../../../models/items/equipment/Armor"
import { EquipmentItemCard } from "./equipmentItemCard"

type Props = {
  character: CharacterTemplate
  updateCharacter: (
    characterId: string,
    updater: (c: CharacterTemplate) => CharacterTemplate
  ) => void
}

function armorTypeLabel(type: Armor["armorType"]) {
  if (type === "light") return "Leve"
  if (type === "medium") return "Média"
  return "Pesada"
}

export function EquipmentArmorSection({
  character,
  updateCharacter,
}: Props) {
  const armor = character.get("equipment").armor

  return (
    <section>
      <div className="mb-1.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-textH">
          <Shield className="h-4 w-4 text-accent" />
          Armadura
        </div>

        
      </div>

      {!armor ? (
        <EmptyEquipmentSlot character={character} updateCharacter={updateCharacter} slot="armor" label="Equipar armadura" />
      ) : (
        <EquipmentItemCard
          characterId={character.get("id")}
          reference={{ type: "slot", slot: "armor" }}
          pocketCount={getUsedPocketSlots(character.get("equipment").pockets)}
          item={armor}
          fallbackName="Armadura sem nome"
          badges={[armorTypeLabel(armor.armorType)]}
          stats={[
            {
              icon: <Shield className="h-4 w-4" />,
              label: "Tipo",
              value: armorTypeLabel(armor.armorType),
            },
            {
              icon: <Scale className="h-4 w-4" />,
              label: "Peso",
              value: String(armor.weight ?? 0),
            },
          ]}
          onUpdate={(updater) =>
            updateCharacter(character.get("id"), (current) =>
              current.with("equipment", {
                ...current.get("equipment"),
                armor: updater(current.get("equipment").armor!),
              }),
            )
          }
        />
      )}
    </section>
  )
}
