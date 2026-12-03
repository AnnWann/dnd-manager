import {
  newRuleId,
  type PackageDefinition,
  type RuleField,
  type RuleRoll,
  type SheetBlock,
  type SheetMenuInput,
} from "./model.ts";
import {
  flattenSheetBlocks,
  insertSheetBlock,
  mapSheetBlocks,
} from "./sheetTree.ts";
import { parseRuleSheet } from "./sheetValidation.ts";
import { addCollectionPreset } from "./collectionPresets.ts";

export const COMPONENTS = {
  row: {
    label: "Linha",
    description: "Componentes lado a lado, com larguras iguais",
  },
  group: { label: "Grupo", description: "Organiza componentes em uma grade" },
  section: { label: "Seção", description: "Um grupo com título e borda" },
  carousel: {
    label: "Carrossel",
    description: "Alterna entre componentes ou grupos",
  },
  text: { label: "Texto", description: "Título, rótulo ou texto livre" },
  tabs: {
    label: "Abas internas",
    description: "Alterna entre grupos com uma barra de abas",
  },
  collection: {
    label: "Lista editável",
    description: "Registros com campos, busca e detalhes",
  },
  input: {
    label: "Campo de texto",
    description: "Texto editável durante o jogo",
  },
  number: { label: "Número", description: "Um valor editável na ficha" },
  toggle: { label: "Marcador", description: "Uma escolha ligada ou desligada" },
  stats: {
    label: "Valor calculado",
    description: "Um resultado definido por fórmula",
  },
  resource: { label: "Recurso", description: "Um valor atual, máximo e barra" },
  button: {
    label: "Botão",
    description: "Ações sobre valores, recursos e dados",
  },
} as const;
export type ComponentKind = keyof typeof COMPONENTS;

export function wrapChildrenInRow(
  d: PackageDefinition,
  parentId: string,
  childIds: string[],
) {
  const parent = flattenSheetBlocks(d.sheet?.blocks ?? []).find(
    (b) => b.id === parentId,
  );
  if (parent?.type !== "container")
    throw new Error("Selecione o grupo que contém os componentes.");
  const selected = new Set(childIds);
  const children = parent.children.filter((b) => selected.has(b.id));
  if (children.length < 2 || children.length !== selected.size)
    throw new Error("Escolha pelo menos dois componentes deste grupo.");
  const row: SheetBlock = {
    id: newRuleId(),
    type: "container",
    layout: "group",
    flow: "row",
    title: "Linha",
    width: "full",
    children,
  };
  const first = children[0].id;
  const next = {
    ...d,
    sheet: {
      ...d.sheet!,
      blocks: mapSheetBlocks(d.sheet!.blocks, (b) =>
        b.id === parentId
          ? {
              ...parent,
              children: parent.children.flatMap((child) =>
                child.id === first
                  ? [row]
                  : selected.has(child.id)
                    ? []
                    : [child],
              ),
            }
          : b,
      ),
    },
  };
  parseRuleSheet(next.sheet);
  return next;
}

function newFieldId(d: PackageDefinition, label: string) {
  let base =
    label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60) || "valor";
  if (/^[0-9]/.test(base)) base = `valor_${base}`;
  let id = base,
    suffix = 2;
  while (d.fields.some((f) => f.id === id)) id = `${base}_${suffix++}`;
  return id;
}

/** A displayed number and its backing value are created together, without an input component. */
export function bindNewTextValue(
  definition: PackageDefinition,
  blockId: string,
) {
  const block = flattenSheetBlocks(definition.sheet?.blocks ?? []).find(
    (b) => b.id === blockId,
  );
  if (block?.type !== "text")
    throw new Error("Selecione um componente de texto.");
  if (definition.fields.length >= 200)
    throw new Error("Limite de valores atingido.");
  const id = newFieldId(definition, block.title);
  return {
    ...definition,
    fields: [
      ...definition.fields,
      {
        id,
        name: block.title,
        type: "number" as const,
        initial: 0,
        formula: "",
        section: "Ficha",
      },
    ],
    sheet: {
      ...definition.sheet!,
      blocks: mapSheetBlocks(definition.sheet!.blocks, (b) =>
        b.id === blockId ? { ...block, fieldId: id } : b,
      ),
    },
  };
}

export function addButtonMenuInput(
  definition: PackageDefinition,
  blockId: string,
  type: SheetMenuInput["type"],
) {
  const block = flattenSheetBlocks(definition.sheet?.blocks ?? []).find(
    (b) => b.id === blockId,
  );
  if (block?.type !== "button" || !block.menu)
    throw new Error("Abra o menu deste botão primeiro.");
  if (definition.fields.length >= 200 || block.menu.inputs.length >= 10)
    throw new Error("Limite de campos do menu atingido.");
  const label = type === "number" ? "Quantidade" : "Tipo";
  const id = newFieldId(definition, `${block.title} ${label}`);
  const input: SheetMenuInput = {
    id: newRuleId(),
    fieldId: id,
    label,
    type,
    ...(type === "select"
      ? {
          options: [
            { label: "Opção 1", value: 0 },
            { label: "Opção 2", value: 1 },
          ],
        }
      : { min: 0, max: 100000 }),
  };
  return {
    ...definition,
    fields: [
      ...definition.fields,
      {
        id,
        name: `${block.title}: ${label}`,
        type: "number" as const,
        initial: type === "number" ? 1 : 0,
        formula: "",
        section: "Entradas dos botões",
      },
    ],
    sheet: {
      ...definition.sheet!,
      blocks: mapSheetBlocks(definition.sheet!.blocks, (b) =>
        b.id === blockId
          ? {
              ...block,
              menu: { ...block.menu!, inputs: [...block.menu!.inputs, input] },
            }
          : b,
      ),
    },
  };
}

