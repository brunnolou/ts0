import type { DiagnosticSource, ImportRef, JsxSite } from "./errors.js"

/** Token kinds produced by the ts0 lexical scanner. */
type TokenKind =
  | "ident"
  | "num"
  | "str"
  | "tplNoSub"
  | "tplHead"
  | "tplMid"
  | "tplTail"
  | "jsxOpen"
  | "jsxClose"
  | "jsxTagEnd"
  | "jsxEnd"
  | "jsxName"
  | "jsxText"
  | "{"
  | "}"
  | "("
  | ")"
  | "["
  | "]"
  | "."
  | "..."
  | "?."
  | ","
  | ";"
  | ":"
  | "?"
  | "=>"
  | "="
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "!"
  | "==="
  | "!=="
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="
  | "&&"
  | "||"
  | "??"
  | "&"
  | "|"
  | "++"
  | "--"
  | "**"
  /** Compound assignment; `value` is the operator before `=`, such as "+". */
  | "op="
  | "eof"

/** Lexical token carrying offsets and whether a line terminator preceded it. */
type Token = {
  readonly kind: TokenKind
  readonly start: number
  readonly end: number
  readonly newlineBefore: boolean
  readonly value?: string | number
  /** A less-than operator immediately after a TSX type assertion. */
  readonly comparison?: boolean
}

/** Result of scanning ts0 source code, including O(1) paren match table. */
type ScanResult = {
  readonly tokens: readonly Token[]
  /** Maps an open-paren token index to its matching close-paren index, or `-1`. */
  readonly matchParen: Int32Array
}

/** Supported unary operators. */
type UnaryOp = "!" | "-" | "+" | "typeof"

/** Supported binary operators. */
type BinaryOp =
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "**"
  | "==="
  | "!=="
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="

/** Supported short-circuit logical operators. */
type LogicalOp = "&&" | "||" | "??"

// ---------------------------------------------------------------------------
// Parsed AST (produced by parse.ts, consumed by bind.ts)
// ---------------------------------------------------------------------------

/** Property pattern entry in an object destructuring pattern. */
type ParsedParamProp = {
  readonly key: string | ParsedExpr
  readonly computed: boolean
  readonly param: ParsedParam
  readonly offset: number
}

/** Binding / destructuring pattern in parsed AST. `optional` marks `p?: T`. */
type ParsedParam = { readonly optional?: true } & (
  | {
      readonly kind: "id"
      readonly name: string
      readonly default?: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "obj"
      readonly props: readonly ParsedParamProp[]
      readonly rest?: { readonly name: string; readonly offset: number }
      readonly default?: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "arr"
      readonly elems: readonly (ParsedParam | null)[]
      readonly rest?: { readonly name: string; readonly offset: number }
      readonly default?: ParsedExpr
      readonly offset: number
    }
)

/** Single link in a member/index/call chain (optional or non-optional). */
type ParsedChainLink =
  | {
      readonly kind: "member"
      readonly prop: string
      readonly optional: boolean
      readonly offset: number
    }
  | {
      readonly kind: "index"
      readonly key: ParsedExpr
      readonly optional: boolean
      readonly offset: number
    }
  | {
      readonly kind: "call"
      readonly args: readonly ParsedExpr[]
      readonly optional: boolean
      readonly offset: number
    }

/** Array literal element in parsed AST. */
type ParsedArrElem =
  | {
      readonly kind: "elem"
      readonly value: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "spread"
      readonly arg: ParsedExpr
      readonly offset: number
    }

/** Object literal entry in parsed AST. */
type ParsedObjProp =
  | {
      readonly kind: "prop"
      readonly key: string | ParsedExpr
      readonly computed: boolean
      readonly value: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "spread"
      readonly arg: ParsedExpr
      readonly offset: number
    }

