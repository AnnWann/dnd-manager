import { evaluateCustomFormula } from "../../lib/customSystems/CustomFormulaEngine.ts";
import type {
  CustomSystemDefinition,
  CharacterCustomSystemState,
} from "../../models/customSystems/CustomSystemDefinition";
import type {
  PackageDefinition,
  RuleAction,
  RuleRoll,
  SheetButtonEffect,
  RuleCollectionItem,
  SheetBlock,
  SheetButtonValues,
} from "./model.ts";
import { validateSheetBindings } from "./sheetValidation.ts";
import { flattenSheetBlocks } from "./sheetTree.ts";
import { parseCollections } from "./collections.ts";

export type TestState = {
  fields: Record<string, string | number | boolean>;
  resources: Record<string, number>;
  maximums?: Record<string, number>;
  collections?: Record<string, RuleCollectionItem[]>;
};
export type RollResult = {
  dice: number[];
  modifier: number;
  total: number;
  success: boolean;
};

export function initialTestState(definition: PackageDefinition): TestState {
  const state: TestState = {
    fields: Object.fromEntries(
      definition.fields
        .filter((f) => f.type !== "formula")
        .map((f) => [f.id, f.initial]),
    ),
    resources: Object.fromEntries(
      definition.resources.map((r) => [r.id, r.maximum]),
    ),
  };
  state.maximums = Object.fromEntries(
    definition.resources.map((r) => [
      r.id,
      getResourceMaximum(r.id, definition, state),
    ]),
  );
  state.resources = { ...state.maximums };
  if (definition.collections?.length)
    state.collections = Object.fromEntries(
      definition.collections.map((c) => [c.id, structuredClone(c.initial)]),
    );
  return state;
}

export function getResourceMaximum(
  id: string,
  definition: PackageDefinition,
  state: TestState,
): number {
  const resource = definition.resources.find((r) => r.id === id);
  if (!resource) throw new Error(`Recurso desconhecido: ${id}.`);
  const maximum = resource.maximumFormula?.trim()
    ? evaluateRuleFormula(resource.maximumFormula, definition, state)
    : resource.maximum;
  if (!Number.isFinite(maximum) || maximum < 0)
    throw new Error(`Máximo inválido: ${resource.name}.`);
  return maximum;
}

/** Resize resources explicitly; preserving spent amounts avoids healing on rerenders. */
export function setTestField(
  id: string,
  value: string | number | boolean,
  definition: PackageDefinition,
  state: TestState,
): TestState {
  const field = definition.fields.find((f) => f.id === id);
  if (!field || field.type === "formula")
    throw new Error("Este campo não pode ser editado.");
  if (
    field.type === "number"
      ? typeof value !== "number" || !Number.isFinite(value)
      : typeof value !== (field.type === "boolean" ? "boolean" : "string")
  )
    throw new Error("Valor incompatível com o tipo do campo.");
  const next = structuredClone(state);
  next.fields[id] = value;
  next.maximums = {};
  for (const resource of definition.resources) {
    const previousMaximum =
      state.maximums?.[resource.id] ??
      getResourceMaximum(resource.id, definition, state);
    const maximum = getResourceMaximum(resource.id, definition, next);
    const current = state.resources[resource.id] ?? previousMaximum;
    next.maximums[resource.id] = maximum;
    next.resources[resource.id] = Math.max(
      0,
      Math.min(
        maximum,
        resource.resize === "preserveSpent"
          ? maximum - Math.max(0, previousMaximum - current)
          : current,
      ),
    );
  }
  return next;
}

