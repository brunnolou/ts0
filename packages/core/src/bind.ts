import {
  ARRAY_METHOD_HINTS,
  escapeErrorIdent,
  makeError,
  MAX_SLOTS,
  spellingDistance,
} from "./errors.js"
import type {
  DiagnosticSource,
  ImportBinding,
  ImportRef,
  JsxImports,
  Ts0ErrorCode,
} from "./errors.js"
import type {
  BoundChainLink,
  BoundConst,
  BoundExpr,
  BoundFn,
  BoundModule,
  BoundParam,
  BoundParamProp,
  BoundStmt,
  CaptureSource,
  ParsedChainLink,
  ParsedExpr,
  ParsedModule,
  ParsedParam,
  ParsedStmt,
} from "./ast.js"

// Resolves every name in a `ParsedModule` to a numeric slot, function ID,
// import index or builtin, and enforces the capability and mutability rules:
// function imports are call-only, element types are JSX-only,
// top-level constants are call-free and immutable,
// `let` is mutable only inside its owning function, and every function is
// stored once by ID.

/** Dotted builtin namespaces and their allowed members. */
const NAMESPACES: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [
    "Math",
    new Set([
      "round",
      "floor",
      "ceil",
      "trunc",
      "abs",
      "sign",
      "min",
      "max",
      "sqrt",
      "pow",
      "exp",
      "log",
      "log2",
      "log10",
      "sin",
      "cos",
      "atan2",
      "PI",
      "E",
    ]),
  ],
  [
    "Number",
    new Set([
      "isFinite",
      "isNaN",
      "isInteger",
      "isSafeInteger",
      "parseFloat",
      "parseInt",
      "MAX_SAFE_INTEGER",
      "MIN_SAFE_INTEGER",
      "EPSILON",
    ]),
  ],
  ["Array", new Set(["isArray", "from"])],
  ["Object", new Set(["keys", "values", "entries", "fromEntries", "hasOwn"])],
])

/** Namespace members that bind to their number value. */
const CONSTANTS: ReadonlyMap<string, number> = new Map([
  ["Math.PI", Math.PI],
  ["Math.E", Math.E],
  ["Number.MAX_SAFE_INTEGER", Number.MAX_SAFE_INTEGER],
  ["Number.MIN_SAFE_INTEGER", Number.MIN_SAFE_INTEGER],
  ["Number.EPSILON", Number.EPSILON],
])

/** Hints for familiar namespace members that ts0 leaves out. */
const BUILTIN_HINTS: ReadonlyMap<string, string> = new Map([
  ["Object.assign", " Use spread: { ...a, ...b }."],
  ["Math.random", " There is no randomness in ts0."],
])

/** Familiar JavaScript globals that ts0 leaves out, by reason. */
const ABSENT_GLOBALS: readonly (readonly [string, string])[] = [
  [
    "Date Intl setTimeout setInterval fetch window document globalThis process",
    "ts0 has no ambient globals; pass values in as arguments.",
  ],
  [
    "Map Set WeakMap WeakSet RegExp Promise Symbol Error structuredClone",
    "use records and arrays.",
  ],
  ["console JSON", "return values instead."],
]

/** Global pure builtin functions. */
const GLOBAL_FNS: ReadonlySet<string> = new Set([
  "Number",
  "String",
  "Boolean",
  "isFinite",
  "isNaN",
  "parseFloat",
  "parseInt",
])

type FunctionBinding = {
  readonly kind: "fn"
  readonly fnId: number
  readonly imported?: true
}

/** Parameters of a function whose direct calls are checked for arity. */
type Signature = readonly ParsedParam[]

type ConstBinding = {
  readonly kind: "const"
  readonly slot: number
  tdz: boolean
  readonly params?: Signature
}

type TopBinding = ConstBinding | FunctionBinding | ImportBinding

type LocalBinding = {
  readonly slot: number
  readonly mutable: boolean
  tdz: boolean
  params?: Signature
}

type FnCtx = {
  readonly parent: FnCtx | null
  readonly scopes: Map<string, LocalBinding>[]
  slotCount: number
  readonly captures: CaptureSource[]
  readonly captureIndex: Map<string, number>
  loopDepth: number
  switchDepth: number
}

type LocalRef = {
  readonly kind: "local" | "capture"
  readonly slot: number
  readonly binding: LocalBinding
}

type Resolved =
  | LocalRef
  | ConstBinding
  | FunctionBinding
  | ImportBinding
  | { readonly kind: "builtin"; readonly name: string }
  | { readonly kind: "jsxFallback"; readonly type: string }

type MutableCallImport = {
  kind: "callImport"
  importIndex: number
  args: readonly BoundExpr[]
  offset: number
}

type ImportUse = {
  readonly module: string
  readonly name: string
  readonly nodes: MutableCallImport[]
}

/** Each binder owns its lexical scope. Only resolved slots and IDs are shared. */
class LinkState {
  readonly functions: BoundFn[] = []
  readonly consts: BoundConst[] = []
  constSlotCount = 0
  readonly importUses = new Map<string, Map<string, ImportUse>>()
  /** Signatures by function ID, including functions of other guest modules. */
  readonly signatures: Signature[] = []
  jsxCalls?: Map<DiagnosticSource, Map<number, number>>
  constructor(
    readonly moduleExports?: ReadonlyMap<string, ReadonlyMap<string, number>>
  ) {}
}

class Binder {
  private readonly fnBase: number
  protected readonly parsed: ParsedModule
  private readonly granted: ReadonlyMap<string, ReadonlySet<string>>
  private readonly top = new Map<string, TopBinding>()
  /** Fn IDs of top-level constants initialized directly with an arrow. */
  private readonly constArrowFns = new Map<string, number>()

  constructor(
    private readonly src: DiagnosticSource,
    parsed: ParsedModule,
    granted: ReadonlyMap<string, ReadonlySet<string>>,
    private readonly implicit?: ReadonlyMap<string, ImportBinding>,
    private readonly jsx?: JsxImports,
    private readonly jsxFallback?: string,
    private readonly state = new LinkState()
  ) {
    this.fnBase = state.functions.length
    this.parsed = parsed
    this.granted = granted
  }

