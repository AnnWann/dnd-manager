import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import {
  MAX_EXHAUSTION_LEVELS,
  normalizeCampaignRestRules,
  type CampaignRestRules,
  type RecoveryMode,
} from "../../../shared/rest/campaignRestRules"

export function CampaignRestRulesEditor({
  value,
  onChange,
}: {
  value: CampaignRestRules | undefined
  onChange: (value: CampaignRestRules) => void
}) {
  const rules = normalizeCampaignRestRules(value)
  const exhaustion = rules.exhaustion

  function update(patch: Partial<CampaignRestRules>) {
    onChange(normalizeCampaignRestRules({ ...rules, ...patch }))
  }

  return (
    <section className="grid gap-4 rounded-xl border border-border bg-bg p-4">
      <h2 className="font-semibold text-textH">Recuperação no descanso longo</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1 text-sm">
          Dados de Vida
          <Select value={rules.hitDice} onChange={event => update({ hitDice: event.target.value as RecoveryMode })}>
            <option value="all">Todos os gastos</option>
            <option value="half">Até metade do máximo (mín. 1)</option>
            <option value="none">Nenhum</option>
          </Select>
        </label>
        <label className="grid gap-1 text-sm">
          Espaços de magia
          <Select value={rules.spellSlots} onChange={event => update({ spellSlots: event.target.value as RecoveryMode })}>
            <option value="all">Todos os gastos</option>
            <option value="half">Metade dos gastos por círculo (para cima)</option>
            <option value="none">Nenhum</option>
          </Select>
        </label>
        <label className="grid gap-1 text-sm">
          Descansos completos por recuperação
          <Input type="number" min={1} max={30} value={rules.spellSlotRestInterval}
            disabled={rules.spellSlots === "none"}
            onChange={event => update({ spellSlotRestInterval: Number(event.target.value) })} />
        </label>
      </div>
      <p className="text-xs text-textMuted">O intervalo vale para espaços de magia comuns. Um descanso parcial interrompe a sequência. Espaços de pacto seguem a recuperação de descanso curto.</p>
      <div className="grid gap-3 border-t border-border pt-4">
        <h2 className="font-semibold text-textH">Exaustão</h2>
        <label className="grid gap-1 text-sm">
          Regras da campanha
          <Select value={exhaustion.preset} onChange={event => update({
            exhaustion: { ...exhaustion, preset: event.target.value as typeof exhaustion.preset },
          })}>
            <option value="legacy">Comportamento atual da campanha</option>
            <option value="2014">D&D 2014</option>
            <option value="2024">D&D 2024</option>
            <option value="custom">Personalizado</option>
          </Select>
        </label>
        {exhaustion.preset === "custom" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              Número de níveis
              <Input type="number" min={1} max={MAX_EXHAUSTION_LEVELS} value={exhaustion.levels.length}
                onChange={event => {
                  const length = Math.max(1, Math.min(MAX_EXHAUSTION_LEVELS, Number(event.target.value) || 1))
                  update({ exhaustion: { ...exhaustion, levels: Array.from({ length }, (_, i) => exhaustion.levels[i] ?? "") } })
                }} />
            </label>
            <label className="grid gap-1 text-sm">
              Níveis removidos por descanso completo
              <Input type="number" min={0} max={MAX_EXHAUSTION_LEVELS} value={exhaustion.recoverOnLongRest}
                onChange={event => update({ exhaustion: { ...exhaustion, recoverOnLongRest: Number(event.target.value) } })} />
            </label>
          </div>
        ) : null}
        {exhaustion.preset !== "legacy" ? (
          <ol className="grid gap-2 text-sm">
            {exhaustion.levels.map((effect, index) => (
              <li key={index}>
                {exhaustion.preset === "custom" ? (
                  <label className="grid gap-1">
                    Efeito do nível {index + 1}
                    <Input maxLength={300} value={effect} onChange={event => update({
                      exhaustion: { ...exhaustion, levels: exhaustion.levels.map((entry, i) => i === index ? event.target.value : entry) },
                    })} />
                  </label>
                ) : `${index + 1}. ${effect}`}
              </li>
            ))}
          </ol>
        ) : null}
        <p className="text-xs text-textMuted">A ficha mostra os efeitos como referência. A recuperação de níveis é aplicada ao concluir o descanso.</p>
      </div>
    </section>
  )
}
