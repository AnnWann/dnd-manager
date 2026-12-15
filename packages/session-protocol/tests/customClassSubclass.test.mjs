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
    export * from "./apps/web/src/models/characters/customClassConfig";
    export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
    export { formatCharacterClassSummary } from "./apps/web/src/lib/characterClassSummary";
    export { applySessionAbilityState } from "./apps/web/src/features/session-runtime/applySessionAbilityState";
    export { CustomClassBasicFields } from "./packages/game-ui/src/CustomClassBasicFields";
  `, loader: "ts", resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
  bundle: true, platform: "node", format: "esm", write: false, jsx: "automatic",
  plugins: [{ name: "react", setup(b) {
    b.onResolve({ filter: /^react(?:\/.*)?$/ }, args => ({ path: pathToFileURL(require.resolve(args.path)).href, external: true }))
  } }],
})
const m = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))
const customId = "__custom__-pugilista"
const makeCharacter = () => m.CharacterTemplate.fromJSON({
  id: "hero", name: "Hero",
  sheet: { classes: [
    { ...m.createCustomClassEntry("Pugilista", customId), level: 5 },
    { className: "fighter", level: 2, subclass: { id: "battle-master", name: "Mestre de Batalha", source: "Manual" } },
    m.createCustomClassEntry("Arcanomancer", "__custom__-arcano"),
  ] },
})
const configure = (character, subclassName) => m.updateCustomClassConfig(character, {
  ...m.getCustomClassConfig(character, customId), subclassName,
}, customId)

test("custom subclasses use the standard sheet summary and persist independently in multiclass characters", () => {
  const original = makeCharacter()
  const updated = configure(original, "  Punho de Ferro  ")
  const restored = m.CharacterTemplate.fromJSON(JSON.parse(JSON.stringify(updated.toJSON())))
  const classes = restored.get("sheet").classes
  assert.deepEqual(classes[0].subclass, { id: "punho-de-ferro", name: "Punho de Ferro", source: "Manual" })
  assert.equal(m.getCustomClassConfig(restored, customId).subclassName, "Punho de Ferro")
  assert.equal(m.formatCharacterClassSummary(classes), "Nível 8 · Pugilista (Punho de Ferro) 5 / Guerreiro (Mestre de Batalha) 2 / Arcanomancer 1")
  assert.deepEqual(classes.slice(1), original.get("sheet").classes.slice(1))
  assert.equal(original.get("sheet").classes[0].subclass, undefined)
})

test("older configurations inherit existing subclass names and retain identity and source when renamed", () => {
  let character = makeCharacter()
  const classes = [...character.get("sheet").classes]
  classes[0] = { ...classes[0], subclass: { id: "existing-id", name: "Brigão", source: "Referência pessoal" } }
  character = character.withSheet("classes", classes)
  assert.equal(m.getCustomClassConfig(character, customId).subclassName, "Brigão")
  const renamed = configure(character, "Punho de Ferro")
  assert.deepEqual(renamed.get("sheet").classes[0].subclass, {
    id: "existing-id", name: "Punho de Ferro", source: "Referência pessoal",
  })
  const legacyConfig = { ...m.getCustomClassConfig(renamed, customId) }
  delete legacyConfig.subclassName
  const legacyUpdate = m.updateCustomClassConfig(renamed, m.normalizeCustomClassConfig(legacyConfig), customId)
  assert.deepEqual(legacyUpdate.get("sheet").classes[0].subclass, renamed.get("sheet").classes[0].subclass)
})

test("clearing a subclass removes it from serialized state and live session projections", () => {
  const character = configure(makeCharacter(), "Punho de Ferro")
  const cleared = configure(character, "   ")
  const snapshot = JSON.parse(JSON.stringify(cleared.toJSON()))
  const projected = m.applySessionAbilityState(character, { initialized: true, character: snapshot })
  assert.equal(projected.get("sheet").classes[0].subclass, undefined)
  assert.equal(m.getCustomClassConfig(projected, customId).subclassName, "")
  assert.doesNotMatch(m.formatCharacterClassSummary(projected.get("sheet").classes), /Punho de Ferro|\(\)/)
  assert.equal(projected.get("sheet").classes[1].subclass.name, "Mestre de Batalha")
})

test("the shared class editor shows the saved optional subclass and honors read-only mode", () => {
  const props = {
    value: { ...m.DEFAULT_CUSTOM_CLASS_CONFIG, subclassName: "Punho de Ferro" },
    hitDice: ["d8"], casterTypes: [{ value: "none", label: "Não conjurador" }],
    attributes: [], spellModes: [], noneCasterValue: "none", disabled: true, onChange() {},
  }
  const html = renderToStaticMarkup(createElement(m.CustomClassBasicFields, props))
  assert.match(html, /Subclasse \(opcional\)/)
  assert.match(html, /disabled=""[^>]*placeholder="Nome da subclasse"[^>]*value="Punho de Ferro"/)
  let patch
  const tree = m.CustomClassBasicFields({ ...props, disabled: false, onChange(value) { patch = value } })
  function findInput(node) {
    if (!node?.props) return undefined
    if (node?.type === "input" && node.props.placeholder === "Nome da subclasse") return node
    return [node?.props?.children].flat(Infinity).map(findInput).find(Boolean)
  }
  findInput(tree).props.onChange({ target: { value: "Brigão" } })
  assert.deepEqual(patch, { subclassName: "Brigão" })
})
