import { Input } from "../../components/ui/Input"
import { Select } from "../../components/ui/Select"
import { WEAR_CATEGORIES, normalizeCreatureWear, validateWearFormula, type CreatureWearSettings, type WearMode } from "../../shared/creatures/creatureWear"

export const WEAR_LABELS = {
  hp: "PV", hitDice: "Dados de Vida", spellSlots: "Espaços de magia",
  limited: "Usos limitados e magias inatas", longRest: "Habilidades de descanso longo",
  shortRest: "Habilidades de descanso curto",
}
export const WEAR_MODES: Record<WearMode, string> = {
  automatic: "Desgaste automático", full: "Recursos completos",
  manual: "Condição manual", preserve: "Preservar estado anterior",
}

export function CreatureWearSettingsEditor({ value, onChange }: {
  value?: CreatureWearSettings
  onChange: (value: CreatureWearSettings) => void
}) {
  const settings = normalizeCreatureWear(value)
  const update = (patch: Partial<CreatureWearSettings>) => onChange({ ...settings, ...patch })
  const error = validateWearFormula(settings.formula)
  return (
    <section className="grid gap-3 rounded-xl border border-border bg-bg p-4">
      <h2 className="font-semibold text-textH">Condição Inicial da Criatura</h2>
      <label><input type="checkbox" checked={settings.enabled} onChange={event => update({ enabled: event.target.checked })} /> Ativar desgaste</label>
      {settings.enabled ? <>
        <label className="grid gap-1">Fórmula <Input maxLength={240} value={settings.formula}
          onChange={event => update({ formula: event.target.value })} /></label>
        {error ? <p role="alert" className="text-danger">{error}</p> : null}
        <label className="grid gap-1">Modo padrão
          <Select value={settings.mode} onChange={event => update({ mode: event.target.value as WearMode })}>
            {Object.entries(WEAR_MODES).map(([mode, name]) => <option key={mode} value={mode}>{name}</option>)}
          </Select>
        </label>
        <div className="grid gap-1 sm:grid-cols-2">
          {([
            ["onInitiative", "Ao entrar na iniciativa"], ["onToken", "Ao criar token no Owlbear"],
            ["unique", "Inicializar criaturas únicas sem histórico"], ["shared", "Compartilhar condição no grupo"],
          ] as const).map(([key, label]) => <label key={key}>
            <input type="checkbox" checked={settings[key]} onChange={event => update({ [key]: event.target.checked })} /> {label}
          </label>)}
        </div>
        <fieldset className="grid gap-1 sm:grid-cols-2">
          <legend>Recursos afetados</legend>
          {WEAR_CATEGORIES.map(key => <label key={key}><input type="checkbox" checked={settings.categories.includes(key)}
            onChange={event => update({ categories: event.target.checked ? [...settings.categories, key] : settings.categories.filter(category => category !== key) })} /> {WEAR_LABELS[key]}</label>)}
        </fieldset>
        <label className="grid gap-1">Arredondamento dos recursos
          <Select value={settings.rounding} onChange={event => update({ rounding: event.target.value as CreatureWearSettings["rounding"] })}>
            <option value="down">Para baixo</option><option value="nearest">Mais próximo</option><option value="up">Para cima</option>
          </Select>
        </label>
        <details>
          <summary>Tabela de condições</summary>
          {settings.conditions.map((row, index) => {
            const change = (patch: Partial<typeof row>) => update({ conditions: settings.conditions.map((item, i) => i === index ? { ...item, ...patch } : item) })
            return <div key={row.id} className="my-2 grid gap-2 sm:grid-cols-4">
              <label>Nome<Input value={row.name} onChange={event => change({ name: event.target.value })} /></label>
              <label>Resultado máximo<Input type="number" value={row.max ?? ""} disabled={row.max === null} placeholder="Sem limite" onChange={event => change({ max: Number(event.target.value) })} /></label>
              <label>PV (%)<Input type="number" min={0} max={100} value={row.hp} onChange={event => change({ hp: Number(event.target.value) })} /></label>
              <label>Recursos (%)<Input type="number" min={0} max={100} value={row.resources} onChange={event => change({ resources: Number(event.target.value) })} /></label>
              {row.max !== null ? <button type="button" onClick={() => update({ conditions: settings.conditions.filter(item => item.id !== row.id) })}>Excluir condição</button> : null}
            </div>
          })}
          <button type="button" disabled={settings.conditions.length >= 20} onClick={() => update({ conditions: [
            ...settings.conditions, { id: crypto.randomUUID(), name: "Nova condição", max: 20, hp: 100, resources: 100 },
          ] })}>Adicionar condição</button>
          <p className="text-xs text-textMuted">O orçamento de espaços sempre é arredondado para baixo. Os PV iniciais têm mínimo de 1.</p>
        </details>
        <details>
          <summary>Modificadores circunstanciais</summary>
          {settings.modifiers.map(row => <div key={row.id} className="my-2 flex gap-2">
            <Input aria-label="Nome do modificador" value={row.name} onChange={event => update({ modifiers: settings.modifiers.map(item => item.id === row.id ? { ...item, name: event.target.value } : item) })} />
            <Input aria-label="Valor do modificador" type="number" value={row.value} onChange={event => update({ modifiers: settings.modifiers.map(item => item.id === row.id ? { ...item, value: Number(event.target.value) } : item) })} />
            <button type="button" onClick={() => update({ modifiers: settings.modifiers.filter(item => item.id !== row.id) })}>Excluir</button>
          </div>)}
          <button type="button" disabled={settings.modifiers.length >= 30} onClick={() => update({ modifiers: [...settings.modifiers, { id: crypto.randomUUID(), name: "Novo modificador", value: 0 }] })}>Adicionar modificador</button>
        </details>
      </> : null}
    </section>
  )
}
