import {
  escapeErrorIdent,
  makeError,
  MAX_AST_DEPTH,
  Ts0Error,
} from "./errors.js"
import type { ResolvedLimits, Ts0ErrorCode } from "./errors.js"
import type {
  BinaryOp,
  LogicalOp,
  ParsedArrElem,
  ParsedChainLink,
  ParsedConst,
  ParsedExportAlias,
  ParsedExpr,
  ParsedFn,
  ParsedImport,
  ParsedImportSpecifier,
  ParsedModule,
  ParsedObjProp,
  ParsedParam,
  ParsedParamProp,
  ParsedStmt,
  ParsedSwitchCase,
  ScanResult,
  Token,
  TokenKind,
  UnaryOp,
} from "./ast.js"

// Bounded recursive-descent parser for the ts0 subset.
//
// - Zero backtracking: arrow heads are detected in O(1) through `matchParen`,
//   and TypeScript types are skipped by an iterative extent scanner that
//   emits no AST nodes.
// - Recursion is guarded by `MAX_AST_DEPTH`; left-deep binary trees and flat
//   chains are measured by node depth so later passes never overflow.
// - ASI is supported conservatively: hazardous line starts are refused.

/** Words that can never be identifiers in strict-mode module code. */
const RESERVED: ReadonlySet<string> = new Set([
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "import",
  "in",
  "instanceof",
  "new",
  "null",
  "return",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
  "let",
  "static",
  "implements",
  "interface",
  "package",
  "private",
  "protected",
  "public",
  "await",
])

/** Keywords refused with `DISALLOWED_SYNTAX` when used in an expression. */
const DISALLOWED_EXPR_WORDS: ReadonlySet<string> = new Set([
  "this",
  "super",
  "new",
  "delete",
  "in",
  "instanceof",
  "void",
  "yield",
  "await",
  "function",
  "class",
  "import",
  "throw",
])

const NO_ENUMS = "Enums are not supported; use a union of string literals."
const DYNAMIC_IMPORT =
  'Dynamic import is not supported; import named values at the top of the file: import { name } from "module".'
const IMPORT_META = '"import.meta" is not supported.'

/** What to write instead of an unsupported expression keyword. */
const KEYWORD_REPAIRS: ReadonlyMap<string, string> = new Map([
  [
    "function",
    "Function expressions are not supported; use an arrow function.",
  ],
  ["new", '"new" is not supported; use records and arrays, or a host import.'],
  [
    "delete",
    '"delete" is not supported; use destructuring rest: const { key, ...rest } = obj.',
  ],
])

/** Global literal names that cannot be rebound. */
const LITERAL_NAMES: ReadonlySet<string> = new Set([
  "undefined",
  "NaN",
  "Infinity",
])

/** Names refused as bindings in addition to reserved words. */
const NON_BINDABLE: ReadonlySet<string> = new Set([
  "eval",
  "arguments",
  "undefined",
  "NaN",
  "Infinity",
])

/** Property name that reaches object prototypes; refused on static member access. */
const RESERVED_MEMBERS: ReadonlySet<string> = new Set(["__proto__"])

/** Type-level keywords that are valid type names despite being reserved. */
const TYPE_KEYWORDS: ReadonlySet<string> = new Set([
  "null",
  "void",
  "true",
  "false",
  "this",
])

/** Tokens allowed inside a bounded call-site type-argument lookahead. */
const TYPE_ARG_TOKENS: ReadonlySet<TokenKind> = new Set([
  "ident",
  ",",
  ".",
  "[",
  "]",
  "{",
  "}",
  "(",
  ")",
  ":",
  ";",
  "|",
  "&",
  "str",
  "num",
  "=>",
  "?",
  "<",
  ">",
])

const TYPE_ARG_LOOKAHEAD = 64

const PREC_COALESCE = 1
const PREC_OR = 2
const PREC_AND = 3
const PREC_EQUALITY = 6
const PREC_RELATIONAL = 7
const PREC_ADDITIVE = 9
const PREC_MULTIPLICATIVE = 10
const PREC_EXPONENT = 11

type BinaryInfo = {
  readonly op: BinaryOp | LogicalOp
  readonly prec: number
  readonly logical: boolean
}

type PendingOp = BinaryInfo & { readonly offset: number }

type TypeFrame = {
  readonly angle: boolean
  awaitQuestion: number
  awaitColon: number
}

type RecordLiteral = (
  value: string | number | boolean | null,
  start: number,
  end: number,
  key?: string
) => void

type ElementObserver = {
  literal: RecordLiteral
  attribute(key: string | undefined, start: number, end: number): void
  close(endToken: number): void
}

type CollectElement = (
  name: string,
  openToken: number,
  nameEndToken: number,
  directChild: boolean
) => ElementObserver

class Parser {
  private readonly src: string
  private readonly toks: readonly Token[]
  private readonly match: Int32Array
  private readonly limits: ResolvedLimits
  private readonly eofTok: Token
  private readonly depthOf = new WeakMap<object, number>()
  protected pos = 0
  private depth = 0
  private nodes = 0
  /** Non-zero when a `)` followed by `:` may legally end an expression. */
  protected colonCtx = 0

  private readonly imports: ParsedImport[] = []
  private readonly consts: ParsedConst[] = []
  protected readonly functions: ParsedFn[] = []
  private readonly exportAliases: ParsedExportAlias[] = []

  constructor(
    source: string,
    scanned: ScanResult,
    limits: ResolvedLimits,
    private readonly jsx: boolean,
    private readonly collectElement?: CollectElement
  ) {
    this.src = source
    this.toks = scanned.tokens
    this.match = scanned.matchParen
    this.limits = limits
    const last = scanned.tokens[scanned.tokens.length - 1]
    if (
      last === undefined ||
      last.kind !== "eof" ||
      scanned.matchParen.length !== scanned.tokens.length
    ) {
      throw makeError("INTERNAL_ERROR", "Malformed scan result.")
    }
    this.eofTok = last
  }

  // -------------------------------------------------------------------------
  // Token helpers
  // -------------------------------------------------------------------------

  protected cur(): Token {
    return this.toks[this.pos] ?? this.eofTok
  }

  protected peek(k: number): Token {
    return this.toks[this.pos + k] ?? this.eofTok
  }

  protected at(index: number): Token {
    return this.toks[index] ?? this.eofTok
  }

  protected isWord(tok: Token, word: string): boolean {
    return tok.kind === "ident" && tok.value === word
  }

  protected fail(code: Ts0ErrorCode, message: string, tok?: Token): never {
    throw makeError(code, message, this.src, (tok ?? this.cur()).start)
  }

  private describe(tok: Token): string {
    if (tok.kind === "eof") {
      return "end of input"
    }
    if (tok.kind === "ident") {
      return `"${escapeErrorIdent(String(tok.value))}"`
    }
    return `"${tok.kind}"`
  }

  private unexpected(tok?: Token): never {
    const t = tok ?? this.cur()
    return this.fail("SYNTAX_ERROR", `Unexpected ${this.describe(t)}.`, t)
  }

  private expect(kind: TokenKind): Token {
    const tok = this.cur()
    if (tok.kind !== kind) {
      this.fail(
        "SYNTAX_ERROR",
        `Expected "${kind}" but found ${this.describe(tok)}.`,
        tok
      )
    }
    this.pos += 1
    return tok
  }

  private expectWord(word: string): Token {
    const tok = this.cur()
    if (!this.isWord(tok, word)) {
      this.fail(
        "SYNTAX_ERROR",
        `Expected "${word}" but found ${this.describe(tok)}.`,
        tok
      )
    }
    this.pos += 1
    return tok
  }

  /** Index of the `)` matching the `(` at `index`. */
  protected closeOf(index: number): number {
    const close = this.match[index] ?? -1
    if (close < 0) {
      this.fail("SYNTAX_ERROR", 'Unmatched "(".', this.at(index))
    }
    return close
  }

  private enter(): void {
    this.depth += 1
    if (this.depth > MAX_AST_DEPTH) {
      this.fail(
        "DEPTH_LIMIT",
        `Nesting exceeds the maximum depth of ${MAX_AST_DEPTH}.`
      )
    }
  }

  private leave(): void {
    this.depth -= 1
  }

  protected count(tok?: Token): void {
    this.nodes += 1
    if (this.nodes > this.limits.maxNodes) {
      this.fail(
        "SOURCE_LIMIT",
        `AST node count exceeds limit of ${this.limits.maxNodes}.`,
        tok
      )
    }
  }

  protected d(e: ParsedExpr | undefined): number {
    if (e === undefined) {
      return 0
    }
    return this.depthOf.get(e) ?? 1
  }

  /** Registers an expression node with depth `1 + childDepth`. */
  protected expr<T extends ParsedExpr>(node: T, childDepth: number): T {
    this.count()
    const depth = childDepth + 1
    if (depth > MAX_AST_DEPTH) {
      throw makeError(
        "DEPTH_LIMIT",
        `Expression depth exceeds the maximum of ${MAX_AST_DEPTH}.`,
        this.src,
        node.offset
      )
    }
    this.depthOf.set(node, depth)
    return node
  }

  private withColonCtx<T>(value: number, fn: () => T): T {
    const saved = this.colonCtx
    this.colonCtx = value
    try {
      return fn()
    } finally {
      this.colonCtx = saved
    }
  }

