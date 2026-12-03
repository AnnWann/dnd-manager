import type { PackageDefinition, RuleSheet, SheetBlock } from "./model.ts";

/** Structural validation for untrusted JSON. Semantic references are checked separately. */
export function parseRuleSheet(value: unknown): RuleSheet {
  const fail = (): never => {
    throw new Error("Composição de ficha inválida ou não suportada.");
  };
  const object = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object" && !Array.isArray(v);
  const text = (v: unknown) => typeof v === "string" && v.length <= 20000;
  const optionalText = (v: unknown) => v === undefined || text(v);
  if (
    !object(value) ||
    value.version !== 1 ||
    !optionalText(value.nameFieldId) ||
    !Array.isArray(value.blocks) ||
    value.blocks.length > 50
  )
    return fail();
  for (const b of value.blocks) {
    if (
      !object(b) ||
      !text(b.id) ||
      !text(b.title) ||
      !["full", "half", "third", "twoThirds"].includes(String(b.width)) ||
      !optionalText(b.tab) ||
      (b.columns !== undefined &&
        ![1, 2, 3, 4, 6].includes(Number(b.columns))) ||
      (b.columns !== undefined && typeof b.columns !== "number") ||
      (b.tone !== undefined &&
        !["default", "accent", "muted"].includes(String(b.tone)))
    )
      fail();
    if (b.type === "vital") {
      if (
        !text(b.resourceId) ||
        !optionalText(b.temporaryFieldId) ||
        (b.absorbTemporary !== undefined &&
          typeof b.absorbTemporary !== "boolean")
      )
        fail();
    } else if (b.type === "resources") {
      if (
        !Array.isArray(b.resourceIds) ||
        b.resourceIds.length > 200 ||
        !b.resourceIds.every(text)
      )
        fail();
    } else {
      if (
        !["fields", "attributes", "checks", "stats", "attacks"].includes(
          String(b.type),
        ) ||
        !Array.isArray(b.items) ||
        b.items.length > 200
      )
        fail();
      for (const rawItem of b.items as unknown[]) {
        if (!object(rawItem)) fail();
        const item = rawItem as Record<string, unknown>;
        if (!text(item.id)) fail();
        const required =
          b.type === "attributes"
            ? [
                "label",
                "shortLabel",
                "scoreFieldId",
                "modifierFieldId",
                "rollId",
              ]
            : b.type === "checks"
              ? ["label", "valueFieldId", "rollId"]
              : b.type === "stats" || b.type === "fields"
                ? ["label", "fieldId"]
                : ["name", "attackRollId", "damageRollId"];
        for (const key of required) if (!text(item[key])) fail();
        for (const key of [
          "saveFieldId",
          "saveRollId",
          "saveProficiencyFieldId",
          "nameFieldId",
          "criticalRollId",
          "description",
          "suffix",
        ])
          if (!optionalText(item[key])) fail();
        if (
          b.type === "stats" &&
          (!optionalText(item.rollId) ||
            (item.signed !== undefined && typeof item.signed !== "boolean"))
        )
          fail();
        if (
          b.type === "attacks" &&
          item.hands !== undefined &&
          item.hands !== 1 &&
          item.hands !== 2
        )
          fail();
        if (item.training !== undefined) {
          if (
            !object(item.training) ||
            !text(item.training.fieldId) ||
            !Array.isArray(item.training.steps) ||
            item.training.steps.length < 1 ||
            item.training.steps.length > 10
          )
            fail();
          for (const step of (item.training as Record<string, unknown>)
            .steps as unknown[]) {
            if (
              !object(step) ||
              !text(step.label) ||
              !(
                typeof step.value === "boolean" ||
                (typeof step.value === "number" && Number.isFinite(step.value))
              )
            )
              fail();
          }
        }
      }
    }
  }
  return structuredClone(value) as unknown as RuleSheet;
}

export function validateSheetBindings(definition: PackageDefinition): string[] {
  if (!definition.sheet) return [];
  const issues: string[] = [];
  const field = (id?: string, editable = false, numeric = false) => {
    if (!id) return;
    const found = definition.fields.find((f) => f.id === id);
    if (!found) issues.push(`Ficha: campo ${id} não encontrado.`);
    else if (editable && found.type === "formula")
      issues.push(`Ficha: ${id} precisa ser editável.`);
    else if (numeric && found.type !== "number" && found.type !== "formula")
      issues.push(`Ficha: ${id} precisa ser numérico.`);
  };
  const roll = (id?: string) => {
    if (id && !definition.rolls.some((r) => r.id === id))
      issues.push(`Ficha: rolagem ${id} não encontrada.`);
  };
  const resource = (id: string) => {
    if (!definition.resources.some((r) => r.id === id))
      issues.push(`Ficha: recurso ${id} não encontrado.`);
  };
  const ids = new Set<string>();
  field(definition.sheet.nameFieldId);
  for (const block of definition.sheet.blocks) {
    if (!block.id || ids.has(block.id))
      issues.push("Ficha: identificador de bloco vazio ou repetido.");
    ids.add(block.id);
    if (block.type === "vital") {
      resource(block.resourceId);
      field(block.temporaryFieldId, true, true);
    } else if (block.type === "resources") block.resourceIds.forEach(resource);
    else {
      const itemIds = new Set<string>();
      for (const item of block.items) {
        if (!item.id || itemIds.has(item.id))
          issues.push(`Ficha: item repetido em ${block.title}.`);
        itemIds.add(item.id);
      }
      for (const item of block.items) {
        const keys =
          block.type === "attributes"
            ? ["scoreFieldId", "modifierFieldId", "rollId"]
            : block.type === "checks"
              ? ["valueFieldId", "rollId"]
              : block.type === "stats" || block.type === "fields"
                ? ["fieldId"]
                : ["attackRollId", "damageRollId"];
        if (
          keys.some((key) => !(item as unknown as Record<string, unknown>)[key])
        )
          issues.push(`Ficha: configure as fontes de ${block.title}.`);
      }
      if (block.type === "attributes")
        block.items.forEach((i) => {
          field(i.scoreFieldId, false, true);
          field(i.modifierFieldId, false, true);
          field(i.saveFieldId, false, true);
          field(i.saveProficiencyFieldId);
          roll(i.rollId);
          roll(i.saveRollId);
        });
      if (block.type === "checks")
        block.items.forEach((i) => {
          field(i.valueFieldId, false, true);
          roll(i.rollId);
          field(i.training?.fieldId, true);
          if (i.training) {
            const f = definition.fields.find(
              (f) => f.id === i.training?.fieldId,
            );
            if (
              f &&
              i.training.steps.some(
                (step) =>
                  typeof step.value !==
                  (f.type === "boolean" ? "boolean" : "number"),
              )
            )
              issues.push(
                `Ficha: etapas de treinamento incompatíveis com ${i.training.fieldId}.`,
              );
          }
        });
      if (block.type === "fields") block.items.forEach((i) => field(i.fieldId));
      if (block.type === "stats")
        block.items.forEach((i) => {
          field(i.fieldId);
          roll(i.rollId);
        });
      if (block.type === "attacks")
        block.items.forEach((i) => {
          field(i.nameFieldId);
          roll(i.attackRollId);
          roll(i.damageRollId);
          roll(i.criticalRollId);
        });
    }
  }
  return issues;
}
