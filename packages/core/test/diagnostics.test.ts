import { describe, expect, it } from "vitest"
import { compile, type CompileOptions } from "../src/index.js"

function failure(
  source: string,
  args: readonly unknown[] = [],
  options: CompileOptions = {}
) {
  try {
    compile(source, options).call("f", args as never)
  } catch (error) {
    return error
  }
  return expect.unreachable("Expected a Ts0Error.")
}

function message(
  source: string,
  args: readonly unknown[] = [],
  options: CompileOptions = {}
): string {
  return (failure(source, args, options) as Error).message
}

const guestResult = (detail: string) =>
  `While converting the guest result of "f": ${detail}`

describe("boundary path hints", () => {
  it.each([
    ["0 / 0", "NaN"],
    ["1 / 0", "Infinity"],
    ["-1 / 0", "-Infinity"],
  ])("names the non-finite value %s", (expr, name) => {
    expect(failure(`export function f() { return ${expr} }`)).toMatchObject({
      code: "NON_FINITE_NUMBER",
      message: guestResult(
        `Non-finite number ${name} cannot cross the ts0 boundary.`
      ),
    })
  })

  it("names the path to a nested non-finite number, outermost first", () => {
    expect(
      message(
        "export function f() { return { stats: { rows: [1, { mean: 0 / 0 }] } } }"
      )
    ).toBe(
      guestResult(
        'Non-finite number NaN cannot cross the ts0 boundary at field "stats", field "rows", index 1, field "mean".'
      )
    )
  })

  it("names the path to an undefined array element", () => {
    expect(failure("export function f() { return [undefined] }")).toMatchObject(
      {
        code: "UNSAFE_DATA",
        message: guestResult("Array elements cannot be undefined at index 0."),
      }
    )
    expect(
      message(
        "export function f() { return { rows: [{ y: 1 }, {}].map((r) => [r.y]) } }"
      )
    ).toBe(
      guestResult(
        'Array elements cannot be undefined at field "rows", index 1, index 0.'
      )
    )
  })

  it("names a JSX element's prop or child", () => {
    const options = { jsx: true, imports: { ui: { Card: "card" } } }
    const card = (body: string) =>
      `import { Card } from "ui"\nexport function f() { return ${body} }`
    expect(message(card("<Card title={0 / 0} />"), [], options)).toBe(
      guestResult(
        'Non-finite number NaN cannot cross the ts0 boundary at <card> prop "title".'
      )
    )
    expect(message(card("[<Card>{1}{1 / 0}</Card>]"), [], options)).toBe(
      guestResult(
        "Non-finite number Infinity cannot cross the ts0 boundary at index 0, <card> child 1."
      )
    )
  })

  it("escapes field names in the path", () => {
    expect(
      message('export function f() { return { "a\\u0007b": [-1 / 0] } }')
    ).toBe(
      guestResult(
        'Non-finite number -Infinity cannot cross the ts0 boundary at field "a\\x07b", index 0.'
      )
    )
  })

  it("names the path in a host argument", () => {
    const options = { imports: { svc: { send: () => null } } }
    expect(
      failure(
        'import { send } from "svc"\nexport function f() { send({ a: [1, 0 / 0] }); return 1 }',
        [],
        options
      )
    ).toMatchObject({
      code: "NON_FINITE_NUMBER",
      message:
        'Non-finite number NaN cannot cross the ts0 boundary at field "a", index 1.',
      span: { line: 2, column: 23 },
    })
  })

  it("leaves other conversion errors unchanged", () => {
    expect(message("export function f() { return { a: [() => 1] } }")).toBe(
      "Pass data, not a function at index 0."
    )
  })
})

