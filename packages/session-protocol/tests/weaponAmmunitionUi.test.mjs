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
    export { AmmunitionSelectionList } from "./packages/game-ui/src/AmmunitionSelectionList";
    export { WeaponAttackTile } from "./packages/game-ui/src/WeaponAttackTile";
    export { WeaponAmmunitionQuickControl } from "./apps/web/src/features/characters/characterSheet/weaponAmmunitionQuickControl";
    export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
  `, loader: "ts", resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
  bundle: true, platform: "node", format: "esm", write: false, jsx: "automatic", loader: { ".css": "empty" },
  define: { "import.meta.env": "{}" },
  plugins: [{ name: "ui-runtime", setup(b) {
    b.onResolve({ filter: /^(?:react(?:-dom)?(?:\/.*)?|lucide-react)$/ }, args => ({ path: pathToFileURL(require.resolve(args.path)).href, external: true }))
    b.onResolve({ filter: /\/useSessionRuntime$/ }, () => ({ path: "runtime", namespace: "ammo-ui" }))
    b.onLoad({ filter: /.*/, namespace: "ammo-ui" }, () => ({ contents: "export const useOptionalSessionRuntime = () => ({ dispatchInventoryOperation() {} });" }))
  } }],
})
const m = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))

test("multiple active ammunition types are checkboxes, and toggling one leaves the other selected", () => {
  const selected = ["bullet", "powder"]
  const props = { options: [{ key: "bullet", name: "Bala", quantity: 10 }, { key: "powder", name: "Pólvora", quantity: 5 }], compatibleKeys: selected, selectedKeys: selected, onToggleCompatible() {}, onSelect: (key, enabled) => { assert.equal(key, "bullet"); assert.equal(enabled, false) } }
  const html = renderToStaticMarkup(createElement(m.AmmunitionSelectionList, props))
  assert.doesNotMatch(html, /type="radio"/)
  assert.equal([...html.matchAll(/checked=""/g)].length, 4)
  const rows = m.AmmunitionSelectionList(props).props.children
  const selection = rows[0].props.children.props.children[1].props.children[2].props.children[0]
  selection.props.onChange({ target: { checked: false } })
  assert.deepEqual(selected, ["bullet", "powder"])
})

test("the attack card contains descriptions within its grid and shows both stocks and the limiting shot count", () => {
  const bullet = { id: "b", kind: "ammunition", compendiumItemId: "b", name: "Bala", quantity: 10, desc: "Munição" }
  const powder = { id: "p", kind: "ammunition", compendiumItemId: "p", name: "Pólvora", quantity: 3, desc: "Descrição longa ".repeat(30) }
  const weapon = { id: "gun", name: "Pistola", properties: [{ id: "ammunition" }], selectedAmmunitionKeys: ["compendium:b", "compendium:p"], compatibleAmmunitionKeys: ["compendium:b", "compendium:p"] }
  const character = m.CharacterTemplate.fromJSON({ inventory: [bullet, powder] })
  const ammunition = createElement(m.WeaponAmmunitionQuickControl, { character, weapon, updateCharacter() {} })
  const html = renderToStaticMarkup(createElement(m.WeaponAttackTile, { name: "Pistola", improvised: false, attackBonus: "+7", damage: "1d10+4", onOpen() {}, onRollAttack() {}, onRollDamage() {}, ammunition }))
  assert.match(html, /grid min-w-0 grid-cols-1/)
  assert.match(html, /Bala \+ Pólvora/)
  assert.match(html, /Disparos disponíveis[^>]*>3<\/span>/)
  assert.match(html, /<ul[^>]*>[\s\S]*Bala[\s\S]*>10<\/span>[\s\S]*Pólvora[\s\S]*>3<\/span>/)
})

test("pocket-only ammunition appears in the selector's stock and is summed with loose stacks", () => {
  const bullet = { id: "b", kind: "ammunition", compendiumItemId: "b", name: "Munição de Arma de Fogo", quantity: 20, desc: "" }
  const powder = { id: "p", kind: "ammunition", compendiumItemId: "p", name: "Pólvora", quantity: 20, desc: "" }
  const weapon = { id: "gun", properties: [{ id: "ammunition" }], selectedAmmunitionKeys: ["compendium:b", "compendium:p"], compatibleAmmunitionKeys: ["compendium:b", "compendium:p"] }
  for (const extra of [0, 5]) {
    const base = m.CharacterTemplate.fromJSON({ inventory: extra ? [{ ...bullet, id: "extra", quantity: extra }] : [] })
    const character = base.with("equipment", { ...base.get("equipment"), pockets: [bullet, powder] })
    const html = renderToStaticMarkup(createElement(m.WeaponAmmunitionQuickControl, { character, weapon, updateCharacter() {} }))
    assert.match(html, /Munição de Arma de Fogo \+ Pólvora/)
    assert.match(html, /Disparos disponíveis[^>]*>20<\/span>/)
    assert.match(html, new RegExp(`Munição de Arma de Fogo<\\/span>[\\s\\S]*>${20 + extra}<\\/span>`))
  }
})
