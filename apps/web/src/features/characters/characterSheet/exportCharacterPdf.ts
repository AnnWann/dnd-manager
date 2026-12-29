import { skillProficiencyBonus } from '../../../models/sheet/Skills'
import { formatRaceName } from '../../../lib/raceNames'
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type { CharacterTemplate } from '../../../models/characters/CharacterTemplate'
import type { CustomSystemDefinition } from '../../../models/customSystems/CustomSystemDefinition'
import type { Spell } from '../../../models/magic/spells/Spell'
import type { Skill } from '../../../models/sheet/Skills'
import type { Attribute } from '../../../models/sheet/Attribute'
import { ATTRIBUTE_KEYS } from '../../../models/sheet/Attribute'
import { getEffectiveSkillProficiency } from '../../../models/characters/characterProficiencies'
import { getCharacterWeaponAttackAttribute } from '../../../models/combat/AttackRider'
import { getWeaponDamageDie, isWeaponImprovisedGrip } from '../../../models/items/equipment/Weapon'
import { getEffectiveArmorClassWithShield } from '../../../models/items/equipment/Shield'

const ink = rgb(.12,.14,.16), muted = rgb(.36,.38,.39), rule = rgb(.66,.68,.69), pale = rgb(.95,.95,.94)
const safe = (v: unknown) => String(v ?? '').replace(/[\u2010-\u2015]/g,'-').replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/[^\x20-\x7e\xa0-\xff\n]/g,'?')
const signed = (n: number) => n >= 0 ? `+${n}` : String(n)
const attrNames: Record<Attribute,string> = {str:'FORÇA',dex:'DESTREZA',con:'CONSTITUIÇÃO',int:'INTELIGÊNCIA',wis:'SABEDORIA',cha:'CARISMA'}
const classNames: Record<string,string> = {artificer:'Artífice',barbarian:'Bárbaro',bard:'Bardo',cleric:'Clérigo',druid:'Druida',fighter:'Guerreiro',monk:'Monge',paladin:'Paladino',ranger:'Patrulheiro',rogue:'Ladino',sorcerer:'Feiticeiro',warlock:'Bruxo',wizard:'Mago'}
const skills: Array<[Skill,Attribute,string]> = [['acrobatics','dex','Acrobacia'],['animalHandling','wis','Adestrar animais'],['arcana','int','Arcanismo'],['athletics','str','Atletismo'],['performance','cha','Atuação'],['deception','cha','Enganação'],['stealth','dex','Furtividade'],['history','int','História'],['intimidation','cha','Intimidação'],['insight','wis','Intuição'],['investigation','int','Investigação'],['medicine','wis','Medicina'],['nature','int','Natureza'],['perception','wis','Percepção'],['persuasion','cha','Persuasão'],['sleightOfHand','dex','Prestidigitação'],['religion','int','Religião'],['survival','wis','Sobrevivência']]

