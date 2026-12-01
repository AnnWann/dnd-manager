import { PackageOpen, Plus } from "lucide-react"
import { useState } from "react"

import { Button } from "../components/ui/Button"
import { Card, CardContent, CardHeader } from "../components/ui/Card"
import { useCharacterContext } from "../contexts/characterContext"
import { useSyncContext } from "../contexts/syncContext"
import { InventoryEditor } from "../features/characters/inventory/inventoryEditor"
import { TransferItemDialog } from "../features/characters/inventory/transferItemDialog"
import { useOptionalSessionRuntime } from "../features/session-runtime/useSessionRuntime"
import { ItemCreationDialog } from "../features/items/ItemCreationDialog"
import { itemJsonTemplate } from "../features/items/itemJsonGuide"
import type { Itemmable } from "../models/items/item"

export function GroundInventoryView() {
  const { userRole } = useSyncContext()
  const runtime = useOptionalSessionRuntime()
  const {
    groundInventory: localGroundInventory,
    transferCharacters,
    canViewCharacterDetails,
    addGroundItem,
    updateGroundItem,
    removeGroundItem,
    transferItem,
  } = useCharacterContext()
  const groundInventory = runtime?.inventoryState?.initialized
    ? runtime.inventoryState.groundInventory
    : localGroundInventory
  const [transferringItem, setTransferringItem] = useState<Itemmable | null>(null)
  const [creatingItem, setCreatingItem] = useState(false)
  const canManage = userRole === "master"
  const pendingConditionalLoot = canManage && runtime?.inventoryState?.initialized
    ? runtime.inventoryState.pendingConditionalLoot ?? []
    : []
  const resolveConditionalLoot = (pendingId: string, drop: boolean) => {
    runtime?.dispatchInventoryOperation({ type: "conditional.loot.resolve", characterId: "session", pendingId, drop })
  }

  const addItem = (item: Itemmable) => {
    if (runtime) {
      runtime.dispatchInventoryOperation({ type: "ground.item.add", characterId: "session", item })
      return
    }
    addGroundItem(item)
  }
  const updateItem = (itemId: string, updater: (item: Itemmable) => Itemmable) => {
    const item = groundInventory.find((entry) => entry.id === itemId)
    if (!item) return
    const next = updater(item)
    if (runtime) {
      runtime.dispatchInventoryOperation({ type: "ground.item.update", characterId: "session", itemId, item: next })
      return
    }
    updateGroundItem(itemId, updater)
  }
  const removeItem = (itemId: string) => {
    if (runtime) {
      runtime.dispatchInventoryOperation({ type: "ground.item.remove", characterId: "session", itemId })
      return
    }
    removeGroundItem(itemId)
  }
  const transfer = (request: Parameters<NonNullable<typeof transferItem>>[0]) => {
    if (runtime) {
      const characterId = request.to.type === "character" ? request.to.characterId : "session"
      runtime.dispatchInventoryOperation({ type: "inventory.item.transfer", characterId, request })
      return
    }
    transferItem?.(request)
  }

  return (
    <div className="grid w-full min-w-0 max-w-full gap-2 overflow-hidden">
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-textH">
                <PackageOpen className="h-4 w-4 shrink-0 text-accent" />
                <span className="break-words">Chão</span>
              </div>
              <p className="mt-1 break-words text-xs leading-5 text-textMuted">
                Itens largados por personagens ficam disponíveis aqui para todo o grupo.
              </p>
            </div>

            {canManage ? (
              <Button className="w-full sm:w-auto" size="sm" variant="primary" onClick={() => setCreatingItem(true)}>
                <Plus className="h-4 w-4" />
                Adicionar item
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:max-w-md">
            <Summary label="Itens diferentes" value={groundInventory.length} />
            <Summary label="Quantidade total" value={groundInventory.reduce((total, item) => total + Math.max(0, item.quantity ?? 0), 0)} />
          </div>
        </CardContent>
      </Card>

      {pendingConditionalLoot.length ? (
        <details open className="rounded-lg border border-warning p-2"><summary className="cursor-pointer text-sm font-semibold text-warning">Drops pendentes · {pendingConditionalLoot.length}</summary><Card>
          <CardHeader>
            <div className="text-sm font-semibold text-textH">Drops condicionais aguardando decisão</div>
            <p className="mt-1 text-xs leading-5 text-textMuted">Estes itens nunca caem automaticamente. Decida com base no que aconteceu na ficção.</p>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2">
              {pendingConditionalLoot.map((entry) => (
                <div key={entry.id} className="grid gap-2 rounded-lg border border-border bg-bg-subtle p-3 sm:grid-cols-[1fr_auto] sm:items-center">
                  <div>
                    <div className="text-sm font-medium text-textH">{entry.item.name} <span className="font-normal text-textMuted">— {entry.creatureName}</span></div>
                    {entry.dmHint ? <div className="mt-1 text-xs text-textMuted">{entry.dmHint}</div> : null}
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => resolveConditionalLoot(entry.id, false)}>Descartar</Button>
                    <Button size="sm" variant="primary" onClick={() => resolveConditionalLoot(entry.id, true)}>Dropar</Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card></details>
      ) : null}

      <InventoryEditor
        title="Itens no chão"
        description="Este inventário não possui limite de peso ou capacidade."
        items={groundInventory}
        emptyMessage="Não há itens largados no chão."
        onAddCompendiumItem={addItem}
        onAddItem={canManage ? addItem : undefined}
        onUpdateItem={canManage ? updateItem : undefined}
        onRemoveItem={canManage ? removeItem : undefined}
        onTransferItem={setTransferringItem}
        transferLabel="Pegar ou transferir"
      />

      <ItemCreationDialog
        open={canManage && creatingItem}
        title="Adicionar item ao chão"
        enableJson
        jsonGuide={buildItemAiGuide()}
        saveLabel="Adicionar ao chão"
        onClose={() => setCreatingItem(false)}
        onSave={(item) => {
          addItem(item)
          setCreatingItem(false)
        }}
      />

      <TransferItemDialog
        open={transferringItem !== null}
        item={transferringItem}
        from={{ type: "ground" }}
        characters={transferCharacters}
        canViewCharacterDetails={canViewCharacterDetails}
        onClose={() => setTransferringItem(null)}
        onTransfer={transfer}
      />
    </div>
  )
}

function buildItemAiGuide() {
  const guide = itemJsonTemplate()
  const consumableExample = guide.examples.consumable ?? {}

  return {
    ...guide,
    instructions: [
      ...guide.instructions,
      "Consumíveis com efeitos mecânicos devem usar `consumptionEffect`; `useText` sozinho é apenas texto descritivo e não altera a ficha.",
      "Em `consumptionEffect.persistence`, use `temporary` para criar uma condição removível ou `permanent` para incorporar os benefícios à ficha.",
      "Use um `consumptionEffect.id` estável e exclusivo. Consumir novamente um efeito com o mesmo ID atualiza o efeito existente em vez de criar duplicatas.",
      "Para efeitos temporários, informe `durationText` com a duração narrativa, como `1 minuto`, `8 horas` ou `até o próximo descanso longo`.",
      "Em `consumptionEffect.bonuses`, use a mesma estrutura descrita em `bonuses`; os bônus temporários permanecem enquanto a condição existir.",
      "Em `consumptionEffect.grantedSpells`, use `{index, castingMode, attribute?}`. Use `known` quando a magia deve usar espaços normais do personagem.",
      "Magias de efeitos temporários desaparecem quando a condição é removida. Magias de efeitos permanentes permanecem na ficha.",
      "Remova `consumptionEffect` quando o consumível possuir apenas um efeito narrativo ou manual que o sistema não precisa aplicar automaticamente.",
    ],
    enums: { ...guide.enums, consumableEffectPersistence: ["temporary", "permanent"] },
    fieldGuide: {
      ...guide.fieldGuide,
      consumptionEffect: "Objeto opcional usado somente por kind=consumable para aplicar benefícios automaticamente ao personagem quando uma unidade for consumida.",
      "consumptionEffect.id": "string recomendada, estável e exclusiva. Identifica o efeito para atualização e prevenção de duplicatas.",
      "consumptionEffect.name": "string exibida como nome da condição temporária ou característica permanente.",
      "consumptionEffect.description": "string com a explicação narrativa e mecânica dos benefícios concedidos.",
      "consumptionEffect.persistence": "obrigatório: temporary cria uma condição removível; permanent incorpora os benefícios à ficha.",
      "consumptionEffect.durationText": "string recomendada para temporary. Descreve a duração, por exemplo `1 hora`, `10 minutos` ou `até o próximo descanso longo`.",
      "consumptionEffect.bonuses": "BonusCollection opcional com a mesma estrutura do campo bonuses. Pode afetar CA, iniciativa, HP, ataques, dano, CDs, velocidade e atributos.",
      "consumptionEffect.grantedSpells": "lista opcional de {index, castingMode?, attribute?}. Use castingMode=known para conceder a magia usando espaços normais; index deve existir no catálogo.",
    },
    examples: {
      ...guide.examples,
      consumable: {
        ...consumableExample,
        name: "Elixir da força arcana",
        desc: "Concede força sobrenatural e acesso temporário à magia Salto.",
        useText: "Beba o elixir para receber seus efeitos.",
        consumptionEffect: {
          id: "elixir-forca-arcana-effect",
          name: "Força arcana",
          description: "O corpo do personagem é fortalecido magicamente.",
          persistence: "temporary",
          durationText: "1 hora",
          bonuses: { attribute: [{ attribute: "str", bonus: { type: "flat", value: 21, label: "Elixir da força arcana" } }] },
          grantedSpells: [{ index: "jump", castingMode: "known", attribute: "int" }],
        },
      },
      permanentConsumable: {
        id: "",
        name: "Tomo da visão interior",
        desc: "Consumível raro que altera permanentemente a percepção do leitor.",
        notes: "",
        quantity: 1,
        weight: 1,
        pocketable: true,
        kind: "consumable",
        magicItem: true,
        requiresAttunement: false,
        attuned: false,
        insideBagOfHolding: false,
        useText: "Leia e absorva o conhecimento do tomo.",
        consumptionEffect: {
          id: "tomo-visao-interior-effect",
          name: "Visão interior",
          description: "O conhecimento do tomo permanece incorporado ao personagem.",
          persistence: "permanent",
          bonuses: { passivePerception: [{ type: "add", value: 1, label: "Tomo da visão interior" }] },
          grantedSpells: [{ index: "detect-magic", castingMode: "known", attribute: "wis" }],
        },
      },
    },
  }
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border bg-bg-subtle p-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-textMuted">{label}</div>
      <div className="mt-1 text-lg font-bold text-textH">{value}</div>
    </div>
  )
}
