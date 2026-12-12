import {
  escapeErrorIdent,
  isTrojanSource,
  makeError,
  Ts0Error,
} from "./errors.js"
import type { ResolvedLimits, Ts0ErrorCode } from "./errors.js"
import type { ScanResult, Token, TokenKind } from "./ast.js"

// Linear, single-pass lexical scanner for the ts0 subset. Every character
// is visited a bounded number of times, brackets are matched with one stack,
// and `matchParen` gives the parser O(1) arrow-head detection.

type TypeContext = {
  typeMode?:
    | "alias"
    | "alias-head"
    | "annotation"
    | "arrow-return"
    | "assertion"
    | "interface"
    | "nested"
  typeQuestions?: number
  bindingAt?: number
  ternaries?: number
}

type Bracket = TypeContext & {
  kind:
    | "("
    | "["
    | "{"
    | "tpl"
    | "typeAngle"
    | "jsxOpen"
    | "jsxChild"
    | "jsxClose"
    | "jsxExpr"
  readonly index: number
  jsxCloseIndex?: number
  readonly isForParen?: boolean
  readonly statement?: boolean
  readonly functionHead?: boolean
  forHasSemi?: boolean
  forOfIndex?: number
}

// HTML4 named references plus XHTML apos, stored as name:hex pairs.
const JSX_ENTITY_DATA = `
AElig:c6 Aacute:c1 Acirc:c2 Agrave:c0 Alpha:391 Aring:c5 Atilde:c3 Auml:c4
Beta:392 Ccedil:c7 Chi:3a7 Dagger:2021 Delta:394 ETH:d0 Eacute:c9 Ecirc:ca
Egrave:c8 Epsilon:395 Eta:397 Euml:cb Gamma:393 Iacute:cd Icirc:ce Igrave:cc
Iota:399 Iuml:cf Kappa:39a Lambda:39b Mu:39c Ntilde:d1 Nu:39d OElig:152
Oacute:d3 Ocirc:d4 Ograve:d2 Omega:3a9 Omicron:39f Oslash:d8 Otilde:d5
Ouml:d6 Phi:3a6 Pi:3a0 Prime:2033 Psi:3a8 Rho:3a1 Scaron:160 Sigma:3a3
THORN:de Tau:3a4 Theta:398 Uacute:da Ucirc:db Ugrave:d9 Upsilon:3a5 Uuml:dc
Xi:39e Yacute:dd Yuml:178 Zeta:396 aacute:e1 acirc:e2 acute:b4 aelig:e6
agrave:e0 alefsym:2135 alpha:3b1 amp:26 and:2227 ang:2220 apos:27 aring:e5
asymp:2248 atilde:e3 auml:e4 bdquo:201e beta:3b2 brvbar:a6 bull:2022 cap:2229
ccedil:e7 cedil:b8 cent:a2 chi:3c7 circ:2c6 clubs:2663 cong:2245 copy:a9
crarr:21b5 cup:222a curren:a4 dArr:21d3 dagger:2020 darr:2193 deg:b0
delta:3b4 diams:2666 divide:f7 eacute:e9 ecirc:ea egrave:e8 empty:2205
emsp:2003 ensp:2002 epsilon:3b5 equiv:2261 eta:3b7 eth:f0 euml:eb euro:20ac
exist:2203 fnof:192 forall:2200 frac12:bd frac14:bc frac34:be frasl:2044
gamma:3b3 ge:2265 gt:3e hArr:21d4 harr:2194 hearts:2665 hellip:2026 iacute:ed
icirc:ee iexcl:a1 igrave:ec image:2111 infin:221e int:222b iota:3b9 iquest:bf
isin:2208 iuml:ef kappa:3ba lArr:21d0 lambda:3bb lang:2329 laquo:ab larr:2190
lceil:2308 ldquo:201c le:2264 lfloor:230a lowast:2217 loz:25ca lrm:200e
lsaquo:2039 lsquo:2018 lt:3c macr:af mdash:2014 micro:b5 middot:b7 minus:2212
mu:3bc nabla:2207 nbsp:a0 ndash:2013 ne:2260 ni:220b not:ac notin:2209
nsub:2284 ntilde:f1 nu:3bd oacute:f3 ocirc:f4 oelig:153 ograve:f2 oline:203e
omega:3c9 omicron:3bf oplus:2295 or:2228 ordf:aa ordm:ba oslash:f8 otilde:f5
otimes:2297 ouml:f6 para:b6 part:2202 permil:2030 perp:22a5 phi:3c6 pi:3c0
piv:3d6 plusmn:b1 pound:a3 prime:2032 prod:220f prop:221d psi:3c8 quot:22
rArr:21d2 radic:221a rang:232a raquo:bb rarr:2192 rceil:2309 rdquo:201d
real:211c reg:ae rfloor:230b rho:3c1 rlm:200f rsaquo:203a rsquo:2019
sbquo:201a scaron:161 sdot:22c5 sect:a7 shy:ad sigma:3c3 sigmaf:3c2 sim:223c
spades:2660 sub:2282 sube:2286 sum:2211 sup:2283 sup1:b9 sup2:b2 sup3:b3
supe:2287 szlig:df tau:3c4 there4:2234 theta:3b8 thetasym:3d1 thinsp:2009
thorn:fe tilde:2dc times:d7 trade:2122 uArr:21d1 uacute:fa uarr:2191 ucirc:fb
ugrave:f9 uml:a8 upsih:3d2 upsilon:3c5 uuml:fc weierp:2118 xi:3be yacute:fd
yen:a5 yuml:ff zeta:3b6 zwj:200d zwnj:200c
`
let jsxEntities: Map<string, string> | undefined

function namedJsxEntity(name: string): string | undefined {
  if (jsxEntities === undefined) {
    jsxEntities = new Map()
    for (const pair of JSX_ENTITY_DATA.trim().split(/\s+/)) {
      const separator = pair.indexOf(":")
      const code = Number.parseInt(pair.slice(separator + 1), 16)
      jsxEntities.set(pair.slice(0, separator), String.fromCodePoint(code))
    }
  }
  return jsxEntities.get(name)
}

