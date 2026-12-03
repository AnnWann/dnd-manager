import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRulePackage } from "../src/features/rule-packages/model.ts";
import {
  COMPONENTS,
  addCanvasComponent,
  componentSources,
  bindNewTextValue,
  addButtonMenuInput,
  wrapChildrenInRow,
} from "../src/features/rule-packages/canvasModel.ts";
import {
  blockGridSpan,
  widthPercentToSpan,
} from "../src/features/rule-packages/sheetLayout.ts";
import {
  evaluateRuleFormula,
  executeTestAction,
  executeSheetButton,
  executeSheetInteraction,
  getSheetResourceValues,
  initialTestState,
  rollRule,
  validatePackage,
  getResourceMaximum,
  setTestField,
  adjustVitalResource,
  resolveRollVariant,
} from "../src/features/rule-packages/runtime.ts";
import {
  flattenSheetBlocks,
  findSheetBlock,
  reparentSheetBlock,
  cloneSheetBlock,
  moveSheetBlock,
  dropSheetBlock,
} from "../src/features/rule-packages/sheetTree.ts";
import {
  getCollectionItems,
  setTestCollectionItems,
  newCollectionItem,
} from "../src/features/rule-packages/collections.ts";
import {
  sheetPages,
  addSheetPage,
  reorderSheetPage,
  removeSheetPage,
} from "../src/features/rule-packages/sheetPages.ts";

test("dragging reorders siblings and moves subtrees across containers without changing rules", () => {
  let d = createRulePackage("blank", "Author").draft;
  const group = addCanvasComponent(d, "section");
  d = group.definition;
  const a = addCanvasComponent(d, "number", group.blockId);
  d = a.definition;
  const b = addCanvasComponent(d, "text", group.blockId);
  d = b.definition;
  const outside = addCanvasComponent(d, "button");
  d = outside.definition;
  const original = structuredClone(d);
  d.sheet.blocks = dropSheetBlock(d.sheet.blocks, b.blockId, {
    targetId: a.blockId,
    placement: "before",
  });
  assert.deepEqual(
    findSheetBlock(d.sheet.blocks, group.blockId).children.map(
      (node) => node.id,
    ),
    [b.blockId, a.blockId],
  );
  d.sheet.blocks = dropSheetBlock(d.sheet.blocks, outside.blockId, {
    targetId: b.blockId,
    placement: "after",
  });
  assert.deepEqual(
    findSheetBlock(d.sheet.blocks, group.blockId).children.map(
      (node) => node.id,
    ),
    [b.blockId, outside.blockId, a.blockId],
  );
  d.sheet.blocks = dropSheetBlock(d.sheet.blocks, a.blockId, {
    placement: "inside",
    tab: "Detalhes",
  });
  assert.equal(d.sheet.blocks.at(-1).id, a.blockId);
  assert.equal(d.sheet.blocks.at(-1).tab, "Detalhes");
  assert.deepEqual(d.fields, original.fields);
  assert.deepEqual(validatePackage(d), []);
  assert.deepEqual(importPackageFile(exportPackageFile(d)).draft, d);
  assert.throws(
    () =>
      dropSheetBlock(original.sheet.blocks, group.blockId, {
        targetId: b.blockId,
        placement: "before",
      }),
    /dentro dele mesmo/,
  );
  assert.throws(
    () =>
      dropSheetBlock(original.sheet.blocks, a.blockId, {
        targetId: b.blockId,
        placement: "inside",
      }),
    /grupo/,
  );
  assert.equal(flattenSheetBlocks(original.sheet.blocks).length, 4);
});

test("resized block dimensions survive export and untrusted sizes are bounded", () => {
  const d = addCanvasComponent(
    createRulePackage("blank", "Author").draft,
    "text",
  ).definition;
  d.sheet.blocks[0].span = 7;
  d.sheet.blocks[0].minHeight = 180;
  assert.deepEqual(
    importPackageFile(exportPackageFile(d)).draft.sheet,
    d.sheet,
  );
  for (const bad of [0, 13, 1.5, "4"]) {
    d.sheet.blocks[0].span = bad;
    assert.throws(() => importPackageFile(exportPackageFile(d)), /Composição/);
  }
  d.sheet.blocks[0].span = 7;
  for (const bad of [0, 2001, 25.5, "80"]) {
    d.sheet.blocks[0].minHeight = bad;
    assert.throws(() => importPackageFile(exportPackageFile(d)), /Composição/);
  }
});
import {
  duplicatePackage,
  exportPackageFile,
  importPackageFile,
  parsePackageDefinition,
  loadPackages,
  packageStorageKey,
  releasePackage,
  savePackages,
} from "../src/features/rule-packages/persistence.ts";

