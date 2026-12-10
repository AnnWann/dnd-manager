import { useState } from "react"
import { Plus } from "lucide-react"
import { Modal } from "../../../components/ui/Modal"
import { GameEntityCard, itemIcon } from "../../../../../../packages/game-ui/src/GameEntityCard"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import type { EquipSlot } from "../../../models/items/item"
import { equipInventoryItemWithRules } from "../../../models/characters/characterEquipmentInteractions"
import { equipInventoryStackWithRules } from "../../../models/characters/characterInventoryStacks"
import { canItemGoInPocket, canFitPocketItems } from "../../../models/items/itemPocketability"
import { useCharacterWorkspace } from "../workspace/CharacterWorkspaceContext"
import { useOptionalSessionRuntime } from "../../session-runtime/useSessionRuntime"

export function EmptyEquipmentSlot({ character, slot, label, updateCharacter }: { character: CharacterTemplate; slot: EquipSlot | "pocket"; label: string; updateCharacter: (id: string, updater: (c: CharacterTemplate) => CharacterTemplate) => void }) {
  const { mode, isEditing } = useCharacterWorkspace()
  const runtime = useOptionalSessionRuntime()
  const [open, setOpen] = useState(false)
  const canEdit = mode !== "user" || Boolean(isEditing)
  const destination = slot === "pocket" ? {type:"pocket" as const} : {type:"natural" as const}
  const items = (character.get("inventory") ?? []).filter(item => (item.quantity ?? 1) > 0 && (slot === "pocket" ? canItemGoInPocket(item) && canFitPocketItems(character.get("equipment").pockets, [item]) : item.equippable && item.equipSlot === slot))
  return <>
    <button type="button" disabled={!canEdit} onClick={() => setOpen(true)} className="flex min-h-12 w-full items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-bg-subtle px-2 py-2 text-xs text-textMuted hover:border-accentBorder hover:bg-accentBg disabled:cursor-default disabled:opacity-60"><Plus className="h-3.5 w-3.5" />{label}</button>
    {open && <Modal title={label} onClose={() => setOpen(false)} className="max-w-md">
      <div className="grid gap-2">
        {items.length === 0 && <p className="text-xs text-textMuted">Nenhum item compatível no inventário.</p>}
        {items.map(item => <GameEntityCard key={item.id} name={item.name} appearance={item.appearance} fallback={itemIcon(item.kind,item.equipSlot)} onSelect={() => {
          if (!canEdit) return
          const characterId = character.get("id")
          if (mode === "campaign" && runtime) runtime.dispatchInventoryOperation({type:"character.inventory.item.equip",characterId,itemId:item.id,destination})
          else updateCharacter(characterId,current => equipInventoryStackWithRules(current,item.id,destination) ?? equipInventoryItemWithRules(current,item.id,destination))
          setOpen(false)
        }}><span className="text-[10px] text-textMuted">×{item.quantity ?? 1}</span></GameEntityCard>)}
      </div>
    </Modal>}
  </>
}
