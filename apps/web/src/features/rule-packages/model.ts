export type PackageKind = "system" | "extension" | "content";
export type TemplateKind = "blank" | "d20" | "pool";
export type FieldType = "number" | "text" | "boolean" | "formula";
export type RuleField = {
  id: string;
  name: string;
  type: FieldType;
  initial: string | number | boolean;
  formula: string;
  section: string;
};
export type RuleResource = {
  id: string;
  name: string;
  maximum: number;
  recovery: "none" | "rest" | "round";
};
export type RuleRoll = {
  id: string;
  name: string;
  count: string;
  sides: number;
  modifier: string;
  mode: "sum" | "highest" | "lowest" | "successes";
  target: number;
  difficulty: number;
};
export type RuleAction = {
  id: string;
  name: string;
  rollId: string;
  resourceId: string;
  cost: number;
  description: string;
};
export type RuleContent = {
  id: string;
  name: string;
  category: string;
  description: string;
};
export type RuleAdvance = {
  id: string;
  level: number;
  name: string;
  description: string;
};
export type PackageDefinition = {
  name: string;
  description: string;
  author: string;
  kind: PackageKind;
  license: string;
  credits: string;
  dependencies: string;
  entityName: string;
  fields: RuleField[];
  resources: RuleResource[];
  rolls: RuleRoll[];
  actions: RuleAction[];
  content: RuleContent[];
  advances: RuleAdvance[];
};
export type PackageRelease = {
  version: string;
  createdAt: string;
  definition: PackageDefinition;
};
export type RulePackage = {
  id: string;
  updatedAt: string;
  draft: PackageDefinition;
  releases: PackageRelease[];
};
export type PackageFile = {
  format: "rpg.rule-package";
  schemaVersion: 1;
  definition: PackageDefinition;
};
export const PACKAGE_KIND_LABELS: Record<PackageKind, string> = {
  system: "Sistema base",
  extension: "Extensão de regras",
  content: "Pacote de conteúdo",
};
export const newRuleId = () => crypto.randomUUID();

export function createRulePackage(
  template: TemplateKind,
  author: string,
): RulePackage {
  const draft: PackageDefinition = {
    name: "Meu pacote de regras",
    description: "",
    author,
    kind: "system",
    license: "Todos os direitos reservados",
    credits: "",
    dependencies: "",
    entityName: "Personagem",
    fields: [],
    resources: [],
    rolls: [],
    actions: [],
    content: [],
    advances: [],
  };
  if (template === "d20") {
    draft.name = "Meu sistema d20";
    draft.description =
      "Modelo demonstrativo: atributos, valores derivados e testes com d20. Adapte as regras à sua mesa.";
    draft.fields = [
      {
        id: "name",
        name: "Nome",
        type: "text",
        initial: "Personagem de teste",
        formula: "",
        section: "Identidade",
      },
      ...[
        "Força",
        "Destreza",
        "Constituição",
        "Inteligência",
        "Sabedoria",
        "Carisma",
      ].map((name, i) => ({
        id: ["str", "dex", "con", "int", "wis", "cha"][i],
        name,
        type: "number" as const,
        initial: 14,
        formula: "",
        section: "Atributos",
      })),
      {
        id: "level",
        name: "Nível",
        type: "number",
        initial: 1,
        formula: "",
        section: "Progressão",
      },
      {
        id: "str_mod",
        name: "Modificador de Força",
        type: "formula",
        initial: 0,
        formula: "floor((field.str - 10) / 2)",
        section: "Valores derivados",
      },
      {
        id: "proficiency",
        name: "Proficiência",
        type: "formula",
        initial: 0,
        formula: "ceil(field.level / 4) + 1",
        section: "Valores derivados",
      },
      {
        id: "defense",
        name: "Defesa",
        type: "formula",
        initial: 0,
        formula: "10 + floor((field.dex - 10) / 2)",
        section: "Valores derivados",
      },
    ];
    draft.resources = [
      { id: "vitality", name: "Vitalidade", maximum: 12, recovery: "rest" },
    ];
    draft.rolls = [
      {
        id: "test",
        name: "Teste de Força",
        count: "1",
        sides: 20,
        modifier: "field.str_mod + field.proficiency",
        mode: "sum",
        target: 5,
        difficulty: 12,
      },
    ];
    draft.actions = [
      {
        id: "effort",
        name: "Esforço",
        rollId: "test",
        resourceId: "vitality",
        cost: 1,
        description: "Gaste 1 de Vitalidade e faça um teste de Força.",
      },
    ];
  }
  if (template === "pool") {
    draft.name = "Meu sistema de reserva de dados";
    draft.description =
      "Modelo demonstrativo com reserva de d6, contagem de sucessos e um recurso de Fôlego.";
    draft.fields = [
      {
        id: "name",
        name: "Nome",
        type: "text",
        initial: "Exploradora",
        formula: "",
        section: "Identidade",
      },
      {
        id: "body",
        name: "Corpo",
        type: "number",
        initial: 3,
        formula: "",
        section: "Atributos",
      },
      {
        id: "mind",
        name: "Mente",
        type: "number",
        initial: 2,
        formula: "",
        section: "Atributos",
      },
    ];
    draft.resources = [
      { id: "breath", name: "Fôlego", maximum: 6, recovery: "rest" },
    ];
    draft.rolls = [
      {
        id: "challenge",
        name: "Superar um obstáculo",
        count: "field.body",
        sides: 6,
        modifier: "0",
        mode: "successes",
        target: 5,
        difficulty: 2,
      },
    ];
    draft.actions = [
      {
        id: "push",
        name: "Superar limites",
        rollId: "challenge",
        resourceId: "breath",
        cost: 1,
        description: "Gaste Fôlego para tentar superar um obstáculo.",
      },
    ];
  }
  return {
    id: newRuleId(),
    updatedAt: new Date().toISOString(),
    draft,
    releases: [],
  };
}
