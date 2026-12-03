import type { ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import {
  newRuleId,
  type PackageDefinition,
  type SheetBlock,
  type SheetAttribute,
  type SheetCheck,
  type SheetAttack,
} from "./model";

export function BlockBindingsEditor({
  block: b,
  definition: d,
  onChange,
}: {
  block: SheetBlock;
  definition: PackageDefinition;
  onChange: (block: SheetBlock) => void;
}) {
  if (
    b.type === "container" ||
    b.type === "collection" ||
    b.type === "text" ||
    b.type === "resource" ||
    b.type === "button"
  )
    return (
      <p className="rp-muted">
        Use os controles do componente acima para editar seus vínculos.
      </p>
    );
  const numberFields = d.fields.filter(
    (f) => f.type === "number" || f.type === "formula",
  );
  const editableNumbers = d.fields.filter((f) => f.type === "number");
  const boolFields = d.fields.filter((f) => f.type === "boolean");
  if (b.type === "vital")
    return (
      <div className="rp-form-grid">
        <Source
          label="Recurso de vida"
          value={b.resourceId}
          entries={d.resources}
          onChange={(resourceId) => onChange({ ...b, resourceId })}
        />
        <Source
          label="Campo de vida temporária"
          value={b.temporaryFieldId ?? ""}
          entries={editableNumbers}
          optional
          onChange={(id) =>
            onChange({ ...b, temporaryFieldId: id || undefined })
          }
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!b.absorbTemporary}
            onChange={(e) =>
              onChange({ ...b, absorbTemporary: e.target.checked })
            }
          />
          Absorver dano com o valor temporário antes de reduzir a vida
        </label>
      </div>
    );
  if (b.type === "resources")
    return (
      <div className="grid gap-2">
        {d.resources.map((r) => (
          <label className="flex items-center gap-2 text-sm" key={r.id}>
            <input
              type="checkbox"
              checked={b.resourceIds.includes(r.id)}
              onChange={(e) =>
                onChange({
                  ...b,
                  resourceIds: e.target.checked
                    ? [...b.resourceIds, r.id]
                    : b.resourceIds.filter((id) => id !== r.id),
                })
              }
            />
            {r.name}
          </label>
        ))}
        {!d.resources.length && (
          <p className="rp-muted">Crie recursos antes de montar este bloco.</p>
        )}
      </div>
    );
  const changeItem = (index: number, item: unknown) =>
    onChange({
      ...b,
      items: b.items.map((old, i) => (i === index ? item : old)),
    } as SheetBlock);
  function addItem() {
    const id = newRuleId();
    if (b.type === "attributes")
      onChange({
        ...b,
        items: [
          ...b.items,
          {
            id,
            label: "Novo atributo",
            shortLabel: "ATR",
            scoreFieldId: numberFields[0]?.id ?? "",
            modifierFieldId: numberFields[0]?.id ?? "",
            rollId: d.rolls[0]?.id ?? "",
          },
        ],
      });
    if (b.type === "checks")
      onChange({
        ...b,
        items: [
          ...b.items,
          {
            id,
            label: "Novo teste",
            valueFieldId: numberFields[0]?.id ?? "",
            rollId: d.rolls[0]?.id ?? "",
          },
        ],
      });
    if (b.type === "stats" || b.type === "fields")
      onChange({
        ...b,
        items: [
          ...b.items,
          { id, label: "Nova estatística", fieldId: d.fields[0]?.id ?? "" },
        ],
      });
    if (b.type === "attacks")
      onChange({
        ...b,
        items: [
          ...b.items,
          {
            id,
            name: "Novo ataque",
            attackRollId: d.rolls[0]?.id ?? "",
            damageRollId: d.rolls[0]?.id ?? "",
          },
        ],
      });
  }
  return (
    <div className="rp-stack">
      {b.items.map((item, index) => (
        <div className="rps-bound-item" key={item.id}>
          <div className="rp-record-heading">
            <strong className="text-sm">
              {"label" in item ? item.label : item.name}
            </strong>
            <div>
              <Button
                size="sm"
                variant="ghost"
                disabled={index === 0}
                onClick={() => {
                  const items = [...b.items];
                  [items[index - 1], items[index]] = [
                    items[index],
                    items[index - 1],
                  ];
                  onChange({ ...b, items } as SheetBlock);
                }}
              >
                Subir
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={index === b.items.length - 1}
                onClick={() => {
                  const items = [...b.items];
                  [items[index + 1], items[index]] = [
                    items[index],
                    items[index + 1],
                  ];
                  onChange({ ...b, items } as SheetBlock);
                }}
              >
                Descer
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remover item ${"label" in item ? item.label : item.name}`}
                onClick={() =>
                  onChange({
                    ...b,
                    items: b.items.filter((_, i) => i !== index),
                  } as SheetBlock)
                }
              >
                <Trash2 size={16} />
              </Button>
            </div>
          </div>
          <div className="rp-form-grid">
            {b.type === "attributes" &&
              (() => {
                const i = item as SheetAttribute;
                const change = (next: Partial<SheetAttribute>) =>
                  changeItem(index, { ...i, ...next });
                return (
                  <>
                    <Label name="Nome do atributo">
                      <input
                        value={i.label}
                        onChange={(e) => change({ label: e.target.value })}
                      />
                    </Label>
                    <Label name="Abreviação">
                      <input
                        value={i.shortLabel}
                        onChange={(e) => change({ shortLabel: e.target.value })}
                      />
                    </Label>
                    <Source
                      label="Valor do atributo"
                      value={i.scoreFieldId}
                      entries={numberFields}
                      onChange={(scoreFieldId) => change({ scoreFieldId })}
                    />
                    <Source
                      label="Modificador calculado"
                      value={i.modifierFieldId}
                      entries={numberFields}
                      onChange={(modifierFieldId) =>
                        change({ modifierFieldId })
                      }
                    />
                    <Source
                      label="Rolagem de teste"
                      value={i.rollId}
                      entries={d.rolls}
                      onChange={(rollId) => change({ rollId })}
                    />
                    <Source
                      label="Bônus de resistência"
                      value={i.saveFieldId ?? ""}
                      entries={numberFields}
                      optional
                      onChange={(id) =>
                        change({ saveFieldId: id || undefined })
                      }
                    />
                    <Source
                      label="Rolagem de resistência"
                      value={i.saveRollId ?? ""}
                      entries={d.rolls}
                      optional
                      onChange={(id) => change({ saveRollId: id || undefined })}
                    />
                    <Source
                      label="Marcador de proficiência na resistência"
                      value={i.saveProficiencyFieldId ?? ""}
                      entries={boolFields}
                      optional
                      onChange={(id) =>
                        change({ saveProficiencyFieldId: id || undefined })
                      }
                    />
                  </>
                );
              })()}
            {b.type === "checks" &&
              (() => {
                const i = item as SheetCheck;
                const change = (next: Partial<SheetCheck>) =>
                  changeItem(index, { ...i, ...next });
                return (
                  <>
                    <Label name="Nome do teste">
                      <input
                        value={i.label}
                        onChange={(e) => change({ label: e.target.value })}
                      />
                    </Label>
                    <Source
                      label="Bônus calculado"
                      value={i.valueFieldId}
                      entries={numberFields}
                      onChange={(valueFieldId) => change({ valueFieldId })}
                    />
                    <Source
                      label="Rolagem"
                      value={i.rollId}
                      entries={d.rolls}
                      onChange={(rollId) => change({ rollId })}
                    />
                    <Source
                      label="Campo de treinamento"
                      value={i.training?.fieldId ?? ""}
                      entries={d.fields.filter(
                        (f) => f.type === "number" || f.type === "boolean",
                      )}
                      optional
                      onChange={(id) => {
                        const boolean =
                          d.fields.find((f) => f.id === id)?.type === "boolean";
                        change({
                          training: id
                            ? {
                                fieldId: id,
                                steps: boolean
                                  ? [
                                      {
                                        label: "Sem treinamento",
                                        value: false,
                                      },
                                      { label: "Treinado", value: true },
                                    ]
                                  : [
                                      { label: "Sem treinamento", value: 0 },
                                      { label: "Treinado", value: 1 },
                                      { label: "Especializado", value: 2 },
                                    ],
                              }
                            : undefined,
                        });
                      }}
                    />
                    {i.training && (
                      <div className="rp-wide rp-stack">
                        <strong className="text-sm">
                          Etapas do treinamento
                        </strong>
                        {i.training.steps.map((step, n) => (
                          <div className="flex gap-2" key={n}>
                            <Label name="Rótulo">
                              <input
                                value={step.label}
                                onChange={(e) =>
                                  change({
                                    training: {
                                      ...i.training!,
                                      steps: i.training!.steps.map((s, j) =>
                                        j === n
                                          ? { ...s, label: e.target.value }
                                          : s,
                                      ),
                                    },
                                  })
                                }
                              />
                            </Label>
                            <Label name="Valor">
                              {typeof step.value === "boolean" ? (
                                <Select
                                  value={String(step.value)}
                                  onChange={(e) =>
                                    change({
                                      training: {
                                        ...i.training!,
                                        steps: i.training!.steps.map((s, j) =>
                                          j === n
                                            ? {
                                                ...s,
                                                value:
                                                  e.target.value === "true",
                                              }
                                            : s,
                                        ),
                                      },
                                    })
                                  }
                                >
                                  <option value="false">Não</option>
                                  <option value="true">Sim</option>
                                </Select>
                              ) : (
                                <input
                                  type="number"
                                  value={step.value}
                                  onChange={(e) =>
                                    change({
                                      training: {
                                        ...i.training!,
                                        steps: i.training!.steps.map((s, j) =>
                                          j === n
                                            ? {
                                                ...s,
                                                value: Number(e.target.value),
                                              }
                                            : s,
                                        ),
                                      },
                                    })
                                  }
                                />
                              )}
                            </Label>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}
            {b.type === "fields" && (
              <>
                <Label name="Rótulo">
                  <input
                    value={(item as { label: string }).label}
                    onChange={(e) =>
                      changeItem(index, { ...item, label: e.target.value })
                    }
                  />
                </Label>
                <Source
                  label="Campo editável"
                  value={(item as { fieldId: string }).fieldId}
                  entries={d.fields}
                  onChange={(fieldId) =>
                    changeItem(index, { ...item, fieldId })
                  }
                />
              </>
            )}
            {b.type === "stats" &&
              (() => {
                const i = item as Extract<
                  SheetBlock,
                  { type: "stats" }
                >["items"][number];
                const change = (next: Partial<typeof i>) =>
                  changeItem(index, { ...i, ...next });
                return (
                  <>
                    <Label name="Rótulo">
                      <input
                        value={i.label}
                        onChange={(e) => change({ label: e.target.value })}
                      />
                    </Label>
                    <Source
                      label="Campo exibido"
                      value={i.fieldId}
                      entries={d.fields}
                      onChange={(fieldId) => change({ fieldId })}
                    />
                    <Source
                      label="Rolagem ao clicar"
                      value={i.rollId ?? ""}
                      entries={d.rolls}
                      optional
                      onChange={(id) => change({ rollId: id || undefined })}
                    />
                    <Label name="Sufixo">
                      <input
                        value={i.suffix ?? ""}
                        onChange={(e) => change({ suffix: e.target.value })}
                      />
                    </Label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={!!i.signed}
                        onChange={(e) => change({ signed: e.target.checked })}
                      />
                      Mostrar sinal positivo
                    </label>
                  </>
                );
              })()}
            {b.type === "attacks" &&
              (() => {
                const i = item as SheetAttack;
                const change = (next: Partial<SheetAttack>) =>
                  changeItem(index, { ...i, ...next });
                return (
                  <>
                    <Label name="Nome do ataque">
                      <input
                        value={i.name}
                        onChange={(e) => change({ name: e.target.value })}
                      />
                    </Label>
                    <Source
                      label="Nome a partir de um campo"
                      value={i.nameFieldId ?? ""}
                      entries={d.fields}
                      optional
                      onChange={(id) =>
                        change({ nameFieldId: id || undefined })
                      }
                    />
                    <Source
                      label="Rolagem de ataque"
                      value={i.attackRollId}
                      entries={d.rolls}
                      onChange={(attackRollId) => change({ attackRollId })}
                    />
                    <Source
                      label="Rolagem de dano"
                      value={i.damageRollId}
                      entries={d.rolls}
                      onChange={(damageRollId) => change({ damageRollId })}
                    />
                    <Source
                      label="Rolagem de dano crítico"
                      value={i.criticalRollId ?? ""}
                      entries={d.rolls}
                      optional
                      onChange={(id) =>
                        change({ criticalRollId: id || undefined })
                      }
                    />
                    <Label name="Empunhadura">
                      <Select
                        value={i.hands ?? ""}
                        onChange={(e) =>
                          change({
                            hands: e.target.value
                              ? (Number(e.target.value) as 1 | 2)
                              : undefined,
                          })
                        }
                      >
                        <option value="">Não exibir</option>
                        <option value="1">Uma mão</option>
                        <option value="2">Duas mãos</option>
                      </Select>
                    </Label>
                    <Label name="Descrição">
                      <textarea
                        value={i.description ?? ""}
                        onChange={(e) =>
                          change({ description: e.target.value })
                        }
                      />
                    </Label>
                  </>
                );
              })()}
          </div>
        </div>
      ))}
      <Button disabled={b.items.length >= 200} onClick={addItem}>
        <Plus size={16} />
        Adicionar item ao bloco
      </Button>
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
function Source({
  label,
  value,
  entries,
  onChange,
  optional = false,
}: {
  label: string;
  value: string;
  entries: readonly { id: string; name: string }[];
  onChange: (id: string) => void;
  optional?: boolean;
}) {
  return (
    <Label name={label}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">
          {optional ? "Não vincular" : "Escolha uma fonte"}
        </option>
        {entries.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name} · {e.id}
          </option>
        ))}
      </Select>
    </Label>
  );
}
