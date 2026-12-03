import { useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  MousePointer2,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import {
  newRuleId,
  type PackageDefinition,
  type RuleField,
  type RuleResource,
  type RuleRoll,
  type SheetBlock,
  type SheetAttribute,
} from "./model";
import { PackageSheet } from "./PackageSheet";
import {
  COMPONENTS,
  addCanvasComponent,
  componentSources,
  type ComponentKind,
} from "./canvasModel";
import {
  errorMessage,
  evaluateRuleFormula,
  initialTestState,
  getResourceMaximum,
  rollRule,
  setTestField,
  adjustVitalResource,
  type TestState,
} from "./runtime";
import { BlockBindingsEditor } from "./BlockBindingsEditor";
import { validateSheetBindings } from "./sheetValidation";

export function SheetComposer({
  definition: d,
  onChange,
}: {
  definition: PackageDefinition;
  onChange: (d: PackageDefinition) => void;
}) {
  const [selectedId, select] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const [result, setResult] = useState("");
  const [testState, setTestState] = useState<TestState>();
  const [testDefinition, setTestDefinition] = useState<PackageDefinition>();
  const sheet = d.sheet ?? { version: 1 as const, blocks: [] };
  const selected = sheet.blocks.find((b) => b.id === selectedId);
  // Editing definitions always previews their defaults; test values stay separate.
  let state: TestState;
  try {
    state =
      playing && testDefinition === d && testState
        ? testState
        : initialTestState(d);
  } catch {
    state = {
      fields: Object.fromEntries(d.fields.map((f) => [f.id, f.initial])),
      resources: Object.fromEntries(d.resources.map((r) => [r.id, r.maximum])),
    };
  }
  function attempt(fn: () => void) {
    try {
      fn();
    } catch (e) {
      setResult(errorMessage(e));
    }
  }
  function updateState(next: TestState) {
    setTestDefinition(d);
    setTestState(next);
  }
  function updateBlock(block: SheetBlock) {
    onChange({
      ...d,
      sheet: {
        ...sheet,
        blocks: sheet.blocks.map((b) => (b.id === block.id ? block : b)),
      },
    });
  }
  function add(kind: ComponentKind) {
    attempt(() => {
      const next = addCanvasComponent(d, kind);
      onChange(next.definition);
      select(next.blockId);
      setPlaying(false);
      setResult("");
    });
  }
  function move(delta: number) {
    const index = sheet.blocks.findIndex((b) => b.id === selectedId);
    if (index < 0 || index + delta < 0 || index + delta >= sheet.blocks.length)
      return;
    const blocks = [...sheet.blocks];
    [blocks[index], blocks[index + delta]] = [
      blocks[index + delta],
      blocks[index],
    ];
    onChange({ ...d, sheet: { ...sheet, blocks } });
  }
  const localIssues = selected
    ? validateSheetBindings({ ...d, sheet: { version: 1, blocks: [selected] } })
    : [];
  return (
    <div className="rpc-workspace">
      <div className="rpc-topbar">
        <div>
          <strong>Sua ficha, em construção</strong>
          <p>
            Clique em um componente para editar. As alterações aparecem no
            quadro.
          </p>
        </div>
        <Button
          variant={playing ? "primary" : "secondary"}
          onClick={() => {
            setPlaying(!playing);
            setResult("");
            setTestState(undefined);
          }}
        >
          {playing ? <Pencil size={16} /> : <Play size={16} />}
          {playing ? "Voltar a editar" : "Testar no quadro"}
        </Button>
      </div>
      <div className="rpc-layout">
        <aside className="rpc-palette" aria-label="Adicionar componentes">
          <h3>Componentes</h3>
          <p>Adicione à ficha</p>
          {Object.entries(COMPONENTS).map(([kind, info]) => (
            <button
              type="button"
              key={kind}
              disabled={sheet.blocks.length >= 50}
              onClick={() => add(kind as ComponentKind)}
              aria-label={`Adicionar ${info.label}`}
            >
              <Plus size={15} />
              <span>
                <strong>{info.label}</strong>
                <small>{info.description}</small>
              </span>
            </button>
          ))}
        </aside>
        <div className="rpc-board" aria-label="Quadro da ficha">
          <div className="rpc-board-label">
            <span>{playing ? "MODO DE TESTE" : "QUADRO DA FICHA"}</span>
            <span>{sheet.blocks.length} componentes</span>
          </div>
          {!sheet.blocks.length ? (
            <div className="rpc-blank">
              <MousePointer2 size={32} />
              <h3>Comece com uma ficha vazia</h3>
              <p>
                Escolha uma ferramenta ao lado. O componente já vem com valores
                e regras editáveis aqui mesmo.
              </p>
              <Button variant="primary" onClick={() => add("text")}>
                <Plus size={16} />
                Adicionar primeiro componente
              </Button>
            </div>
          ) : (
            <PackageSheet
              definition={d}
              state={state}
              selectedBlockId={playing ? undefined : selectedId}
              onSelectBlock={playing ? undefined : select}
              onFieldChange={(id, value) =>
                attempt(() => updateState(setTestField(id, value, d, state)))
              }
              onResourceChange={(id, value) =>
                attempt(() =>
                  updateState({
                    ...state,
                    resources: {
                      ...state.resources,
                      [id]: Math.max(
                        0,
                        Math.min(getResourceMaximum(id, d, state), value),
                      ),
                    },
                  }),
                )
              }
              onVitalChange={(b, mode, amount) =>
                attempt(() =>
                  updateState(
                    adjustVitalResource(
                      b.resourceId,
                      amount,
                      mode,
                      d,
                      state,
                      b.temporaryFieldId,
                      b.absorbTemporary,
                    ),
                  ),
                )
              }
              onRoll={(id) =>
                attempt(() => {
                  const roll = d.rolls.find((r) => r.id === id);
                  if (roll) {
                    const r = rollRule(roll, d, state);
                    setResult(
                      `${roll.name}: ${r.dice.join(", ")} ${r.modifier >= 0 ? "+" : ""}${r.modifier} = ${r.total}`,
                    );
                  }
                })
              }
            />
          )}
          {result && (
            <output className="rpc-result" aria-live="polite">
              {result}
            </output>
          )}
        </div>
        <aside
          className="rpc-inspector"
          aria-label="Propriedades do componente"
        >
          {playing ? (
            <div className="rpc-inspector-empty">
              <Play size={24} />
              <h3>Experimente a ficha</h3>
              <p>
                Edite valores, role dados e use os controles. Volte a editar
                para ajustar o componente no mesmo quadro.
              </p>
            </div>
          ) : selected ? (
            <>
              <div className="rp-record-heading">
                <h3>{selected.title || "Componente"}</h3>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remover componente"
                  onClick={() => {
                    onChange({
                      ...d,
                      sheet: {
                        ...sheet,
                        blocks: sheet.blocks.filter(
                          (b) => b.id !== selected.id,
                        ),
                      },
                    });
                    select(undefined);
                  }}
                >
                  <Trash2 size={16} />
                </Button>
              </div>
              <div className="rpc-inspector-section">
                <h4>Aparência</h4>
                <Label name="Título">
                  <input
                    value={selected.title}
                    onChange={(e) =>
                      updateBlock({ ...selected, title: e.target.value })
                    }
                  />
                </Label>
                <div className="rpc-two-columns">
                  <Label name="Largura">
                    <Select
                      value={selected.width}
                      onChange={(e) =>
                        updateBlock({
                          ...selected,
                          width: e.target.value as SheetBlock["width"],
                        })
                      }
                    >
                      <option value="third">Um terço</option>
                      <option value="half">Metade</option>
                      <option value="twoThirds">Dois terços</option>
                      <option value="full">Linha inteira</option>
                    </Select>
                  </Label>
                  <Label name="Colunas internas">
                    <Select
                      value={selected.columns ?? ""}
                      onChange={(e) =>
                        updateBlock({
                          ...selected,
                          columns: e.target.value
                            ? (Number(e.target.value) as SheetBlock["columns"])
                            : undefined,
                        })
                      }
                    >
                      <option value="">Automático</option>
                      {[1, 2, 3, 4, 6].map((n) => (
                        <option value={n} key={n}>
                          {n}
                        </option>
                      ))}
                    </Select>
                  </Label>
                </div>
                <Label name="Estilo">
                  <Select
                    value={selected.tone ?? "default"}
                    onChange={(e) =>
                      updateBlock({
                        ...selected,
                        tone: e.target.value as SheetBlock["tone"],
                      })
                    }
                  >
                    <option value="default">Cartão</option>
                    <option value="accent">Destaque</option>
                    <option value="muted">Discreto</option>
                  </Select>
                </Label>
                <Label name="Aba">
                  <input
                    value={selected.tab ?? ""}
                    placeholder="Vazio para aparecer no topo"
                    onChange={(e) =>
                      updateBlock({
                        ...selected,
                        tab: e.target.value || undefined,
                      })
                    }
                  />
                </Label>
                <div className="rp-toolbar">
                  <Button
                    size="sm"
                    onClick={() => move(-1)}
                    aria-label="Mover componente para cima"
                    disabled={sheet.blocks[0]?.id === selectedId}
                  >
                    <ArrowUp size={14} />
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => move(1)}
                    aria-label="Mover componente para baixo"
                    disabled={sheet.blocks.at(-1)?.id === selectedId}
                  >
                    <ArrowDown size={14} />
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      const copy = {
                        ...structuredClone(selected),
                        id: newRuleId(),
                      };
                      onChange({
                        ...d,
                        sheet: { ...sheet, blocks: [...sheet.blocks, copy] },
                      });
                      select(copy.id);
                    }}
                    disabled={sheet.blocks.length >= 50}
                  >
                    <Copy size={14} />
                    Duplicar visual
                  </Button>
                </div>
              </div>
              <ComponentMechanics
                key={selected.id}
                definition={d}
                block={selected}
                onChange={onChange}
                updateBlock={updateBlock}
                state={state}
              />
              {!!localIssues.length && (
                <div className="rp-error" role="alert">
                  {localIssues.join(" ")}
                </div>
              )}
              <details className="rpc-advanced">
                <summary>Vínculos e opções avançadas</summary>
                <p>
                  Conecte regras existentes ou organize itens deste componente.
                </p>
                <BlockBindingsEditor
                  block={selected}
                  definition={d}
                  onChange={updateBlock}
                />
              </details>
            </>
          ) : (
            <div className="rpc-inspector-empty">
              <MousePointer2 size={28} />
              <h3>Selecione no quadro</h3>
              <p>
                A aparência, os valores e as mecânicas do componente aparecem
                aqui.
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function ComponentMechanics({
  definition: d,
  block,
  onChange,
  updateBlock,
  state,
}: {
  definition: PackageDefinition;
  block: SheetBlock;
  onChange: (d: PackageDefinition) => void;
  updateBlock: (b: SheetBlock) => void;
  state: TestState;
}) {
  const sources = componentSources(d, block);
  const [itemIndex, setItemIndex] = useState(0);
  const [trial, setTrial] = useState("");
  const items = "items" in block ? block.items : [];
  const item = items[Math.min(itemIndex, items.length - 1)];
  const selectedSources = item
    ? componentSources(d, { ...block, items: [item] } as SheetBlock)
    : sources;
  function patchField(field: RuleField, patch: Partial<RuleField>) {
    onChange({
      ...d,
      fields: d.fields.map((f) => (f.id === field.id ? { ...f, ...patch } : f)),
    });
  }
  function patchRoll(roll: RuleRoll, patch: Partial<RuleRoll>) {
    onChange({
      ...d,
      rolls: d.rolls.map((r) => (r.id === roll.id ? { ...r, ...patch } : r)),
    });
  }
  function patchResource(resource: RuleResource, patch: Partial<RuleResource>) {
    onChange({
      ...d,
      resources: d.resources.map((r) =>
        r.id === resource.id ? { ...r, ...patch } : r,
      ),
    });
  }
  function formulaResult(expression: string) {
    try {
      return {
        value: String(evaluateRuleFormula(expression, d, state)),
        error: false,
      };
    } catch (e) {
      return { value: errorMessage(e), error: true };
    }
  }
  function formula(
    label: string,
    expression: string,
    change: (s: string) => void,
  ) {
    const result = formulaResult(expression);
    return (
      <div className="rpc-formula">
        <Label name={label}>
          <input
            value={expression}
            onChange={(e) => change(e.target.value)}
            aria-invalid={result.error}
          />
        </Label>
        <output
          className={result.error ? "rpc-formula-error" : "rpc-formula-value"}
        >
          {result.error ? result.value : `Resultado: ${result.value}`}
        </output>
        <details>
          <summary>Inserir valor da ficha</summary>
          <div className="rpc-reference-list">
            {d.fields.map((f) => (
              <button
                type="button"
                key={f.id}
                onClick={() =>
                  change(
                    `${expression}${expression.trim() ? " + " : ""}field.${f.id}`,
                  )
                }
              >
                {f.name}
              </button>
            ))}
            {!d.fields.length && <span>Adicione um componente com valor.</span>}
          </div>
        </details>
      </div>
    );
  }
  return (
    <div className="rpc-inspector-section">
      <h4>Valores e mecânicas</h4>
      {items.length > 1 && (
        <Label name="Item do componente">
          <Select
            value={item?.id ?? ""}
            onChange={(e) =>
              setItemIndex(items.findIndex((i) => i.id === e.target.value))
            }
          >
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {"label" in i ? i.label : i.name}
              </option>
            ))}
          </Select>
        </Label>
      )}
      {item && (
        <Label name="Rótulo na ficha">
          <input
            value={"label" in item ? item.label : item.name}
            onChange={(e) =>
              updateBlock({
                ...block,
                items: items.map((i) =>
                  i.id === item.id
                    ? {
                        ...i,
                        ...("label" in i
                          ? { label: e.target.value }
                          : { name: e.target.value }),
                      }
                    : i,
                ),
              } as SheetBlock)
            }
          />
        </Label>
      )}
      {block.type === "attributes" && item && (
        <Label name="Abreviação">
          <input
            value={(item as SheetAttribute).shortLabel}
            onChange={(e) =>
              updateBlock({
                ...block,
                items: block.items.map((i) =>
                  i.id === item.id ? { ...i, shortLabel: e.target.value } : i,
                ),
              })
            }
          />
        </Label>
      )}
      {selectedSources.fields.map((f) => (
        <section className="rpc-rule" key={f.id}>
          <h4>{f.name}</h4>
          <Label name={`Nome do valor ${f.name}`}>
            <input
              value={f.name}
              onChange={(e) => patchField(f, { name: e.target.value })}
            />
          </Label>
          <Label name={`Tipo de ${f.name}`}>
            <Select
              value={f.type}
              onChange={(e) => {
                const type = e.target.value as RuleField["type"];
                patchField(f, {
                  type,
                  initial:
                    type === "text"
                      ? String(f.initial)
                      : type === "boolean"
                        ? false
                        : Number(f.initial) || 0,
                  formula: f.formula || "0",
                });
              }}
            >
              <option value="number">Número editável</option>
              <option value="text">Texto editável</option>
              <option value="boolean">Marcador</option>
              <option value="formula">Calculado por fórmula</option>
            </Select>
          </Label>
          {f.type === "formula" ? (
            formula(`Fórmula de ${f.name}`, f.formula, (value) =>
              patchField(f, { formula: value }),
            )
          ) : (
            <Label name={`Valor inicial de ${f.name}`}>
              {f.type === "boolean" ? (
                <input
                  type="checkbox"
                  checked={!!f.initial}
                  onChange={(e) => patchField(f, { initial: e.target.checked })}
                />
              ) : (
                <input
                  type={f.type === "number" ? "number" : "text"}
                  value={String(f.initial)}
                  onChange={(e) =>
                    patchField(f, {
                      initial:
                        f.type === "number"
                          ? Number(e.target.value)
                          : e.target.value,
                    })
                  }
                />
              )}
            </Label>
          )}
          <details>
            <summary>Referência para fórmulas</summary>
            <code>field.{f.id}</code>
            <p className="rp-muted">
              Esta regra pode ser compartilhada por outros componentes.
            </p>
          </details>
        </section>
      ))}
      {selectedSources.resources.map((r) => (
        <section className="rpc-rule" key={r.id}>
          <h4>{r.name}</h4>
          <Label name="Nome do recurso">
            <input
              value={r.name}
              onChange={(e) => patchResource(r, { name: e.target.value })}
            />
          </Label>
          <Label name="Máximo fixo">
            <input
              type="number"
              min={0}
              value={r.maximum}
              onChange={(e) =>
                patchResource(r, { maximum: Number(e.target.value) })
              }
            />
          </Label>
          <Label name="Calcular máximo">
            <input
              type="checkbox"
              checked={!!r.maximumFormula}
              onChange={(e) =>
                patchResource(r, {
                  maximumFormula: e.target.checked
                    ? String(r.maximum)
                    : undefined,
                })
              }
            />
          </Label>
          {r.maximumFormula !== undefined &&
            formula("Fórmula do máximo", r.maximumFormula, (value) =>
              patchResource(r, { maximumFormula: value }),
            )}
          <Label name="Recuperação">
            <Select
              value={r.recovery}
              onChange={(e) =>
                patchResource(r, {
                  recovery: e.target.value as RuleResource["recovery"],
                })
              }
            >
              <option value="none">Manual</option>
              <option value="rest">Descanso</option>
              <option value="round">Rodada</option>
            </Select>
          </Label>
        </section>
      ))}
      {selectedSources.rolls.map((r) => (
        <section className="rpc-rule" key={r.id}>
          <h4>{r.name}</h4>
          <div className="rpc-two-columns">
            {formula("Quantidade de dados", r.count, (value) =>
              patchRoll(r, { count: value }),
            )}
            <Label name="Faces do dado">
              <input
                type="number"
                min={2}
                max={1000}
                value={r.sides}
                onChange={(e) =>
                  patchRoll(r, { sides: Number(e.target.value) })
                }
              />
            </Label>
          </div>
          {formula("Modificador da rolagem", r.modifier, (value) =>
            patchRoll(r, { modifier: value }),
          )}
          <Label name="Como ler os dados">
            <Select
              value={r.mode}
              onChange={(e) =>
                patchRoll(r, { mode: e.target.value as RuleRoll["mode"] })
              }
            >
              <option value="sum">Somar todos</option>
              <option value="highest">Usar o maior</option>
              <option value="lowest">Usar o menor</option>
              <option value="successes">Contar sucessos</option>
            </Select>
          </Label>
          {r.mode === "successes" && (
            <Label name="Sucesso a partir de">
              <input
                type="number"
                value={r.target}
                onChange={(e) =>
                  patchRoll(r, { target: Number(e.target.value) })
                }
              />
            </Label>
          )}
          <Label name="Resultado">
            <Select
              value={r.resultKind ?? "check"}
              onChange={(e) =>
                patchRoll(r, {
                  resultKind: e.target.value as RuleRoll["resultKind"],
                })
              }
            >
              <option value="check">Teste contra dificuldade</option>
              <option value="value">Valor (dano, cura…)</option>
            </Select>
          </Label>
          {r.resultKind !== "value" && (
            <Label name="Dificuldade de teste">
              <input
                type="number"
                value={r.difficulty}
                onChange={(e) =>
                  patchRoll(r, { difficulty: Number(e.target.value) })
                }
              />
            </Label>
          )}
          <Button
            size="sm"
            onClick={() => {
              try {
                const result = rollRule(r, d, state);
                setTrial(
                  `${r.name}: ${result.dice.join(", ")} ${result.modifier >= 0 ? "+" : ""}${result.modifier} = ${result.total}`,
                );
              } catch (e) {
                setTrial(errorMessage(e));
              }
            }}
          >
            Testar {r.name}
          </Button>
        </section>
      ))}
      {trial && (
        <output className="rpc-result" aria-live="polite">
          {trial}
        </output>
      )}
    </div>
  );
}

function Label({ name, children }: { name: string; children: ReactNode }) {
  return (
    <label className="rp-field">
      <span>{name}</span>
      {children}
    </label>
  );
}
