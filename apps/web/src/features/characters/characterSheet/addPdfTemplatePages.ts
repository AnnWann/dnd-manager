import { PDFDocument, PDFTextField, type PDFFont, type PDFPage } from 'pdf-lib'
import type { CharacterTemplate } from '../../../models/characters/CharacterTemplate'
import type { Spell } from '../../../models/magic/spells/Spell'
import { getEffectiveSkillProficiency } from '../../../models/characters/characterProficiencies'
import type { Skill } from '../../../models/sheet/Skills'
import type { Attribute } from '../../../models/sheet/Attribute'
import { ATTRIBUTE_KEYS } from '../../../models/sheet/Attribute'
import { getEffectiveArmorClassWithShield } from '../../../models/items/equipment/Shield'
import fields from './pdfTemplateFields.json'

const clean = (value: unknown) => String(value ?? '').replace(/[\u2010-\u2015]/g, '-').replace(/[^\x20-\x7e\xa0-\xff\n]/g, '?')

/** Recreates editable widgets over the user's own PDF pages, never embedding the template in the site. */
export async function addPdfTemplatePages(pdf: PDFDocument, bytes: ArrayBuffer, character: CharacterTemplate, getSpell: (id: string) => Spell | undefined, font: PDFFont) {
  const template = await PDFDocument.load(bytes, { ignoreEncryption: false })
  if (template.getPageCount() !== 3 || !template.getForm().getFields().some(f => f.getName() === 'Classe de Conjurador')) throw new Error('Selecione a ficha automática da Biblioteca Élfica com três páginas.')
  const backgrounds = await pdf.embedPdf(bytes, [0, 1, 2])
  let count = 0
  const addPage = (index: number) => {
    const bg = backgrounds[index]
    const page = pdf.addPage([bg.width, bg.height])
    page.drawPage(bg)
    return page
  }
  const write = (page: PDFPage, index: number, name: string, value: unknown, multiline = false) => {
    const rect = (fields[index] as Record<string, number[] | undefined>)[name]
    if (!rect) return
    const [x1, y1, x2, y2] = rect
    const field: PDFTextField = pdf.getForm().createTextField(`modelo_${count++}`)
    if (multiline) field.enableMultiline()
    field.setText(clean(value))
    field.addToPage(page, { x: x1, y: y1, width: x2 - x1, height: y2 - y1, borderWidth: 0, borderColor: undefined, backgroundColor: undefined, font })
    field.setFontSize(multiline ? 7 : Math.min(10, Math.max(6, (y2-y1)*.55)))
  }
  const check = (page: PDFPage, index: number, name: string, checked: boolean) => {
    const rect = (fields[index] as Record<string, number[] | undefined>)[name]
    if (!rect) return
    const [x1,y1,x2,y2] = rect
    const box = pdf.getForm().createCheckBox(`modelo_${count++}`)
    box.addToPage(page, {x:x1,y:y1,width:x2-x1,height:y2-y1,borderWidth:0,borderColor:undefined,backgroundColor:undefined})
    if (checked) box.check()
  }
  const sheet = character.get('sheet'), profile = character.get('profile')
  const first = addPage(0)
  const data: Record<string, unknown> = {
    'Nome do Personagem': character.get('name'), 'Classe e Nível': (sheet.classes ?? []).map(c => `${c.className} ${c.level}`).join(', '),
    'Antecedente': profile.background?.name, 'Raça': sheet.race.customName || sheet.race.race,
    'Tendência': profile.alignment, 'Pontos de Experiência': sheet.stats.experience,
    'ProfBonus': character.getProficiencyBonus(), 'AC': getEffectiveArmorClassWithShield(character),
    'Iniciativa': character.getEffectiveInitiative(), 'Deslocamento': character.getEffectiveMobility(),
    'Passive': character.getEffectivePassivePerception(), 'PV': character.getEffectiveMaxHp(),
    'PV TOTAL': sheet.HP.current, 'PV Temporários': character.getEffectiveTemporaryHp(),
    'Idiomas e outras Proficiências': (sheet.proficiencies ?? []).map(p => p.name).join(', '),
    'Equipamento': character.get('inventory').map(i => `${i.name} (${i.quantity})`).join('\n'),
    'Caracteristicas e Habilidades': character.getCharacterAbilities().map(a => a.name).join('\n'),
  }
  for (const a of ATTRIBUTE_KEYS) { data[a.toUpperCase()] = character.getEffectiveAttribute(a); data[`${a.toUpperCase()}mod`] = character.getEffectiveAttributeModifier(a); data[`Res-${a.toUpperCase()}`] = character.getSavingThrowBonus(a) }
  for (const [name,value] of Object.entries(data)) write(first, 0, name, value, ['Idiomas e outras Proficiências','Equipamento','Caracteristicas e Habilidades'].includes(name))
  for (const a of ATTRIBUTE_KEYS) check(first,0,`RB-${a.toUpperCase()}-R`,character.isSavingThrowProficient(a))
  const skills: Array<[Skill, Attribute, string, string]> = [
    ['acrobatics','dex','Acrobatics','RB-Acrobacia'],['arcana','int','Arcanismo','RB-Arcanismo'],['athletics','str','Atletismo','RB-Atletismo'],['performance','cha','Atuação','RB-Atuação'],['deception','cha','Blefar','RB-Blefar'],['stealth','dex','Furtividade','RB-Furtividade'],['history','int','História','RB-História'],['intimidation','cha','Intimidação','RB-Intimidação'],['insight','wis','Intuição','RB-Intuição'],['investigation','int','Investigação','RB-Investigação'],['animalHandling','wis','Lidar-com-Animais','RB-Lidar-com-Animais'],['medicine','wis','Medicina','RB-Medicina'],['nature','int','Natureza','RB-Natureza'],['perception','wis','Percepção','RB-Percepção'],['persuasion','cha','Persuasão','RB-Persuasão'],['sleightOfHand','dex','Prestidigitação','RB-Prestidigitação'],['religion','int','Religião','RB-Religião'],['survival','wis','Sobrevivência','RB-Sobrevivência'],
  ]
  for (const [skill,attribute,name,marker] of skills) {
    const proficiency = getEffectiveSkillProficiency(character,skill)
    const base = character.getEffectiveAttributeModifier(attribute) + character.getProficiencyBonus() * (proficiency === 'expertise' ? 2 : proficiency === 'proficient' ? 1 : 0)
    write(first,0,name,character.getEffectiveSkillCheckBonus(skill,attribute,base))
    check(first,0,marker,proficiency !== 'none')
  }
  const second = addPage(1)
  const profileData: Record<string, unknown> = {'Nome do Personagem': character.get('name'), 'Idade':profile.age, 'Altura':profile.height, 'Peso':profile.weight, 'Olhos':profile.eyes, 'Pele':profile.skin, 'Cabelos':profile.hair, 'História do Personagem':profile.history, 'Aparência do Personagem':profile.physicalAppearance}
  for (const [name,value] of Object.entries(profileData)) write(second,1,name,value, name === 'História do Personagem' || name === 'Aparência do Personagem')
  const groups = new Map<string, ReturnType<CharacterTemplate['ggetSpells']>>()
  for (const entry of character.ggetSpells()) { const key = `${entry.source.type}:${entry.source.sourceId}:${entry.source.name}`; const group = groups.get(key) ?? []; group.push(entry); groups.set(key,group) }
  const offsets = [0,0,12,25,38,51,60,69,78,85]
  const capacities = [8,12,13,13,13,9,9,9,7,7]
  for (const entries of groups.values()) {
    const source = entries[0].source
    const levels = Array.from({length:10}, (_,level) => entries.filter(e => getSpell(e.spells.id)?.slotLevel === level))
    const unknown = entries.filter(e => getSpell(e.spells.id) === undefined)
    // The appendix contains every spell, including missing compendium entries and overflow.
    const pages = Math.max(1, ...levels.map((list,i) => Math.ceil(list.length / capacities[i])))
    for (let pageIndex=0;pageIndex<pages;pageIndex++) {
      const page=addPage(2), mod=character.getEffectiveAttributeModifier(source.attribute), prof=character.getProficiencyBonus()
      write(page,2,'Classe de Conjurador',`${source.name}${pageIndex ? ` (${pageIndex+1})` : ''}`)
      write(page,2,'SpellcastingAbility',source.attribute.toUpperCase())
      write(page,2,'SpellSaveDC',character.getEffectiveSpellSaveDc(source.attribute,8+prof+mod))
      write(page,2,'SpellAtkBonus',character.getEffectiveSpellAttackBonus(source.attribute,prof+mod))
      for (let level=0;level<10;level++) {
        const spells=levels[level].slice(pageIndex*capacities[level],(pageIndex+1)*capacities[level])
        spells.forEach((entry,i) => { const spell=getSpell(entry.spells.id); const n=offsets[level]+i; const field=level===0 ? (i===0?'Turques':`Turques${i-1}`) : (n===0?'Magia':`Magia${n-1}`); write(page,2,field,spell?.displayName || spell?.name || entry.spells.id); if(level>0) { const box=n===0?'Check Box 0':`Check Box ${n+6}`; check(page,2,box,entry.spells.prepared) } })
        if (level>0 && pageIndex===0) { const slot=character.getSpellSlots()[level as keyof ReturnType<CharacterTemplate['getSpellSlots']>]; if(slot) { write(page,2,`Total de Espaços Nível ${level}`,slot.max); write(page,2,level===1?'Espaços Usados':`Espaços Usados${level-2}`,slot.max-slot.current) } }
      }
      void unknown
    }
  }
}
