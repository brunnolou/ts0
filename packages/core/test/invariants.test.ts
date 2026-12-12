import { describe, expect, it, vi } from "vitest"
import { createBudget } from "../src/budget.js"
import {
  errorCategory,
  escapeErrorIdent,
  resolveLimits,
} from "../src/errors.js"
import {
  compile,
  Ts0Error,
  type Arg,
  type Data,
  type HostFn,
  type Ts0ErrorCategory,
  type Ts0ErrorCode,
} from "../src/index.js"
import { parse } from "../src/parse.js"
import { scan } from "../src/scan.js"
import { assertDifferentialParity } from "./helpers/differential.js"

const identity = "export function read(value) { return value }"

function expectCode(run: () => unknown, code: Ts0ErrorCode): Ts0Error {
  try {
    run()
  } catch (error) {
    if (error instanceof Ts0Error) {
      expect(error.code).toBe(code)
      return error
    }
    throw error
  }
  throw new Error(`Expected Ts0Error(${code})`)
}

describe("no ambient authority", () => {
  it.each([
    "Date",
    "Intl",
    "Map",
    "Set",
    "RegExp",
    "Symbol",
    "Promise",
    "fetch",
  ])("does not resolve the host identifier %s", (name) => {
    expectCode(
      () => compile(`export function read() { return typeof ${name} }`),
      "UNKNOWN_IDENTIFIER"
    )
  })

  it("looks up only guest data through computed reads, destructuring, and spread", () => {
    const program = compile(`
      export function read(value, key) {
        const { [key]: direct = null, ...rest } = value
        const copy = { ...value }
        return [value[key] ?? null, direct, Object.keys(rest), Object.keys(copy),
          Object.hasOwn(copy, key), copy[key] ?? null]
      }
    `)
    for (const key of [
      "constructor",
      "__proto__",
      "prototype",
      "toString",
      "hasOwnProperty",
    ]) {
      expect(program.call("read", [{ own: 1 }, key])).toEqual([
        null,
        null,
        ["own"],
        ["own"],
        false,
        null,
      ])
    }
    expect(
      program.call("read", [{ own: 1, constructor: "data" }, "constructor"])
    ).toEqual(["data", "data", ["own"], ["own", "constructor"], true, "data"])
  })

  it("converts guest records without consulting their coercion methods", () => {
    const program = compile(`
      export function read() {
        const value = { toString: () => "sentinel", valueOf: () => 1 }
        return [String(value), Number.isNaN(Number(value))]
      }
      export function implicit() {
        const value = { toString: () => "sentinel", valueOf: () => 1 }
        return \`\${value}\`
      }
    `)
    expect(program.call("read")).toEqual(["[object Object]", true])
    expect(() => program.call("implicit")).toThrow(
      expect.objectContaining({
        code: "TYPE_ERROR",
        message:
          "A template got a record; use one of its fields: toString, valueOf.",
      })
    )
  })

  it("resolves JSX attribute expressions and spreads through the guest value model", () => {
    const program = compile(
      `
      export function view(value) {
        return <div {...value} own={value.constructor ?? null} />
      }
    `,
      { jsx: true }
    )
    expect(program.call("view", [{ id: "sample" }])).toEqual({
      type: "div",
      props: { id: "sample", own: null },
      children: [],
    })
    expectCode(
      () =>
        compile("export const view = () => <div __proto__={null} />", {
          jsx: true,
        }),
      "RESERVED_KEY"
    )
    expectCode(
      () =>
        compile("export const view = () => <div value={document} />", {
          jsx: true,
        }),
      "UNKNOWN_IDENTIFIER"
    )
  })

  it.each([
    "Number",
    "String",
    "Boolean",
    "isFinite",
    "isNaN",
    "parseFloat",
    "parseInt",
    "Number.isFinite",
    "Number.isNaN",
    "Number.isInteger",
    "Number.parseFloat",
    "Number.parseInt",
    "Math.round",
    "Math.floor",
    "Math.ceil",
    "Math.trunc",
    "Math.abs",
    "Math.sign",
    "Math.min",
    "Math.max",
    "Array.isArray",
    "Object.keys",
    "Object.values",
    "Object.entries",
    "Object.fromEntries",
    "Object.hasOwn",
  ])("exposes no prototype members on the %s builtin", (name) => {
    const program = compile(`
      export function read(key) {
        const builtin = ${name}
        return [(builtin.constructor ?? null), (builtin.prototype ?? null), (builtin[key] ?? null)]
      }
    `)
    for (const key of ["__proto__", "call", "apply", "bind"]) {
      expect(program.call("read", [key])).toEqual([null, null, null])
    }
  })

  it.each([
    [
      "string",
      "text",
      [
        "trim",
        "trimStart",
        "trimEnd",
        "slice",
        "substring",
        "startsWith",
        "endsWith",
        "includes",
        "indexOf",
        "lastIndexOf",
        "split",
        "toLowerCase",
        "toUpperCase",
        "padStart",
        "padEnd",
        "repeat",
        "at",
        "charAt",
      ],
    ],
    [
      "array",
      [1],
      [
        "map",
        "filter",
        "find",
        "findIndex",
        "some",
        "every",
        "includes",
        "indexOf",
        "lastIndexOf",
        "slice",
        "concat",
        "join",
        "at",
        "flat",
        "reduce",
        "toSorted",
        "toReversed",
      ],
    ],
  ] as const)(
    "keeps every %s method in call position",
    (_kind, receiver, names) => {
      const program = compile(
        "export function read(value, key) { return value[key] }"
      )
      for (const name of names) {
        expectCode(
          () => program.call("read", [receiver, name]),
          "DISALLOWED_METHOD"
        )
      }
    }
  )

  it.each([
    ["namespace", "namespace Local {}", "UNSUPPORTED_TYPE"],
    [
      "setter",
      "export const read = () => ({ set key(value) {} })",
      "DISALLOWED_SYNTAX",
    ],
  ] as const)("rejects the %s syntax", (_name, source, code) => {
    expectCode(() => compile(source), code)
  })
})