function decodeJsxEntities(text: string): string {
  return text.replace(
    /&(#(?:[0-9]+|[xX][0-9a-fA-F]+)|[a-zA-Z][a-zA-Z0-9]*);/g,
    (entity: string, name: string) => {
      if (name[0] !== "#") {
        return namedJsxEntity(name) ?? entity
      }
      const hex = name[1]?.toLowerCase() === "x"
      const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10)
      return code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : entity
    }
  )
}

function cookJsxText(text: string): string {
  const lines = text.split(/\r\n|[\r\n]/)
  const parts: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.replaceAll("\t", " ")
    let start = 0
    let end = line.length
    if (i !== 0) {
      while (start < end && line.charCodeAt(start) === 32) {
        start += 1
      }
    }
    if (i !== lines.length - 1) {
      while (end > start && line.charCodeAt(end - 1) === 32) {
        end -= 1
      }
    }
    if (end > start) {
      parts.push(line.slice(start, end))
    }
  }
  return decodeJsxEntities(parts.join(" "))
}

/** Strict-mode keywords after which a `/` starts a regular expression, not a division. */
const REGEX_PREFIX_KEYWORDS: ReadonlySet<string> = new Set([
  "return",
  "typeof",
  "case",
  "do",
  "else",
  "in",
  "instanceof",
  "new",
  "delete",
  "void",
  "throw",
  "yield",
  "await",
])

function isIdentStart(c: number): boolean {
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36
}

function isIdentPart(c: number): boolean {
  return isIdentStart(c) || (c >= 48 && c <= 57)
}

function isJsxNamePart(c: number): boolean {
  return isIdentPart(c) || c === 45
}

function isJsxName(name: string): boolean {
  if (!isIdentStart(name.charCodeAt(0))) {
    return false
  }
  for (let i = 1; i < name.length; i++) {
    if (!isJsxNamePart(name.charCodeAt(i))) {
      return false
    }
  }
  return true
}

function isDigit(c: number): boolean {
  return c >= 48 && c <= 57
}

function isHexDigit(c: number): boolean {
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102)
}

function isOctalDigit(c: number): boolean {
  return c >= 48 && c <= 55
}

function isBinaryDigit(c: number): boolean {
  return c === 48 || c === 49
}

function isLineTerminator(c: number): boolean {
  return c === 10 || c === 13 || c === 0x2028 || c === 0x2029
}

function isWhitespace(c: number): boolean {
  return (
    c === 9 ||
    c === 11 ||
    c === 12 ||
    c === 32 ||
    c === 0xa0 ||
    c === 0xfeff ||
    c === 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c === 0x202f ||
    c === 0x205f ||
    c === 0x3000
  )
}

function hexValue(c: number): number {
  if (c <= 57) {
    return c - 48
  }
  if (c <= 70) {
    return c - 55
  }
  return c - 87
}

const PRIMITIVE_TYPES = new Set([
  "any",
  "bigint",
  "boolean",
  "never",
  "null",
  "number",
  "object",
  "string",
  "symbol",
  "undefined",
  "unknown",
  "void",
  "true",
  "false",
  "this",
  "const",
])

// Cache every angle list visited by a bounded probe, including unclosed lists.
// Later assertion heads reuse those decisions rather than rescan the window.
const ASSERTION_LOOKAHEAD = 4096
// Characters the scanner may read past the end of a token to decide it.
const SCAN_LOOKAHEAD = 2

/** Scanner output, kept by the caller even when the scan fails. */
type ScanBuffers = {
  readonly tokens: Token[]
  readonly match: number[]
  /** Index of the token being scanned when a read first passed the end. */
  endToken: number
  /** Start of the first `<` whose lookahead read near the end of the source. */
  lookaheadFrom: number
}

type AssertionFrame = {
  close: string
  questions: number
  colons: number
  start: number
  braces: number
  semicolons: number
  hasContent: boolean
}

