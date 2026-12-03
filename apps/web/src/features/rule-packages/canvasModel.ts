import {
  newRuleId,
  type PackageDefinition,
  type RuleField,
  type RuleRoll,
  type SheetBlock,
} from "./model.ts";

export const COMPONENTS = {
  text: { label: "Texto", description: "Nome, história e anotações" },
  number: { label: "Número", description: "Um valor editável na ficha" },
  toggle: { label: "Marcador", description: "Uma escolha ligada ou desligada" },
  stats: {
    label: "Valor calculado",
    description: "Um resultado definido por fórmula",
  },
  attributes: { label: "Atributo", description: "Valor, modificador e teste" },
  checks: { label: "Teste", description: "Bônus e rolagem de dados" },
  vital: { label: "Vida e cura", description: "Barra, dano e recuperação" },
  resources: { label: "Contador", description: "Cargas, pontos ou usos" },
  attacks: { label: "Ataque", description: "Rolagens de acerto e dano" },
} as const;
export type ComponentKind = keyof typeof COMPONENTS;

/** Adding a visual component also creates valid, independent mechanics in one mutation. */
export function addCanvasComponent(
  definition: PackageDefinition,
  kind: ComponentKind,
) {
  const d = structuredClone(definition);
  const id = newRuleId();
  const prefix = `c_${id.replaceAll("-", "_")}`;
  const label = COMPONENTS[kind].label;
  const base = {
    id,
    title: label,
    width: "third" as const,
    columns: 1 as const,
  };
  function field(
    suffix: string,
    name: string,
    type: RuleField["type"],
    initial: RuleField["initial"],
    formula = "",
  ) {
    const id = `${prefix}_${suffix}`;
    d.fields.push({ id, name, type, initial, formula, section: label });
    return id;
  }
  function roll(
    suffix: string,
    name: string,
    modifier = "0",
    sides = 20,
    resultKind: "check" | "value" = "check",
  ) {
    const id = `${prefix}_${suffix}`;
    d.rolls.push({
      id,
      name,
      count: "1",
      sides,
      modifier,
      mode: "sum",
      target: 5,
      difficulty: 10,
      resultKind,
    });
    return id;
  }
  function resource(maximum: number) {
    const id = `${prefix}_resource`;
    d.resources.push({
      id,
      name: label,
      maximum,
      recovery: "none",
      resize: "preserveSpent",
    });
    return id;
  }
  let block: SheetBlock;
  if (kind === "text" || kind === "number" || kind === "toggle") {
    block = {
      ...base,
      type: "fields",
      items: [
        {
          id: newRuleId(),
          label,
          fieldId: field(
            "value",
            label,
            kind === "text" ? "text" : kind === "toggle" ? "boolean" : "number",
            kind === "text" ? "" : kind === "toggle" ? false : 0,
          ),
        },
      ],
    };
  } else if (kind === "stats") {
    block = {
      ...base,
      type: "stats",
      items: [
        {
          id: newRuleId(),
          label,
          fieldId: field("value", label, "formula", 0, "0"),
        },
      ],
    };
  } else if (kind === "attributes") {
    const scoreFieldId = field("score", "Valor do atributo", "number", 10);
    const modifierFieldId = field(
      "bonus",
      "Modificador",
      "formula",
      0,
      `field.${scoreFieldId}`,
    );
    block = {
      ...base,
      type: "attributes",
      items: [
        {
          id: newRuleId(),
          label,
          shortLabel: "ATR",
          scoreFieldId,
          modifierFieldId,
          rollId: roll("test", "Teste de atributo", `field.${modifierFieldId}`),
        },
      ],
    };
  } else if (kind === "checks") {
    const valueFieldId = field("bonus", "Bônus do teste", "number", 0);
    block = {
      ...base,
      type: "checks",
      items: [
        {
          id: newRuleId(),
          label,
          valueFieldId,
          rollId: roll("test", "Teste", `field.${valueFieldId}`),
        },
      ],
    };
  } else if (kind === "vital") {
    block = {
      ...base,
      type: "vital",
      resourceId: resource(10),
      temporaryFieldId: field("temporary", "Pontos temporários", "number", 0),
      absorbTemporary: true,
    };
  } else if (kind === "resources") {
    block = { ...base, type: "resources", resourceIds: [resource(3)] };
  } else {
    const bonus = field("bonus", "Bônus de ataque", "number", 0);
    block = {
      ...base,
      type: "attacks",
      items: [
        {
          id: newRuleId(),
          name: "Ataque",
          attackRollId: roll("attack", "Acerto", `field.${bonus}`),
          damageRollId: roll("damage", "Dano", "0", 6, "value"),
        },
      ],
    };
  }
  d.sheet = {
    ...(d.sheet ?? { version: 1 }),
    blocks: [...(d.sheet?.blocks ?? []), block],
  };
  if (
    d.sheet.blocks.length > 50 ||
    d.fields.length > 200 ||
    d.rolls.length > 200 ||
    d.resources.length > 200
  )
    throw new Error(
      "Este pacote atingiu o limite de componentes ou regras do protótipo. Reutilize uma regra existente nas opções avançadas.",
    );
  return { definition: d, blockId: id };
}

/** All mechanics used by the selected component, including transitive formula dependencies. */
export function componentSources(d: PackageDefinition, block: SheetBlock) {
  const fields = new Set<string>(),
    rolls = new Set<string>(),
    resources = new Set<string>();
  function visit(value: unknown, key = "") {
    if (typeof value === "string") {
      if (/fieldId$/i.test(key)) fields.add(value);
      if (/rollId$/i.test(key)) rolls.add(value);
      if (key === "resourceId") resources.add(value);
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
