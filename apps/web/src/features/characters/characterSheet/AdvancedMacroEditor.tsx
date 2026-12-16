import { ChevronUp, ChevronDown, Plus, X } from "lucide-react"
import { Button } from "../../../components/ui/Button"
import { Input } from "../../../components/ui/Input"
import { Select } from "../../../components/ui/Select"
import { MacroExpressionEditor } from "./MacroExpressionEditor"
import { macroReferenceCatalog } from "../../../models/characters/macroReferenceCatalog"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"
import { macroRowKind, macroStepKey, type CharacterMacro, type CharacterMacroRow, type CharacterMacroRowKind } from "../../../models/characters/characterMacros"
const kindNames = { roll: "Rolagem", attack: "Ataque", damage: "Dano", value: "Calcular valor / variável", text: "Mostrar texto" }
export function AdvancedMacroEditor({draft,onChange,character}:{draft:CharacterMacro;onChange:(v:CharacterMacro)=>void;character:CharacterTemplate}){
 const setDraft=onChange
 function patchRow(index:number,patch:Partial<CharacterMacroRow>){onChange({...draft,rolls:draft.rolls.map((r,i)=>i===index?{...r,...patch}:r)})}
 function moveRow(index:number,delta:number){if(index+delta<0||index+delta>=draft.rolls.length)return;const rows=[...draft.rolls];[rows[index],rows[index+delta]]=[rows[index+delta],rows[index]];onChange({...draft,rolls:rows})}
 function nextKey(prefix:string){const names=new Set(draft.rolls.flatMap((r,i)=>[macroStepKey(r,i),...(r.captures??[]).map(c=>c.name)]));let n=1;while(names.has(prefix+n))n++;return prefix+n}
 return <div className="grid gap-3">
      {draft.rolls.map((row, index) => <div key={index} className="grid min-w-0 gap-2 rounded-lg border border-border bg-bg p-3">
        <div className="flex items-start gap-1">
          <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-xs text-textMuted">Título no cartão<Input aria-label={`Rótulo ${index + 1}`} placeholder="Nome desta etapa" maxLength={100} value={row.label} onChange={e => patchRow(index, { label: e.target.value })} /></label>
            <label className="grid gap-1 text-xs text-textMuted">Salvar resultado em<Input aria-label={`Variável da etapa ${index + 1}`} placeholder="ataque" maxLength={40} value={macroStepKey(row, index)} onChange={e => patchRow(index, { key: e.target.value })} /></label>
          </div>
          <Button size="icon" variant="ghost" title="Mover etapa para cima" aria-label={`Subir etapa ${index + 1}`} disabled={index === 0} onClick={() => moveRow(index, -1)}><ChevronUp size={15} /></Button>
          <Button size="icon" variant="ghost" title="Mover etapa para baixo" aria-label={`Descer etapa ${index + 1}`} disabled={index === draft.rolls.length - 1} onClick={() => moveRow(index, 1)}><ChevronDown size={15} /></Button>
          <Button size="icon" variant="ghost" title="Remover etapa" aria-label={`Remover linha ${index + 1}`} disabled={draft.rolls.length === 1} onClick={() => setDraft({ ...draft, rolls: draft.rolls.filter((_, i) => i !== index) })}><X size={16} /></Button>
        </div>
        <label className="grid gap-1 text-xs text-textMuted">Tipo da etapa
          <Select aria-label={`Tipo da linha ${index + 1}`} value={macroRowKind(row)} onChange={e => patchRow(index, { kind: e.target.value as CharacterMacroRowKind, criticalWhen: undefined })}>
            {Object.entries(kindNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs text-textMuted">{macroRowKind(row) === "text" ? "Texto com referências" : "Expressão"}</label>
        <MacroExpressionEditor structured references={macroReferenceCatalog(draft, index)} character={character} label={`${["text", "value"].includes(macroRowKind(row)) ? "Conteúdo" : "Expressão"} ${index + 1}`} value={row.expression} onChange={value => patchRow(index, { expression: value })} text={macroRowKind(row) === "text"} />
        <label className="grid gap-1 text-xs text-textMuted">Executar se (expressão booleana; vazio = sempre)</label>
        <MacroExpressionEditor structured references={macroReferenceCatalog(draft, index)} character={character} label={`Condição da etapa ${index + 1}`} value={row.when ?? ""} onChange={value => patchRow(index, { when: value })} />
        <label className="flex items-center gap-2 text-xs text-textMuted"><input type="checkbox" checked={!row.hidden} onChange={e => patchRow(index, { hidden: !e.target.checked })} />Publicar esta etapa no cartão</label>
        {["roll", "attack", "damage"].includes(macroRowKind(row)) && <p className="text-xs text-textMuted">Referências: <code>{macroStepKey(row, index)}.total</code> · <code>{macroStepKey(row, index)}.natural</code> (d20 mantido) · <code>{macroStepKey(row, index)}.modifier</code> · <code>{macroStepKey(row, index)}.die1</code> (primeiro dado lançado).</p>}
        <details className="rounded-lg border border-border p-2" open={row.captures?.length ? true : undefined}>
          <summary className="cursor-pointer text-xs text-textH">Capturar valores em outras variáveis</summary>
          <div className="mt-2 grid gap-3">{(row.captures ?? []).map((capture, n) => <div key={n} className="grid min-w-0 gap-2 rounded-lg border border-border p-2">
            <div className="flex gap-1"><Input aria-label={`Nome da captura ${index + 1}.${n + 1}`} placeholder="d20" maxLength={40} value={capture.name} onChange={e => patchRow(index, { captures: row.captures!.map((c, i) => i === n ? {...c, name:e.target.value} : c) })} /><Button size="icon" variant="ghost" aria-label={`Remover captura ${index + 1}.${n + 1}`} onClick={() => patchRow(index, { captures: row.captures!.filter((_, i) => i !== n) })}><X size={14}/></Button></div>
            <MacroExpressionEditor structured references={macroReferenceCatalog(draft, index, n)} character={character} label={`Expressão da captura ${index + 1}.${n + 1}`} value={capture.expression} onChange={expression => patchRow(index, {captures:row.captures!.map((c,i)=>i===n?{...c,expression}:c)})}/>
          </div>)}<Button size="sm" disabled={(row.captures?.length ?? 0) >= 8} onClick={() => patchRow(index, { captures: [...(row.captures ?? []), { name: nextKey("valor"), expression: ["roll","attack","damage"].includes(macroRowKind(row)) ? `${macroStepKey(row,index)}.${macroRowKind(row) === "attack" ? "natural" : "total"}` : macroStepKey(row,index) }] })}><Plus size={14}/>Captura</Button></div>
        </details>
        {macroRowKind(row) === "damage" && <details className="rounded-lg border border-border p-2" open={row.criticalWhen ? true : undefined}>
          <summary className="cursor-pointer text-xs text-textH">Regra de dano crítico da campanha (opcional)</summary>
          <p className="my-2 text-xs text-textMuted">Aplicar aos dados desta etapa somente quando a expressão abaixo for verdadeira. Deixe vazio para controlar o dano pela própria expressão.</p>
          <MacroExpressionEditor structured references={macroReferenceCatalog(draft, index)} character={character} label={`Condição de crítico da etapa ${index + 1}`} value={row.criticalWhen ?? ""} onChange={criticalWhen => patchRow(index,{criticalWhen})}/>
        </details>}
      </div>)}
      <Button size="sm" variant="secondary" disabled={draft.rolls.length >= 40} onClick={() => setDraft({ ...draft, rolls: [...draft.rolls, { key: nextKey("etapa"), label: "Nova etapa", kind: "value", expression: "0" }] })}><Plus size={14} />Etapa</Button>
      <details className="rounded-lg border border-border p-3 text-xs text-textMuted"><summary className="cursor-pointer font-semibold text-textH">Expressões e referências</summary>
        <div className="mt-2 grid gap-2"><p>Etapas são executadas de cima para baixo. Nomeie o resultado e use referências nas próximas etapas ou em capturas.</p>
          <p><code>ataque.natural == 20</code> compara o dado mantido; <code>ataque.total &gt;= input.ca</code> compara o total com um parâmetro.</p>
          <p><code>if(ataque.natural == 20, 6d6, 3d6)</code> rola somente o ramo escolhido. <code>dice(input.nivel, 6)</code> aceita uma quantidade calculada.</p>
          <p>Uma referência como <code>input.ca</code> cria um campo de parâmetro na macro, disponível antes de executar.</p>
          <p><code>floor(dano.total / 2)</code> calcula um valor. Use <code>&amp;&amp;</code>, <code>||</code>, <code>!</code>, comparações e operadores aritméticos. Funções: if, min, max, sum, floor, ceil, round, abs, clamp, number e string.</p>
          <p>Texto: <code>{"**Dano:** {{dano.total}} · {{if(ataque.natural == 20, 'Crítico!', 'Normal')}}"}</code>. Uma etapa ignorada disponibiliza <code>nome.executed == false</code>; proteja a leitura com <code>if(nome.executed, nome.total, 0)</code>.</p>
        </div>
      </details>

 </div>
}
