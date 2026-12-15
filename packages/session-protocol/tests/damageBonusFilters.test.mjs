import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"

const built = await build({
  stdin: { contents: `
    export { CharacterTemplate } from "./apps/web/src/models/characters/CharacterTemplate";
    export { getEffectiveDamageBonus } from "./apps/web/src/models/characters/characterStats";
    export { getUnarmedAttackProfile } from "./apps/web/src/models/characters/unarmedAttack";
    export * from "./apps/web/src/models/bonuses/DamageBonus";
    export { instantiateSessionCompendiumItem } from "./apps/web/src/features/items/sessionItemCompendium";
    export { resolveBonusCollectionRolls } from "./apps/web/src/models/bonuses/BonusRoll";
    export { resolveSpellCastAction } from "./apps/session-server/src/routes/characters/spells/spellCastResolution";
    export { SessionActor } from "./apps/session-server/src/routes/session/SessionActor";
    export { SessionActor as InitiativeActor } from "./apps/session-server/src/routes/initiative/InitiativeSessionActor";
    export { getCreatureFeatureEffectiveDamageBonus } from "./apps/web/src/models/creatures/CreatureCombatRuntime";
  `, loader: "ts", resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
  bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{ name: "workers", setup(b) {
    b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "workers", namespace: "mock" }))
    b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: "export class DurableObject { constructor(ctx) { this.ctx = ctx } }" }))
  } }],
})
const m = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"))
const bonus = (value, damageFilter, extra = {}) => ({ type: "add", value, ...(damageFilter ? { damageFilter } : {}), ...extra })
const passive = bonuses => ({ id: "grant", name: "Benefício", kind: "passive", trigger: "always", bonuses })
const weapon = id => ({ id, name: id, kind: "equipment", equippable: true, equipSlot: "weapon", quantity: 1, weight: 1, properties: [], modifierAttribute: "str", proficient: true, damage: { quantity: 1, sides: "d6" } })
const character = (bonuses = {}, patch = {}) => m.CharacterTemplate.fromJSON({
  id: "hero", name: "Hero", abilities: [passive(bonuses)],
  sheet: { classes: [{ className: "fighter", level: 5 }], attributes: {str:16,dex:12,con:10,int:18,wis:10,cha:10}, HP:{ current:10,max:10,currentMax:10,temporary:0,hitDice:{} } },
  equipment: {weapons:[weapon("sword"),weapon("axe")]}, ...patch,
})
const ctx = (source, delivery = "attack", extra = {}) => ({source,delivery,attribute:"str",...extra})

test("source filters distinguish weapons, unarmed, spell attacks, saves and direct damage", () => {
  const c = character({ damageBonus: [
    bonus(1), bonus(2,{scope:"attack"}), bonus(4,{scope:"weapon"}),
    bonus(8,{scope:"unarmed"}), bonus(16,{scope:"spell"}), bonus(32,{scope:"ability"}),
  ] })
  const cases = [
    [ctx("weapon"),7], [ctx("unarmed"),11], [ctx("spell"),19],
    [ctx("spell","save"),17], [ctx("spell","automatic"),17],
    [ctx("ability","attack",{abilityId:"strike"}),35],
    [ctx("ability","check",{abilityId:"check"}),33],
    [ctx("ability","automatic",{abilityId:"blast"}),33],
  ]
  for(const [context,expected] of cases) assert.equal(m.getEffectiveDamageBonus(c,0,context),expected,JSON.stringify(context))
})

test("attribute, delivery and exact source restrictions intersect rather than adding alternate matches", () => {
  const c = character({damageBonus:[bonus(7,{scope:"spell",attribute:"int",delivery:"save",spellId:"fireball"})]})
  const match=ctx("spell","save",{attribute:"int",spellId:"fireball"})
  assert.equal(m.getEffectiveDamageBonus(c,2,match),9)
  for(const mismatch of [{attribute:"cha"},{delivery:"attack"},{spellId:"ice-storm"},{spellId:undefined},{source:"weapon"}])
    assert.equal(m.getEffectiveDamageBonus(c,2,{...match,...mismatch}),2)
  const specific=character({damageBonus:[bonus(5,{scope:"weapon",weaponId:"sword"}),bonus(9,{scope:"ability",abilityId:"original"})]})
  assert.equal(specific.getEffectiveWeaponDamageBonus(weapon("sword"),3),8)
  assert.equal(specific.getEffectiveWeaponDamageBonus(weapon("axe"),3),3)
  assert.equal(m.getEffectiveDamageBonus(specific,0,ctx("unarmed")),0)
  assert.equal(m.getEffectiveDamageBonus(specific,0,ctx("ability","attack",{abilityId:"copy",originalAbilityId:"original"})),9)
})