describe("capabilities", () => {
  it.each([
    [
      "compile options",
      Object.defineProperty({}, "jsx", { get: undefined }),
      "INVALID_INPUT",
    ],
    [
      "limits",
      { limits: Object.defineProperty({}, "maxFuel", { get: undefined }) },
      "INVALID_LIMIT",
    ],
    [
      "module grants",
      { imports: Object.defineProperty({}, "host", { get: undefined }) },
      "INVALID_INPUT",
    ],
    [
      "function grants",
      {
        imports: {
          host: Object.defineProperty({}, "read", { get: undefined }),
        },
      },
      "INVALID_INPUT",
    ],
    [
      "implicit grants",
      {
        implicitImports: Object.defineProperty({}, "host", { get: undefined }),
      },
      "INVALID_INPUT",
    ],
    [
      "implicit import names",
      {
        imports: { host: { read: () => 1 } },
        implicitImports: {
          host: Object.defineProperty([], 0, {
            enumerable: true,
            get: undefined,
          }),
        },
      },
      "INVALID_INPUT",
    ],
  ] as const)("rejects an empty accessor in %s", (_kind, options, code) => {
    expectCode(() => compile(identity, options), code)
  })

  it("snapshots explicit and implicit grants before the host mutates their inputs", () => {
    const original = vi.fn((value: Arg) => ({ value: value ?? null }))
    const replacement = vi.fn(() => "replacement")
    const module: Record<string, HostFn> = {
      send: original,
      implicit: original,
      unused: replacement,
    }
    const imports = { host: module }
    const names = ["implicit"]
    const program = compile(
      `
      import { send as dispatch, unused } from "host"
      export function read(value) { return [implicit(value + 1), dispatch(value), dispatch(value)] }
    `,
      { imports, implicitImports: { host: names } }
    )

    Object.assign(module, { send: replacement, implicit: replacement })
    imports.host = {
      send: replacement,
      implicit: replacement,
      unused: replacement,
    }
    names[0] = "unused"

    expect(program.imports).toEqual([
      { module: "host", name: "implicit" },
      { module: "host", name: "send" },
    ])
    expect(program.call("read", [3])).toEqual([
      { value: 4 },
      { value: 3 },
      { value: 3 },
    ])
    expect(original.mock.calls).toEqual([[4], [3], [3]])
    expect(replacement).not.toHaveBeenCalled()
  })
})

