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
  maximumFormula?: string;
  resize?: "preserveCurrent" | "preserveSpent";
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
  resultKind?: "check" | "value";
  alternatives?: { id: string; label: string; rollId: string }[];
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
export type RuleCollectionField = {
  id: string;
  label: string;
  type: "text" | "longtext" | "number" | "boolean" | "action";
  initial: string | number | boolean;
  min?: number;
  max?: number;
};
export type RuleCollectionItem = {
  id: string;
  values: Record<string, string | number | boolean>;
};
export type RuleCollection = {
  id: string;
  name: string;
  fields: RuleCollectionField[];
  initial: RuleCollectionItem[];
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
  sheet?: RuleSheet;
  collections?: RuleCollection[];
};

export type SheetBlockBase = {
  id: string;
  title: string;
  width: "full" | "half" | "third" | "twoThirds";
  /** Blocks without a tab remain visible above the package-defined game tabs. */
  tab?: string;
  pageId?: string;
  columns?: 1 | 2 | 3 | 4 | 6;
  tone?: "default" | "accent" | "muted";
  /** Width in twelfths of the containing grid; omitted uses the named width. */
  span?: number;
  /** Minimum height in pixels. Contents may grow beyond it. */
  minHeight?: number;
  chrome?: "card" | "plain";
};
export type SheetAttribute = {
  id: string;
  label: string;
  shortLabel: string;
  scoreFieldId: string;
  modifierFieldId: string;
  rollId: string;
  saveFieldId?: string;
  saveRollId?: string;
  saveProficiencyFieldId?: string;
};
export type SheetCheck = {
  id: string;
  label: string;
  valueFieldId: string;
  rollId: string;
  training?: {
    fieldId: string;
    steps: { label: string; value: number | boolean }[];
  };
};
export type SheetAttack = {
  id: string;
  name: string;
  nameFieldId?: string;
  attackRollId: string;
  damageRollId: string;
  criticalRollId?: string;
  hands?: 1 | 2;
  description?: string;
};
export type SheetBlock = SheetBlockBase &
  (
    | {
        type: "collection";
        collectionId: string;
        view: "cards" | "inventory" | "table";
        rowStyle?: "compact" | "divided";
        titleKey: string;
        detailKey?: string;
        categoryKey?: string;
        quantityKey?: string;
        weightKey?: string;
        toggleKey?: string;
        toggleLabel?: string;
        actionKey?: string;
        filter?: { key: string; value: string | number | boolean };
      }
    | {
        type: "container";
        layout: "group" | "section" | "carousel" | "tabs";
        flow?: "grid" | "row";
        children: SheetBlock[];
      }
    | {
        type: "text";
        text: string;
        textStyle?: "body" | "heading" | "label";
        fieldId?: string;
        prefix?: string;
        suffix?: string;
      }
    | {
        type: "resource";
        resourceId: string;
        display: "number" | "bar" | "both" | "summary";
        /** A visual resource can read existing values without owning another copy. */
        currentFieldId?: string;
        maximumFieldId?: string;
      }
    | {
        type: "button";
        variant?: "primary" | "secondary" | "ghost";
        effects: SheetButtonEffect[];
        prompt?: { fieldId: string; label: string; min?: number; max?: number };
        menu?: { title: string; submitLabel: string; inputs: SheetMenuInput[] };
      }
    | {
        type: "fields";
        multiline?: boolean;
        items: { id: string; label: string; fieldId: string }[];
      }
    | { type: "attributes"; items: SheetAttribute[] }
    | { type: "checks"; items: SheetCheck[] }
    | {
        type: "stats";
        items: {
          id: string;
          label: string;
          fieldId: string;
          rollId?: string;
          signed?: boolean;
          suffix?: string;
        }[];
      }
    | {
        type: "vital";
        resourceId: string;
        temporaryFieldId?: string;
        absorbTemporary?: boolean;
      }
    | { type: "attacks"; items: SheetAttack[] }
    | { type: "resources"; resourceIds: string[]; hideEmpty?: boolean }
  );
