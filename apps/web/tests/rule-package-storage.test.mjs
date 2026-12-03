import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { createRulePackage, newRuleId } from "../src/features/rule-packages/model.ts";
import { packageStorageKey, releasePackage } from "../src/features/rule-packages/persistence.ts";
import { IndexedPackageRepository } from "../src/features/rule-packages/packageStorage.ts";
import { PackageLibrarySession } from "../src/features/rule-packages/packageLibrary.ts";

function fixture() {
  const data = new Map();
  const legacy = {
    getItem: (key) => data.get(key) ?? null,
    removeItem: (key) => data.delete(key),
    setItem: () => { throw new DOMException("Full", "QuotaExceededError"); },
  };
  const factory = new IDBFactory();
  const repository = new IndexedPackageRepository(() => factory, () => legacy);
  return { data, legacy, factory, repository };
}

function defer() {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

test("migrates legacy drafts and released snapshots despite localStorage quota, preserving other owners and keys", async () => {
  const { data, repository, factory, legacy } = fixture();
  const pack = releasePackage(createRulePackage("pool", "Alice"), "1.0.0");
  pack.draft.name = "Current draft";
  const other = JSON.stringify({ schemaVersion: 1, packages: [createRulePackage("blank", "Bob")] });
  data.set(packageStorageKey("alice"), JSON.stringify({ schemaVersion: 1, packages: [pack] }));
  data.set(packageStorageKey("bob"), other);
  data.set("unrelated", "keep");
  const loaded = await repository.load("alice");
  assert.deepEqual(loaded.packages, [pack]);
  assert.equal(data.has(packageStorageKey("alice")), false);
  assert.equal(data.get(packageStorageKey("bob")), other);
  assert.equal(data.get("unrelated"), "keep");
  await repository.close();
  const reopened = new IndexedPackageRepository(() => factory, () => legacy);
  assert.deepEqual(await reopened.load("alice"), loaded);
  assert.notDeepEqual((await reopened.load("bob")).packages, [pack]);
  await reopened.close();
});

test("stores a full 5e library larger than the former localStorage budget and reloads all versions", async () => {
  const { repository } = fixture();
  const definition = JSON.parse(readFileSync(new URL("../src/features/rule-packages/examples/fantasia-5e.json", import.meta.url), "utf8")).definition;
  const pack = { ...createRulePackage("blank", "Alice"), draft: definition };
  pack.releases = Array.from({ length: 80 }, (_, i) => ({
    version: `1.0.${i}`, createdAt: pack.updatedAt, definition: structuredClone(definition),
  }));
  assert.ok(JSON.stringify(pack).length > 5_000_000);
  const empty = await repository.load("alice");
  const saved = await repository.save("alice", [pack], empty.revision);
  assert.deepEqual(await repository.load("alice"), saved);
  assert.equal(saved.packages[0].releases.length, 80);
  await repository.close();
});

test("an aborted migration leaves the legacy copy intact and can be retried", async () => {
  const { data, repository } = fixture();
  const original = JSON.stringify({ schemaVersion: 1, packages: [createRulePackage("pool", "Alice")] });
  data.set(packageStorageKey("alice"), original);
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    const request = put.apply(this, args);
    request.addEventListener("success", () => this.transaction.abort());
    return request;
  };
  try { await assert.rejects(repository.load("alice")); }
  finally { IDBObjectStore.prototype.put = put; }
  assert.equal(data.get(packageStorageKey("alice")), original);
  assert.equal((await repository.load("alice")).packages.length, 1);
  assert.equal(data.has(packageStorageKey("alice")), false);
  await repository.close();
});

test("failed saves are atomic and stale tabs cannot overwrite a newer snapshot", async () => {
  const { repository } = fixture();
  const initial = await repository.load("alice");
  const pack = createRulePackage("blank", "Alice");
  const saved = await repository.save("alice", [pack], initial.revision);
  await assert.rejects(repository.save("alice", [], initial.revision), /outra aba/);
  assert.deepEqual(await repository.load("alice"), saved);
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function () { throw new DOMException("Full", "QuotaExceededError"); };
  try { await assert.rejects(repository.save("alice", [], saved.revision), { name: "QuotaExceededError" }); }
  finally { IDBObjectStore.prototype.put = put; }
  assert.deepEqual(await repository.load("alice"), saved);
  assert.deepEqual((await repository.load("bob")).packages, []);
  await repository.close();
});