/** Parsed ts0 expression node. */
type ParsedExpr = { readonly awaitOffset?: number } & (
  | {
      readonly kind: "lit"
      readonly value: string | number | boolean | null | undefined
      readonly offset: number
    }
  | {
      readonly kind: "ident"
      readonly name: string
      readonly offset: number
      readonly jsxTag?: string
    }
  | {
      readonly kind: "array"
      readonly elems: readonly ParsedArrElem[]
      readonly offset: number
    }
  | {
      readonly kind: "object"
      readonly props: readonly ParsedObjProp[]
      readonly offset: number
      /** Lowered from an intrinsic JSX element. */
      readonly jsx?: boolean
    }
  | {
      readonly kind: "unary"
      readonly op: UnaryOp
      readonly arg: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "jsxChild"
      readonly value: ParsedExpr
      readonly offset: number
    }
  | {
      /** A spread argument in a call. */
      readonly kind: "spread"
      readonly arg: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "binary"
      readonly op: BinaryOp
      readonly left: ParsedExpr
      readonly right: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "logical"
      readonly op: LogicalOp
      readonly left: ParsedExpr
      readonly right: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "cond"
      readonly test: ParsedExpr
      readonly then: ParsedExpr
      readonly else: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "template"
      readonly quasis: readonly string[]
      readonly exprs: readonly ParsedExpr[]
      readonly offset: number
    }
  | {
      readonly kind: "arrow"
      readonly params: readonly ParsedParam[]
      readonly body: readonly ParsedStmt[] | ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "chain"
      readonly base: ParsedExpr
      readonly links: readonly ParsedChainLink[]
      readonly offset: number
    }
)

/** Switch case clause in parsed AST. */
type ParsedSwitchCase = {
  readonly test: ParsedExpr | null
  readonly body: readonly ParsedStmt[]
  readonly offset: number
}

/** Parsed ts0 statement node. */
type ParsedStmt =
  | {
      readonly kind: "decl"
      readonly declKind: "const" | "let"
      readonly param: ParsedParam
      readonly init?: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "assign"
      readonly name: string
      readonly value: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "if"
      readonly test: ParsedExpr
      readonly then: readonly ParsedStmt[]
      readonly else?: readonly ParsedStmt[]
      readonly offset: number
    }
  | {
      readonly kind: "switch"
      readonly disc: ParsedExpr
      readonly cases: readonly ParsedSwitchCase[]
      readonly offset: number
    }
  | {
      readonly kind: "forOf"
      readonly declKind: "const" | "let"
      readonly param: ParsedParam
      readonly iterable: ParsedExpr
      readonly body: readonly ParsedStmt[]
      readonly offset: number
    }
  | {
      /** `while (test)` or `for (init; test; update)`. */
      readonly kind: "loop"
      readonly init: readonly ParsedStmt[]
      readonly test?: ParsedExpr
      readonly update: readonly ParsedStmt[]
      readonly body: readonly ParsedStmt[]
      readonly offset: number
    }
  | { readonly kind: "break"; readonly offset: number }
  | { readonly kind: "continue"; readonly offset: number }
  | {
      readonly kind: "return"
      readonly value?: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "expr"
      readonly value: ParsedExpr
      readonly offset: number
    }
  | {
      readonly kind: "block"
      readonly body: readonly ParsedStmt[]
      readonly offset: number
    }

/** Top-level import specifier binding. */
type ParsedImportSpecifier = {
  readonly imported: string
  readonly local: string
  readonly offset: number
}

/** Top-level `import { ... } from "..."` declaration. */
type ParsedImport = {
  readonly module: string
  readonly specifiers: readonly ParsedImportSpecifier[]
  readonly offset: number
}

/** Top-level `const` declaration (erased TS types). */
type ParsedConst = {
  readonly param: ParsedParam
  readonly init: ParsedExpr
  readonly offset: number
}

/** Top-level `function` or `export function` declaration. */
type ParsedFn = {
  readonly name: string
  readonly exported: boolean
  readonly task?: true
  readonly params: readonly ParsedParam[]
  readonly body: readonly ParsedStmt[]
  readonly offset: number
}

/** Top-level `export { a, b as c }` specifier. */
type ParsedExportAlias = {
  readonly local: string
  readonly exported: string
  readonly offset: number
  /** Initializer of an `export const` declaration. */
  readonly init?: ParsedExpr
}

