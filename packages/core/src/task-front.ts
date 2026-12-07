import type {
  BoundExpr,
  BoundStmt,
  ParsedExpr,
  ParsedParam,
  ParsedStmt,
} from "./ast.js"
import { Binder, type FnCtx } from "./bind.js"
import type { ResolvedLimits } from "./errors.js"
import { Parser } from "./parse.js"
import { scan } from "./scan.js"

class TaskParser extends Parser {
  protected override parseExport(): void {
    const async = this.peek(1)
    const fn = this.peek(2)
    if (
      this.isWord(async, "async") &&
      this.isWord(fn, "function") &&
      !fn.newlineBefore
    ) {
      const start = this.cur()
      this.pos += 2
      this.functions.push({
        ...this.parseFunctionDecl(true, start),
        task: true,
      })
      return
    }
    super.parseExport()
  }

  protected override parseUnary(): ParsedExpr {
    const start = this.cur()
    if (!this.isWord(start, "await")) {
      return super.parseUnary()
    }
    this.pos++
    const operand = super.parseUnary()
    if (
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
        "Await a direct call to a named effect.",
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
        "Use await as a whole statement value in an exported async task.",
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
      return this.fail(
        "DISALLOWED_CALL",
        "Await each host effect directly in the exported async task.",
        base.offset
      )
    }
    return super.bindChain(expr, ctx)
  }

  private bindAwait(expr: ParsedExpr, ctx: FnCtx): BoundExpr {
    if (!this.inTask) {
      return this.fail(
        "DISALLOWED_SYNTAX",
        "Move await into an exported async task.",
        expr.awaitOffset!
      )
    }
    if (
      expr.kind !== "chain" ||
      expr.base.kind !== "ident" ||
      expr.base.jsxTag !== undefined ||
      this.resolve(expr.base.name, expr.base.offset, ctx).kind !== "import"
    ) {
      return this.fail(
        "DISALLOWED_CALL",
        "Await a direct call to a named effect.",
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