  protected fail(code: Ts0ErrorCode, message: string, offset: number): never {
    throw makeError(code, message, this.src, offset)
  }

  private q(name: string): string {
    return `"${escapeErrorIdent(name)}"`
  }

  private failJsxOnly(name: string, offset: number): never {
    const example = /^[A-Z]/.test(name)
      ? `Use <${escapeErrorIdent(name)} />.`
      : "Import it with an uppercase alias, then use a tag such as <Element />."
    return this.fail(
      "IMPORT_NOT_VALUE",
      `Import ${this.q(name)} can only be used as a JSX tag. ${example}`,
      offset
    )
  }

  // -------------------------------------------------------------------------
  // Module
  // -------------------------------------------------------------------------

  bindModule(): BoundModule {
    const exported = this.bindDeclarations()
    return {
      ...exported,
      jsxCalls: this.state.jsxCalls,
      consts: this.state.consts,
      functions: this.state.functions,
      constSlotCount: this.state.constSlotCount,
      imports: this.finishImports(),
    }
  }

  bindDeclarations() {
    this.declareTopLevel()

    for (const c of this.parsed.consts) {
      const init = this.bindConstInit(c.param, c.init)
      const param = this.buildParam(c.param, null)
      this.state.consts.push({
        param,
        init,
        offset: c.offset,
        source: this.src,
      })
    }

    this.parsed.functions.forEach((f, id) => {
      this.bindFunction(
        f.params,
        f.body,
        null,
        f.name,
        f.offset,
        this.fnBase + id
      )
    })

    return this.collectExports()
  }

  private declareTop(name: string, binding: TopBinding, offset: number): void {
    if (this.top.has(name)) {
      this.fail(
        "DUPLICATE_BINDING",
        `${this.q(name)} is declared more than once.`,
        offset
      )
    }
    this.top.set(name, binding)
  }

  private declareTopLevel(): void {
    for (const imp of this.parsed.imports) {
      const guest = this.state.moduleExports?.get(imp.module)
      const allowed = this.granted.get(imp.module)
      if (imp.specifiers.length === 0 && !guest && !allowed) {
        this.fail(
          "UNKNOWN_IMPORT",
          `Unknown module ${this.q(imp.module)}.`,
          imp.offset
        )
      }
      for (const spec of imp.specifiers) {
        if (guest !== undefined) {
          const fnId = guest.get(spec.imported)
          if (fnId === undefined) {
            this.fail(
              "MISSING_EXPORT",
              `Guest module ${this.q(imp.module)} has no function export ${this.q(spec.imported)}. Mark type imports with "type".`,
              spec.offset
            )
          }
          this.declareTop(
            spec.local,
            { kind: "fn", fnId, imported: true },
            spec.offset
          )
          continue
        }
        if (allowed === undefined || !allowed.has(spec.imported)) {
          this.fail(
            "UNKNOWN_IMPORT",
            `Ask the host for ${this.q(spec.imported)} from ${this.q(imp.module)} or inline it.`,
            spec.offset
          )
        }
        this.declareTop(
          spec.local,
          { kind: "import", module: imp.module, imported: spec.imported },
          spec.offset
        )
      }
    }
    this.parsed.functions.forEach((f, id) => {
      this.declareTop(f.name, { kind: "fn", fnId: this.fnBase + id }, f.offset)
      this.state.signatures[this.fnBase + id] = f.params
      this.state.functions.length++
    })
    for (const c of this.parsed.consts) {
      const params = arrowParams(c.param, c.init)
      forEachName(c.param, (name, offset) => {
        if (this.state.constSlotCount === MAX_SLOTS) {
          this.fail("SLOT_LIMIT", "Too many module constant bindings.", offset)
        }
        const slot = this.state.constSlotCount++
        this.declareTop(
          name,
          params === undefined
            ? { kind: "const", slot, tdz: true }
            : { kind: "const", slot, tdz: true, params },
          offset
        )
      })
    }
  }

  private bindConstInit(param: ParsedParam, init: ParsedExpr): BoundExpr {
    if (param.kind === "id" && init.kind === "arrow") {
      const closure = this.bindArrow(init, null, param.name)
      this.constArrowFns.set(param.name, closure.fnId)
      // A guest module that imports this export checks calls by function ID.
      this.state.signatures[closure.fnId] = init.params
      // References through the local constant and its export share one function.
      return {
        kind: "slot",
        loc: { kind: "fn", fnId: closure.fnId },
        offset: init.offset,
      }
    }
    return this.bindExpr(init, null)
  }

  private finishImports(): ImportRef[] {
    const uses: ImportUse[] = []
    for (const byName of this.state.importUses.values()) {
      for (const use of byName.values()) {
        uses.push(use)
      }
    }
    uses.sort((a, b) =>
      a.module < b.module
        ? -1
        : a.module > b.module
          ? 1
          : a.name < b.name
            ? -1
            : a.name > b.name
              ? 1
              : 0
    )
    return uses.map((use, index) => {
      for (const node of use.nodes) {
        node.importIndex = index
      }
      return { module: use.module, name: use.name }
    })
  }

