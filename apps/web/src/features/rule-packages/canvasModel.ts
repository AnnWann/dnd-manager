import {
  newRuleId,
  type PackageDefinition,
  type RuleField,
  type RuleRoll,
  type SheetBlock,
} from "./model.ts";
import { flattenSheetBlocks, insertSheetBlock } from "./sheetTree.ts";
import { parseRuleSheet } from "./sheetValidation.ts";
import { addCollectionPreset } from "./collectionPresets.ts";

export const COMPONENTS = {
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
    kind === "group" ||
    kind === "section" ||
    kind === "carousel" ||
    kind === "tabs"
  )
    block = {
      ...base,
      width: "full",
      type: "container",
      layout: kind,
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
      if (key === "value") expressions.push(value);
    } else if (Array.isArray(value))
      value.forEach((v) =>
        key === "resourceIds" && typeof v === "string"
          ? resources.add(v)
          : visit(v),
      );
    else if (value && typeof value === "object")
      Object.entries(value).forEach(([k, v]) => visit(v, k));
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