test("sheet weapon and unarmed previews use the actual attack attribute and the same filters", () => {
  const c=character({damageBonus:[bonus(5,{scope:"unarmed",attribute:"dex"}),bonus(2,{scope:"weapon"})]}, {
    sheet:{classes:[{className:"monk",level:5}],attributes:{str:10,dex:18,con:10,int:10,wis:10,cha:10}},
  })
  const profile=m.getUnarmedAttackProfile(c)
  assert.equal(profile.attribute,"dex")
  assert.equal(profile.damageBonus,9)
  assert.equal(c.getEffectiveWeaponDamageBonus(weapon("sword"),0,"str"),2)
  assert.equal(profile.attack,c.getEffectiveAttributeModifier("dex")+c.getProficiencyBonus(),"damage filters must not change the attack roll")
})

test("legacy global, weapon, spell and weapon-owned bonuses retain their previous semantics", () => {
  const c=character({damageBonus:[bonus(1)],weaponDamageBonus:[{attribute:"str",bonus:bonus(2)}],spellDamageBonus:[{attribute:"int",bonus:bonus(4)}]})
  assert.equal(c.getEffectiveWeaponDamageBonus(weapon("sword"),3),6)
  assert.equal(m.getUnarmedAttackProfile(c).damageBonus,6,"legacy weapon bonuses also applied to unarmed")
  assert.equal(c.getEffectiveSpellDamageBonus("int",0),5)
  const enchanted={...weapon("sword"),bonuses:{weaponDamageBonus:[{bonus:bonus(7)}]}}
  const own=character({}, {equipment:{weapons:[enchanted,weapon("axe")]}})
  assert.equal(own.getEffectiveWeaponDamageBonus(enchanted,0),7)
  assert.equal(own.getEffectiveWeaponDamageBonus(weapon("axe"),0),0)
})

test("active equipment, conditions and abilities contribute; disabled or locked benefits do not", () => {
  const filter={scope:"unarmed"}
  const c=character({}, {
    abilities:[passive({damageBonus:[bonus(1,filter)]}),{...passive({damageBonus:[bonus(100,filter)]}),id:"off",kind:"active",effectDuration:"lasting",benefitsActive:false},
      {...passive({damageBonus:[bonus(1000,filter)]}),id:"locked",unlockRequirements:{minimumCharacterLevel:20}}],
    equipment:{gloves:{id:"gloves",kind:"equipment",equipSlot:"gloves",name:"Luvas",bonuses:{damageBonus:[bonus(2,filter)]}}},
  }).withSheet("conditions",[{id:"blessing",name:"Bênção",duration:{type:"manual"},bonuses:{damageBonus:[bonus(4,filter)]}}])
  assert.equal(m.getEffectiveDamageBonus(c,0,ctx("unarmed")),7)
  assert.equal(m.getEffectiveDamageBonus(c,0,ctx("weapon")),0)
})

test("formulas, manual activation dice and serialized damage filters remain reusable", () => {
  const filter={scope:"unarmed",attribute:"str"}
  const collection={damageBonus:[bonus(0,filter,{formula:"character.level"}),bonus(0,filter,{roll:{mode:"manual",dice:"1d6"}})]}
  const c=character()
  const resolved=m.resolveBonusCollectionRolls(c,collection,{"damageBonus:1":4}).bonuses
  assert.deepEqual(resolved.damageBonus[1].damageFilter,filter)
  const restored=m.CharacterTemplate.fromJSON(JSON.parse(JSON.stringify(character(resolved).toJSON())))
  assert.equal(m.getEffectiveDamageBonus(restored,0,ctx("unarmed")),9)
  assert.equal(m.getEffectiveDamageBonus(restored,0,ctx("weapon")),0)
  const fixed=character({damageBonus:[bonus(2,{scope:"unarmed"},{type:"sub"})]})
  assert.equal(m.getEffectiveDamageBonus(fixed,7,ctx("unarmed")),5)
  const flat=character({damageBonus:[bonus(12,{scope:"unarmed"},{type:"flat"})]})
  assert.equal(m.getEffectiveDamageBonus(flat,7,ctx("unarmed")),12)
})

