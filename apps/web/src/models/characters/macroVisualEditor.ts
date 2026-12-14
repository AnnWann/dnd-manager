import { compileMacroExpression, type CompiledMacroExpression } from "../../../../../packages/game-core/src/macroExpression"
import { listCharacterFormulaVariables } from "../../lib/customSystems/CharacterFormulaVariables"
import type { CharacterTemplate } from "./CharacterTemplate"
import { macroReferenceCatalog } from "./macroReferenceCatalog"
import { macroRowKind, macroStepKey, type CharacterMacro } from "./characterMacros"

type Node = CompiledMacroExpression["node"]
export type VisualOperand = { type: "number"; value: number } | { type: "reference"; value: string } | { type: "boolean"; value: boolean } | { type: "text"; value: string }
export type VisualComparison = { left: VisualOperand; operator: "==" | "!=" | ">=" | "<=" | ">" | "<"; right: VisualOperand }
export type VisualCondition = { join: "&&" | "||"; clauses: VisualComparison[] }
export type VisualTerm = { sign: 1 | -1; operand: VisualOperand }
export type VisualBasicFormula = { dice?: { count: number; sides: number; mode?: "advantage" | "disadvantage" }; terms: VisualTerm[] }
export type VisualFormula = { type: "basic"; value: VisualBasicFormula } | { type: "choice"; condition: VisualCondition; yes: VisualBasicFormula; no: VisualBasicFormula } | { type: "math"; operator: "+" | "-" | "*" | "/" | "half"; left: VisualOperand; right: VisualOperand }
export type VisualReference = { value: string; label: string; type: "number" | "boolean" | "text"; group: "Resultados anteriores" | "Ficha" | "Parâmetros" }
export function referenceToken(path: string): string { return path.includes("-") ? `@{${path}}` : path }
export function operandExpression(v: VisualOperand): string { return v.type === "reference" ? referenceToken(v.value) : v.type === "text" ? JSON.stringify(v.value) : String(v.value) }
function operand(node: Node): VisualOperand | null {
  if (node.type === "reference") return { type: "reference", value: node.path }
  if (node.type === "literal") return typeof node.value === "number" ? {type:"number",value:node.value} : typeof node.value === "boolean" ? {type:"boolean",value:node.value} : {type:"text",value:node.value}
  if (node.type === "unary" && node.op === "-" && node.value.type === "literal" && typeof node.value.value === "number") return { type: "number", value: -node.value.value }
  return null
}
function conditionNode(node: Node): VisualCondition | null {
  if (node.type === "binary" && ["&&", "||"].includes(node.op)) {
    const a = conditionNode(node.left), b = conditionNode(node.right), join = node.op as "&&" | "||"
    if (!a || !b || (a.clauses.length > 1 && a.join !== join) || (b.clauses.length > 1 && b.join !== join)) return null
    return { join, clauses: [...a.clauses, ...b.clauses] }
  }
  if (node.type === "binary" && ["==", "!=", ">=", "<=", ">", "<"].includes(node.op)) {
    const left=operand(node.left), right=operand(node.right)
    return left && right ? {join:"&&",clauses:[{left,right,operator:node.op as VisualComparison["operator"]}]} : null
  }
  if (node.type === "unary" && node.op === "!") {
    const inner=conditionNode(node.value)
    if(inner?.clauses.length){const invert:Record<VisualComparison["operator"],VisualComparison["operator"]>={"==":"!=","!=":"==",">=":"<","<=":">",">":"<=","<":">="};return{join:inner.join==="&&"?"||":"&&",clauses:inner.clauses.map(c=>({...c,operator:invert[c.operator]}))}}
  }
  if (node.type === "reference") return { join: "&&", clauses: [{left:{type:"reference",value:node.path},operator:"==",right:{type:"boolean",value:true}}] }
  if (node.type === "unary" && node.op === "!" && node.value.type === "reference") return { join: "&&", clauses: [{left:{type:"reference",value:node.value.path},operator:"==",right:{type:"boolean",value:false}}] }
  if (node.type === "literal" && node.value === true) return { join:"&&",clauses:[] }
  return null
}
function parse(source: string, macro: CharacterMacro): Node | null {
  try { return compileMacroExpression(source,true,new Set(macro.rolls.flatMap((r,i)=>[macroStepKey(r,i),...(r.captures??[]).map(c=>c.name)]))).node } catch { return null }
}
export function readVisualCondition(source: string | undefined, macro: CharacterMacro): VisualCondition | null {
  if (!source?.trim()) return {join:"&&",clauses:[]}
  const node=parse(source,macro)
  return node ? conditionNode(node) : null
}
export function writeVisualCondition(condition: VisualCondition): string {
  return condition.clauses.map(c=>`(${operandExpression(c.left)} ${c.operator} ${operandExpression(c.right)})`).join(` ${condition.join} `)
}
function basic(node: Node): VisualBasicFormula | null {
  const result: VisualBasicFormula={terms:[]}
  function visit(n:Node,sign:1|-1):boolean {
    if(n.type==="binary"&&["+","-"].includes(n.op))return visit(n.left,sign)&&visit(n.right,n.op==="-"?(sign===1?-1:1):sign)
    if(n.type==="dice"){
      if(result.dice||sign===-1)return false
      result.dice={count:n.count,sides:n.sides,mode:n.mode};return true
    }
    const value=operand(n)
    if(!value||!["reference","number"].includes(value.type))return false
    result.terms.push({sign,operand:value});return true
  }
  return visit(node,1)?result:null
}
export function readVisualFormula(source:string,macro:CharacterMacro):VisualFormula|null{
  const node=parse(source,macro)
  if(!node)return null
  if(node.type==="if"){
    const condition=conditionNode(node.condition),yes=basic(node.yes),no=basic(node.no)
    return condition&&yes&&no?{type:"choice",condition,yes,no}:null
  }
  const value=basic(node)
  if(value)return{type:"basic",value}
  if(node.type==="call"&&node.name==="floor"&&node.args[0]?.type==="binary"&&node.args[0].op==="/"&&node.args[0].right.type==="literal"&&node.args[0].right.value===2){const left=operand(node.args[0].left);return left?{type:"math",operator:"half",left,right:{type:"number",value:2}}:null}
  if(node.type==="binary"&&["+","-","*","/"].includes(node.op)){const left=operand(node.left),right=operand(node.right);return left&&right?{type:"math",operator:node.op as "+"|"-"|"*"|"/",left,right}:null}
  return null
}
export function writeVisualBasic(value:VisualBasicFormula):string{
  let source=value.dice?`${value.dice.mode==="advantage"?"a-":value.dice.mode==="disadvantage"?"d-":""}${value.dice.count}d${value.dice.sides}`:""
  for(const term of value.terms){const v=operandExpression(term.operand);source+=source?` ${term.sign===1?"+":"-"} ${v}`:term.sign===1?v:`-${v}`}
  return source||"0"
}
export function writeVisualFormula(value:VisualFormula):string{
  if(value.type==="basic")return writeVisualBasic(value.value)
  if(value.type==="choice")return `if(${writeVisualCondition(value.condition)||"true"}, ${writeVisualBasic(value.yes)}, ${writeVisualBasic(value.no)})`
  return value.operator==="half"?`floor(${operandExpression(value.left)} / 2)`:`${operandExpression(value.left)} ${value.operator} ${operandExpression(value.right)}`
}
const attrs:Record<string,string>={str:"Força",dex:"Destreza",con:"Constituição",int:"Inteligência",wis:"Sabedoria",cha:"Carisma"}
export function visualReferences(macro:CharacterMacro,index:number,character:CharacterTemplate):VisualReference[]{
  const result:VisualReference[]=macroReferenceCatalog(macro,index).filter(v=>!/(?:rawTotal|keptCount|\.min$|\.max$|\.group|\.die[3-9]|\.die\d\d)/.test(v.path)).map(v=>({value:v.path,label:v.label.replace(/ \([^)]*\)/g,"").replace("total final","total (com bônus)").replace("d20 natural mantido","dado natural (sem bônus)"),type:v.valueType==="boolean"?"boolean":v.valueType==="text"?"text":"number",group:v.path.startsWith("input.")?"Parâmetros":"Resultados anteriores"}))
  result.push({value:"character.proficiencyBonus",label:"Bônus de proficiência",type:"number",group:"Ficha"},{value:"character.level",label:"Nível do personagem",type:"number",group:"Ficha"})
  Object.entries(attrs).forEach(([key,label])=>result.push({value:`character.attributeModifier.${key}`,label:`${label} (modificador)`,type:"number",group:"Ficha"}))
  return result
}
export function referenceLabel(path:string,refs:VisualReference[],character?:CharacterTemplate):string{
  return refs.find(r=>r.value===path)?.label??(character?listCharacterFormulaVariables(character).find(v=>v.path===path)?.label:undefined)??"Valor personalizado"
}
export function visualSummary(source:string,macro:CharacterMacro,refs:VisualReference[]):string{
  const formula=readVisualFormula(source,macro)
  if(!formula)return "Cálculo personalizado"
  if(formula.type==="choice")return "Dados diferentes conforme o resultado"
  if(formula.type==="math")return formula.operator==="half"?`Metade de ${formula.left.type==="reference"?referenceLabel(formula.left.value,refs):operandExpression(formula.left)}`:"Cálculo com resultados"
  return [formula.value.dice?`${formula.value.dice.count}d${formula.value.dice.sides}`:"",...formula.value.terms.map(t=>`${t.sign===-1?"− ":""}${t.operand.type==="reference"?referenceLabel(t.operand.value,refs):operandExpression(t.operand)}`)].filter(Boolean).join(" + ")
}
export type MacroStarter="attack"|"roll"|"dc"|"text"
export function macroFromStarter(id:string,starter:MacroStarter):CharacterMacro{
  const base={version:2 as const,id,name:"",description:"",favorite:false}
  if(starter==="attack")return{...base,name:"Ataque e dano",rolls:[{key:"ataque",kind:"attack",label:"Ataque",expression:"1d20 + @int.mod + @proficiency"},{key:"dano",kind:"damage",label:"Dano",expression:"3d6",criticalWhen:"ataque.natural == 20"}]}
  if(starter==="dc")return{...base,name:"CD da magia",rolls:[{key:"cd",kind:"value",label:"CD de resistência",expression:"8 + @proficiency + @int.mod"}]}
  if(starter==="text")return{...base,name:"Mensagem",rolls:[{key:"mensagem",kind:"text",label:"Mensagem",expression:"Sua mensagem aqui."}]}
  return{...base,name:"Rolagem simples",rolls:[{key:"rolagem",kind:"roll",label:"Rolagem",expression:"1d20"}]}
}