/** Root parsed ts0 module produced by `parse`. */
type ParsedModule = {
  readonly imports: readonly ParsedImport[]
  readonly consts: readonly ParsedConst[]
  readonly functions: readonly ParsedFn[]
  readonly exportAliases: readonly ParsedExportAlias[]
}

// ---------------------------------------------------------------------------
// Bound AST (produced by bind.ts, consumed by vm.ts)
// ---------------------------------------------------------------------------

/** Resolved slot reference in the bound AST. */
type SlotLocation =
  | { readonly kind: "local"; readonly slot: number }
  | { readonly kind: "capture"; readonly slot: number }
  | { readonly kind: "const"; readonly slot: number }
  | { readonly kind: "fn"; readonly fnId: number }

/** Capture entry describing how an inner function captures an outer variable. */
type CaptureSource = {
  readonly from: "local" | "capture"
  readonly slot: number
}

/** Property entry inside a bound object destructuring pattern. */
type BoundParamProp = {
  readonly key: string | BoundExpr
  readonly computed: boolean
  readonly param: BoundParam
  readonly offset: number
}

/** Destructuring / parameter binding pattern with numeric slot indices. */
type BoundParam =
  | {
      readonly kind: "id"
      readonly slot: number
      readonly default?: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "obj"
      readonly props: readonly BoundParamProp[]
      readonly restSlot?: number
      readonly default?: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "arr"
      readonly elems: readonly (BoundParam | null)[]
      readonly restSlot?: number
      readonly default?: BoundExpr
      readonly offset: number
    }

/** Single link in a bound member/index/call chain. */
type BoundChainLink =
  | {
      readonly kind: "member"
      readonly prop: string
      readonly optional: boolean
      readonly offset: number
    }
  | {
      readonly kind: "index"
      readonly key: BoundExpr
      readonly optional: boolean
      readonly offset: number
    }
  | {
      readonly kind: "call"
      readonly args: readonly BoundExpr[]
      readonly optional: boolean
      readonly offset: number
    }

/** Array literal element in bound AST. */
type BoundArrElem =
  | {
      readonly kind: "elem"
      readonly value: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "spread"
      readonly arg: BoundExpr
      readonly offset: number
    }

/** Object literal entry in bound AST. */
type BoundObjProp =
  | {
      readonly kind: "prop"
      readonly key: string | BoundExpr
      readonly computed: boolean
      readonly value: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "spread"
      readonly arg: BoundExpr
      readonly offset: number
    }

/** Bound ts0 expression node with all names resolved to slots or IDs. */
type BoundExpr =
  | {
      readonly kind: "lit"
      readonly value: string | number | boolean | null | undefined
      readonly offset: number
    }
  | {
      readonly kind: "slot"
      readonly loc: SlotLocation
      readonly offset: number
    }
  | {
      readonly kind: "builtin"
      readonly name: string
      readonly offset: number
    }
  | {
      readonly kind: "array"
      readonly elems: readonly BoundArrElem[]
      readonly offset: number
    }
  | {
      readonly kind: "object"
      readonly props: readonly BoundObjProp[]
      readonly offset: number
      readonly jsx?: JsxSite
    }
  | {
      readonly kind: "unary"
      readonly op: UnaryOp
      readonly arg: BoundExpr
      readonly offset: number
    }
  | {
      /** A spread argument in a call. */
      readonly kind: "spread"
      readonly arg: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "jsxChild"
      readonly value: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "binary"
      readonly op: BinaryOp
      readonly left: BoundExpr
      readonly right: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "logical"
      readonly op: LogicalOp
      readonly left: BoundExpr
      readonly right: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "cond"
      readonly test: BoundExpr
      readonly then: BoundExpr
      readonly else: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "template"
      readonly quasis: readonly string[]
      readonly exprs: readonly BoundExpr[]
      readonly offset: number
    }
  | { readonly kind: "closure"; readonly fnId: number; readonly offset: number }
  | {
      readonly kind: "callImport"
      readonly importIndex: number
      readonly args: readonly BoundExpr[]
      readonly offset: number
    }
  | {
      readonly kind: "callBuiltin"
      readonly name: string
      readonly args: readonly BoundExpr[]
      readonly offset: number
    }
  | {
      readonly kind: "callFn"
      readonly fnId: number
      readonly args: readonly BoundExpr[]
      readonly offset: number
    }
  | {
      readonly kind: "callExpr"
      readonly callee: BoundExpr
      readonly args: readonly BoundExpr[]
      readonly offset: number
    }
  | {
      readonly kind: "chain"
      readonly base: BoundExpr
      readonly links: readonly BoundChainLink[]
      readonly offset: number
    }