describe("arity check", () => {
  it("rejects a direct call with too few or too many arguments", () => {
    let error: unknown
    try {
      compile(
        "function mean(sum: number, count: number) { return sum / count }\nexport function f() { return mean(1) }"
      )
    } catch (e) {
      error = e
    }
    expect(error).toMatchObject({
      code: "ARITY_MISMATCH",
      category: "binding",
      message: '"mean" expects 2 arguments (sum, count); got 1.',
      span: { line: 2, column: 30 },
    })
    expect(() =>
      compile(
        "function g(a) { return a }\nexport function f() { return g(1, 2) }"
      )
    ).toThrow('"g" expects 1 argument (a); got 2.')
    expect(() =>
      compile("function g() { return 1 }\nexport function f() { return g(1) }")
    ).toThrow('"g" expects 0 arguments; got 1.')
  })

  it("treats optional and defaulted parameters as a range", () => {
    const g = "function g(a: number, b?: number, c = 1) { return a }\n"
    for (const args of ["1", "1, 2", "1, 2, 3"]) {
      expect(
        compile(`${g}export function f() { return g(${args}) }`).call("f")
      ).toBe(1)
    }
    expect(() => compile(`${g}export function f() { return g() }`)).toThrow(
      '"g" expects 1-3 arguments (a, b?, c?); got 0.'
    )
    expect(() =>
      compile(`${g}export function f() { return g(1, 2, 3, 4) }`)
    ).toThrow("got 4.")
  })

  it("keeps a parameter required when only its pattern has defaults", () => {
    expect(() =>
      compile(
        "function g({ a = 1 }) { return a }\nexport function f() { return g() }"
      )
    ).toThrow('"g" expects 1 argument ({}); got 0.')
    expect(
      compile(
        "function g({ a = 1 } = {}, [b] = [2]) { return a + b }\nexport function f() { return g() }"
      ).call("f")
    ).toBe(3)
    expect(() =>
      compile(
        "function g([a] = [1], b) { return a }\nexport function f() { return g() }"
      )
    ).toThrow('"g" expects 2 arguments ([], b); got 0.')
  })

  it("checks top-level and local const arrows, including forward references", () => {
    expect(() =>
      compile(
        "export function f() { return add(1) }\nconst add = (a: number, b: number) => a + b"
      )
    ).toThrow('"add" expects 2 arguments (a, b); got 1.')
    expect(() =>
      compile(
        "const g = () => add(1)\nconst add = (a, b) => a + b\nexport function f() { return g() }"
      )
    ).toThrow('"add" expects 2 arguments')
    expect(() =>
      compile(
        "export function f() { const add = (a, b) => a + b; return [1].map((x) => add(x)) }"
      )
    ).toThrow('"add" expects 2 arguments (a, b); got 1.')
    expect(() =>
      compile(
        "export function f(x) { if (x) { const one = () => 1; return one(x) } return 0 }"
      )
    ).toThrow('"one" expects 0 arguments; got 1.')
  })

  it("checks guest functions imported from another module", () => {
    for (const lib of [
      "export function mean(sum, count) { return sum / count }",
      "export const mean = (sum, count) => sum / count",
      "const avg = (sum, count) => sum / count\nexport { avg as mean }",
    ]) {
      expect(() =>
        compile(
          'import { mean } from "lib"\nexport function f() { return mean(1) }',
          { modules: { lib } }
        )
      ).toThrow('"mean" expects 2 arguments (sum, count); got 1.')
    }
  })

  it("passes JSX one props object and allows a component without parameters", () => {
    const jsx = { jsx: true }
    expect(
      compile(
        "function Header() { return 1 }\nfunction Card(props) { return props.n }\nconst Item = ({ n }) => n\nexport function f() { return [<Header />, <Card n={2} />, <Item n={3} />] }",
        jsx
      ).call("f")
    ).toEqual([1, 2, 3])
    expect(() =>
      compile(
        "function Row(a, b) { return a }\nexport function f() { return <Row a={1} /> }",
        jsx
      )
    ).toThrow('"Row" expects 2 arguments (a, b); got one JSX props object.')
  })

  it("leaves callbacks, dynamic callees and host calls unchecked", () => {
    const program = compile(
      "function pair(a, b, c) { return [a, b ?? null] }\nexport function f(x) { let g = pair; const h = x ? pair : pair; return [[1].map(pair), g(1), h(2), pair?.(3, 4, 5)] }"
    )
    expect(program.call("f", [1])).toEqual([
      [[1, 0]],
      [1, null],
      [2, null],
      [3, 4],
    ])
    expect(
      compile("export function f(a, b) { return [a, b ?? null] }").call(
        "f",
        [1]
      )
    ).toEqual([1, null])
  })
})

