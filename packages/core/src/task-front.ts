import type {
  BoundExpr,
  BoundStmt,
  ParsedExpr,
  ParsedParam,
  ParsedStmt,
} from "./ast.js"
import { Binder, isStmtList, type FnCtx } from "./bind.js"
import { escapeErrorIdent, makeError, type ResolvedLimits } from "./errors.js"
import { Parser } from "./parse.js"
import { scan } from "./scan.js"

const REPAIR = "`const result = await f(...)`, then use `result`"
const OUTSIDE_TASK = `Await only in the exported async task, not in helpers or callbacks: ${REPAIR}.`

const ONLY_TASK =
  "Only an exported task may be async: `export async function name(...)` or `export const name = async (...) => { ... }`."
const NO_ASYNC_CALLBACK = `${ONLY_TASK} Loop with \`for...of\` in the task body instead of an async callback.`
const NO_RETURN_TYPE =
  "Async arrow return type annotations are not supported; use `export async function name(...): T`."

const PREFIX_OPS = new Set(["!", "-", "+", "++", "--"])
const PREFIX_WORDS = ["await", "delete", "typeof", "void"]

class TaskParser extends Parser {
  protected override parseTopLevel(): void {
    const tok = this.cur()
    const fn = this.peek(1)
    if (
      this.isWord(tok, "async") &&
      this.isWord(fn, "function") &&
      !fn.newlineBefore
    ) {
      this.fail("DISALLOWED_SYNTAX", ONLY_TASK, tok)
    }
    super.parseTopLevel()
  }

  protected override parseExport(): void {
    const start = this.cur()
    const next = this.peek(1)
    const fn = this.peek(2)
    if (
      this.isWord(next, "async") &&
      this.isWord(fn, "function") &&
      !fn.newlineBefore
    ) {
      this.pos += 2
      this.functions.push({
        ...this.parseFunctionDecl(true, start),
        task: true,
      })
      return
    }
    if (this.isWord(next, "const") && this.peek(2).kind === "ident") {
      const at = this.pos
      this.pos += 2
      const { name } = this.bindingName()
      if (this.cur().kind === "!" && !this.cur().newlineBefore) {
        this.pos += 1
      }
      if (this.cur().kind === ":") {
        this.pos += 1
        this.skipType()
      }
      if (this.cur().kind === "=" && this.isWord(this.peek(1), "async")) {
        this.pos += 1
        if (this.hasAsyncReturnType()) {
          this.fail("UNSUPPORTED_TYPE", NO_RETURN_TYPE, this.cur())
        }
        if (this.isAsyncArrow()) {
          this.pos += 1
          const arrow = this.parseAssign()
          if (arrow.kind !== "arrow") {
            throw makeError("INTERNAL_ERROR", "Expected an async arrow.")
          }
          this.consumeSemi()
          this.count(start)
          const { body } = arrow
          this.functions.push({
            name,
            exported: true,
            task: true,
            params: arrow.params,
            body: isStmtList(body)
              ? body
              : [{ kind: "return", value: body, offset: body.offset }],
            offset: start.start,
          })
          return
        }
      }
      this.pos = at
    }
    super.parseExport()
  }

  protected override parseAssign(): ParsedExpr {
    const tok = this.cur()
    if (
      this.isWord(tok, "async") &&
      (this.isAsyncArrow() || this.hasAsyncReturnType())
    ) {
      return this.fail("DISALLOWED_SYNTAX", NO_ASYNC_CALLBACK, tok)
    }
    return super.parseAssign()
  }

  /** At `async`, detects `async (...): T =>`, which isAsyncArrow misses. */
  private hasAsyncReturnType(): boolean {
    const open = this.peek(1)
    return (
      this.colonCtx === 0 &&
      open.kind === "(" &&
      !open.newlineBefore &&
      this.at(this.closeOf(this.pos + 1) + 1).kind === ":"
    )
  }

  protected override parseUnaryOperand(): ParsedExpr {
    const start = this.cur()
    if (!this.isWord(start, "await")) {
      return super.parseUnaryOperand()
    }
    this.pos++
    const next = this.cur()
    // Keeps nested prefixes out of the operand, so parsing never recurses.
    const operand =
      PREFIX_OPS.has(next.kind) ||
      PREFIX_WORDS.some((word) => this.isWord(next, word))
        ? undefined
        : super.parseUnaryOperand()
    if (
      operand === undefined ||
      operand.awaitOffset !== undefined ||
      operand.kind !== "chain" ||
      operand.base.kind !== "ident" ||
      operand.base.awaitOffset !== undefined ||
      operand.links.length !== 1 ||
      operand.links[0]?.kind !== "call" ||
      operand.links[0].optional
    ) {
      return this.fail(
        "DISALLOWED_SYNTAX",
        `Await a direct call to a named effect: ${REPAIR}.`,
        start
      )
    }
    return this.expr({ ...operand, awaitOffset: start.start }, this.d(operand))
  }
}

