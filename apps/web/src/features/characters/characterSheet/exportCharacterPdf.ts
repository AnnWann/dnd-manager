import { addPdfTemplatePages } from "./addPdfTemplatePages"
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type { CharacterTemplate } from '../../../models/characters/CharacterTemplate'
import type { CustomSystemDefinition } from '../../../models/customSystems/CustomSystemDefinition'
import type { Spell } from '../../../models/magic/spells/Spell'
import { ATTRIBUTE_KEYS } from '../../../models/sheet/Attribute'
import { getEffectiveArmorClassWithShield } from '../../../models/items/equipment/Shield'

// Standard PDF fonts use WinAnsi. Replace unsupported characters so one unusual
// symbol in a custom ability cannot prevent the whole sheet from exporting.
function text(value: unknown): string {
  return String(value ?? '').replace(/[\u2010-\u2015]/g, '-').replace(/[^\x20-\x7e\xa0-\xff\n]/g, '?')
}

export async function exportCharacterPdf(character: CharacterTemplate, definitions: CustomSystemDefinition[], getSpell: (id: string) => Spell | undefined, templateBytes: ArrayBuffer) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  await addPdfTemplatePages(pdf, templateBytes, character, getSpell, font)
  const form = pdf.getForm()
  let page: PDFPage
  let y = 0
  let sequence = 0
  const width = 595
  const left = 38
  const right = 557
  const title = (heading: string) => {
    page = pdf.addPage([595, 842])
    page.drawText(text(heading), { x: left, y: 802, size: 17, font: bold, color: rgb(.25, .12, .12) })
    page.drawLine({ start: { x: left, y: 792 }, end: { x: right, y: 792 }, thickness: 1 })
    y = 778
  }
  const fit = (space: number, continuation: string) => { if (y - space < 38) title(`${continuation} (continuação)`) }
  const heading = (label: string) => {
    fit(30, character.get('name'))
    page.drawText(text(label), { x: left, y: y - 13, size: 11, font: bold })
    y -= 22
  }
  const line = (label: string, value: unknown, continuation = character.get('name')) => {
    fit(27, continuation)
    page.drawText(text(label).slice(0, 29), { x: left, y: y - 12, size: 9, font: bold })
    const field = form.createTextField(`campo_${sequence++}`)
    field.setText(text(value).replace(/\n/g, ' '))
    field.addToPage(page, { x: 175, y: y - 17, width: 382, height: 19, font, borderWidth: .5, borderColor: rgb(.65,.65,.65), textColor: rgb(.05,.05,.05) })
    field.setFontSize(9)
    y -= 25
  }
  const paragraphs = (label: string, value: string) => {
    const normalized = text(value).replace(/\s+/g, ' ').trim()
    if (!normalized) return
    const words = normalized.split(' ')
    const lines: string[] = []
    let current = ''
    for (const word of words) {
      const next = current ? `${current} ${word}` : word
      if (next.length > 80 && current) { lines.push(current); current = word } else current = next
    }
    if (current) lines.push(current)
    lines.forEach((part, index) => line(index ? '' : label, part))
  }
  title(`Ficha complementar: ${character.get('name')}`)
  const sheet = character.get('sheet')
  line('Nome', character.get('name'))
  line('Classe e nível', (sheet.classes ?? []).map(c => `${c.className} ${c.level}${c.subclass?.name ? ` (${c.subclass.name})` : ''}`).join(', '))
  line('Raça', sheet.race.customName || sheet.race.race)
  line('Antecedente', character.get('profile').background?.name ?? '')
  heading('Combate e atributos')
  line('CA', getEffectiveArmorClassWithShield(character))
  line('Iniciativa', character.getEffectiveInitiative())
  line('Deslocamento (m)', character.getEffectiveMobility())
  line('Percepção passiva', character.getEffectivePassivePerception())
  line('Proficiência', character.getProficiencyBonus())
  line('PV atual / máximo / temp.', `${sheet.HP.current} / ${character.getEffectiveMaxHp()} / ${character.getEffectiveTemporaryHp()}`)
  for (const attribute of ATTRIBUTE_KEYS) line(attribute.toUpperCase(), `${character.getEffectiveAttribute(attribute)} (mod. ${character.getEffectiveAttributeModifier(attribute)}; resistência ${character.getSavingThrowBonus(attribute)})`)
  heading('Perícias e proficiências')
  for (const [skill, proficiency] of Object.entries(sheet.skills ?? {})) line(skill, proficiency)
  paragraphs('Outras proficiências', (sheet.proficiencies ?? []).map(p => p.name).join(', '))
  heading('Equipamento e inventário')
  for (const item of character.get('inventory')) line(item.name, `Quantidade: ${item.quantity}`)
  for (const item of character.getEquippedItems()) line(item.name, 'Equipado')
  heading('Características e habilidades')
  for (const ability of character.getCharacterAbilities()) paragraphs(ability.name, ability.description || ability.name)
  for (const ability of sheet.race.naturalAbilities ?? []) paragraphs(ability.name, ability.description || ability.name)
  const states = sheet.customSystems ?? []
  for (const state of states) {
    if (!state.enabled) continue
    const definition = definitions.find(d => d.id === state.systemId)
    if (definition?.hiddenFromSheet) continue
    heading(`Sistema: ${definition?.name ?? state.systemId}`)
    for (const [id, resource] of Object.entries(state.resources)) {
      const spec = definition?.resources.find(r => r.id === id)
      line(spec?.name ?? id, `${resource.current}${(resource.maximum ?? spec?.maximum) != null ? ` / ${resource.maximum ?? spec?.maximum}` : ''}${resource.temporary ? ` (+${resource.temporary} temporário)` : ''}`)
    }
    for (const [id, value] of Object.entries(state.fields)) {
      const field = definition?.fields.find(f => f.id === id)
      paragraphs(field?.name ?? id, typeof value === 'string' ? value : JSON.stringify(value))
    }
    for (const ability of state.abilities.filter(a => a.enabled !== false)) {
      const spec = definition?.abilityTypes.find(a => a.id === ability.abilityTypeId)
      paragraphs(spec?.name ?? ability.abilityTypeId, JSON.stringify(ability.values))
    }
  }
  const grouped = new Map<string, typeof character.ggetSpells extends () => infer T ? T : never>()
  for (const entry of character.ggetSpells()) {
    const key = `${entry.source.type}:${entry.source.sourceId}:${entry.source.name}`
    const entries = grouped.get(key) ?? []
    entries.push(entry)
    grouped.set(key, entries)
  }
  for (const entries of grouped.values()) {
    const source = entries[0].source
    const pageTitle = `Magias: ${source.name}`
    title(pageTitle)
    const mod = character.getEffectiveAttributeModifier(source.attribute)
    line('Atributo de conjuração', source.attribute.toUpperCase(), pageTitle)
    line('CD das magias', character.getEffectiveSpellSaveDc(source.attribute, 8 + character.getProficiencyBonus() + mod), pageTitle)
    line('Ataque mágico', character.getEffectiveSpellAttackBonus(source.attribute, character.getProficiencyBonus() + mod), pageTitle)
    const slots = Object.values(character.getSpellSlots()).map(slot => `${slot.level}: ${slot.current}/${slot.max}`).join(' | ')
    if (slots) line('Espaços compartilhados', slots, pageTitle)
    const pact = character.getPactSlots()
    if (pact?.max) line('Espaços de pacto', `${pact.current}/${pact.max} (nível ${pact.level})`, pageTitle)
    const sorted = [...entries].sort((a,b) => (getSpell(a.spells.id)?.slotLevel ?? 99) - (getSpell(b.spells.id)?.slotLevel ?? 99) || a.spells.id.localeCompare(b.spells.id))
    for (const entry of sorted) {
      const spell = getSpell(entry.spells.id)
      line(spell ? (spell.slotLevel === 0 ? 'Truque' : `Nível ${spell.slotLevel}`) : 'Nível desconhecido', `${entry.spells.prepared ? '[Preparada] ' : ''}${spell?.displayName || spell?.name || entry.spells.id}`, pageTitle)
    }
  }
  form.updateFieldAppearances(font as PDFFont)
  const bytes = await pdf.save()
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `ficha-${character.get('name').replace(/[^a-z0-9_-]+/gi, '-')}.pdf`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
