import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import type { PackageDefinition, SheetBlock } from "./model";
import { wrapChildrenInRow } from "./canvasModel";
import { errorMessage } from "./runtime";

export function ContainerInspector({
  definition,
  block: b,
  updateBlock,
  onChange,
}: {
  definition: PackageDefinition;
  block: Extract<SheetBlock, { type: "container" }>;
  updateBlock: (block: SheetBlock) => void;
  onChange: (definition: PackageDefinition) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState("");
  return (
    <section className="rpc-inspector-section">
      <h4>Organização</h4>
      <label className="rp-field">
        <span>Tipo de contêiner</span>
        <Select
          value={b.flow === "row" ? "row" : b.layout}
          onChange={(e) =>
            updateBlock({
              ...b,
              layout:
                e.target.value === "row"
                  ? "group"
                  : (e.target.value as typeof b.layout),
              flow: e.target.value === "row" ? "row" : undefined,
            })
          }
        >
          <option value="group">Grupo: grade com larguras individuais</option>
          <option value="row">Linha: partes iguais, sem quebrar</option>
          <option value="section">Seção: título e borda</option>
          <option value="carousel">Carrossel: uma página por vez</option>
          <option value="tabs">Abas: uma seção por vez</option>
        </Select>
      </label>
      <p className="rp-muted">
        {b.flow === "row"
          ? "Todos os filhos dividem a largura da linha igualmente, mesmo em telas pequenas. Ajuste a largura da própria linha; use Grupo para larguras individuais."
          : "Adicione componentes dentro deste grupo ou arraste-os para dentro. Para colocar só alguns lado a lado, escolha-os abaixo."}
      </p>
      <strong className="text-xs">
        {b.children.length} componentes dentro
      </strong>
      {b.children.length >= 2 && (
        <details>
          <summary>Organizar componentes em uma linha</summary>
          <div className="grid gap-2 py-2">
            {b.children.map((child) => (
              <label key={child.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selected.includes(child.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, child.id]
                        : selected.filter((id) => id !== child.id),
                    )
                  }
                />
                {child.title}
              </label>
            ))}
            <Button
              size="sm"
              disabled={selected.length < 2}
              onClick={() => {
                try {
                  onChange(wrapChildrenInRow(definition, b.id, selected));
                  setSelected([]);
                  setError("");
                } catch (error) {
                  setError(errorMessage(error));
                }
              }}
            >
              Colocar selecionados em linha
            </Button>
            <p className="rp-muted">
              Uma nova linha ocupa partes iguais para os selecionados. A barra e
              os outros componentes ficam fora dela.
            </p>
            {error && <p role="alert">{error}</p>}
          </div>
        </details>
      )}
    </section>
  );
}
