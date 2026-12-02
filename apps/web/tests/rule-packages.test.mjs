import test from "node:test";
import assert from "node:assert/strict";
import { createRulePackage } from "../src/features/rule-packages/model.ts";
import {
  evaluateRuleFormula,
  executeTestAction,
  initialTestState,
  rollRule,
  validatePackage,
} from "../src/features/rule-packages/runtime.ts";
import {
  duplicatePackage,
  exportPackageFile,
  importPackageFile,
  loadPackages,
  packageStorageKey,
  releasePackage,
  savePackages,
} from "../src/features/rule-packages/persistence.ts";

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
  const storage = { setItem: (_key, value) => { saved = value; } };
  savePackages(storage, "alice", [pack]);
  const original = saved;
  pack.draft.resources[0].maximum = Infinity;
  assert.throws(() => savePackages(storage, "alice", [pack]), /inválida/);
  assert.equal(saved, original);
});
