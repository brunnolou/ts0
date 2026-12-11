import { describe, expect, it, vi } from "vitest"
import {
  compile,
  currentCallSpan,
  Ts0Error,
  type CompileOptions,
} from "../src/index.js"
import { compileAsync } from "../src/async.js"
import { compilePreview } from "../src/source.js"
import { normalizeNativeError } from "../src/vm.js"

const entry =
  'import { run } from "lib"; export function main(x) { return run(x) }'
const identity = "export function run(x) { return x }"
const fromLibrary = (lib: string, options?: CompileOptions) =>
  compile(entry, { ...options, modules: { lib, ...options?.modules } })

describe("static guest modules", () => {
  it("binds a diamond once, keeps private names local and resolves host aliases globally", () => {
    const modules = {
      left: 'import { mix } from "base"; import { scale } from "z"; const n = 1; export function run(x) { return scale(mix(x) + n) }',
      right:
        'import { mix as run } from "base"; const n = 2; export function other(x) { return run(x) + n }',
      base: 'import { scale as double } from "z"; import { offset } from "a"; const n = 3; const local = x => double(x) + offset() + n; export { local as mix }',
      unused: "this is not guest syntax",
    }
    const source =
      'import { run } from "left"; import { other } from "right"; export function main(x) { return [run(x), other(x)] }'
    const imports = {
      z: { scale: (x: unknown) => Number(x) * 2 },
      a: { offset: () => 1 },
    }
    for (const registry of [
      modules,
      Object.fromEntries(Object.entries(modules).reverse()),
    ]) {
      const program = compile(source, { modules: registry, imports })
      expect(program.exports).toEqual(["main"])
      expect(program.modules).toEqual(["base", "left", "right"])
      expect(Object.isFrozen(program.modules)).toBe(true)
      expect(program.imports).toEqual([
        { module: "a", name: "offset" },
        { module: "z", name: "scale" },
      ])
      expect(program.call("main", [4])).toEqual([26, 14])
      expect(() => program.call("mix")).toThrowError(
        expect.objectContaining({ code: "MISSING_EXPORT" })
      )
    }
  })

  it("preserves imported function identity, lexical shadowing and closures across calls", () => {
    const program = compile(
      `
      import { plus, same as isSame } from "lib";
      export function run(x) {
        const shadow = (plus) => plus * 3
        return [isSame(plus), shadow(x), [x].map(plus), plus(x)]
      }`,
      {
        modules: {
          lib: `
        const n = 1
        export const plus = x => x + n
        export function same(f) { return plus === f }
      `,
        },
      }
    )
    for (const x of [3, 10, 3]) {
      expect(program.call("run", [x])).toEqual([true, x * 3, [x + 1], x + 1])
    }
  })

  it("snapshots library text and permits a host to pin or fork it independently", () => {
    const modules = { lib: identity }
    const pinned = compile(entry, { modules })
    modules.lib = "export const run = x => x + 1"
    expect(compile(entry, { modules }).call("main", [7])).toBe(8)
    expect(pinned.call("main", [7])).toBe(7)
    expect(
      compile(entry.replace('"lib"', '"fork"'), {
        modules: { ...modules, fork: identity },
      }).call("main", [7])
    ).toBe(7)
  })

  it.each([
    [
      'import { nope } from "lib"; export const main = () => 1',
      { lib: identity },
      "MISSING_EXPORT",
    ],
    [
      'import { run } from "missing"; export const main = () => 1',
      { lib: identity },
      "UNKNOWN_IMPORT",
    ],
    [
      entry,
      { lib: 'import { run as self } from "lib"; ' + identity },
      "IMPORT_CYCLE",
    ],
    [
      entry,
      {
        lib: 'import { f } from "child"; ' + identity,
        child: 'import { run } from "lib"; export const f = () => 0',
      },
      "IMPORT_CYCLE",
    ],
    [
      entry,
      {
        lib: 'import { f } from "child"; export { f as run }',
        child: "export const f = () => 1",
      },
      "MISSING_EXPORT",
    ],
    [entry, { lib: "const n = 1; export { n as run }" }, "MISSING_EXPORT"],
    [entry, { lib: "let n = 1; " + identity }, "DISALLOWED_SYNTAX"],
    [
      entry,
      {
        lib: 'import { external } from "host"; export const run = () => external',
      },
      "IMPORT_NOT_VALUE",
    ],
    [
      entry,
      { lib: "const n = 1; export const run = () => { n = 2; return n }" },
      "CONST_REASSIGN",
    ],
    [
      entry,
      { lib: "export function run(x) { return main(x) }" },
      "UNKNOWN_IDENTIFIER",
    ],
    [
      'import { run } from "lib"; const run = () => 0;',
      { lib: identity },
      "DUPLICATE_BINDING",
    ],
  ] as const)(
    "rejects invalid linkage or bindings (%#)",
    (source, modules, code) => {
      expect(() =>
        compile(source, { modules, imports: { host: { external: () => 1 } } })
      ).toThrowError(expect.objectContaining({ code }))
    }
  )

  it("checks empty imports for unknown modules and cycles", () => {
    expect(() => compile('import {} from "unknown"')).toThrowError(
      expect.objectContaining({ code: "UNKNOWN_IMPORT" })
    )
    expect(() => fromLibrary('import {} from "lib"; ' + identity)).toThrowError(
      expect.objectContaining({ code: "IMPORT_CYCLE" })
    )
  })

  it("erases type-only edges", () => {
    const lib =
      'import { type X } from "lib"; import type { Y } from "missing"; ' +
      identity
    expect(fromLibrary(lib).modules).toEqual(["lib"])
  })

  it("bounds and validates the registry before parsing or calling accessors", () => {
    const get = vi.fn(() => identity)
    for (const modules of [
      Object.defineProperty({}, "lib", { get, enumerable: true }),
      Object.defineProperty({}, "lib", { get }),
      { [Symbol()]: identity },
      { lib: 42 },
      [],
      null,
      { "": "" },
      { "a\0b": "" },
      { ["x".repeat(257)]: "" },
      { ["__proto__"]: "" },
      Object.create({ lib: identity }),
      { host: identity },
    ]) {
      expect(() =>
        compile("(", {
          modules: modules as CompileOptions["modules"],
          imports: { host: {} },
        })
      ).toThrowError(
        expect.objectContaining({
          code: expect.stringMatching(/^(INVALID_INPUT|RESERVED_KEY)$/),
        })
      )
    }
    expect(get).not.toHaveBeenCalled()
    const sources = Object.fromEntries(
      Array.from({ length: 65 }, (_, i) => [String(i), ""])
    )
    expect(() => compile("", { modules: sources })).toThrowError(
      expect.objectContaining({ code: "SOURCE_LIMIT" })
    )
    expect(() => compileAsync("", { modules: {} } as never)).toThrowError()
  })

  it("counts source once per reachable module, including unused value imports", () => {
    const source =
      'import { f } from "a"; import { f as g } from "b"; export const main = () => 0'
    const dependency =
      'import { run } from "lib"; export const f = () => run(0)'
    const modules = {
      a: dependency,
      b: dependency,
      lib: identity,
      unused: " ".repeat(1000),
    }
    const length = source.length + 2 * dependency.length + identity.length
    expect(
      compile(source, { modules, limits: { maxSourceLength: length } }).modules
    ).toEqual(["a", "b", "lib"])
    expect(() =>
      compile(source, { modules, limits: { maxSourceLength: length - 1 } })
    ).toThrowError(expect.objectContaining({ code: "SOURCE_LIMIT" }))
  })

  it("charges initialization to one budget for the entire graph", () => {
    const lib = "const a = [1,2,3,4]; " + identity
    const source = "const a = [1,2,3,4]; " + entry
    for (const [limits, code] of [
      [{ maxMemory: 10 }, "MEMORY_LIMIT"],
      [{ maxFuel: 10 }, "FUEL_EXCEEDED"],
    ] as const) {
      expect(() => compile(lib, { limits })).not.toThrow()
      expect(() => compile(source, { modules: { lib }, limits })).toThrowError(
        expect.objectContaining({ code })
      )
    }
  })

  it("shares fuel, memory and stack across module calls", () => {
    const lib = "export function run(x) { return [x,x,x,x].map(y => y + 1) }"
    const source =
      'import { run } from "lib"; export function main(x) { return [run(x),run(x)] }'
    const modules = { lib }
    const { metrics } = compile(source, { modules }).callWithMetrics(
      "main",
      [1]
    )
    for (const [limits, code] of [
      [{ maxFuel: metrics.fuelUsed - 1 }, "FUEL_EXCEEDED"],
      [{ maxMemory: metrics.peakMemory - 1 }, "MEMORY_LIMIT"],
    ] as const) {
      expect(compile(lib, { limits }).call("run", [1])).toEqual([2, 2, 2, 2])
      expect(() =>
        compile(source, { modules, limits }).call("main", [1])
      ).toThrowError(expect.objectContaining({ code }))
    }
    const chain = Object.fromEntries(
      Array.from({ length: 64 }, (_, i) => [
        String(i),
        i === 63
          ? identity
          : `import { run as next } from "${i + 1}"; export function run(x) { return next(x) + 1 }`,
      ])
    )
    expect(() =>
      compile(entry.replace('"lib"', '"0"'), { modules: chain }).call(
        "main",
        [0]
      )
    ).toThrowError(
      expect.objectContaining({
        code: "STACK_OVERFLOW",
        span: {
          module: expect.any(String),
          line: 1,
          column: expect.any(Number),
        },
      })
    )
  })

  it("attributes parse, bind, initialization and callback body errors to their own file", () => {
    for (const [lib, code] of [
      ["\nexport const run = () => )", "SYNTAX_ERROR"],
      ["\nexport const run = () => absent", "UNKNOWN_IDENTIFIER"],
      ["\nconst { x } = null; " + identity, "TYPE_ERROR"],
    ] as const) {
      expect(() => fromLibrary(lib)).toThrowError(
        expect.objectContaining({
          code,
          span: { module: "lib", line: 2, column: expect.any(Number) },
        })
      )
    }
    const source =
      'import { run } from "lib";\nexport const main = () => [0].map(run)'
    expect(() =>
      compile(source, {
        modules: { lib: "\n\nexport const run = x => x.missing()" },
      }).call("main")
    ).toThrowError(
      expect.objectContaining({
        span: { module: "lib", line: 3, column: expect.any(Number) },
      })
    )
    const localCallback =
      'import { run } from "lib";\nexport const main = () => run(x => x.missing())'
    expect(() =>
      compile(localCallback, {
        modules: { lib: "export const run = f => [1].map(f)" },
      }).call("main")
    ).toThrowError(
      expect.objectContaining({ span: { line: 2, column: expect.any(Number) } })
    )
  })

  it("preserves host call sites, exceptions and reentry protection through a library", () => {
    const source =
      'import { read } from "svc";\nexport function run(x) { return read() }'
    const span = { module: "lib", line: 2, column: 33 }
    const call = (read: () => unknown) =>
      fromLibrary(source, {
        imports: { svc: { read: read as () => string } },
      }).call("main")
    expect(call(() => currentCallSpan())).toEqual(span)
    expect(currentCallSpan()).toBeUndefined()
    expect(() => call(() => Promise.resolve(0))).toThrowError(
      expect.objectContaining({ code: "PROMISE_FORBIDDEN", span })
    )
    expect(() => call(() => NaN)).toThrowError(
      expect.objectContaining({ code: "NON_FINITE_NUMBER", span })
    )
    const error = new Ts0Error("TYPE_ERROR", "from the host")
    let caught: unknown
    try {
      call(() => {
        throw error
      })
    } catch (e) {
      caught = e
    }
    expect(caught).toBe(error)
    expect(() => call(() => compile(""))).toThrowError(
      expect.objectContaining({ code: "REENTRY_FORBIDDEN" })
    )
  })

  it("limits the preview fallback to unfinished entry source", () => {
    const source =
      'import { Card } from "cards"; export const View = () => <Card/>'
    expect(() =>
      compilePreview(source, {
        jsx: true,
        jsxFallback: "loading",
        modules: { cards: "export const Card = () => <Missing/>" },
      })
    ).toThrowError(
      expect.objectContaining({
        code: "UNKNOWN_IDENTIFIER",
        span: { module: "cards", line: 1, column: expect.any(Number) },
      })
    )
  })

  it("suggests host imports and keeps host-grant wording when modules are supplied", () => {
    expect(() =>
      compile(
        'import { clamp } from "@host/mat"; export const main = () => clamp(1)',
        {
          imports: { "@host/math": { clamp: (x: unknown) => Number(x) } },
          modules: { "lib:ui": identity },
        }
      )
    ).toThrowError(/Did you mean "@host\/math"\?/)

    expect(() =>
      compile(
        'import { charge } from "app:billing"; export const main = () => charge()',
        {
          imports: { "@host/math": { clamp: (x: unknown) => Number(x) } },
          modules: { "lib:ui": identity },
        }
      )
    ).toThrowError(/Ask the host for "charge" from "app:billing"/)
  })

  it("attributes a native RangeError in a library to that library module", () => {
    const normalized = normalizeNativeError(
      new RangeError("Maximum call stack size exceeded"),
      { text: "\nexport function run() { return 1 }", module: "lib" },
      1
    )
    expect(normalized).toMatchObject({
      code: "STACK_OVERFLOW",
      span: { module: "lib", line: 2, column: 1 },
    })
  })
})
