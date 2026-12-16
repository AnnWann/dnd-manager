import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { Modal } from "../../components/ui/Modal";
import type { SheetBlock, SheetButtonValues, SheetMenuInput } from "./model";

export function SheetActionButton({
  block,
  disabled,
  initial,
  onRun,
}: {
  block: Extract<SheetBlock, { type: "button" }>;
  disabled?: boolean;
  initial: SheetButtonValues;
  onRun: (values: SheetButtonValues) => boolean | void;
}) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const inputs: SheetMenuInput[] =
    block.menu?.inputs ??
    (block.prompt ? [{ ...block.prompt, id: "prompt", type: "number" }] : []);
  return (
    <>
      <Button
        variant={block.variant ?? "primary"}
        disabled={disabled || !block.effects.length}
        onClick={() => {
          if (block.menu || block.prompt) {
            setValues(
              Object.fromEntries(
                inputs.map((input) => {
                  const current = initial[input.fieldId];
                  const fallback =
                    input.type === "select"
                      ? (input.options?.[0]?.value ?? 0)
                      : (input.min ?? 0);
                  const value =
                    input.type === "select"
                      ? input.options?.some(
                          (option) => option.value === current,
                        )
                        ? current
                        : fallback
                      : Math.min(
                          input.max ?? 100000,
                          Math.max(input.min ?? 0, current ?? fallback),
                        );
                  return [input.fieldId, String(value)];
                }),
              ),
            );
            setError("");
            setOpen(true);
          } else onRun({});
        }}
      >
        {block.title}
      </Button>
      {open && (
        <Modal
          title={block.menu?.title || block.title}
          onClose={() => setOpen(false)}
          className="max-w-md"
        >
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const submitted = Object.fromEntries(
                inputs.map((input) => [
                  input.fieldId,
                  Number(values[input.fieldId]),
                ]),
              );
              if (onRun(submitted) === false) {
                setError(
                  "A ação não foi aplicada. Confira os valores e as regras deste botão.",
                );
              } else setOpen(false);
            }}
          >
            {inputs.map((input, index) => (
              <label
                className="grid gap-1 text-sm text-textMuted"
                key={input.id}
              >
                {input.label}
                {input.type === "select" ? (
                  <Select
                    value={values[input.fieldId] ?? ""}
                    onChange={(event) =>
                      setValues({
                        ...values,
                        [input.fieldId]: event.target.value,
                      })
                    }
                  >
                    {(input.options ?? []).map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    required
                    autoFocus={index === 0}
                    type="number"
                    step="any"
                    min={input.min ?? 0}
                    max={input.max ?? 100000}
                    value={values[input.fieldId] ?? ""}
                    onChange={(event) =>
                      setValues({
                        ...values,
                        [input.fieldId]: event.target.value,
                      })
                    }
                  />
                )}
              </label>
            ))}
            {error && (
              <p role="alert" className="text-sm text-red-400">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" variant="primary">
                {block.menu?.submitLabel || "Aplicar"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
