import { useMemo, useState } from "react";
import { Dices, RotateCcw, Moon, TimerReset } from "lucide-react";
import {
  CharacterSheetLayout,
  type CharacterSheetMode,
} from "@dnd-manager/game-ui/character-sheet-layout";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import type {
  PackageDefinition,
  RuleAction,
  RuleRoll,
  SheetBlock,
} from "./model";
import { PackageSheet } from "./PackageSheet";
import { setTestCollectionItems } from "./collections";
import {
  adjustVitalResource,
  executeSheetButton,
  errorMessage,
  evaluateRuleFormula,
  executeTestAction,
  getResourceMaximum,
  initialTestState,
  resolveRollVariant,
  rollRule,
  setTestField,
  validatePackage,
  type RollResult,
  type TestState,
} from "./runtime";

type Entry = {
  id: string;
  name: string;
  detail: string;
  result?: RollResult;
  resultKind?: "check" | "value";
};

export function PackageTestBench({
  definition: d,
  sheetOnly = false,
}: {
  definition: PackageDefinition;
  sheetOnly?: boolean;
}) {
  const [state, setState] = useState(() => safeInitialState(d));
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [diceMode, setDiceMode] = useState("digital");
  const [manual, setManual] = useState("");
  const [variant, setVariant] = useState("_default");
  const [selectedRoll, setSelectedRoll] = useState(d.rolls[0]?.id ?? "");
  const [mode, setMode] = useState<CharacterSheetMode>("play");
  const issues = useMemo(() => validatePackage(d), [d]);
  const invalid = issues.length > 0;
  const alternatives = [
    ...new Map(
      d.rolls.flatMap((r) =>
        (r.alternatives ?? []).map((a) => [a.id, a.label] as const),
      ),
    ).entries(),
  ];
  function addEntry(entry: Omit<Entry, "id">) {
    setEntries((prev) =>
      [{ ...entry, id: crypto.randomUUID() }, ...prev].slice(0, 30),
    );
  }
  function attempt(fn: () => void) {
    try {
      fn();
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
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
    if (invalid) return;
    attempt(() => {
      const resolved = resolveRollVariant(roll, variant, d);
      const result = rollRule(resolved, d, state, manualResults());
      addEntry({
        name: resolved.name,
        detail: diceMode === "physical" ? "Dados físicos" : "Dados digitais",
        result,
        resultKind: resolved.resultKind ?? roll.resultKind,
      });
    });
  }
  function runAction(action: RuleAction) {
    if (invalid) return;
    attempt(() => {
      const source = d.rolls.find((r) => r.id === action.rollId);
      const selected = source
        ? resolveRollVariant(source, variant, d)
        : undefined;
      const resolved = executeTestAction(
        { ...action, rollId: selected?.id ?? action.rollId },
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
        resultKind: selected?.resultKind,
      });
    });
  }
  function changeField(id: string, value: string | number | boolean) {
    attempt(() => setState(setTestField(id, value, d, state)));
  }
  function changeResource(id: string, value: number) {
    attempt(() => {
      if (!Number.isFinite(value))
        throw new Error("Valor de recurso inválido.");
      setState({
        ...state,
        resources: {
          ...state.resources,
          [id]: Math.max(0, Math.min(getResourceMaximum(id, d, state), value)),
        },
      });
    });
  }
  function recover(event: "rest" | "round") {
    attempt(() => {
      const resources = { ...state.resources },
        recovered = d.resources.filter((r) => r.recovery === event);
      recovered.forEach((r) => {
        resources[r.id] = getResourceMaximum(r.id, d, state);
      });
      setState({ ...state, resources });
      addEntry({
        name: event === "rest" ? "Descanso concluído" : "Rodada encerrada",
        detail: recovered.length
          ? `Recuperados: ${recovered.map((r) => r.name).join(", ")}.`
          : "Nenhum recurso configurado para este evento.",
      });
    });
  }
  function applyVital(
    block: Extract<SheetBlock, { type: "vital" }>,
    operation: "heal" | "damage",
    amount: number,
  ) {
    attempt(() => {
      setState(
        adjustVitalResource(
          block.resourceId,
          amount,
          operation,
          d,
          state,
          block.temporaryFieldId,
          block.absorbTemporary,
        ),
      );
      addEntry({
        name: `${operation === "heal" ? "Cura" : "Dano"} · ${block.title}`,
        detail: `${amount} aplicado(s) à entidade de teste.`,
      });
    });
  }
  const latest = entries[0];
  return (
    <div className="rp-stack">
      <div className="rps-test-toolbar">
        <label className="rp-field">
          <span>Dados</span>
          <Select
            value={diceMode}
            onChange={(e) => setDiceMode(e.target.value)}
          >
            <option value="digital">Rolar digitalmente</option>
            <option value="physical">Informar dados físicos</option>
          </Select>
        </label>
        {!!alternatives.length && (
          <label className="rp-field">
            <span>Modo do teste</span>
            <Select
              value={variant}
              onChange={(e) => setVariant(e.target.value)}
            >
              <option value="_default">Padrão</option>
              {alternatives.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </label>
        )}
        {diceMode === "physical" && (
          <label className="rp-field">
            <span>Resultado de cada dado</span>
            <input
              aria-label="Resultado de cada dado"
              placeholder="Ex.: 4, 6, 2"
              value={manual}
              onChange={(e) => setManual(e.target.value)}
            />
          </label>
        )}
        <Button
          onClick={() =>
            attempt(() => {
              setState(initialTestState(d));
              setEntries([]);
            })
          }
        >
          <RotateCcw size={16} />
          Reiniciar teste
        </Button>
      </div>
      {error && (
        <p className="rp-error" role="alert">
          {error}
        </p>
      )}
      {invalid && (
        <p className="rp-error" role="alert">
          Corrija as regras antes de executar: {issues[0]}
        </p>
      )}
      <div aria-live="polite" aria-atomic="true" className="rps-latest-result">
        {latest && (
          <>
            <strong>{latest.name}</strong>
            <span>
              {latest.result
                ? `${latest.result.dice.join(", ")} ${latest.result.modifier >= 0 ? "+" : ""}${latest.result.modifier} = ${latest.result.total}${latest.resultKind === "value" ? "" : latest.result.success ? " · Sucesso" : " · Falha"}`
                : latest.detail}
            </span>
          </>
        )}
      </div>
      <CharacterSheetLayout
        mode={mode}
        onModeChange={setMode}
        play={
          <PackageSheet
            definition={d}
            state={state}
            onCollectionChange={(id, items) =>
              attempt(() =>
                setState(setTestCollectionItems(id, items, d, state)),
              )
            }
            onAction={(id) => {
              const action = d.actions.find((a) => a.id === id);
              if (action) runAction(action);
            }}
            disabled={invalid}
            onButton={(block, amount) =>
              attempt(() => {
                const next = executeSheetButton(
                  block.effects,
                  d,
                  block.prompt && amount !== undefined
                    ? setTestField(block.prompt.fieldId, amount, d, state)
                    : state,
                  block.effects.some((e) => e.type === "roll")
                    ? manualResults()
                    : undefined,
                );
                setState(next.state);
                if (next.rolls.length)
                  next.rolls.forEach((r) =>
                    addEntry({
                      name: r.name,
                      detail: block.title,
                      result: r.result,
                      resultKind: r.resultKind,
                    }),
                  );
                else
                  addEntry({
                    name: block.title,
                    detail: "Ações aplicadas à entidade de teste.",
                  });
              })
            }
            onFieldChange={changeField}
            onResourceChange={changeResource}
            onRoll={(id) => {
              const roll = d.rolls.find((r) => r.id === id);
              if (roll) runRoll(roll);
            }}
            onVitalChange={applyVital}
          />
        }
        configuration={
          <RawTestFields
            definition={d}
            state={state}
            onFieldChange={changeField}
            onResourceChange={changeResource}
          />
        }
      />

      {!sheetOnly && (
        <details className="rp-panel">
          <summary className="cursor-pointer font-semibold text-textH">
            Ferramentas do laboratório
          </summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rp-stack">
              <label className="rp-field">
                <span>Rolagem avulsa</span>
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
              <Button
                disabled={invalid || !selectedRoll}
                onClick={() => {
                  const r = d.rolls.find((r) => r.id === selectedRoll);
                  if (r) runRoll(r);
                }}
              >
                <Dices size={16} />
                Testar rolagem
              </Button>
              <div className="rp-toolbar">
                <Button disabled={invalid} onClick={() => recover("rest")}>
                  <Moon size={16} />
                  Descansar
                </Button>
                <Button disabled={invalid} onClick={() => recover("round")}>
                  <TimerReset size={16} />
                  Encerrar rodada
                </Button>
              </div>
            </div>
            <div className="rp-stack">
              {d.actions.map((a) => (
                <div className="rps-action" key={a.id}>
                  <div>
                    <strong>{a.name}</strong>
                    <p>{a.description}</p>
                  </div>
                  <Button
                    disabled={invalid}
                    aria-label={`Executar ${a.name}`}
                    onClick={() => runAction(a)}
                  >
                    Usar
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </details>
      )}
      <details className="rp-panel">
        <summary className="cursor-pointer font-semibold text-textH">
          Histórico do teste ({entries.length})
        </summary>
        <div className="rp-roll-history mt-4">
          {!entries.length && (
            <p className="rp-muted">
              Clique em um modificador, perícia ou ataque para rolar.
            </p>
          )}
          {entries.map((entry) => (
            <article key={entry.id}>
              <strong>{entry.name}</strong>
              <p>{entry.detail}</p>
              {entry.result && (
                <div className="rp-dice-results">
                  {entry.result.dice.map((die, i) => (
                    <span key={i}>{die}</span>
                  ))}
                  <strong>
                    {entry.result.modifier >= 0 ? "+" : ""}
                    {entry.result.modifier} = {entry.result.total}
                  </strong>
                  {entry.resultKind !== "value" && (
                    <span
                      className={
                        entry.result.success ? "rp-success" : "rp-failure"
                      }
                    >
                      {entry.result.success ? "Sucesso" : "Falha"}
                    </span>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      </details>
    </div>
  );
}

function safeInitialState(d: PackageDefinition): TestState {
  try {
    return initialTestState(d);
  } catch {
    return {
      fields: Object.fromEntries(
        d.fields
          .filter((f) => f.type !== "formula")
          .map((f) => [f.id, f.initial]),
      ),
      resources: Object.fromEntries(
        d.resources.map((r) => [r.id, Math.max(0, r.maximum)]),
      ),
    };
  }
}

function RawTestFields({
  definition: d,
  state,
  onFieldChange,
  onResourceChange,
}: {
  definition: PackageDefinition;
  state: TestState;
  onFieldChange: (id: string, value: string | number | boolean) => void;
  onResourceChange: (id: string, value: number) => void;
}) {
  const groups = [...new Set(d.fields.map((f) => f.section || "Geral"))];
  return (
    <div className="rp-stack">
      <p className="rp-muted">
        Configure a entidade de teste. Os valores abaixo não alteram o pacote
        nem personagens da campanha.
      </p>
      {groups.map((group) => (
        <details className="rp-panel" key={group}>
          <summary className="cursor-pointer font-semibold text-textH">
            {group}
          </summary>
          <div className="rp-form-grid mt-4">
            {d.fields
              .filter((f) => (f.section || "Geral") === group)
              .map((f) => {
                let calculated = "";
                if (f.type === "formula") {
                  try {
                    calculated = String(
                      evaluateRuleFormula(`field.${f.id}`, d, state),
                    );
                  } catch (e) {
                    calculated = errorMessage(e);
                  }
                }
                return (
                  <label className="rp-field" key={f.id}>
                    <span>{f.name}</span>
                    {f.type === "formula" ? (
                      <>
                        <output>{calculated}</output>
                        <code>{f.formula}</code>
                      </>
                    ) : f.type === "boolean" ? (
                      <input
                        type="checkbox"
                        checked={Boolean(state.fields[f.id])}
                        onChange={(e) => onFieldChange(f.id, e.target.checked)}
                      />
                    ) : (
                      <input
                        type={f.type === "number" ? "number" : "text"}
                        value={String(state.fields[f.id] ?? f.initial)}
                        onChange={(e) =>
                          onFieldChange(
                            f.id,
                            f.type === "number"
                              ? Number(e.target.value)
                              : e.target.value,
                          )
                        }
                      />
                    )}
                  </label>
                );
              })}
          </div>
        </details>
      ))}
      <details className="rp-panel">
        <summary className="cursor-pointer font-semibold text-textH">
          Recursos da entidade
        </summary>
        <div className="rp-form-grid mt-4">
          {d.resources.map((r) => (
            <label className="rp-field" key={r.id}>
              <span>{r.name}</span>
              <input
                type="number"
                min={0}
                value={state.resources[r.id] ?? 0}
                onChange={(e) => onResourceChange(r.id, Number(e.target.value))}
              />
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}
