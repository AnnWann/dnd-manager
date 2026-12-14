import type { CustomFormulaVariable } from "../../../lib/customSystems/CustomFormulaEngine"
import { useMemo, useRef, useState } from "react"
import { Input } from "../../../components/ui/Input"
import { Textarea } from "../../../components/ui/Textarea"
import { FormulaVariablePicker } from "../../customSystems/FormulaVariablePicker"
import { listCharacterFormulaVariables } from "../../../lib/customSystems/CharacterFormulaVariables"
import { insertMacroVariable, macroVariableToken } from "../../../models/characters/characterMacroExpressions"
import type { CharacterTemplate } from "../../../models/characters/CharacterTemplate"

export function MacroExpressionEditor({ character, value, onChange, multiline = false, label = "Expressão", text = false, structured = false, references = [] }: {
  character: CharacterTemplate; value: string; onChange: (value: string) => void; multiline?: boolean; label?: string; text?: boolean; structured?: boolean; references?: CustomFormulaVariable[]
}) {
  const field = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  const selection = useRef({ start: value.length, end: value.length })
  const [error, setError] = useState("")
  const variables = useMemo(() => listCharacterFormulaVariables(character).filter(variable => structured ? variable.valueType !== "dice" : variable.valueType === "number").concat(references), [character, structured, references])
  function remember() {
    if (field.current) selection.current = { start: field.current.selectionStart ?? value.length, end: field.current.selectionEnd ?? value.length }
  }
  function insert(path: string) {
    const token = structured ? (text ? (path.includes("-") ? `@{${path}}` : `{{${path}}}`) : (path.includes("-") ? `@{${path}}` : path)) : macroVariableToken(path)
    let result
    if (multiline) {
      // The line label is not part of the dice expression.
      const lineStart = value.lastIndexOf("\n", selection.current.start - 1) + 1
      const lineEnd = value.indexOf("\n", selection.current.start)
      const line = value.slice(lineStart, lineEnd < 0 ? value.length : lineEnd)
      const colon = line.indexOf(":")
      const expressionStart = lineStart + (colon < 0 ? 0 : colon + 1)
      const start = Math.max(expressionStart, selection.current.start)
      const end = Math.max(start, selection.current.end)
      const expression = value.slice(expressionStart, lineEnd < 0 ? value.length : lineEnd)
      const inserted = insertMacroVariable(expression, token, start - expressionStart, Math.min(end - expressionStart, expression.length))
      result = { value: value.slice(0, expressionStart) + inserted.value + (lineEnd < 0 ? "" : value.slice(lineEnd)), cursor: expressionStart + inserted.cursor }
      if (inserted.value.length > 160) { setError("A expressão atingiu o limite de caracteres."); return }
    } else {
      result = insertMacroVariable(value, token, selection.current.start, selection.current.end, text || structured)
      if (result.value.length > (structured ? (text ? 2000 : 1000) : 160)) { setError("A expressão atingiu o limite de caracteres."); return }
    }
    setError("")
    onChange(result.value)
    selection.current = { start: result.cursor, end: result.cursor }
    requestAnimationFrame(() => {
      field.current?.focus()
      field.current?.setSelectionRange(result.cursor, result.cursor)
    })
  }
  const props = {
    "aria-label": label, value, spellCheck: false,
    onSelect: remember,
    onBlur: remember,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { remember(); setError(""); onChange(event.target.value) },
    ref: (element: HTMLInputElement | HTMLTextAreaElement | null) => { field.current = element },
  }
  return <div className="grid min-w-0 content-start gap-2">
    {multiline ? <Textarea {...props} rows={6} /> : <Input {...props} maxLength={structured ? (text ? 2000 : 1000) : 160} />}
    <div className="flex flex-wrap items-center gap-2">
      <FormulaVariablePicker standardLabel={structured ? "Ficha" : undefined} customLabel={structured ? "Etapas e parâmetros" : undefined} initialCategory={structured ? (references.length ? "custom" : "standard") : undefined} variables={variables} onSelect={insert} buttonLabel={structured ? "Adicionar referência" : "Adicionar variável"} />
      <span className="text-[11px] text-textMuted">{structured ? (text ? "Use {{expressão}} no texto. Aceita **negrito** e referências de etapas anteriores." : "Selecione valores da ficha, parâmetros e resultados anteriores.") : text ? "Insere o valor atual da ficha no texto. Aceita formatação como **negrito**." : "Insere na posição do cursor. Usa os valores atuais da ficha ao executar."}</span>
    </div>
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
  </div>
}
