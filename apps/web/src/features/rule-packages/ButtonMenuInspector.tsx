import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import type { PackageDefinition, SheetBlock, SheetMenuInput } from "./model";
import { addButtonMenuInput } from "./canvasModel";

export function ButtonMenuInspector({
  definition: d,
  block: b,
  updateBlock,
  onChange,
}: {
  definition: PackageDefinition;
  block: Extract<SheetBlock, { type: "button" }>;
  updateBlock: (block: SheetBlock) => void;
  onChange: (definition: PackageDefinition) => void;
}) {
  const menu = b.menu;
  const patch = (id: string, change: Partial<SheetMenuInput>) =>
    updateBlock({
      ...b,
      menu: {
        ...menu!,
        inputs: menu!.inputs.map((input) =>
          input.id === id ? { ...input, ...change } : input,
        ),
      },
    });
  return (
    <section className="rpc-rule">
      <h4>Menu do botão</h4>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={!!menu}
          onChange={(event) =>
            updateBlock({
              ...b,
              prompt: undefined,
              menu: event.target.checked
                ? {
                    title: b.title,
                    submitLabel: "Aplicar",
                    inputs: b.prompt
                      ? [{ ...b.prompt, id: "quantity", type: "number" }]
                      : [],
                  }
                : undefined,
            })
          }
        />
        Abrir menu antes de executar
      </label>
      {menu && (
        <>
          <label className="rp-field">
            <span>Título do menu</span>
            <Input
              value={menu.title}
              onChange={(e) =>
                updateBlock({ ...b, menu: { ...menu, title: e.target.value } })
              }
            />
          </label>
          <label className="rp-field">
            <span>Texto de confirmação</span>
            <Input
              value={menu.submitLabel}
              onChange={(e) =>
                updateBlock({
                  ...b,
                  menu: { ...menu, submitLabel: e.target.value },
                })
              }
            />
          </label>
          <p className="rp-muted">
            Os campos abaixo aparecem ao clicar no botão. Cancelar mantém a
            ficha intacta. As regras só executam ao confirmar.
          </p>
          {menu.inputs.map((input, index) => (
            <section className="rpc-rule" key={input.id}>
              <label className="rp-field">
                <span>Nome da entrada {index + 1}</span>
                <Input
                  value={input.label}
                  onChange={(e) => patch(input.id, { label: e.target.value })}
                />
              </label>
              <label className="rp-field">
                <span>Valor associado à entrada {index + 1}</span>
                <Select
                  value={input.fieldId}
                  onChange={(e) => patch(input.id, { fieldId: e.target.value })}
                >
                  {d.fields
                    .filter(
                      (f) =>
                        f.type === "number" &&
                        !menu.inputs.some(
                          (i) => i.id !== input.id && i.fieldId === f.id,
                        ),
                    )
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                </Select>
              </label>
              {input.type === "number" ? (
                <div className="rp-form-grid">
                  <label className="rp-field">
                    <span>Mínimo da entrada {index + 1}</span>
                    <Input
                      type="number"
                      value={input.min ?? 0}
                      onChange={(e) =>
                        patch(input.id, { min: Number(e.target.value) })
                      }
                    />
                  </label>
                  <label className="rp-field">
                    <span>Máximo da entrada {index + 1}</span>
                    <Input
                      type="number"
                      value={input.max ?? 100000}
                      onChange={(e) =>
                        patch(input.id, { max: Number(e.target.value) })
                      }
                    />
                  </label>
                </div>
              ) : (
                <>
                  <p className="rp-muted">
                    Cadastre suas opções, como tipos de dano. Cada opção tem um
                    código numérico para usar nas condições das ações.
                  </p>
                  {(input.options ?? []).map((option, optionIndex) => (
                    <div className="rpc-menu-option" key={optionIndex}>
                      <label className="rp-field">
                        <span>
                          Opção {index + 1}.{optionIndex + 1}
                        </span>
                        <Input
                          value={option.label}
                          onChange={(e) =>
                            patch(input.id, {
                              options: input.options!.map((old, i) =>
                                i === optionIndex
                                  ? { ...old, label: e.target.value }
                                  : old,
                              ),
                            })
                          }
                        />
                      </label>
                      <label className="rp-field">
                        <span>
                          Código {index + 1}.{optionIndex + 1}
                        </span>
                        <Input
                          type="number"
                          value={option.value}
                          onChange={(e) =>
                            patch(input.id, {
                              options: input.options!.map((old, i) =>
                                i === optionIndex
                                  ? { ...old, value: Number(e.target.value) }
                                  : old,
                              ),
                            })
                          }
                        />
                      </label>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remover opção ${index + 1}.${optionIndex + 1}`}
                        onClick={() =>
                          patch(input.id, {
                            options: input.options!.filter(
                              (_, i) => i !== optionIndex,
                            ),
                          })
                        }
                      >
                        Remover
                      </Button>
                    </div>
                  ))}
                  <Button
                    size="sm"
                    disabled={(input.options?.length ?? 0) >= 50}
                    onClick={() => {
                      const options = input.options ?? [];
                      const value =
                        Math.max(-1, ...options.map((o) => o.value)) + 1;
                      patch(input.id, {
                        options: [
                          ...options,
                          { label: `Opção ${options.length + 1}`, value },
                        ],
                      });
                    }}
                  >
                    Adicionar opção
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  updateBlock({
                    ...b,
                    menu: {
                      ...menu,
                      inputs: menu.inputs.filter((i) => i.id !== input.id),
                    },
                  })
                }
              >
                Remover entrada {index + 1}
              </Button>
            </section>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={menu.inputs.length >= 10 || d.fields.length >= 200}
              onClick={() => onChange(addButtonMenuInput(d, b.id, "number"))}
            >
              Adicionar quantidade
            </Button>
            <Button
              size="sm"
              disabled={menu.inputs.length >= 10 || d.fields.length >= 200}
              onClick={() => onChange(addButtonMenuInput(d, b.id, "select"))}
            >
              Adicionar lista de opções
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
