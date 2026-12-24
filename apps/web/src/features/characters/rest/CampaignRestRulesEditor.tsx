import { SharedFormulaEditor } from "../../customSystems/SharedFormulaEditor"
import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import {
  EXHAUSTION_FORMULA_FIELDS,
  REST_FORMULA_FIELDS,
  validateRestFormula,
  MAX_EXHAUSTION_LEVELS,
  normalizeCampaignRestRules,
  type CampaignRestRules,
  type RecoveryMode,
  type SpellSlotRecoveryMode,
} from "../../../shared/rest/campaignRestRules"

const REST_LABELS = {
  shortHealing: "Cura por Dado de Vida rolado",
  hitDice: "Dados de Vida a recuperar",
  spellSlots: "Espaços a recuperar por círculo",
  interval: "Descansos completos necessários",
}
const EXHAUSTION_LABELS = {
  d20: "Bônus ou penalidade no d20",
  advantage: "Vantagem quando o resultado for positivo",
  disadvantage: "Desvantagem quando o resultado for positivo",
  speed: "Deslocamento final em metros",
  maxHp: "Máximo de PV final",
  recovery: "Níveis removidos em descanso completo",
}
const FORMULA_EXAMPLES: Record<string, string> = {
  shortHealing: "max(0, die + con)",
  hitDice: "max(1, floor(maximum / 2))",
  spellSlots: "if(circle <= 3, ceil(missing / 2), 0)",
  interval: "if(level >= 10, 1, 2)",
  d20: "-2 * level",
  advantage: "if(check == 1, level == 1, 0)",
  disadvantage: "if(save == 1, level >= 3, level >= 1)",
  speed: "max(0, base - 1.5 * level)",
  maxHp: "if(level >= 4, floor(base / 2), base)",
  recovery: "min(level, 2)",
}

function RuleFormulaFields<K extends string>({ fields, labels, values, omit, onChange }: {
  fields: Record<K, readonly string[]>
  labels: Record<K, string>
  values?: Partial<Record<K, string>>
  omit?: K
  onChange: (key: K, value: string) => void
}) {
  return <div className="grid gap-3 sm:grid-cols-2">
    {(Object.keys(fields) as K[]).filter(key => key !== omit).map(key => {
      const value = values?.[key] ?? ""
      return <SharedFormulaEditor key={key} label={labels[key]} value={value}
        onChange={formula => onChange(key, formula.slice(0, 240))}
        variables={fields[key].map(path => ({ path, label: path, valueType: "number" }))}
        placeholder={FORMULA_EXAMPLES[key]}
        error={validateRestFormula(value, fields[key])} />
    })}
  </div>
}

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
          <Select value={rules.spellSlots} onChange={event => update({ spellSlots: event.target.value as SpellSlotRecoveryMode })}>
            <option value="all">Todos os gastos</option>
            <option value="half">Metade dos gastos por círculo (para cima)</option>
            <option value="levelBudget">Percentual dos níveis gastos, do menor círculo ao maior</option>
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
      {rules.spellSlots === "levelBudget" ? (
        <label className="grid gap-1 text-sm sm:max-w-xs">
          Percentual dos níveis gastos
          <Input type="number" min={0} max={100} value={rules.spellSlotBudgetPercent ?? 75}
            onChange={event => update({ spellSlotBudgetPercent: Number(event.target.value) })} />
          <span className="text-xs text-textMuted">
            Soma os níveis dos espaços gastos, aplica o percentual e arredonda para baixo. Cada espaço recuperado consome seu círculo em níveis. Descansos parciais reduzem o orçamento pela metade quando o intervalo é 1.
          </span>
        </label>
      ) : null}
      <p className="text-xs text-textMuted">O intervalo vale para espaços de magia comuns. Um descanso parcial interrompe a sequência. Espaços de pacto seguem a recuperação de descanso curto.</p>
      <details className="grid gap-3">
        <summary className="cursor-pointer text-sm font-semibold">Fórmulas de descanso</summary>
        <p className="my-2 text-xs text-textMuted">O campo vazio usa a regra acima. A fórmula de cura recebe o resultado de cada dado, e a de espaços roda para cada círculo.</p>
        <RuleFormulaFields fields={REST_FORMULA_FIELDS} labels={REST_LABELS} values={rules.formulas}
          omit={rules.spellSlots === "levelBudget" ? "spellSlots" : undefined}
          onChange={(key, formula) => update({ formulas: { ...rules.formulas, [key]: formula } })} />
      </details>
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
        {exhaustion.preset === "custom" ? (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Fórmulas de exaustão</summary>
            <p className="my-2 text-xs text-textMuted">check, attack e save indicam o tipo de teste. Vantagem e desvantagem se cancelam.</p>
            <RuleFormulaFields fields={EXHAUSTION_FORMULA_FIELDS} labels={EXHAUSTION_LABELS} values={exhaustion.formulas}
              onChange={(key, formula) => update({ exhaustion: { ...exhaustion, formulas: { ...exhaustion.formulas, [key]: formula } } })} />
          </details>
        ) : null}
        <p className="text-xs text-textMuted">Descrições são referência para a mesa. Os presets e as fórmulas aplicam os modificadores à ficha e às rolagens vinculadas a ela.</p>
      </div>
    </section>
  )
}
