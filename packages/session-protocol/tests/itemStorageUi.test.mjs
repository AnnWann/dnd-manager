import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
const require = createRequire(import.meta.url)
const built = await build({
  stdin: { contents: `
    export { InventoryGridBoard } from "./apps/web/src/features/characters/inventory/InventoryGridBoard";
    export { EquipmentSummary } from "./apps/web/src/features/characters/equipment/equipmentSummary";
    export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
    export { withQuiverSubcompartments } from "./apps/web/src/models/items/itemCompartments";
  `, loader: "ts", resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
  bundle: true, platform: "node", format: "esm", write: false, jsx: "automatic", loader: { ".css": "empty" },
  plugins: [{ name: "react", setup(b) {
    b.onResolve({ filter: /^(?:react(?:-dom)?(?:\/.*)?|lucide-react)$/ }, args => ({ path: pathToFileURL(require.resolve(args.path)).href, external: true }))
  } }],
})


const m = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))
test("inventory pocket panel and equipment summary show occupied slots, including quantity reductions", () => {
  for (const quantity of [3, 2]) {
    const pockets = [{ id: "a", kind: "ammunition", name: "Munição", quantity, slotsUsed: 2, slotUsageMode: "unit" }]
    const html = renderToStaticMarkup(createElement(m.InventoryGridBoard, {
      items: [], filteredItems: [], filtered: false, emptyMessage: "Vazio", renderItem: () => null,
      pocketItems: pockets, renderPocketItem: () => null,
    }))
    assert.match(html, new RegExp(`${quantity * 2}/8 espaços ocupados`))
    assert.match(html, new RegExp(`width:${quantity * 25}%`))
    const base = m.CharacterTemplate.fromJSON({})
    const character = base.with("equipment", { ...base.get("equipment"), pockets })
    const summary = renderToStaticMarkup(createElement(m.EquipmentSummary, { character }))
    assert.match(summary, new RegExp(`${quantity * 2}/8`))
  }
})

test("inventory displays separate names and capacities for every quiver division", () => {
  const q = m.withQuiverSubcompartments({ id: "q", name: "Aljava", kind: "gear", quantity: 1 })
  const arrow = { id: "a", name: "Flecha", kind: "ammunition", quantity: 20, containerId: q.id, containerSectionId: q.compartment.subcompartments[0].id }
  const html = renderToStaticMarkup(createElement(m.InventoryGridBoard, {
    items: [q, arrow], filteredItems: [q, arrow], filtered: false, emptyMessage: "Vazio", renderItem: (_item, _actions, card) => card ?? null,
  }))
  assert.match(html, /3 subcompartimentos/)
  assert.match(html, /Menor — flechas e virotes: 20\/60 unidades/)
  assert.match(html, /Médio — azagaias: 0\/18 unidades/)
  assert.match(html, /Maior — arcos, bastões e lanças: 0\/6 unidades/)
})