test("legacy bonus editing is explicit and preserves rolls, formulas and the unarmed compatibility scope", () => {
  const saved={weaponDamageBonus:[{attribute:"str",bonus:bonus(2,undefined,{formula:"character.level",roll:{mode:"manual",dice:"1d6"}})}]}
  const before=structuredClone(saved)
  const entries=m.listDamageBonusEntries(saved)
  assert.deepEqual(saved,before)
  assert.equal(entries[0].bonus.damageFilter.scope,"weaponOrUnarmed")
  const edited=entries[0].update(saved,{...entries[0].bonus,damageFilter:{scope:"unarmed"}})
  assert.equal(edited.weaponDamageBonus.length,0)
  assert.equal(edited.damageBonus[0].formula,"character.level")
  assert.equal(edited.damageBonus[0].roll.dice,"1d6")
  assert.deepEqual(entries[0].remove(saved).weaponDamageBonus,[])
})

const spell = (type,index="ray",damageType="fire") => ({
  index,name:index,description:"",higherLevelText:"",slotLevel:1,classes:[],castingTime:{value:1,type:"action"},range:{origin:"target",distance:18},duration:{value:0,unit:"instantaneous"},components:[],targeting:{},
  resolution:{roll:type==="save"?{type,attribute:"dex",onSuccess:"half"}:{type},damage:[{id:"damage",dice:{quantity:1,sides:"d6"},flat:2,damageType,appliesOn:type==="attack"?"hit":type==="save"?"failed-save":"always"}]},
})
const spellResult = (c,type,index,damageType) => m.resolveSpellCastAction({requestId:"r",actorId:"dm",character:c,spell:spell(type,index,damageType),source:{attribute:"int",name:"Mago",type:"class"},castLevel:1,mode:"normal"})
const spellDamage = result => result.instances?.[0].damages[0] ?? result.damages[0]

test("authoritative spells match attack versus save and spell identity; damage bonuses never affect healing", () => {
  const c=character({damageBonus:[bonus(3,{scope:"attack"}),bonus(5,{scope:"spell",delivery:"save",spellId:"fireball",attribute:"int"}),bonus(11,{scope:"unarmed"})]})
  assert.equal(spellDamage(spellResult(c,"attack","ray")).modifier,5)
  assert.equal(spellDamage(spellResult(c,"save","fireball")).modifier,7)
  assert.equal(spellDamage(spellResult(c,"save","other")).modifier,2)
  assert.equal(spellDamage(spellResult(c,"none","missile")).modifier,2)
  assert.equal(spellDamage(spellResult(c,"save","fireball","healing")).modifier,2)
})

function actorFixture(c) {
  const data=new Map([
    ["abilities-state",{hero:{characterId:"hero",initialized:true,revision:1,character:c.toJSON()}}],
    ["hp-state",{hero:{characterId:"hero",ownerUserId:"owner",current:10,max:10,currentMax:10,temporary:0,hitDice:{}}}],
    ["conditions-state",{hero:{initialized:true,characterId:"hero",conditions:[]}}],
    ["inventory-state",{initialized:true,revision:1,partyInventory:[],groundInventory:[]}],
    ["runtime-config-state",{creationRevision:1,config:{characters:[],customSystems:[],spells:[],creatureCompendium:[],diceRollingEnabled:true}}],
  ])
  const connection={role:"MASTER",userId:"dm",lastHeartbeatAt:Date.now()}
  const socket={messages:[],deserializeAttachment:()=>connection,serializeAttachment(){},send(raw){this.messages.push(JSON.parse(raw))}}
  const storage={get:async key=>structuredClone(data.get(key)),put:async(key,value)=>{if(typeof key==="string")data.set(key,structuredClone(value));else for(const[k,v]of Object.entries(key))data.set(k,structuredClone(v))},delete:async key=>data.delete(key)}
  storage.transaction=async fn=>fn(storage)
  const actor=new m.SessionActor({storage,getWebSockets:()=>[socket]})
  return {data,socket,connection,actor,storage}
}

test("the real server applies only unarmed modifiers on an unarmed roll and only weapon modifiers on a weapon roll", async () => {
  const c=character({damageBonus:[bonus(7,{scope:"unarmed"}),bonus(13,{scope:"weapon",weaponId:"sword"})]})
  const f=actorFixture(c)
  for(const [source,expected] of [[{type:"unarmed"},11],[{type:"weapon",weaponId:"sword"},16],[{type:"weapon",weaponId:"axe"},3]]) {
    await f.actor.handleActionRoll(f.socket,f.connection,{requestId:crypto.randomUUID(),characterId:"hero",mode:"normal",source})
    const result=f.socket.messages.at(-1)
    assert.equal(result.type,"session.action.result",JSON.stringify(result))
    assert.equal(result.result.damage.modifier,expected)
  }
})