export function adjustVitalResource(
  resourceId: string,
  amount: number,
  operation: "heal" | "damage",
  definition: PackageDefinition,
  state: TestState,
  temporaryFieldId?: string,
  absorbTemporary = false,
): TestState {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100000)
    throw new Error("Informe um inteiro entre 1 e 100000.");
  const maximum = getResourceMaximum(resourceId, definition, state);
  const next = structuredClone(state);
  const current = Math.max(
    0,
    Math.min(maximum, state.resources[resourceId] ?? maximum),
  );
  let applied = amount;
  if (operation === "damage" && absorbTemporary && temporaryFieldId) {
    const temporary = Math.max(0, Number(state.fields[temporaryFieldId]) || 0);
    applied = Math.max(0, amount - temporary);
    next.fields[temporaryFieldId] = Math.max(0, temporary - amount);
  }
  next.resources[resourceId] =
    operation === "heal"
      ? Math.min(maximum, current + applied)
      : Math.max(0, current - applied);
  return next;
}

/** Declarative button effects commit together; a failing later step cannot spend a resource. */
export function executeSheetButton(
  effects: SheetButtonEffect[],
  definition: PackageDefinition,
  state: TestState,
  physicalResults?: number[],
) {
  let next = structuredClone(state);
  const rolls: {
    name: string;
    result: RollResult;
    resultKind?: "check" | "value";
  }[] = [];
  let diceUsed = 0;
  for (const e of effects) {
    if (
      e.when &&
      evaluateRuleFormula(`field.${e.when.fieldId}`, definition, next) !==
        e.when.equals
    )
      continue;
    if (e.type === "roll") {
      const roll = definition.rolls.find((r) => r.id === e.rollId);
      if (!roll) throw new Error("Escolha a rolagem do botão.");
      const count = evaluateRuleFormula(roll.count, definition, next);
      rolls.push({
        name: roll.name,
        result: rollRule(
          roll,
          definition,
          next,
          physicalResults?.slice(diceUsed, diceUsed + count),
        ),
        resultKind: roll.resultKind,
      });
      diceUsed += count;
      continue;
    }
    const amount = evaluateRuleFormula(e.value, definition, next);
    const current =
      e.type === "resource"
        ? (next.resources[e.resourceId] ?? 0)
        : Number(next.fields[e.fieldId] ?? 0);
    let value =
      e.operation === "set"
        ? amount
        : e.operation === "atLeast"
          ? Math.max(current, amount)
          : e.operation === "add"
            ? current + amount
            : current - amount;
    const minimum = e.minimum?.trim()
      ? evaluateRuleFormula(e.minimum, definition, next)
      : -Infinity;
    const maximum = e.maximum?.trim()
      ? evaluateRuleFormula(e.maximum, definition, next)
      : Infinity;
    if (minimum > maximum)
      throw new Error("O limite mínimo da ação é maior que o máximo.");
    value = Math.max(minimum, Math.min(maximum, value));
    if (!Number.isFinite(value))
      throw new Error("O botão calculou um valor inválido.");
    if (e.type === "resource") {
      const maximum = getResourceMaximum(e.resourceId, definition, next);
      next.resources[e.resourceId] = Math.max(0, Math.min(maximum, value));
    } else next = setTestField(e.fieldId, value, definition, next);
  }
  if (physicalResults && diceUsed !== physicalResults.length)
    throw new Error(
      "Informe exatamente os dados exigidos pelas ações do botão.",
    );
  return { state: next, rolls };
}

/** Menu input and all effects commit together; canceling or failure changes nothing. */
export function executeSheetInteraction(
  block: Extract<SheetBlock, { type: "button" }>,
  definition: PackageDefinition,
  state: TestState,
  values: SheetButtonValues = {},
  physicalResults?: number[],
) {
  let next = structuredClone(state);
  const inputs =
    block.menu?.inputs ??
    (block.prompt
      ? [{ ...block.prompt, id: "prompt", type: "number" as const }]
      : []);
  for (const input of inputs) {
    const value = values[input.fieldId];
    if (typeof value !== "number" || !Number.isFinite(value))
      throw new Error(`Informe um número válido em ${input.label}.`);
    if (input.type === "select") {
      if (!input.options?.some((option) => option.value === value))
        throw new Error(`Escolha uma opção válida em ${input.label}.`);
    } else if (value < (input.min ?? 0) || value > (input.max ?? 100000))
      throw new Error(
        `${input.label}: use um valor entre ${input.min ?? 0} e ${input.max ?? 100000}.`,
      );
    next = setTestField(input.fieldId, value, definition, next);
  }
  return executeSheetButton(block.effects, definition, next, physicalResults);
}

