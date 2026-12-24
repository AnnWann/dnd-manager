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

  return (
    <label className="grid min-w-0 gap-1 text-xs text-textMuted">
      Condição inicial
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
    </label>
  )
}
