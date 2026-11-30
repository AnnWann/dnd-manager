import { EntityVisual, itemIcon } from "../../../../../../packages/game-ui/src/GameEntityCard"
import { Button } from "../../../components/ui/Button"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import {
  getCharacterCarriedItems,
  toggleInventoryItemAttunement,
} from "../../../models/characters/characterInventory"
import { useCharacterWorkspace } from "../workspace/CharacterWorkspaceContext"

type Props = {
  character: CharacterTemplate
  updateCharacter: (
    characterId: string,
    updater: (c: CharacterTemplate) => CharacterTemplate,
  ) => void
}

export function EquipmentAttunementSection({
  character,
  updateCharacter,
}: Props) {
  const { mode, isEditing } = useCharacterWorkspace()
  const userMode = mode === "user"
  const canEditAttunement = !userMode || Boolean(isEditing)
  const attunedItems = getCharacterCarriedItems(character)
    .filter((item) => item.attuned === true)
    .slice(0, 3)
  const slots = Array.from({ length: 3 }, (_, index) => attunedItems[index])

  return (
    <section className="rounded-xl border border-border bg-bg p-3 shadow-theme-sm">
      <div className="flex flex-col gap-1">
        <div className="text-sm font-semibold text-textH">
          Itens mágicos sintonizados
        </div>
        <div className="text-xs leading-5 text-textMuted">
          A sintonia não depende de o item estar equipado ou guardado no
          inventário. Ela apenas ocupa um dos três espaços de sintonia do
          personagem.
        </div>
      </div>

      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {slots.map((item, index) => (
          <div
            key={item?.id ?? `empty-attunement-${index}`}
            className="rounded-lg border border-border bg-bg-subtle p-2"
          >
            <div className="text-[11px] font-medium uppercase tracking-wide text-textMuted">
              Sintonia {index + 1}
            </div>

            {item ? (
              <>
                <div className="mt-1 flex items-center gap-2 text-xs font-semibold text-textH"><EntityVisual appearance={item.appearance} fallback={itemIcon(item.kind, item.equipSlot)} /><span className="min-w-0 break-words">{item.name || "Item sem nome"}</span></div>
                <div className="mt-1 text-xs text-textMuted">
                  Item mágico sintonizado
                </div>
                {canEditAttunement ? (
                  <Button
                    className="mt-1"
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      updateCharacter(character.get("id"), (current) =>
                        toggleInventoryItemAttunement(current, item.id),
                      )
                    }
                  >
                    Desfazer sintonia
                  </Button>
                ) : null}
              </>
            ) : (
              <div className="mt-2 text-sm text-textMuted">Espaço vazio</div>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