/** A4, ink-light, editable fields with a printed layout independent of any third-party template. */
export async function exportCharacterPdf(character: CharacterTemplate, definitions: CustomSystemDefinition[], getSpell: (id: string) => Spell | undefined) {
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const form = pdf.getForm(), w = 595.28, h = 841.89, margin = 30, usable = w - margin * 2
  let page: PDFPage, y = 0, serial = 0
  const label = (s: unknown,x: number,y0: number,size=8,b=false,color=ink) => page.drawText(safe(s),{x,y:y0,size,font:b?bold:font,color})
  const line = (x1:number,y1:number,x2:number,y2:number,color=rule) => page.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},thickness:.6,color})
  const box = (x:number,y0:number,width:number,height:number) => page.drawRectangle({x,y:y0,width,height,borderColor:rule,borderWidth:.65})
  const field = (x:number,y0:number,width:number,height:number,value:unknown,size=10,multiline=false) => {
    const f=form.createTextField(`valor_${serial++}`)
    if(multiline) f.enableMultiline()
    f.setText(safe(value))
    f.addToPage(page,{x,y:y0,width,height,borderWidth:0,borderColor:undefined,backgroundColor:undefined,font,textColor:ink})
    const rendered = safe(value).replace(/\n/g, ' ')
    const fitting = multiline || !rendered ? size : Math.max(6, Math.min(size, size * (width - 6) / Math.max(1, font.widthOfTextAtSize(rendered, size))))
    f.setFontSize(fitting)
  }
  const mark = (x:number,y0:number,checked:boolean) => {
    const c=form.createCheckBox(`marcacao_${serial++}`)
    c.addToPage(page,{x,y:y0,width:8,height:8,borderWidth:.6,borderColor:muted,backgroundColor:undefined})
    if(checked)c.check()
  }
  const start = (title:string,subtitle:string) => {
    page=pdf.addPage([w,h]); y=h-margin
    label('FICHA DE AVENTUREIRO',margin,y-10,8,true,muted)
    label(title,margin,y-31,19,true)
    label(subtitle,margin,y-46,8,false,muted)
    line(margin,y-54,w-margin,y-54,ink); y-=70
    label('D&D MANAGER  |  FICHA PARA MESA',margin,17,7,true,muted)
    label(`${pdf.getPageCount()}`,w-margin-8,17,7,false,muted)
  }
  const section = (title:string,x:number,top:number,width:number) => {
    page.drawRectangle({x,y:top-18,width,height:18,color:pale})
    label(title,x+6,top-12,8,true)
  }
  const cell = (name:string,value:unknown,x:number,top:number,width:number,height=39,size=11) => {
    box(x,top-height,width,height);label(name,x+6,top-10,7,true,muted);field(x+5,top-height+4,width-10,height-17,value,size)
  }
  const sheet=character.get('sheet'), profile=character.get('profile'), prof=character.getProficiencyBonus()
  start(character.get('name'),'Resumo de jogo · preencha e atualize durante a aventura')
  const classes=(sheet.classes??[]).map(c=>`${classNames[c.className]??c.className} ${c.level}${c.subclass?.name ? ` · ${c.subclass.name}`:''}`).join(' / ')
  const cols=usable/3
  cell('CLASSE E NÍVEL',classes,margin,y,cols,40,9);cell('RAÇA / ESPÉCIE',sheet.race.customName||formatRaceName(sheet.race.race)||sheet.race.race,margin+cols,y,cols,40,10);cell('ANTECEDENTE',profile.background?.name,margin+2*cols,y,cols,40,10)
  y-=49
  const aw=(usable-25)/6
  ATTRIBUTE_KEYS.forEach((a,i)=>{const x=margin+i*(aw+5);box(x,y-67,aw,67);label(attrNames[a],x+4,y-12,6.5,true,muted);field(x+4,y-35,aw-8,21,signed(character.getEffectiveAttributeModifier(a)),15);label('ATR.',x+4,y-48,6,true,muted);field(x+25,y-57,aw-30,19,character.getEffectiveAttribute(a),10)})
  y-=76
  const sw=usable/5
  ;[['CLASSE DE ARMADURA',getEffectiveArmorClassWithShield(character)],['INICIATIVA',signed(character.getEffectiveInitiative())],['DESLOCAMENTO (M)',character.getEffectiveMobility()],['PROFICIÊNCIA',signed(prof)],['PERCEPÇÃO PASSIVA',character.getEffectivePassivePerception()]].forEach(([name,value],i)=>cell(String(name),value,margin+i*sw,y,sw,42,13))
  y-=51
  const small=(usable-10)/3
  ;[['PV ATUAIS',sheet.HP.current],['PV MÁXIMOS',character.getEffectiveMaxHp()],['PV TEMPORÁRIOS',character.getEffectiveTemporaryHp()]].forEach(([name,value],i)=>cell(String(name),value,margin+i*(small+5),y,small,45,14))
  y-=55
  const left=margin, lw=254, right=margin+266, rw=usable-266
  section('TESTES DE RESISTÊNCIA',left,y,lw)
  section('PERÍCIAS',right,y,rw)
  let sy=y-34
  ATTRIBUTE_KEYS.forEach(a=>{mark(left+6,sy,character.isSavingThrowProficient(a));field(left+20,sy-1,35,13,signed(character.getSavingThrowBonus(a)),9);label(attrNames[a],left+60,sy+1,8);line(left+5,sy-3,left+lw-5,sy-3);sy-=20})
  section('RECURSOS E ANOTAÇÕES',left,sy-3,lw)
  const resourceLines=(sheet.customSystems??[]).filter(state=>state.enabled!==false).flatMap(state=>{const def=definitions.find(d=>d.id===state.systemId);if(def?.hiddenFromSheet)return [];return Object.entries(state.resources).map(([id,r])=>{const spec=def?.resources.find(v=>v.id===id), max=r.maximum??spec?.maximum;return `${spec?.name??id}: ${r.current}${max!==undefined?` / ${max}`:''}${r.temporary?` (+${r.temporary})`:''}`})})
  for(let i=0;i<6;i++){const yy=sy-31-i*21;line(left+6,yy,left+lw-6,yy);field(left+6,yy+1,lw-12,15,resourceLines[i]??'',9)}
  let ky=y-32
  for(const [key,attribute,name] of skills){const p=getEffectiveSkillProficiency(character,key);const b=character.getEffectiveAttributeModifier(attribute)+skillProficiencyBonus(p,prof);mark(right+6,ky,p!=='none');field(right+20,ky-1,31,13,signed(character.getEffectiveSkillCheckBonus(key,attribute,b)),8);label(name,right+55,ky+1,8);label(attribute.toUpperCase(),right+rw-23,ky+1,6,false,muted);line(right+5,ky-3,right+rw-5,ky-3);ky-=15}
  y=Math.min(ky,sy-160)-9
  section('ATAQUES / AÇÕES FREQUENTES',margin,y,usable);y-=20
  label('NOME',margin+7,y-10,7,true,muted);label('ATAQUE',margin+260,y-10,7,true,muted);label('DANO / EFEITO',margin+340,y-10,7,true,muted);y-=14
  const weapons=character.get('equipment').weapons
  for(let i=0;i<3;i++){const weapon=weapons[i];let attack='',damage='';if(weapon){const a=getCharacterWeaponAttackAttribute(character,weapon),modifier=character.getEffectiveAttributeModifier(a),base=modifier+(weapon.proficient&&!isWeaponImprovisedGrip(weapon)?prof:0),die=getWeaponDamageDie(weapon)??weapon.damage;attack=signed(character.getEffectiveWeaponAttackBonus(weapon,base,a));damage=`${die.quantity}${die.sides} ${signed(character.getEffectiveWeaponDamageBonus(weapon,modifier,a))} ${weapon.damageType??''}`}line(margin+5,y-16,w-margin-5,y-16);field(margin+7,y-13,245,15,weapon?.name??'',9);field(margin+260,y-13,65,15,attack,9);field(margin+340,y-13,185,15,damage,9);y-=19}
  // Continuation pages use measured lines so descriptions and large inventories are not silently cut.
  const detailStart=(title:string) => start(title,character.get('name')+' · registro e consulta')
  const ensure=(space:number,title:string) => {if(y-space<43)detailStart(title+' · continuação')}
  const heading=(title:string,continuation:string) => {ensure(32,continuation);section(title,margin,y,usable);y-=25}
  const wrap=(value:unknown,maxWidth:number,size:number): string[] => {
    const words=safe(value).replace(/\s+/g,' ').trim().split(' ').filter(Boolean), result:string[]=[];let current=''
    for(const word of words){let rest=word;while(font.widthOfTextAtSize(rest,size)>maxWidth){let n=rest.length-1;while(n>1&&font.widthOfTextAtSize(rest.slice(0,n),size)>maxWidth)n--;if(current){result.push(current);current=''}result.push(rest.slice(0,n));rest=rest.slice(n)}const next=current?`${current} ${rest}`:rest;if(font.widthOfTextAtSize(next,size)>maxWidth&&current){result.push(current);current=rest}else current=next}
    if(current)result.push(current);return result
  }
  const paragraph=(name:string,value:unknown,continuation:string) => {
    const parts=wrap(value,usable-12,9);if(!parts.length)return
    ensure(31,continuation);label(name,margin+5,y-10,9,true);y-=17
    for(const part of parts){ensure(17,continuation);label(part,margin+5,y-9,9);y-=14}y-=5
  }
  const row=(value:string,continuation:string) => {for(const part of (wrap(value,usable-18,9).length ? wrap(value,usable-18,9) : [''])){ensure(20,continuation);field(margin+5,y-14,usable-10,16,part,9);line(margin+5,y-16,w-margin-5,y-16);y-=21}}
  detailStart('Equipamento e habilidades')
  heading('EQUIPAMENTO E INVENTÁRIO','Equipamento e habilidades')
  for(const item of character.get('inventory'))row(`${item.name}  ·  quantidade: ${item.quantity}`,'Equipamento e habilidades')
  for(const item of character.getEquippedItems())row(`${item.name}  ·  equipado`,'Equipamento e habilidades')
  for(let i=0;i<3;i++)row(' ','Equipamento e habilidades')
  heading('PROFICIÊNCIAS E IDIOMAS','Equipamento e habilidades')
  paragraph('Proficiente em',sheet.proficiencies.map(p=>p.name).join(', '),'Equipamento e habilidades')
  heading('CARACTERÍSTICAS E HABILIDADES','Equipamento e habilidades')
  for(const ability of [...character.getCharacterAbilities(),...(sheet.race.naturalAbilities??[])])paragraph(ability.name,ability.description||ability.name,'Equipamento e habilidades')
  for(const state of sheet.customSystems??[]){if(state.enabled===false)continue;const def=definitions.find(d=>d.id===state.systemId);if(def?.hiddenFromSheet)continue;const title=def?.name??state.systemId;heading(`SISTEMA: ${title}`,'Sistemas personalizados');for(const [id,r] of Object.entries(state.resources)){const spec=def?.resources.find(x=>x.id===id);row(`${spec?.name??id}: ${r.current}${(r.maximum??spec?.maximum)!==undefined?` / ${r.maximum??spec?.maximum}`:''}${r.temporary?` (+${r.temporary} temporário)`:''}`,'Sistemas personalizados')}for(const [id,v] of Object.entries(state.fields))paragraph(def?.fields.find(f=>f.id===id)?.name??id,typeof v==='string'?v:JSON.stringify(v),'Sistemas personalizados');for(const ability of state.abilities.filter(a=>a.enabled!==false))paragraph(def?.abilityTypes.find(a=>a.id===ability.abilityTypeId)?.name??ability.abilityTypeId,JSON.stringify(ability.values),'Sistemas personalizados')}
  if(profile.history || profile.physicalAppearance || profile.traits || character.get('notes').length){heading('PERFIL E HISTÓRIA','Perfil e história');paragraph('Traços',profile.traits,'Perfil e história');paragraph('Aparência',profile.physicalAppearance,'Perfil e história');paragraph('História',profile.history,'Perfil e história');for(const note of character.get('notes'))paragraph('Anotação',note,'Perfil e história')}
  const groups=new Map<string,ReturnType<CharacterTemplate['ggetSpells']>>()
  for(const entry of character.ggetSpells()){const key=`${entry.source.type}:${entry.source.sourceId}:${entry.source.name}`;const group=groups.get(key)??[];group.push(entry);groups.set(key,group)}
  for(const entries of groups.values()){
    const source=entries[0].source, title=`Magias · ${classNames[source.name.toLowerCase()]??source.name}`
    const spellStart=()=>start(title,character.get('name')+' · marque as magias preparadas')
    spellStart(); const mod=character.getEffectiveAttributeModifier(source.attribute)
    cell('ATRIBUTO',attrNames[source.attribute],margin,y,usable/3,39,10);cell('CD DE RESISTÊNCIA',character.getEffectiveSpellSaveDc(source.attribute,8+prof+mod),margin+usable/3,y,usable/3,39,12);cell('BÔNUS DE ATAQUE',signed(character.getEffectiveSpellAttackBonus(source.attribute,prof+mod)),margin+usable*2/3,y,usable/3,39,12);y-=49
    heading('ESPAÇOS COMPARTILHADOS  ·  ATUAL / MÁXIMO',title)
    const slots=character.getSpellSlots();let slotx=margin+5
    for(let i=1;i<=9;i++){const slot=slots[i as keyof typeof slots];if(!slot)continue;cell(`${i}º`,`${slot.current} / ${slot.max}`,slotx,y,55,32,9);slotx+=58}
    const pact=character.getPactSlots();if(pact?.max){ensure(58,title);y-=40;cell(`PACTO · ${pact.level}º`,`${pact.current} / ${pact.max}`,margin+5,y,130,32,9)}
    y-=44
    const sorted=[...entries].sort((a,b)=>(getSpell(a.spells.id)?.slotLevel??99)-(getSpell(b.spells.id)?.slotLevel??99)||a.spells.id.localeCompare(b.spells.id));let level:number|undefined
    for(const entry of sorted){const spell=getSpell(entry.spells.id), next=spell?.slotLevel??99;if(next!==level){level=next;heading(next===0?'TRUQUES':next===99?'NÍVEL NÃO IDENTIFICADO':`${next}º CÍRCULO`,title)}const name=spell?.displayName||spell?.name||entry.spells.id;for(const [i,part] of wrap(name,usable-42,9).entries()){ensure(21,title);if(i===0)mark(margin+6,y-12,entry.spells.prepared);field(margin+22,y-14,usable-28,16,part,9);line(margin+22,y-16,w-margin-5,y-16);y-=20}}
    heading('ANOTAÇÕES','Magias');for(let i=0;i<4;i++)row(' ',title)
  }
  form.updateFieldAppearances(font as PDFFont)
  const bytes=await pdf.save(),url=URL.createObjectURL(new Blob([bytes as BlobPart],{type:'application/pdf'})),link=document.createElement('a')
  link.href=url;link.download=`ficha-${character.get('name').replace(/[^a-z0-9_-]+/gi,'-')}.pdf`;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000)
}
