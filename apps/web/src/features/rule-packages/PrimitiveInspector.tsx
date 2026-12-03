import type { ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import { Input } from "../../components/ui/Input";
import { CollectionInspector } from "./CollectionInspector";
import {
  newRuleId,
  type PackageDefinition,
  type SheetBlock,
  type SheetButtonEffect,
} from "./model";

type Props = {
  definition: PackageDefinition;
  block: SheetBlock;
  onChange: (d: PackageDefinition) => void;
  updateBlock: (b: SheetBlock) => void;
  formula: (
    label: string,
    expression: string,
    change: (value: string) => void,
  ) => ReactNode;
};
const Label = ({ name, children }: { name: string; children: ReactNode }) => (
  <label className="rp-field">
    <span>{name}</span>
    {children}
  </label>
);

export function PrimitiveInspector({
  definition: d,
  block: b,
  onChange,
  updateBlock,
  formula,
}: Props) {
  if (b.type === "collection")
    return (
      <CollectionInspector
        definition={d}
        block={b}
        onChange={onChange}
        updateBlock={updateBlock}
      />
    );
  if (b.type === "resources")
    return (
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={!!b.hideEmpty}
          onChange={(e) => updateBlock({ ...b, hideEmpty: e.target.checked })}
        />
        Ocultar recursos com máximo zero
      </label>
    );
  if (b.type === "fields")
    return (
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={!!b.multiline}
          onChange={(e) => updateBlock({ ...b, multiline: e.target.checked })}
        />
        Texto longo nos campos de texto
      </label>
    );
  if (b.type === "container")
    return (
      <div className="rpc-inspector-section">
        <h4>Organização</h4>
        <Label name="Tipo de contêiner">
          <Select
            value={b.layout}
            onChange={(e) =>
              updateBlock({ ...b, layout: e.target.value as typeof b.layout })
            }
          >
            <option value="group">Grupo: grade sem título</option>
            <option value="section">Seção: título e borda</option>
            <option value="carousel">Carrossel: uma página por vez</option>
            <option value="tabs">Abas: uma seção por vez</option>
          </Select>
        </Label>
        <p className="rp-muted">
          Este componente só organiza outros componentes. Selecione-o e use as
          ferramentas ao lado para adicionar seus filhos. Você também pode mover
          componentes com “Dentro de”.
        </p>
        <strong className="text-xs">
          {b.children.length} componentes dentro
        </strong>
      </div>
    );
  if (b.type === "text")
    return (
      <>
        <Label name="Conteúdo do texto">
          <textarea
            value={b.text}
            onChange={(e) => updateBlock({ ...b, text: e.target.value })}
          />
        </Label>
        <Label name="Aparência do texto">
          <Select
            value={b.textStyle ?? "body"}
            onChange={(e) =>
              updateBlock({
                ...b,
                textStyle: e.target.value as typeof b.textStyle,
              })
            }
          >
            <option value="body">Texto</option>
            <option value="heading">Título</option>
            <option value="label">Rótulo</option>
          </Select>
        </Label>
        <Label name="Mostrar um valor da ficha">
          <Select
            value={b.fieldId ?? ""}
            onChange={(e) =>
              updateBlock({ ...b, fieldId: e.target.value || undefined })
            }
          >
            <option value="">Usar texto livre</option>
            {d.fields.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        </Label>
      </>
    );
  if (b.type === "resource")
    return (
      <>
        <Label name="Recurso exibido">
          <Select
            value={b.resourceId}
            onChange={(e) => updateBlock({ ...b, resourceId: e.target.value })}
          >
            {d.resources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Label>
        <Label name="Mostrar recurso como">
          <Select
            value={b.display}
            onChange={(e) =>
              updateBlock({ ...b, display: e.target.value as typeof b.display })
            }
          >
            <option value="number">Atual / máximo</option>
            <option value="bar">Barra</option>
            <option value="both">Valor e barra</option>
            <option value="summary">Cartões de atual e máximo</option>
          </Select>
        </Label>
        <p className="rp-muted">
          O recurso apresenta o valor. Adicione botões para definir como ele
          será alterado.
        </p>
      </>
    );
  if (b.type !== "button") return null;
  const patch = (i: number, effect: SheetButtonEffect) =>
    updateBlock({
      ...b,
      effects: b.effects.map((old, index) => (index === i ? effect : old)),
    });
  const numeric = d.fields.filter((f) => f.type === "number");
  return (
    <>
      <Label name="Pedir valor ao clicar">
        <Select
          value={b.prompt?.fieldId ?? ""}
          onChange={(e) =>
            updateBlock({
              ...b,
              prompt: e.target.value
                ? { fieldId: e.target.value, label: "Quantidade" }
                : undefined,
            })
          }
        >
          <option value="">Executar diretamente</option>
          {numeric.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Select>
      </Label>
      {b.prompt && (
        <Label name="Pergunta do botão">
          <Input
            value={b.prompt.label}
            onChange={(e) =>
              updateBlock({
                ...b,
                prompt: { ...b.prompt!, label: e.target.value },
              })
            }
          />
        </Label>
      )}
      <Label name="Aparência do botão">
        <Select
          value={b.variant ?? "primary"}
          onChange={(e) =>
            updateBlock({ ...b, variant: e.target.value as typeof b.variant })
          }
        >
          <option value="primary">Destaque</option>
          <option value="secondary">Contorno</option>
          <option value="ghost">Discreto</option>
        </Select>
      </Label>
      <p className="rp-muted">
        As ações executam na ordem abaixo. O que este botão significa é definido
        por você.
      </p>
      {!b.effects.length && (
        <p className="rp-muted">
          Adicione uma ação para dar funcionalidade ao botão.
        </p>
      )}
      {b.effects.map((effect, i) => (
        <section className="rpc-rule" key={i}>
          <div className="rp-record-heading">
            <h4>Ação {i + 1}</h4>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                updateBlock({
                  ...b,
                  effects: b.effects.filter((_, index) => index !== i),
                })
              }
            >
              Remover ação {i + 1}
            </Button>
          </div>
          <Label name={`Tipo da ação ${i + 1}`}>
            <Select
              value={effect.type}
              onChange={(e) =>
                patch(
                  i,
                  e.target.value === "roll"
                    ? { type: "roll", rollId: d.rolls[0]?.id ?? "" }
                    : e.target.value === "field"
                      ? {
                          type: "field",
                          fieldId: numeric[0]?.id ?? "",
                          operation: "add",
                          value: "1",
                        }
                      : {
                          type: "resource",
                          resourceId: d.resources[0]?.id ?? "",
                          operation: "subtract",
                          value: "1",
                        },
                )
              }
            >
              <option value="resource">Alterar recurso</option>
              <option value="field">Alterar valor numérico</option>
              <option value="roll">Rolar dados</option>
            </Select>
          </Label>
          {effect.type === "roll" ? (
            <Label name={`Rolagem da ação ${i + 1}`}>
              <Select
                value={effect.rollId}
                onChange={(e) =>
                  patch(i, { ...effect, rollId: e.target.value })
                }
              >
                <option value="">Escolha uma rolagem</option>
                {d.rolls.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Label>
          ) : (
            <>
              <Label name={`Destino da ação ${i + 1}`}>
                <Select
                  value={
                    effect.type === "resource"
                      ? effect.resourceId
                      : effect.fieldId
                  }
                  onChange={(e) =>
                    patch(
                      i,
                      effect.type === "resource"
                        ? { ...effect, resourceId: e.target.value }
                        : { ...effect, fieldId: e.target.value },
                    )
                  }
                >
                  <option value="">Escolha o destino</option>
                  {(effect.type === "resource" ? d.resources : numeric).map(
                    (r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ),
                  )}
                </Select>
              </Label>
              <Label name={`Operação da ação ${i + 1}`}>
                <Select
                  value={effect.operation}
                  onChange={(e) =>
                    patch(i, {
                      ...effect,
                      operation: e.target.value as typeof effect.operation,
                    })
                  }
                >
                  <option value="add">Adicionar</option>
                  <option value="subtract">Subtrair</option>
                  <option value="set">Definir valor</option>
                </Select>
              </Label>
              {formula(`Quantidade da ação ${i + 1}`, effect.value, (value) =>
                patch(i, { ...effect, value }),
              )}
            </>
          )}
          {i > 0 && (
            <Button
              size="sm"
              onClick={() => {
                const effects = [...b.effects];
                [effects[i], effects[i - 1]] = [effects[i - 1], effects[i]];
                updateBlock({ ...b, effects });
              }}
            >
              Mover ação {i + 1} para cima
            </Button>
          )}
        </section>
      ))}
      <Button
        size="sm"
        disabled={b.effects.length >= 20}
        onClick={() =>
          updateBlock({
            ...b,
            effects: [
              ...b.effects,
              {
                type: "resource",
                resourceId: d.resources[0]?.id ?? "",
                operation: "subtract",
                value: "1",
              },
            ],
          })
        }
      >
        Adicionar ação
      </Button>
      <Button
        size="sm"
        disabled={d.rolls.length >= 200 || b.effects.length >= 20}
        onClick={() => {
          const id = `roll_${newRuleId().replaceAll("-", "_")}`;
          const next = {
            ...b,
            effects: [...b.effects, { type: "roll" as const, rollId: id }],
          };
          function replace(items: SheetBlock[]): SheetBlock[] {
            return items.map((node) =>
              node.id === b.id
                ? next
                : node.type === "container"
                  ? { ...node, children: replace(node.children) }
                  : node,
            );
          }
          onChange({
            ...d,
            rolls: [
              ...d.rolls,
              {
                id,
                name: `Rolagem de ${b.title}`,
                count: "1",
                sides: 20,
                modifier: "0",
                mode: "sum",
                target: 5,
                difficulty: 10,
                resultKind: "check",
              },
            ],
            sheet: { ...d.sheet!, blocks: replace(d.sheet?.blocks ?? []) },
          });
        }}
      >
        Criar rolagem para este botão
      </Button>
    </>
  );
}
