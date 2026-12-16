import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { PDFDocument } from 'pdf-lib'
import { fileURLToPath } from 'node:url'

const built = await build({ stdin: { contents: `
  export { CharacterTemplate } from './apps/web/src/models/characters/CharacterTemplate'
  export { exportCharacterPdf } from './apps/web/src/features/characters/characterSheet/exportCharacterPdf'
`, loader: 'ts', resolveDir: fileURLToPath(new URL('../../../', import.meta.url)) }, bundle: true, platform: 'node', format: 'esm', write: false, define: { 'import.meta.env': '{}' } })
const { CharacterTemplate, exportCharacterPdf } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64'))

test('exportação preserva magias multiclasse e campos editáveis ao paginar', async () => {
  let character = CharacterTemplate.fromJSON({ name: 'Aldren' })
  const sources = [{ type: 'class', name: 'Mago', attribute: 'int', sourceId: 'wizard' }, { type: 'class', name: 'Clérigo', attribute: 'wis', sourceId: 'cleric' }]
  for (let i = 0; i < 65; i++) character = character.addSpell({ source: sources[0], spells: { id: `magia-${i}`, prepared: i % 2 === 0 } })
  character = character.addSpell({ source: sources[1], spells: { id: 'bencao', prepared: true } })
  const previousDocument = globalThis.document, create = URL.createObjectURL, revoke = URL.revokeObjectURL, timer = globalThis.setTimeout
  let output
  try {
    globalThis.document = { createElement: () => ({ click() {} }) }
    URL.createObjectURL = (blob) => { output = blob; return 'blob:test' }
    URL.revokeObjectURL = () => {}
    globalThis.setTimeout = (fn, delay, ...args) => delay === 60000 ? 0 : timer(fn, delay, ...args)
    await exportCharacterPdf(character, [], id => ({ index: id, name: id, slotLevel: 1 }))
    const pdf = await PDFDocument.load(await output.arrayBuffer()), fields = pdf.getForm().getFields()
    assert.ok(pdf.getPageCount() >= 5)
    const values = new Set(fields.filter(f => 'getText' in f).map(f => f.getText()))
    for (let i = 0; i < 65; i++) assert.ok(values.has(`magia-${i}`))
    assert.ok(values.has('bencao'))
    assert.ok(fields.some(f => 'isChecked' in f && f.isChecked()))
  } finally {
    globalThis.document = previousDocument; URL.createObjectURL = create; URL.revokeObjectURL = revoke; globalThis.setTimeout = timer
  }
})
