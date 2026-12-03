import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Modal } from "../../components/ui/Modal";
import type { SheetBlock } from "./model";

export function SheetActionButton({
  block,
  disabled,
  initial,
  onRun,
}: {
  block: Extract<SheetBlock, { type: "button" }>;
  disabled?: boolean;
  initial: number;
  onRun: (amount?: number) => void;
}) {
  const [open, setOpen] = useState(false),
    [amount, setAmount] = useState(initial);
  const prompt = block.prompt;
  return (
    <>
      <Button
        variant={block.variant ?? "primary"}
        disabled={disabled || !block.effects.length}
        onClick={() => {
          if (prompt) {
            setAmount(initial);
            setOpen(true);
          } else onRun();
        }}
      >
        {block.title}
      </Button>
      {open && prompt && (
        <Modal title={block.title} onClose={() => setOpen(false)}>
          <form
            className="grid gap-4 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (
                Number.isFinite(amount) &&
                amount >= (prompt.min ?? 0) &&
                amount <= (prompt.max ?? 100000)
              ) {
                onRun(amount);
                setOpen(false);
              }
            }}
          >
            <label className="grid gap-1 text-xs text-textMuted">
              {prompt.label}
              <Input
                autoFocus
                type="number"
                min={prompt.min ?? 0}
                max={prompt.max ?? 100000}
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" variant="primary">
                Aplicar
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
