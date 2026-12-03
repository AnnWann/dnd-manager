import {
  newRuleId,
  type PackageDefinition,
  type RuleCollection,
  type RuleCollectionField,
  type RuleCollectionItem,
  type SheetBlock,
} from "./model.ts";
import type { TestState } from "./runtime.ts";

const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 20000;
export function collectionValueValid(
  field: RuleCollectionField,
  value: unknown,
) {
  return field.type === "boolean"
    ? typeof value === "boolean"
    : field.type === "number"
      ? typeof value === "number" &&
        Number.isFinite(value) &&
        (field.min === undefined || value >= field.min) &&
        (field.max === undefined || value <= field.max)
      : text(value);
}
export function validateCollectionItems(
  collection: RuleCollection,
  items: unknown,
): asserts items is RuleCollectionItem[] {
  if (!Array.isArray(items) || items.length > 500)
    throw new Error("Use até 500 registros por lista.");
  const ids = new Set();
  for (const item of items) {
    if (
      !object(item) ||
      !text(item.id) ||
      !item.id ||
      ids.has(item.id) ||
      !object(item.values)
    )
      throw new Error("Registro de lista inválido ou repetido.");
    ids.add(item.id);
    const values = item.values;
    if (
      Object.keys(values).some(
        (key) => !collection.fields.some((f) => f.id === key),
      ) ||
      collection.fields.some((f) => !collectionValueValid(f, values[f.id]))
    )
      throw new Error(`Valores incompatíveis com a lista ${collection.name}.`);
  }
}
export function parseCollections(value: unknown): RuleCollection[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 50)
    throw new Error("Listas inválidas.");
  const ids = new Set();
  for (const raw of value) {
    if (
      !object(raw) ||
      !text(raw.id) ||
      !raw.id ||
      ids.has(raw.id) ||
      !text(raw.name) ||
      !Array.isArray(raw.fields) ||
      raw.fields.length < 1 ||
      raw.fields.length > 20
    )
      throw new Error("Estrutura de lista inválida.");
    ids.add(raw.id);
    const fieldIds = new Set();
    for (const f of raw.fields) {
      if (
        !object(f) ||
        !text(f.id) ||
        !f.id ||
        fieldIds.has(f.id) ||
        !text(f.label) ||
        !["text", "longtext", "number", "boolean", "action"].includes(
          String(f.type),
        ) ||
        (f.min !== undefined &&
          (typeof f.min !== "number" || !Number.isFinite(f.min))) ||
        (f.max !== undefined &&
          (typeof f.max !== "number" || !Number.isFinite(f.max))) ||
        (typeof f.min === "number" &&
          typeof f.max === "number" &&
          f.min > f.max) ||
        !collectionValueValid(f as RuleCollectionField, f.initial)
      )
        throw new Error("Coluna de lista inválida.");
      fieldIds.add(f.id);
    }
    validateCollectionItems(raw as RuleCollection, raw.initial);
  }
  return structuredClone(value) as RuleCollection[];
}
export function newCollectionItem(
  collection: RuleCollection,
): RuleCollectionItem {
  return {
    id: newRuleId(),
    values: Object.fromEntries(collection.fields.map((f) => [f.id, f.initial])),
  };
}
export function getCollectionItems(
  id: string,
  d: PackageDefinition,
  state: TestState,
) {
  return (
    state.collections?.[id] ??
    d.collections?.find((c) => c.id === id)?.initial ??
    []
  );
}
export function setTestCollectionItems(
  id: string,
  items: RuleCollectionItem[],
  d: PackageDefinition,
  state: TestState,
): TestState {
  const collection = d.collections?.find((c) => c.id === id);
  if (!collection) throw new Error("Lista não encontrada.");
  validateCollectionItems(collection, items);
  return {
    ...state,
    collections: { ...state.collections, [id]: structuredClone(items) },
  };
}
export function validateCollectionBinding(
  block: Extract<SheetBlock, { type: "collection" }>,
  d: PackageDefinition,
) {
  const c = d.collections?.find((c) => c.id === block.collectionId);
  if (!c) return [`${block.title}: escolha uma lista existente.`];
  const issues: string[] = [];
  for (const key of [
    block.titleKey,
    block.detailKey,
    block.categoryKey,
    block.quantityKey,
    block.weightKey,
    block.toggleKey,
    block.actionKey,
    block.filter?.key,
  ].filter(Boolean)) {
    if (!c.fields.some((f) => f.id === key))
      issues.push(`${block.title}: coluna ${key} não encontrada.`);
  }
  if (!block.titleKey) issues.push(`${block.title}: escolha a coluna do nome.`);
  for (const [key, type] of [
    [block.quantityKey, "number"],
    [block.weightKey, "number"],
    [block.toggleKey, "boolean"],
    [block.actionKey, "action"],
  ]) {
    if (key && c.fields.find((f) => f.id === key)?.type !== type)
      issues.push(`${block.title}: tipo incompatível para ${key}.`);
  }
  if (block.filter) {
    const f = c.fields.find((f) => f.id === block.filter!.key);
    if (f && !collectionValueValid(f, block.filter.value))
      issues.push(`${block.title}: filtro incompatível.`);
  }
  return issues;
}