describe("nullish read hints", () => {
  it("names the nullish expression and the record it was read from", () => {
    expect(
      failure("export function f(q) { return q.instances[0] }", [
        { ok: true, matches: [] },
      ])
    ).toMatchObject({
      code: "TYPE_ERROR",
      message:
        "Cannot read properties of undefined (`q.instances` is undefined; `q` has keys: ok, matches; reading '0').",
      span: { line: 1, column: 42 },
    })
  })

  it("names an array's length", () => {
    expect(
      message(
        "export function f(matches) { return matches.matches[0].instanceId }",
        [{ matches: [] }]
      )
    ).toBe(
      "Cannot read properties of undefined (`matches.matches[0]` is undefined; `matches.matches` has length 0; reading 'instanceId')."
    )
  })

  it("names a single nullish read, a member call and null", () => {
    expect(message("export function f(x) { return x.foo }", [])).toBe(
      "Cannot read properties of undefined (`x` is undefined; reading 'foo')."
    )
    expect(
      message("export function f(o) { return o.items.map((x) => x) }", [{}])
    ).toBe(
      "Cannot read properties of undefined (`o.items` is undefined; `o` has keys: none; reading 'map')."
    )
    expect(
      message('export function f(o) { return o["a"].b }', [{ a: null }])
    ).toBe(
      "Cannot read properties of null (`o[\"a\"]` is null; `o` has keys: a; reading 'b')."
    )
  })

  it("names a call result without a parent", () => {
    expect(
      message(
        "function g(o) { return o.a }\nexport function f() { return g({}).b }"
      )
    ).toBe(
      "Cannot read properties of undefined (`g({})` is undefined; reading 'b')."
    )
  })

  it("lists at most eight keys, collapses whitespace and keeps the tail of long code", () => {
    const record = Object.fromEntries(
      "abcdefghij".split("").map((key) => [key, 1])
    )
    expect(
      message(
        "export function f(o) { return o\n  .someLongPropertyName\n  .anotherLongPropertyName.x }",
        [{ someLongPropertyName: record }]
      )
    ).toBe(
      "Cannot read properties of undefined (`...ropertyName .anotherLongPropertyName` is undefined; `o .someLongPropertyName` has keys: a, b, c, d, e, f, g, h; reading 'x')."
    )
  })

  it("escapes keys and code", () => {
    expect(
      message("export function f(o) { return o.a.b }", [{ "k\u0007": 1 }])
    ).toBe(
      "Cannot read properties of undefined (`o.a` is undefined; `o` has keys: k\\x07; reading 'b')."
    )
  })

  it("keeps optional chaining", () => {
    expect(
      compile("export function f(o) { return o?.a?.b }").call("f", [{}])
    ).toBeUndefined()
  })

  it("slices a guest module's own source", () => {
    expect(
      failure(
        'import { read } from "lib"\nexport function f() { return read({ ok: 1 }) }',
        [],
        {
          modules: { lib: "export function read(q) {\n  return q.items[0]\n}" },
        }
      )
    ).toMatchObject({
      message:
        "Cannot read properties of undefined (`q.items` is undefined; `q` has keys: ok; reading '0').",
      span: { module: "lib", line: 2, column: 17 },
    })
  })
})

describe("replacement and typo hints", () => {
  const immutable =
    "Arrays are immutable; use map, filter or flatMap, or [...a, x] if small."

  it.each([
    ["push(1)", immutable],
    ["unshift(1)", immutable],
    ["pop()", immutable],
    ["shift()", immutable],
    ["forEach((x) => x)", "Use for...of."],
    ["sort()", "Use toSorted() to return a new array."],
    ["reverse()", "Use toReversed() to return a new array."],
    ["splice(0, 1)", "Use toSpliced() to return a new array."],
  ])("steers array %s to a replacement", (call, hint) => {
    expect(
      failure(`export function f(a) { return a.${call} }`, [[1]])
    ).toMatchObject({
      code: "DISALLOWED_METHOD",
      message: `Method "${call.split("(")[0]}" is not allowed on array. ${hint}`,
    })
    expect(() => compile(`export function f() { return [1].${call} }`)).toThrow(
      `is not allowed. ${hint}`
    )
  })

  it("lists the array and string methods for other unknown methods", () => {
    expect(message("export function f(a) { return a.fill(0) }", [[]])).toMatch(
      /^Method "fill" is not allowed on array\. Array methods: map, filter, flatMap, .*, toSpliced, with\.$/
    )
    expect(message("export function f(s) { return s.foo() }", ["x"])).toMatch(
      /^Method "foo" is not allowed on string\. String methods: trim, .*, replaceAll, .*, toString\.$/
    )
  })

  it.each([
    ["match", "There is no RegExp; use includes, indexOf or split."],
    ["search", "There is no RegExp; use includes, indexOf or split."],
    ["localeCompare", "Use < or >."],
  ])("steers string %s to a replacement", (method, hint) => {
    expect(
      message(`export function f(s) { return s.${method}("a") }`, ["a"])
    ).toBe(`Method "${method}" is not allowed on string. ${hint}`)
  })

  it("lists the number methods", () => {
    expect(
      message("export function f(n) { return n.toPrecision(2) }", [1])
    ).toBe(
      'Method "toPrecision" is not allowed on number. Number methods: toFixed, toString.'
    )
  })

  it.each([
    [
      "Math.hypot(3, 4)",
      '"Math.hypot" is not an available builtin. Math has: round, floor, ceil, trunc, abs, sign, min, max, sqrt, pow, exp, log, log2, log10, sin, cos, atan2, PI, E.',
    ],
    [
      "Object.assign({}, {})",
      '"Object.assign" is not an available builtin. Use spread: { ...a, ...b }.',
    ],
    [
      "Math.random()",
      '"Math.random" is not an available builtin. There is no randomness in ts0.',
    ],
    [
      "Array.of(1)",
      '"Array.of" is not an available builtin. Array has: isArray, from.',
    ],
  ])("lists namespace members for %s", (expr, text) => {
    expect(() => compile(`export function f() { return ${expr} }`)).toThrow(
      text
    )
  })

  it.each([
    [
      "Date.now()",
      '"Date" is not available; ts0 has no ambient globals; pass values in as arguments.',
    ],
    [
      "globalThis",
      '"globalThis" is not available; ts0 has no ambient globals; pass values in as arguments.',
    ],
    ["Map", '"Map" is not available; use records and arrays.'],
    [
      "structuredClone(1)",
      '"structuredClone" is not available; use records and arrays.',
    ],
    ["JSON.stringify(1)", '"JSON" is not available; return values instead.'],
  ])("explains the absent global in %s", (expr, text) => {
    expect(() => compile(`export function f() { return ${expr} }`)).toThrow(
      expect.objectContaining({ code: "UNKNOWN_IDENTIFIER", message: text })
    )
  })

  it("suggests the nearest name in scope", () => {
    const unknown = (source: string) => {
      try {
        compile(source, { imports: { svc: { fetchRows: () => [] } } })
      } catch (error) {
        return (error as Error).message
      }
      return expect.unreachable()
    }
    expect(unknown("export function f(count) { return cout + 1 }")).toBe(
      'Unknown identifier "cout". Did you mean "count"?'
    )
    expect(
      unknown(
        'import { fetchRows } from "svc"\nexport function f() { return fetchRow() }'
      )
    ).toBe('Unknown identifier "fetchRow". Did you mean "fetchRows"?')
    expect(unknown("export function f() { return Strin(1) }")).toBe(
      'Unknown identifier "Strin". Did you mean "String"?'
    )
    expect(unknown("export function f() { return Mth.max(1) }")).toBe(
      'Unknown identifier "Mth". Did you mean "Math"?'
    )
    expect(unknown("export function f(a) { return b }")).toBe(
      'Unknown identifier "b".'
    )
    expect(unknown("export function f(total) { return quantity }")).toBe(
      'Unknown identifier "quantity".'
    )
    expect(unknown("export function f(total) { totl = 1 }")).toBe(
      'Unknown identifier "totl". Did you mean "total"?'
    )
  })
})