/** The field-backed view never creates or maintains a second resource balance. */
export function getSheetResourceValues(
  block: Extract<SheetBlock, { type: "resource" }>,
  definition: PackageDefinition,
  state: TestState,
) {
  if (
    block.currentFieldId !== undefined ||
    block.maximumFieldId !== undefined
  ) {
    if (!block.currentFieldId || !block.maximumFieldId)
      throw new Error("Vincule os valores atual e máximo no painel.");
    const current = evaluateRuleFormula(
      `field.${block.currentFieldId}`,
      definition,
      state,
    );
    const maximum = evaluateRuleFormula(
      `field.${block.maximumFieldId}`,
      definition,
      state,
    );
    if (maximum < 0)
      throw new Error("O valor máximo da barra deve ser positivo ou zero.");
    return { current, maximum };
  }
  const maximum = getResourceMaximum(block.resourceId, definition, state);
  return { current: state.resources[block.resourceId] ?? maximum, maximum };
}

/** Reuses the existing expression parser, without character or campaign context. */
export function evaluateRuleFormula(
  expression: string,
  definition: PackageDefinition,
  state: TestState,
): number {
  assertNoFormulaCycles(definition);
  const adapted: CustomSystemDefinition = {
    id: "rule-package-preview",
    name: definition.name,
    version: 1,
    fields: definition.fields.map((f) =>
      f.type === "formula"
        ? {
            id: f.id,
            name: f.name,
            type: "formula",
            formula: f.formula,
            resultType: "number",
          }
        : { id: f.id, name: f.name, type: f.type, defaultValue: f.initial },
    ),
    resources: definition.resources.map((r) => ({
      id: r.id,
      name: r.name,
      type: "number",
      ...(r.maximumFormula?.trim()
        ? { maximumFormula: r.maximumFormula }
        : { maximum: r.maximum }),
    })),
    abilityTypes: [],
    panels: [],
    automations: [],
  };
  const adaptedState: CharacterCustomSystemState = {
    systemId: adapted.id,
    systemVersion: adapted.version,
    enabled: true,
    fields: state.fields,
    resources: Object.fromEntries(
      definition.resources.map((r) => [
        r.id,
        { current: state.resources[r.id] ?? r.maximum },
      ]),
    ),
    abilities: [],
  };
  const result = evaluateCustomFormula(expression, adapted, adaptedState);
  if (!result.ok) throw new Error(result.error);
  if (typeof result.value !== "number" || !Number.isFinite(result.value))
    throw new Error("A expressão deve resultar em um número finito.");
  return result.value;
}

function assertNoFormulaCycles(definition: PackageDefinition) {
  const formulas = new Map(
    definition.fields
      .filter((f) => f.type === "formula")
      .map((f) => [`field.${f.id}`, f.formula]),
  );
  for (const r of definition.resources)
    if (r.maximumFormula?.trim())
      formulas.set(`resource.${r.id}.maximum`, r.maximumFormula);
  const visited = new Set<string>(),
    active = new Set<string>();
  function visit(id: string) {
    if (active.has(id)) throw new Error(`Referência circular no campo ${id}.`);
    if (visited.has(id)) return;
    active.add(id);
    for (const match of (formulas.get(id) ?? "").matchAll(
      /\b(field\.[a-zA-Z_][a-zA-Z0-9_]*|resource\.[a-zA-Z_][a-zA-Z0-9_]*\.maximum)\b/g,
    )) {
      if (formulas.has(match[1])) visit(match[1]);
    }
    active.delete(id);
    visited.add(id);
  }
  for (const id of formulas.keys()) visit(id);
}

