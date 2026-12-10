import { getUsedPocketSlots } from "../../../models/items/itemPocketability"
import { EmptyEquipmentSlot } from "./EmptyEquipmentSlot"
import { Circle, Scale } from "lucide-react"

import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import { EquipmentItemCard } from "./equipmentItemCard"

type Props = {
  character: CharacterTemplate
  updateCharacter: (
    characterId: string,
    updater: (c: CharacterTemplate) => CharacterTemplate
  ) => void
}

export function EquipmentRingsSection({
  character,
  updateCharacter,
}: Props) {
  const rings = character.get("equipment").rings

  return (
    <section>
      <div className="mb-1.5 flex items-end justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-textH">
            <Circle className="h-4 w-4 text-accent" />
            Anéis
          </div>

          
        </div>

        <div className="rounded-full border border-border bg-bg-subtle px-2.5 py-1 text-[11px] font-semibold text-text">
          {character.getUsedFingers()}/{character.getTotalFingers()} dedos
        </div>
      </div>

      {rings.length === 0 ? (
        <div className="text-xs text-textMuted">Nenhum item equipado</div>
      ) : (
        <div className="grid gap-1.5">
          {rings.map((ring, index) => (
            <EquipmentItemCard
              key={`${ring.id}-${index}`}
              characterId={character.get("id")}
              reference={{ type: "ring", itemId: ring.id }}
              pocketCount={getUsedPocketSlots(character.get("equipment").pockets)}
              item={ring}
              fallbackName="Anel sem nome"
              badges={["Anel"]}
              stats={[
                {
                  icon: <Circle className="h-4 w-4" />,
                  label: "Espaço",
                  value: "Anel",
                },
                {
                  icon: <Scale className="h-4 w-4" />,
                  label: "Peso",
                  value: String(ring.weight ?? 0),
                },
              ]}
              onUpdate={(updater) =>
                updateCharacter(character.get("id"), (current) => {
                  const equipment = current.get("equipment")
                  const nextRings = [...equipment.rings]

                  nextRings[index] = updater(nextRings[index])

                  return current.with("equipment", {
                    ...equipment,
                    rings: nextRings,
                  })
                })
              }
            />
          ))}
        </div>
      )}
      {character.getTotalFingers() - character.getUsedFingers() > 0 && <div className="mt-1"><EmptyEquipmentSlot character={character} updateCharacter={updateCharacter} slot="ring" label={`Equipar · ${character.getTotalFingers() - character.getUsedFingers()} livres`} /></div>}
    </section>
  )
}
