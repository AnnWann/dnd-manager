import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createRequire } from "node:module"
const require = createRequire(import.meta.url)

const root = fileURLToPath(new URL("../../../", import.meta.url))
const built = await build({
  stdin: { contents: `
    export * from "./apps/owlbear-extension/src/importInitiativeTokens";
    export { createInitiativeSession, normalizeInitiativeSession } from "./apps/web/src/models/initiative/Initiative";
    export { createCompendiumCreature } from "./apps/web/src/models/creatures/CompendiumCreature";
    export { OwlbearInitiativeStrip } from "./apps/owlbear-extension/src/OwlbearInitiativeStrip";
    export { createElement } from "react";
    export { renderToStaticMarkup } from "react-dom/server";
  `, loader: "ts", resolveDir: root },
  bundle: true, platform: "node", format: "esm", write: false, jsx: "automatic",
  plugins: [{ name: "node-test-dependencies", setup(b) {
    b.onResolve({ filter: /^react(?:-dom)?(?:\/.*)?$/ }, args => ({ path: pathToFileURL(require.resolve(args.path)).href, external: true }))
    b.onResolve({ filter: /^@owlbear-rodeo\/sdk$/ }, () => ({ path: "sdk", namespace: "mock-obr" }))
    b.onLoad({ filter: /.*/, namespace: "mock-obr" }, () => ({ contents: "export default {}; export const isImage = item => item.type === 'IMAGE';" }))
  } }],
})
const m = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))

const CREATURE = "com.dnd-manager.owlbear/creature-link"
const CHARACTER = "com.dnd-manager.owlbear/character-link"
const CATALOG = "com.dnd-manager.owlbear/compendium-creature"
function entry(id, patch = {}) {
  return { id, name: "Nome secreto", basicName: "Baleeiro", sourceType: "monster", sourceId: "compendium:whaler", initiative: 14, initiativeBonus: 2, order: 0, currentHp: 7, maxHp: 30, hidden: false, conditions: [], ...patch }
}
function setup(entries) {
  let session = m.normalizeInitiativeSession({ ...m.createInitiativeSession(), entries })
  let current = true, sceneReady = true, gm = true
  const items = [], added = [], loaded = [], selected = []
  const creature = m.createCompendiumCreature({ id: "whaler", name: "Baleeiro", size: "Grande", sheetImageUrl: "https://image.test/whaler.png" })
  const services = {
    sessionId: "campaign", isMaster: true, isCurrent: () => current,
    getSession: () => session, creatures: [creature], placeholderUrl: "https://image.test/default.png",
    imageLoader: async url => {
      loaded.push(url)
      return { url, mime: "image/png", width: 600, height: 600 }
    },
    buildImage: (image, grid) => {
      const token = { id: crypto.randomUUID(), image, grid }
      const builder = { build: () => token }
      for (const key of ["name", "layer", "position", "visible", "metadata"]) builder[key] = value => { token[key] = value; return builder }
      return builder
    },
    obr: {
      player: { getRole: async () => gm ? "GM" : "PLAYER", select: async ids => selected.push(ids) },
      scene: {
        isReady: async () => sceneReady, grid: { getDpi: async () => 150 },
        items: { getItems: async () => items, addItems: async tokens => { added.push(...tokens); items.push(...tokens) } },
      },
      viewport: { getWidth: async () => 900, getHeight: async () => 600, inverseTransformPoint: async point => point },
    },
  }
  return { services, items, added, loaded, selected, getSession: () => session, setSession: value => { session = value }, changeScene: () => { current = false }, closeScene: () => { sceneReady = false }, playerRole: () => { gm = false } }
}

test("imports exact instances without changing initiative, HP, resources or order; repeating preserves positioned tokens", async () => {
  const f = setup([entry("a", { imageUrl: "https://image.test/a.png" }), entry("b", { currentHp: 3, creatureFeatureResources: { spell: { used: 1, max: 2 } } })])
  const before = structuredClone(f.getSession())
  assert.deepEqual(await m.importInitiativeTokens({}, f.services), { created: 2, existing: 0, placeholders: 0 })
  assert.deepEqual(f.getSession(), before)
  assert.deepEqual(f.added.map(token => token.metadata[CREATURE].entryId), ["a", "b"])
  assert.ok(f.added.every(token => token.metadata[CATALOG].creatureId === "whaler" && token.grid.dpi === 300))
  assert.ok(f.added.every(token => token.name === "Baleeiro" && token.visible))
  assert.notDeepEqual(f.added[0].position, f.added[1].position)
  f.items[0].position = { x: 12, y: 34 }
  assert.deepEqual(await m.importInitiativeTokens({}, f.services), { created: 0, existing: 2, placeholders: 0 })
  assert.equal(f.added.length, 2)
  assert.deepEqual(f.items[0].position, { x: 12, y: 34 })
  assert.deepEqual(f.getSession(), before)
})

test("a boss with several turns gets one token, including imports requested from a secondary turn", async () => {
  const f = setup([entry("first", { combatantId: "boss" }), entry("second", { combatantId: "boss" }), entry("copy")])
  await m.importInitiativeTokens({ entryId: "second" }, f.services)
  assert.equal(f.added.length, 1)
  assert.equal(f.added[0].metadata[CREATURE].entryId, "first")
  assert.deepEqual(await m.importInitiativeTokens({}, f.services), { created: 1, existing: 1, placeholders: 0 })
  assert.equal(f.added[1].metadata[CREATURE].entryId, "copy")
})

