import { AmmunitionSelectionList } from "../../../../../../packages/game-ui/src/AmmunitionSelectionList"
import { WeaponAmmunitionBar } from "../../../../../../packages/game-ui/src/WeaponAmmunitionBar"
import { useEffect, useMemo, useState } from "react"

import { Button } from "../../../components/ui/Button"
import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import { Modal } from "../../../components/ui/Modal"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import {
  getAmmunitionQuantity,
  getAmmunitionRepresentative,
  getSelectedAmmunitionKeys,
  getWeaponAmmunitionShots,
  groupAmmunitionInventory,
} from "../../../models/items/Ammunition"
import {
  hasWeaponProperty,
  type Weapon,
  type AmmunitionRecovery,
} from "../../../models/items/equipment/Weapon"
import { useOptionalSessionRuntime } from "../../session-runtime/useSessionRuntime"

export function WeaponAmmunitionQuickControl({
  character,
  weapon,
  updateCharacter,
}: {
  character: CharacterTemplate
  weapon: Weapon
  updateCharacter: (
    characterId: string,
    updater: (character: CharacterTemplate) => CharacterTemplate,
  ) => void
}) {
  const runtime = useOptionalSessionRuntime()
  const storedInventory = character.get("inventory") ?? []
  const pockets = character.get("equipment").pockets
  const inventory = useMemo(() => [...pockets, ...storedInventory], [pockets, storedInventory])
  const ammunitionGroups = useMemo(
    () => groupAmmunitionInventory(inventory),
    [inventory],
  )
  const [open, setOpen] = useState(false)
  const [draftCompatible, setDraftCompatible] = useState<string[]>([])
  const [draftSelected, setDraftSelected] = useState<string[]>([])
  const [draftRecovery, setDraftRecovery] = useState<Record<string, AmmunitionRecovery>>({})
  const [spendQuantity, setSpendQuantity] = useState(1)

  const compatibleKeys = weapon.compatibleAmmunitionKeys ?? []
  const selectedKeys = getSelectedAmmunitionKeys(weapon)
  const activeItems = selectedKeys.map(key => ({
    key, item: getAmmunitionRepresentative(inventory, key), quantity: getAmmunitionQuantity(inventory, key),
  }))
  const activeQuantity = getWeaponAmmunitionShots(inventory, weapon)
  const options = ammunitionGroups.map(group => ({ key: group.key, name: group.item.name || "Munição", description: group.item.desc, quantity: group.quantity }))
  // Keep unavailable selections visible so depletion cannot silently switch ammunition.
  for (const key of new Set([...compatibleKeys, ...draftCompatible, ...selectedKeys])) {
    if (!options.some(option => option.key === key)) options.push({ key, name: "Munição indisponível", description: "Este tipo não tem estoque no inventário.", quantity: 0 })
  }
  const configurationChanged = JSON.stringify(draftSelected) !== JSON.stringify(selectedKeys)
    || JSON.stringify(draftCompatible) !== JSON.stringify(compatibleKeys)
    || JSON.stringify(draftRecovery) !== JSON.stringify(weapon.ammunitionRecovery ?? {})

  useEffect(() => {
    if (!open) return
    setDraftCompatible([...compatibleKeys])
    setDraftSelected([...selectedKeys])
    setDraftRecovery(structuredClone(weapon.ammunitionRecovery ?? {}))
    setSpendQuantity(1)
  }, [open])

  if (!hasWeaponProperty(weapon, "ammunition")) return null

  function saveConfiguration() {
    const compatible = Array.from(new Set(draftCompatible))
    const selected = [...new Set(draftSelected)].filter(key => compatible.includes(key))

    updateCharacter(character.get("id"), (current) => {
      const equipment = current.get("equipment")
      return current.with("equipment", {
        ...equipment,
        weapons: equipment.weapons.map((currentWeapon) =>
          currentWeapon.id === weapon.id
            ? {
                ...currentWeapon,
                compatibleAmmunitionKeys: compatible,
                selectedAmmunitionKeys: selected,
                selectedAmmunitionKey: selected[0],
                ammunitionRecovery: Object.fromEntries(Object.entries(draftRecovery).filter(([key]) => compatible.includes(key))),
              }
            : currentWeapon,
        ),
      })
    })
    setOpen(false)
  }

  function spend(quantity: number) {
    if (!runtime || !selectedKeys.length || activeQuantity <= 0) return
    const requested = Math.max(1, Math.min(100, activeQuantity, Math.trunc(quantity) || 1))
    runtime.dispatchInventoryOperation({
      type: "character.ammunition.spend",
      characterId: character.get("id"),
      weaponId: weapon.id,
      ammunitionKeys: selectedKeys,
      quantity: requested,
    })
  }

  function toggleCompatible(key: string, checked: boolean) {
    setDraftCompatible(current => checked ? [...new Set([...current, key])] : current.filter(entry => entry !== key))
    if (!checked) setDraftSelected(current => current.filter(entry => entry !== key))
    else setDraftSelected(current => current.length ? current : [key])
  }

  return (
    <>
      <WeaponAmmunitionBar
        name={selectedKeys.length ? activeItems.map(active => active.item?.name || "Munição indisponível").join(" + ") : compatibleKeys.length ? "Selecionar munição" : "Configurar munição"}
        description={activeItems.length === 1 ? activeItems[0].item?.desc : undefined}
        components={activeItems.map(active => ({ name: active.item?.name || "Munição indisponível", quantity: active.quantity }))}
        quantity={activeQuantity}
        canSpend={Boolean(runtime && activeQuantity > 0)}
        onConfigure={() => setOpen(true)}
        onSpend={() => spend(1)}
      />

      {open ? (
        <Modal
          title={`Munição — ${weapon.name || "Arma"}`}
          onClose={() => setOpen(false)}
          className="max-w-xl"
        >
          <div className="grid gap-4">
            <div>
              <div className="text-sm font-semibold text-textH">Munições compatíveis</div>
              <p className="mt-1 text-xs leading-5 text-textMuted">
                Marque os tipos compatíveis e selecione todos os que serão consumidos juntos em cada disparo.
                A munição dos bolsos e do inventário é somada; o gasto usa primeiro os bolsos.
                Rolar o ataque gasta uma unidade de cada tipo selecionado; rolar só o dano não gasta novamente.
              </p>
            </div>

            <AmmunitionSelectionList
              options={options}
              compatibleKeys={draftCompatible}
              selectedKeys={draftSelected}
              onToggleCompatible={toggleCompatible}
              onSelect={(key, checked) => setDraftSelected(current => checked ? [...new Set([...current, key])].slice(0, 20) : current.filter(entry => entry !== key))}
              renderConfiguration={key => {
                const rule = draftRecovery[key] ?? { mode: "keep" }
                const name = options.find(option => option.key === key)?.name || "Munição"
                return <div className="mt-3 grid min-w-0 gap-2">
                  <label className="grid gap-1 text-xs text-text">
                    Após usar nesta arma
                    <Select aria-label={`${name}: após usar`} value={rule.mode}
                      onChange={event => setDraftRecovery(current => ({ ...current, [key]: event.target.value === "chance"
                        ? { mode: "chance", breakChance: 50 } : { mode: event.target.value as "keep" | "destroy" } }))}>
                      <option value="keep">Sempre manter para recuperar</option>
                      <option value="destroy">Destruir ao usar</option>
                      <option value="chance">Chance de quebrar</option>
                    </Select>
                  </label>
                  {rule.mode === "chance" && <label className="grid gap-1 text-xs text-text">
                    Chance de quebrar por unidade (%)
                    <Input aria-label={`${name}: chance de quebrar (%)`} type="number" min={0} max={100} step={1}
                      value={rule.breakChance} onChange={event => setDraftRecovery(current => ({ ...current,
                        [key]: { mode: "chance", breakChance: Math.max(0, Math.min(100, Number(event.target.value) || 0)) },
                      }))}/>
                  </label>}
                  <p className="text-xs text-textMuted">As unidades que permanecerem inteiras vão para o chão e podem ser recuperadas.</p>
                </div>
              }}
            />

            {runtime && activeQuantity > 0 ? (
              <div className="grid gap-2 border-t border-border pt-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <label className="grid gap-1 text-xs text-text">
                  Gastar munição de quantos disparos?
                  <Input
                    type="number"
                    min={1}
                    max={Math.min(100, activeQuantity)}
                    inputMode="numeric"
                    value={spendQuantity}
                    onChange={(event) =>
                      setSpendQuantity(
                        Math.max(1, Math.min(100, activeQuantity, Math.trunc(Number(event.target.value) || 1))),
                      )
                    }
                  />
                </label>
                <Button
                  variant="secondary"
                  disabled={configurationChanged}
                  title={configurationChanged ? "Salve a configuração antes de gastar munição." : "Gastar todas as munições da configuração salva."}
                  onClick={() => {
                    spend(spendQuantity)
                    setOpen(false)
                  }}
                >
                  Gastar {spendQuantity} disparo(s)
                </Button>
              </div>
            ) : null}

            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button variant="primary" onClick={saveConfiguration}>
                Salvar munições
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
