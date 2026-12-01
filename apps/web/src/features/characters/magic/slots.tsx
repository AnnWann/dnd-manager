// features/characters/spells/SpellSlotsEditor.tsx

import { ResourcePill } from "../../../../../../packages/game-ui/src/ResourcePill"
import { Card, CardContent, CardHeader } from "../../../components/ui/Card"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import { getCustomSpellSlotPools } from "../../../models/characters/customClassConfig"
import type { MagicCircleLevel } from "../../../models/magic/spells/spellDefinitions"
import { useOptionalSessionRuntime } from "../../session-runtime/useSessionRuntime"

type Props = {
  character: CharacterTemplate
  updateCharacter: (characterId: string, updater: (c: CharacterTemplate) => CharacterTemplate) => void
}

const SLOT_LEVELS: MagicCircleLevel[] = [1, 2, 3, 4, 5, 6, 7, 8, 9]

export function SpellSlotsEditor({ character, updateCharacter }: Props) {
  const runtime = useOptionalSessionRuntime()
  const characterId = character.get("id")
  const slots = character.getSpellSlots()
  const pactSlots = character.getPactSlots()
  const customPools = getCustomSpellSlotPools(character)

  function spendSlot(level: MagicCircleLevel) {
    if (runtime) { runtime.dispatchMagicOperation({ type: "character.spellSlot.spend", characterId, level }); return }
    updateCharacter(characterId, (c) => c.spendSpellSlot(level))
  }
  function restoreSlot(level: MagicCircleLevel) {
    if (runtime) { runtime.dispatchMagicOperation({ type: "character.spellSlot.restore", characterId, level }); return }
    updateCharacter(characterId, (c) => c.restoreSpellSlot(level))
  }
  function spendPactSlot() {
    if (runtime) { runtime.dispatchMagicOperation({ type: "character.pactSlot.spend", characterId }); return }
    updateCharacter(characterId, (c) => c.spendPactSlot())
  }
  function restorePactSlot() {
    if (runtime) { runtime.dispatchMagicOperation({ type: "character.pactSlot.restore", characterId }); return }
    updateCharacter(characterId, (c) => c.restorePactSlot())
  }
  function mutateCustom(poolId: string, level: MagicCircleLevel, action: "spend" | "restore") {
    if (runtime) {
      runtime.dispatchMagicOperation({
        type: action === "spend" ? "character.customSpellSlot.spend" : "character.customSpellSlot.restore",
        characterId,
        poolId,
        level,
      })
      return
    }
    void import("../../../models/characters/customClassConfig").then(({ spendCustomSpellSlot, restoreCustomSpellSlot }) => {
      updateCharacter(characterId, (current) => action === "spend"
        ? spendCustomSpellSlot(current, poolId, level)
        : restoreCustomSpellSlot(current, poolId, level))
    })
  }

  return (
    <Card>
      <CardHeader>
        <div className="text-sm font-semibold text-textH">Espaços de magia</div>
        <div className="mt-1 text-xs text-text">Slots derivados das classes e pools adicionais configurados.</div>
      </CardHeader>
      <CardContent>
        <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-2">
          {SLOT_LEVELS.map((level) => {
            const slot = slots[level]
            if (!slot || slot.max <= 0) return null
            return <SlotRow key={level} label={`Nível ${level}`} current={slot.current} max={slot.max} onSpend={() => spendSlot(level)} onRestore={() => restoreSlot(level)} />
          })}
          {pactSlots ? <SlotRow label={`Pacto — Nível ${pactSlots.level}`} current={pactSlots.current} max={pactSlots.max} onSpend={spendPactSlot} onRestore={restorePactSlot} /> : null}
          {customPools.map((pool) => (
            <div key={pool.id} className="col-span-full rounded-lg border border-accentBorder bg-accentBg/20 p-2">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-textH">{pool.name}</div>
                  <div className="text-[11px] text-textMuted">Pool independente • recupera em descanso {pool.recovery === "short" ? "curto" : "longo"}</div>
                </div>
              </div>
              <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-2">
                {SLOT_LEVELS.map((level) => {
                  const slot = pool.slots[level]
                  if (!slot || slot.max <= 0) return null
                  return <SlotRow key={`${pool.id}-${level}`} label={`Nível ${level}`} current={slot.current} max={slot.max} compact onSpend={() => mutateCustom(pool.id, level, "spend")} onRestore={() => mutateCustom(pool.id, level, "restore")} />
                })}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

function SlotRow({ label, current, max, onSpend, onRestore }: {
  label: string; current: number; max: number; onSpend: () => void; onRestore: () => void; compact?: boolean
}) {
  return <ResourcePill label={label} current={current} max={max} onDecrease={onSpend} onIncrease={onRestore} />
}