function assertionTypeArgumentsAhead(
  source: string,
  start: number,
  functionType: boolean,
  decisions: Map<number, number>,
  out: ScanBuffers
): boolean {
  // Zero means rejected; otherwise the value is the offset after the close.
  const cached = decisions.get(start)
  if (cached !== undefined && (cached === 0 || !functionType)) {
    return cached !== 0
  }
  const input = source.slice(start + 1, start + 1 + ASSERTION_LOOKAHEAD)
  // When the window stops at the end of the source, a read near that end may
  // change once more source arrives.
  const open = start + 1 + ASSERTION_LOOKAHEAD > source.length
  // Backticks belong to expression scanning, where interpolations are tracked.
  const token =
    /(?:\s+|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/)|([A-Za-z_$][\w$]*|-?(?:0[xX][0-9a-fA-F_]+|0[bBoO][0-9_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|=>|&&|\|\||\?\?|[<>!=]=|[<>()\[\]{}.,:;?|&=])/y
  let wordStart = 0
  function next(): string | undefined {
    let match: RegExpExecArray | null
    while ((match = token.exec(input)) !== null) {
      if (match[1] !== undefined) {
        wordStart = start + 1 + match.index
        if (open && token.lastIndex + SCAN_LOOKAHEAD > input.length) {
          out.lookaheadFrom = Math.min(out.lookaheadFrom, start)
        }
        return match[1]
      }
    }
    if (open) {
      out.lookaheadFrom = Math.min(out.lookaheadFrom, start)
    }
    return undefined
  }

  if (cached !== undefined) {
    token.lastIndex = cached - start - 1
    return next() === "("
  }

  let braces = 0
  // A semicolon invalidates lists opened at its own brace depth, even when
  // an enclosing list is inside an object type. Epochs avoid walking the stack.
  const semicolons = [0]
  const frame = (close: string, at: number): AssertionFrame => ({
    close,
    questions: 0,
    colons: 0,
    start: at,
    braces,
    semicolons: semicolons[braces]!,
    hasContent: false,
  })
  const stack = [frame(">", start)]
  for (let word = next(); word !== undefined; word = next()) {
    const current = stack[stack.length - 1]!
    if (
      word === "&&" ||
      word === "||" ||
      word === "??" ||
      (word.endsWith("=") && word.length > 1) ||
      (word === ";" && braces === 0)
    ) {
      break
    }
    if (word === ";") {
      semicolons[braces]! += 1
    }
    if (word === current.close) {
      stack.pop()
      if (word === "}") {
        braces -= 1
      }
      if (word === ">") {
        let result = 0
        if (
          current.hasContent &&
          current.semicolons === semicolons[current.braces]
        ) {
          result = start + 1 + token.lastIndex
        }
        decisions.set(current.start, result)
      }
      if (stack.length === 0) {
        return decisions.get(start)! !== 0 && (!functionType || next() === "(")
      }
    } else if (word === ")" || word === "]" || word === "}" || word === ">") {
      break
    } else {
      current.hasContent = true
      if (word === "<" || word === "(" || word === "[" || word === "{") {
        const close =
          word === "<" ? ">" : word === "(" ? ")" : word === "[" ? "]" : "}"
        const nested = frame(close, wordStart)
        stack.push(nested)
        if (word === "{") {
          braces += 1
          semicolons[braces] = 0
        }
      } else if (current.close === ">") {
        if (word === "extends") {
          current.questions += 1
        } else if (word === "?") {
          if (current.questions === 0) {
            break
          }
          current.questions -= 1
          current.colons += 1
        } else if (word === ":") {
          if (current.colons === 0) {
            break
          }
          current.colons -= 1
        }
      }
    }
  }
  // Failure, including window exhaustion, decides every still-open list.
  for (const pending of stack) {
    if (pending.close === ">") {
      decisions.set(pending.start, 0)
    }
  }
  return false
}

/** Scans ts0 source into tokens plus an O(1) paren match table. */
function scan(source: string, limits: ResolvedLimits, jsx = false): ScanResult {
  const tokens: Token[] = []
  const match: number[] = []
  scanInto(source, limits, jsx, newBuffers(tokens, match))
  return { tokens, matchParen: Int32Array.from(match) }
}

function newBuffers(tokens: Token[], match: number[]): ScanBuffers {
  return { tokens, match, endToken: Infinity, lookaheadFrom: Infinity }
}

/**
 * Scans a source that more text may extend. `firm` counts the leading tokens
 * that no appended text can change: those scanned without reading past the end
 * and before any `<` whose lookahead is still open. An error raised after such
 * a read keeps the earlier tokens; any other error propagates.
 */
function scanPrefix(
  source: string,
  limits: ResolvedLimits,
  jsx: boolean
): { readonly scanned: ScanResult; readonly firm: number } {
  const tokens: Token[] = []
  const match: number[] = []
  const out = newBuffers(tokens, match)
  try {
    scanInto(source, limits, jsx, out)
  } catch (error) {
    if (
      !(error instanceof Ts0Error) ||
      (out.endToken === Infinity && out.lookaheadFrom === Infinity)
    ) {
      throw error
    }
    const end = source.length
    tokens.push({ kind: "eof", start: end, end, newlineBefore: false })
    match.push(-1)
  }
  let firm = 0
  while (
    firm < out.endToken &&
    tokens[firm]!.kind !== "eof" &&
    tokens[firm]!.start < out.lookaheadFrom
  ) {
    firm += 1
  }
  return { scanned: { tokens, matchParen: Int32Array.from(match) }, firm }
}

// Writes into the caller's buffers, so a failed scan keeps its earlier tokens.
function scanInto(
  source: string,
  limits: ResolvedLimits,
  jsx: boolean,
  out: ScanBuffers
): void {
  const { tokens, match } = out
  if (typeof source !== "string") {
    throw makeError("INVALID_INPUT", "source must be a string.")
  }
  if (source.length > limits.maxSourceLength) {
    throw makeError(
      "SOURCE_LIMIT",
      `Source length ${source.length} exceeds limit of ${limits.maxSourceLength}.`
    )
  }
  let assertionDecisions: Map<number, number> | undefined
  const n = source.length
  for (let i = 0; i < n; i++) {
    if (isTrojanSource(source.charCodeAt(i))) {
      throw makeError(
        "TROJAN_SOURCE",
        "Bidirectional control characters are not allowed in source.",
        source,
        i
      )
    }
  }

  const stack: Bracket[] = []
  const rootContext: TypeContext = {}
  let pos = 0
  let newline = false
  let afterStatement = false
  // What the last closing bracket ended: a function head, or `case (...)`.
  let closedFunctionHead: "(" | "<" | "case" | undefined

  const fail = (code: Ts0ErrorCode, message: string, at: number): never => {
    throw makeError(code, message, source, at)
  }

  const top = (): Bracket | undefined => stack[stack.length - 1]
  const context = (): TypeContext => top() ?? rootContext

  const isTypeDeclarationHead = (word: string): boolean => {
    const name = tokens.at(-1)
    const keyword = tokens.at(-2)
    return (
      name?.kind === "ident" &&
      (!name.newlineBefore || word === "function") &&
      keyword?.kind === "ident" &&
      keyword.value === word &&
      tokens.at(-3)?.kind !== "." &&
      tokens.at(-3)?.kind !== "?."
    )
  }

  // Only type contexts that can overlap a JSX opener matter here. The parser
  // still owns type grammar and decides which tokens a type actually consumes.
  const trackTypeContext = (kind: TokenKind, value?: string | number): void => {
    const frame = top()
    const ctx = frame ?? rootContext
    const prev = tokens.at(-1)
    if (
      ctx.typeMode === "assertion" &&
      (kind === "&&" ||
        kind === "||" ||
        kind === "??" ||
        kind === "jsxEnd" ||
        kind === "+" ||
        kind === "-" ||
        kind === "*" ||
        kind === "/" ||
        kind === "%" ||
        kind === "===" ||
        kind === "!==" ||
        kind === "==" ||
        kind === "!=" ||
        kind === "<=" ||
        kind === ">=" ||
        (kind === "?" && !ctx.typeQuestions))
    ) {
      ctx.typeMode = undefined
    }
    if (kind === "=>" && ctx.typeMode === "arrow-return") {
      ctx.typeMode = undefined
    } else if (kind === "=") {
      if (ctx.typeMode === "alias-head" || isTypeDeclarationHead("type")) {
        ctx.typeMode = "alias"
      } else if (ctx.typeMode !== "nested") {
        ctx.typeMode = undefined
      }
      ctx.bindingAt = undefined
    } else if (kind === ";" || kind === ",") {
      if (ctx.typeMode !== "nested") {
        ctx.typeMode = undefined
      }
      if (kind === ";") {
        ctx.bindingAt = undefined
        ctx.ternaries = 0
      }
    } else if (kind === "?" && ctx.typeMode === undefined) {
      ctx.ternaries = (ctx.ternaries ?? 0) + 1
    } else if (
      kind === "?" &&
      ctx.typeMode === "assertion" &&
      ctx.typeQuestions
    ) {
      ctx.typeQuestions -= 1
    } else if (kind === ":" && ctx.typeMode === undefined) {
      if (prev?.kind === "?" && frame?.kind === "(") {
        ctx.ternaries = Math.max(0, (ctx.ternaries ?? 0) - 1)
        ctx.typeMode = "annotation"
      } else if (ctx.ternaries) {
        ctx.ternaries -= 1
      } else if (prev?.kind === ")" && closedFunctionHead !== "case") {
        ctx.typeMode =
          closedFunctionHead === "(" ? "annotation" : "arrow-return"
      } else if (
        frame?.kind === "(" ||
        (ctx.bindingAt !== undefined && ctx.bindingAt < tokens.length - 1)
      ) {
        ctx.typeMode = "annotation"
      }
    } else if (kind === "ident" && prev?.kind !== "." && prev?.kind !== "?.") {
      if (
        newline &&
        (value === "export" ||
          value === "return" ||
          value === "const" ||
          value === "let" ||
          value === "function" ||
          value === "interface" ||
          value === "type") &&
        ctx.typeMode !== "nested"
      ) {
        ctx.typeMode = undefined
        ctx.bindingAt = undefined
      }
      if (value === "const" || value === "let") {
        ctx.bindingAt = tokens.length
      } else if (
        (value === "as" || value === "satisfies") &&
        !newline &&
        prevEndsExpression()
      ) {
        if (ctx.typeMode === undefined) {
          ctx.typeMode = "assertion"
          ctx.typeQuestions = 0
        }
      } else if (ctx.typeMode === "assertion" && value === "extends") {
        ctx.typeQuestions = (ctx.typeQuestions ?? 0) + 1
      } else if (
        prev?.kind === "ident" &&
        prev.value === "interface" &&
        !newline
      ) {
        ctx.typeMode = "interface"
      }
    }
  }

  const push = (
    kind: TokenKind,
    start: number,
    end: number,
    value?: string | number,
    comparison = false
  ): number => {
    if (tokens.length >= limits.maxTokens) {
      fail(
        "TOKEN_LIMIT",
        `Token count exceeds limit of ${limits.maxTokens}.`,
        start
      )
    }
    if (jsx) {
      trackTypeContext(kind, value)
    }
    const tok: Token = comparison
      ? { kind, start, end, newlineBefore: newline, comparison: true }
      : value === undefined
        ? { kind, start, end, newlineBefore: newline }
        : { kind, start, end, newlineBefore: newline, value }
    tokens.push(tok)
    match.push(-1)
    newline = false
    afterStatement = false
    closedFunctionHead = undefined
    return tokens.length - 1
  }

  // Records that the token being scanned depends on text not yet written.
  const reachEnd = (): void => {
    out.endToken = Math.min(out.endToken, tokens.length)
  }

  const charAt = (i: number): number => {
    if (i < n) {
      return source.charCodeAt(i)
    }
    reachEnd()
    return -1
  }

  // A stray "}" usually means a function head above lost its "{".
  const failBodilessHead = (): void => {
    for (let i = tokens.length - 1; i >= 0; i--) {
      const keyword = tokens[i]!
      if (
        keyword.kind !== "ident" ||
        keyword.value !== "function" ||
        isMemberPrev(i - 1)
      ) {
        continue
      }
      const name = tokens[i + 1]
      const open = name?.kind === "ident" ? i + 2 : i + 1
      const close = tokens[open]?.kind === "(" ? match[open]! : -1
      // No next token means the stray "}" itself follows the parameters.
      const next = tokens[close + 1]?.kind
      if (close > open && next !== "{" && next !== ":") {
        const label =
          name?.kind === "ident"
            ? `function "${escapeErrorIdent(String(name.value))}"`
            : "the function"
        fail(
          "SYNTAX_ERROR",
          `Expected "{" after the parameters of ${label}.`,
          tokens[close]!.end
        )
      }
    }
  }

  const closeBracket = (kind: "(" | "[" | "{", at: number): Bracket => {
    const top = stack.pop()
    if (top === undefined || top.kind !== kind) {
      const closer = kind === "(" ? ")" : kind === "[" ? "]" : "}"
      if (closer === "}") {
        failBodilessHead()
      }
      fail("SYNTAX_ERROR", `Unexpected "${closer}".`, at)
    }
    return top as Bracket
  }

  /** Reads one escape sequence; `i` points just after the backslash. */
  const readEscape = (
    i: number,
    inTemplate: boolean
  ): { value: string; next: number } => {
    const c = charAt(i)
    switch (c) {
      case 110:
        return { value: "\n", next: i + 1 }
      case 116:
        return { value: "\t", next: i + 1 }
      case 114:
        return { value: "\r", next: i + 1 }
      case 98:
        return { value: "\b", next: i + 1 }
      case 102:
        return { value: "\f", next: i + 1 }
      case 118:
        return { value: "\v", next: i + 1 }
      case 48:
        if (isDigit(charAt(i + 1))) {
          fail("SYNTAX_ERROR", "Octal escape sequences are not allowed.", i - 1)
        }
        return { value: "\0", next: i + 1 }
      case 120: {
        const a = charAt(i + 1)
        const b = charAt(i + 2)
        if (!isHexDigit(a) || !isHexDigit(b)) {
          fail("SYNTAX_ERROR", "Invalid hexadecimal escape sequence.", i - 1)
        }
        return {
          value: String.fromCharCode(hexValue(a) * 16 + hexValue(b)),
          next: i + 3,
        }
      }
      case 117: {
        if (charAt(i + 1) === 123) {
          let j = i + 2
          let code = 0
          while (isHexDigit(charAt(j))) {
            code = code * 16 + hexValue(charAt(j))
            if (code > 0x10ffff) {
              fail("SYNTAX_ERROR", "Unicode escape out of range.", i - 1)
            }
            j += 1
          }
          if (j === i + 2 || charAt(j) !== 125) {
            fail("SYNTAX_ERROR", "Invalid Unicode escape sequence.", i - 1)
          }
          return { value: String.fromCodePoint(code), next: j + 1 }
        }
        let code = 0
        for (let k = 1; k <= 4; k++) {
          const h = charAt(i + k)
          if (!isHexDigit(h)) {
            fail("SYNTAX_ERROR", "Invalid Unicode escape sequence.", i - 1)
          }
          code = code * 16 + hexValue(h)
        }
        return { value: String.fromCharCode(code), next: i + 5 }
      }
      case 13:
        return { value: "", next: charAt(i + 1) === 10 ? i + 2 : i + 1 }
      case 10:
      case 0x2028:
      case 0x2029:
        return { value: "", next: i + 1 }
      case -1:
        return fail(
          "SYNTAX_ERROR",
          inTemplate
            ? "Unterminated template literal."
            : "Unterminated string.",
          i - 1
        )
      default:
        if (c >= 49 && c <= 57) {
          fail(
            "SYNTAX_ERROR",
            "Octal and \\8/\\9 escape sequences are not allowed.",
            i - 1
          )
        }
        return { value: source[i]!, next: i + 1 }
    }
  }

  const scanString = (start: number, quote: number): void => {
    let i = start + 1
    let chunk = i
    let out = ""
    for (;;) {
      const c = charAt(i)
      if (c === -1 || c === 10 || c === 13) {
        fail("SYNTAX_ERROR", "Unterminated string.", start)
      }
      if (c === quote) {
        out += source.slice(chunk, i)
        push("str", start, i + 1, out)
        pos = i + 1
        return
      }
      if (c === 92) {
        out += source.slice(chunk, i)
        const esc = readEscape(i + 1, false)
        out += esc.value
        i = esc.next
        chunk = i
        continue
      }
      i += 1
    }
  }

  /**
   * Scans a template chunk starting at `i` (just after "`" or "}") up to and
   * including the closing "`" or "${". Returns the cooked text.
   */
  const scanTemplateChunk = (
    i: number,
    tokStart: number
  ): { cooked: string; end: number; tail: boolean } => {
    let chunk = i
    let out = ""
    for (;;) {
      const c = charAt(i)
      if (c === -1) {
        fail("SYNTAX_ERROR", "Unterminated template literal.", tokStart)
      }
      if (c === 96) {
        out += source.slice(chunk, i)
        return { cooked: out, end: i + 1, tail: true }
      }
      if (c === 36 && charAt(i + 1) === 123) {
        out += source.slice(chunk, i)
        return { cooked: out, end: i + 2, tail: false }
      }
      if (c === 92) {
        out += source.slice(chunk, i)
        const esc = readEscape(i + 1, true)
        out += esc.value
        i = esc.next
        chunk = i
        continue
      }
      if (c === 13) {
        out += `${source.slice(chunk, i)}\n`
        i += charAt(i + 1) === 10 ? 2 : 1
        chunk = i
        continue
      }
      i += 1
    }
  }

  /** Scans a run of digits with numeric separators allowed between digits. */
  const scanDigits = (
    i: number,
    isValid: (c: number) => boolean,
    numStart: number
  ): number => {
    if (!isValid(charAt(i))) {
      fail("SYNTAX_ERROR", "Invalid numeric literal.", numStart)
    }
    i += 1
    for (;;) {
      const c = charAt(i)
      if (isValid(c)) {
        i += 1
        continue
      }
      if (c === 95) {
        if (!isValid(charAt(i + 1))) {
          fail("SYNTAX_ERROR", "Invalid numeric separator.", numStart)
        }
        i += 1
        continue
      }
      return i
    }
  }

  const scanNumber = (start: number): void => {
    let i = start
    const c0 = charAt(i)
    const c1 = charAt(i + 1) | 32
    if (c0 === 48 && (c1 === 120 || c1 === 111 || c1 === 98)) {
      const valid =
        c1 === 120 ? isHexDigit : c1 === 111 ? isOctalDigit : isBinaryDigit
      i = scanDigits(i + 2, valid, start)
    } else {
      const d1 = charAt(i + 1)
      if (c0 === 48 && (isDigit(d1) || d1 === 95)) {
        fail(
          "SYNTAX_ERROR",
          "Legacy octal and leading-zero literals are not allowed.",
          start
        )
      }
      if (c0 !== 46) {
        i = scanDigits(i, isDigit, start)
      }
      if (charAt(i) === 46) {
        i += 1
        if (isDigit(charAt(i))) {
          i = scanDigits(i, isDigit, start)
        } else if (charAt(i) === 95) {
          fail("SYNTAX_ERROR", "Invalid numeric separator.", start)
        }
      }
      const e = charAt(i)
      if (e === 101 || e === 69) {
        i += 1
        const sign = charAt(i)
        if (sign === 43 || sign === 45) {
          i += 1
        }
        i = scanDigits(i, isDigit, start)
      }
    }
    const after = charAt(i)
    if (after === 110) {
      fail("DISALLOWED_SYNTAX", "BigInt literals are not supported.", start)
    }
    if (isIdentPart(after) || after === 92) {
      fail("SYNTAX_ERROR", "Invalid numeric literal.", start)
    }
    const text = source.slice(start, i).replaceAll("_", "")
    const value = Number(text)
    if (Number.isNaN(value)) {
      fail("SYNTAX_ERROR", "Invalid numeric literal.", start)
    }
    push("num", start, i, value)
    pos = i
  }

  const isMemberPrev = (idx: number): boolean => {
    const t = tokens[idx]
    return t !== undefined && (t.kind === "." || t.kind === "?.")
  }

  const prevEndsExpression = (prevIdx = tokens.length - 1): boolean => {
    const prev = tokens[prevIdx]
    if (prev === undefined) {
      return false
    }
    switch (prev.kind) {
      case "num":
      case "str":
      case "tplNoSub":
      case "tplTail":
      case "jsxEnd":
      case ")":
      case "]":
      case "}":
        return true
      case "ident": {
        if (isMemberPrev(prevIdx - 1)) {
          return true
        }
        const word = prev.value as string
        if (word === "of") {
          const top = stack[stack.length - 1]
          return !(top !== undefined && top.forOfIndex === prevIdx)
        }
        return !REGEX_PREFIX_KEYWORDS.has(word)
      }
      default:
        return false
    }
  }

  const disallowed = (what: string, at: number): never =>
    fail("DISALLOWED_SYNTAX", `${what} is not supported.`, at)

  // Pushes `op=` and returns the position after it.
  const assignOp = (op: string, at: number): number => {
    push("op=", at, at + op.length + 1, op)
    return at + op.length + 1
  }

  const openJsx = (kind: "jsxOpen" | "jsxClose", start: number): void => {
    pos += kind === "jsxOpen" ? 1 : 2
    const index = push(kind, start, pos)
    if (kind === "jsxClose") {
      top()!.kind = kind
      top()!.jsxCloseIndex = index
    } else {
      stack.push({ kind, index })
    }
  }

  const jsxTagName = (index: number): string => {
    const first = tokens[index + 1]
    if (first?.kind !== "jsxName") {
      return ""
    }
    const parts = [first.value]
    let i = index + 2
    while (tokens[i]?.kind === "." && tokens[i + 1]?.kind === "jsxName") {
      parts.push(tokens[i + 1]!.value)
      i += 2
    }
    return parts.join(".")
  }

  const openJsxExpr = (start: number): void => {
    const index = push("{", start, start + 1)
    stack.push({ kind: "jsxExpr", index })
    pos += 1
  }

  const scanJsxChild = (start: number, c: number): void => {
    if (c === 60) {
      openJsx(charAt(start + 1) === 47 ? "jsxClose" : "jsxOpen", start)
    } else if (c === 123) {
      openJsxExpr(start)
    } else {
      let end = start
      while (end < n) {
        const next = charAt(end)
        if (next === 60 || next === 123) {
          break
        }
        if (next === 62 || next === 125) {
          fail(
            "SYNTAX_ERROR",
            `Escape this character in JSX text: write {"${source[end]}"}.`,
            end
          )
        }
        end += 1
      }
      if (end === n) {
        reachEnd()
      }
      const text = cookJsxText(source.slice(start, end))
      if (text) {
        push("jsxText", start, end, text)
      }
      pos = end
    }
  }

  const scanJsxTag = (frame: Bracket, start: number, c: number): void => {
    if (isWhitespace(c) || isLineTerminator(c)) {
      pos += 1
    } else if (c === 62) {
      pos += 1
      if (frame.kind === "jsxClose") {
        const close = frame.jsxCloseIndex!
        if (jsxTagName(frame.index) !== jsxTagName(close)) {
          fail(
            "SYNTAX_ERROR",
            "JSX closing tag does not match the opening tag.",
            tokens[close]!.start
          )
        }
        stack.pop()
        push("jsxEnd", start, pos)
      } else {
        frame.kind = "jsxChild"
        push("jsxTagEnd", start, pos)
      }
    } else if (
      frame.kind === "jsxOpen" &&
      c === 47 &&
      charAt(start + 1) === 62
    ) {
      stack.pop()
      pos += 2
      push("jsxEnd", start, pos)
    } else if (isIdentStart(c)) {
      pos += 1
      while (isJsxNamePart(charAt(pos))) {
        pos += 1
      }
      push("jsxName", start, pos, source.slice(start, pos))
    } else if (c === 46) {
      pos += 1
      push(".", start, pos)
    } else if (frame.kind === "jsxOpen") {
      if (c === 123) {
        openJsxExpr(start)
      } else if (c === 60 && tokens.at(-1)?.kind === "=") {
        openJsx("jsxOpen", start)
      } else if (c === 61) {
        pos += 1
        push("=", start, pos)
      } else if (c === 34 || c === 39) {
        pos += 1
        while (pos < n && charAt(pos) !== c) {
          pos += 1
        }
        if (pos === n) {
          reachEnd()
          fail("SYNTAX_ERROR", "Unterminated JSX attribute.", start)
        }
        const value = decodeJsxEntities(source.slice(start + 1, pos))
        pos += 1
        push("str", start, pos, value)
      } else if (c === 44 && frame.index === tokens.length - 2) {
        // `<T,>(x: T) => x`: TSX's generic arrow form.
        fail(
          "UNSUPPORTED_TYPE",
          "Generic arrow functions are not supported; in TSX, write a function declaration: function id<T>(x: T).",
          start
        )
      } else {
        fail("SYNTAX_ERROR", "Unexpected character in JSX tag.", start)
      }
    } else {
      fail("SYNTAX_ERROR", "Unexpected character in JSX closing tag.", start)
    }
  }

  const canOpenJsx = (): boolean => {
    const prev = tokens.at(-1)
    if (context().typeMode !== undefined) {
      return false
    }
    if (afterStatement) {
      return true
    }
    if (prev?.kind === "!") {
      return prev.newlineBefore || !prevEndsExpression(tokens.length - 2)
    }
    return (
      prev?.kind !== "." &&
      prev?.kind !== "?." &&
      prev?.kind !== "++" &&
      prev?.kind !== "--" &&
      !prevEndsExpression()
    )
  }

  const openJsBracket = (kind: "(" | "[" | "{", index: number): Bracket => {
    const typeMode =
      jsx && context().typeMode !== undefined ? "nested" : undefined
    return { kind, index, typeMode }
  }

  while (pos < n) {
    const start = pos
    const c = source.charCodeAt(pos)

    if (jsx) {
      const frame = top()
      if (frame?.kind === "jsxChild") {
        scanJsxChild(start, c)
        continue
      }
      if (frame?.kind === "jsxOpen" || frame?.kind === "jsxClose") {
        scanJsxTag(frame, start, c)
        continue
      }
    }

    if (isWhitespace(c)) {
      pos += 1
      continue
    }
    if (isLineTerminator(c)) {
      newline = true
      pos += 1
      continue
    }

    if (isIdentStart(c)) {
      let i = pos + 1
      while (i < n && isIdentPart(source.charCodeAt(i))) {
        i += 1
      }
      const next = charAt(i)
      if (next === 92) {
        fail(
          "DISALLOWED_SYNTAX",
          "Unicode escapes in identifiers are not supported.",
          i
        )
      }
      if (next >= 128 && !isWhitespace(next) && !isLineTerminator(next)) {
        fail("DISALLOWED_SYNTAX", "Only ASCII identifiers are supported.", i)
      }
      const word = source.slice(start, i)
      const idx = push("ident", start, i, word)
      if (word === "of") {
        const top = stack[stack.length - 1]
        if (
          top !== undefined &&
          top.isForParen &&
          !top.forHasSemi &&
          top.forOfIndex === undefined
        ) {
          const before = tokens[idx - 1]
          if (
            before !== undefined &&
            (before.kind === "]" ||
              before.kind === "}" ||
              (before.kind === "ident" &&
                before.value !== "const" &&
                before.value !== "let" &&
                before.value !== "var"))
          ) {
            top.forOfIndex = idx
          }
        }
      }
      pos = i
      continue
    }

    if (isDigit(c)) {
      scanNumber(start)
      continue
    }

    switch (c) {
      case 34:
      case 39:
        scanString(start, c)
        continue
      case 96: {
        const chunk = scanTemplateChunk(pos + 1, start)
        if (chunk.tail) {
          push("tplNoSub", start, chunk.end, chunk.cooked)
        } else {
          const index = push("tplHead", start, chunk.end, chunk.cooked)
          stack.push({ kind: "tpl", index })
        }
        pos = chunk.end
        continue
      }
      case 123: {
        const prev = tokens.at(-1)
        const inInterface = jsx && context().typeMode === "interface"
        const statement =
          jsx &&
          (afterStatement ||
            prev?.kind === ")" ||
            prev?.kind === ";" ||
            (prev?.kind === "{" && top()?.kind === "{") ||
            (prev?.kind === "ident" && prev.value === "else"))
        if (
          jsx &&
          context().typeMode === "annotation" &&
          ((prev?.kind === "ident" &&
            prev.value !== "keyof" &&
            prev.value !== "readonly" &&
            prev.value !== "unique" &&
            prev.value !== "extends") ||
            prev?.kind === "num" ||
            prev?.kind === "str" ||
            prev?.kind === "tplNoSub" ||
            prev?.kind === ">" ||
            prev?.kind === "]" ||
            prev?.kind === "}" ||
            prev?.kind === ")")
        ) {
          // A function body follows its completed return-type annotation.
          context().typeMode = undefined
        }
        const index = push("{", start, start + 1)
        stack.push({ ...openJsBracket("{", index), statement })
        if (inInterface) {
          const parent = stack[stack.length - 2] ?? rootContext
          parent.typeMode = undefined
        }
        pos += 1
        continue
      }
      case 125: {
        const top = stack[stack.length - 1]
        if (top !== undefined && top.kind === "tpl") {
          const chunk = scanTemplateChunk(pos + 1, start)
          if (chunk.tail) {
            stack.pop()
            push("tplTail", start, chunk.end, chunk.cooked)
          } else {
            push("tplMid", start, chunk.end, chunk.cooked)
          }
          pos = chunk.end
          continue
        }
        const open =
          top?.kind === "jsxExpr" ? stack.pop()! : closeBracket("{", start)
        const index = push("}", start, start + 1)
        if (jsx) {
          match[open.index] = index
          afterStatement = open.statement === true
        }
        pos += 1
        continue
      }
      case 40: {
        const functionHead =
          jsx &&
          (closedFunctionHead === "<" || isTypeDeclarationHead("function"))
        const index = push("(", start, start + 1)
        const prev = tokens[index - 1]
        const isForParen =
          prev !== undefined &&
          prev.kind === "ident" &&
          ((prev.value === "for" && !isMemberPrev(index - 2)) ||
            (prev.value === "await" &&
              tokens[index - 2]?.kind === "ident" &&
              tokens[index - 2]?.value === "for" &&
              !isMemberPrev(index - 3)))
        const statement =
          jsx &&
          (isForParen ||
            (prev?.kind === "ident" &&
              (prev.value === "if" || prev.value === "switch") &&
              !isMemberPrev(index - 2)))
        stack.push({
          ...openJsBracket("(", index),
          isForParen,
          statement,
          functionHead,
        })
        pos += 1
        continue
      }
      case 41: {
        const open = closeBracket("(", start)
        const index = push(")", start, start + 1)
        match[open.index] = index
        afterStatement = open.statement === true
        const before = tokens[open.index - 1]
        if (open.functionHead) {
          closedFunctionHead = "("
        } else if (before?.kind === "ident" && before.value === "case") {
          closedFunctionHead = "case"
        }
        pos += 1
        continue
      }
      case 91: {
        const index = push("[", start, start + 1)
        stack.push(openJsBracket("[", index))
        pos += 1
        continue
      }
      case 93:
        closeBracket("[", start)
        push("]", start, start + 1)
        pos += 1
        continue
      case 46: {
        const d = charAt(pos + 1)
        if (isDigit(d)) {
          scanNumber(start)
          continue
        }
        if (d === 46 && charAt(pos + 2) === 46) {
          push("...", start, start + 3)
          pos += 3
          continue
        }
        push(".", start, start + 1)
        pos += 1
        continue
      }
      case 44:
        push(",", start, start + 1)
        pos += 1
        continue
      case 59: {
        const top = stack[stack.length - 1]
        if (top !== undefined && top.isForParen) {
          top.forHasSemi = true
        }
        push(";", start, start + 1)
        pos += 1
        continue
      }
      case 58:
        push(":", start, start + 1)
        pos += 1
        continue
      case 63: {
        const d = charAt(pos + 1)
        if (d === 46 && !isDigit(charAt(pos + 2))) {
          push("?.", start, start + 2)
          pos += 2
          continue
        }
        if (d === 63) {
          if (charAt(pos + 2) === 61) {
            pos = assignOp("??", start)
            continue
          }
          push("??", start, start + 2)
          pos += 2
          continue
        }
        push("?", start, start + 1)
        pos += 1
        continue
      }
      case 61: {
        const d = charAt(pos + 1)
        if (d === 61) {
          if (charAt(pos + 2) === 61) {
            push("===", start, start + 3)
            pos += 3
            continue
          }
          push("==", start, start + 2)
          pos += 2
          continue
        }
        if (d === 62) {
          push("=>", start, start + 2)
          pos += 2
          continue
        }
        push("=", start, start + 1)
        pos += 1
        continue
      }
      case 33: {
        if (charAt(pos + 1) === 61) {
          if (charAt(pos + 2) === 61) {
            push("!==", start, start + 3)
            pos += 3
            continue
          }
          push("!=", start, start + 2)
          pos += 2
          continue
        }
        push("!", start, start + 1)
        pos += 1
        continue
      }
      case 60: {
        const d = charAt(pos + 1)
        if (d === 60) {
          disallowed("Bitwise shift (<<)", start)
        }
        if (d === 61) {
          push("<=", start, start + 2)
          pos += 2
          continue
        }
        if (jsx) {
          const ctx = context()
          if (ctx.typeMode === "assertion") {
            const prev = tokens.at(-1)
            const name = prev?.kind === "ident" ? String(prev.value) : undefined
            const functionType = name === "as" || name === "satisfies"
            if (
              name === undefined ||
              (PRIMITIVE_TYPES.has(name) && tokens.at(-2)?.kind !== ".") ||
              !assertionTypeArgumentsAhead(
                source,
                start,
                functionType,
                (assertionDecisions ??= new Map()),
                out
              )
            ) {
              ctx.typeMode = undefined
              push("<", start, start + 1, undefined, true)
              pos += 1
              continue
            }
          }
          if (isTypeDeclarationHead("type")) {
            ctx.typeMode = "alias-head"
          }
          const functionHead = isTypeDeclarationHead("function")
          if (
            ctx.typeMode !== undefined ||
            functionHead ||
            isTypeDeclarationHead("interface")
          ) {
            const index = push("<", start, start + 1)
            stack.push({
              kind: "typeAngle",
              index,
              typeMode: "nested",
              functionHead,
            })
            pos += 1
            continue
          }
          if (
            (d === 62 ||
              isIdentStart(d) ||
              isWhitespace(d) ||
              isLineTerminator(d)) &&
            canOpenJsx()
          ) {
            openJsx("jsxOpen", start)
            continue
          }
        }
        push("<", start, start + 1)
        pos += 1
        continue
      }
      case 62: {
        // `>>` is emitted as two `>` tokens so nested generics close cleanly;
        // the parser refuses adjacent `>` `>` in expressions as a shift.
        if (charAt(pos + 1) === 61) {
          push(">=", start, start + 2)
          pos += 2
          continue
        }
        const frame = top()
        if (jsx && frame?.kind === "typeAngle") {
          stack.pop()
        } else if (jsx && context().typeMode === "assertion") {
          context().typeMode = undefined
        }
        push(">", start, start + 1)
        if (jsx && frame?.kind === "typeAngle" && frame.functionHead) {
          closedFunctionHead = "<"
        }
        pos += 1
        continue
      }
      case 43:
      case 45: {
        const d = charAt(pos + 1)
        if (d === c) {
          push(c === 43 ? "++" : "--", start, start + 2)
          pos += 2
          continue
        }
        if (d === 61) {
          pos = assignOp(c === 43 ? "+" : "-", start)
          continue
        }
        push(c === 43 ? "+" : "-", start, start + 1)
        pos += 1
        continue
      }
      case 42: {
        const d = charAt(pos + 1)
        if (d === 42) {
          if (charAt(pos + 2) === 61) {
            pos = assignOp("**", start)
          } else {
            push("**", start, start + 2)
            pos += 2
          }
          continue
        }
        if (d === 61) {
          pos = assignOp("*", start)
          continue
        }
        push("*", start, start + 1)
        pos += 1
        continue
      }
      case 47: {
        const d = charAt(pos + 1)
        if (d === 47) {
          let i = pos + 2
          while (i < n && !isLineTerminator(source.charCodeAt(i))) {
            i += 1
          }
          const end = source.charCodeAt(i)
          if (end === 0x2028 || end === 0x2029) {
            fail("TROJAN_SOURCE", "End line comments with LF or CR.", i)
          }
          pos = i
          continue
        }
        if (d === 42) {
          let i = pos + 2
          for (;;) {
            if (i >= n) {
              reachEnd()
              fail("SYNTAX_ERROR", "Unterminated block comment.", start)
            }
            const cc = source.charCodeAt(i)
            if (cc === 42 && charAt(i + 1) === 47) {
              break
            }
            if (isLineTerminator(cc)) {
              newline = true
            }
            i += 1
          }
          pos = i + 2
          continue
        }
        if (!prevEndsExpression()) {
          fail(
            "DISALLOWED_SYNTAX",
            "Regular expressions are not supported; use split, includes or startsWith.",
            start
          )
        }
        if (d === 61) {
          pos = assignOp("/", start)
          continue
        }
        push("/", start, start + 1)
        pos += 1
        continue
      }
      case 37:
        if (charAt(pos + 1) === 61) {
          pos = assignOp("%", start)
          continue
        }
        push("%", start, start + 1)
        pos += 1
        continue
      case 38:
      case 124: {
        const d = charAt(pos + 1)
        if (d === c) {
          if (charAt(pos + 2) === 61) {
            pos = assignOp(c === 38 ? "&&" : "||", start)
            continue
          }
          push(c === 38 ? "&&" : "||", start, start + 2)
          pos += 2
          continue
        }
        if (d === 61) {
          disallowed("Compound assignment", start)
        }
        push(c === 38 ? "&" : "|", start, start + 1)
        pos += 1
        continue
      }
      case 94:
        disallowed("Bitwise XOR (^)", start)
        break
      case 126:
        disallowed("Bitwise NOT (~)", start)
        break
      case 92:
        disallowed("Unicode escapes outside strings", start)
        break
      case 35:
        disallowed(
          start === 0 && charAt(1) === 33 ? "Hashbang" : "Private names (#)",
          start
        )
        break
      case 64:
        disallowed("Decorators", start)
        break
      default:
        break
    }
    if (c >= 128) {
      fail(
        "DISALLOWED_SYNTAX",
        "Non-ASCII characters are only allowed in strings and comments.",
        start
      )
    }
    fail("SYNTAX_ERROR", "Unexpected character.", start)
  }

  const open = stack[stack.length - 1]
  if (open !== undefined) {
    reachEnd()
    const at = tokens[open.index]!.start
    fail(
      "SYNTAX_ERROR",
      open.kind.startsWith("jsx")
        ? "Unclosed JSX element or expression."
        : open.kind === "tpl"
          ? "Unterminated template literal."
          : `Unclosed "${open.kind === "typeAngle" ? "<" : open.kind}".`,
      at
    )
  }
  push("eof", n, n)
}

export { cookJsxText, isJsxName, scan, scanPrefix }
