import type { PackageDefinition, RuleSheet, SheetBlock } from "./model.ts";
import { flattenSheetBlocks } from "./sheetTree.ts";
import { validateCollectionBinding } from "./collections.ts";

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
    !optionalText(value.summaryFieldId) ||
    !optionalText(value.portraitFieldId) ||
    !Array.isArray(value.blocks) ||
    value.blocks.length > 50
  )
    return fail();
  if (value.pages !== undefined) {
    if (!Array.isArray(value.pages) || value.pages.length > 30) fail();
    const ids = new Set();
    for (const page of value.pages as unknown[]) {
      if (
        !object(page) ||
        !text(page.id) ||
        !page.id ||
        ids.has(page.id) ||
        !text(page.label) ||
        !String(page.label).trim() ||
        (page.icon !== undefined &&
          ![
            "sheet",
            "abilities",
            "spells",
            "equipment",
            "inventory",
            "profile",
            "nature",
            "checks",
            "settings",
          ].includes(String(page.icon)))
      )
        fail();
      ids.add((page as Record<string, unknown>).id);
    }
  }
  const pending = value.blocks.map((b) => ({ node: b as unknown, depth: 1 }));
  let total = 0;
  while (pending.length) {
    const { node, depth } = pending.shift()!;
    if (++total > 200 || depth > 8) fail();
    if (!object(node)) fail();
    const b = node as Record<string, unknown>;
    if (
      !object(b) ||
      !text(b.id) ||
      !text(b.title) ||
      !["full", "half", "third", "twoThirds"].includes(String(b.width)) ||
      !optionalText(b.tab) ||
      !optionalText(b.pageId) ||
      (b.chrome !== undefined &&
        !["card", "plain"].includes(String(b.chrome))) ||
      (b.span !== undefined &&
        (!Number.isInteger(b.span) ||
          Number(b.span) < 1 ||
          Number(b.span) > 12)) ||
      (b.minHeight !== undefined &&
        (!Number.isInteger(b.minHeight) ||
          Number(b.minHeight) < 24 ||
          Number(b.minHeight) > 2000)) ||
      (b.columns !== undefined &&
        ![1, 2, 3, 4, 6].includes(Number(b.columns))) ||
      (b.columns !== undefined && typeof b.columns !== "number") ||
      (b.tone !== undefined &&
        !["default", "accent", "muted"].includes(String(b.tone)))
    )
      fail();
    if (b.type === "container") {
      if (
        !["group", "section", "carousel", "tabs"].includes(String(b.layout)) ||
        (b.flow !== undefined && !["grid", "row"].includes(String(b.flow))) ||
        !Array.isArray(b.children) ||
        b.children.length > 200
      )
        fail();
      pending.push(
        ...(b.children as unknown[]).map((node) => ({
          node,
          depth: depth + 1,
        })),
      );
    } else if (b.type === "collection") {
      if (
        b.rowStyle !== undefined &&
        !["compact", "divided"].includes(String(b.rowStyle))
      )
        fail();
      if (
        !text(b.collectionId) ||
        !text(b.titleKey) ||
        !["cards", "inventory", "table"].includes(String(b.view)) ||
        [
          "detailKey",
          "categoryKey",
          "quantityKey",
          "weightKey",
          "toggleKey",
          "toggleLabel",
          "actionKey",
        ].some((key) => !optionalText(b[key]))
      )
        fail();
      if (
        b.filter !== undefined &&
        (!object(b.filter) ||
          !text(b.filter.key) ||
          !["string", "number", "boolean"].includes(typeof b.filter.value))
      )
        fail();
    } else if (b.type === "text") {
      if (
        !text(b.text) ||
        !optionalText(b.fieldId) ||
        !optionalText(b.prefix) ||
        !optionalText(b.suffix) ||
        (b.textStyle !== undefined &&
          !["body", "heading", "label"].includes(String(b.textStyle)))
      )
        fail();
    } else if (b.type === "resource") {
      if (
        !text(b.resourceId) ||
        !optionalText(b.currentFieldId) ||
        !optionalText(b.maximumFieldId) ||
        !["number", "bar", "both", "summary"].includes(String(b.display))
      )
        fail();
    } else if (b.type === "button") {
      if (b.menu !== undefined) {
        if (
          !object(b.menu) ||
          !text(b.menu.title) ||
          !text(b.menu.submitLabel) ||
          !Array.isArray(b.menu.inputs) ||
          b.menu.inputs.length > 10 ||
          b.prompt !== undefined
        )
          fail();
        const ids = new Set(),
          fields = new Set();
        for (const input of (b.menu as Record<string, unknown>)
          .inputs as unknown[]) {
          if (
            !object(input) ||
            !text(input.id) ||
            !input.id ||
            ids.has(input.id) ||
            !text(input.fieldId) ||
            fields.has(input.fieldId) ||
            !text(input.label) ||
            !["number", "select"].includes(String(input.type))
          )
            fail();
          const item = input as Record<string, unknown>;
          ids.add(item.id);
          fields.add(item.fieldId);
          for (const key of ["min", "max"])
            if (
              item[key] !== undefined &&
              (typeof item[key] !== "number" || !Number.isFinite(item[key]))
            )
              fail();
          if (
            item.min !== undefined &&
            item.max !== undefined &&
            Number(item.min) > Number(item.max)
          )
            fail();
          if (item.options !== undefined) {
            if (!Array.isArray(item.options) || item.options.length > 50)
              fail();
            const values = new Set();
            for (const option of item.options as unknown[]) {
              if (
                !object(option) ||
                !text(option.label) ||
                typeof option.value !== "number" ||
                !Number.isFinite(option.value) ||
                values.has(option.value)
              )
                fail();
              values.add((option as Record<string, unknown>).value);
            }
          }
        }
      }
      if (b.prompt !== undefined) {
        if (
          !object(b.prompt) ||
          !text(b.prompt.fieldId) ||
          !text(b.prompt.label) ||
          (b.prompt.min !== undefined &&
            (typeof b.prompt.min !== "number" ||
              !Number.isFinite(b.prompt.min))) ||
          (b.prompt.max !== undefined &&
            (typeof b.prompt.max !== "number" ||
              !Number.isFinite(b.prompt.max)))
        )
          fail();
      }
      if (
        !Array.isArray(b.effects) ||
        b.effects.length > 20 ||
        (b.variant !== undefined &&
          !["primary", "secondary", "ghost"].includes(String(b.variant)))
      )
        fail();
      for (const effect of b.effects as unknown[]) {
        if (!object(effect)) fail();
        const e = effect as Record<string, unknown>;
        if (!optionalText(e.minimum) || !optionalText(e.maximum)) fail();
        if (
          e.when !== undefined &&
          (!object(e.when) ||
            !text(e.when.fieldId) ||
            typeof e.when.equals !== "number" ||
            !Number.isFinite(e.when.equals))
        )
          fail();
        if (e.type === "roll") {
          if (!text(e.rollId)) fail();
        } else if (e.type === "field" || e.type === "resource") {
          if (
            !text(e.type === "field" ? e.fieldId : e.resourceId) ||
            !text(e.value) ||
            !["add", "subtract", "set", "atLeast"].includes(String(e.operation))
          )
            fail();
        } else fail();
      }
    } else if (b.type === "vital") {
      if (
        !text(b.resourceId) ||
        !optionalText(b.temporaryFieldId) ||
        (b.absorbTemporary !== undefined &&
          typeof b.absorbTemporary !== "boolean")
      )
        fail();
    } else if (b.type === "resources") {
      if (b.hideEmpty !== undefined && typeof b.hideEmpty !== "boolean") fail();
      if (
        !Array.isArray(b.resourceIds) ||
        b.resourceIds.length > 200 ||
        !b.resourceIds.every(text)
      )
        fail();
    } else {
      if (
        b.type === "fields" &&
        b.multiline !== undefined &&
        typeof b.multiline !== "boolean"
      )
        fail();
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
  field(definition.sheet.summaryFieldId);
  field(definition.sheet.portraitFieldId);
  for (const block of flattenSheetBlocks(definition.sheet.blocks)) {
    if (!block.id || ids.has(block.id))
      issues.push("Ficha: identificador de bloco vazio ou repetido.");
    ids.add(block.id);
    if (
      block.pageId &&
      !definition.sheet.pages?.some((p) => p.id === block.pageId)
    )
      issues.push(`${block.title}: aba não encontrada.`);
    if (block.type === "collection") {
      issues.push(...validateCollectionBinding(block, definition));
      continue;
    }
    if (block.type === "container") continue;
    if (block.type === "text") {
      field(block.fieldId);
      continue;
    }
    if (block.type === "resource") {
      if (
        block.currentFieldId !== undefined ||
        block.maximumFieldId !== undefined
      ) {
        field(block.currentFieldId, false, true);
        field(block.maximumFieldId, false, true);
        if (!block.currentFieldId || !block.maximumFieldId)
          issues.push(`${block.title}: vincule os valores atual e máximo.`);
      } else resource(block.resourceId);
      continue;
    }
    if (block.type === "button") {
      for (const input of block.menu?.inputs ?? []) {
        field(input.fieldId, true, true);
        if (!input.fieldId || !input.label.trim())
          issues.push(`${block.title}: configure o campo e o rótulo do menu.`);
        if (input.type === "select" && !input.options?.length)
          issues.push(
            `${block.title}: adicione opções à lista ${input.label}.`,
          );
      }
      if (block.prompt) {
        field(block.prompt.fieldId, true, true);
        if (!block.prompt.fieldId)
          issues.push(`${block.title}: configure o campo da quantidade.`);
      }
      for (const e of block.effects) {
        if (e.when) {
          field(e.when.fieldId, true, true);
          if (!e.when.fieldId)
            issues.push(`${block.title}: escolha o valor da condição.`);
        }
        if (e.type === "roll") roll(e.rollId);
        else if (e.type === "resource") resource(e.resourceId);
        else field(e.fieldId, true, true);
        if (
          !(e.type === "roll"
            ? e.rollId
            : e.type === "resource"
              ? e.resourceId
              : e.fieldId)
        )
          issues.push(`Ficha: configure o destino do botão ${block.title}.`);
      }
      continue;
    }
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