class TaskBinder extends Binder {
  private inTask = false

  protected override bindFunction(
    params: readonly ParsedParam[],
    body: readonly ParsedStmt[] | ParsedExpr,
    parent: FnCtx | null,
    name: string,
    offset: number,
    id: number
  ): void {
    const wasTask = this.inTask
    this.inTask = this.parsed.functions[id]?.task === true
    try {
      super.bindFunction(params, body, parent, name, offset, id)
    } finally {
      this.inTask = wasTask
    }
  }

  protected override resolve(
    name: string,
    offset: number,
    ctx: FnCtx | null,
    jsxTag?: string
  ) {
    const binding = super.resolve(name, offset, ctx, jsxTag)
    if (binding.kind === "fn" && this.parsed.functions[binding.fnId]?.task) {
      return this.fail(
        "DISALLOWED_CALL",
        "Run task exports from the host.",
        offset
      )
    }
    return binding
  }

  protected override bindExpr(expr: ParsedExpr, ctx: FnCtx | null): BoundExpr {
    if (expr.awaitOffset !== undefined) {
      return this.fail(
        "DISALLOWED_SYNTAX",
        this.inTask
          ? `Move this await into its own statement: ${REPAIR}.`
          : OUTSIDE_TASK,
        expr.awaitOffset
      )
    }
    return super.bindExpr(expr, ctx)
  }

  protected override bindChain(
    expr: Extract<ParsedExpr, { kind: "chain" }>,
    ctx: FnCtx | null
  ): BoundExpr {
    const { base } = expr
    if (
      base.kind === "ident" &&
      this.resolve(base.name, base.offset, ctx, base.jsxTag).kind === "import"
    ) {
      const name = escapeErrorIdent(base.name)
      return this.fail(
        "DISALLOWED_CALL",
        `\`${name}\` is an effect: await it as its own statement: \`const r = await ${name}(...)\`, then use \`r\`.`,
        base.offset
      )
    }
    return super.bindChain(expr, ctx)
  }

  private bindAwait(expr: ParsedExpr, ctx: FnCtx): BoundExpr {
    if (!this.inTask) {
      return this.fail("DISALLOWED_SYNTAX", OUTSIDE_TASK, expr.awaitOffset!)
    }
    if (
      expr.kind !== "chain" ||
      expr.base.kind !== "ident" ||
      expr.base.jsxTag !== undefined ||
      this.resolve(expr.base.name, expr.base.offset, ctx).kind !== "import"
    ) {
      return this.fail(
        "DISALLOWED_CALL",
        `Await only a direct call to an imported effect: ${REPAIR}.`,
        expr.awaitOffset!
      )
    }
    return super.bindChain(expr, ctx)
  }

  protected override bindStmt(
    stmt: ParsedStmt,
    ctx: FnCtx,
    out: BoundStmt[]
  ): void {
    const mark = { awaitCall: true, offset: stmt.offset } as const
    switch (stmt.kind) {
      case "decl":
        if (stmt.init?.awaitOffset !== undefined) {
          const init = this.bindAwait(stmt.init, ctx)
          out.push({
            ...mark,
            kind: "bindParam",
            param: this.buildParam(stmt.param, ctx),
            init,
          })
          return
        }
        break
      case "assign":
        if (stmt.value.awaitOffset !== undefined) {
          const value = this.bindAwait(stmt.value, ctx)
          out.push({
            ...mark,
            kind: "assignSlot",
            slot: this.resolveAssignTarget(stmt.name, stmt.offset, ctx),
            value,
          })
          return
        }
        break
      case "return":
      case "expr":
        if (stmt.value?.awaitOffset !== undefined) {
          out.push({
            ...mark,
            kind: stmt.kind,
            value: this.bindAwait(stmt.value, ctx),
          })
          return
        }
        break
    }
    super.bindStmt(stmt, ctx, out)
  }
}

function bindTask(
  source: string,
  limits: ResolvedLimits,
  jsx: boolean,
  grants: ReadonlyMap<string, ReadonlySet<string>>
) {
  const parsed = new TaskParser(
    source,
    scan(source, limits, jsx),
    limits,
    jsx
  ).parseModule()
  const bound = new TaskBinder(source, parsed, grants).bindModule()
  const exports = new Map(
    [...bound.exportFnIds].filter(([, id]) => parsed.functions[id]?.task)
  )
  return { bound, exports }
}

export { bindTask }