export function rollRule(
  roll: RuleRoll,
  definition: PackageDefinition,
  state: TestState,
  manual?: number[],
  random: () => number = Math.random,
): RollResult {
  const count = evaluateRuleFormula(roll.count, definition, state);
  if (!Number.isInteger(count) || count < 1 || count > 100)
    throw new Error("A quantidade deve ser um inteiro entre 1 e 100 dados.");
  if (!Number.isInteger(roll.sides) || roll.sides < 2 || roll.sides > 1000)
    throw new Error("Cada dado precisa ter entre 2 e 1000 faces.");
  const modifier = evaluateRuleFormula(roll.modifier, definition, state);
  if (
    manual &&
    (manual.length !== count ||
      manual.some((d) => !Number.isInteger(d) || d < 1 || d > roll.sides))
  ) {
    throw new Error(
      `Informe ${count} resultado(s) entre 1 e ${roll.sides}, separados por vírgula.`,
    );
  }
  const dice =
    manual ??
    Array.from({ length: count }, () => Math.floor(random() * roll.sides) + 1);
  const base =
    roll.mode === "highest"
      ? Math.max(...dice)
      : roll.mode === "lowest"
        ? Math.min(...dice)
        : roll.mode === "successes"
          ? dice.filter((d) => d >= roll.target).length
          : dice.reduce((a, b) => a + b, 0);
  const total = base + modifier;
  return { dice, modifier, total, success: total >= roll.difficulty };
}

export function resolveRollVariant(
  roll: RuleRoll,
  mode: string,
  definition: PackageDefinition,
): RuleRoll {
  const alternative = roll.alternatives?.find((a) => a.id === mode);
  if (!alternative) return roll;
  const resolved = definition.rolls.find((r) => r.id === alternative.rollId);
  if (!resolved) throw new Error("A variante de rolagem não existe.");
  return resolved;
}

export function executeTestAction(
  action: RuleAction,
  definition: PackageDefinition,
  state: TestState,
  manual?: number[],
  random?: () => number,
) {
  const roll = definition.rolls.find((r) => r.id === action.rollId);
  if (action.rollId && !roll)
    throw new Error("A rolagem desta ação não existe.");
  const resource = definition.resources.find((r) => r.id === action.resourceId);
  if (action.resourceId && !resource)
    throw new Error("O recurso desta ação não existe.");
  if (!Number.isFinite(action.cost) || action.cost < 0)
    throw new Error("O custo deve ser positivo ou zero.");
  if (
    resource &&
    (state.resources[resource.id] ??
      getResourceMaximum(resource.id, definition, state)) < action.cost
  )
    throw new Error(`${resource.name} insuficiente.`);
  // Resolve first; a malformed roll must never consume a resource.
  const result = roll
    ? rollRule(roll, definition, state, manual, random)
    : undefined;
  const next = structuredClone(state);
  if (resource)
    next.resources[resource.id] =
      (next.resources[resource.id] ??
        getResourceMaximum(resource.id, definition, state)) - action.cost;
  return { state: next, result };
}

