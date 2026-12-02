import { useState } from "react";
import {
  Dices,
  RotateCcw,
  FlaskConical,
  Zap,
  Moon,
  TimerReset,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import type { PackageDefinition, RuleAction, RuleRoll } from "./model";
import {
  errorMessage,
  evaluateRuleFormula,
  executeTestAction,
  initialTestState,
  rollRule,
  validatePackage,
  type RollResult,
} from "./runtime";

type Entry = { id: string; name: string; detail: string; result?: RollResult };

export function PackageTestBench({
  definition: d,
  sheetOnly = false,
}: {
  definition: PackageDefinition;
  sheetOnly?: boolean;
}) {
  const [state, setState] = useState(() => initialTestState(d));
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [diceMode, setDiceMode] = useState("digital");
  const [manual, setManual] = useState("");
  const [selectedRoll, setSelectedRoll] = useState(d.rolls[0]?.id ?? "");
  const groups = [...new Set(d.fields.map((f) => f.section || "Geral"))];
  const issues = validatePackage(d);
  const invalid = issues.length > 0;

  function addEntry(entry: Omit<Entry, "id">) {
    setEntries((prev) =>
      [{ ...entry, id: crypto.randomUUID() }, ...prev].slice(0, 30),
    );
  }
  function manualResults() {
    if (diceMode !== "physical") return undefined;
    if (!manual.trim())
      throw new Error(
        "Informe os resultados dos dados físicos antes de testar.",
      );
    return manual
      .trim()
      .split(/[\s,;]+/)
      .map(Number);
  }
  function runRoll(roll: RuleRoll) {
    try {
      const result = rollRule(roll, d, state, manualResults());
      addEntry({
        name: roll.name,
        detail: diceMode === "physical" ? "Dados físicos" : "Dados digitais",
        result,
      });
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  function runAction(action: RuleAction) {
    try {
      const resolved = executeTestAction(
        action,
        d,
        state,
        action.rollId ? manualResults() : undefined,
      );
      setState(resolved.state);
      const resource = d.resources.find((r) => r.id === action.resourceId);
      addEntry({
        name: action.name,
        detail: resource
          ? `${action.cost} de ${resource.name} consumido(s)`
          : "Sem custo de recurso",
        result: resolved.result,
      });
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  function recover(event: "rest" | "round") {
    const resources = { ...state.resources };
    const recovered = d.resources.filter((r) => r.recovery === event);
    recovered.forEach((r) => {
      resources[r.id] = r.maximum;
    });
    setState({ ...state, resources });
    addEntry({
      name: event === "rest" ? "Descanso concluído" : "Rodada encerrada",
      detail: recovered.length
        ? `Recuperados: ${recovered.map((r) => r.name).join(", ")}.`
        : "Nenhum recurso configurado para este evento.",
    });
  }
  const selected = d.rolls.find((r) => r.id === selectedRoll);

  return (
    <div className={sheetOnly ? "rp-bench" : "rp-bench rp-bench-split"}>
      <section className="rp-test-sheet">
        <div className="rp-sheet-header">
          <span className="rp-template-icon">
            <FlaskConical size={23} />
          </span>
          <div>
            <span className="rp-eyebrow">FICHA DE TESTE</span>
            <h3>{d.entityName || "Entidade"}</h3>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Reiniciar ficha de teste"
            onClick={() => {
              setState(initialTestState(d));
              setEntries([]);
              setError("");
            }}
          >
            <RotateCcw size={17} />
          </Button>
        </div>
        {!d.fields.length && (
          <p className="rp-muted">
            Adicione campos em Estrutura para montar sua ficha.
          </p>
        )}
        {groups.map((group) => (
          <div className="rp-sheet-section" key={group}>
            <h4>{group}</h4>
            <div className="rp-sheet-fields">
              {d.fields
                .filter((f) => (f.section || "Geral") === group)
                .map((f) => {
                  if (f.type === "formula") {
                    let output: string;
                    try {
                      output = String(
                        evaluateRuleFormula(`field.${f.id}`, d, state),
                      );
                    } catch (e) {
                      output = errorMessage(e);
                    }
                    return (
                      <div key={f.id} className="rp-calculated">
                        <span>{f.name}</span>
                        <strong>{output}</strong>
                        <code>{f.formula || "Sem fórmula"}</code>
                      </div>
                    );
                  }
                  return (
                    <label key={f.id} className="rp-field">
                      <span>{f.name}</span>
                      {f.type === "boolean" ? (
                        <input
                          type="checkbox"
                          checked={Boolean(state.fields[f.id])}
                          onChange={(e) =>
                            setState({
                              ...state,
                              fields: {
                                ...state.fields,
                                [f.id]: e.target.checked,
                              },
                            })
                          }
                        />
                      ) : (
                        <input
                          type={f.type === "number" ? "number" : "text"}
                          value={String(state.fields[f.id] ?? f.initial)}
                          onChange={(e) =>
                            setState({
                              ...state,
                              fields: {
                                ...state.fields,
                                [f.id]:
                                  f.type === "number"
                                    ? Number(e.target.value)
                                    : e.target.value,
                              },
                            })
                          }
                        />
                      )}
                    </label>
                  );
                })}
            </div>
          </div>
        ))}
        {d.resources.length > 0 && (
          <div className="rp-sheet-section">
            <h4>Recursos</h4>
            <div className="rp-stack">
              {d.resources.map((r) => (
                <div className="rp-test-resource" key={r.id}>
                  <div>
                    <strong>{r.name}</strong>
                    <span>
                      {state.resources[r.id] ?? r.maximum} / {r.maximum}
                    </span>
                  </div>
                  <progress
                    value={Math.max(0, state.resources[r.id] ?? r.maximum)}
                    max={Math.max(1, r.maximum)}
                  />
                  <label className="rp-field">
                    <span>Ajustar {r.name}</span>
                    <input
                      type="number"
                      min="0"
                      max={r.maximum}
                      value={state.resources[r.id] ?? r.maximum}
                      onChange={(e) =>
                        setState({
                          ...state,
                          resources: {
                            ...state.resources,
                            [r.id]: Math.max(
                              0,
                              Math.min(r.maximum, Number(e.target.value)),
                            ),
                          },
                        })
                      }
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>
        )}
        {d.content.length > 0 && (
          <div className="rp-sheet-section">
            <h4>Referências do pacote</h4>
            {d.content.map((c) => (
              <details className="rp-reference" key={c.id}>
                <summary>
                  {c.name} <span>{c.category}</span>
                </summary>
                <p>{c.description || "Sem descrição."}</p>
              </details>
            ))}
          </div>
        )}
        {d.advances.length > 0 && (
          <div className="rp-sheet-section">
            <h4>Referência de progressão</h4>
            {[...d.advances]
              .sort((a, b) => a.level - b.level)
              .map((a) => (
                <details className="rp-reference" key={a.id}>
                  <summary>
                    Marco {a.level} · {a.name}
                  </summary>
                  <p>{a.description || "Sem descrição."}</p>
                </details>
              ))}
          </div>
        )}
      </section>
      {!sheetOnly && (
        <div className="rp-stack">
          <section className="rp-panel">
            <div className="rp-record-heading">
              <h3>
                <Dices size={18} /> Experimentar regras
              </h3>
            </div>
            <div className="rp-stack">
              <label className="rp-field">
                <span>Origem dos dados</span>
                <Select
                  value={diceMode}
                  onChange={(e) => setDiceMode(e.target.value)}
                >
                  <option value="digital">Rolar digitalmente</option>
                  <option value="physical">Informar dados físicos</option>
                </Select>
              </label>
              {diceMode === "physical" && (
                <label className="rp-field">
                  <span>Resultado de cada dado</span>
                  <input
                    placeholder="Ex.: 4, 6, 2"
                    value={manual}
                    onChange={(e) => setManual(e.target.value)}
                  />
                  <small>
                    Informe as faces individuais, antes do modificador.
                  </small>
                </label>
              )}
              <label className="rp-field">
                <span>Rolagem</span>
                <Select
                  value={selectedRoll}
                  onChange={(e) => setSelectedRoll(e.target.value)}
                >
                  <option value="">Escolha uma rolagem</option>
                  {d.rolls.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </label>
              {selected && (
                <p className="rp-roll-description">
                  <code>
                    {selected.count}d{selected.sides} + ({selected.modifier})
                  </code>
                  <span>
                    {
                      {
                        sum: "Soma",
                        highest: "Maior dado",
                        lowest: "Menor dado",
                        successes: `Sucesso por dado ≥ ${selected.target}`,
                      }[selected.mode]
                    }{" "}
                    · dificuldade {selected.difficulty}
                  </span>
                </p>
              )}
              <Button
                variant="primary"
                disabled={!selected || invalid}
                onClick={() => selected && runRoll(selected)}
              >
                <Dices size={17} />
                Testar rolagem
              </Button>
            </div>
            {d.actions.length > 0 && (
              <div className="rp-test-actions">
                <h4>Ações</h4>
                {d.actions.map((a) => (
                  <div key={a.id}>
                    <div>
                      <strong>{a.name}</strong>
                      <p>{a.description}</p>
                    </div>
                    <Button
                      size="icon"
                      aria-label={`Executar ${a.name}`}
                      disabled={invalid}
                      onClick={() => runAction(a)}
                    >
                      <Zap size={17} />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <div className="rp-event-buttons">
              <Button disabled={invalid} onClick={() => recover("rest")}>
                <Moon size={15} />
                Descansar
              </Button>
              <Button disabled={invalid} onClick={() => recover("round")}>
                <TimerReset size={15} />
                Encerrar rodada
              </Button>
            </div>
            {invalid && (
              <p className="rp-error" role="alert">
                Corrija as regras antes de executar: {issues[0]}
              </p>
            )}
            {error && (
              <p className="rp-error" role="alert">
                {error}
              </p>
            )}
          </section>
          <section className="rp-panel">
            <div className="rp-record-heading">
              <h3>Histórico do teste</h3>
              {entries.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setEntries([])}
                >
                  Limpar
                </Button>
              )}
            </div>
            <div className="rp-roll-history" aria-live="polite">
              {!entries.length && (
                <p className="rp-muted">
                  Execute uma ação ou rolagem para acompanhar o resultado e o
                  consumo de recursos.
                </p>
              )}
              {entries.map((entry) => (
                <article key={entry.id}>
                  <strong>{entry.name}</strong>
                  <p>{entry.detail}</p>
                  {entry.result && (
                    <>
                      <div className="rp-dice-results">
                        {entry.result.dice.map((die, i) => (
                          <span key={i}>{die}</span>
                        ))}
                        <span className="rp-dice-mod">
                          {entry.result.modifier >= 0 ? "+" : ""}
                          {entry.result.modifier}
                        </span>
                        <strong>= {entry.result.total}</strong>
                      </div>
                      <span
                        className={`rp-result ${entry.result.success ? "rp-success" : "rp-failure"}`}
                      >
                        {entry.result.success ? "Sucesso" : "Falha"}
                      </span>
                    </>
                  )}
                </article>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