describe("input conversion", () => {
  it.each([
    ["extra own property", () => Object.assign([1], { extra: 2 })],
    ["symbol key", () => Object.assign([1], { [Symbol()]: 2 })],
    [
      "non-enumerable index",
      () => Object.defineProperty([1], 0, { enumerable: false }),
    ],
    [
      "accessor index",
      () => Object.defineProperty([], 0, { enumerable: true, get: undefined }),
    ],
  ] as const)(
    "refuses an array with %s as data or as the argument list",
    (_kind, makeArray) => {
      const program = compile(identity)
      expectCode(() => program.call("read", [makeArray()]), "UNSAFE_DATA")
      expectCode(() => program.call("read", makeArray()), "UNSAFE_DATA")
    }
  )

  it.each([
    ["toJSON", "UNSAFE_DATA"],
    ["valueOf", "UNSAFE_DATA"],
    ["toString", "UNSAFE_DATA"],
    ["then", "PROMISE_FORBIDDEN"],
    [Symbol.toPrimitive, "UNSAFE_DATA"],
  ] as const)("rejects a host %s hook without invoking it", (key, code) => {
    const program = compile(identity)
    const hook = vi.fn(() => 1)
    expectCode(
      () => program.call("read", [{ [key]: hook } as unknown as Data]),
      code
    )
    expect(hook).not.toHaveBeenCalled()
  })

  it("rejects a then accessor without invoking it and keeps a then data property", () => {
    const getter = vi.fn(() => 1)
    const program = compile(identity)
    expectCode(
      () =>
        program.call("read", [
          Object.defineProperty({}, "then", { get: getter }),
        ]),
      "UNSAFE_DATA"
    )
    expect(getter).not.toHaveBeenCalled()
    expect(program.call("read", [{ then: "data" }])).toEqual({ then: "data" })
  })

  it("rejects an accessor descriptor with no getter or setter", () => {
    const value = Object.defineProperty({}, "key", {
      enumerable: true,
      get: undefined,
    })
    expectCode(() => compile(identity).call("read", [value]), "UNSAFE_DATA")
  })

  it.each(["get", "set"] as const)(
    "rejects a record with only an accessor %s hook without invoking it",
    (kind) => {
      const hook = vi.fn(() => 1)
      const value = Object.defineProperty({}, "key", {
        enumerable: true,
        [kind]: hook,
      })
      expectCode(() => compile(identity).call("read", [value]), "UNSAFE_DATA")
      expect(hook).not.toHaveBeenCalled()
    }
  )

  it("runs the synchronous import before rejecting its promise result", () => {
    const load = vi.fn((() => Promise.resolve(1)) as unknown as () => Data)
    const program = compile(
      'import { load } from "host"\nexport const read = () => load()',
      {
        imports: { host: { load } },
      }
    )
    expectCode(() => program.call("read"), "PROMISE_FORBIDDEN")
    expect(load).toHaveBeenCalledExactlyOnceWith()
  })
})

describe("output conversion", () => {
  it("returns data even when it contradicts the erased return annotation", () => {
    const program = compile('export function read(): number { return "data" }')
    expect(program.call("read")).toBe("data")
  })

  it("freezes guest arrays without freezing or sharing the host input", () => {
    const input = [[1]]
    const program = compile(identity)
    const output = program.call("read", [input])
    input[0]!.push(2)
    input.push([3])
    expect(output).toStrictEqual([[1]])
    expect(Object.isFrozen(output)).toBe(true)
    expect(program.call("read", [input])).toStrictEqual([[1, 2], [3]])
  })

  it("copies null-prototype host records to plain, frozen output data", () => {
    const input = Object.assign(Object.create(null) as Record<string, Data>, {
      nested: [{ value: 1 }],
    })
    const output = compile(identity).call("read", [input]) as {
      nested: [{ value: number }]
    }
    expect(output).toStrictEqual({ nested: [{ value: 1 }] })
    expect(output).not.toBe(input)
    expect(Object.getPrototypeOf(output)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(output.nested)).toBe(Array.prototype)
    expect(Object.getPrototypeOf(output.nested[0])).toBe(Object.prototype)
    expect(Reflect.set(output.nested[0], "value", 2)).toBe(false)
    expect(Reflect.set(output.nested, 0, { value: 3 })).toBe(false)
    expect(Reflect.set(output, "nested", [])).toBe(false)
  })
})

