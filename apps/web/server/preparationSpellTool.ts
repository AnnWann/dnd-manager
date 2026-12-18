const text={type:"string"} as const
const object=(properties:Record<string,unknown>,required:string[]=[])=>({type:"object",properties,required,additionalProperties:false})
const number={type:"number",minimum:0}
const attribute={type:"string",enum:["str","dex","con","int","wis","cha"]}
const scaling=object({
 type:{type:"string",enum:["step","thresholds"]},source:{type:"string",enum:["slot-level","character-level"]},
 startLevel:{type:"integer",minimum:0,maximum:20},interval:{type:"integer",minimum:1,maximum:20},
 amountPerStep:{type:"integer",minimum:-100,maximum:100},maxSteps:{type:"integer",minimum:0,maximum:20},
 thresholds:{type:"array",maxItems:20,items:object({level:{type:"integer",minimum:0,maximum:20},amount:{type:"integer",minimum:-100,maximum:100}},["level","amount"])},
},["type","source"])
const fields={
 ...object({
  name:{...text,minLength:1,maxLength:160},description:text,higherLevelText:text,displayName:text,headcanon:text,
  slotLevel:{type:"integer",minimum:0,maximum:9,description:"0 is a cantrip."},
  school:{...text,description:"abjuration, conjuration, divination, enchantment, evocation, illusion, necromancy, transmutation, or a custom school name."},
  classes:{type:"array",items:text},
  castingTime:object({value:number,type:{type:"string",enum:["action","bonusAction","reaction","minute","hour","special"]},reactionWhen:text,special:text},["value","type"]),
  range:object({origin:{type:"string",enum:["self","touch","point","target","ally","enemy"]},distance:{...number,description:"Distance in meters."},area:object({shape:{type:"string",enum:["circle","square","cone","line"]},size:{...number,description:"Area size in meters."}},["shape","size"])},["origin","distance"]),
  duration:object({value:number,unit:{type:"string",enum:["instantaneous","turn","round","minute","hour","day","special","untilDispelled","short rest","long rest","permanent"]}},["value","unit"]),
  concentration:{type:"boolean"},ritual:{type:"boolean"},components:{type:"array",items:{type:"string",enum:["V","S","M"]}},material:text,
  resourceCost:object({resource:{type:"string",enum:["ki","sorceryPoints","channelDivinity"]},amount:{type:"integer",minimum:1}},["resource","amount"]),
  resolution:object({
   roll:object({type:{type:"string",enum:["none","attack","save"]},attribute,onSuccess:{type:"string",enum:["none","half","full"]}},["type"]),
   instances:object({base:{type:"integer",minimum:1,maximum:100},scaling},["base"]),
   damage:{type:"array",maxItems:30,items:object({
    id:text,label:text,damageType:text,dice:object({quantity:{type:"integer",minimum:1,maximum:100},sides:{type:"string",enum:["d2","d3","d4","d6","d8","d10","d12","d20","d100"]}},["quantity","sides"]),
    flat:{type:"number"},addCastingModifier:{type:"boolean"},appliesOn:{type:"string",enum:["hit","failed-save","successful-save","always"]},critical:{type:"boolean"},diceScaling:scaling,
   })},
  },["roll"]),
  targeting:object({kind:{type:"string",enum:["self","single-creature","multiple-creatures","area","object","special"]},targetsSelf:{type:"boolean"},targetCount:{type:"integer",minimum:1},canTargetMoreAtHigherLevels:{type:"boolean"},affectsArea:{type:"boolean"}}),
 },["name","slotLevel","school"]),
 // The same JSON importer as the spell editor accepts additional optional spell fields.
 additionalProperties:true,
}

function partialFields(value:unknown):unknown{
 if(Array.isArray(value))return value.map(partialFields)
 if(!value||typeof value!=="object")return value
 return Object.fromEntries(Object.entries(value).filter(([key])=>key!=="required").map(([key,child])=>[key,partialFields(child)]))
}

export const spellProposalTool={
 name:"submit_spell_proposal",
 description:"Propose up to 30 new or edited spells for the campaign compendium. Get baseRevision from search_campaign_catalogue(kind=spell). Omit spellIndex to CREATE a new homebrew spell; fields must contain name, slotLevel and school. To EDIT, first read get_campaign_catalogue_entry(kind=spell,id=spellIndex), then supply that spellIndex and only changed fields. Nested object patches preserve omitted fields; arrays are replaced in full. Spell identity and sheet references are preserved; official spell edits become campaign rebalances. Optional resolution defines attacks, saves, damage, healing (damageType=healing) and scaling. The master reviews before/after and must approve before publication. Use list_my_proposals after approval to obtain published indexes. A spellIndex from another campaign or outside the published catalogue is rejected.",
 inputSchema:object({title:text,description:text,baseRevision:{type:"integer",minimum:1},changes:{type:"array",minItems:1,maxItems:30,items:object({id:text,spellIndex:{...text,description:"Existing published spell index to edit; omit to create."},fields:partialFields(fields)},["id","fields"])}},["title","description","baseRevision","changes"]),
}
