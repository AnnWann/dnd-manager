import type {CompendiumCreature} from "../../models/creatures/CompendiumCreature.js"
import type {Spell} from "../../models/magic/spells/Spell.js"
import {parsePreparationInput,type PreparationInput} from "./preparation.js"
export type ProposedChange={id:string;entryId?:string;baseRevision?:number;before?:PreparationInput;input:PreparationInput}
export type CreatureProposalChange={id:string;creature:CompendiumCreature;beforeCreature?:CompendiumCreature;baseRevision:number}
export type SpellProposalChange={id:string;spell:Spell;beforeSpell?:Spell;baseRevision:number}
export type PreparationProposal={id:string;title:string;description:string;agentName:string;status:"PENDING"|"APPROVED"|"PARTIAL"|"REJECTED";changes:(ProposedChange|CreatureProposalChange|SpellProposalChange)[];approvedChangeIds:string[];publishedEntries:{changeId:string;entryId:string;revision:number}[];createdAt:string;reviewedAt?:string|null}
export function parseProposalChanges(raw:unknown):ProposedChange[]|null{
 if(!Array.isArray(raw)||raw.length<1||raw.length>30)return null
 const ids=new Set<string>(),targets=new Set<string>(),changes:ProposedChange[]=[]
 for(const change of raw){
  if(!change||typeof change!=="object"||typeof change.id!=="string"||!change.id.trim()||change.id.length>100||ids.has(change.id))return null
  const input=parsePreparationInput(change.input)
  if(!input)return null
  ids.add(change.id)
  if(change.entryId!==undefined){
   if(typeof change.entryId!=="string"||!change.entryId||change.entryId.length>100||targets.has(change.entryId)||!Number.isSafeInteger(change.baseRevision)||change.baseRevision<1)return null
   targets.add(change.entryId);changes.push({id:change.id,entryId:change.entryId,baseRevision:change.baseRevision,input})
  }else{if(change.baseRevision!==undefined)return null;changes.push({id:change.id,input})}
 }
 return changes
}