test("unreadable legacy data is preserved and never replaced with an empty library", async () => {
  const { data, repository } = fixture();
  data.set(packageStorageKey("alice"), "broken-json");
  await assert.rejects(repository.load("alice"));
  assert.equal(data.get(packageStorageKey("alice")), "broken-json");
  data.set(packageStorageKey("alice"), JSON.stringify({ schemaVersion: 1, packages: [createRulePackage("blank", "Alice")] }));
  assert.equal((await repository.load("alice")).packages.length, 1);
  await repository.close();
});

test("concurrent migration initializes once without losing packages", async () => {
  const { data, repository, factory, legacy } = fixture();
  const pack = createRulePackage("blank", "Alice");
  data.set(packageStorageKey("alice"), JSON.stringify({ schemaVersion: 1, packages: [pack] }));
  const other = new IndexedPackageRepository(() => factory, () => legacy);
  const [a, b] = await Promise.all([repository.load("alice"), other.load("alice")]);
  assert.deepEqual(a, b);
  assert.deepEqual(a.packages, [pack]);
  await repository.close();
  await other.close();
});

test("loading failure offers legacy recovery for export, blocks writes and retries without data loss", async () => {
  const { data, legacy } = fixture();
  const pack = createRulePackage("pool", "Alice");
  data.set(packageStorageKey("alice"), JSON.stringify({ schemaVersion: 1, packages: [pack] }));
  let available = false;
  const factory = new IDBFactory();
  const repository = new IndexedPackageRepository(() => {
    if (!available) throw new DOMException("Blocked", "SecurityError");
    return factory;
  }, () => legacy);
  const session = new PackageLibrarySession(repository, "alice");
  assert.equal(session.getSnapshot().status, "loading");
  assert.equal(session.edit([]), false);
  await session.initialize();
  assert.equal(session.getSnapshot().canEdit, false);
  assert.deepEqual(session.getSnapshot().packages, [pack]);
  assert.match(session.getSnapshot().error, /bloqueou/);
  assert.equal(session.edit([]), false);
  available = true;
  await session.retry();
  assert.equal(session.getSnapshot().status, "saved");
  assert.deepEqual(session.getSnapshot().packages, [pack]);
  await repository.close();
});

test("rapid edits during an in-flight save retain the latest draft and finish in order", async () => {
  const writes = [];
  const first = defer();
  const repository = {
    load: async () => ({ packages: [], revision: 1 }), recoverLegacy: () => [],
    save: async (_owner, packages, revision) => {
      writes.push({ packages: structuredClone(packages), revision });
      if (writes.length === 1) await first.promise;
      return { packages, revision: revision + 1 };
    },
  };
  const session = new PackageLibrarySession(repository, "alice");
  await session.initialize();
  const pack = createRulePackage("blank", "Alice");
  session.edit([pack]);
  const flushing = session.flush();
  const updated = { ...pack, draft: { ...pack.draft, name: "Newest draft" } };
  session.edit([updated]);
  assert.equal(session.getSnapshot().unsaved, true);
  assert.equal(session.getSnapshot().packages[0].draft.name, "Newest draft");
  first.resolve();
  await flushing;
  assert.equal(writes.length, 2);
  assert.equal(writes[1].revision, 2);
  assert.equal(writes[1].packages[0].draft.name, "Newest draft");
  assert.equal(session.getSnapshot().status, "saved");
  assert.equal(session.getSnapshot().unsaved, false);
  assert.equal(session.getSnapshot().packages[0].draft.name, "Newest draft");
  await session.flush();
});

test("quota failure keeps all unsaved edits in memory and retry saves the latest version", async () => {
  let fail = true, persisted;
  const session = new PackageLibrarySession({
    load: async () => ({ packages: [], revision: 1 }), recoverLegacy: () => [],
    save: async (_owner, packages, revision) => {
      if (fail) throw new DOMException("sensitive internal key", "QuotaExceededError");
      persisted = packages;
      return { packages, revision: revision + 1 };
    },
  }, "alice");
  await session.initialize();
  const pack = createRulePackage("blank", "Alice");
  session.edit([pack]);
  await session.flush();
  assert.equal(session.getSnapshot().status, "error");
  assert.equal(session.getSnapshot().unsaved, true);
  assert.deepEqual(session.getSnapshot().packages, [pack]);
  assert.match(session.getSnapshot().error, /sem espaço/);
  assert.doesNotMatch(session.getSnapshot().error, /sensitive/);
  const additional = { ...pack, id: newRuleId() };
  session.edit((current) => [...current, additional]);
  fail = false;
  await session.retry();
  assert.deepEqual(persisted, [pack, additional]);
  assert.equal(session.getSnapshot().status, "saved");
  assert.equal(session.getSnapshot().error, "");
});
