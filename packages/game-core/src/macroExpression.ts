/** Bounded expression language for macros. No JS evaluation or object access. */
export type MacroScalar = number | string | boolean
export type MacroDiceGroup = { quantity: number; sides: number; rolls: number[]; kept?: number; mode?: "advantage" | "disadvantage" }
type Node =
  | { type: "literal"; value: MacroScalar }
  | { type: "reference"; path: string }
  | { type: "dice"; count: number; sides: number; mode?: "advantage" | "disadvantage" }
  | { type: "unary"; op: string; value: Node }
  | { type: "binary"; op: string; left: Node; right: Node }
  | { type: "call"; name: string; args: Node[] }
  | { type: "if"; condition: Node; yes: Node; no: Node }
type Token = { kind: "number" | "string" | "reference" | "dice" | "symbol" | "end"; text: string; value?: MacroScalar }
export type CompiledMacroExpression = { node: Node; references: string[]; hasDice: boolean }
const arities: Record<string, [number, number]> = { min: [1, 20], max: [1, 20], sum: [1, 20], round: [1, 1], floor: [1, 1], ceil: [1, 1], abs: [1, 1], clamp: [3, 3], number: [1, 1], string: [1, 1], dice: [2, 2], if: [3, 3] }
function tokenize(source: string): Token[] {
  if (!source.trim() || source.length > 1000) throw Error("Use uma expressão de 1 a 1000 caracteres.")
  const tokens: Token[] = []
  let at = 0
  while (at < source.length) {
    const rest = source.slice(at)
    if (/^\s/.test(rest)) { at++; continue }
    let match: RegExpMatchArray | null
    if ((match = rest.match(/^@\{([^{}]+)\}/))) { tokens.push({ kind: "reference", text: match[1] }); at += match[0].length; continue }
    if ((match = rest.match(/^@(str|dex|con|int|wis|cha)\.mod\b/))) { tokens.push({ kind: "reference", text: `character.attributeModifier.${match[1]}` }); at += match[0].length; continue }
    if ((match = rest.match(/^@proficiency\b/))) { tokens.push({ kind: "reference", text: "character.proficiencyBonus" }); at += match[0].length; continue }
    if ((match = rest.match(/^\?\{([\w-]+)(?:\|[^{}]*)?\}/))) { tokens.push({ kind: "reference", text: `input.${match[1]}` }); at += match[0].length; continue }
    if ((match = rest.match(/^(?:[ad]-)?\d*d\d+(?![A-Za-z0-9_.])/i))) { tokens.push({ kind: "dice", text: match[0] }); at += match[0].length; continue }
    if ((match = rest.match(/^(?:\d+(?:\.\d+)?|\.\d+)/))) { tokens.push({ kind: "number", text: match[0], value: Number(match[0]) }); at += match[0].length; continue }
    if (rest[0] === '"' || rest[0] === "'") {
      const quote = source[at++]
      let value = "", closed = false
      while (at < source.length) {
        const char = source[at++]
        if (char === quote) { closed = true; break }
        if (char === "\\") {
          if (at >= source.length) break
          const escaped = source[at++]
          value += escaped === "n" ? "\n" : escaped
        } else value += char
      }
      if (!closed) throw Error("Texto sem fechamento de aspas.")
      tokens.push({ kind: "string", text: value, value }); continue
    }
    if ((match = rest.match(/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*/))) { tokens.push({ kind: "reference", text: match[0] }); at += match[0].length; continue }
    if ((match = rest.match(/^(?:>=|<=|==|!=|&&|\|\||[+\-*/%><!?:(),])/))) { tokens.push({ kind: "symbol", text: match[0] }); at += match[0].length; continue }
    throw Error(`Caractere inválido: ${rest[0]}`)
  }
  if (tokens.length > 512) throw Error("A expressão contém termos demais.")
  tokens.push({ kind: "end", text: "" })
  return tokens
}
export function compileMacroExpression(source: string, allowDice = false, namedValues: ReadonlySet<string> = new Set()): CompiledMacroExpression {
  const tokens = tokenize(source), references = new Set<string>()
  let at = 0, depth = 0, hasDice = false
  const peek = () => tokens[at]
  const take = (text: string) => { if (peek().text !== text) return false; at++; return true }
  const expect = (text: string) => { if (!take(text)) throw Error(`Esperado: ${text}`) }
  const precedence: Record<string, number> = { "||": 1, "&&": 2, "==": 3, "!=": 3, ">": 4, "<": 4, ">=": 4, "<=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 }
  function expression(min = 0): Node {
    if (++depth > 32) throw Error("A expressão está aninhada demais.")
    try {
      let left: Node
      const token = tokens[at++]
      if (["!", "-", "+"].includes(token.text) && token.kind === "symbol") left = { type: "unary", op: token.text, value: expression(7) }
      else if (token.text === "(" && token.kind === "symbol") { left = expression(); expect(")") }
      else if (token.kind === "number" || token.kind === "string") left = { type: "literal", value: token.value! }
      else if (token.kind === "dice" && namedValues.has(token.text)) {
        references.add(token.text); left = { type: "reference", path: token.text }
      } else if (token.kind === "dice") {
        if (!allowDice) throw Error("Esta expressão calcula um valor; dados só podem ser lançados em uma etapa de rolagem.")
        hasDice = true
        const match = /^(?:([ad])-)?(\d*)d(\d+)$/.exec(token.text.toLowerCase())!
        left = { type: "dice", count: Number(match[2] || 1), sides: Number(match[3]), mode: match[1] === "a" ? "advantage" : match[1] === "d" ? "disadvantage" : undefined }
        validateDice(left.count, left.sides)
      } else if (token.kind === "reference") {
        if (["true", "false"].includes(token.text)) left = { type: "literal", value: token.text === "true" }
        else if (take("(")) {
          const args: Node[] = []
          if (!take(")")) { do { args.push(expression()) } while (take(",")); expect(")") }
          const arity = arities[token.text]
          if (!Object.hasOwn(arities, token.text) || !arity || args.length < arity[0] || args.length > arity[1]) throw Error(`Função ou argumentos inválidos: ${token.text}`)
          if (token.text === "dice") { if (!allowDice) throw Error("dice() só pode ser usado em uma rolagem."); hasDice = true }
          left = token.text === "if" ? { type: "if", condition: args[0], yes: args[1], no: args[2] } : { type: "call", name: token.text, args }
        } else { references.add(token.text); left = { type: "reference", path: token.text } }
      } else throw Error("Valor esperado na expressão.")
      while (peek().kind === "symbol" && precedence[peek().text] !== undefined && precedence[peek().text] >= min) {
        const op = tokens[at++].text
        left = { type: "binary", op, left, right: expression(precedence[op] + 1) }
      }
      if (min === 0 && take("?")) { const yes = expression(); expect(":"); left = { type: "if", condition: left, yes, no: expression() } }
      return left
    } finally { depth-- }
  }
  const node = expression()
  if (peek().kind !== "end") throw Error(`Termo inesperado: ${peek().text}`)
  return { node, references: [...references], hasDice }
}
function numeric(value: MacroScalar): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw Error("A operação exige um número.")
  return value
}
function boolean(value: MacroScalar): boolean {
  if (typeof value !== "boolean") throw Error("A condição deve retornar true ou false. Use uma comparação, como ataque.natural == 20.")
  return value
}
function bounded(value: MacroScalar): MacroScalar {
  if (typeof value === "number" && (!Number.isFinite(value) || Math.abs(value) > 1e9)) throw Error("O resultado numérico excedeu o limite permitido.")
  if (typeof value === "string" && value.length > 4000) throw Error("O texto calculado é grande demais.")
  return value
}
function validateDice(count: number, sides: number) {
  if (!Number.isInteger(count) || count < 1 || count > 200 || !Number.isInteger(sides) || sides < 2 || sides > 1000) throw Error("Use de 1 a 200 dados, com 2 a 1000 lados.")
}
export function evaluateMacroExpression(compiled: CompiledMacroExpression, values: ReadonlyMap<string, MacroScalar>, options: {
  random?: (sides: number) => number; mode?: "normal" | "advantage" | "disadvantage"; budget?: { remaining: number }
} = {}): { value: MacroScalar; groups: MacroDiceGroup[] } {
  const groups: MacroDiceGroup[] = [], budget = options.budget ?? { remaining: 200 }
  function roll(count: number, sides: number, explicitMode?: "advantage" | "disadvantage"): number {
    validateDice(count, sides)
    if (!options.random) throw Error("Esta expressão não pode lançar dados.")
    const mode = explicitMode ?? (count === 1 && sides === 20 ? options.mode : "normal")
    if (mode && mode !== "normal" && (count !== 1 || sides !== 20)) throw Error("Vantagem e desvantagem exigem 1d20.")
    const quantity = mode && mode !== "normal" ? 2 : count
    if ((budget.remaining -= quantity) < 0) throw Error("A macro excedeu o limite de dados.")
    const rolls = Array.from({ length: quantity }, () => options.random!(sides))
    const kept = mode === "advantage" ? Math.max(...rolls) : mode === "disadvantage" ? Math.min(...rolls) : undefined
    groups.push({ quantity, sides, rolls, ...(kept === undefined ? {} : { kept, mode: mode as "advantage" | "disadvantage" }) })
    return kept ?? rolls.reduce((a, b) => a + b, 0)
  }
  function visit(node: Node): MacroScalar {
    let value: MacroScalar
    switch (node.type) {
      case "literal": return bounded(node.value)
      case "reference": {
        if (!values.has(node.path)) throw Error(`Referência indisponível: ${node.path}. A etapa pode não ter sido executada.`)
        return values.get(node.path)!
      }
      case "dice": return roll(node.count, node.sides, node.mode)
      case "if": return visit(boolean(visit(node.condition)) ? node.yes : node.no)
      case "unary": { const v = visit(node.value); return bounded(node.op === "!" ? !boolean(v) : node.op === "-" ? -numeric(v) : numeric(v)) }
      case "binary": {
        const a = visit(node.left)
        if (node.op === "&&") return boolean(a) && boolean(visit(node.right))
        if (node.op === "||") return boolean(a) || boolean(visit(node.right))
        const b = visit(node.right)
        switch (node.op) {
          case "==": return a === b
          case "!=": return a !== b
          case ">=": return numeric(a) >= numeric(b)
          case "<=": return numeric(a) <= numeric(b)
          case ">": return numeric(a) > numeric(b)
          case "<": return numeric(a) < numeric(b)
          case "+": value = typeof a === "string" || typeof b === "string" ? String(a) + String(b) : numeric(a) + numeric(b); break
          case "-": value = numeric(a) - numeric(b); break
          case "*": value = numeric(a) * numeric(b); break
          case "/": value = numeric(a) / numeric(b); break
          default: value = numeric(a) % numeric(b)
        }
        break
      }
      case "call": {
        const args = node.args.map(visit)
        if (node.name === "string") return bounded(String(args[0]))
        if (node.name === "number") return bounded(Number(args[0]))
        const n = args.map(numeric)
        switch (node.name) {
          case "dice": return roll(n[0], n[1])
          case "min": value = Math.min(...n); break
          case "max": value = Math.max(...n); break
          case "sum": value = n.reduce((a, b) => a + b, 0); break
          case "round": value = Math.round(n[0]); break
          case "floor": value = Math.floor(n[0]); break
          case "ceil": value = Math.ceil(n[0]); break
          case "abs": value = Math.abs(n[0]); break
          default: value = Math.min(n[2], Math.max(n[1], n[0]))
        }
      }
    }
    return bounded(value!)
  }
  return { value: visit(compiled.node), groups }
}