function fiveE() {
  return importPackageFile(
    readFileSync(
      new URL(
        "../src/features/rule-packages/examples/fantasia-5e.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ).draft;
}

test("canvas tools create working mechanics and exportable components from an empty sheet atomically", () => {
  const original = createRulePackage("blank", "Author").draft;
  let d = original;
  for (const kind of Object.keys(COMPONENTS)) {
    const next = addCanvasComponent(d, kind);
    assert.equal(next.definition.sheet.blocks.at(-1).id, next.blockId);
    d = next.definition;
    assert.deepEqual(validatePackage(d), [], kind);
  }
  assert.equal(original.fields.length, 0);
  assert.equal(original.sheet, undefined);
  assert.equal(d.sheet.blocks.length, 13);
  assert.equal(d.sheet.blocks.find((b) => b.title === "Linha").flow, "row");
  assert.deepEqual(importPackageFile(exportPackageFile(d)).draft, d);
  const state = initialTestState(d);
  for (const roll of d.rolls)
    assert.ok(Number.isFinite(rollRule(roll, d, state).total));
});

test("component inspector includes transitive dependencies and terminates for cycles", () => {
  const { definition: d } = addCanvasComponent(
    createRulePackage("blank", "Author").draft,
    "number",
  );
  const next = addCanvasComponent(d, "stats").definition;
  const calculated = next.fields.at(-1);
  calculated.formula = `field.${next.fields[0].id}`;
  const sources = componentSources(next, next.sheet.blocks.at(-1));
  assert.equal(sources.fields.length, 2);
  assert.equal(sources.rolls.length, 0);
  next.fields[0].type = "formula";
  next.fields[0].formula = `field.${calculated.id}`;
  assert.equal(
    componentSources(next, next.sheet.blocks.at(-1)).fields.length,
    2,
  );
  assert.ok(validatePackage(next).length > 0);
});

test("structural containers create no mechanics and nest, move and clone without cycles or ID collisions", () => {
  let d = createRulePackage("blank", "Author").draft;
  const group = addCanvasComponent(d, "group");
  d = group.definition;
  const carousel = addCanvasComponent(d, "carousel", group.blockId);
  d = carousel.definition;
  const text = addCanvasComponent(d, "text", carousel.blockId);
  d = text.definition;
  assert.equal(d.fields.length + d.resources.length + d.rolls.length, 0);
  assert.equal(flattenSheetBlocks(d.sheet.blocks).length, 3);
  assert.ok(findSheetBlock(d.sheet.blocks, text.blockId));
  assert.throws(
    () => reparentSheetBlock(d.sheet.blocks, group.blockId, text.blockId),
    /dentro dele mesmo/,
  );
  const lifted = reparentSheetBlock(d.sheet.blocks, text.blockId);
  assert.equal(lifted.length, 2);
  assert.equal(moveSheetBlock(lifted, text.blockId, -1)[0].id, text.blockId);
  const cloned = cloneSheetBlock(d.sheet.blocks[0]);
  const originalIds = new Set(
    flattenSheetBlocks(d.sheet.blocks).map((b) => b.id),
  );
  assert.ok(flattenSheetBlocks([cloned]).every((b) => !originalIds.has(b.id)));
  assert.deepEqual(importPackageFile(exportPackageFile(d)).draft, d);
});

test("life is composed from primitives and generic button effects preserve temporary absorption", () => {
  const d = fiveE();
  const nodes = flattenSheetBlocks(d.sheet.blocks);
  assert.ok(!nodes.some((b) => b.type === "vital"));
  const damage = nodes.find((b) => b.id === "pv_dano");
  const heal = nodes.find((b) => b.id === "pv_curar");
  const initial = initialTestState(d);
  initial.fields.ajuste_pv = 8;
  initial.fields.pv_temporarios = 5;
  const next = executeSheetButton(damage.effects, d, initial);
  assert.equal(next.state.resources.pv, 29);
  assert.equal(next.state.fields.pv_temporarios, 0);
  assert.equal(initial.resources.pv, 32);
  assert.equal(initial.fields.pv_temporarios, 5);
  assert.equal(
    executeSheetButton(heal.effects, d, next.state).state.resources.pv,
    32,
  );
  assert.throws(() =>
    executeSheetButton(
      [
        ...damage.effects,
        {
          type: "resource",
          resourceId: "missing",
          operation: "subtract",
          value: "1",
        },
      ],
      d,
      initial,
    ),
  );
  assert.equal(initial.resources.pv, 32);
});

test("nested definitions reject unsupported actions, missing targets and excessive nesting", () => {
  const d = fiveE();
  const button = findSheetBlock(d.sheet.blocks, "pv_dano");
  button.effects[0].resourceId = "missing";
  assert.ok(validatePackage(d).some((issue) => issue.includes("missing")));
  button.effects[0].type = "javascript";
  assert.throws(() => importPackageFile(exportPackageFile(d)), /Composição/);
  let nested = {
    id: "text",
    type: "text",
    title: "Text",
    width: "full",
    text: "Hello",
  };
  for (let i = 0; i < 9; i++)
    nested = {
      id: `group${i}`,
      type: "container",
      layout: "group",
      title: "Group",
      width: "full",
      children: [nested],
    };
  d.sheet.blocks = [nested];
  assert.throws(() => importPackageFile(exportPackageFile(d)), /Composição/);
});

test("button rolls consume physical results in order and failed resolution does not spend a resource", () => {
  const d = createRulePackage("d20", "Author").draft;
  const state = initialTestState(d);
  const effects = [
    { type: "roll", rollId: d.rolls[0].id },
    { type: "roll", rollId: d.rolls[0].id },
  ];
  const result = executeSheetButton(effects, d, state, [3, 17]);
  assert.deepEqual(
    result.rolls.map((r) => r.result.dice),
    [[3], [17]],
  );
  assert.throws(() => executeSheetButton(effects, d, state, [3]));
  assert.throws(() => executeSheetButton(effects, d, state, [3, 17, 5]));
  assert.deepEqual(state, initialTestState(d));
});

test("canvas appearance persists and unsupported styles are rejected on import", () => {
  const { definition: d } = addCanvasComponent(
    createRulePackage("blank", "Author").draft,
    "number",
  );
  d.sheet.blocks[0].tone = "accent";
  d.sheet.blocks[0].columns = 3;
  assert.deepEqual(
    importPackageFile(exportPackageFile(d)).draft.sheet,
    d.sheet,
  );
  d.sheet.blocks[0].columns = 999;
  assert.throws(() => importPackageFile(exportPackageFile(d)), /Composição/);
});

test("5e example binds shared sheet components to six attributes, eighteen checks, life and attacks", () => {
  const d = fiveE();
  assert.deepEqual(validatePackage(d), []);
  assert.equal(
    d.sheet.blocks.find((b) => b.type === "attributes").items.length,
    6,
  );
  assert.equal(
    flattenSheetBlocks(d.sheet.blocks).find((b) => b.type === "checks").items
      .length,
    18,
  );
  assert.ok(
    flattenSheetBlocks(d.sheet.blocks).some(
      (b) => b.type === "resource" && b.resourceId === "pv",
    ),
  );
  assert.equal(
    flattenSheetBlocks(d.sheet.blocks).find((b) => b.type === "attacks").items
      .length,
    2,
  );
  assert.deepEqual(
    importPackageFile(exportPackageFile(d)).draft.sheet,
    d.sheet,
  );
});

test("calculated life preserves damage when Constitution changes and does not refill on rerender", () => {
  const d = fiveE();
  let state = initialTestState(d);
  state = adjustVitalResource("pv", 10, "damage", d, state);
  assert.equal(state.resources.pv, 22);
  state = setTestField("con", 16, d, state);
  assert.equal(getResourceMaximum("pv", d, state), 37);
  assert.equal(state.resources.pv, 27);
  assert.equal(setTestField("con", 16, d, state).resources.pv, 27);
  assert.equal(
    adjustVitalResource("pv", 100, "heal", d, state).resources.pv,
    37,
  );
});

test("temporary absorption is a package binding and never mutates the input", () => {
  const d = fiveE(),
    state = initialTestState(d);
  state.fields.pv_temporarios = 5;
  const absorbed = adjustVitalResource(
    "pv",
    8,
    "damage",
    d,
    state,
    "pv_temporarios",
    true,
  );
  assert.equal(absorbed.resources.pv, 29);
  assert.equal(absorbed.fields.pv_temporarios, 0);
  assert.equal(state.fields.pv_temporarios, 5);
  assert.equal(state.resources.pv, 32);
  assert.equal(
    adjustVitalResource("pv", 8, "damage", d, state, "pv_temporarios", false)
      .resources.pv,
    24,
  );
  assert.throws(() => adjustVitalResource("pv", -1, "damage", d, state));
});

test("training changes and level-dependent slots use package formulas", () => {
  const d = fiveE();
  let state = initialTestState(d);
  state = setTestField("arcanismo_grau", 2, d, state);
  assert.equal(evaluateRuleFormula("field.arcanismo_bonus", d, state), 9);
  state.resources.slots_3 = 1;
  state = setTestField("nv_mago", 6, d, state);
  assert.equal(getResourceMaximum("slots_3", d, state), 3);
  assert.equal(state.resources.slots_3, 2);
});

test("roll alternatives are references, independent of names or dice size", () => {
  const d = fiveE(),
    state = initialTestState(d),
    base = d.rolls.find((r) => r.id === "teste_str");
  const advantage = resolveRollVariant(base, "advantage", d);
  assert.equal(rollRule(advantage, d, state, [3, 18]).total, 17);
  assert.equal(resolveRollVariant(base, "_default", d), base);
  assert.equal(
    resolveRollVariant(
      d.rolls.find((r) => r.id === "dano_arma"),
      "advantage",
      d,
    ).id,
    "dano_arma",
  );
});

test("unknown bindings and cyclic resource maxima prevent release", () => {
  const d = fiveE();
  d.sheet.blocks.find((b) => b.type === "attributes").items[0].scoreFieldId =
    "absent";
  assert.ok(validatePackage(d).some((i) => i.includes("absent")));
  const simple = createRulePackage("pool", "Author").draft;
  simple.resources[0].maximumFormula = "resource.breath.maximum + 1";
  assert.ok(validatePackage(simple).some((i) => i.includes("circular")));
});

test("untrusted composition shapes are rejected while old files without layouts remain importable", () => {
  const d = fiveE(),
    file = JSON.parse(exportPackageFile(d));
  file.definition.sheet.blocks[0].type = "executeJavascript";
  assert.throws(() => importPackageFile(JSON.stringify(file)), /Composição/);
  delete file.definition.sheet;
  assert.ok(importPackageFile(JSON.stringify(file)).draft);
});

test("all templates validate, including a classless success-pool system", () => {
  for (const template of ["blank", "d20", "pool"])
    assert.deepEqual(
      validatePackage(createRulePackage(template, "Author").draft),
      [],
    );
});

test("derived values use the package's fields and react to edited test values", () => {
  const d = createRulePackage("d20", "Author").draft,
    state = initialTestState(d);
  assert.equal(
    evaluateRuleFormula("field.str_mod + field.proficiency", d, state),
    4,
  );
  state.fields.str = 18;
  state.fields.level = 5;
  assert.equal(
    evaluateRuleFormula("field.str_mod + field.proficiency", d, state),
    7,
  );
});

test("sum and keep-highest/lowest interpret the same physical dice differently", () => {
  const d = createRulePackage("d20", "Author").draft,
    state = initialTestState(d);
  const base = { ...d.rolls[0], count: "2", modifier: "0" };
  assert.equal(rollRule(base, d, state, [4, 19]).total, 23);
  assert.equal(
    rollRule({ ...base, mode: "highest" }, d, state, [4, 19]).total,
    19,
  );
  assert.equal(
    rollRule({ ...base, mode: "lowest" }, d, state, [4, 19]).total,
    4,
  );
});

test("success pools count successful faces instead of summing them", () => {
  const d = createRulePackage("pool", "Author").draft,
    state = initialTestState(d);
  assert.deepEqual(rollRule(d.rolls[0], d, state, [5, 2, 6]), {
    dice: [5, 2, 6],
    modifier: 0,
    total: 2,
    success: true,
  });
});

test("invalid physical results or dice counts are rejected", () => {
  const d = createRulePackage("pool", "Author").draft,
    state = initialTestState(d);
  for (const dice of [[6], [5, 6, 7], [5, NaN, 3], [5.5, 2, 3]])
    assert.throws(() => rollRule(d.rolls[0], d, state, dice));
  for (const count of ["0", "101", "1.5"])
    assert.throws(() => rollRule({ ...d.rolls[0], count }, d, state));
});

test("actions resolve rolls and resource costs without mutating the input state", () => {
  const d = createRulePackage("pool", "Author").draft,
    state = initialTestState(d);
  const resolved = executeTestAction(d.actions[0], d, state, [5, 2, 6]);
  assert.equal(resolved.state.resources.breath, 5);
  assert.equal(state.resources.breath, 6);
  assert.equal(resolved.result.total, 2);
});

test("a failed roll expression never consumes resources", () => {
  const d = createRulePackage("pool", "Author").draft,
    state = initialTestState(d);
  d.rolls[0].modifier = "field.unknown";
  assert.throws(() => executeTestAction(d.actions[0], d, state, [5, 2, 6]));
  assert.equal(state.resources.breath, 6);
});

test("insufficient resources reject an action before rolling", () => {
  const d = createRulePackage("pool", "Author").draft,
    state = initialTestState(d);
  state.resources.breath = 0;
  assert.throws(
    () =>
      executeTestAction(d.actions[0], d, state, undefined, () => {
        throw new Error("Should not roll");
      }),
    /insuficiente/,
  );
});

test("circular formulas are reported without recursing indefinitely", () => {
  const d = createRulePackage("d20", "Author").draft;
  d.fields.find((f) => f.id === "str_mod").formula = "field.proficiency";
  d.fields.find((f) => f.id === "proficiency").formula = "field.str_mod";
  assert.ok(validatePackage(d).some((issue) => issue.includes("circular")));
});

test("dangling action references prevent release", () => {
  const pack = createRulePackage("pool", "Author");
  pack.draft.rolls = [];
  assert.throws(() => releasePackage(pack, "1.0.0"), /rolagem não encontrada/);
});

test("releases preserve immutable snapshots and enforce increasing unique versions", () => {
  const original = createRulePackage("pool", "Author");
  const pack = releasePackage(original, "1.0.0");
  assert.equal(original.releases.length, 0);
  pack.draft.name = "Changed draft";
  assert.notEqual(pack.releases[0].definition.name, pack.draft.name);
  assert.throws(() => releasePackage(pack, "1.0.0"), /já existe/);
  assert.throws(() => releasePackage(pack, "0.9.0"), /maior/);
  assert.throws(() => releasePackage(pack, "latest"), /1.0.0/);
  assert.equal(releasePackage(pack, "1.0.1").releases.length, 2);
});

test("JSON export/import round trips definitions with a new identity and no release history", () => {
  const pack = releasePackage(createRulePackage("d20", "Author"), "1.0.0");
  const imported = importPackageFile(exportPackageFile(pack.draft));
  assert.deepEqual(imported.draft, pack.draft);
  assert.notEqual(imported.id, pack.id);
  assert.deepEqual(imported.releases, []);
  assert.notEqual(duplicatePackage(pack).id, pack.id);
});

test("malformed imports, unsupported schemas and oversized files are rejected", () => {
  assert.throws(() => importPackageFile("{"), /JSON/);
  assert.throws(() => importPackageFile("null"), /Formato/);
  assert.throws(
    () => importPackageFile('{"format":"rpg.rule-package","schemaVersion":2}'),
    /Formato/,
  );
  const raw = JSON.parse(
    exportPackageFile(createRulePackage("blank", "Author").draft),
  );
  raw.definition.fields = [null];
  assert.throws(() => importPackageFile(JSON.stringify(raw)), /inválida/);
  assert.throws(() => importPackageFile("x".repeat(2_000_001)), /2 MB/);
});

test("saved packages are isolated per user and reload with snapshots intact", () => {
  const data = new Map(),
    storage = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
    };
  const pack = releasePackage(createRulePackage("pool", "Author"), "1.0.0");
  savePackages(storage, "alice", [pack]);
  assert.deepEqual(loadPackages(storage, "alice"), [pack]);
  assert.deepEqual(loadPackages(storage, "bob"), []);
  assert.notEqual(packageStorageKey("alice"), packageStorageKey("bob"));
});

test("storage failures and corrupt data propagate without overwriting originals", () => {
  assert.throws(
    () =>
      savePackages(
        {
          setItem() {
            throw new Error("Quota exceeded");
          },
        },
        "alice",
        [],
      ),
    /Quota/,
  );
  assert.throws(() => loadPackages({ getItem: () => "not-json" }, "alice"));
});

test("an invalid draft shape cannot overwrite a readable local collection", () => {
  const pack = createRulePackage("pool", "Author");
  let saved;
  const storage = {
    setItem: (_key, value) => {
      saved = value;
    },
  };
  savePackages(storage, "alice", [pack]);
  const original = saved;
  pack.draft.resources[0].maximum = Infinity;
  assert.throws(() => savePackages(storage, "alice", [pack]), /inválida/);
  assert.equal(saved, original);
});

test("complete 5e template exposes all character tabs and shares item and spell data across views", () => {
  const d = fiveE();
  assert.deepEqual(
    sheetPages(d).map((p) => p.label),
    [
      "Ficha",
      "Habilidades",
      "Magias",
      "Equipamento",
      "Inventário",
      "Raça",
      "Perfil",
      "Proficiências",
      "Classe customizada",
    ],
  );
  const blocks = flattenSheetBlocks(d.sheet.blocks);
  const inventory = blocks.find((b) => b.id === "inventory_page");
  const equipped = blocks.find((b) => b.id === "equipped_view");
  assert.equal(inventory.collectionId, equipped.collectionId);
  assert.equal(equipped.filter.key, "equipped");
  assert.equal(
    blocks.find((b) => b.id === "spells_page").collectionId,
    blocks.find((b) => b.id === "spells_game").collectionId,
  );
  assert.equal(blocks.find((b) => b.id === "game_tools").layout, "tabs");
  assert.deepEqual(validatePackage(d), []);
  assert.deepEqual(importPackageFile(exportPackageFile(d)).draft, d);
});

test("collection edits are isolated from the template and survive other character operations", () => {
  const d = fiveE(),
    original = structuredClone(d);
  const collection = d.collections.find((c) => c.id === "items_list");
  const state = initialTestState(d);
  const rows = structuredClone(getCollectionItems(collection.id, d, state));
  rows.find((r) => r.id === "backpack").values.equipped = true;
  rows.find((r) => r.id === "supplies").values.quantity = 3;
  let next = setTestCollectionItems(collection.id, rows, d, state);
  rows[0].values.quantity = 999;
  assert.equal(
    getCollectionItems(collection.id, d, next).find((r) => r.id === "backpack")
      .values.equipped,
    true,
  );
  assert.notEqual(
    getCollectionItems(collection.id, d, next)[0].values.quantity,
    999,
  );
  assert.equal(
    getCollectionItems(collection.id, d, state).find((r) => r.id === "backpack")
      .values.equipped,
    false,
  );
  next = setTestField("con", 16, d, next);
  const used = executeTestAction(
    d.actions.find((a) => a.id === "conjurar_1"),
    d,
    next,
  );
  assert.equal(used.state.resources.slots_1, next.resources.slots_1 - 1);
  assert.equal(
    getCollectionItems(collection.id, d, used.state).find(
      (r) => r.id === "supplies",
    ).values.quantity,
    3,
  );
  assert.deepEqual(d, original);
});

test("list records enforce column types and limits before changing entity state", () => {
  const d = fiveE(),
    state = initialTestState(d),
    c = d.collections.find((c) => c.id === "items_list");
  const row = newCollectionItem(c);
  let next = setTestCollectionItems(
    c.id,
    [...getCollectionItems(c.id, d, state), row],
    d,
    state,
  );
  assert.equal(getCollectionItems(c.id, d, next).length, c.initial.length + 1);
  const invalid = structuredClone(getCollectionItems(c.id, d, next));
  invalid.at(-1).values.quantity = -1;
  assert.throws(
    () => setTestCollectionItems(c.id, invalid, d, next),
    /incompatíveis/,
  );
  invalid.at(-1).values.quantity = "2";
  assert.throws(
    () => setTestCollectionItems(c.id, invalid, d, next),
    /incompatíveis/,
  );
  assert.equal(getCollectionItems(c.id, d, next).at(-1).values.quantity, 1);
  next = setTestCollectionItems(
    c.id,
    getCollectionItems(c.id, d, next).filter((r) => r.id !== row.id),
    d,
    next,
  );
  assert.equal(getCollectionItems(c.id, d, next).length, c.initial.length);
});

test("page ordering and removal preserve component ownership and content", () => {
  let d = addCanvasComponent(
    createRulePackage("blank", "Author").draft,
    "text",
  ).definition;
  const firstId = d.sheet.blocks[0].id;
  const added = addSheetPage(d, "Inventário");
  d = added.definition;
  const record = addCanvasComponent(d, "collection", undefined, added.pageId);
  d = record.definition;
  d = reorderSheetPage(d, added.pageId, -1);
  assert.equal(sheetPages(d)[0].id, added.pageId);
  assert.equal(findSheetBlock(d.sheet.blocks, firstId).pageId, "main");
  d = removeSheetPage(d, added.pageId);
  assert.equal(sheetPages(d)[0].id, "main");
  assert.equal(findSheetBlock(d.sheet.blocks, record.blockId).pageId, "main");
  assert.equal(d.sheet.blocks.length, 2);
  assert.deepEqual(validatePackage(d), []);
  assert.throws(() => removeSheetPage(d, "main"), /pelo menos/);
});

test("malformed collection definitions, missing actions and invalid tab metadata are rejected", () => {
  const d = fiveE();
  d.collections[0].initial[0].values.action = "does_not_exist";
  assert.ok(
    validatePackage(d).some((issue) => issue.includes("does_not_exist")),
  );
  d.collections[0].initial[0].values.marked = "yes";
  assert.throws(() => importPackageFile(exportPackageFile(d)), /incompatíveis/);
  const second = fiveE();
  second.sheet.pages[1].id = second.sheet.pages[0].id;
  assert.throws(
    () => importPackageFile(exportPackageFile(second)),
    /Composição/,
  );
  const third = fiveE();
  findSheetBlock(third.sheet.blocks, "inventory_page").quantityKey = "name";
  assert.ok(
    validatePackage(third).some((issue) => issue.includes("incompatível")),
  );
});

// Constructed using the same primitives exposed by the editor, starting from blank.
function blankLifeComposition() {
  let d = createRulePackage("blank", "Author").draft;
  const group = addCanvasComponent(d, "group");
  d = group.definition;
  const ids = {};
  for (const [name, initial] of [
    ["Atual", 20],
    ["Máximo", 30],
    ["Temporária", 0],
  ]) {
    const created = addCanvasComponent(d, "text", group.blockId);
    d = created.definition;
    findSheetBlock(d.sheet.blocks, created.blockId).title = name;
    d = bindNewTextValue(d, created.blockId);
    const fieldId = findSheetBlock(d.sheet.blocks, created.blockId).fieldId;
    const field = d.fields.find((f) => f.id === fieldId);
    field.name = name;
    field.initial = initial;
    ids[name] = fieldId;
  }
  const bar = addCanvasComponent(d, "resource", group.blockId);
  d = bar.definition;
  Object.assign(findSheetBlock(d.sheet.blocks, bar.blockId), {
    currentFieldId: ids.Atual,
    maximumFieldId: ids["Máximo"],
    display: "bar",
  });
  function menu(title, options) {
    const created = addCanvasComponent(d, "button", group.blockId);
    d = created.definition;
    Object.assign(findSheetBlock(d.sheet.blocks, created.blockId), {
      title,
      menu: { title, submitLabel: "Aplicar", inputs: [] },
    });
    d = addButtonMenuInput(d, created.blockId, "number");
    d = addButtonMenuInput(d, created.blockId, "select");
    const block = findSheetBlock(d.sheet.blocks, created.blockId);
    block.menu.inputs[1].options = options.map((label, value) => ({
      label,
      value,
    }));
    return block;
  }
  const heal = menu("Curar", ["Normal", "Temporária"]);
  const hq = heal.menu.inputs[0].fieldId,
    ht = heal.menu.inputs[1].fieldId;
  heal.effects = [
    {
      type: "field",
      fieldId: ids.Atual,
      operation: "add",
      value: `field.${hq}`,
      minimum: "0",
      maximum: `field.${ids["Máximo"]}`,
      when: { fieldId: ht, equals: 0 },
    },
    {
      type: "field",
      fieldId: ids["Temporária"],
      operation: "atLeast",
      value: `field.${hq}`,
      minimum: "0",
      when: { fieldId: ht, equals: 1 },
    },
  ];
  // Adding another component clones the definition, so return its final nodes.
  const damage = menu("Dar dano", ["Corte", "Fogo"]);
  const dq = damage.menu.inputs[0].fieldId,
    dt = damage.menu.inputs[1].fieldId;
  damage.effects = [
    {
      type: "field",
      fieldId: dq,
      operation: "set",
      value: `floor(field.${dq} / 2)`,
      when: { fieldId: dt, equals: 1 },
    },
    {
      type: "field",
      fieldId: ids.Atual,
      operation: "subtract",
      value: `max(0, field.${dq} - field.${ids["Temporária"]})`,
      minimum: "0",
    },
    {
      type: "field",
      fieldId: ids["Temporária"],
      operation: "subtract",
      value: `field.${dq}`,
      minimum: "0",
    },
  ];
  return {
    d,
    ids,
    bar: findSheetBlock(d.sheet.blocks, bar.blockId),
    heal: findSheetBlock(d.sheet.blocks, heal.id),
    damage,
  };
}
const menuValues = (block, quantity, type) => ({
  [block.menu.inputs[0].fieldId]: quantity,
  [block.menu.inputs[1].fieldId]: type,
});

test("legacy single-quantity buttons still submit through the shared interaction runner", () => {
  const d = fiveE();
  const block = flattenSheetBlocks(d.sheet.blocks).find(
    (b) => b.type === "button" && b.prompt,
  );
  assert.ok(block);
  const state = initialTestState(d);
  const expected = executeSheetButton(
    block.effects,
    d,
    setTestField(block.prompt.fieldId, 5, d, state),
  );
  assert.deepEqual(
    executeSheetInteraction(block, d, state, { [block.prompt.fieldId]: 5 }),
    expected,
  );
});

test("blank canvas can compose life from three texts, a field-backed bar, and two generic menu buttons", () => {
  const { d, ids, bar, heal, damage } = blankLifeComposition();
  assert.deepEqual(validatePackage(d), []);
  assert.equal(d.sheet.blocks[0].type, "container");
  assert.equal(d.sheet.blocks[0].children.length, 6);
  assert.deepEqual(
    d.sheet.blocks[0].children.map((b) => b.type),
    ["text", "text", "text", "resource", "button", "button"],
  );
  const state = initialTestState(d);
  assert.deepEqual(getSheetResourceValues(bar, d, state), {
    current: 20,
    maximum: 30,
  });
  const changed = executeSheetInteraction(
    damage,
    d,
    state,
    menuValues(damage, 8, 0),
  ).state;
  assert.equal(changed.fields[ids.Atual], 12);
  assert.deepEqual(getSheetResourceValues(bar, d, changed), {
    current: 12,
    maximum: 30,
  });
  assert.deepEqual(changed.resources, state.resources); // No second health balance.
  assert.equal(componentSources(d, bar).fields.length, 2);
  assert.equal(componentSources(d, bar).resources.length, 0);
  assert.ok(
    componentSources(d, heal).fields.some((f) => f.id === ids["Máximo"]),
  );
  assert.deepEqual(importPackageFile(exportPackageFile(d)).draft, d);
});

test("normal healing caps at maximum and temporary healing keeps the largest value without healing life", () => {
  const { d, ids, heal } = blankLifeComposition();
  let state = initialTestState(d);
  state = executeSheetInteraction(heal, d, state, menuValues(heal, 5, 1)).state;
  state = executeSheetInteraction(heal, d, state, menuValues(heal, 3, 1)).state;
  assert.equal(state.fields[ids["Temporária"]], 5);
  assert.equal(state.fields[ids.Atual], 20);
  state = executeSheetInteraction(heal, d, state, menuValues(heal, 9, 1)).state;
  assert.equal(state.fields[ids["Temporária"]], 9);
  state = executeSheetInteraction(
    heal,
    d,
    state,
    menuValues(heal, 100, 0),
  ).state;
  assert.equal(state.fields[ids.Atual], 30);
  assert.equal(state.fields[ids["Temporária"]], 9);
});

test("ordered rules absorb temporary points, apply overflow and never go below zero", () => {
  const { d, ids, damage } = blankLifeComposition();
  const initial = setTestField(ids["Temporária"], 5, d, initialTestState(d));
  const original = structuredClone(initial);
  let state = executeSheetInteraction(
    damage,
    d,
    initial,
    menuValues(damage, 3, 0),
  ).state;
  assert.equal(state.fields[ids.Atual], 20);
  assert.equal(state.fields[ids["Temporária"]], 2);
  state = executeSheetInteraction(
    damage,
    d,
    initial,
    menuValues(damage, 8, 0),
  ).state;
  assert.equal(state.fields[ids.Atual], 17);
  assert.equal(state.fields[ids["Temporária"]], 0);
  state = executeSheetInteraction(
    damage,
    d,
    state,
    menuValues(damage, 100, 0),
  ).state;
  assert.equal(state.fields[ids.Atual], 0);
  assert.deepEqual(initial, original);
});

test("damage types and their rules belong to menu configuration, including mitigation before absorption", () => {
  const { d, ids, damage } = blankLifeComposition();
  const initial = setTestField(ids["Temporária"], 5, d, initialTestState(d));
  const fire = executeSheetInteraction(
    damage,
    d,
    initial,
    menuValues(damage, 9, 1),
  ).state;
  assert.equal(fire.fields[ids.Atual], 20);
  assert.equal(fire.fields[ids["Temporária"]], 1); // floor(9/2) absorbed by temporary points.
  const cut = executeSheetInteraction(
    damage,
    d,
    initial,
    menuValues(damage, 9, 0),
  ).state;
  assert.equal(cut.fields[ids.Atual], 16);
  damage.menu.inputs[1].options[1].label = "Um tipo inventado";
  assert.deepEqual(
    executeSheetInteraction(damage, d, initial, menuValues(damage, 9, 1)).state,
    fire,
  );
});

test("menu submissions validate choices and amounts and roll back input fields and earlier effects on failure", () => {
  const { d, ids, damage } = blankLifeComposition();
  const initial = initialTestState(d),
    original = structuredClone(initial);
  for (const values of [
    menuValues(damage, -1, 0),
    menuValues(damage, NaN, 0),
    menuValues(damage, 5, 99),
    {},
  ])
    assert.throws(() => executeSheetInteraction(damage, d, initial, values));
  damage.effects.push({
    type: "field",
    fieldId: ids.Atual,
    operation: "set",
    value: "field.does_not_exist",
  });
  assert.throws(() =>
    executeSheetInteraction(damage, d, initial, menuValues(damage, 8, 0)),
  );
  assert.deepEqual(initial, original);
});

test("field-backed bars react to changed or calculated maxima without resetting current life", () => {
  const { d, ids, bar } = blankLifeComposition();
  const state = setTestField(ids["Máximo"], 45, d, initialTestState(d));
  assert.deepEqual(getSheetResourceValues(bar, d, state), {
    current: 20,
    maximum: 45,
  });
  const maximum = d.fields.find((f) => f.id === ids["Máximo"]);
  maximum.type = "formula";
  maximum.formula = `field.${ids.Atual} + 10`;
  assert.deepEqual(getSheetResourceValues(bar, d, state), {
    current: 20,
    maximum: 30,
  });
});

test("unsafe menu definitions and dangling bar and condition bindings are rejected", () => {
  const { d, bar, damage } = blankLifeComposition();
  const bad = structuredClone(d);
  const menu = findSheetBlock(bad.sheet.blocks, damage.id).menu;
  menu.inputs[1].options[1].value = menu.inputs[1].options[0].value;
  assert.throws(() => parsePackageDefinition(bad), /inválida/);
  menu.inputs[1].options[1].value = 1;
  menu.inputs[0].max = -1;
  assert.throws(() => parsePackageDefinition(bad), /inválida/);
  bar.currentFieldId = "missing_current";
  damage.effects[0].when.fieldId = "missing_condition";
  const issues = validatePackage(d).join(" ");
  assert.match(issues, /missing_current/);
  assert.match(issues, /missing_condition/);
});

test("selected sibling texts can share an equal-width row while the bar and buttons remain outside", () => {
  const { d, bar } = blankLifeComposition();
  const original = structuredClone(d);
  const parent = d.sheet.blocks[0];
  const ids = parent.children.filter((b) => b.type === "text").map((b) => b.id);
  const next = wrapChildrenInRow(d, parent.id, ids);
  const children = next.sheet.blocks[0].children;
  assert.equal(children[0].flow, "row");
  assert.deepEqual(
    children[0].children.map((b) => b.id),
    ids,
  );
  assert.equal(children[1].id, bar.id);
  assert.deepEqual(
    children.slice(1).map((b) => b.type),
    ["resource", "button", "button"],
  );
  assert.deepEqual(next.fields, d.fields);
  assert.deepEqual(next.resources, d.resources);
  assert.deepEqual(importPackageFile(exportPackageFile(next)).draft, next);
  assert.deepEqual(validatePackage(next), []);
  assert.deepEqual(d, original);
});

test("wrapping cannot pull descendants from another parent or exceed supported nesting", () => {
  const { d } = blankLifeComposition();
  const parent = d.sheet.blocks[0];
  assert.throws(() =>
    wrapChildrenInRow(d, parent.id, [parent.children[0].id, "missing"]),
  );
  let root = { ...parent, children: parent.children.slice(0, 2) };
  const target = root.id;
  for (let level = 0; level < 6; level++)
    root = { ...parent, id: `outer_${level}`, children: [root] };
  const nested = { ...d, sheet: { version: 1, blocks: [root] } };
  assert.throws(
    () =>
      wrapChildrenInRow(
        nested,
        target,
        parent.children.slice(0, 2).map((b) => b.id),
      ),
    /Composição/,
  );
});

test("explicit widths retain twelfth precision inside a two-column group", () => {
  const text = {
    id: "text",
    type: "text",
    title: "Valor",
    text: "20",
    width: "third",
  };
  assert.equal(blockGridSpan(text, 2), 6); // Legacy automatic layout stays unchanged.
  assert.equal(blockGridSpan({ ...text, span: 4 }, 2), 4);
  assert.equal(blockGridSpan({ ...text, span: 3 }, 2), 3);
  assert.equal(blockGridSpan({ ...text, span: 5 }, 1), 5);
  assert.equal(widthPercentToSpan(33.333), 4);
  assert.equal(widthPercentToSpan(50), 6);
  assert.equal(widthPercentToSpan(100), 12);
  for (const bad of [0, -1, 101, NaN])
    assert.throws(() => widthPercentToSpan(bad));
});