  /** Terminates a statement with `;` or a safe automatic insertion point. */
  protected consumeSemi(): void {
    const tok = this.cur()
    if (tok.kind === ";") {
      this.pos += 1
      return
    }
    if (tok.kind === "}" || tok.kind === "eof") {
      return
    }
    if (tok.newlineBefore) {
      if (
        tok.kind === "(" ||
        tok.kind === "[" ||
        tok.kind === "tplNoSub" ||
        tok.kind === "tplHead"
      ) {
        this.fail(
          "ASI_HAZARD",
          `A line starting with "${tok.kind === "(" || tok.kind === "[" ? tok.kind : "`"}" after a statement without ";" is ambiguous; add a semicolon.`,
          tok
        )
      }
      return
    }
    this.fail(
      "SYNTAX_ERROR",
      `Expected ";" but found ${this.describe(tok)}.`,
      tok
    )
  }

  // -------------------------------------------------------------------------
  // Names
  // -------------------------------------------------------------------------

  private checkBindingName(tok: Token): string {
    if (tok.kind !== "ident") {
      this.fail(
        "SYNTAX_ERROR",
        `Expected an identifier but found ${this.describe(tok)}.`,
        tok
      )
    }
    const name = tok.value as string
    if (name === "__proto__") {
      this.fail("RESERVED_KEY", '"__proto__" cannot be used as a name.', tok)
    }
    if (DISALLOWED_EXPR_WORDS.has(name)) {
      this.fail("DISALLOWED_SYNTAX", `"${name}" is not supported.`, tok)
    }
    if (RESERVED.has(name)) {
      this.fail(
        "SYNTAX_ERROR",
        `"${name}" is a reserved word and cannot be a name.`,
        tok
      )
    }
    if (NON_BINDABLE.has(name)) {
      this.fail("DISALLOWED_SYNTAX", `"${name}" cannot be rebound.`, tok)
    }
    return name
  }

  protected bindingName(): { name: string; offset: number } {
    const tok = this.cur()
    const name = this.checkBindingName(tok)
    this.pos += 1
    return { name, offset: tok.start }
  }

  /** Any IdentifierName (keywords allowed), for member and key positions. */
  private propertyName(): string {
    const tok = this.cur()
    if (tok.kind !== "ident") {
      this.fail(
        "SYNTAX_ERROR",
        `Expected a property name but found ${this.describe(tok)}.`,
        tok
      )
    }
    this.pos += 1
    return tok.value as string
  }

  // -------------------------------------------------------------------------
  // TypeScript erasure (iterative extent scanning, zero AST nodes)
  // -------------------------------------------------------------------------

  /** Skips a balanced `(...)`, `[...]` or `{...}` group. */
  private skipBalanced(): void {
    const tok = this.cur()
    if (tok.kind === "(") {
      this.pos = this.closeOf(this.pos) + 1
      return
    }
    let depth = 0
    for (;;) {
      const k = this.cur().kind
      if (k === "(" || k === "[" || k === "{") {
        depth += 1
      } else if (k === ")" || k === "]" || k === "}") {
        depth -= 1
      } else if (k === "eof") {
        this.fail("SYNTAX_ERROR", "Unexpected end of input in a type.", tok)
      }
      this.pos += 1
      if (depth === 0) {
        return
      }
    }
  }

  /** Skips a `<...>` generic parameter or argument list. */
  private skipTypeParams(): void {
    const open = this.cur()
    let depth = 0
    for (;;) {
      const tok = this.cur()
      switch (tok.kind) {
        case "<":
          depth += 1
          this.pos += 1
          break
        case ">":
          depth -= 1
          this.pos += 1
          if (depth === 0) {
            return
          }
          break
        case "(":
        case "[":
        case "{":
          this.skipBalanced()
          break
        case ">=":
        case "eof":
        case ";":
          this.fail("SYNTAX_ERROR", "Malformed type parameter list.", open)
          break
        default:
          this.pos += 1
      }
    }
  }

  /**
   * Skips one TypeScript type. Recognizes names with type arguments,
   * literals, arrays, tuples, object and mapped types, function types,
   * `readonly`/`keyof`/`typeof`/`infer` prefixes, unions, intersections and
   * conditional types. Stops at the first token that cannot continue it.
   */
  protected skipType(): void {
    const frames: TypeFrame[] = [
      { angle: false, awaitQuestion: 0, awaitColon: 0 },
    ]
    let operand = true
    for (;;) {
      const tok = this.cur()
      const frame = frames[frames.length - 1]!
      if (operand) {
        switch (tok.kind) {
          case "|":
          case "&":
            this.pos += 1
            continue
          case "ident": {
            const v = tok.value as string
            if (v === "readonly" || v === "keyof" || v === "unique") {
              this.pos += 1
              continue
            }
            if (v === "typeof") {
              this.pos += 1
              this.propertyName()
              while (this.cur().kind === "." && this.peek(1).kind === "ident") {
                this.pos += 2
              }
              operand = false
              continue
            }
            if (v === "infer") {
              this.pos += 1
              this.propertyName()
              operand = false
              continue
            }
            if (v === "new" || v === "abstract") {
              this.fail(
                "UNSUPPORTED_TYPE",
                "Constructor types are not supported.",
                tok
              )
            }
            if (RESERVED.has(v) && !TYPE_KEYWORDS.has(v)) {
              this.fail(
                "SYNTAX_ERROR",
                `Expected a type but found ${this.describe(tok)}.`,
                tok
              )
            }
            this.pos += 1
            while (this.cur().kind === "." && this.peek(1).kind === "ident") {
              this.pos += 2
            }
            if (this.cur().kind === "<" && !this.cur().comparison) {
              frames.push({ angle: true, awaitQuestion: 0, awaitColon: 0 })
              this.pos += 1
              continue
            }
            operand = false
            continue
          }
          case "str":
          case "num":
          case "tplNoSub":
            this.pos += 1
            operand = false
            continue
          case "-":
            if (this.peek(1).kind === "num") {
              this.pos += 2
              operand = false
              continue
            }
            break
          case "tplHead":
            this.fail(
              "UNSUPPORTED_TYPE",
              "Template literal types are not supported.",
              tok
            )
            break
          case "(":
            this.pos = this.closeOf(this.pos) + 1
            if (this.cur().kind === "=>") {
              this.pos += 1
              continue
            }
            operand = false
            continue
          case "[":
          case "{":
            this.skipBalanced()
            operand = false
            continue
          case "<":
            if (tok.comparison) {
              break
            }
            this.skipTypeParams()
            if (this.cur().kind !== "(") {
              this.unexpected()
            }
            this.pos = this.closeOf(this.pos) + 1
            this.expect("=>")
            continue
          default:
            break
        }
        this.fail(
          "SYNTAX_ERROR",
          `Expected a type but found ${this.describe(tok)}.`,
          tok
        )
      }
      // After an operand.
      if (tok.kind === "[" && !tok.newlineBefore) {
        this.skipBalanced()
        continue
      }
      if (tok.kind === "|" || tok.kind === "&") {
        this.pos += 1
        operand = true
        continue
      }
      if (this.isWord(tok, "extends")) {
        frame.awaitQuestion += 1
        this.pos += 1
        operand = true
        continue
      }
      if (tok.kind === "?" && frame.awaitQuestion > 0) {
        frame.awaitQuestion -= 1
        frame.awaitColon += 1
        this.pos += 1
        operand = true
        continue
      }
      if (tok.kind === ":" && frame.awaitColon > 0) {
        frame.awaitColon -= 1
        this.pos += 1
        operand = true
        continue
      }
      if (frame.angle) {
        if (tok.kind === ",") {
          this.pos += 1
          operand = true
          continue
        }
        if (tok.kind === ">") {
          frames.pop()
          this.pos += 1
          continue
        }
        this.fail(
          "SYNTAX_ERROR",
          `Expected "," or ">" in type arguments but found ${this.describe(tok)}.`,
          tok
        )
      }
      if (frame.awaitQuestion > 0 || frame.awaitColon > 0) {
        this.fail("SYNTAX_ERROR", "Incomplete conditional type.", tok)
      }
      return
    }
  }

  /** Skips a function return type, including `x is T` / `asserts x is T`. */
  private skipReturnType(): void {
    const tok = this.cur()
    const next = this.peek(1)
    if (
      this.isWord(tok, "asserts") &&
      next.kind === "ident" &&
      !next.newlineBefore &&
      next.value !== "is"
    ) {
      this.pos += 2
      if (this.isWord(this.cur(), "is")) {
        this.pos += 1
        this.skipType()
      }
      return
    }
    if (
      tok.kind === "ident" &&
      this.isWord(next, "is") &&
      !next.newlineBefore
    ) {
      this.pos += 2
      this.skipType()
      return
    }
    this.skipType()
  }

  private isTypeAliasStart(): boolean {
    const tok = this.cur()
    const name = this.peek(1)
    const after = this.peek(2)
    return (
      this.isWord(tok, "type") &&
      name.kind === "ident" &&
      !name.newlineBefore &&
      !RESERVED.has(name.value as string) &&
      (after.kind === "=" || after.kind === "<")
    )
  }

  private isInterfaceStart(): boolean {
    const name = this.peek(1)
    return (
      this.isWord(this.cur(), "interface") &&
      name.kind === "ident" &&
      !name.newlineBefore
    )
  }

  private skipTypeAlias(): void {
    this.pos += 2
    if (this.cur().kind === "<") {
      this.skipTypeParams()
    }
    this.expect("=")
    this.skipType()
    this.consumeSemi()
  }

  private skipInterface(): void {
    this.pos += 2
    if (this.cur().kind === "<") {
      this.skipTypeParams()
    }
    if (this.isWord(this.cur(), "extends")) {
      this.pos += 1
      for (;;) {
        this.skipType()
        if (this.cur().kind !== ",") {
          break
        }
        this.pos += 1
      }
    }
    if (this.cur().kind !== "{") {
      this.unexpected()
    }
    this.skipBalanced()
  }

  /** Bounded lookahead for `name<T>(...)` call-site type arguments. */
  private looksLikeTypeArgs(): boolean {
    let depth = 0
    const end = Math.min(this.toks.length, this.pos + TYPE_ARG_LOOKAHEAD)
    for (let i = this.pos; i < end; i++) {
      const tok = this.at(i)
      if (!TYPE_ARG_TOKENS.has(tok.kind)) {
        return false
      }
      if (tok.kind === "<") {
        depth += 1
      } else if (tok.kind === ">") {
        depth -= 1
        if (depth === 0) {
          const next = this.at(i + 1)
          return (
            next.kind === "(" ||
            (!this.jsx && (next.kind === "tplNoSub" || next.kind === "tplHead"))
          )
        }
      }
    }
    return false
  }

  // -------------------------------------------------------------------------
  // Module level
  // -------------------------------------------------------------------------

  parseModule(): ParsedModule {
    while (this.cur().kind !== "eof") {
      this.parseTopLevel()
    }
    return {
      imports: this.imports,
      consts: this.consts,
      functions: this.functions,
      exportAliases: this.exportAliases,
    }
  }

  protected parseTopLevel(): void {
    const tok = this.cur()
    if (tok.kind === ";") {
      this.pos += 1
      return
    }
    if (tok.kind === "ident") {
      const next = this.peek(1)
      switch (tok.value) {
        case "import":
          this.parseImport()
          return
        case "export":
          this.parseExport()
          return
        case "function":
          this.functions.push(this.parseFunctionDecl(false, tok))
          return
        case "const":
          this.parseTopConst()
          return
        case "type":
          if (this.isTypeAliasStart()) {
            this.skipTypeAlias()
            return
          }
          break
        case "interface":
          if (this.isInterfaceStart()) {
            this.skipInterface()
            return
          }
          this.unexpected()
          break
        case "async":
          if (this.isWord(next, "function") && !next.newlineBefore) {
            this.fail(
              "DISALLOWED_SYNTAX",
              "Async functions are not supported.",
              tok
            )
          }
          break
        case "let":
        case "var":
          this.fail(
            "DISALLOWED_SYNTAX",
            `Top-level "${tok.value}" is not supported; use "const".`,
            tok
          )
          break
        case "class":
          this.fail("DISALLOWED_SYNTAX", "Classes are not supported.", tok)
          break
        case "enum":
          this.fail("UNSUPPORTED_TYPE", NO_ENUMS, tok)
          break
        case "declare":
        case "namespace":
        case "module":
        case "abstract":
          if (
            (next.kind === "ident" || next.kind === "str") &&
            !next.newlineBefore
          ) {
            this.fail(
              tok.value === "abstract"
                ? "DISALLOWED_SYNTAX"
                : "UNSUPPORTED_TYPE",
              `"${tok.value}" declarations are not supported.`,
              tok
            )
          }
          break
        default:
          break
      }
    }
    const found = this.src.slice(tok.start, tok.start + 41).split(/\s/, 1)[0]!
    this.fail(
      "DISALLOWED_SYNTAX",
      `Unexpected "${escapeErrorIdent(found)}" at the top level; only imports, functions, constants and types are allowed at the top level.`,
      tok
    )
  }

  /** Skips the rest of a type-only import/export after its clause. */
  private skipFromClause(required: boolean): void {
    if (this.isWord(this.cur(), "from")) {
      this.pos += 1
      this.expect("str")
    } else if (required) {
      this.expectWord("from")
    }
    this.consumeSemi()
  }

  /**
   * Returns true when the specifier at the cursor is `type X` / `type X as Y`
   * (a type-only specifier) rather than an import named `type`.
   */
  private isTypeOnlySpecifier(): boolean {
    if (!this.isWord(this.cur(), "type")) {
      return false
    }
    const next = this.peek(1)
    if (next.kind !== "ident" && next.kind !== "str") {
      return false
    }
    if (this.isWord(next, "as")) {
      const alias = this.peek(2)
      const after = this.peek(3)
      if (
        alias.kind === "ident" &&
        alias.value !== "as" &&
        (after.kind === "," || after.kind === "}")
      ) {
        return false
      }
    }
    return true
  }

  private skipTypeOnlySpecifier(): void {
    this.pos += 2
    if (this.isWord(this.cur(), "as")) {
      this.pos += 2
    }
  }

  private parseImport(): void {
    const importTok = this.cur()
    this.importExpression(importTok)
    this.pos += 1
    const tok = this.cur()
    if (this.isWord(tok, "type")) {
      const next = this.peek(1)
      if (next.kind === "{" || next.kind === "*") {
        this.pos += 1
        if (next.kind === "{") {
          this.skipBalanced()
        } else {
          this.pos += 1
          this.expectWord("as")
          this.propertyName()
        }
        this.skipFromClause(true)
        return
      }
      if (next.kind === "ident" && next.value !== "from") {
        this.pos += 2
        if (this.cur().kind === ",") {
          this.pos += 1
          if (this.cur().kind !== "{") {
            this.unexpected()
          }
          this.skipBalanced()
        }
        this.skipFromClause(true)
        return
      }
    }
    if (tok.kind === "str") {
      this.fail("DISALLOWED_SYNTAX", "Remove side-effect imports.", tok)
    }
    if (tok.kind === "*") {
      this.fail(
        "DISALLOWED_SYNTAX",
        'Namespace imports (import * as) are not supported; use import { name } from "module".',
        tok
      )
    }
    if (tok.kind === "ident") {
      this.fail(
        "DISALLOWED_SYNTAX",
        "Default imports are not supported; use named imports.",
        tok
      )
    }
    this.expect("{")
    const empty = this.cur().kind === "}"
    const specifiers: ParsedImportSpecifier[] = []
    while (this.cur().kind !== "}") {
      if (this.isTypeOnlySpecifier()) {
        this.skipTypeOnlySpecifier()
      } else {
        const specTok = this.cur()
        let imported: string
        if (specTok.kind === "str") {
          imported = specTok.value as string
          this.pos += 1
          if (!this.isWord(this.cur(), "as")) {
            this.expectWord("as")
          }
        } else {
          imported = this.propertyName()
        }
        let local: string
        if (this.isWord(this.cur(), "as")) {
          this.pos += 1
          local = this.bindingName().name
        } else {
          local = this.checkBindingName(specTok)
        }
        this.count(specTok)
        specifiers.push({ imported, local, offset: specTok.start })
      }
      if (this.cur().kind !== ",") {
        break
      }
      this.pos += 1
    }
    this.expect("}")
    this.expectWord("from")
    const moduleTok = this.expect("str")
    const attr = this.cur()
    if (
      (this.isWord(attr, "with") || this.isWord(attr, "assert")) &&
      !attr.newlineBefore
    ) {
      this.fail(
        "DISALLOWED_SYNTAX",
        "Import attributes are not supported.",
        attr
      )
    }
    this.consumeSemi()
    this.count(importTok)
    // Inline type specifiers erase the dependency. An explicit empty import
    // still names a module, even though it declares no local bindings.
    if (!empty && specifiers.length === 0) {
      return
    }
    this.imports.push({
      module: moduleTok.value as string,
      specifiers,
      offset: importTok.start,
    })
  }

  protected parseExport(): void {
    const exportTok = this.cur()
    this.pos += 1
    const tok = this.cur()
    if (tok.kind === "{") {
      this.pos += 1
      const aliases: ParsedExportAlias[] = []
      while (this.cur().kind !== "}") {
        if (this.isTypeOnlySpecifier()) {
          this.skipTypeOnlySpecifier()
        } else {
          const localTok = this.cur()
          const local = this.propertyName()
          let exported = local
          if (this.isWord(this.cur(), "as")) {
            this.pos += 1
            const exportedTok = this.cur()
            exported = this.propertyName()
            if (exported === "default") {
              this.fail(
                "DISALLOWED_SYNTAX",
                "Default exports are not supported; use export function name(...).",
                exportedTok
              )
            }
          }
          if (exported === "__proto__") {
            this.fail(
              "RESERVED_KEY",
              '"__proto__" cannot be exported.',
              localTok
            )
          }
          this.count(localTok)
          aliases.push({ local, exported, offset: localTok.start })
        }
        if (this.cur().kind !== ",") {
          break
        }
        this.pos += 1
      }
      this.expect("}")
      if (this.isWord(this.cur(), "from")) {
        this.fail(
          "DISALLOWED_SYNTAX",
          "Re-exports (export ... from) are not supported.",
          this.cur()
        )
      }
      this.consumeSemi()
      for (let i = 0; i < aliases.length; i++) {
        this.exportAliases.push(aliases[i]!)
      }
      return
    }
    if (tok.kind === "*") {
      this.fail("DISALLOWED_SYNTAX", "export * is not supported.", tok)
    }
    if (tok.kind === "=") {
      this.fail("DISALLOWED_SYNTAX", "export = is not supported.", tok)
    }
    if (tok.kind === "ident") {
      switch (tok.value) {
        case "function":
          this.functions.push(this.parseFunctionDecl(true, exportTok))
          return
        case "type":
          if (this.peek(1).kind === "{") {
            this.pos += 1
            this.skipBalanced()
            this.skipFromClause(false)
            return
          }
          if (this.isTypeAliasStart()) {
            this.skipTypeAlias()
            return
          }
          break
        case "interface":
          if (this.isInterfaceStart()) {
            this.skipInterface()
            return
          }
          break
        case "const":
          this.parseTopConst(true)
          return
        case "let":
        case "var":
          this.fail(
            "DISALLOWED_SYNTAX",
            `"export ${tok.value}" is not supported; export a function or use "export const name = (...) => ...".`,
            tok
          )
          break
        case "default":
          this.fail(
            "DISALLOWED_SYNTAX",
            "Default exports are not supported; use export function name(...).",
            tok
          )
          break
        case "async":
          this.fail(
            "DISALLOWED_SYNTAX",
            "Async functions are not supported.",
            tok
          )
          break
        case "class":
        case "abstract":
          this.fail("DISALLOWED_SYNTAX", "Classes are not supported.", tok)
          break
        case "enum":
          this.fail("UNSUPPORTED_TYPE", NO_ENUMS, tok)
          break
        case "declare":
        case "namespace":
        case "module":
          this.fail(
            "UNSUPPORTED_TYPE",
            `"${tok.value}" declarations are not supported.`,
            tok
          )
          break
        case "import":
          this.fail("DISALLOWED_SYNTAX", "export import is not supported.", tok)
          break
        default:
          break
      }
    }
    this.unexpected(tok)
  }

  protected parseFunctionDecl(exported: boolean, startTok: Token): ParsedFn {
    this.expectWord("function")
    if (this.cur().kind === "*") {
      this.fail("DISALLOWED_SYNTAX", "Generators are not supported.")
    }
    const { name } = this.bindingName()
    if (this.cur().kind === "<") {
      this.skipTypeParams()
    }
    if (this.cur().kind !== "(") {
      this.unexpected()
    }
    const open = this.pos
    const close = this.closeOf(open)
    const params = this.parseParamList(open, close)
    this.pos = close + 1
    if (this.cur().kind === ":") {
      this.pos += 1
      this.skipReturnType()
    }
    if (this.cur().kind !== "{") {
      if (
        this.cur().kind === ";" ||
        this.cur().newlineBefore ||
        this.cur().kind === "eof"
      ) {
        this.fail(
          "UNSUPPORTED_TYPE",
          "Function overload signatures are not supported.",
          startTok
        )
      }
      this.unexpected()
    }
    const body = this.parseBlockBody()
    this.count(startTok)
    return { name, exported, params, body, offset: startTok.start }
  }

  private parseTopConst(exported = false): void {
    const constTok = this.cur()
    this.pos += 1
    for (;;) {
      const targetTok = this.cur()
      const { param, init } = this.parseDeclarator(true)
      this.count(constTok)
      if (exported) {
        if (param.kind !== "id") {
          this.fail(
            "DISALLOWED_SYNTAX",
            '"export const" only supports named bindings.',
            targetTok
          )
        }
        this.exportAliases.push({
          local: param.name,
          exported: param.name,
          offset: param.offset,
          init,
        })
      }
      this.consts.push({
        param,
        init: init as ParsedExpr,
        offset: param.offset,
      })
      if (this.cur().kind !== ",") {
        break
      }
      this.pos += 1
    }
    this.consumeSemi()
  }

  // -------------------------------------------------------------------------
  // Bindings & patterns
  // -------------------------------------------------------------------------

  private withDefault(p: ParsedParam, def: ParsedExpr): ParsedParam {
    return { ...p, default: def }
  }

  private parseBindingTarget(): ParsedParam {
    this.enter()
    const tok = this.cur()
    let result: ParsedParam
    if (tok.kind === "ident") {
      const name = this.checkBindingName(tok)
      this.pos += 1
      result = { kind: "id", name, offset: tok.start }
    } else if (tok.kind === "{") {
      result = this.parseObjectPattern()
    } else if (tok.kind === "[") {
      result = this.parseArrayPattern()
    } else {
      this.fail(
        "SYNTAX_ERROR",
        `Expected a binding name or pattern but found ${this.describe(tok)}.`,
        tok
      )
    }
    this.count(tok)
    this.leave()
    return result
  }

  private parseOptionalDefault(p: ParsedParam): ParsedParam {
    if (this.cur().kind !== "=") {
      return p
    }
    this.pos += 1
    return this.withDefault(p, this.parseAssign())
  }

  private parseObjectPattern(): ParsedParam {
    const open = this.expect("{")
    const props: ParsedParamProp[] = []
    let rest: { name: string; offset: number } | undefined
    while (this.cur().kind !== "}") {
      const keyTok = this.cur()
      if (keyTok.kind === "...") {
        this.pos += 1
        rest = this.bindingName()
        break
      }
      let key: string | ParsedExpr
      let computed = false
      if (keyTok.kind === "[") {
        this.pos += 1
        key = this.withColonCtx(0, () => this.parseAssign())
        this.expect("]")
        computed = true
      } else if (keyTok.kind === "ident") {
        key = this.propertyName()
      } else if (keyTok.kind === "str") {
        key = keyTok.value as string
        this.pos += 1
      } else if (keyTok.kind === "num") {
        key = String(keyTok.value)
        this.pos += 1
      } else {
        this.unexpected(keyTok)
      }
      if (typeof key === "string" && RESERVED_MEMBERS.has(key)) {
        this.fail(
          "RESERVED_KEY",
          `"${key}" cannot be used as a destructuring key.`,
          keyTok
        )
      }
      let param: ParsedParam
      if (this.cur().kind === ":") {
        this.pos += 1
        param = this.parseOptionalDefault(this.parseBindingTarget())
      } else {
        if (computed || keyTok.kind !== "ident") {
          this.unexpected()
        }
        const name = this.checkBindingName(keyTok)
        this.count(keyTok)
        param = this.parseOptionalDefault({
          kind: "id",
          name,
          offset: keyTok.start,
        })
      }
      props.push({ key, computed, param, offset: keyTok.start })
      if (this.cur().kind !== ",") {
        break
      }
      this.pos += 1
    }
    this.expect("}")
    return rest === undefined
      ? { kind: "obj", props, offset: open.start }
      : { kind: "obj", props, rest, offset: open.start }
  }

  private parseArrayPattern(): ParsedParam {
    const open = this.expect("[")
    const elems: (ParsedParam | null)[] = []
    let rest: { name: string; offset: number } | undefined
    while (this.cur().kind !== "]") {
      if (this.cur().kind === ",") {
        elems.push(null)
        this.pos += 1
        continue
      }
      if (this.cur().kind === "...") {
        this.pos += 1
        rest = this.bindingName()
        break
      }
      elems.push(this.parseOptionalDefault(this.parseBindingTarget()))
      if (this.cur().kind !== ",") {
        break
      }
      this.pos += 1
    }
    this.expect("]")
    return rest === undefined
      ? { kind: "arr", elems, offset: open.start }
      : { kind: "arr", elems, rest, offset: open.start }
  }

  /** Parses `target[!][: Type][= init]` for `const` / `let`. */
  private parseDeclarator(isConst: boolean): {
    param: ParsedParam
    init?: ParsedExpr
  } {
    const target = this.parseBindingTarget()
    if (this.cur().kind === "!" && !this.cur().newlineBefore) {
      this.pos += 1
    }
    if (this.cur().kind === ":") {
      this.pos += 1
      this.skipType()
    }
    if (this.cur().kind === "=") {
      this.pos += 1
      return { param: target, init: this.parseAssign() }
    }
    if (isConst) {
      this.fail(
        "SYNTAX_ERROR",
        "const declarations require an initializer.",
        this.at(this.pos)
      )
    }
    if (target.kind !== "id") {
      this.fail(
        "SYNTAX_ERROR",
        "Destructuring declarations require an initializer.",
        this.cur()
      )
    }
    return { param: target }
  }

  /** Parses the parameter list strictly between tokens `open` and `close`. */
  private parseParamList(open: number, close: number): ParsedParam[] {
    return this.withColonCtx(0, () => {
      this.pos = open + 1
      const params: ParsedParam[] = []
      while (this.pos < close) {
        const tok = this.cur()
        if (tok.kind === "...") {
          this.fail(
            "DISALLOWED_SYNTAX",
            "Rest parameters are not supported.",
            tok
          )
        }
        let param = this.parseBindingTarget()
        if (this.cur().kind === "?") {
          this.pos += 1
          param = { ...param, optional: true }
        }
        if (this.cur().kind === ":") {
          this.pos += 1
          this.skipType()
        }
        param = this.parseOptionalDefault(param)
        params.push(param)
        if (this.pos === close) {
          break
        }
        this.expect(",")
      }
      if (this.pos !== close) {
        this.fail("SYNTAX_ERROR", 'Expected ")".')
      }
      return params
    })
  }

  // -------------------------------------------------------------------------
  // Statements
  // -------------------------------------------------------------------------

  private parseBlockBody(): ParsedStmt[] {
    return this.withColonCtx(0, () => {
      this.expect("{")
      const out: ParsedStmt[] = []
      while (this.cur().kind !== "}") {
        if (this.cur().kind === "eof") {
          this.unexpected()
        }
        this.parseStatementInto(out)
      }
      this.pos += 1
      return out
    })
  }

  /** Body of `if`/`else`/`for`: a block or a single non-declaration statement. */
  private parseSubStatement(): ParsedStmt[] {
    const tok = this.cur()
    if (tok.kind === "{") {
      return this.parseBlockBody()
    }
    if (this.isWord(tok, "const") || this.isWord(tok, "let")) {
      this.fail(
        "SYNTAX_ERROR",
        "Lexical declarations must be inside a block.",
        tok
      )
    }
    const out: ParsedStmt[] = []
    this.parseStatementInto(out)
    return out
  }

  private parseStatementInto(out: ParsedStmt[]): void {
    this.enter()
    const tok = this.cur()
    if (tok.kind === "{") {
      const body = this.parseBlockBody()
      this.count(tok)
      out.push({ kind: "block", body, offset: tok.start })
      this.leave()
      return
    }
    if (tok.kind === ";") {
      this.pos += 1
      this.leave()
      return
    }
    if (tok.kind === "ident") {
      if (this.parseKeywordStatement(tok, out)) {
        this.leave()
        return
      }
      if (this.peek(1).kind === ":") {
        this.fail("DISALLOWED_SYNTAX", "Labels are not supported.", tok)
      }
    }
    const assign = this.parseSimpleAssign()
    if (assign !== undefined) {
      this.consumeSemi()
      this.count(tok)
      out.push(assign)
      this.leave()
      return
    }
    const value = this.parseExpression()
    if (this.cur().kind === "=") {
      this.fail(
        "DISALLOWED_SYNTAX",
        "Only plain variables can be assigned; values are immutable.",
        this.cur()
      )
    }
    this.consumeSemi()
    this.count(tok)
    out.push({ kind: "expr", value, offset: tok.start })
    this.leave()
  }

  /** Returns true when a keyword statement was parsed into `out`. */
  private parseKeywordStatement(tok: Token, out: ParsedStmt[]): boolean {
    const next = this.peek(1)
    switch (tok.value) {
      case "const":
      case "let":
        this.parseLexicalDecl(tok.value, out)
        return true
      case "if":
        out.push(this.parseIf())
        return true
      case "for":
        out.push(this.parseFor())
        return true
      case "switch":
        out.push(this.parseSwitch())
        return true
      case "return":
        out.push(this.parseReturn())
        return true
      case "break":
      case "continue": {
        this.pos += 1
        if (this.cur().kind === "ident" && !this.cur().newlineBefore) {
          this.fail(
            "DISALLOWED_SYNTAX",
            "Labels are not supported.",
            this.cur()
          )
        }
        this.consumeSemi()
        this.count(tok)
        out.push({ kind: tok.value, offset: tok.start })
        return true
      }
      case "type":
        if (this.isTypeAliasStart()) {
          this.skipTypeAlias()
          return true
        }
        return false
      case "interface":
        if (this.isInterfaceStart()) {
          this.skipInterface()
          return true
        }
        return this.unexpected()
      case "function":
        return this.fail(
          "DISALLOWED_SYNTAX",
          "Nested function declarations are not supported; use `const name = (...) => ...`.",
          tok
        )
      case "async":
        if (
          (this.isWord(next, "function") || next.kind === "(") &&
          !next.newlineBefore
        ) {
          this.fail(
            "DISALLOWED_SYNTAX",
            "Async functions are not supported.",
            tok
          )
        }
        return false
      case "while": {
        this.pos += 1
        const test = this.headerExpr(this.parseParenExpr())
        const body = this.parseSubStatement()
        this.count(tok)
        out.push({
          kind: "loop",
          init: [],
          test,
          update: [],
          body,
          offset: tok.start,
        })
        return true
      }
      case "do":
        return this.fail(
          "DISALLOWED_SYNTAX",
          '"do...while" loops are not supported; use while.',
          tok
        )
      case "try":
      case "catch":
      case "finally":
      case "throw":
        return this.fail(
          "DISALLOWED_SYNTAX",
          `"${tok.value}" is not supported; return an error value instead.`,
          tok
        )
      case "var":
        return this.fail(
          "DISALLOWED_SYNTAX",
          '"var" is not supported; use "const" or "let".',
          tok
        )
      case "class":
        return this.fail("DISALLOWED_SYNTAX", "Classes are not supported.", tok)
      case "with":
      case "debugger":
      case "import":
      case "export":
        if (
          tok.value === "import" &&
          (next.kind === "(" || next.kind === ".")
        ) {
          return false
        }
        return this.fail(
          "DISALLOWED_SYNTAX",
          `"${tok.value}" is not supported here.`,
          tok
        )
      case "enum":
        return this.fail("UNSUPPORTED_TYPE", NO_ENUMS, tok)
      default:
        return false
    }
  }

  private parseLexicalDecl(
    kind: "const" | "let",
    out: ParsedStmt[],
    semi = true
  ): void {
    this.pos += 1
    for (;;) {
      const { param, init } = this.parseDeclarator(kind === "const")
      this.count()
      out.push(
        init === undefined
          ? { kind: "decl", declKind: kind, param, offset: param.offset }
          : { kind: "decl", declKind: kind, param, init, offset: param.offset }
      )
      if (this.cur().kind !== ",") {
        break
      }
      this.pos += 1
    }
    if (semi) {
      this.consumeSemi()
    }
  }

  /**
   * Parses `x = v`, `x op= v`, `x++`, `++x` or their `--` forms at the cursor,
   * or returns undefined. Compound forms lower to `x = x op (v)`, which is
   * exact here because only the owning function can assign `x`.
   */
  private parseSimpleAssign(): ParsedStmt | undefined {
    const tok = this.cur()
    const next = this.peek(1)
    const prefix =
      (tok.kind === "++" || tok.kind === "--") && next.kind === "ident"
    const target = prefix ? next : tok
    const op = prefix ? tok : next
    if (
      target.kind !== "ident" ||
      !(
        prefix ||
        op.kind === "=" ||
        op.kind === "op=" ||
        ((op.kind === "++" || op.kind === "--") && !op.newlineBefore)
      )
    ) {
      return undefined
    }
    const name = target.value as string
    if (name === "__proto__") {
      this.fail("RESERVED_KEY", '"__proto__" cannot be assigned.', target)
    }
    if (RESERVED.has(name) || NON_BINDABLE.has(name)) {
      this.fail(
        DISALLOWED_EXPR_WORDS.has(name) || NON_BINDABLE.has(name)
          ? "DISALLOWED_SYNTAX"
          : "SYNTAX_ERROR",
        `"${escapeErrorIdent(name)}" cannot be assigned.`,
        target
      )
    }
    this.pos += 2
    if (op.kind === "=") {
      return {
        kind: "assign",
        name,
        value: this.parseAssign(),
        offset: tok.start,
      }
    }
    const left = this.expr<ParsedExpr>(
      { kind: "ident", name, offset: target.start },
      0
    )
    let value: ParsedExpr
    if (op.kind === "op=") {
      const right = this.parseAssign()
      const o = op.value as string
      value = this.expr(
        o === "&&" || o === "||" || o === "??"
          ? { kind: "logical", op: o, left, right, offset: op.start }
          : {
              kind: "binary",
              op: o as BinaryOp,
              left,
              right,
              offset: op.start,
            },
        Math.max(this.d(left), this.d(right))
      )
    } else {
      // Like JS, `++` and `--` convert to a number before adding.
      const number = this.expr<ParsedExpr>(
        { kind: "unary", op: "+", arg: left, offset: op.start },
        1
      )
      const one = this.expr<ParsedExpr>(
        { kind: "lit", value: 1, offset: op.start },
        0
      )
      value = this.expr(
        {
          kind: "binary",
          op: op.kind === "++" ? "+" : "-",
          left: number,
          right: one,
          offset: op.start,
        },
        2
      )
    }
    return { kind: "assign", name, value, offset: tok.start }
  }

  /** Rejects `await` in a loop header, where it would run outside a statement. */
  private headerExpr<T extends ParsedExpr | undefined>(e: T): T {
    if (e?.awaitOffset !== undefined) {
      this.fail(
        "DISALLOWED_SYNTAX",
        "Move await out of the loop header into its own statement.",
        this.at(this.pos - 1)
      )
    }
    return e
  }

  /** Parses `( expr )` at the cursor and returns the inner expression. */
  private parseParenExpr(): ParsedExpr {
    if (this.cur().kind !== "(") {
      this.unexpected()
    }
    const open = this.pos
    const close = this.closeOf(open)
    this.pos += 1
    const value = this.withColonCtx(0, () => this.parseExpression())
    if (this.pos !== close) {
      this.fail("SYNTAX_ERROR", 'Expected ")".')
    }
    this.pos = close + 1
    return value
  }

  private parseIf(): ParsedStmt {
    const tok = this.cur()
    this.pos += 1
    const test = this.parseParenExpr()
    const then = this.parseSubStatement()
    this.count(tok)
    if (this.isWord(this.cur(), "else")) {
      this.pos += 1
      const otherwise = this.parseSubStatement()
      return { kind: "if", test, then, else: otherwise, offset: tok.start }
    }
    return { kind: "if", test, then, offset: tok.start }
  }

  private parseFor(): ParsedStmt {
    const tok = this.cur()
    this.pos += 1
    if (this.isWord(this.cur(), "await")) {
      this.fail("DISALLOWED_SYNTAX", "for await is not supported.", this.cur())
    }
    if (this.cur().kind !== "(") {
      this.unexpected()
    }
    const open = this.pos
    const close = this.closeOf(open)
    this.pos += 1
    if (this.hasHeaderSemicolon(open, close)) {
      return this.parseClassicFor(tok, close)
    }
    const declTok = this.cur()
    if (!this.isWord(declTok, "const") && !this.isWord(declTok, "let")) {
      this.fail(
        "DISALLOWED_SYNTAX",
        "Use for (const x of items) or for (let i = 0; i < n; i++).",
        declTok
      )
    }
    const declKind = declTok.value as "const" | "let"
    this.pos += 1
    const param = this.withColonCtx(0, () => this.parseBindingTarget())
    const kw = this.cur()
    if (this.isWord(kw, "in")) {
      this.fail(
        "DISALLOWED_SYNTAX",
        "for...in is not supported; use for...of with Object.keys().",
        kw
      )
    }
    if (!this.isWord(kw, "of")) {
      this.fail(
        "DISALLOWED_SYNTAX",
        "Use for (const x of items) or for (let i = 0; i < n; i++).",
        kw
      )
    }
    this.pos += 1
    const iterable = this.withColonCtx(0, () => this.parseAssign())
    if (this.pos !== close) {
      this.fail("SYNTAX_ERROR", 'Expected ")".')
    }
    this.pos = close + 1
    const body = this.parseSubStatement()
    this.count(tok)
    return {
      kind: "forOf",
      declKind,
      param,
      iterable,
      body,
      offset: tok.start,
    }
  }

  /** Whether the `for` header between `open` and `close` has a top-level `;`. */
  private hasHeaderSemicolon(open: number, close: number): boolean {
    let depth = 0
    for (let i = open + 1; i < close; i++) {
      const kind = this.at(i).kind
      if (kind === "(" || kind === "[" || kind === "{") {
        depth += 1
      } else if (kind === ")" || kind === "]" || kind === "}") {
        depth -= 1
      } else if (kind === ";" && depth === 0) {
        return true
      }
    }
    return false
  }

  /** Parses `for (init; test; update) body` after the opening parenthesis. */
  private parseClassicFor(tok: Token, close: number): ParsedStmt {
    const init: ParsedStmt[] = []
    const first = this.cur()
    if (this.isWord(first, "const") || this.isWord(first, "let")) {
      this.withColonCtx(0, () =>
        this.parseLexicalDecl(first.value as "const" | "let", init, false)
      )
    } else if (first.kind !== ";") {
      init.push(this.headerStmt())
    }
    for (const d of init) {
      if (d.kind === "decl") {
        this.headerExpr(d.init)
      }
    }
    this.expect(";")
    const test =
      this.cur().kind === ";"
        ? undefined
        : this.headerExpr(this.withColonCtx(0, () => this.parseExpression()))
    this.expect(";")
    const update: ParsedStmt[] = []
    while (this.pos < close) {
      update.push(this.headerStmt())
      if (this.pos === close) {
        break
      }
      this.expect(",")
    }
    if (this.pos !== close) {
      this.fail("SYNTAX_ERROR", 'Expected ")".')
    }
    this.pos = close + 1
    const body = this.parseSubStatement()
    this.count(tok)
    return { kind: "loop", init, test, update, body, offset: tok.start }
  }

  /** An assignment or expression in a `for` header. */
  private headerStmt(): ParsedStmt {
    const tok = this.cur()
    const stmt: ParsedStmt = this.parseSimpleAssign() ?? {
      kind: "expr",
      value: this.withColonCtx(0, () => this.parseAssign()),
      offset: tok.start,
    }
    this.count(tok)
    if (stmt.kind === "assign" || stmt.kind === "expr") {
      this.headerExpr(stmt.value)
    }
    return stmt
  }

  private parseSwitch(): ParsedStmt {
    const tok = this.cur()
    this.pos += 1
    const disc = this.parseParenExpr()
    this.expect("{")
    const cases: ParsedSwitchCase[] = []
    let sawDefault = false
    while (this.cur().kind !== "}") {
      const caseTok = this.cur()
      let test: ParsedExpr | null = null
      if (this.isWord(caseTok, "case")) {
        this.pos += 1
        test = this.withColonCtx(1, () => this.parseExpression())
      } else if (this.isWord(caseTok, "default")) {
        if (sawDefault) {
          this.fail("SYNTAX_ERROR", "Duplicate default clause.", caseTok)
        }
        sawDefault = true
        this.pos += 1
      } else {
        this.unexpected(caseTok)
      }
      this.expect(":")
      const body: ParsedStmt[] = []
      while (
        this.cur().kind !== "}" &&
        !this.isWord(this.cur(), "case") &&
        !this.isWord(this.cur(), "default")
      ) {
        if (this.cur().kind === "eof") {
          this.unexpected()
        }
        this.parseStatementInto(body)
      }
      this.count(caseTok)
      cases.push({ test, body, offset: caseTok.start })
    }
    this.pos += 1
    this.count(tok)
    return { kind: "switch", disc, cases, offset: tok.start }
  }

  private parseReturn(): ParsedStmt {
    const tok = this.cur()
    this.pos += 1
    this.count(tok)
    const next = this.cur()
    if (next.kind === ";") {
      this.pos += 1
      return { kind: "return", offset: tok.start }
    }
    if (next.kind === "}" || next.kind === "eof") {
      return { kind: "return", offset: tok.start }
    }
    if (next.newlineBefore) {
      this.fail(
        "ASI_HAZARD",
        '"return" followed by a line break returns undefined; put the value on the same line.',
        next
      )
    }
    const value = this.parseExpression()
    this.consumeSemi()
    return { kind: "return", value, offset: tok.start }
  }

  // -------------------------------------------------------------------------
  // Expressions
  // -------------------------------------------------------------------------

  private parseExpression(): ParsedExpr {
    const value = this.parseAssign()
    if (this.cur().kind === ",") {
      this.fail(
        "DISALLOWED_SYNTAX",
        "The comma operator is not supported.",
        this.cur()
      )
    }
    return value
  }

  /** AssignmentExpression level: arrows and conditionals (no assignment). */
  protected parseAssign(): ParsedExpr {
    this.enter()
    const tok = this.cur()
    let result: ParsedExpr
    if (tok.kind === "ident" && this.peek(1).kind === "=>") {
      result = this.parseArrowFromIdent()
    } else if (
      tok.kind === "(" &&
      this.at(this.closeOf(this.pos) + 1).kind === "=>"
    ) {
      result = this.parseArrowFromParens()
    } else if (
      tok.kind === "(" &&
      this.colonCtx === 0 &&
      this.at(this.closeOf(this.pos) + 1).kind === ":"
    ) {
      result = this.parseArrowFromParens()
    } else if (tok.kind === "<") {
      this.fail(
        "UNSUPPORTED_TYPE",
        "Generic arrow functions and angle-bracket type assertions are not supported.",
        tok
      )
    } else if (this.isWord(tok, "async") && this.isAsyncArrow()) {
      this.fail(
        "DISALLOWED_SYNTAX",
        "Async arrow functions are not supported.",
        tok
      )
    } else {
      result = this.parseConditional()
    }
    if (this.cur().kind === "=") {
      this.fail(
        "DISALLOWED_SYNTAX",
        result!.kind === "chain" && result!.links.at(-1)!.kind !== "call"
          ? "Properties cannot be assigned; values are immutable. Build a new record: { ...o, a: value }."
          : "Assignment is only supported as a statement (`name = value`).",
        this.cur()
      )
    }
    this.leave()
    return result!
  }

  protected isAsyncArrow(): boolean {
    const next = this.peek(1)
    if (next.newlineBefore) {
      return false
    }
    if (next.kind === "ident") {
      return this.peek(2).kind === "=>"
    }
    if (next.kind === "(") {
      const after = this.at(this.closeOf(this.pos + 1) + 1).kind
      return after === "=>" || (after === ":" && this.colonCtx === 0)
    }
    return false
  }

  private parseArrowBody(params: ParsedParam[], startTok: Token): ParsedExpr {
    const arrow = this.cur()
    if (arrow.newlineBefore) {
      this.fail("SYNTAX_ERROR", 'Line break before "=>" is not allowed.', arrow)
    }
    this.pos += 1
    if (this.cur().kind === "{") {
      const body = this.parseBlockBody()
      return this.expr(
        { kind: "arrow", params, body, offset: startTok.start },
        0
      )
    }
    const body = this.parseAssign()
    return this.expr(
      { kind: "arrow", params, body, offset: startTok.start },
      this.d(body)
    )
  }

  private parseArrowFromIdent(): ParsedExpr {
    const tok = this.cur()
    const name = this.checkBindingName(tok)
    this.pos += 1
    this.count(tok)
    return this.parseArrowBody([{ kind: "id", name, offset: tok.start }], tok)
  }

  private parseArrowFromParens(): ParsedExpr {
    const tok = this.cur()
    const open = this.pos
    const close = this.closeOf(open)
    const params = this.parseParamList(open, close)
    this.pos = close + 1
    if (this.cur().kind === ":") {
      this.pos += 1
      const start = this.pos
      this.skipReturnType()
      // A function type here would hide which `=>` starts the body.
      for (let i = start; i < this.pos; i++) {
        if (this.at(i).kind === "=>") {
          this.fail(
            "UNSUPPORTED_TYPE",
            "An arrow return type cannot contain a function type; name it with a type alias.",
            this.at(start)
          )
        }
      }
      if (this.cur().kind !== "=>") {
        this.unexpected()
      }
    }
    return this.parseArrowBody(params, tok)
  }

  private parseConditional(): ParsedExpr {
    const test = this.parseBinary()
    const q = this.cur()
    if (q.kind !== "?") {
      return test
    }
    this.pos += 1
    const then = this.withColonCtx(1, () => this.parseAssign())
    this.expect(":")
    const otherwise = this.parseAssign()
    return this.expr(
      { kind: "cond", test, then, else: otherwise, offset: q.start },
      Math.max(this.d(test), this.d(then), this.d(otherwise))
    )
  }

  private binaryInfo(tok: Token): BinaryInfo | null {
    switch (tok.kind) {
      case "??":
        return { op: "??", prec: PREC_COALESCE, logical: true }
      case "||":
        return { op: "||", prec: PREC_OR, logical: true }
      case "&&":
        return { op: "&&", prec: PREC_AND, logical: true }
      case "===":
      case "!==":
      case "==":
      case "!=":
        return { op: tok.kind, prec: PREC_EQUALITY, logical: false }
      case "<": {
        const prev = this.at(this.pos - 1)
        if (
          !tok.newlineBefore &&
          prev.end === tok.start &&
          !this.jsx &&
          this.looksLikeTypeArgs()
        ) {
          this.fail(
            "UNSUPPORTED_TYPE",
            "Explicit type arguments on calls are not supported; annotate the result instead.",
            tok
          )
        }
        return { op: "<", prec: PREC_RELATIONAL, logical: false }
      }
      case ">": {
        const next = this.peek(1)
        if (
          (next.kind === ">" || next.kind === ">=") &&
          next.start === tok.end
        ) {
          this.fail(
            "DISALLOWED_SYNTAX",
            "Bitwise shift operators are not supported.",
            tok
          )
        }
        return { op: ">", prec: PREC_RELATIONAL, logical: false }
      }
      case "<=":
      case ">=":
        return { op: tok.kind, prec: PREC_RELATIONAL, logical: false }
      case "+":
      case "-":
        return { op: tok.kind, prec: PREC_ADDITIVE, logical: false }
      case "*":
      case "/":
      case "%":
        return { op: tok.kind, prec: PREC_MULTIPLICATIVE, logical: false }
      case "**":
        return { op: "**", prec: PREC_EXPONENT, logical: false }
      case "op=":
        return this.fail(
          "DISALLOWED_SYNTAX",
          `"${tok.value}=" works only as a statement on a local variable, as in "x ${tok.value}= 1;".`,
          tok
        )
      case "&":
      case "|":
        return this.fail(
          "DISALLOWED_SYNTAX",
          "Bitwise operators are not supported.",
          tok
        )
      case "ident":
        if (tok.value === "in" || tok.value === "instanceof") {
          this.fail(
            "DISALLOWED_SYNTAX",
            tok.value === "in"
              ? 'The "in" operator is not supported; use Object.hasOwn(o, key).'
              : 'The "instanceof" operator is not supported; use typeof or Array.isArray().',
            tok
          )
        }
        return null
      default:
        return null
    }
  }

  /** Iterative precedence climbing (shunting-yard) producing left-deep trees. */
  private parseBinary(): ParsedExpr {
    const operands: ParsedExpr[] = [this.parseUnary()]
    const ops: PendingOp[] = []
    let sawCoalesce = false
    let sawAndOr = false
    const reduce = (minPrec: number): void => {
      while (ops.length > 0 && ops[ops.length - 1]!.prec >= minPrec) {
        const op = ops.pop()!
        const right = operands.pop()!
        const left = operands.pop()!
        const depth = Math.max(this.d(left), this.d(right))
        const node: ParsedExpr = op.logical
          ? {
              kind: "logical",
              op: op.op as LogicalOp,
              left,
              right,
              offset: op.offset,
            }
          : {
              kind: "binary",
              op: op.op as BinaryOp,
              left,
              right,
              offset: op.offset,
            }
        operands.push(this.expr(node, depth))
      }
    }
    for (;;) {
      const tok = this.cur()
      if (
        (this.isWord(tok, "as") || this.isWord(tok, "satisfies")) &&
        !tok.newlineBefore
      ) {
        reduce(PREC_RELATIONAL)
        this.pos += 1
        if (tok.value === "as" && this.isWord(this.cur(), "const")) {
          this.pos += 1
        } else {
          this.skipType()
        }
        continue
      }
      const info = this.binaryInfo(tok)
      if (info === null) {
        break
      }
      if (info.op === "??") {
        sawCoalesce = true
      } else if (info.op === "||" || info.op === "&&") {
        sawAndOr = true
      }
      if (sawCoalesce && sawAndOr) {
        this.fail(
          "SYNTAX_ERROR",
          'Cannot mix "??" with "||" or "&&" without parentheses.',
          tok
        )
      }
      // `**` is right-associative, so an earlier `**` stays on the stack.
      reduce(info.op === "**" ? info.prec + 1 : info.prec)
      ops.push({ ...info, offset: tok.start })
      this.pos += 1
      operands.push(this.parseUnary())
    }
    reduce(0)
    return operands[0]!
  }

  private parseUnary(): ParsedExpr {
    const prefix: { op: UnaryOp; offset: number }[] = []
    for (;;) {
      const tok = this.cur()
      if (tok.kind === "!" || tok.kind === "-" || tok.kind === "+") {
        prefix.push({ op: tok.kind, offset: tok.start })
        this.pos += 1
        continue
      }
      if (this.isWord(tok, "typeof")) {
        prefix.push({ op: "typeof", offset: tok.start })
        this.pos += 1
        continue
      }
      if (tok.kind === "++" || tok.kind === "--") {
        this.fail(
          "DISALLOWED_SYNTAX",
          `"${tok.kind}" works only as a statement, as in "${tok.kind}i;".`,
          tok
        )
      }
      if (this.isWord(tok, "void") || this.isWord(tok, "delete")) {
        this.fail(
          "DISALLOWED_SYNTAX",
          KEYWORD_REPAIRS.get(tok.value as string) ??
            `"${tok.value}" is not supported.`,
          tok
        )
      }
      break
    }
    let value = this.parseUnaryOperand()
    if (prefix.length > 0 && this.cur().kind === "**") {
      this.fail(
        "SYNTAX_ERROR",
        "Wrap a unary expression before ** in parentheses, as in (-x) ** 2.",
        this.cur()
      )
    }
    for (let i = prefix.length - 1; i >= 0; i--) {
      const p = prefix[i]!
      value = this.expr(
        { kind: "unary", op: p.op, arg: value, offset: p.offset },
        this.d(value)
      )
    }
    return value
  }

  /** Parses the operand after any prefix operators. */
  protected parseUnaryOperand(): ParsedExpr {
    const tok = this.cur()
    if (this.isWord(tok, "await")) {
      this.fail("DISALLOWED_SYNTAX", '"await" is not supported.', tok)
    }
    return this.parsePostfix()
  }

  private parsePostfix(): ParsedExpr {
    const value = this.parseChain()
    const tok = this.cur()
    if ((tok.kind === "++" || tok.kind === "--") && !tok.newlineBefore) {
      this.fail(
        "DISALLOWED_SYNTAX",
        `"${tok.kind}" works only as a statement, as in "i${tok.kind};".`,
        tok
      )
    }
    return value
  }

  private parseArgs(): ParsedExpr[] {
    const open = this.pos
    const close = this.closeOf(open)
    this.pos += 1
    return this.withColonCtx(0, () => {
      const args: ParsedExpr[] = []
      while (this.pos < close) {
        const tok = this.cur()
        if (tok.kind === "...") {
          this.pos += 1
          const arg = this.parseAssign()
          args.push(
            this.expr({ kind: "spread", arg, offset: tok.start }, this.d(arg))
          )
        } else {
          args.push(this.parseAssign())
        }
        if (this.pos === close) {
          break
        }
        this.expect(",")
      }
      if (this.pos !== close) {
        this.fail("SYNTAX_ERROR", 'Expected ")".')
      }
      this.pos = close + 1
      return args
    })
  }

  private memberName(): string {
    const tok = this.cur()
    const name = this.propertyName()
    if (RESERVED_MEMBERS.has(name)) {
      this.fail("RESERVED_KEY", `Access to "${name}" is not allowed.`, tok)
    }
    return name
  }

  /** Parses a primary expression followed by a flat member/index/call chain. */
  private parseChain(): ParsedExpr {
    const startTok = this.cur()
    const base = this.parsePrimary()
    const links: ParsedChainLink[] = []
    let depth = this.d(base)
    for (;;) {
      const tok = this.cur()
      if (
        this.jsx &&
        tok.kind === "<" &&
        !tok.newlineBefore &&
        this.at(this.pos - 1).end === tok.start &&
        this.looksLikeTypeArgs()
      ) {
        this.skipTypeParams()
        continue
      }
      if (tok.kind === ".") {
        this.pos += 1
        const prop = this.memberName()
        this.count(tok)
        links.push({ kind: "member", prop, optional: false, offset: tok.start })
        continue
      }
      if (tok.kind === "?.") {
        this.pos += 1
        const next = this.cur()
        if (next.kind === "(") {
          const args = this.parseArgs()
          for (const a of args) {
            depth = Math.max(depth, this.d(a))
          }
          this.count(tok)
          links.push({ kind: "call", args, optional: true, offset: tok.start })
        } else if (next.kind === "[") {
          this.pos += 1
          const key = this.withColonCtx(0, () => this.parseExpression())
          this.expect("]")
          depth = Math.max(depth, this.d(key))
          this.count(tok)
          links.push({ kind: "index", key, optional: true, offset: tok.start })
        } else {
          const prop = this.memberName()
          this.count(tok)
          links.push({
            kind: "member",
            prop,
            optional: true,
            offset: tok.start,
          })
        }
        continue
      }
      if (tok.kind === "[" || tok.kind === "(") {
        if (tok.newlineBefore) {
          this.fail(
            "ASI_HAZARD",
            `A line starting with "${tok.kind}" continues the previous expression; add a semicolon or join the lines.`,
            tok
          )
        }
        if (tok.kind === "[") {
          this.pos += 1
          const key = this.withColonCtx(0, () => this.parseExpression())
          this.expect("]")
          depth = Math.max(depth, this.d(key))
          this.count(tok)
          links.push({ kind: "index", key, optional: false, offset: tok.start })
        } else {
          const args = this.parseArgs()
          for (const a of args) {
            depth = Math.max(depth, this.d(a))
          }
          this.count(tok)
          links.push({ kind: "call", args, optional: false, offset: tok.start })
        }
        continue
      }
      if (tok.kind === "tplNoSub" || tok.kind === "tplHead") {
        if (tok.newlineBefore) {
          this.fail(
            "ASI_HAZARD",
            "A line starting with a template literal continues the previous expression; add a semicolon.",
            tok
          )
        }
        this.fail(
          "DISALLOWED_SYNTAX",
          "Tagged templates are not supported.",
          tok
        )
      }
      if (tok.kind === "!" && !tok.newlineBefore) {
        // TypeScript non-null assertion: erased.
        this.pos += 1
        continue
      }
      break
    }
    if (links.length === 0) {
      return base
    }
    return this.expr(
      { kind: "chain", base, links, offset: startTok.start },
      depth
    )
  }

  private parsePrimary(): ParsedExpr {
    const tok = this.cur()
    switch (tok.kind) {
      case "num":
      case "str":
        this.pos += 1
        return this.expr(
          {
            kind: "lit",
            value: tok.value as string | number,
            offset: tok.start,
          },
          0
        )
      case "tplNoSub":
      case "tplHead":
        return this.parseTemplate()
      case "(": {
        const close = this.closeOf(this.pos)
        if (this.at(close + 1).kind === "=>") {
          this.fail(
            "SYNTAX_ERROR",
            "Arrow functions must be wrapped in parentheses here.",
            tok
          )
        }
        if (close === this.pos + 1) {
          this.fail("SYNTAX_ERROR", 'Unexpected ")".', this.at(close))
        }
        return this.parseParenExpr()
      }
      case "[":
        return this.parseArrayLiteral()
      case "{":
        return this.parseObjectLiteral()
      case "jsxOpen":
        if (this.jsx) {
          return this.parseJsxElement()
        }
        return this.unexpected(tok)
      case "<":
        return this.fail(
          "UNSUPPORTED_TYPE",
          "Angle-bracket type assertions and generic arrows are not supported.",
          tok
        )
      case "ident":
        return this.parseIdentExpr(tok)
      default:
        return this.unexpected(tok)
    }
  }

  private jsxName(): Token[] {
    const parts = [this.expect("jsxName")]
    while (this.cur().kind === ".") {
      this.pos += 1
      parts.push(this.expect("jsxName"))
    }
    return parts
  }

  private jsxProp(tok: Token, key: string, value: ParsedExpr): ParsedObjProp {
    this.count(tok)
    return { kind: "prop", key, computed: false, value, offset: tok.start }
  }

  private jsxObject(
    tok: Token,
    props: ParsedObjProp[],
    jsx?: boolean
  ): ParsedExpr {
    let depth = 0
    for (const prop of props) {
      depth = Math.max(
        depth,
        this.d(prop.kind === "spread" ? prop.arg : prop.value)
      )
    }
    return this.expr({ kind: "object", props, offset: tok.start, jsx }, depth)
  }

  private jsxLiteral(tok: Token, value: string | boolean | null): ParsedExpr {
    return this.expr({ kind: "lit", value, offset: tok.start }, 0)
  }

  private jsxChild(child: ParsedExpr): ParsedExpr {
    if (child.kind === "lit") {
      return child.value === undefined ? { ...child, value: null } : child
    }
    return this.expr(
      { kind: "jsxChild", value: child, offset: child.offset },
      this.d(child)
    )
  }

  private jsxArray(tok: Token, children: ParsedExpr[]): ParsedExpr {
    let depth = 0
    const elems: ParsedArrElem[] = children.map((value) => {
      this.count(tok)
      depth = Math.max(depth, this.d(value))
      return { kind: "elem", value, offset: value.offset }
    })
    return this.expr({ kind: "array", elems, offset: tok.start }, depth)
  }

  private jsxContainer(
    record?: RecordLiteral,
    key?: string
  ): ParsedExpr | undefined {
    const open = this.expect("{")
    if (this.cur().kind === "}") {
      const close = this.cur()
      if (!this.src.slice(open.end, close.start).trim()) {
        this.unexpected(close)
      }
      this.pos += 1
      return undefined
    }
    const first = this.pos
    const value = this.withColonCtx(0, () => this.parseExpression())
    const close = this.expect("}")
    if (record) {
      const count = this.pos - first - 1
      if (
        count === 1 &&
        value.kind === "lit" &&
        value.value !== undefined &&
        (typeof value.value !== "number" || Number.isFinite(value.value))
      ) {
        record(value.value, open.start, close.end, key)
      } else if (
        count === 2 &&
        value.kind === "unary" &&
        value.op === "-" &&
        value.arg.kind === "lit" &&
        typeof value.arg.value === "number" &&
        Number.isFinite(value.arg.value)
      ) {
        record(-value.arg.value, open.start, close.end, key)
      }
    }
    return value
  }

  private jsxAttributes(observer?: ElementObserver): ParsedObjProp[] {
    const props: ParsedObjProp[] = []
    while (this.cur().kind !== "jsxTagEnd" && this.cur().kind !== "jsxEnd") {
      const tok = this.cur()
      if (tok.kind === "{") {
        this.pos += 1
        if (this.cur().kind === "}") {
          const close = this.cur()
          if (!this.src.slice(tok.end, close.start).trim()) {
            this.unexpected(close)
          }
          this.pos += 1
          continue
        }
        this.expect("...")
        const arg = this.withColonCtx(0, () => this.parseAssign())
        this.expect("}")
        this.count(tok)
        observer?.attribute(undefined, tok.start, this.toks[this.pos - 1]!.end)
        props.push({ kind: "spread", arg, offset: tok.start })
        continue
      }
      this.expect("jsxName")
      const key = tok.value as string
      if (key === "__proto__") {
        this.fail("RESERVED_KEY", '"__proto__" cannot be used as a key.', tok)
      }
      let value: ParsedExpr
      if (this.cur().kind !== "=") {
        value = this.jsxLiteral(tok, true)
      } else {
        this.pos += 1
        const next = this.cur()
        if (next.kind === "str") {
          this.pos += 1
          value = this.jsxLiteral(next, next.value as string)
          observer?.literal(next.value as string, next.start, next.end, key)
        } else if (next.kind === "jsxOpen") {
          value = this.parseJsxElement()
        } else if (next.kind === "{") {
          const expr = this.jsxContainer(observer?.literal, key)
          if (expr === undefined) {
            this.fail("SYNTAX_ERROR", "A JSX attribute requires a value.", next)
          }
          value = expr
        } else {
          this.unexpected(next)
        }
      }
      observer?.attribute(key, tok.start, this.toks[this.pos - 1]!.end)
      props.push(this.jsxProp(tok, key, value))
    }
    return props
  }

  private jsxChildren(
    open: Token,
    name: string | null,
    record?: RecordLiteral
  ): ParsedExpr[] {
    this.expect("jsxTagEnd")
    const children: ParsedExpr[] = []
    while (this.cur().kind !== "jsxClose") {
      const tok = this.cur()
      if (tok.kind === "jsxText") {
        this.pos += 1
        children.push(this.jsxLiteral(tok, tok.value as string))
        record?.(tok.value as string, tok.start, tok.end)
      } else if (tok.kind === "{") {
        const value = this.jsxContainer(record)
        if (value !== undefined) {
          children.push(this.jsxChild(value))
        }
      } else if (tok.kind === "jsxOpen") {
        children.push(this.jsxChild(this.parseJsxElement(record, true)))
      } else {
        this.fail("SYNTAX_ERROR", "Unclosed JSX element.", open)
      }
    }
    const close = this.expect("jsxClose")
    const closingName =
      this.cur().kind === "jsxEnd"
        ? null
        : this.jsxName()
            .map((part) => part.value)
            .join(".")
    if (closingName !== name) {
      const expected = name === null ? "</>" : `</${escapeErrorIdent(name)}>`
      this.fail("SYNTAX_ERROR", `Expected closing tag "${expected}".`, close)
    }
    this.expect("jsxEnd")
    return children
  }

  // A fragment's literals belong to the element it is written in as a child.
  private parseJsxElement(
    parent?: RecordLiteral,
    directChild = false
  ): ParsedExpr {
    this.enter()
    try {
      const openToken = this.pos
      const open = this.expect("jsxOpen")
      const fragment = this.cur().kind === "jsxTagEnd"
      const parts = fragment ? [] : this.jsxName()
      const name = fragment ? null : parts.map((part) => part.value).join(".")
      const observer =
        name === null
          ? undefined
          : this.collectElement?.(name, openToken, this.pos - 1, directChild)
      const record = fragment ? parent : observer?.literal
      const props = fragment ? [] : this.jsxAttributes(observer)
      let children: ParsedExpr[] = []
      if (this.cur().kind === "jsxEnd") {
        this.pos += 1
      } else {
        children = this.jsxChildren(open, name, record)
      }

      observer?.close(this.pos - 1)

      const root = parts[0]
      if (root !== undefined && /^[A-Z]/.test(String(root.value))) {
        if (parts.some((part) => String(part.value).includes("-"))) {
          this.fail("SYNTAX_ERROR", "Invalid JSX component name.", root)
        }
        if (children.length > 0) {
          const value =
            children.length === 1 ? children[0]! : this.jsxArray(open, children)
          props.push(this.jsxProp(open, "children", value))
        }
        const obj = this.jsxObject(open, props)
        const base = this.expr(
          {
            kind: "ident",
            name: this.referenceName(root),
            offset: root.start,
            jsxTag: name!,
          },
          0
        )
        const links: ParsedChainLink[] = []
        for (const part of parts.slice(1)) {
          const prop = part.value as string
          if (RESERVED_MEMBERS.has(prop)) {
            this.fail(
              "RESERVED_KEY",
              `Access to "${prop}" is not allowed.`,
              part
            )
          }
          this.count(part)
          links.push({
            kind: "member",
            prop,
            optional: false,
            offset: part.start,
          })
        }
        this.count(open)
        links.push({
          kind: "call",
          args: [obj],
          optional: false,
          offset: open.start,
        })
        return this.expr(
          { kind: "chain", base, links, offset: open.start },
          this.d(obj)
        )
      }
      if (
        root !== undefined &&
        (!/^[a-z]/.test(String(root.value)) || parts.length > 1)
      ) {
        this.fail("SYNTAX_ERROR", "Invalid JSX intrinsic name.", root)
      }
      return this.jsxObject(
        open,
        [
          this.jsxProp(open, "type", this.jsxLiteral(open, name)),
          this.jsxProp(open, "props", this.jsxObject(open, props)),
          this.jsxProp(open, "children", this.jsxArray(open, children)),
        ],
        root !== undefined
      )
    } finally {
      this.leave()
    }
  }

  private literalForName(name: string, offset: number): ParsedExpr | null {
    switch (name) {
      case "true":
        return this.expr({ kind: "lit", value: true, offset }, 0)
      case "false":
        return this.expr({ kind: "lit", value: false, offset }, 0)
      case "null":
        return this.expr({ kind: "lit", value: null, offset }, 0)
      case "undefined":
        return this.expr({ kind: "lit", value: undefined, offset }, 0)
      case "NaN":
        return this.expr({ kind: "lit", value: Number.NaN, offset }, 0)
      case "Infinity":
        return this.expr(
          { kind: "lit", value: Number.POSITIVE_INFINITY, offset },
          0
        )
      default:
        return null
    }
  }

  /** Validates an identifier used as a value reference. */
  private referenceName(tok: Token): string {
    const name = tok.value as string
    if (name === "__proto__") {
      this.fail("RESERVED_KEY", '"__proto__" is not allowed.', tok)
    }
    if (DISALLOWED_EXPR_WORDS.has(name)) {
      this.fail(
        "DISALLOWED_SYNTAX",
        KEYWORD_REPAIRS.get(name) ?? `"${name}" is not supported.`,
        tok
      )
    }
    if (RESERVED.has(name)) {
      this.fail("SYNTAX_ERROR", `Unexpected keyword "${name}".`, tok)
    }
    return name
  }

  private parseIdentExpr(tok: Token): ParsedExpr {
    const name = tok.value as string
    const lit = this.literalForName(name, tok.start)
    if (lit !== null) {
      this.pos += 1
      return lit
    }
    if (this.peek(1).kind === "=>") {
      this.fail(
        "SYNTAX_ERROR",
        "Arrow functions must be wrapped in parentheses here.",
        tok
      )
    }
    if (name === "import") {
      this.importExpression(tok)
    }
    this.referenceName(tok)
    this.pos += 1
    return this.expr({ kind: "ident", name, offset: tok.start }, 0)
  }

  /** At `import`, refuses `import(...)` and `import.meta` with a repair. */
  private importExpression(tok: Token): void {
    const next = this.peek(1)
    if (next.kind === "(") {
      this.fail("DISALLOWED_SYNTAX", DYNAMIC_IMPORT, tok)
    }
    if (next.kind === ".") {
      this.fail("DISALLOWED_SYNTAX", IMPORT_META, tok)
    }
  }

  private parseTemplate(): ParsedExpr {
    const tok = this.cur()
    this.pos += 1
    if (tok.kind === "tplNoSub") {
      return this.expr(
        {
          kind: "template",
          quasis: [tok.value as string],
          exprs: [],
          offset: tok.start,
        },
        0
      )
    }
    const quasis: string[] = [tok.value as string]
    const exprs: ParsedExpr[] = []
    let depth = 0
    for (;;) {
      const e = this.withColonCtx(0, () => this.parseExpression())
      depth = Math.max(depth, this.d(e))
      exprs.push(e)
      const part = this.cur()
      if (part.kind === "tplMid") {
        quasis.push(part.value as string)
        this.pos += 1
        continue
      }
      if (part.kind === "tplTail") {
        quasis.push(part.value as string)
        this.pos += 1
        break
      }
      this.unexpected(part)
    }
    return this.expr(
      { kind: "template", quasis, exprs, offset: tok.start },
      depth
    )
  }

  private parseArrayLiteral(): ParsedExpr {
    const open = this.expect("[")
    return this.withColonCtx(0, () => {
      const elems: ParsedArrElem[] = []
      let depth = 0
      while (this.cur().kind !== "]") {
        const tok = this.cur()
        if (tok.kind === ",") {
          this.fail("DISALLOWED_SYNTAX", "Array holes are not supported.", tok)
        }
        if (tok.kind === "...") {
          this.pos += 1
          const arg = this.parseAssign()
          depth = Math.max(depth, this.d(arg))
          this.count(tok)
          elems.push({ kind: "spread", arg, offset: tok.start })
        } else {
          const value = this.parseAssign()
          depth = Math.max(depth, this.d(value))
          this.count(tok)
          elems.push({ kind: "elem", value, offset: tok.start })
        }
        if (this.cur().kind !== ",") {
          break
        }
        this.pos += 1
      }
      this.expect("]")
      return this.expr({ kind: "array", elems, offset: open.start }, depth)
    })
  }

  private parseObjectLiteral(): ParsedExpr {
    const open = this.expect("{")
    return this.withColonCtx(0, () => {
      const props: ParsedObjProp[] = []
      let depth = 0
      while (this.cur().kind !== "}") {
        const tok = this.cur()
        if (tok.kind === "...") {
          this.pos += 1
          const arg = this.parseAssign()
          depth = Math.max(depth, this.d(arg))
          this.count(tok)
          props.push({ kind: "spread", arg, offset: tok.start })
        } else {
          props.push(this.parseObjectProp(tok))
          const last = props[props.length - 1]!
          if (last.kind === "prop") {
            depth = Math.max(
              depth,
              this.d(last.value),
              typeof last.key === "string" ? 0 : this.d(last.key)
            )
          }
        }
        if (this.cur().kind !== ",") {
          break
        }
        this.pos += 1
      }
      this.expect("}")
      return this.expr({ kind: "object", props, offset: open.start }, depth)
    })
  }

  private parseObjectProp(tok: Token): ParsedObjProp {
    if (tok.kind === "*") {
      this.fail(
        "DISALLOWED_SYNTAX",
        "Generator methods are not supported.",
        tok
      )
    }
    if (
      tok.kind === "ident" &&
      (tok.value === "get" || tok.value === "set" || tok.value === "async")
    ) {
      const next = this.peek(1)
      if (
        next.kind === "ident" ||
        next.kind === "str" ||
        next.kind === "num" ||
        next.kind === "[" ||
        next.kind === "*"
      ) {
        this.fail(
          "DISALLOWED_SYNTAX",
          tok.value === "async"
            ? "Async methods are not supported."
            : "Getters and setters are not supported.",
          tok
        )
      }
    }
    let key: string | ParsedExpr
    let computed = false
    if (tok.kind === "[") {
      this.pos += 1
      key = this.parseAssign()
      this.expect("]")
      computed = true
    } else if (tok.kind === "ident") {
      key = tok.value as string
      this.pos += 1
    } else if (tok.kind === "str") {
      key = tok.value as string
      this.pos += 1
    } else if (tok.kind === "num") {
      key = String(tok.value)
      this.pos += 1
    } else {
      this.unexpected(tok)
    }
    if (key === "__proto__") {
      this.fail("RESERVED_KEY", '"__proto__" cannot be used as a key.', tok)
    }
    const next = this.cur()
    if (next.kind === "(" || next.kind === "<") {
      this.fail(
        "DISALLOWED_SYNTAX",
        "Object methods are not supported; use `key: (...) => ...`.",
        tok
      )
    }
    this.count(tok)
    if (next.kind === ":") {
      this.pos += 1
      const value = this.parseAssign()
      return { kind: "prop", key, computed, value, offset: tok.start }
    }
    if (
      tok.kind === "ident" &&
      !computed &&
      (next.kind === "," || next.kind === "}")
    ) {
      const name = tok.value as string
      const value = LITERAL_NAMES.has(name)
        ? this.literalForName(name, tok.start)!
        : this.expr(
            { kind: "ident", name: this.referenceName(tok), offset: tok.start },
            0
          )
      return { kind: "prop", key, computed: false, value, offset: tok.start }
    }
    return this.unexpected(next)
  }
}

/** Parses scanned ts0 tokens into a `ParsedModule`, erasing TS types. */
function parse(
  source: string,
  scanned: ScanResult,
  limits: ResolvedLimits,
  jsx = false,
  collectElement?: CollectElement
): ParsedModule {
  return new Parser(source, scanned, limits, jsx, collectElement).parseModule()
}

/**
 * Parses top-level items while recording the furthest token it examined. An
 * error raised after examining a token that is not firm may change with more
 * text, so it is deferred; any other error propagates.
 */
class PrefixParser extends Parser {
  private examined = 0

  constructor(
    source: string,
    scanned: ScanResult,
    limits: ResolvedLimits,
    jsx: boolean,
    private readonly firm: number
  ) {
    super(source, scanned, limits, jsx)
  }

  private note(index: number): void {
    if (index > this.examined) {
      this.examined = index
    }
  }

  protected override cur(): Token {
    this.note(this.pos)
    return super.cur()
  }

  protected override peek(k: number): Token {
    this.note(this.pos + k)
    return super.peek(k)
  }

  protected override at(index: number): Token {
    this.note(index)
    return super.at(index)
  }

  // An unmatched bracket is still open at the end of the source.
  protected override closeOf(index: number): number {
    let close: number
    try {
      close = super.closeOf(index)
    } catch (error) {
      this.note(Infinity)
      throw error
    }
    this.note(close)
    return close
  }

  /** End offset of the last top-level item decided by firm tokens alone. */
  parsePrefix(): number {
    let length = 0
    try {
      while (this.cur().kind !== "eof") {
        this.parseTopLevel()
        if (this.examined >= this.firm) {
          break
        }
        length = this.at(this.pos - 1).end
      }
    } catch (error) {
      if (!(error instanceof Ts0Error) || this.examined < this.firm) {
        throw error
      }
    }
    return length
  }
}

/**
 * Returns the end of the last top-level item whose parse no appended text can
 * change. `firm` counts the leading tokens that appended text cannot change.
 */
function parsePrefix(
  source: string,
  scanned: ScanResult,
  limits: ResolvedLimits,
  jsx: boolean,
  firm: number
): number {
  return new PrefixParser(source, scanned, limits, jsx, firm).parsePrefix()
}

export { parse, parsePrefix, Parser }
