import { evaluateCustomFormula } from "../../lib/customSystems/CustomFormulaEngine.ts";
import type {
  CustomSystemDefinition,
  CharacterCustomSystemState,
} from "../../models/customSystems/CustomSystemDefinition";
import type { PackageDefinition, RuleAction, RuleRoll } from "./model.ts";

export type TestState = {
  fields: Record<string, string | number | boolean>;
  resources: Record<string, number>;
};
export type RollResult = {
  dice: number[];
  modifier: number;
  total: number;
  success: boolean;
};

export function initialTestState(definition: PackageDefinition): TestState {
  return {
    fields: Object.fromEntries(
      definition.fields
        .filter((f) => f.type !== "formula")
        .map((f) => [f.id, f.initial]),
    ),
    resources: Object.fromEntries(
      definition.resources.map((r) => [r.id, r.maximum]),
    ),
  };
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
      maximum: r.maximum,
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
        { current: state.resources[r.id] ?? r.maximum, maximum: r.maximum },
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
      .map((f) => [f.id, f.formula]),
  );
  const visited = new Set<string>(),
    active = new Set<string>();
  function visit(id: string) {
    if (active.has(id)) throw new Error(`Referência circular no campo ${id}.`);
    if (visited.has(id)) return;
    active.add(id);
    for (const match of (formulas.get(id) ?? "").matchAll(
      /\bfield\.([a-zA-Z_][a-zA-Z0-9_]*)/g,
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
    (state.resources[resource.id] ?? resource.maximum) < action.cost
  )
    throw new Error(`${resource.name} insuficiente.`);
  // Resolve first; a malformed roll must never consume a resource.
  const result = roll
    ? rollRule(roll, definition, state, manual, random)
    : undefined;
  const next = structuredClone(state);
  if (resource)
    next.resources[resource.id] =
      (next.resources[resource.id] ?? resource.maximum) - action.cost;
  return { state: next, result };
}

export function validatePackage(definition: PackageDefinition): string[] {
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
  const state = initialTestState(definition);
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
  }
  for (const roll of definition.rolls) {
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
  return [...new Set(issues)];
}
export function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Não foi possível concluir a operação.";
}
