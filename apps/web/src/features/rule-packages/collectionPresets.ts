import {
  newRuleId,
  type PackageDefinition,
  type RuleCollection,
  type SheetBlock,
} from "./model.ts";
import { insertSheetBlock } from "./sheetTree.ts";

export type CollectionPreset =
  | "generic"
  | "abilities"
  | "spells"
  | "inventory"
  | "proficiencies";
export const COLLECTION_PRESETS: Record<CollectionPreset, string> = {
  generic: "Lista editável",
  abilities: "Lista de habilidades",
  spells: "Lista de magias",
  inventory: "Inventário em cartões",
  proficiencies: "Lista de proficiências",
};
export function createCollectionPreset(preset: CollectionPreset) {
  const name = COLLECTION_PRESETS[preset];
  const collection: RuleCollection = {
    id: `list_${newRuleId().replaceAll("-", "_")}`,
    name,
    fields: [
      { id: "name", label: "Nome", type: "text", initial: "Novo registro" },
      {
        id: "category",
        label: preset === "spells" ? "Círculo / categoria" : "Categoria",
        type: "text",
        initial: "",
      },
      { id: "description", label: "Descrição", type: "longtext", initial: "" },
    ],
    initial: [],
  };
  if (preset === "inventory")
    collection.fields.push(
      {
        id: "quantity",
        label: "Quantidade",
        type: "number",
        initial: 1,
        min: 0,
      },
      {
        id: "weight",
        label: "Peso por unidade (kg)",
        type: "number",
        initial: 0,
        min: 0,
      },
      { id: "equipped", label: "Equipado", type: "boolean", initial: false },
    );
  else
    collection.fields.push(
      {
        id: "marked",
        label:
          preset === "spells"
            ? "Preparada"
            : preset === "proficiencies"
              ? "Treinado"
              : "Ativa",
        type: "boolean",
        initial: false,
      },
      { id: "action", label: "Ação ao usar", type: "action", initial: "" },
    );
  const block: Extract<SheetBlock, { type: "collection" }> = {
    id: newRuleId(),
    title: name,
    type: "collection",
    width: "full",
    collectionId: collection.id,
    view:
      preset === "inventory"
        ? "inventory"
        : preset === "proficiencies"
          ? "table"
          : "cards",
    titleKey: "name",
    rowStyle: preset === "spells" ? "divided" : "compact",
    detailKey: "description",
    categoryKey: "category",
    ...(preset === "inventory"
      ? {
          quantityKey: "quantity",
          weightKey: "weight",
          toggleKey: "equipped",
          toggleLabel: "Equipado",
        }
      : {
          toggleKey: "marked",
          toggleLabel: preset === "spells" ? "Preparar" : "Marcar",
          actionKey: "action",
        }),
  };
  return { collection, block };
}
export function addCollectionPreset(
  d: PackageDefinition,
  preset: CollectionPreset,
  parentId?: string,
  pageId?: string,
) {
  if ((d.collections?.length ?? 0) >= 50)
    throw new Error("Use até 50 listas no pacote.");
  const { collection, block } = createCollectionPreset(preset);
  if (!parentId && pageId) block.pageId = pageId;
  return {
    definition: {
      ...d,
      collections: [...(d.collections ?? []), collection],
      sheet: {
        ...(d.sheet ?? { version: 1 as const }),
        blocks: insertSheetBlock(d.sheet?.blocks ?? [], block, parentId),
      },
    },
    blockId: block.id,
  };
}