/** Switch case clause in bound AST. */
type BoundSwitchCase = {
  readonly test: BoundExpr | null
  readonly body: readonly BoundStmt[]
  readonly offset: number
}

/** Bound ts0 statement node. */
type BoundStmt = { readonly awaitCall?: true } & (
  | {
      readonly kind: "bindParam"
      readonly param: BoundParam
      readonly init?: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "assignSlot"
      readonly slot: number
      readonly value: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "if"
      readonly test: BoundExpr
      readonly then: readonly BoundStmt[]
      readonly else?: readonly BoundStmt[]
      readonly offset: number
    }
  | {
      readonly kind: "switch"
      readonly disc: BoundExpr
      readonly cases: readonly BoundSwitchCase[]
      readonly declaredSlots?: readonly number[]
      readonly offset: number
    }
  | {
      readonly kind: "forOf"
      readonly param: BoundParam
      readonly iterable: BoundExpr
      readonly body: readonly BoundStmt[]
      readonly offset: number
    }
  | {
      /**
       * `while` or `for (;;)`. Its header `let` slots get a fresh cell for
       * each iteration when a closure has captured the current one.
       */
      readonly kind: "loop"
      readonly test?: BoundExpr
      readonly update: readonly BoundStmt[]
      readonly body: readonly BoundStmt[]
      readonly perIteration: readonly number[]
      readonly offset: number
    }
  | { readonly kind: "break"; readonly offset: number }
  | { readonly kind: "continue"; readonly offset: number }
  | {
      readonly kind: "return"
      readonly value?: BoundExpr
      readonly offset: number
    }
  | {
      readonly kind: "expr"
      readonly value: BoundExpr
      readonly offset: number
    }
)

/** Compiled module-level constant initializer (must be call-free). */
type BoundConst = {
  readonly source?: DiagnosticSource
  readonly param: BoundParam
  readonly init: BoundExpr
  readonly offset: number
}

/** Compiled function stored once in `BoundModule.functions` by ID. */
type BoundFn = {
  readonly source?: DiagnosticSource
  readonly id: number
  readonly name: string
  readonly params: readonly BoundParam[]
  readonly slotCount: number
  readonly captures: readonly CaptureSource[]
  /** Conservative static stack-frame + evaluation depth computed by `bind`. */
  readonly stackHeight: number
  readonly body: readonly BoundStmt[]
  readonly offset: number
}

/** Complete bound module ready for VM execution and host boundary wiring. */
type BoundModule = {
  readonly jsxCalls?: ReadonlyMap<DiagnosticSource, ReadonlyMap<number, number>>
  readonly imports: readonly ImportRef[]
  readonly exports: readonly string[]
  readonly exportFnIds: ReadonlyMap<string, number>
  readonly constSlotCount: number
  readonly consts: readonly BoundConst[]
  readonly functions: readonly BoundFn[]
}

export type {
  BinaryOp,
  BoundArrElem,
  BoundChainLink,
  BoundConst,
  BoundExpr,
  BoundFn,
  BoundModule,
  BoundObjProp,
  BoundParam,
  BoundParamProp,
  BoundStmt,
  BoundSwitchCase,
  CaptureSource,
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
  SlotLocation,
  Token,
  TokenKind,
  UnaryOp,
}