/** Structural components have no mechanics. Value components create their own data. */
export function addCanvasComponent(
  definition: PackageDefinition,
  kind: ComponentKind,
  parentId?: string,
  pageId?: string,
) {
  if (kind === "collection")
    return addCollectionPreset(definition, "generic", parentId, pageId);
  const d = structuredClone(definition);
  const id = newRuleId();
  const prefix = `c_${id.replaceAll("-", "_")}`;
  const label = COMPONENTS[kind].label;
  const base = {
    id,
    title: label,
    width: parentId ? ("half" as const) : ("third" as const),
    columns: 1 as const,
  };
  function field(
    type: RuleField["type"],
    initial: RuleField["initial"],
    formula = "",
  ) {
    const id = `${prefix}_value`;
    d.fields.push({ id, name: label, type, initial, formula, section: label });
    return id;
  }
  let block: SheetBlock;
  if (
    kind === "row" ||
    kind === "group" ||
    kind === "section" ||
    kind === "carousel" ||
    kind === "tabs"
  )
    block = {
      ...base,
      width: "full",
      type: "container",
      layout: kind === "row" ? "group" : kind,
      ...(kind === "row" ? { flow: "row" as const } : {}),
      children: [],
      columns: 2,
    };
  else if (kind === "text")
    block = { ...base, type: "text", text: "Novo texto", textStyle: "body" };
  else if (kind === "resource") {
    const resourceId = `${prefix}_resource`;
    d.resources.push({
      id: resourceId,
      name: "Recurso",
      maximum: 10,
      recovery: "none",
      resize: "preserveSpent",
    });
    block = { ...base, type: "resource", resourceId, display: "both" };
  } else if (kind === "button")
    block = { ...base, type: "button", effects: [], variant: "primary" };
  else if (kind === "stats")
    block = {
      ...base,
      type: "stats",
      items: [{ id: newRuleId(), label, fieldId: field("formula", 0, "0") }],
    };
  else
    block = {
      ...base,
      type: "fields",
      items: [
        {
          id: newRuleId(),
          label,
          fieldId: field(
            kind === "input"
              ? "text"
              : kind === "toggle"
                ? "boolean"
                : "number",
            kind === "input" ? "" : kind === "toggle" ? false : 0,
          ),
        },
      ],
    };
  d.sheet = {
    ...(d.sheet ?? { version: 1 }),
    blocks: insertSheetBlock(d.sheet?.blocks ?? [], block, parentId),
  };
  if (
    d.sheet.blocks.length > 50 ||
    flattenSheetBlocks(d.sheet.blocks).length > 200 ||
    d.fields.length > 200 ||
    d.rolls.length > 200 ||
    d.resources.length > 200
  )
    throw new Error(
      "Este pacote atingiu o limite de componentes ou regras do protótipo.",
    );
  parseRuleSheet(d.sheet);
  if (!parentId && pageId) block.pageId = pageId;
  return { definition: d, blockId: id };
}

/** All mechanics used by the selected component, including transitive formula dependencies. */
export function componentSources(d: PackageDefinition, block: SheetBlock) {
  const fields = new Set<string>(),
    rolls = new Set<string>(),
    resources = new Set<string>();
  const expressions: string[] = [];
  function visit(value: unknown, key = "") {
    if (typeof value === "string") {
      if (/fieldId$/i.test(key)) fields.add(value);
      if (/rollId$/i.test(key)) rolls.add(value);
      if (key === "resourceId") resources.add(value);
      if (["value", "minimum", "maximum"].includes(key))
        expressions.push(value);
    } else if (Array.isArray(value))
      value.forEach((v) =>
        key === "resourceIds" && typeof v === "string"
          ? resources.add(v)
          : visit(v),
      );
    else if (value && typeof value === "object") {
      const node = value as Record<string, unknown>;
      Object.entries(node).forEach(([k, v]) => {
        if (
          node.type === "resource" &&
          node.currentFieldId !== undefined &&
          k === "resourceId"
        )
          return;
        visit(v, k);
      });
    }
  }
  visit(block);
  const scan = (expression: string) => {
    for (const match of expression.matchAll(
      /\bfield\.([A-Za-z_][A-Za-z0-9_]*)/g,
    ))
      fields.add(match[1]);
    for (const match of expression.matchAll(
      /\bresource\.([A-Za-z_][A-Za-z0-9_]*)/g,
    ))
      resources.add(match[1]);
  };
  const directRolls = d.rolls.filter((r) => rolls.has(r.id));
  expressions.forEach(scan);
  directRolls.forEach((r: RuleRoll) => {
    scan(r.count);
    scan(r.modifier);
  });
  let count = -1;
  while (count !== fields.size + resources.size) {
    count = fields.size + resources.size;
    d.fields
      .filter((f) => fields.has(f.id) && f.type === "formula")
      .forEach((f) => scan(f.formula));
    d.resources
      .filter((r) => resources.has(r.id))
      .forEach((r) => scan(r.maximumFormula ?? ""));
  }
  return {
    fields: d.fields.filter((f) => fields.has(f.id)),
    rolls: directRolls,
    resources: d.resources.filter((r) => resources.has(r.id)),
  };
}
