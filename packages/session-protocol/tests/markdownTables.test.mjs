import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

const require = createRequire(import.meta.url)
const built = await build({
  entryPoints: [fileURLToPath(new URL("../../../apps/web/src/components/ui/MarkdownText.tsx", import.meta.url))],
  bundle: true, platform: "node", format: "esm", write: false, jsx: "automatic",
  plugins: [{ name: "react", setup(b) {
    b.onResolve({ filter: /^react(?:\/.*)?$/ }, args => ({ path: pathToFileURL(require.resolve(args.path)).href, external: true }))
  } }],
})
const { MarkdownText } = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))
const render = text => renderToStaticMarkup(createElement(MarkdownText, { text }))
const count = (html, pattern) => [...html.matchAll(pattern)].length

test("the seven-column bargain register renders headers and four complete rows between ordinary paragraphs", () => {
  const html = render(`## Registro das barganhas

### Estado inicial

Nenhuma oferta aceita antecipadamente. Preencha em mesa:

| Personagem | Aceitou ou recusou | Preço pendente | Gatilho ocorrido | Cobrança consumada | Marca usada | Pesadelo devido/resolvido |
| --- | --- | --- | --- | --- | --- | --- |
| Morec | Não ofertado | Próxima identidade falsa usada com sucesso | Não | Não | Não | Não |
| Tiberius | Não ofertado | Próxima gratidão por libertação de cativeiro | Não | Não | Não | Não |
| Valerium Nightshade | Não ofertado | Próximo perseguidor vencido e vivo à sua mercê | Não | Não | Não | Não |
| Aldren | Não ofertado | Próxima verdade proibida ou deliberadamente oculta | Não | Não | Não | Não |

Conferir as condições exatas em A Cobradora antes de cobrar.`)
  assert.equal(count(html, /<table\b/g), 1)
  assert.equal(count(html, /<th\b/g), 7)
  assert.equal(count(html, /<td\b/g), 28)
  assert.equal(count(html, /<tr\b/g), 5)
  assert.match(html, /scope="col"/)
  assert.match(html, /role="region" aria-label="Tabela" tabindex="0"/)
  assert.match(html, /max-w-full overflow-x-auto/)
  assert.match(html, /<p[^>]*>Nenhuma oferta/)
  assert.match(html, /<p[^>]*>Conferir as condições/)
  assert.match(html, /Pesadelo devido\/resolvido<\/th>/)
  assert.doesNotMatch(html, /\| ---/)
})

test("tables without outer pipes support column alignment and inline formatting", () => {
  const html = render("**Nome** | Preço | Estado\n:--- | :---: | ---:\n*Morec* | `10 PO` | ~~Pendente~~")
  assert.equal(count(html, /<th\b/g), 3)
  assert.equal(count(html, /<td\b/g), 3)
  assert.match(html, /text-align:left[^>]*><strong/)
  assert.match(html, /text-align:center/)
  assert.match(html, /text-align:right/)
  assert.match(html, /<em>Morec<\/em>/)
  assert.match(html, /<code[^>]*>10 PO<\/code>/)
  assert.match(html, /<del>Pendente<\/del>/)
})

test("a table directly following a paragraph starts a new block and ends before headings and lists", () => {
  const html = render("Antes\nNome | Estado\n--- | ---\nMorec | Não\n## Depois\n- Próximo passo")
  assert.match(html, /<p[^>]*>Antes<\/p><div[^>]*role="region"/)
  assert.match(html, /<\/table><\/div><div[^>]*role="heading"/)
  assert.match(html, /<ul/)
})

test("escaped pipes remain inside their cells, including code; escaped backslashes do not hide delimiters", () => {
  const html = render([
    "| Nome | Fórmula |",
    "| --- | --- |",
    "| Mais \\| menos | `a\\|b` |",
    "| Barra \\\\| próxima |",
  ].join("\n"))
  assert.equal(count(html, /<td\b/g), 4)
  assert.match(html, /Mais \| menos<\/td>/)
  assert.match(html, /<code[^>]*>a\|b<\/code>/)
  assert.match(html, /próxima<\/td>/)
})

test("short rows are padded and surplus cells are ignored without changing column count", () => {
  const html = render("| A | B | C |\n| --- | --- | --- |\n| Morec | Não |\n| Aldren | Sim | Pago | extra |\n| | | |")
  assert.equal(count(html, /<th\b/g), 3)
  assert.equal(count(html, /<td\b/g), 9)
  assert.doesNotMatch(html, /extra/)
})

test("invalid or mismatched separator rows and ordinary pipes remain text", () => {
  for (const text of ["Nome | Estado\ntexto | texto", "A | B\n--- | --- | ---", "A | B\n:--x | ---", "Um título\n---", "A \\| B\n---"]) {
    assert.doesNotMatch(render(text), /<table/)
  }
})

test("HTML supplied in cells stays escaped", () => {
  const html = render('| Nome | Estado |\n| --- | --- |\n| <script>alert(1)</script> | <img src=x onerror="alert(1)"> |')
  assert.match(html, /&lt;script&gt;/)
  assert.doesNotMatch(html, /<script|<img/)
})

test("CRLF, header-only tables, and consecutive tables are handled", () => {
  const html = render("| A | B |\r\n| --- | --- |\r\n\r\n| C | D |\r\n| --- | --- |\r\n| 1 | 2 |")
  assert.equal(count(html, /<table\b/g), 2)
  assert.equal(count(html, /<td\b/g), 2)
})