describe("parser repairs", () => {
  it.each([
    [
      "export function f() { return new Box() }",
      '"new" is not supported; use records and arrays, or a host import.',
    ],
    [
      "export function f(o) { delete o.a; return o }",
      '"delete" is not supported; use destructuring rest: const { key, ...rest } = obj.',
    ],
    [
      "enum A { x }",
      "Enums are not supported; use a union of string literals.",
    ],
    [
      "export function f(a) { return a instanceof Array }",
      'The "instanceof" operator is not supported; use typeof or Array.isArray().',
    ],
  ])("names the repair for %s", (source, text) => {
    expect(() => compile(source)).toThrow(text)
  })

  it.each([
    [
      "a top-level function",
      "function Section({ title })\n  const x = 1\n  return x\n}\nexport function f() { return 1 }",
      false,
      'Expected "{" after the parameters of function "Section".',
      { line: 1, column: 28 },
    ],
    [
      "a nested TSX component",
      "export function f() {\n  function Row({ title }: { title: string })\n    return <p>{title}</p>\n  }\n  return 1\n}",
      true,
      'Expected "{" after the parameters of function "Row".',
      { line: 2, column: 45 },
    ],
    [
      "a function expression",
      "export function f() {\n  const g = function (a)\n    return a\n  }\n  return g(1)\n}",
      false,
      'Expected "{" after the parameters of the function.',
      { line: 2, column: 25 },
    ],
    [
      "a header right before the stray brace",
      "function g(a) }\nexport function f() { return 1 }",
      false,
      'Expected "{" after the parameters of function "g".',
      { line: 1, column: 14 },
    ],
  ])(
    "reports a missing body brace at the header of %s",
    (_, source, jsx, text, span) => {
      expect(() => compile(source, { jsx })).toThrow(
        expect.objectContaining({
          code: "SYNTAX_ERROR",
          message: text,
          span,
        })
      )
    }
  )

  it("keeps the stray brace error when every function has a body", () => {
    expect(() =>
      compile("export function f(o) {\n  return o.function(1)\n}\n}")
    ).toThrow(
      expect.objectContaining({
        code: "SYNTAX_ERROR",
        message: 'Unexpected "}".',
        span: { line: 4, column: 1 },
      })
    )
  })

  it("names the TSX generic arrow repair", () => {
    expect(() =>
      compile(
        "const id = <T,>(x: T) => x\nexport function f() { return id(1) }",
        {
          jsx: true,
        }
      )
    ).toThrow(
      expect.objectContaining({
        code: "UNSUPPORTED_TYPE",
        message:
          "Generic arrow functions are not supported; in TSX, write a function declaration: function id<T>(x: T).",
      })
    )
  })
})
