import { getUsedPocketSlots } from "../../../models/items/itemPocketability"
import { useState } from "react"
import { Card, CardContent, CardHeader } from "../../../components/ui/Card"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import { EquipmentArmorSection } from "./equipmentArmorSection"
import { EquipmentAttunementSection } from "./equipmentAttunementSection"
import { EquipmentPocketsSection } from "./EquipmentPocketSection"
import { EquipmentHeldItemsSection } from "./EquipmentHeldItemsSection"
import { EquipmentRingsSection } from "./equipmentRingSection"
import { EquipmentNecklacesSection } from "./equipmentNecklaceSection"
import { EquipmentBodyPartsSection } from "./equipmentBodyPartsSection"
import { EquipmentSingleSlotSection } from "./EquipmentSingleSlotSection"
import { EquipmentSummary } from "./equipmentSummary"
import { EquipmentWeaponsSection } from "./EquipmentWeaponsSection"

type Props = {
  character: CharacterTemplate
  updateCharacter: (
    characterId: string,
    updater: (c: CharacterTemplate) => CharacterTemplate,
  ) => void
}

export function CharacterEquipmentTab({ character, updateCharacter }: Props) {
  const [tab, setTab] = useState<"equipped" | "pockets" | "attunement">("equipped")
  const equipment = character.get("equipment")
  return (
    <Card>
      <CardHeader>
        <div className="text-sm font-semibold text-textH">Equipamento</div>
      </CardHeader>

      <CardContent className="flex flex-col gap-2">
        <EquipmentSummary character={character} />

        <nav aria-label="Áreas de equipamento" className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-bg-subtle p-1">
          {([{id:"equipped",label:"Equipados"},{id:"pockets",label:`Bolsos (${getUsedPocketSlots(equipment.pockets).toLocaleString("pt-BR", { maximumFractionDigits: 4 })}/8)`},{id:"attunement",label:"Sintonia"}] as const).map(entry => <button key={entry.id} type="button" aria-pressed={tab === entry.id} onClick={() => setTab(entry.id)} className={`rounded-md px-1 py-2 text-xs font-semibold ${tab === entry.id ? "bg-accentBg text-textH" : "text-textMuted hover:bg-bg"}`}>{entry.label}</button>)}
        </nav>
        {tab === "equipped" && <div className="grid gap-2">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <EquipmentArmorSection
          character={character}
          updateCharacter={updateCharacter}
        />

        <EquipmentSingleSlotSection
          title="Escudo"
          slot="shield"
          character={character}
          updateCharacter={updateCharacter}
        />

        <EquipmentSingleSlotSection
          title="Capacete"
          slot="helmet"
          character={character}
          updateCharacter={updateCharacter}
        />

        <EquipmentSingleSlotSection
          title="Luvas"
          slot="gloves"
          character={character}
          updateCharacter={updateCharacter}
        />

        <EquipmentSingleSlotSection
          title="Botas"
          slot="boots"
          character={character}
          updateCharacter={updateCharacter}
        />

        <EquipmentSingleSlotSection
          title="Capa"
          slot="cape"
          character={character}
          updateCharacter={updateCharacter}
        />

          </div>
        <div className="grid gap-2 md:grid-cols-2">
        <EquipmentWeaponsSection
          character={character}
          updateCharacter={updateCharacter}
        />

        <EquipmentHeldItemsSection character={character} />

        </div>
        <div className="grid gap-2 md:grid-cols-3">
        <EquipmentRingsSection
          character={character}
          updateCharacter={updateCharacter}
        />

        <EquipmentNecklacesSection
          character={character}
          updateCharacter={updateCharacter}
        />

        <EquipmentBodyPartsSection character={character} updateCharacter={updateCharacter} />

        </div></div>}
        {tab === "attunement" && <EquipmentAttunementSection character={character} updateCharacter={updateCharacter} />}
        {tab === "pockets" && <EquipmentPocketsSection
          character={character}
          updateCharacter={updateCharacter}
        />}
      </CardContent>
    </Card>
  )
}