export function validatePackage(definition: PackageDefinition): string[] {
  try {
    parseCollections(definition.collections);
  } catch (e) {
    return [errorMessage(e)];
  }
  const issues: string[] = [];
  if (!definition.name.trim()) issues.push("Informe o nome do pacote.");
  if (!definition.author.trim()) issues.push("Informe a autoria do pacote.");
  if (!definition.license.trim()) issues.push("Informe a licença do pacote.");
  for (const [label, entries] of [
    ["campos", definition.fields],
    ["recursos", definition.resources],
    ["rolagens", definition.rolls],
    ["ações", definition.actions],
    ["conteúdos", definition.content],
    ["avanços", definition.advances],
  ] as const) {
    const ids = new Set<string>();
    for (const entry of entries) {
      if (!entry.id || ids.has(entry.id))
        issues.push(
          `Identificador vazio ou repetido em ${label}: ${entry.id}.`,
        );
      ids.add(entry.id);
      if (!entry.name.trim())
        issues.push(`Existe um registro sem nome em ${label}.`);
    }
  }
  for (const field of definition.fields) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(field.id))
      issues.push(
        `Identificador inválido no campo ${field.name}. Use letras, números e sublinhado.`,
      );
    if (
      field.type === "number" &&
      (typeof field.initial !== "number" || !Number.isFinite(field.initial))
    )
      issues.push(`Valor inicial inválido: ${field.name}.`);
  }
  let state: TestState;
  try {
    state = initialTestState(definition);
  } catch (error) {
    issues.push(errorMessage(error));
    state = {
      fields: Object.fromEntries(
        definition.fields.map((f) => [f.id, f.initial]),
      ),
      resources: {},
    };
  }
  for (const field of definition.fields.filter((f) => f.type === "formula")) {
    try {
      evaluateRuleFormula(`field.${field.id}`, definition, state);
    } catch (error) {
      issues.push(`${field.name}: ${errorMessage(error)}`);
    }
  }
  for (const resource of definition.resources) {
    if (!Number.isFinite(resource.maximum) || resource.maximum < 0)
      issues.push(`Máximo inválido: ${resource.name}.`);
    try {
      getResourceMaximum(resource.id, definition, state);
    } catch (error) {
      issues.push(`${resource.name}: ${errorMessage(error)}`);
    }
  }
  for (const roll of definition.rolls) {
    for (const alternative of roll.alternatives ?? []) {
      if (!definition.rolls.some((r) => r.id === alternative.rollId))
        issues.push(`${roll.name}: variante não encontrada.`);
    }
    try {
      if (
        !Number.isFinite(roll.difficulty) ||
        !Number.isInteger(roll.target) ||
        roll.target < 1 ||
        roll.target > roll.sides
      )
        throw new Error("Dificuldade ou limiar de sucesso inválido.");
      rollRule(roll, definition, state, undefined, () => 0.5);
    } catch (error) {
      issues.push(`${roll.name}: ${errorMessage(error)}`);
    }
  }
  for (const action of definition.actions) {
    if (action.rollId && !definition.rolls.some((r) => r.id === action.rollId))
      issues.push(`${action.name}: rolagem não encontrada.`);
    if (
      action.resourceId &&
      !definition.resources.some((r) => r.id === action.resourceId)
    )
      issues.push(`${action.name}: recurso não encontrado.`);
    if (!Number.isFinite(action.cost) || action.cost < 0)
      issues.push(`${action.name}: custo inválido.`);
  }
  for (const advance of definition.advances) {
    if (!Number.isInteger(advance.level) || advance.level < 1)
      issues.push(`${advance.name}: marco deve ser um inteiro positivo.`);
  }
  for (const collection of definition.collections ?? []) {
    for (const field of collection.fields.filter((f) => f.type === "action")) {
      for (const item of collection.initial) {
        const id = item.values[field.id];
        if (id && !definition.actions.some((a) => a.id === id))
          issues.push(`${collection.name}: ação ${id} não encontrada.`);
      }
    }
  }
  for (const block of flattenSheetBlocks(definition.sheet?.blocks ?? [])) {
    if (block.type !== "button") continue;
    for (const effect of block.effects)
      if (effect.type !== "roll") {
        try {
          evaluateRuleFormula(effect.value, definition, state);
          if (effect.minimum?.trim())
            evaluateRuleFormula(effect.minimum, definition, state);
          if (effect.maximum?.trim())
            evaluateRuleFormula(effect.maximum, definition, state);
        } catch (error) {
          issues.push(`${block.title}: ${errorMessage(error)}`);
        }
      }
  }
  return [...new Set([...issues, ...validateSheetBindings(definition)])];
}
export function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Não foi possível concluir a operação.";
}
