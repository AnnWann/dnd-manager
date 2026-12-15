import { useEffect } from "react"
import { getCharacterGrantedSpells } from "../../../models/characters/characterGrantedSpells"
import { Select } from "../../../components/ui/Select"
import { useOptionalMagicContext } from "../../../contexts/magicContext"
import type { DamageBonusFilter, DamageBonusScope, DamageBonusDelivery } from "../../../models/bonuses/Bonus"
import { DAMAGE_BONUS_SCOPES, DAMAGE_BONUS_DELIVERIES } from "../../../models/bonuses/DamageBonus"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import type { Attribute } from "../../../models/sheet/Attribute"
import { getEquippedItems } from "../../../models/characters/characterStats"
import { attributeShort } from "../../../lib/attributeShorts"

const ATTRIBUTES: Attribute[] = ["str", "dex", "con", "int", "wis", "cha"]

export function DamageBonusFilterFields({ filter, onChange, character, owningWeapon }: {
  filter: DamageBonusFilter
  onChange: (filter: DamageBonusFilter) => void
  character?: CharacterTemplate
  owningWeapon?: { id: string; name: string }
}) {
  const magic = useOptionalMagicContext()
  const weapons = [...new Map([
    ...(owningWeapon ? [owningWeapon] : []),
    ...(character?.get("equipment").weapons ?? []),
    ...(character?.get("inventory") ?? []).filter(item => item.equipSlot === "weapon"),
  ].map(item => [item.id, { id: item.id, name: item.name }])).values()]
  const abilities = character ? [...new Map([
    ...character.getCharacterAbilities(),
    ...(character.get("sheet").race.naturalAbilities ?? []),
    ...getEquippedItems(character).flatMap(item => item.abilities ?? []),
  ].map(ability => [ability.originalAbilityId ?? ability.id, { id: ability.originalAbilityId ?? ability.id, name: ability.name }])).values()] : []
  const spellIndexes = JSON.stringify([...new Set([
    ...(character?.ggetSpells() ?? []).map(entry => entry.spells.id),
    ...(character ? getCharacterGrantedSpells(character).map(entry => entry.index) : []),
    ...(filter.spellId ? [filter.spellId] : []),
  ])])
  const ensureSpells = magic?.ensureOfficialSpells
  useEffect(() => {
    if (filter.scope === "spell" && ensureSpells) void ensureSpells(JSON.parse(spellIndexes)).catch(() => {})
  }, [filter.scope, spellIndexes, ensureSpells])
  const spells = magic?.spells ?? []
  const weaponScope = filter.scope === "weapon" || filter.scope === "weaponOrUnarmed"
  const fixedAttack = filter.scope === "attack" || filter.scope === "weapon" || filter.scope === "weaponOrUnarmed" || filter.scope === "unarmed"
  function changeScope(scope: DamageBonusScope) {
    onChange({
      scope, attribute: filter.attribute,
      delivery: ["attack", "weapon", "weaponOrUnarmed", "unarmed"].includes(scope) ? undefined : filter.delivery,
      weaponId: undefined,
    })
  }
  return <div className="grid gap-3 rounded-lg border border-accentBorder bg-accentBg/30 p-3">
    <label className="grid gap-1 text-xs text-textH">Aplica-se a
      <Select aria-label="Dano: aplica-se a" value={filter.scope} onChange={event => changeScope(event.target.value as DamageBonusScope)}>
        {DAMAGE_BONUS_SCOPES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </Select>
    </label>
    {!fixedAttack ? <label className="grid gap-1 text-xs text-textH">Quando o dano acontece
      <Select aria-label="Dano: quando acontece" value={filter.delivery ?? "any"} onChange={event => onChange({ ...filter, delivery: event.target.value === "any" ? undefined : event.target.value as DamageBonusDelivery })}>
        <option value="any">Com ou sem ataque / teste</option>
        {DAMAGE_BONUS_DELIVERIES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </Select>
    </label> : null}
    <label className="grid gap-1 text-xs text-textH">Atributo usado no ataque ou efeito
      <Select aria-label="Dano: atributo" value={filter.attribute ?? "any"} onChange={event => onChange({ ...filter, attribute: event.target.value === "any" ? undefined : event.target.value as Attribute })}>
        <option value="any">Qualquer atributo</option>
        {ATTRIBUTES.map(attribute => <option key={attribute} value={attribute}>{attributeShort(attribute)}</option>)}
      </Select>
    </label>
    {weaponScope && (weapons.length > 0 || filter.weaponId) ? <label className="grid gap-1 text-xs text-textH">Arma
      <Select aria-label="Dano: arma" disabled={Boolean(owningWeapon)} value={owningWeapon?.id ?? filter.weaponId ?? "any"} onChange={event => onChange({ ...filter, weaponId: event.target.value === "any" ? undefined : event.target.value })}>
        <option value="any">Todas as armas{filter.scope === "weaponOrUnarmed" ? " e ataques desarmados" : ""}</option>
        {weapons.map(weapon => <option key={weapon.id} value={weapon.id}>{weapon.name || "Arma sem nome"}{weapon.id === owningWeapon?.id ? " (esta arma)" : ""}</option>)}
        {filter.weaponId && !weapons.some(weapon => weapon.id === filter.weaponId) ? <option value={filter.weaponId}>Arma selecionada (fora do inventário)</option> : null}
      </Select>
    </label> : null}
    {filter.scope === "spell" && (spells.length > 0 || filter.spellId) ? <label className="grid gap-1 text-xs text-textH">Magia
      <Select aria-label="Dano: magia" value={filter.spellId ?? "any"} onChange={event => onChange({ ...filter, spellId: event.target.value === "any" ? undefined : event.target.value })}>
        <option value="any">Todas as magias</option>
        {spells.map(spell => <option key={spell.index} value={spell.index}>{spell.displayName || spell.name}</option>)}
        {filter.spellId && !spells.some(spell => spell.index === filter.spellId) ? <option value={filter.spellId}>Magia selecionada (fora do catálogo)</option> : null}
      </Select>
    </label> : null}
    {filter.scope === "ability" && (abilities.length > 0 || filter.abilityId) ? <label className="grid gap-1 text-xs text-textH">Habilidade
      <Select aria-label="Dano: habilidade" value={filter.abilityId ?? "any"} onChange={event => onChange({ ...filter, abilityId: event.target.value === "any" ? undefined : event.target.value })}>
        <option value="any">Todas as habilidades</option>
        {abilities.map(ability => <option key={ability.id} value={ability.id}>{ability.name || "Habilidade sem nome"}</option>)}
        {filter.abilityId && !abilities.some(ability => ability.id === filter.abilityId) ? <option value={filter.abilityId}>Habilidade selecionada (fora da ficha)</option> : null}
      </Select>
    </label> : null}
    <p className="text-[11px] leading-4 text-textMuted">O bônus só vale quando todos os filtros escolhidos forem atendidos. Não altera a chance de acertar nem a cura.</p>
  </div>
}
