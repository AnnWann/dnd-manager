import { useLayoutEffect, useRef, useState } from "react"
import { Select } from "../../../components/ui/Select"
import { macroTextParts } from "../../../models/characters/macroTextParts"
import { referenceToken, referenceLabel, type VisualReference } from "../../../models/characters/macroVisualEditor"


function serialize(node:Node):string{
 if(node.nodeType===Node.TEXT_NODE)return node.textContent??""
 if(!(node instanceof HTMLElement))return ""
 if(node.dataset.expression!==undefined)return `{{${node.dataset.expression}}}`
 if(node.tagName==="BR")return "\n"
 return Array.from(node.childNodes).map((n,i)=>`${i>0&&n instanceof HTMLElement&&n.tagName==="DIV"?"\n":""}${serialize(n)}`).join("")
}
export function MacroTextBuilder({value,onChange,refs,label}:{value:string;onChange:(v:string)=>void;refs:VisualReference[];label:string}){
 const root=useRef<HTMLDivElement>(null),selection=useRef<Range|null>(null)
 const [selected,setSelected]=useState("")
 function chip(expression:string){
  const element=document.createElement("span")
  element.contentEditable="false";element.dataset.expression=expression
  element.className="mx-0.5 inline-flex items-center gap-1 rounded bg-accentBg px-1.5 py-0.5 text-xs font-medium text-textH"
  const title=document.createElement("span");title.dataset.referenceLabel="true";title.textContent=referenceLabel(expression.replace(/^@\{(.+)\}$/,"$1"),refs)
  const remove=document.createElement("button");remove.type="button";remove.textContent="×";remove.dataset.removeReference="true";remove.setAttribute("aria-label",`Remover referência ${title.textContent}`)
  element.append(title,remove);return element
 }
 useLayoutEffect(()=>{
  const element=root.current;if(!element)return
  if(serialize(element)!==value){
   try{element.replaceChildren(...macroTextParts(value).map(part=>"text"in part?document.createTextNode(part.text):chip(part.expression)))}catch{element.textContent=value}
  }else for(const token of element.querySelectorAll<HTMLElement>("[data-expression]")){const name=referenceLabel(token.dataset.expression!.replace(/^@\{(.+)\}$/,"$1"),refs);token.querySelector("[data-reference-label]")!.textContent=name;token.querySelector("button")?.setAttribute("aria-label",`Remover referência ${name}`)}
 })
 function remember(){const current=window.getSelection();if(current?.rangeCount&&root.current?.contains(current.anchorNode))selection.current=current.getRangeAt(0).cloneRange()}
 function publish(){if(root.current){const next=serialize(root.current);onChange(next)}}
 function insert(path:string){
  const element=root.current;if(!element)return
  element.focus()
  const range=selection.current&&element.contains(selection.current.commonAncestorContainer)?selection.current:document.createRange()
  if(range!==selection.current){range.selectNodeContents(element);range.collapse(false)}
  range.deleteContents()
  const token=chip(referenceToken(path)),space=document.createTextNode(" "),fragment=document.createDocumentFragment();fragment.append(token,space);range.insertNode(fragment)
  range.setStartAfter(space);range.collapse(true);window.getSelection()?.removeAllRanges();window.getSelection()?.addRange(range);selection.current=range.cloneRange();publish();setSelected("");requestAnimationFrame(()=>requestAnimationFrame(()=>{element.focus();window.getSelection()?.removeAllRanges();window.getSelection()?.addRange(range)}))
 }
 return <div className="grid min-w-0 gap-2">
  <div ref={root} contentEditable suppressContentEditableWarning role="textbox" aria-label={label} aria-multiline spellCheck className="min-h-24 whitespace-pre-wrap break-words rounded-lg border border-border bg-bg p-3 text-sm text-textH focus:outline-none focus:ring-2 focus:ring-accent" onInput={()=>{remember();publish()}} onKeyUp={remember} onMouseUp={remember} onBlur={remember} onClick={e=>{const button=(e.target as HTMLElement).closest("[data-remove-reference]");if(button){button.parentElement?.remove();publish()}}} onDrop={e=>e.preventDefault()} onPaste={e=>{
   e.preventDefault();const text=e.clipboardData.getData("text/plain"),current=window.getSelection();if(!current?.rangeCount||!root.current?.contains(current.anchorNode))return;const range=current.getRangeAt(0);range.deleteContents();const node=document.createTextNode(text);range.insertNode(node);range.setStartAfter(node);range.collapse(true);remember();publish()
  }}/>
  <div className="max-w-full"><Select aria-label={`Inserir resultado em ${label}`} value={selected} onChange={e=>{setSelected(e.target.value);if(e.target.value)insert(e.target.value)}}><option value="">+ Inserir resultado no texto</option>{["Resultados anteriores","Ficha","Parâmetros"].map(group=><optgroup key={group} label={group}>{refs.filter(r=>r.group===group).map(r=><option key={r.value} value={r.value}>{r.label}</option>)}</optgroup>)}</Select></div>
  <p className="text-[11px] text-textMuted">Escreva normalmente e insira os resultados pelo botão. Aceita **negrito**.</p>
 </div>
}