describe("budget edges", () => {
  it("accepts the source ceiling and rejects one additional character", () => {
    const options = {
      limits: {
        maxSourceLength: 262_144,
        maxFuel: 1_000_000,
        maxMemory: 524_288,
      },
    }
    const source = identity.padEnd(262_144)
    expect(compile(source, options).call("read", [7])).toBe(7)
    expectCode(() => compile(source + " ", options), "SOURCE_LIMIT")
  })

  it("accepts the exact token limit including EOF", () => {
    const limits = { ...resolveLimits(), maxTokens: 10 }
    const source = "export function read() { return 1 }"
    expect(scan(source, limits)).toHaveLength(10)
    expectCode(() => scan(source.replace("1", "+1"), limits), "TOKEN_LIMIT")
  })

  it("accepts the exact AST node limit", () => {
    const limits = { ...resolveLimits(), maxNodes: 3 }
    const parseSource = (source: string) =>
      parse(source, scan(source, limits), limits)
    expect(parseSource("export function read() { return 1 }")).toBeDefined()
    expectCode(
      () => parseSource("export function read() { return +1 }"),
      "SOURCE_LIMIT"
    )
  })

  it.each([
    ["+", 48],
    ["**", 1],
  ] as const)(
    "accepts a %s expression 48 AST nodes deep and rejects depth 49",
    (op, expected) => {
      const expression = (terms: number) =>
        `export function read() { return ${Array(terms).fill("1").join(op)} }`
      expect(compile(expression(48)).call("read")).toBe(expected)
      expectCode(() => compile(expression(49)), "DEPTH_LIMIT")
    }
  )

  it("accepts total stack height 256 and rejects the next unit", () => {
    const budget = createBudget(resolveLimits())
    budget.enterStack(255)
    budget.enterStack(1)
    expect(budget.stackLeft).toBe(0)
    expectCode(() => budget.enterStack(1), "STACK_OVERFLOW")
    budget.leaveStack(1)
    budget.enterStack(1)
    expect(budget.stackLeft).toBe(0)
  })

  it("enforces stack height across recursive guest frames", () => {
    const program = compile(`
      export function read(remaining) {
        return +(remaining === 0 ? 0 : read(remaining - 1))
      }
    `)
    // This expression takes eight stack units per frame.
    expect(program.call("read", [31])).toBe(0)
    expectCode(() => program.call("read", [32]), "STACK_OVERFLOW")
    expect(program.call("read", [31])).toBe(0)
  })

  it("produces a guest value at depth 48 and rejects depth 49", () => {
    const program = compile(`
      export function read(steps) {
        let value = 0
        for (const step of steps) { value = [value] }
        return value
      }
    `)
    let expected: Data = 0
    for (let depth = 0; depth < 48; depth++) {
      expected = [expected]
    }
    expect(program.call("read", [Array(48).fill(0)])).toEqual(expected)
    expectCode(() => program.call("read", [Array(49).fill(0)]), "DEPTH_LIMIT")
  })

  it("spends exactly the configured fuel across iteration and starts fresh after exhaustion", () => {
    const source =
      "export function read(values) { let total = 0; for (const value of values) { total = total + value } return total }"
    const input = [1, 2, 3]
    const { metrics } = compile(source).callWithMetrics("read", [input])
    const program = compile(source, { limits: { maxFuel: metrics.fuelUsed } })
    expect(program.callWithMetrics("read", [input])).toMatchObject({
      value: 6,
      metrics: { fuelUsed: metrics.fuelUsed, maxFuel: metrics.fuelUsed },
    })
    const edge = compile(source, { limits: { maxFuel: metrics.fuelUsed - 1 } })
    expectCode(() => edge.call("read", [input]), "FUEL_EXCEEDED")
    expect(edge.call("read", [[4]])).toBe(4)
  })

  it("accepts an exact ingress memory limit and rejects one additional unit", () => {
    const source = "export function read(value) { return value.length }"
    const input = "x".repeat(128)
    const { metrics } = compile(source).callWithMetrics("read", [input])
    const program = compile(source, {
      limits: { maxMemory: metrics.peakMemory },
    })
    expect(program.callWithMetrics("read", [input])).toMatchObject({
      value: 128,
      metrics: {
        peakMemory: metrics.peakMemory,
        maxMemory: metrics.peakMemory,
      },
    })
    expectCode(() => program.call("read", [`${input}x`]), "MEMORY_LIMIT")
  })

  it("counts only boundary and guest data in the host import's memory budget", () => {
    const source =
      'import { work } from "host"\nexport function read() { return work() }'
    const alloc = vi.fn(() => new Array(1_000).fill(1).length)
    const baseline = compile(source, {
      imports: { host: { work: () => 1_000 } },
    }).callWithMetrics("read")
    const program = compile(source, {
      imports: { host: { work: alloc } },
      limits: {
        maxMemory: Math.max(1, baseline.metrics.peakMemory),
        maxFuel: baseline.metrics.fuelUsed,
      },
    })
    expect(program.callWithMetrics("read")).toMatchObject({
      value: baseline.value,
      metrics: {
        peakMemory: baseline.metrics.peakMemory,
        fuelUsed: baseline.metrics.fuelUsed,
      },
    })
    expect(alloc).toHaveBeenCalledExactlyOnceWith()
  })

  it.each([
    ["String", "String([text, text]).length", "x"],
    ["Object.keys", "Object.keys(text).length", "x", 8],
    ["Object.values", "Object.values(text).length", "x"],
    ["Object.entries", "Object.entries(text).length", "x", 8],
    ["Object.fromEntries", "Object.fromEntries([[text, 1]])[text]", "x"],
    ["Object.hasOwn key coercion", "Object.hasOwn({}, [text, text])", "x"],
    ["parseFloat coercion", "parseFloat([text, text])", "1"],
    ["parseInt coercion", "parseInt([text, text])", "1"],
    ["Number.parseFloat coercion", "Number.parseFloat([text, text])", "1"],
    ["Number.parseInt coercion", "Number.parseInt([text, text])", "1"],
    ["string trim", "text.trim().length", "x"],
    ["string trimStart", "text.trimStart().length", "x"],
    ["string trimEnd", "text.trimEnd().length", "x"],
    ["string slice", "text.slice(0).length", "x"],
    ["string substring", "text.substring(0).length", "x"],
    ["string split", 'text.split("").length', "x"],
    ["string toLowerCase", "text.toLowerCase().length", "İ"],
    ["string toUpperCase", "text.toUpperCase().length", "ﬃ"],
    ["string padStart", '"x".padStart(text.length * 2).length', "x"],
    ["string padEnd", '"x".padEnd(text.length * 2).length', "x"],
    ["string repeat", "text.repeat(2).length", "x"],
    ["string startsWith coercion", "text.startsWith([text, text])", "x"],
    ["string endsWith coercion", "text.endsWith([text, text])", "x"],
    ["string includes coercion", "text.includes([text, text])", "x"],
    ["string indexOf coercion", "text.indexOf([text, text])", "x"],
    ["string lastIndexOf coercion", "text.lastIndexOf([text, text])", "x"],
    ["array map", "values.map(value => value).length"],
    ["array filter", "values.filter(value => value > 0).length"],
    ["array flatMap", "values.flatMap(value => [value, value]).length"],
    [
      "array find callback",
      'values.find(value => "x".repeat(value * values.length).length === 0)',
    ],
    [
      "array findIndex callback",
      'values.findIndex(value => "x".repeat(value * values.length).length === 0)',
    ],
    [
      "array some callback",
      'values.some(value => "x".repeat(value * values.length).length === 0)',
    ],
    [
      "array every callback",
      'values.every(value => "x".repeat(value * values.length).length > 0)',
    ],
    [
      "array reduce callback",
      'values.reduce((text, value) => text + "x".repeat(value), "").length',
    ],
    ["array slice", "values.slice().length"],
    ["array concat", "values.concat(values).length"],
    ["array join", 'values.join("long-separator").length'],
    ["array flat", "[values, values].flat().length"],
    ["array toSorted", "values.toSorted().length"],
    [
      "array toSorted comparator",
      'values.toSorted((a, b) => "x".repeat(a * values.length).length - b).length',
    ],
    ["array toReversed", "values.toReversed().length"],
  ] as const)(
    "meters %s at the memory edge",
    (_name, expression, character?: string, size: number = 32) => {
      const source = `export function read(${character === undefined ? "values" : "text"}) {\n  return ${expression}\n}`
      const input: Data =
        character === undefined ? Array(size).fill(1) : character.repeat(size)
      const baseline = compile(source).callWithMetrics("read", [input])
      const edge = compile(source, {
        limits: { maxMemory: baseline.metrics.peakMemory },
      })
      expect(edge.call("read", [input])).toBe(baseline.value)
      const below = compile(source, {
        limits: { maxMemory: baseline.metrics.peakMemory - 1 },
      })
      const error = expectCode(
        () => below.call("read", [input]),
        "MEMORY_LIMIT"
      )
      expect(error.span?.line).toBe(2)
    }
  )
})

