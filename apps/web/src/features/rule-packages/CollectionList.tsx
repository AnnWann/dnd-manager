import { useState } from "react";
import { Sparkles, Plus, Search } from "lucide-react";
import { EntityEntryRow } from "@dnd-manager/game-ui/entity-entry-row";
import { InventoryTileGrid } from "@dnd-manager/game-ui/inventory-tile-grid";
import { InventoryItemTile } from "@dnd-manager/game-ui/inventory-item-tile";
import { Modal } from "../../components/ui/Modal";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import type {
  PackageDefinition,
  RuleCollection,
  RuleCollectionItem,
  SheetBlock,
} from "./model";
import { newCollectionItem, validateCollectionItems } from "./collections";

export function CollectionList({
  collection: c,
  block,
  items,
  definition: d,
  onChange,
  onAction,
  disabled = false,
}: {
  collection: RuleCollection;
  block: Extract<SheetBlock, { type: "collection" }>;
  items: RuleCollectionItem[];
  definition: PackageDefinition;
  onChange: (items: RuleCollectionItem[]) => void;
  onAction?: (id: string) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [editing, edit] = useState<RuleCollectionItem>();
  const normalize = (text: string) =>
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase();
  const base = block.filter
    ? items.filter((i) => i.values[block.filter!.key] === block.filter!.value)
    : items;
  const shown = base.filter(
    (i) =>
      (!category || String(i.values[block.categoryKey ?? ""]) === category) &&
      normalize(Object.values(i.values).join(" ")).includes(normalize(query)),
  );
  const categories = block.categoryKey
    ? [
        ...new Set(base.map((i) => String(i.values[block.categoryKey!] ?? ""))),
      ].filter(Boolean)
    : [];
  const name = (item: RuleCollectionItem) =>
    String(item.values[block.titleKey] || "Sem nome");
  const patch = (
    item: RuleCollectionItem,
    key: string,
    value: string | number | boolean,
  ) =>
    onChange(
      items.map((i) =>
        i.id === item.id ? { ...i, values: { ...i.values, [key]: value } } : i,
      ),
    );
  const toggle = (item: RuleCollectionItem) =>
    block.toggleKey &&
    patch(item, block.toggleKey, !item.values[block.toggleKey]);
  const use = (item: RuleCollectionItem) => {
    const actionId = block.actionKey
      ? String(item.values[block.actionKey] ?? "")
      : "";
    return actionId && onAction && d.actions.some((a) => a.id === actionId) ? (
      <Button size="sm" disabled={disabled} onClick={() => onAction(actionId)}>
        Usar {name(item)}
      </Button>
    ) : null;
  };
  function create() {
    const row = newCollectionItem(c);
    if (block.filter) row.values[block.filter.key] = block.filter.value;
    edit(row);
  }
  return (
    <div className="rpc-collection">
      <div className="rpc-collection-toolbar">
        <label className="grid min-w-0 flex-1 gap-1 text-[11px] text-textMuted">
          Buscar em {block.title}
          <Input
            value={query}
            aria-label={`Buscar em ${block.title}`}
            placeholder="Digite um nome…"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {categories.length > 1 && (
          <label className="grid gap-1 text-[11px] text-textMuted">
            Categoria
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">Todas</option>
              {categories.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
          </label>
        )}
        <Button disabled={disabled || items.length >= 500} onClick={create}>
          <Plus size={15} />
          Adicionar registro
        </Button>
      </div>
      {block.quantityKey && block.weightKey && (
        <div className="rounded-lg border border-border bg-bg-subtle px-3 py-2 text-xs text-textMuted">
          Peso total:{" "}
          {base
            .reduce(
              (sum, i) =>
                sum +
                Number(i.values[block.quantityKey!] ?? 0) *
                  Number(i.values[block.weightKey!] ?? 0),
              0,
            )
            .toLocaleString("pt-BR")}{" "}
          kg · {base.length} registros
        </div>
      )}
      {!shown.length && (
        <div className="rpc-list-empty">
          <Search size={20} />
          <p>
            {query || category
              ? "Nenhum registro corresponde à busca."
              : "Esta lista está vazia."}
          </p>
          <Button
            size="sm"
            onClick={create}
            disabled={disabled || items.length >= 500}
          >
            Adicionar primeiro registro
          </Button>
        </div>
      )}
      {block.view === "inventory" ? (
        <InventoryTileGrid isEmpty={false} empty={null}>
          {shown.map((item) => (
            <InventoryItemTile
              key={item.id}
              item={{
                name: name(item),
                quantity: block.quantityKey
                  ? Number(item.values[block.quantityKey])
                  : 1,
                weight: block.weightKey
                  ? Number(item.values[block.weightKey])
                  : 0,
                kind: "equipment",
              }}
              actions={{
                selected: false,
                toggleSelected: () => {},
                requestMove: () => {},
                canMove: false,
              }}
              equipped={!!(block.toggleKey && item.values[block.toggleKey])}
              isAttuned={false}
              typeLabel={String(item.values[block.categoryKey ?? ""] || "Item")}
              mutationsDisabled={disabled}
              onDetails={() => edit(item)}
              onEquip={
                block.toggleKey && !item.values[block.toggleKey] && !disabled
                  ? () => toggle(item)
                  : undefined
              }
              onConsume={
                block.quantityKey &&
                Number(item.values[block.quantityKey]) > 0 &&
                !disabled
                  ? () =>
                      patch(
                        item,
                        block.quantityKey!,
                        Math.max(
                          0,
                          Number(item.values[block.quantityKey!]) - 1,
                        ),
                      )
                  : undefined
              }
              onRemove={
                !disabled
                  ? () => onChange(items.filter((i) => i.id !== item.id))
                  : undefined
              }
              transferLabel="Transferir"
            />
          ))}
        </InventoryTileGrid>
      ) : block.view === "table" && shown.length ? (
        <div className="overflow-x-auto">
          <table className="rpc-record-table">
            <thead>
              <tr>
                {c.fields
                  .filter((f) => f.type !== "longtext")
                  .map((f) => (
                    <th key={f.id}>{f.label}</th>
                  ))}
                <th>Detalhes</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((item) => (
                <tr key={item.id}>
                  {c.fields
                    .filter((f) => f.type !== "longtext")
                    .map((f) => (
                      <td key={f.id}>
                        {f.type === "boolean" ? (
                          <input
                            type="checkbox"
                            aria-label={`${f.label} de ${name(item)}`}
                            checked={!!item.values[f.id]}
                            disabled={disabled}
                            onChange={(e) =>
                              patch(item, f.id, e.target.checked)
                            }
                          />
                        ) : f.type === "action" ? (
                          use(item)
                        ) : (
                          String(item.values[f.id] ?? "")
                        )}
                      </td>
                    ))}
                  <td>
                    <Button size="sm" onClick={() => edit(item)}>
                      Visualizar {name(item)}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        block.view === "cards" && (
          <div className="grid gap-2">
            {shown.map((item) => (
              <EntityEntryRow
                key={item.id}
                title={name(item)}
                variant={block.rowStyle ?? "compact"}
                metadata={
                  block.rowStyle === "divided"
                    ? String(item.values[block.categoryKey ?? ""] || "")
                    : undefined
                }
                subtitle={
                  block.rowStyle === "divided"
                    ? undefined
                    : String(item.values[block.categoryKey ?? ""] || "")
                }
                onOpen={() => edit(item)}
                visual={
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-accentBg">
                    <Sparkles className="h-4 w-4 text-accent" />
                  </span>
                }
                leading={
                  block.toggleKey ? (
                    <input
                      type="checkbox"
                      aria-label={`${block.toggleLabel || "Marcar"} ${name(item)}`}
                      checked={!!item.values[block.toggleKey]}
                      disabled={disabled}
                      onChange={() => toggle(item)}
                    />
                  ) : undefined
                }
                trailing={
                  <>
                    {use(item)}
                    {block.rowStyle === "divided" && (
                      <>
                        <span
                          className="shrink-0 text-xs text-textMuted"
                          aria-hidden="true"
                        >
                          —
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => edit(item)}
                        >
                          Visualizar
                        </Button>
                      </>
                    )}
                  </>
                }
              />
            ))}
          </div>
        )
      )}
      {editing && (
        <CollectionItemEditor
          key={editing.id}
          collection={c}
          item={editing}
          definition={d}
          disabled={disabled}
          onClose={() => edit(undefined)}
          onSave={(row) => {
            const exists = items.some((i) => i.id === row.id);
            const next = exists
              ? items.map((i) => (i.id === row.id ? row : i))
              : [...items, row];
            validateCollectionItems(c, next);
            onChange(next);
            edit(undefined);
          }}
          onRemove={
            items.some((i) => i.id === editing.id)
              ? () => {
                  onChange(items.filter((i) => i.id !== editing.id));
                  edit(undefined);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

function CollectionItemEditor({
  collection: c,
  item,
  definition: d,
  disabled,
  onClose,
  onSave,
  onRemove,
}: {
  collection: RuleCollection;
  item: RuleCollectionItem;
  definition: PackageDefinition;
  disabled: boolean;
  onClose: () => void;
  onSave: (row: RuleCollectionItem) => void;
  onRemove?: () => void;
}) {
  const [draft, setDraft] = useState(() => structuredClone(item));
  const [error, setError] = useState("");
  const patch = (id: string, value: string | number | boolean) =>
    setDraft({ ...draft, values: { ...draft.values, [id]: value } });
  return (
    <Modal title={`Registro · ${c.name}`} onClose={onClose}>
      <form
        className="grid gap-4 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          try {
            validateCollectionItems(c, [draft]);
            onSave(draft);
          } catch (e) {
            setError(e instanceof Error ? e.message : "Registro inválido.");
          }
        }}
      >
        {c.fields.map((f, index) => (
          <label className="grid gap-1 text-xs text-textMuted" key={f.id}>
            {f.label}
            {f.type === "boolean" ? (
              <input
                type="checkbox"
                checked={!!draft.values[f.id]}
                disabled={disabled}
                onChange={(e) => patch(f.id, e.target.checked)}
              />
            ) : f.type === "longtext" ? (
              <textarea
                className="input-base min-h-32"
                value={String(draft.values[f.id] ?? "")}
                disabled={disabled}
                onChange={(e) => patch(f.id, e.target.value)}
              />
            ) : f.type === "action" ? (
              <Select
                value={String(draft.values[f.id] ?? "")}
                disabled={disabled}
                onChange={(e) => patch(f.id, e.target.value)}
              >
                <option value="">Sem ação</option>
                {d.actions.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                autoFocus={index === 0}
                type={f.type === "number" ? "number" : "text"}
                min={f.min}
                max={f.max}
                disabled={disabled}
                value={String(draft.values[f.id] ?? "")}
                onChange={(e) =>
                  patch(
                    f.id,
                    f.type === "number"
                      ? Number(e.target.value)
                      : e.target.value,
                  )
                }
              />
            )}
          </label>
        ))}
        {error && (
          <p className="text-xs text-danger" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {!disabled && onRemove && (
            <Button variant="ghost" onClick={onRemove}>
              Remover registro
            </Button>
          )}
          <Button onClick={onClose}>Fechar</Button>
          {!disabled && (
            <Button type="submit" variant="primary">
              Salvar registro
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