test("existing links to any boss turn and character links are reused, while another campaign's links are ignored", async () => {
  const f = setup([entry("boss-a", { combatantId: "boss" }), entry("boss-b", { combatantId: "boss" }), entry("pc", { sourceType: "character", sourceId: "hero" }), entry("new")])
  f.items.push(
    { id: "old-boss", metadata: { [CREATURE]: { sessionId: "campaign", entryId: "boss-b" } } },
    { id: "old-hero", metadata: { [CHARACTER]: { sessionId: "campaign", characterId: "hero" } } },
    { id: "other", metadata: { [CREATURE]: { sessionId: "other", entryId: "new" } } },
  )
  assert.deepEqual(await m.importInitiativeTokens({}, f.services), { created: 1, existing: 2, placeholders: 0 })
  assert.equal(f.added[0].metadata[CREATURE].entryId, "new")
})

test("new player tokens use character links and hidden entries stay hidden without exposing secret names", async () => {
  const f = setup([entry("pc", { sourceType: "character", sourceId: "hero", customName: "Capitão", imageUrl: "https://image.test/pc.png" }), entry("hidden", { hidden: true })])
  await m.importInitiativeTokens({}, f.services)
  assert.deepEqual(f.added[0].metadata, { [CHARACTER]: { sessionId: "campaign", characterId: "hero" } })
  assert.equal(f.added[0].name, "Capitão")
  assert.equal(f.added[0].grid.dpi, 600)
  assert.equal(f.added[1].visible, false)
  assert.equal(f.added[1].name, "Baleeiro")
  const hidden = setup([entry("a")])
  await m.importInitiativeTokens({ hidden: true }, hidden.services)
  assert.equal(hidden.added[0].visible, false)
  assert.equal(hidden.getSession().entries[0].hidden, false)
})

test("missing art falls back to a standard token, and repeated templates load once", async () => {
  const f = setup([entry("a"), entry("b"), entry("custom", { sourceId: undefined, sourceType: "custom" })])
  assert.deepEqual(await m.importInitiativeTokens({}, f.services), { created: 3, existing: 0, placeholders: 1 })
  assert.deepEqual(f.loaded, ["https://image.test/whaler.png", f.services.placeholderUrl])
  assert.equal(f.added[2].image.url, f.services.placeholderUrl)
})

test("broken initiative portraits fall back to the compendium image", async () => {
  const f = setup([entry("a", { imageUrl: "broken" })])
  const loader = f.services.imageLoader
  f.services.imageLoader = async url => { if (url === "broken") throw Error("404"); return loader(url) }
  assert.equal((await m.importInitiativeTokens({}, f.services)).placeholders, 0)
  assert.equal(f.added[0].image.url, "https://image.test/whaler.png")
})

test("permission denial and closed scenes create nothing", async () => {
  const f = setup([entry("a")]); f.playerRole()
  await assert.rejects(m.importInitiativeTokens({}, f.services), /mestre/)
  const denied = setup([entry("a")]); denied.services.isMaster = false
  await assert.rejects(m.importInitiativeTokens({}, denied.services), /mestre/)
  const closed = setup([entry("a")]); closed.closeScene()
  await assert.rejects(m.importInitiativeTokens({}, closed.services), /Abra uma cena/)
  assert.equal(f.added.length + denied.added.length + closed.added.length, 0)
})

test("changing scenes or replacing combat during image loading cancels before insertion", async () => {
  for (const change of [f => f.changeScene(), f => f.setSession(m.createInitiativeSession())]) {
    const f = setup([entry("a")])
    const loader = f.services.imageLoader
    f.services.imageLoader = async url => { change(f); return loader(url) }
    await assert.rejects(m.importInitiativeTokens({}, f.services), /mudou/)
    assert.equal(f.added.length, 0)
  }
})

test("entries removed during loading are skipped, and concurrent completed imports are detected", async () => {
  const f = setup([entry("a"), entry("b")])
  const loader = f.services.imageLoader
  f.services.imageLoader = async url => {
    f.setSession({ ...f.getSession(), entries: f.getSession().entries.filter(entry => entry.id !== "a") })
    f.items.push({ id: "concurrent", metadata: { [CREATURE]: { sessionId: "campaign", entryId: "b" } } })
    return loader(url)
  }
  assert.equal((await m.importInitiativeTokens({}, f.services)).created, 0)
  assert.equal(f.added.length, 0)
})

test("failed insertion leaves initiative intact, allowing a retry", async () => {
  const f = setup([entry("a")]), before = structuredClone(f.getSession())
  const add = f.services.obr.scene.items.addItems
  f.services.obr.scene.items.addItems = async () => { throw Error("map unavailable") }
  await assert.rejects(m.importInitiativeTokens({}, f.services), /map unavailable/)
  assert.deepEqual(f.getSession(), before)
  f.services.obr.scene.items.addItems = add
  assert.equal((await m.importInitiativeTokens({}, f.services)).created, 1)
})

test("initiative overlay offers import controls only to the master and disables imports while busy", () => {
  const f = setup([entry("a")])
  const props = { session: f.getSession(), isMaster: true, connected: true, rollingEnabled: true, resolveBonus: () => 0, onInitialize: () => true, onOperation: () => true, onBringTokens: () => {} }
  const render = patch => m.renderToStaticMarkup(m.createElement(m.OwlbearInitiativeStrip, { ...props, ...patch }))
  const gm = render({})
  assert.match(gm, /Trazer tokens da iniciativa/)
  assert.match(gm, /Trazer tokens ocultos/)
  assert.doesNotMatch(render({ isMaster: false }), /Trazer tokens/)
  assert.match(render({ tokenImportState: { busy: true, message: "", error: "" } }), /disabled=""[^>]*>Trazendo…/)
  assert.match(render({ tokenImportState: { busy: false, message: "Tokens criados", error: "" } }), /role="status"/)
})