  private collectExports(): {
    exports: string[]
    exportFnIds: Map<string, number>
  } {
    const named = new Map<string, number>()
    const add = (exported: string, fnId: number, offset: number): void => {
      if (named.has(exported)) {
        this.fail(
          "DUPLICATE_BINDING",
          `Export ${this.q(exported)} is declared more than once.`,
          offset
        )
      }
      named.set(exported, fnId)
    }
    const topFn = (name: string): number | undefined => {
      const binding = this.top.get(name)
      return binding?.kind === "fn" && !binding.imported
        ? binding.fnId
        : this.constArrowFns.get(name)
    }
    this.parsed.functions.forEach((f, id) => {
      if (f.exported) {
        add(f.name, this.fnBase + id, f.offset)
      }
    })
    for (const alias of this.parsed.exportAliases) {
      const fnId = topFn(alias.local)
      if (fnId === undefined) {
        const { init } = alias
        // A cut identifier would not compile, so long names get a template.
        const hint =
          init?.kind === "ident" && topFn(init.name) !== undefined
            ? ` Use export { ${
                (init.name + alias.exported).length > 80
                  ? "fn as name"
                  : init.name + " as " + alias.exported
              } }.`
            : ""
        this.fail(
          "MISSING_EXPORT",
          !this.top.has(alias.local)
            ? `Cannot export ${this.q(alias.local)}: it is not declared.`
            : `Cannot export ${this.q(alias.local)}: only functions can be exported.${hint}`,
          alias.offset
        )
      }
      add(alias.exported, fnId, alias.offset)
    }
    const exports = [...named.keys()].sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0
    )
    const exportFnIds = new Map<string, number>()
    for (const name of exports) {
      exportFnIds.set(name, named.get(name)!)
    }
    return { exports, exportFnIds }
  }

  // -------------------------------------------------------------------------
  // Functions & scopes
  // -------------------------------------------------------------------------

  private newCtx(parent: FnCtx | null): FnCtx {
    return {
      parent,
      scopes: [],
      slotCount: 0,
      captures: [],
      captureIndex: new Map(),
      loopDepth: 0,
      switchDepth: 0,
    }
  }

  private bindArrow(
    e: Extract<ParsedExpr, { kind: "arrow" }>,
    parent: FnCtx | null,
    name: string
  ): Extract<BoundExpr, { kind: "closure" }> {
    const id = this.state.functions.length
    this.state.functions.length++
    this.bindFunction(e.params, e.body, parent, name, e.offset, id)
    return { kind: "closure", fnId: id, offset: e.offset }
  }

  protected bindFunction(
    params: readonly ParsedParam[],
    body: readonly ParsedStmt[] | ParsedExpr,
    parent: FnCtx | null,
    name: string,
    offset: number,
    id: number
  ): void {
    const ctx = this.newCtx(parent)
    ctx.scopes.push(new Map())
    for (const p of params) {
      this.declarePattern(p, ctx, false)
    }
    const boundParams = params.map((p) => this.buildParam(p, ctx))
    let boundBody: BoundStmt[]
    if (isStmtList(body)) {
      boundBody = this.bindStmtList(body, ctx)
    } else {
      const value = this.bindExpr(body, ctx)
      boundBody = [{ kind: "return", value, offset: body.offset }]
    }
    ctx.scopes.pop()
    let depth = 0
    for (const p of boundParams) {
      depth = Math.max(depth, paramDepth(p))
    }
    for (const s of boundBody) {
      depth = Math.max(depth, stmtDepth(s))
    }
    this.state.functions[id] = {
      source: this.src,
      id,
      name,
      params: boundParams,
      slotCount: ctx.slotCount,
      captures: ctx.captures,
      stackHeight: 2 + depth,
      body: boundBody,
      offset,
    }
  }

  private declareLocal(
    ctx: FnCtx,
    name: string,
    mutable: boolean,
    offset: number
  ): void {
    const scope = ctx.scopes[ctx.scopes.length - 1]!
    if (scope.has(name)) {
      this.fail(
        "DUPLICATE_BINDING",
        `${this.q(name)} is declared more than once in this scope.`,
        offset
      )
    }
    if (ctx.slotCount === MAX_SLOTS) {
      this.fail("SLOT_LIMIT", "Too many bindings in a function.", offset)
    }
    scope.set(name, { slot: ctx.slotCount, mutable, tdz: true })
    ctx.slotCount += 1
  }

  private declarePattern(p: ParsedParam, ctx: FnCtx, mutable: boolean): void {
    forEachName(p, (name, offset) =>
      this.declareLocal(ctx, name, mutable, offset)
    )
  }

  private addCapture(ctx: FnCtx, src: CaptureSource): number {
    const key = `${src.from}:${src.slot}`
    const existing = ctx.captureIndex.get(key)
    if (existing !== undefined) {
      return existing
    }
    const index = ctx.captures.length
    ctx.captures.push(src)
    ctx.captureIndex.set(key, index)
    return index
  }

  private resolveLocal(ctx: FnCtx, name: string): LocalRef | null {
    for (let i = ctx.scopes.length - 1; i >= 0; i--) {
      const b = ctx.scopes[i]!.get(name)
      if (b !== undefined) {
        return { kind: "local", slot: b.slot, binding: b }
      }
    }
    if (ctx.parent === null) {
      return null
    }
    const outer = this.resolveLocal(ctx.parent, name)
    if (outer === null) {
      return null
    }
    const slot = this.addCapture(ctx, { from: outer.kind, slot: outer.slot })
    return { kind: "capture", slot, binding: outer.binding }
  }

  protected resolve(
    name: string,
    offset: number,
    ctx: FnCtx | null,
    jsxTag?: string
  ): Resolved {
    if (ctx !== null) {
      const local = this.resolveLocal(ctx, name)
      if (local !== null) {
        if (local.binding.tdz) {
          this.fail(
            "UNKNOWN_IDENTIFIER",
            `${this.q(name)} is used before its declaration is complete.`,
            offset
          )
        }
        return local
      }
    }
    const t = this.top.get(name) ?? this.implicit?.get(name)
    if (t !== undefined) {
      if (t.kind === "const" && ctx === null && t.tdz) {
        this.fail(
          "UNKNOWN_IDENTIFIER",
          `${this.q(name)} is used before its declaration.`,
          offset
        )
      }
      return t
    }
    if (NAMESPACES.has(name) || GLOBAL_FNS.has(name)) {
      return { kind: "builtin", name }
    }
    if (jsxTag !== undefined) {
      if (this.jsxFallback !== undefined) {
        return { kind: "jsxFallback", type: this.jsxFallback }
      }
      const locals = new Set<string>()
      for (let fn = ctx; fn !== null; fn = fn.parent) {
        for (const scope of fn.scopes) {
          for (const local of scope.keys()) {
            locals.add(local)
          }
        }
      }
      const candidates = new Map<string, number>()
      for (const bindings of [this.top, this.implicit]) {
        if (bindings === undefined) {
          continue
        }
        for (const [candidate, binding] of bindings) {
          if (candidates.size === 128) {
            break
          }
          if (
            binding.kind === "import" &&
            /^[A-Z][$\w]*$/.test(candidate) &&
            !locals.has(candidate) &&
            (bindings === this.top || !this.top.has(candidate))
          ) {
            candidates.set(candidate, spellingDistance(name, candidate))
          }
        }
      }
      const names = [...candidates]
        .filter(([, distance]) => distance <= 3)
        .sort((a, b) => a[1] - b[1])
        .slice(0, 5)
        .map(([candidate]) => `<${escapeErrorIdent(candidate)}>`)
        .join(", ")
      const hint = /(^|\.)Fragment$/.test(jsxTag)
        ? " Write a fragment as <>...</>."
        : names === ""
          ? " Declare it as a component or import it."
          : ` Did you mean ${names}?`
      this.fail(
        "UNKNOWN_IDENTIFIER",
        `Unknown component <${escapeErrorIdent(jsxTag)}>.${hint}`,
        offset
      )
    }
    return this.unknownIdentifier(name, offset, ctx)
  }

  private unknownIdentifier(
    name: string,
    offset: number,
    ctx: FnCtx | null
  ): never {
    const absent = ABSENT_GLOBALS.find(([names]) =>
      names.split(" ").includes(name)
    )
    if (absent !== undefined) {
      this.fail(
        "UNKNOWN_IDENTIFIER",
        `${this.q(name)} is not available; ${absent[1]}`,
        offset
      )
    }
    // Scans at most 128 candidates, nearest scope first.
    let scanned = 0
    let best = ""
    let bestDistance = Math.min(3, name.length)
    const visit = (_: unknown, candidate: string): void => {
      const distance =
        scanned++ < 128 ? spellingDistance(name, candidate) : bestDistance
      if (distance < bestDistance) {
        best = candidate
        bestDistance = distance
      }
    }
    for (let fn = ctx; fn !== null; fn = fn.parent) {
      for (let i = fn.scopes.length - 1; i >= 0; i--) {
        fn.scopes[i]!.forEach(visit)
      }
    }
    for (const names of [this.top, this.implicit, NAMESPACES]) {
      names?.forEach(visit)
    }
    GLOBAL_FNS.forEach(visit)
    return this.fail(
      "UNKNOWN_IDENTIFIER",
      `Unknown identifier ${this.q(name)}.${best && ` Did you mean ${this.q(best)}?`}`,
      offset
    )
  }

  /** Requires `min <= got <= max`; JSX passes one props object and allows `max === 0`. */
  private checkArity(
    name: string,
    params: Signature | undefined,
    got: number,
    jsx: boolean,
    offset: number
  ): void {
    if (params === undefined || got < 0) {
      return
    }
    const max = params.length
    let min = 0
    for (let i = 0; i < max; i++) {
      if (!params[i]!.optional && params[i]!.default === undefined) {
        min = i + 1
      }
    }
    if (jsx ? min > 1 : got < min || got > max) {
      const names = params.map(
        (p, i) =>
          (p.kind === "id"
            ? escapeErrorIdent(p.name)
            : p.kind === "obj"
              ? "{}"
              : "[]") + (i < min ? "" : "?")
      )
      const list = names.length > 0 ? ` (${names.join(", ")})` : ""
      this.fail(
        "ARITY_MISMATCH",
        `${this.q(name)} expects ${min < max ? `${min}-` : ""}${max} argument${max === 1 ? "" : "s"}${list}; got ${jsx ? "one JSX props object" : got}.`,
        offset
      )
    }
  }

  /** Builds a bound pattern, binding defaults in order and ending each TDZ. */
  protected buildParam(p: ParsedParam, ctx: FnCtx | null): BoundParam {
    const def =
      p.default === undefined ? undefined : this.bindExpr(p.default, ctx)
    switch (p.kind) {
      case "id": {
        const slot = this.finishName(p.name, ctx)
        return def === undefined
          ? { kind: "id", slot, offset: p.offset }
          : { kind: "id", slot, default: def, offset: p.offset }
      }
      case "obj": {
        const props: BoundParamProp[] = p.props.map((prop) => {
          const key =
            typeof prop.key === "string"
              ? prop.key
              : this.bindExpr(prop.key, ctx)
          return {
            key,
            computed: prop.computed,
            param: this.buildParam(prop.param, ctx),
            offset: prop.offset,
          }
        })
        const restSlot =
          p.rest === undefined ? undefined : this.finishName(p.rest.name, ctx)
        return withOptional(
          { kind: "obj", props, offset: p.offset },
          restSlot,
          def
        )
      }
      case "arr": {
        const elems = p.elems.map((el) =>
          el === null ? null : this.buildParam(el, ctx)
        )
        const restSlot =
          p.rest === undefined ? undefined : this.finishName(p.rest.name, ctx)
        return withOptional(
          { kind: "arr", elems, offset: p.offset },
          restSlot,
          def
        )
      }
    }
  }

  /** Returns the slot for a just-declared name and ends its TDZ. */
  private finishName(name: string, ctx: FnCtx | null): number {
    if (ctx === null) {
      const t = this.top.get(name)
      if (t === undefined || t.kind !== "const") {
        throw makeError("INTERNAL_ERROR", "Missing constant slot.")
      }
      t.tdz = false
      return t.slot
    }
    const b = ctx.scopes[ctx.scopes.length - 1]!.get(name)
    if (b === undefined) {
      throw makeError("INTERNAL_ERROR", "Missing local slot.")
    }
    b.tdz = false
    return b.slot
  }

  // -------------------------------------------------------------------------
  // Statements
  // -------------------------------------------------------------------------

  private declareScopeDecls(stmts: readonly ParsedStmt[], ctx: FnCtx): void {
    for (const s of stmts) {
      if (s.kind === "decl") {
        this.declarePattern(s.param, ctx, s.declKind === "let")
        const params =
          s.declKind === "const" ? arrowParams(s.param, s.init) : undefined
        if (params !== undefined && s.param.kind === "id") {
          ctx.scopes.at(-1)!.get(s.param.name)!.params = params
        }
      }
    }
  }

  private bindStmtList(stmts: readonly ParsedStmt[], ctx: FnCtx): BoundStmt[] {
    this.declareScopeDecls(stmts, ctx)
    return this.bindDeclaredStmts(stmts, ctx)
  }

  private bindDeclaredStmts(
    stmts: readonly ParsedStmt[],
    ctx: FnCtx
  ): BoundStmt[] {
    const out: BoundStmt[] = []
    for (const s of stmts) {
      this.bindStmt(s, ctx, out)
    }
    return out
  }

  private bindScoped(stmts: readonly ParsedStmt[], ctx: FnCtx): BoundStmt[] {
    ctx.scopes.push(new Map())
    const out = this.bindStmtList(stmts, ctx)
    ctx.scopes.pop()
    return out
  }

  protected bindStmt(s: ParsedStmt, ctx: FnCtx, out: BoundStmt[]): void {
    switch (s.kind) {
      case "decl": {
        let init: BoundExpr | undefined
        if (s.init !== undefined) {
          init =
            s.param.kind === "id" && s.init.kind === "arrow"
              ? this.bindArrow(s.init, ctx, s.param.name)
              : this.bindExpr(s.init, ctx)
        }
        const param = this.buildParam(s.param, ctx)
        out.push(
          init === undefined
            ? { kind: "bindParam", param, offset: s.offset }
            : { kind: "bindParam", param, init, offset: s.offset }
        )
        return
      }
      case "assign": {
        const value = this.bindExpr(s.value, ctx)
        const slot = this.resolveAssignTarget(s.name, s.offset, ctx)
        out.push({ kind: "assignSlot", slot, value, offset: s.offset })
        return
      }
      case "if": {
        const test = this.bindExpr(s.test, ctx)
        const then = this.bindScoped(s.then, ctx)
        if (s.else === undefined) {
          out.push({ kind: "if", test, then, offset: s.offset })
        } else {
          const otherwise = this.bindScoped(s.else, ctx)
          out.push({
            kind: "if",
            test,
            then,
            else: otherwise,
            offset: s.offset,
          })
        }
        return
      }
      case "switch": {
        const disc = this.bindExpr(s.disc, ctx)
        const switchScope = new Map<string, LocalBinding>()
        ctx.scopes.push(switchScope)
        for (const c of s.cases) {
          this.declareScopeDecls(c.body, ctx)
        }
        ctx.switchDepth += 1
        const cases = s.cases.map((c) => ({
          test: c.test === null ? null : this.bindExpr(c.test, ctx),
          body: this.bindDeclaredStmts(c.body, ctx),
          offset: c.offset,
        }))
        ctx.switchDepth -= 1
        ctx.scopes.pop()
        const declaredSlots: number[] = []
        for (const binding of switchScope.values()) {
          declaredSlots.push(binding.slot)
        }
        out.push(
          declaredSlots.length > 0
            ? { kind: "switch", disc, cases, declaredSlots, offset: s.offset }
            : { kind: "switch", disc, cases, offset: s.offset }
        )
        return
      }
      case "forOf": {
        ctx.scopes.push(new Map())
        this.declarePattern(s.param, ctx, s.declKind === "let")
        const iterable = this.bindExpr(s.iterable, ctx)
        const param = this.buildParam(s.param, ctx)
        ctx.loopDepth += 1
        const body = this.bindScoped(s.body, ctx)
        ctx.loopDepth -= 1
        ctx.scopes.pop()
        out.push({ kind: "forOf", param, iterable, body, offset: s.offset })
        return
      }
      case "loop": {
        // Header declarations get their own scope, emitted before the loop.
        const scope = new Map<string, LocalBinding>()
        ctx.scopes.push(scope)
        this.declareScopeDecls(s.init, ctx)
        for (const d of s.init) {
          this.bindStmt(d, ctx, out)
        }
        const perIteration: number[] = []
        if (s.init[0]?.kind === "decl" && s.init[0].declKind === "let") {
          for (const binding of scope.values()) {
            perIteration.push(binding.slot)
          }
        }
        const test = s.test && this.bindExpr(s.test, ctx)
        ctx.loopDepth += 1
        const body = this.bindScoped(s.body, ctx)
        ctx.loopDepth -= 1
        const update = this.bindDeclaredStmts(s.update, ctx)
        ctx.scopes.pop()
        out.push(
          test === undefined
            ? { kind: "loop", update, body, perIteration, offset: s.offset }
            : {
                kind: "loop",
                test,
                update,
                body,
                perIteration,
                offset: s.offset,
              }
        )
        return
      }
      case "break":
        if (ctx.loopDepth === 0 && ctx.switchDepth === 0) {
          this.fail(
            "SYNTAX_ERROR",
            '"break" must be inside a loop or switch.',
            s.offset
          )
        }
        out.push({ kind: "break", offset: s.offset })
        return
      case "continue":
        if (ctx.loopDepth === 0) {
          this.fail(
            "SYNTAX_ERROR",
            '"continue" must be inside a loop.',
            s.offset
          )
        }
        out.push({ kind: "continue", offset: s.offset })
        return
      case "return":
        out.push(
          s.value === undefined
            ? { kind: "return", offset: s.offset }
            : {
                kind: "return",
                value: this.bindExpr(s.value, ctx),
                offset: s.offset,
              }
        )
        return
      case "expr":
        out.push({
          kind: "expr",
          value: this.bindExpr(s.value, ctx),
          offset: s.offset,
        })
        return
      case "block": {
        // Blocks own distinct slots, so their statements can be inlined.
        const body = this.bindScoped(s.body, ctx)
        for (let i = 0; i < body.length; i++) {
          out.push(body[i]!)
        }
        return
      }
    }
  }

  protected resolveAssignTarget(
    name: string,
    offset: number,
    ctx: FnCtx
  ): number {
    const local = this.resolveLocal(ctx, name)
    if (local !== null) {
      if (local.binding.tdz) {
        this.fail(
          "UNKNOWN_IDENTIFIER",
          `${this.q(name)} is assigned before its declaration.`,
          offset
        )
      }
      if (!local.binding.mutable) {
        this.fail(
          "CONST_REASSIGN",
          `Cannot reassign ${this.q(name)}: it is a constant or parameter.`,
          offset
        )
      }
      if (local.kind === "capture") {
        this.fail(
          "CLOSURE_MUTATION",
          `Cannot assign ${this.q(name)} from an inner function; only its owning function may change it.`,
          offset
        )
      }
      return local.slot
    }
    const t = this.top.get(name) ?? this.implicit?.get(name)
    if (t !== undefined) {
      this.fail(
        "CONST_REASSIGN",
        `Cannot reassign top-level ${t.kind === "import" ? "import" : t.kind === "fn" ? "function" : "constant"} ${this.q(name)}.`,
        offset
      )
    }
    if (NAMESPACES.has(name) || GLOBAL_FNS.has(name)) {
      this.fail(
        "CONST_REASSIGN",
        `Cannot reassign builtin ${this.q(name)}.`,
        offset
      )
    }
    return this.unknownIdentifier(name, offset, ctx)
  }

  // -------------------------------------------------------------------------
  // Expressions
  // -------------------------------------------------------------------------

  private requireCallAllowed(ctx: FnCtx | null, offset: number): void {
    if (ctx === null) {
      this.fail(
        "NON_CONSTANT_INIT",
        "Top-level constants cannot call functions; compute the value inside a function.",
        offset
      )
    }
  }

  private bindArgs(
    args: readonly ParsedExpr[],
    ctx: FnCtx | null
  ): BoundExpr[] {
    return args.map((a) => this.bindExpr(a, ctx))
  }

  protected bindExpr(e: ParsedExpr, ctx: FnCtx | null): BoundExpr {
    switch (e.kind) {
      case "lit":
        return e
      case "ident":
        return this.bindIdent(e.name, e.offset, ctx)
      case "array":
        return {
          kind: "array",
          elems: e.elems.map((el) =>
            el.kind === "elem"
              ? {
                  kind: "elem",
                  value: this.bindExpr(el.value, ctx),
                  offset: el.offset,
                }
              : {
                  kind: "spread",
                  arg: this.bindExpr(el.arg, ctx),
                  offset: el.offset,
                }
          ),
          offset: e.offset,
        }
      case "object":
        return {
          kind: "object",
          props: e.props.map((p) =>
            p.kind === "prop"
              ? {
                  kind: "prop",
                  key:
                    typeof p.key === "string"
                      ? p.key
                      : this.bindExpr(p.key, ctx),
                  computed: p.computed,
                  value: this.bindExpr(p.value, ctx),
                  offset: p.offset,
                }
              : {
                  kind: "spread",
                  arg: this.bindExpr(p.arg, ctx),
                  offset: p.offset,
                }
          ),
          offset: e.offset,
          jsx:
            e.jsx && this.jsx
              ? { source: this.src, jsx: this.jsx, offset: e.offset }
              : undefined,
        }
      case "unary":
        return {
          kind: "unary",
          op: e.op,
          arg: this.bindExpr(e.arg, ctx),
          offset: e.offset,
        }
      case "jsxChild":
        return { ...e, value: this.bindExpr(e.value, ctx) }
      case "spread":
        return { ...e, arg: this.bindExpr(e.arg, ctx) }
      case "binary":
        return {
          kind: "binary",
          op: e.op,
          left: this.bindExpr(e.left, ctx),
          right: this.bindExpr(e.right, ctx),
          offset: e.offset,
        }
      case "logical":
        return {
          kind: "logical",
          op: e.op,
          left: this.bindExpr(e.left, ctx),
          right: this.bindExpr(e.right, ctx),
          offset: e.offset,
        }
      case "cond":
        return {
          kind: "cond",
          test: this.bindExpr(e.test, ctx),
          then: this.bindExpr(e.then, ctx),
          else: this.bindExpr(e.else, ctx),
          offset: e.offset,
        }
      case "template":
        return {
          kind: "template",
          quasis: e.quasis,
          exprs: e.exprs.map((x) => this.bindExpr(x, ctx)),
          offset: e.offset,
        }
      case "arrow":
        return this.bindArrow(e, ctx, "")
      case "chain":
        return this.bindChain(e, ctx)
    }
  }

  private bindIdent(
    name: string,
    offset: number,
    ctx: FnCtx | null
  ): BoundExpr {
    const r = this.resolve(name, offset, ctx)
    switch (r.kind) {
      case "local":
      case "capture":
        return { kind: "slot", loc: { kind: r.kind, slot: r.slot }, offset }
      case "const":
        return { kind: "slot", loc: { kind: "const", slot: r.slot }, offset }
      case "fn":
        return { kind: "slot", loc: { kind: "fn", fnId: r.fnId }, offset }
      case "import":
        if (this.jsx?.types.get(r.module)?.has(r.imported)) {
          return this.failJsxOnly(name, offset)
        }
        return this.fail(
          "IMPORT_NOT_VALUE",
          `Import ${this.q(name)} can only be called directly, e.g. ${escapeErrorIdent(name)}(...).`,
          offset
        )
      case "builtin":
        if (GLOBAL_FNS.has(name)) {
          return { kind: "builtin", name, offset }
        }
        return this.fail(
          "UNKNOWN_IDENTIFIER",
          `${this.q(name)} can only be used as ${escapeErrorIdent(name)}.member(...).`,
          offset
        )
      case "jsxFallback":
        return this.fail("INTERNAL_ERROR", "Unexpected JSX fallback.", offset)
    }
  }

  private bindLink(link: ParsedChainLink, ctx: FnCtx | null): BoundChainLink {
    switch (link.kind) {
      case "member":
        return link
      case "index":
        return {
          kind: "index",
          key: this.bindExpr(link.key, ctx),
          optional: link.optional,
          offset: link.offset,
        }
      case "call":
        this.requireCallAllowed(ctx, link.offset)
        return {
          kind: "call",
          args: this.bindArgs(link.args, ctx),
          optional: link.optional,
          offset: link.offset,
        }
    }
  }

  private recordImport(
    module: string,
    name: string,
    node?: MutableCallImport
  ): void {
    let byName = this.state.importUses.get(module)
    if (byName === undefined) {
      byName = new Map()
      this.state.importUses.set(module, byName)
    }
    let use = byName.get(name)
    if (use === undefined) {
      use = { module, name, nodes: [] }
      byName.set(name, use)
    }
    if (node !== undefined) {
      use.nodes.push(node)
    }
  }

  protected bindChain(
    e: Extract<ParsedExpr, { kind: "chain" }>,
    ctx: FnCtx | null
  ): BoundExpr {
    const links = e.links
    const first = links[0]!
    let head: BoundExpr
    let start = 1
    const base = e.base
    if (base.kind === "ident") {
      const r = this.resolve(base.name, base.offset, ctx, base.jsxTag)
      if (first.kind === "call") {
        this.checkArity(
          base.name,
          r.kind === "fn"
            ? this.state.signatures[r.fnId]
            : r.kind === "const"
              ? r.params
              : r.kind === "local" || r.kind === "capture"
                ? r.binding.params
                : undefined,
          first.args.some((a) => a.kind === "spread") ? -1 : first.args.length,
          base.jsxTag !== undefined,
          base.offset
        )
      }
      if (
        base.jsxTag !== undefined &&
        this.jsx?.callSites &&
        (r.kind === "fn" ||
          r.kind === "const" ||
          r.kind === "local" ||
          r.kind === "capture")
      ) {
        // Direct function calls use the identifier for diagnostics. Local and
        // member calls use the call link, which JSX places at the opening '<'.
        const offset =
          r.kind === "fn" && first.kind === "call" ? base.offset : e.offset
        let bySource = this.state.jsxCalls?.get(this.src)
        if (bySource === undefined) {
          bySource = new Map()
          this.state.jsxCalls ??= new Map()
          this.state.jsxCalls.set(this.src, bySource)
        }
        bySource.set(offset, e.offset)
      }
      switch (r.kind) {
        case "import": {
          const jsx = this.jsx
          const type = jsx?.types.get(r.module)?.get(r.imported)
          if (jsx !== undefined && type !== undefined) {
            if (base.jsxTag === undefined || first.kind !== "call") {
              return this.failJsxOnly(base.name, base.offset)
            }
            const props = this.bindExpr(first.args[0]!, ctx)
            if (props.kind !== "object") {
              return this.fail(
                "INTERNAL_ERROR",
                "Expected JSX props.",
                base.offset
              )
            }
            this.recordImport(r.module, r.imported)
            head = {
              ...props,
              jsx: { source: this.src, type, jsx, offset: first.offset },
            }
            break
          }
          if (first.kind !== "call") {
            this.fail(
              "IMPORT_NOT_VALUE",
              `Import ${this.q(base.name)} can only be called directly, e.g. ${escapeErrorIdent(base.name)}(...).`,
              base.offset
            )
          }
          this.requireCallAllowed(ctx, first.offset)
          const node: MutableCallImport = {
            kind: "callImport",
            importIndex: -1,
            args: this.bindArgs(first.args, ctx),
            offset: base.offset,
          }
          this.recordImport(r.module, r.imported, node)
          head = node
          break
        }
        case "builtin": {
          const members = NAMESPACES.get(r.name)
          if (
            members !== undefined &&
            first.kind === "member" &&
            members.has(first.prop)
          ) {
            const full = `${r.name}.${first.prop}`
            const second = links[1]
            const value = CONSTANTS.get(full)
            if (value !== undefined) {
              if (second?.kind === "call") {
                return this.fail(
                  "DISALLOWED_CALL",
                  `${this.q(full)} is a number, not a function.`,
                  second.offset
                )
              }
              head = { kind: "lit", value, offset: base.offset }
            } else if (second !== undefined && second.kind === "call") {
              this.requireCallAllowed(ctx, second.offset)
              head = {
                kind: "callBuiltin",
                name: full,
                args: this.bindArgs(second.args, ctx),
                offset: base.offset,
              }
              start = 2
            } else {
              head = { kind: "builtin", name: full, offset: base.offset }
            }
          } else if (GLOBAL_FNS.has(r.name) && first.kind === "call") {
            this.requireCallAllowed(ctx, first.offset)
            head = {
              kind: "callBuiltin",
              name: r.name,
              args: this.bindArgs(first.args, ctx),
              offset: base.offset,
            }
          } else {
            const what =
              first.kind === "member" ? `${r.name}.${first.prop}` : r.name
            const hint =
              BUILTIN_HINTS.get(what) ??
              (members === undefined || first.kind !== "member"
                ? ""
                : ` ${r.name} has: ${[...members].join(", ")}.`)
            return this.fail(
              "UNKNOWN_IDENTIFIER",
              `${this.q(what)} is not an available builtin.${hint}`,
              first.offset
            )
          }
          break
        }
        case "jsxFallback":
          // The tag's attributes, children and member path are never bound.
          head = {
            kind: "object",
            props: [],
            offset: base.offset,
            jsx: {
              source: this.src,
              type: r.type,
              jsx: this.jsx!,
              offset: e.offset,
            },
          }
          start = links.length
          break
        case "fn":
          if (first.kind === "call" && !first.optional) {
            this.requireCallAllowed(ctx, first.offset)
            head = {
              kind: "callFn",
              fnId: r.fnId,
              args: this.bindArgs(first.args, ctx),
              offset: base.offset,
            }
          } else {
            head = this.bindIdent(base.name, base.offset, ctx)
            start = 0
          }
          break
        default:
          head = this.bindIdent(base.name, base.offset, ctx)
          start = 0
          break
      }
    } else {
      if (
        base.kind === "array" &&
        first.kind === "member" &&
        links[1]?.kind === "call"
      ) {
        const hint = ARRAY_METHOD_HINTS.get(first.prop)
        if (hint !== undefined && !links[1].optional) {
          this.fail(
            "DISALLOWED_METHOD",
            `Array method "${first.prop}" is not allowed. ${hint}`,
            first.offset
          )
        }
      }
      head = this.bindExpr(base, ctx)
      start = 0
    }
    if (start === 0 && first.kind === "call" && !first.optional) {
      this.requireCallAllowed(ctx, first.offset)
      head = {
        kind: "callExpr",
        callee: head,
        args: this.bindArgs(first.args, ctx),
        offset: first.offset,
      }
      start = 1
    }
    if (start >= links.length) {
      return head
    }
    const rest: BoundChainLink[] = []
    for (let i = start; i < links.length; i++) {
      rest.push(this.bindLink(links[i]!, ctx))
    }
    return { kind: "chain", base: head, links: rest, offset: e.offset }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Parameters of `const name = (...) => ...`, whose calls are checked for arity. */
function arrowParams(
  param: ParsedParam,
  init: ParsedExpr | undefined
): Signature | undefined {
  return param.kind === "id" && init?.kind === "arrow" ? init.params : undefined
}

function isStmtList(
  body: readonly ParsedStmt[] | ParsedExpr
): body is readonly ParsedStmt[] {
  return Array.isArray(body)
}

/** Visits every bound name in a pattern in source order. */
function forEachName(
  p: ParsedParam,
  visit: (name: string, offset: number) => void
): void {
  switch (p.kind) {
    case "id":
      visit(p.name, p.offset)
      return
    case "obj":
      for (const prop of p.props) {
        forEachName(prop.param, visit)
      }
      if (p.rest !== undefined) {
        visit(p.rest.name, p.rest.offset)
      }
      return
    case "arr":
      for (const el of p.elems) {
        if (el !== null) {
          forEachName(el, visit)
        }
      }
      if (p.rest !== undefined) {
        visit(p.rest.name, p.rest.offset)
      }
      return
  }
}

function withOptional<T extends BoundParam>(
  base: T,
  restSlot: number | undefined,
  def: BoundExpr | undefined
): BoundParam {
  let out: BoundParam = base
  if (restSlot !== undefined) {
    out = { ...out, restSlot } as BoundParam
  }
  if (def !== undefined) {
    out = { ...out, default: def }
  }
  return out
}

function exprDepth(e: BoundExpr): number {
  switch (e.kind) {
    case "lit":
    case "slot":
    case "builtin":
    case "closure":
      return 1
    case "array": {
      let d = 0
      for (const el of e.elems) {
        d = Math.max(d, exprDepth(el.kind === "elem" ? el.value : el.arg))
      }
      return 1 + d
    }
    case "object": {
      let d = 0
      for (const p of e.props) {
        if (p.kind === "spread") {
          d = Math.max(d, exprDepth(p.arg))
        } else {
          d = Math.max(
            d,
            exprDepth(p.value),
            typeof p.key === "string" ? 0 : exprDepth(p.key)
          )
        }
      }
      return 1 + d
    }
    case "unary":
      return 1 + exprDepth(e.arg)
    case "jsxChild":
      return 1 + exprDepth(e.value)
    case "spread":
      return 1 + exprDepth(e.arg)
    case "binary":
    case "logical":
      return 1 + Math.max(exprDepth(e.left), exprDepth(e.right))
    case "cond":
      return (
        1 + Math.max(exprDepth(e.test), exprDepth(e.then), exprDepth(e.else))
      )
    case "template":
      return 1 + listDepth(e.exprs)
    case "callImport":
    case "callBuiltin":
    case "callFn":
      return 1 + listDepth(e.args)
    case "callExpr":
      return 1 + Math.max(exprDepth(e.callee), listDepth(e.args))
    case "chain": {
      let d = exprDepth(e.base)
      for (const link of e.links) {
        if (link.kind === "index") {
          d = Math.max(d, exprDepth(link.key))
        } else if (link.kind === "call") {
          d = Math.max(d, listDepth(link.args))
        }
      }
      return 1 + d
    }
  }
}

function listDepth(list: readonly BoundExpr[]): number {
  let d = 0
  for (const e of list) {
    d = Math.max(d, exprDepth(e))
  }
  return d
}

function paramDepth(p: BoundParam): number {
  let d = p.default === undefined ? 0 : exprDepth(p.default)
  if (p.kind === "obj") {
    for (const prop of p.props) {
      d = Math.max(
        d,
        paramDepth(prop.param),
        typeof prop.key === "string" ? 0 : exprDepth(prop.key)
      )
    }
  } else if (p.kind === "arr") {
    for (const el of p.elems) {
      if (el !== null) {
        d = Math.max(d, paramDepth(el))
      }
    }
  }
  return 1 + d
}

function stmtListDepth(list: readonly BoundStmt[]): number {
  let d = 0
  for (const s of list) {
    d = Math.max(d, stmtDepth(s))
  }
  return d
}

function stmtDepth(s: BoundStmt): number {
  switch (s.kind) {
    case "bindParam":
      return (
        1 +
        Math.max(
          paramDepth(s.param),
          s.init === undefined ? 0 : exprDepth(s.init)
        )
      )
    case "assignSlot":
    case "expr":
      return 1 + exprDepth(s.value)
    case "if":
      return (
        1 +
        Math.max(
          exprDepth(s.test),
          stmtListDepth(s.then),
          s.else === undefined ? 0 : stmtListDepth(s.else)
        )
      )
    case "switch": {
      let d = exprDepth(s.disc)
      for (const c of s.cases) {
        d = Math.max(
          d,
          c.test === null ? 0 : exprDepth(c.test),
          stmtListDepth(c.body)
        )
      }
      return 1 + d
    }
    case "forOf":
      return (
        1 +
        Math.max(
          paramDepth(s.param),
          exprDepth(s.iterable),
          stmtListDepth(s.body)
        )
      )
    case "loop":
      return (
        1 +
        Math.max(
          s.test === undefined ? 0 : exprDepth(s.test),
          stmtListDepth(s.update),
          stmtListDepth(s.body)
        )
      )
    case "break":
    case "continue":
      return 1
    case "return":
      return 1 + (s.value === undefined ? 0 : exprDepth(s.value))
  }
}

/** Resolves names to slots and capabilities, producing a `BoundModule`. */
function bind(
  source: string,
  parsed: ParsedModule,
  grantedImports: ReadonlyMap<string, ReadonlySet<string>>,
  implicit?: ReadonlyMap<string, ImportBinding>,
  jsx?: JsxImports,
  jsxFallback?: string
): BoundModule {
  return new Binder(
    source,
    parsed,
    grantedImports,
    implicit,
    jsx,
    jsxFallback
  ).bindModule()
}

export { bind, Binder, isStmtList, LinkState }
export type { FnCtx }
