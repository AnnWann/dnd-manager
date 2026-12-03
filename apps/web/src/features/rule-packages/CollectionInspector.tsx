import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { CollectionList } from "./CollectionList";
import {
  newRuleId,
  type PackageDefinition,
  type RuleCollection,
  type RuleCollectionField,
  type SheetBlock,
} from "./model";

export function CollectionInspector({
  definition: d,
  block: b,
  onChange,
  updateBlock,
}: {
  definition: PackageDefinition;
  block: Extract<SheetBlock, { type: "collection" }>;
  onChange: (d: PackageDefinition) => void;
  updateBlock: (b: SheetBlock) => void;
}) {
  const c = d.collections?.find((c) => c.id === b.collectionId);
  function change(next: RuleCollection) {
    onChange({
      ...d,
      collections: d.collections?.map((old) =>
        old.id === next.id ? next : old,
      ),
    });
  }
  if (!c)
    return (
      <p className="rp-muted">
        Selecione uma lista existente nas opções do componente.
      </p>
    );
  function source(
    label: string,
    key:
      | "titleKey"
      | "detailKey"
      | "categoryKey"
      | "quantityKey"
      | "weightKey"
      | "toggleKey"
      | "actionKey",
    types?: string[],
  ) {
    return (
      <label className="rp-field">
        <span>{label}</span>
        <Select
          value={b[key] ?? ""}
          onChange={(e) =>
            updateBlock({ ...b, [key]: e.target.value || undefined })
          }
        >
          <option value="">Não usar</option>
          {c!.fields
            .filter((f) => !types || types.includes(f.type))
            .map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
        </Select>
      </label>
    );
  }
  return (
    <div className="rpc-inspector-section">
      <h4>Lista de registros</h4>
      <label className="rp-field">
        <span>Dados compartilhados</span>
        <Select
          value={c.id}
          onChange={(e) => {
            const next = d.collections?.find(
              (list) => list.id === e.target.value,
            );
            if (next)
              updateBlock({
                ...b,
                collectionId: next.id,
                titleKey: next.fields[0]?.id ?? "",
                detailKey: undefined,
                categoryKey: undefined,
                toggleKey: undefined,
                weightKey: undefined,
                quantityKey: undefined,
                actionKey: undefined,
                filter: undefined,
              });
          }}
        >
          {d.collections?.map((list) => (
            <option key={list.id} value={list.id}>
              {list.name}
            </option>
          ))}
        </Select>
      </label>
      <p className="rp-muted">
        Componentes ligados à mesma lista mostram os mesmos registros, inclusive
        em abas diferentes.
      </p>
      <label className="rp-field">
        <span>Apresentação da lista</span>
        <Select
          value={b.view}
          onChange={(e) =>
            updateBlock({ ...b, view: e.target.value as typeof b.view })
          }
        >
          <option value="cards">Linhas compactas</option>
          <option value="inventory">Cartões do inventário</option>
          <option value="table">Tabela</option>
        </Select>
      </label>
      {source("Nome de cada registro", "titleKey")}
      {b.view === "cards" && (
        <label className="rp-field">
          <span>Estilo das linhas</span>
          <Select
            value={b.rowStyle ?? "compact"}
            onChange={(e) =>
              updateBlock({
                ...b,
                rowStyle: e.target.value as typeof b.rowStyle,
              })
            }
          >
            <option value="compact">Compacto, como habilidades</option>
            <option value="divided">
              Com categoria à direita, como magias
            </option>
          </Select>
        </label>
      )}
      <details className="rpc-advanced">
        <summary>Campos exibidos e filtros</summary>
        <div className="rpc-inspector-section">
          {source("Descrição", "detailKey", ["text", "longtext"])}
          {source("Categoria", "categoryKey")}
          {source("Quantidade", "quantityKey", ["number"])}
          {source("Peso por unidade", "weightKey", ["number"])}
          {source("Marcador", "toggleKey", ["boolean"])}
          {source("Ação ao usar", "actionKey", ["action"])}
          <label className="rp-field">
            <span>Texto do marcador</span>
            <Input
              value={b.toggleLabel ?? ""}
              onChange={(e) =>
                updateBlock({ ...b, toggleLabel: e.target.value })
              }
            />
          </label>
          <label className="rp-field">
            <span>Filtrar registros pelo marcador</span>
            <Select
              value={b.filter ? String(b.filter.value) : "all"}
              onChange={(e) =>
                updateBlock({
                  ...b,
                  filter:
                    e.target.value === "all" || !b.toggleKey
                      ? undefined
                      : { key: b.toggleKey, value: e.target.value === "true" },
                })
              }
            >
              <option value="all">Todos</option>
              <option value="true" disabled={!b.toggleKey}>
                Somente marcados
              </option>
              <option value="false" disabled={!b.toggleKey}>
                Somente desmarcados
              </option>
            </Select>
          </label>
        </div>
      </details>
      <details className="rpc-advanced">
        <summary>Colunas da lista ({c.fields.length})</summary>
        <div className="rpc-inspector-section">
          <label className="rp-field">
            <span>Nome da lista</span>
            <Input
              value={c.name}
              onChange={(e) => change({ ...c, name: e.target.value })}
            />
          </label>
          {c.fields.map((f) => (
            <div className="rpc-rule" key={f.id}>
              <label className="rp-field">
                <span>Nome da coluna</span>
                <Input
                  value={f.label}
                  onChange={(e) =>
                    change({
                      ...c,
                      fields: c.fields.map((old) =>
                        old.id === f.id
                          ? { ...old, label: e.target.value }
                          : old,
                      ),
                    })
                  }
                />
              </label>
              <label className="rp-field">
                <span>Tipo da coluna</span>
                <Select
                  value={f.type}
                  onChange={(e) => {
                    const type = e.target.value as RuleCollectionField["type"];
                    const initial =
                      type === "boolean" ? false : type === "number" ? 0 : "";
                    const nextField = {
                      ...f,
                      type,
                      initial,
                      min: undefined,
                      max: undefined,
                    };
                    change({
                      ...c,
                      fields: c.fields.map((old) =>
                        old.id === f.id ? nextField : old,
                      ),
                      initial: c.initial.map((row) => ({
                        ...row,
                        values: { ...row.values, [f.id]: initial },
                      })),
                    });
                  }}
                >
                  <option value="text">Texto</option>
                  <option value="longtext">Texto longo</option>
                  <option value="number">Número</option>
                  <option value="boolean">Marcador</option>
                  <option value="action">Ação do pacote</option>
                </Select>
              </label>
            </div>
          ))}
          <Button
            size="sm"
            disabled={c.fields.length >= 20}
            onClick={() => {
              const id = `col_${newRuleId().slice(0, 8)}`;
              change({
                ...c,
                fields: [
                  ...c.fields,
                  { id, label: "Nova coluna", type: "text", initial: "" },
                ],
                initial: c.initial.map((row) => ({
                  ...row,
                  values: { ...row.values, [id]: "" },
                })),
              });
            }}
          >
            Adicionar coluna
          </Button>
        </div>
      </details>
      <details className="rpc-advanced" open>
        <summary>Registros do modelo ({c.initial.length})</summary>
        <div className="mt-3">
          <CollectionList
            collection={c}
            block={b}
            definition={d}
            items={c.initial}
            onChange={(initial) => change({ ...c, initial })}
          />
        </div>
      </details>
    </div>
  );
}