test("configured ability rolls honor attack, test, save and exact ability filters on the server", async () => {
  for(const [kind,delivery] of [["attack","attack"],["abilityCheck","check"],["targetSave","save"],["damage","automatic"]]) {
    const effect={id:"effect",name:"Efeito",kind:"active",trigger:"always",roll:{kind,attribute:"int",attackType:"other",damage:[{id:"damage",dice:"1d6+2",damageType:"fire"},{id:"heal",dice:"1d6+2",damageType:"healing"}]}}
    const c=character({damageBonus:[bonus(5,{scope:"ability",delivery,abilityId:"effect",attribute:"int"}),bonus(100,{scope:"unarmed"})]})
    const f=actorFixture(c.with("abilities",[...c.get("abilities"),effect]))
    await f.actor.handleActionRoll(f.socket,f.connection,{requestId:crypto.randomUUID(),characterId:"hero",mode:"normal",source:{type:"ability",abilityId:"effect"}})
    const result=f.socket.messages.at(-1)
    assert.equal(result.type,"session.action.result",JSON.stringify(result))
    assert.equal(result.result.damages[0].modifier,7)
    assert.equal(result.result.damages[1].modifier,2)
  }
})

test("creature damage conditions share the matcher and untrusted invalid filter shapes are rejected", () => {
  const creature={id:"creature",name:"Criatura",abilityScores:{str:16,dex:10,con:10,int:10,wis:10,cha:10},maxHp:10,armorClass:10,speed:"9 m"}
  const conditions=[{id:"condition",name:"Bônus",duration:{type:"manual"},bonuses:{damageBonus:[bonus(5,{scope:"attack"}),bonus(9,{scope:"ability",delivery:"save"})]}}]
  const feature=(kind)=>({id:"feature",name:"Ação",description:"",mechanics:{kind,attackType:"weapon",rangeType:"melee",attackBonus:3,damage:[],saveAttribute:"con",dc:13}})
  assert.equal(m.getCreatureFeatureEffectiveDamageBonus(creature,feature("attack"),conditions),5)
  assert.equal(m.getCreatureFeatureEffectiveDamageBonus(creature,feature("save"),conditions),9)
  for(const invalid of [null,[],{}, {scope:"all",delivery:"bad"},{scope:"unarmed",attribute:"luck"},{scope:"all",weaponId:""},{scope:"all",unknown:1}]) assert.equal(m.isDamageBonusFilter(invalid),false)
  assert.equal(m.isDamageBonusFilter({scope:"unarmed",attribute:"str"}),true)
})


test("initiative condition delivery retains damage filters instead of broadening them to global", async () => {
  const f=actorFixture(character())
  f.data.set("initiative-state",{initialized:true,revision:0,session:{version:1,entries:[{id:"target",name:"Alvo",sourceType:"custom",conditions:[],initiative:10}]}})
  const actor=Object.create(m.InitiativeActor.prototype)
  actor.ctx={storage:f.storage,getWebSockets:()=>[f.socket]}
  const send=damageFilter=>actor.webSocketMessage(f.socket,JSON.stringify({type:"session.initiative.operation",operation:{
    type:"initiative.conditions.bulk",characterId:"session",mode:"add",entryIds:["target"],condition:{name:"Dano desarmado",duration:{type:"manual"},bonuses:{damageBonus:[bonus(4,damageFilter)]}},
  }}))
  await send({scope:"unarmed",attribute:"str"})
  const conditions=f.data.get("initiative-state").session.entries[0].conditions
  assert.equal(conditions.length,1,JSON.stringify(f.socket.messages))
  assert.deepEqual(conditions[0].bonuses.damageBonus[0].damageFilter,{scope:"unarmed",attribute:"str"})
  await send({scope:"unarmed",delivery:"invalid"})
  assert.equal(f.socket.messages.at(-1).code,"INITIATIVE_CONDITION_INVALID")
  assert.equal(f.data.get("initiative-state").session.entries[0].conditions.length,1)
})


test("a weapon-scoped compendium enchantment follows each cloned weapon without leaking to another weapon", () => {
  const template={...weapon("template"),bonuses:{damageBonus:[bonus(5,{scope:"weapon"})]}}
  const first=m.instantiateSessionCompendiumItem({item:template,custom:true,visibility:"PUBLIC"})
  const second=m.instantiateSessionCompendiumItem({item:template,custom:true,visibility:"PUBLIC"})
  assert.notEqual(first.id,second.id)
  const c=character({}, {equipment:{weapons:[first,second,weapon("axe")]}})
  assert.equal(c.getEffectiveWeaponDamageBonus(first,0),5)
  assert.equal(c.getEffectiveWeaponDamageBonus(second,0),5)
  assert.equal(c.getEffectiveWeaponDamageBonus(weapon("axe"),0),0)
  assert.equal(m.getUnarmedAttackProfile(c).damageBonus,3)
})