describe("determinism", () => {
  it("enumerates record keys, array indexes and UTF-16 string indexes in JS order", () => {
    assertDifferentialParity(
      `export function read(x) {
        return [Object.keys(x), Object.values(x), Object.entries(x)]
      }`,
      "read",
      [
        [{ z: 0, "12": 1, "2": 2, "01": 3 }],
        [[0, false, ""]],
        ["a🌱b"],
        [false],
      ]
    )
  })

  it("matches JS number formatting at fixed/exponential and signed-zero boundaries", () => {
    assertDifferentialParity(
      `
      export function read(values) {
        return values.map(n => [String(n), \`\${n}\`, "" + n])
      }
    `,
      "read",
      [
        [
          [
            -0,
            Number.MIN_VALUE,
            -1e-7,
            1e-7,
            1e-6,
            1e20,
            1e21,
            1000000000000000100,
            Number.MAX_SAFE_INTEGER,
            Number.MAX_VALUE,
            0.1 + 0.2,
          ],
        ],
      ]
    )
  })

  it("replays the same key ordering and stable sort in repeated calls and fresh programs", () => {
    const source = `
      export function read(value, rows) {
        return [Object.keys({ ...value }), rows.toSorted((a, b) => a.rank - b.rank).map(row => row.id)]
      }
    `
    const args = [
      { z: 0, "12": 1, n: 2, "2": 3, "01": 4 },
      [
        { rank: 1, id: "first" },
        { rank: 0, id: "lowest" },
        { rank: 1, id: "second" },
      ],
    ] as const
    const expected = [
      ["2", "12", "z", "n", "01"],
      ["lowest", "first", "second"],
    ]
    const program = compile(source)
    expect(program.call("read", args)).toEqual(expected)
    expect(program.call("read", [{ y: 1 }, []])).toEqual([["y"], []])
    expect(program.call("read", args)).toEqual(expected)
    expect(compile(source).call("read", args)).toEqual(expected)
  })

  it.each([
    "Math.random()",
    '"x".localeCompare("y")',
    '"x".toLocaleUpperCase()',
  ])("does not expose %s to the guest", (expression) => {
    expectCode(
      () => compile(`export const read = () => ${expression}`).call("read"),
      expression.startsWith("Math") ? "UNKNOWN_IDENTIFIER" : "DISALLOWED_METHOD"
    )
  })
})

