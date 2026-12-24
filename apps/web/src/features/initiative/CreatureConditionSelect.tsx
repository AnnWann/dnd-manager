import { Select } from "../../components/ui/Select"
import type { CreatureWearSettings, WearRequest } from "../../shared/creatures/creatureWear"

type Props = {
  settings: CreatureWearSettings
  value?: WearRequest
  onChange: (request?: WearRequest) => void
  creatureName: string
  rollingEnabled: boolean
  disabled?: boolean
}

export function CreatureConditionSelect({
  settings, value, onChange, creatureName, rollingEnabled, disabled,
}: Props) {
  const conditions = settings.conditions.filter(row => row.hp < 100 || row.resources < 100).reverse()
  const canRoll = rollingEnabled && settings.formula.trim().length > 0
  const selected = value?.mode === "manual" ? "condition:" + value.condition : value?.mode ?? ""

  const modifier = value?.manual ?? 0
  const adjustment = modifier === 0 ? "Neutro" : modifier > 0 ? `+${modifier}` : String(modifier)

  return (
    <div className="grid min-w-0 gap-1 text-xs text-textMuted">
      <span>Condição inicial</span>
      <Select
        aria-label={`Condição inicial de ${creatureName}`}
        className="h-9 w-full min-w-0 rounded-lg border border-border bg-bg px-2 text-sm text-textH"
        disabled={disabled}
        value={selected}
        onChange={event => {
          const choice = event.target.value
          if (choice === "automatic") onChange({ mode: "automatic" })
          else if (choice.startsWith("condition:")) onChange({ mode: "manual", condition: choice.slice("condition:".length) })
          else onChange(undefined)
        }}
      >
        <option value="">Recursos completos</option>
        {conditions.map(row => (
          <option key={row.id} value={`condition:${row.id}`}>
            {row.name} · {row.hp}% PV · {row.resources}% recursos
          </option>
        ))}
        {canRoll ? <option value="automatic">Rolar condição</option> : null}
      </Select>
      {canRoll && value?.mode === "automatic" ? (
        <label className="mt-1 grid gap-1">
          <span className="flex justify-between gap-2">
            <span>Ajuste da rolagem</span>
            <span>{adjustment}</span>
          </span>
          <input
            type="range"
            min={-5}
            max={5}
            step={1}
            value={modifier}
            disabled={disabled}
            aria-label={`Ajuste da rolagem de ${creatureName}`}
            aria-valuetext={modifier === 0 ? "Neutro" : `${adjustment}, condição ${modifier > 0 ? "melhor" : "pior"} mais provável`}
            className="w-full accent-accent"
            onChange={event => onChange({ ...value, manual: event.currentTarget.valueAsNumber })}
          />
          <span className="flex justify-between gap-2" aria-hidden="true">
            <span>Pior condição</span>
            <span>Melhor condição</span>
          </span>
        </label>
      ) : null}
    </div>
  )
}