export type SheetMenuInput = {
  id: string;
  fieldId: string;
  label: string;
  type: "number" | "select";
  min?: number;
  max?: number;
  options?: { label: string; value: number }[];
};
export type SheetButtonValues = Record<string, number>;
export type SheetButtonEffect = {
  when?: { fieldId: string; equals: number };
  minimum?: string;
  maximum?: string;
} & (
  | {
      type: "resource";
      resourceId: string;
      operation: "add" | "subtract" | "set" | "atLeast";
      value: string;
    }
  | {
      type: "field";
      fieldId: string;
      operation: "add" | "subtract" | "set" | "atLeast";
      value: string;
    }
  | { type: "roll"; rollId: string }
);
export type RuleSheet = {
  version: 1;
  nameFieldId?: string;
  summaryFieldId?: string;
  portraitFieldId?: string;
  pages?: {
    id: string;
    label: string;
    icon?:
      | "sheet"
      | "abilities"
      | "spells"
      | "equipment"
      | "inventory"
      | "profile"
      | "nature"
      | "checks"
      | "settings";
  }[];
  blocks: SheetBlock[];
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
  if (template === "d20") {
    const attributes = ["str", "dex", "con", "int", "wis", "cha"];
    for (const id of attributes) {
      const score = draft.fields.find((f) => f.id === id)!;
      if (!draft.fields.some((f) => f.id === `${id}_mod`))
        draft.fields.push({
          id: `${id}_mod`,
          name: `Modificador de ${score.name}`,
          type: "formula",
          initial: 0,
          formula: `floor((field.${id} - 10) / 2)`,
          section: "Valores derivados",
        });
      draft.rolls.push({
        id: `attribute_${id}`,
        name: `Teste de ${score.name}`,
        count: "1",
        sides: 20,
        modifier: `field.${id}_mod`,
        mode: "sum",
        target: 1,
        difficulty: 12,
      });
    }
    draft.rolls.push({
      id: "impact",
      name: "Dano do golpe",
      count: "1",
      sides: 6,
      modifier: "field.str_mod",
      mode: "sum",
      target: 1,
      difficulty: 0,
      resultKind: "value",
    });
    draft.sheet = {
      version: 1,
      nameFieldId: "name",
      blocks: [
        {
          id: "life",
          title: "Vitalidade",
          width: "third",
          type: "vital",
          resourceId: "vitality",
        },
        {
          id: "stats",
          title: "Estatísticas",
          width: "twoThirds",
          type: "stats",
          items: [
            { id: "defense", label: "Defesa", fieldId: "defense" },
            {
              id: "proficiency",
              label: "Proficiência",
              fieldId: "proficiency",
              signed: true,
            },
            { id: "level", label: "Nível", fieldId: "level" },
          ],
        },
        {
          id: "attributes",
          title: "Atributos",
          width: "full",
          type: "attributes",
          items: attributes.map((id) => ({
            id,
            label: draft.fields.find((f) => f.id === id)!.name,
            shortLabel: draft.fields
              .find((f) => f.id === id)!
              .name.slice(0, 3)
              .toUpperCase(),
            scoreFieldId: id,
            modifierFieldId: `${id}_mod`,
            rollId: `attribute_${id}`,
          })),
        },
        {
          id: "attacks",
          title: "Ataques",
          width: "full",
          type: "attacks",
          tab: "Ataques",
          items: [
            {
              id: "strike",
              name: "Golpe de exemplo",
              attackRollId: "test",
              damageRollId: "impact",
            },
          ],
        },
      ],
    };
  }
  if (template === "pool")
    draft.sheet = {
      version: 1,
      nameFieldId: "name",
      blocks: [
        {
          id: "stats",
          title: "Capacidades",
          width: "twoThirds",
          type: "stats",
          items: [
            {
              id: "body",
              label: "Corpo",
              fieldId: "body",
              rollId: "challenge",
            },
            { id: "mind", label: "Mente", fieldId: "mind" },
          ],
        },
        {
          id: "resources",
          title: "Fôlego",
          width: "third",
          type: "resources",
          resourceIds: ["breath"],
        },
      ],
    };
  return {
    id: newRuleId(),
    updatedAt: new Date().toISOString(),
    draft,
    releases: [],
  };
}