describe("isolation", () => {
  it("keeps local bindings and returned state independent across errors, calls, and programs", () => {
    const source = `
      const base = { count: 10 }
      export function read(delta, fail) {
        let count = base.count
        count = count + delta
        if (fail) { return [undefined] }
        return { count, base }
      }
    `
    const first = compile(source)
    const second = compile(source)
    const result = first.call("read", [1, false]) as { base: { count: number } }
    expect(result).toEqual({ count: 11, base: { count: 10 } })
    expect(Reflect.set(result.base, "count", -1)).toBe(false)
    expectCode(() => first.call("read", [100, true]), "UNSAFE_DATA")
    expect(second.call("read", [9, false])).toEqual({
      count: 19,
      base: { count: 10 },
    })
    expect(first.call("read", [1, false])).toEqual({
      count: 11,
      base: { count: 10 },
    })
  })
})

describe("errors", () => {
  it("maps every public error code to its documented category", () => {
    const categories: Record<Ts0ErrorCode, Ts0ErrorCategory> = {
      INVALID_INPUT: "input",
      INVALID_LIMIT: "input",
      SOURCE_LIMIT: "limit",
      SLOT_LIMIT: "limit",
      TOKEN_LIMIT: "limit",
      DEPTH_LIMIT: "limit",
      FUEL_EXCEEDED: "limit",
      MEMORY_LIMIT: "limit",
      EFFECT_LIMIT: "limit",
      STACK_OVERFLOW: "limit",
      SYNTAX_ERROR: "syntax",
      DISALLOWED_SYNTAX: "syntax",
      ASI_HAZARD: "syntax",
      TROJAN_SOURCE: "syntax",
      UNSUPPORTED_TYPE: "type",
      UNKNOWN_IDENTIFIER: "binding",
      ARITY_MISMATCH: "binding",
      DUPLICATE_BINDING: "binding",
      CONST_REASSIGN: "binding",
      CLOSURE_MUTATION: "binding",
      NON_CONSTANT_INIT: "binding",
      MISSING_EXPORT: "binding",
      IMPORT_CYCLE: "binding",
      UNKNOWN_IMPORT: "capability",
      IMPORT_NOT_VALUE: "capability",
      REENTRY_FORBIDDEN: "capability",
      TYPE_ERROR: "runtime",
      RANGE_ERROR: "runtime",
      DISALLOWED_CALL: "runtime",
      DISALLOWED_METHOD: "runtime",
      UNSAFE_DATA: "unsafe-data",
      NON_FINITE_NUMBER: "unsafe-data",
      PROMISE_FORBIDDEN: "unsafe-data",
      CYCLE_DETECTED: "unsafe-data",
      RESERVED_KEY: "unsafe-data",
      INTERNAL_ERROR: "internal",
    }
    for (const entry of Object.entries(categories)) {
      const [code, category] = entry as [Ts0ErrorCode, Ts0ErrorCategory]
      expect(errorCategory(code), code).toBe(category)
      expect(new Ts0Error(code, "sample").category, code).toBe(category)
    }
  })

  it("escapes control characters in diagnostic names", () => {
    const program = compile(identity)
    const key = "sample\n\r\u0000\u007fend"
    const error = expectCode(() => program.call(key), "MISSING_EXPORT")
    expect(error.message).toContain("sample\\x0a\\x0d\\x00\\x7fend")
    expect(error.message).not.toMatch(/[\n\r\u0000\u007f]/)
  })

  it("escapes bidirectional marks in diagnostic names", () => {
    expect(escapeErrorIdent("sample\u200e")).toBe("sample\\u200e")
  })

  it("escapes Unicode format characters and preserves visible letters", () => {
    expect(escapeErrorIdent("café\u061c漢\u200b\u202e\u2069\u{e0001}")).toBe(
      "café\\u061c漢\\u200b\\u202e\\u2069\\u{e0001}"
    )
  })

  it("computes one-based spans across CRLF and Unicode line separators", () => {
    const source = "export function read() {\r\n\u2028  return missing\u2029}"
    expect(
      expectCode(() => compile(source), "UNKNOWN_IDENTIFIER").span
    ).toEqual({
      line: 3,
      column: 10,
    })
  })
})
