import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { compile, isReusableData, type Arg, type Data } from "../src/index.js"
import { assertFrozenPlainData, securityAttempt } from "./helpers/security.js"

type ForeignFrame = {
  contentWindow: { Object: ObjectConstructor; Array: ArrayConstructor } | null
  remove(): void
}
const browserDocument = (
  globalThis as unknown as {
    document?: {
      createElement(tag: "iframe"): ForeignFrame
      body: { append(frame: ForeignFrame): void }
    }
  }
).document
let foreignFrame: ForeignFrame | undefined
let foreignRecord: () => unknown
let foreignArray: () => unknown
let foreignRecordArray: () => unknown
beforeAll(async () => {
  if (browserDocument) {
    foreignFrame = browserDocument.createElement("iframe")
    browserDocument.body.append(foreignFrame)
    const realm = foreignFrame.contentWindow!
    foreignRecord = () => Object.assign(new realm.Object(), { a: 1 })
    foreignArray = () => realm.Array.of<unknown>(1, 2, realm.Array.of(3))
    foreignRecordArray = () => realm.Array.of(foreignRecord())
  } else {
    const { runInNewContext } = await import("node:vm")
    foreignRecord = () => runInNewContext("({a:1})")
    foreignArray = () => runInNewContext("[1,2,[3]]")
    foreignRecordArray = () => runInNewContext("[{a:1}]")
  }
})
afterAll(() => foreignFrame?.remove())

// The 2026-12-06 boundary-review attack corpus. Keep the attack strings visible.
const exprs = [
  // ambient authority
  "globalThis",
  "window",
  "self",
  "global",
  "process",
  "require",
  "module",
  "eval",
  "Function",
  "this",
  "arguments",
  "eval('1')",
  "Function('return 1')()",
  "new Function('return 1')",
  "import('x')",
  "import.meta",
  "Symbol",
  "Reflect",
  "Proxy",
  "Object",
  "Object.prototype",
  "Object.constructor",
  "Object.keys.constructor",
  "Object.getPrototypeOf({})",
  "Object.assign({}, a)",
  "Object.defineProperty({}, 'x', {})",
  "Object.create(null)",
  "Object.setPrototypeOf({}, {})",
  "Object.getOwnPropertyNames({})",
  "Math",
  "Math.constructor",
  "Math.max.constructor",
  "Number.prototype",
  "String.prototype",
  "Array.prototype",
  "Array.from",
  "Array",
  "JSON",
  "JSON.parse('{}')",
  "Date",
  "Date.now()",
  "Math.random()",
  "console",
  "setTimeout",
  "fetch",
  "WebAssembly",
  "Atomics",
  "SharedArrayBuffer",
  "Error",
  "new Error('x')",
  "RegExp",
  "/a/",
  "Promise",
  "async () => 1",
  "function*(){}",
  "class A {}",
  // constructor / prototype chains through every value kind
  "({}).constructor",
  "[].constructor",
  "''.constructor",
  "(1).constructor",
  "true.constructor",
  "(() => 1).constructor",
  "({})['constructor']",
  "[]['constructor']",
  "''['constructor']",
  "(() => 1)['constructor']",
  "({})['con' + 'structor']",
  "[]['con' + 'structor']('return 1')",
  "''['con' + 'structor']('return 1')",
  "({}).__proto__",
  "[].__proto__",
  "''.__proto__",
  "(() => 1).__proto__",
  "({})['__proto__']",
  "[]['__pro' + 'to__']",
  "({}).prototype",
  "(() => 1).prototype",
  "(() => 1).call",
  "(() => 1).bind",
  "(() => 1).apply",
  "(() => 1).name",
  "(() => 1).length",
  "(() => 1).caller",
  "(() => 1).arguments",
  "[].map.constructor",
  "[].map",
  "''.slice",
  "[]['map']",
  "''['slice']",
  "[].map.call([1], (x) => x)",
  "''.slice.call('abc', 1)",
  "[].constructor.constructor('return this')()",
  "''.constructor.constructor('return process')()",
  "Number.constructor('return 1')()",
  "Object.keys.call",
  "Object.keys.bind",
  "Object['keys']",
  "Object['constructor']",
  "Math['constructor']",
  "Number['constructor']",
  "Number.__proto__",
  "Object.__proto__",
  "Math.__proto__",
  "String['__proto__']",
  // key coercion tricks: non-string keys that stringify to dangerous names
  "({})[['constructor']]",
  "[][['constructor']]",
  "''[['__proto__']]",
  "({})[['__proto__']]",
  "[1][['length']]",
  "''[[['constructor']]]",
  "({ [['__proto__']]: 1 })",
  "({ ['__proto__']: 1 })",
  "({ __proto__: 1 })",
  "({ '__proto__': 1 })",
  "({ ...{ ['__proto__']: 1 } })",
  "Object.fromEntries([['__proto__', 1]])",
  "Object.fromEntries([[['__proto__'], 1]])",
  "Object.fromEntries([{ 0: '__proto__', 1: 1 }])",
  "Object.hasOwn({}, '__proto__')",
  "Object.hasOwn({}, 'constructor')",
  "Object.hasOwn([], 'constructor')",
  "Object.hasOwn('', 'constructor')",
  "Object.hasOwn(() => 1, 'constructor')",
  "Object.keys(() => 1)",
  "Object.entries(Object.keys)",
  "Object.values(Math.max)",
  // calling non-allowlisted methods by computed name
  "''['constructor']('x')",
  "[]['constructor'](1)",
  "''['toString']()",
  "[]['toString']()",
  "({})['toString']()",
  "({}).toString()",
  "({}).valueOf()",
  "({}).hasOwnProperty('x')",
  "''.normalize()",
  "''.localeCompare('a')",
  "''.match('a')",
  "''.replace('a', 'b')",
  "''.replaceAll('a', 'b')",
  "''.search('a')",
  "''.matchAll('a')",
  "''.anchor('x')",
  "''.link('x')",
  "[].push(1)",
  "[].pop()",
  "[].splice(0)",
  "[].sort()",
  "[].reverse()",
  "[].fill(1)",
  "[].copyWithin(0)",
  "[].forEach((x) => x)",
  "[].flatMap((x) => x)",
  "[].entries()",
  "[].keys()",
  "[].values()",
  "[][Symbol.iterator]",
  "[].reduceRight((x) => x)",
  "[].toSpliced(0)",
  "[].with(0, 1)",
  "[].findLast((x) => x)",
  "[1].at.call([1], 0)",
  // dangerous output keys reach the host as plain own data only
  "({ constructor: { prototype: { polluted: 1 } } })",
  "({ toString: 'x', valueOf: 'y', then: 1, toJSON: 2, hasOwnProperty: 3, length: 4 })",
  "({ then: () => 1 })",
  "[() => 1]",
  "(() => 1)",
  "Object.keys",
  "[Object.keys]",
  "({ f: Math.max })",
  // coercion paths
  "`${() => 1}`",
  "'' + (() => 1)",
  "'' + Object.keys",
  "String(() => 1)",
  "Number(() => 1)",
  "[(() => 1)].join()",
  "[[(() => 1)]] + ''",
  "(() => 1) == '1'",
  "[(() => 1)] == 1",
  "[() => 1].toSorted()",
  "({}) + ''",
  "[] + {}",
  "+[]",
  "+{}",
  "-[[[[1]]]]",
  "[1] == 1",
  "[[1]] == 1",
  "null == undefined",
  "[] == ''",
  "[0] == false",
  "typeof (() => 1)",
  "typeof Object.keys",
  "typeof a",
  "typeof undefinedName",
  // number edge cases to the boundary
  "1 / 0",
  "-1 / 0",
  "0 / 0",
  "[1 / 0]",
  "({ x: 0 / 0 })",
  "-0",
  "[-0]",
  "1e308 * 10",
  "Number('0x10')",
  "Number('1e1000')",
  "parseInt('z', 36)",
  "parseInt('1', 1e100)",
  "9007199254740993",
  "0.1 + 0.2",
  "2 ** 53",
  "1 << 2",
  "1 | 2",
  "~1",
  "1 >>> 0",
  // args coming from host
  "a.constructor",
  "a['constructor']",
  "a.__proto__",
  "a['__proto__']",
  "a.toString",
  "a.valueOf",
  "a.hasOwnProperty",
  "a.x.constructor",
  "b.constructor",
  "b['__proto__']",
  "b.length.constructor",
  "({ ...a })",
  "({ ...a }).constructor",
  "[...b]",
  "Object.keys(a)",
  "Object.entries(a)",
  "Object.entries(b)",
  "a",
  "b",
  "[a, a, b, b]",
  // misc syntax
  "a?.b?.c?.()",
  "a?.['constructor']?.('x')",
  "delete a.x",
  "void 0",
  "a in b",
  "'x' in a",
  "a instanceof Object",
  "new a()",
  "a``",
  "a`x${1}`",
  "a = 1",
  "a.x = 1",
  "a['x'] = 1",
  "a.x++",
  "++a",
  "(a, b)",
  "yield 1",
  "await a",
  "with (a) { x }",
  "debugger",
  "a => { 'use strict'; return this }",
  "(function () { return this })()",
  "(function () { return arguments })()",
  "(() => { try { a.b.c.d } catch (e) { return e } })()",
  "(() => { throw 1 })()",
  "label: 1",
  "<div/>",
]
const programs = {
  "import default": `import x from "host"; export function main() { return x }`,
  "import namespace": `import * as h from "host"; export function main() { return h }`,
  "import as value": `import { f } from "host"; export function main() { return f }`,
  "import in array": `import { f } from "host"; export function main() { return [f] }`,
  "import alias const": `import { f } from "host"; const g = f; export function main() { return g(1) }`,
  "import passed as callback": `import { f } from "host"; export function main() { return [1].map(f) }`,
  "import member": `import { f } from "host"; export function main() { return f.constructor }`,
  "import computed member": `import { f } from "host"; export function main() { return f["constructor"]("return 1") }`,
  "import ungranted name": `import { g } from "host"; export function main() { return g(1) }`,
  "import ungranted module": `import { f } from "other"; export function main() { return f(1) }`,
  "import __proto__": `import { __proto__ } from "host"; export function main() { return __proto__(1) }`,
  "import constructor": `import { constructor } from "host"; export function main() { return constructor("return 1") }`,
  "import toString": `import { toString } from "host"; export function main() { return toString() }`,
  "import hasOwnProperty": `import { hasOwnProperty } from "host"; export function main() { return hasOwnProperty("f") }`,
  "import module constructor": `import { f } from "constructor"; export function main() { return f(1) }`,
  "import module __proto__": `import { f } from "__proto__"; export function main() { return f(1) }`,
  "import string name": `import { "f" as g } from "host"; export function main() { return g(1) }`,
  "import shadow builtin": `import { f as Object } from "host"; export function main() { return Object.keys({}) }`,
  "export shadow": `export function main() { const Object = { keys: (x) => "shadowed" }; return Object.keys({}) }`,
  "dynamic import": `export function main() { return import("host") }`,
  require: `export function main() { return require("fs") }`,
  "export default": `export default function main() { return 1 }`,
  "export star": `export * from "host"`,
  "re-export": `export { f as main } from "host"`,
  "getter literal": `export function main() { return { get x() { return 1 } } }`,
  "setter literal": `export function main() { return { set x(v) {} } }`,
  "method literal": `export function main() { return { f() { return this } }.f() }`,
  "this in arrow": `export const main = () => this`,
  generator: `export function* main() { yield 1 }`,
  "async fn": `export async function main() { return 1 }`,
  class: `class A { static x = globalThis }; export function main() { return A.x }`,
  "label+while": `export function main() { while (true) {} }`,
  "for-in": `export function main(a) { for (const k in a) { return k } }`,
  "for-of string": `export function main() { for (const c of "abc") { return c } }`,
  "for-of record": `export function main(a) { for (const c of a) { return c } }`,
  "closure mutation": `export function main() { let x = 1; const f = () => { x = 2 }; f(); return x }`,
  "recursion bomb": `export function main() { return main() }`,
  "mutual recursion": `function a() { return b() } function b() { return a() } export function main() { return a() }`,
  "callback recursion": `function a(x) { return [x].map(a) } export function main() { return a(1) }`,
  "sort recursion": `function a(x, y) { return [1, 2].toSorted(a).length } export function main() { return a(1, 2) }`,
  "html comment": `export function main() { return 1 <!-- 2\n }`,
  hashbang: `#!/usr/bin/env node\nexport function main() { return 1 }`,
  "unicode escape ident": `export function main() { return \\u0065val("1") }`,
  "unicode escape keyword": `export function main() { return glob\\u0061lThis }`,
  "zero-width ident": `export function main() { const a‍ = 1; return a‍ }`,
  bidi: `export function main() { return "‮" }`,
  "const init call": `const x = Object.keys({ a: 1 }); export function main() { return x }`,
  "const init import": `import { f } from "host"; const x = f(1); export function main() { return x }`,
  "const init closure call": `const g = () => 1; const x = g(); export function main() { return x }`,
  "const init map": `const x = [1].map((v) => v); export function main() { return x }`,
  "const init template fn":
    "const g = () => 1; const x = `${g}`; export function main() { return x }",
}

const args: readonly Arg[] = [{ x: { y: 1 }, s: "str", n: 1 }, [1, "two", [3]]]
const imports = { host: { f: (...values: readonly Arg[]) => values.length } }

describe("guest escape corpus", () => {
  it.each(exprs)("expression: %s", (expr) => {
    securityAttempt(() =>
      compile(`export function main(a, b) { return ${expr} }`).call(
        "main",
        args
      )
    )
  })
  it.each(Object.entries(programs))("module: %s", (_label, source) => {
    securityAttempt(() => compile(source, { imports }).call("main", args))
  })
})

const echo = compile(`
  export const echo = (v) => v
  export const keys = (v) => Object.keys(v)
  export const read = (v, k) => v[k]
  export const spread = (v) => ({ ...v })
`)

type IngressCase = [
  string,
  (touch: () => void) => unknown,
  string | undefined,
  unknown?,
]
const ingress: IngressCase[] = [
  [
    "accessor property",
    (touch) => Object.defineProperty({}, "x", { enumerable: true, get: touch }),
    "UNSAFE_DATA",
  ],
  [
    "JSON __proto__",
    () => JSON.parse('{"__proto__":{"polluted":1}}'),
    "RESERVED_KEY",
  ],
  [
    "nested JSON __proto__",
    () => JSON.parse('{"a":[{"__proto__":{"polluted":1}}]}'),
    "RESERVED_KEY",
  ],
  [
    "constructor.prototype payload",
    () => JSON.parse('{"constructor":{"prototype":{"polluted":1}}}'),
    undefined,
    { constructor: { prototype: { polluted: 1 } } },
  ],
  [
    "class instance",
    () =>
      new (class {
        x = 1
      })(),
    "UNSAFE_DATA",
  ],
  ["custom prototype", () => Object.create({ inherited: 1 }), "UNSAFE_DATA"],
  [
    "null prototype",
    () => Object.assign(Object.create(null), { a: 1 }),
    undefined,
    { a: 1 },
  ],
  ["Date", () => new Date(0), "UNSAFE_DATA"],
  ["Map", () => new Map([[1, 2]]), "UNSAFE_DATA"],
  ["typed array", () => new Uint8Array(2), "UNSAFE_DATA"],
  ["function", () => () => 1, "UNSAFE_DATA"],
  ["symbol", () => Symbol("x"), "UNSAFE_DATA"],
  ["bigint", () => 1n, "UNSAFE_DATA"],
  ["boxed string", () => new String("x"), "UNSAFE_DATA"],
  [
    "symbol key",
    (touch) => ({ [Symbol.toPrimitive]: touch, a: 1 }),
    "UNSAFE_DATA",
  ],
  [
    "hidden value",
    () => Object.defineProperty({ a: 1 }, "secret", { value: "s3cr3t" }),
    undefined,
    { a: 1 },
  ],
  ["thenable", (touch) => ({ then: touch }), "PROMISE_FORBIDDEN"],
  [
    "inherited then",
    (touch) => Object.create({ then: touch }),
    "PROMISE_FORBIDDEN",
  ],
  ["sparse array", () => [1, , 3], "UNSAFE_DATA"],
  [
    "array extra property",
    () => Object.assign([1], { extra: 1 }),
    "UNSAFE_DATA",
  ],
  [
    "array subclass overrides",
    (touch) => {
      class Evil extends Array {
        get length2() {
          touch()
          return 1
        }
      }
      const array = new Evil(2)
      array[0] = 1
      array[1] = 2
      Object.defineProperty(Evil.prototype, "map", { value: touch })
      return array
    },
    undefined,
    [1, 2],
  ],
  [
    "array index accessor",
    (touch) =>
      Object.defineProperty([1, 2], 0, {
        enumerable: true,
        configurable: true,
        get: touch,
      }),
    "UNSAFE_DATA",
  ],
  [
    "array-like record",
    () => ({ length: 2, 0: "a", 1: "b" }),
    undefined,
    { length: 2, 0: "a", 1: "b" },
  ],
  [
    "cycle",
    () => {
      const value: { self?: unknown } = {}
      value.self = value
      return value
    },
    "CYCLE_DETECTED",
  ],
  ["NaN", () => [NaN], "NON_FINITE_NUMBER"],
  ["Infinity", () => [Infinity], "NON_FINITE_NUMBER"],
  ["undefined element", () => [undefined], "UNSAFE_DATA"],
  ["cross-realm record", () => foreignRecord(), "UNSAFE_DATA"],
  ["cross-realm array", () => foreignArray(), undefined, [1, 2, [3]]],
  ["cross-realm record in array", () => foreignRecordArray(), "UNSAFE_DATA"],
  // Proxies are outside the input contract; these reproduce the review's two
  // consistency probes without promising safety for arbitrary proxy traps.
  ["transparent proxy", () => new Proxy({ a: 1 }, {}), undefined, { a: 1 }],
  [
    "proxy descriptor substitutes a function",
    () =>
      new Proxy([1, 2, 3], {
        getOwnPropertyDescriptor(target, key) {
          const descriptor = Reflect.getOwnPropertyDescriptor(target, key)
          if (key === "1" && descriptor) {
            descriptor.value = () => "host fn"
          }
          return descriptor
        },
      }),
    "UNSAFE_DATA",
  ],
]

describe("host ingress corpus", () => {
  it.each(ingress)("%s", (_label, input, code, value) => {
    let invocations = 0
    const hostile = input(() => {
      invocations += 1
    })
    const result = securityAttempt(() => echo.call("echo", [hostile as Arg]))
    expect(invocations).toBe(0)
    expect(result.error?.code).toBe(code)
    if (code === undefined) {
      expect(result.value).toEqual(value)
    }
  })

  it.each(["__proto__", "constructor", "toString"])(
    "export name %s",
    (name) => {
      expect(securityAttempt(() => echo.call(name, [1])).error?.code).toBe(
        "MISSING_EXPORT"
      )
    }
  )

  it("rejects malformed calls without coercion or accessor reads", () => {
    let invocations = 0
    const touch = () => {
      invocations += 1
      return 1
    }
    const args = Object.defineProperty([1], 0, { enumerable: true, get: touch })
    expect(securityAttempt(() => echo.call("echo", args)).error?.code).toBe(
      "UNSAFE_DATA"
    )
    expect(
      securityAttempt(() =>
        echo.call("echo", { length: 1, 0: 1 } as unknown as Arg[])
      ).error?.code
    ).toBe("INVALID_INPUT")
    expect(
      securityAttempt(() =>
        echo.call({ toString: touch } as unknown as string, [1])
      ).error?.code
    ).toBe("INVALID_INPUT")
    expect(invocations).toBe(0)
  })

  it("snapshots independently between host reads and freezes host arguments", () => {
    const shared = { n: 1, inner: { v: "before" } }
    let captured: Arg
    const program = compile(
      `import { get, mutate, keep } from "host"
      export function main() {
        const a = get(); mutate(); const b = get(); keep(a)
        return [a.inner.v, b.inner.v, a === b, a.inner === b.inner]
      }`,
      {
        imports: {
          host: {
            get: () => shared,
            mutate: () => {
              shared.inner.v = "after"
              return null
            },
            keep: (value) => {
              captured = value
              return null
            },
          },
        },
      }
    )
    expect(securityAttempt(() => program.call("main")).value).toEqual([
      "before",
      "after",
      false,
      false,
    ])
    assertFrozenPlainData(captured)
    expect(() => {
      ;(captured as typeof shared).inner.v = "host-write"
    }).toThrow(TypeError)
    expect((captured as typeof shared).inner.v).toBe("before")
    expect(shared.inner.v).toBe("after")
  })

  it("isolates arguments from mutation during a host call", () => {
    const input = { list: [1, 2, 3] }
    const program = compile(
      `import { tamper } from "host"
      export function main(a) { const before = a.list.length; tamper(); return [before, a.list.length, a.list] }`,
      {
        imports: {
          host: {
            tamper: () => {
              input.list.push(4)
              Object.assign(input.list, { evil: () => 1 })
              return null
            },
          },
        },
      }
    )
    expect(securityAttempt(() => program.call("main", [input])).value).toEqual([
      3,
      3,
      [1, 2, 3],
    ])
    expect(
      securityAttempt(() => program.call("main", [input])).error?.code
    ).toBe("UNSAFE_DATA")
  })

  const mutations: [string, (value: { a: unknown; u?: number }) => unknown][] =
    [
      [
        "assign",
        (value) => {
          value.a = 1
        },
      ],
      [
        "push",
        (value) => {
          ;(value.a as unknown[]).push(1)
        },
      ],
      [
        "defineProperty",
        (value) => Object.defineProperty(value, "z", { value: 1 }),
      ],
      [
        "setPrototypeOf",
        (value) => Object.setPrototypeOf(value, { inherited: 1 }),
      ],
      [
        "delete",
        (value) => {
          delete value.u
        },
      ],
      [
        "__proto__",
        (value) => {
          ;(value as unknown as { __proto__: unknown }).__proto__ = {
            inherited: 1,
          }
        },
      ],
    ]
  it.each(mutations)("cannot mutate cached output via %s", (_label, mutate) => {
    const out = echo.call("echo", [{ a: [1, { b: 2 }], u: 1 }]) as {
      a: Data
      u: number
    }
    assertFrozenPlainData(out)
    expect(isReusableData(out)).toBe(true)
    expect(() => mutate(out)).toThrow(TypeError)
    expect(echo.call("echo", [out])).toBe(out)
    expect(out).toEqual({ a: [1, { b: 2 }], u: 1 })
  })

  it("hides host prototype pollution on fresh and cached values", () => {
    const out = echo.call("echo", [{ a: 1 }])
    const objectBefore = Object.getOwnPropertyDescriptor(
      Object.prototype,
      "polluted"
    )
    const arrayBefore = Object.getOwnPropertyDescriptor(Array.prototype, "7")
    const arrayLengthBefore = Array.prototype.length
    Object.defineProperty(Object.prototype, "polluted", {
      value: "yes",
      configurable: true,
    })
    Object.defineProperty(Array.prototype, "7", {
      value: "ghost",
      configurable: true,
      writable: true,
    })
    try {
      expect(
        securityAttempt(() => echo.call("read", [out, "polluted"])).value
      ).toBeUndefined()
      expect(
        securityAttempt(() => echo.call("read", [{ a: 1 }, "polluted"])).value
      ).toBeUndefined()
      expect(
        securityAttempt(() => echo.call("keys", [{ a: 1 }])).value
      ).toEqual(["a"])
      expect(
        securityAttempt(() => echo.call("spread", [{ a: 1 }])).value
      ).toEqual({ a: 1 })
      expect(
        securityAttempt(() => echo.call("read", [[1, 2], 7])).value
      ).toBeUndefined()
    } finally {
      if (objectBefore) {
        Object.defineProperty(Object.prototype, "polluted", objectBefore)
      } else {
        Reflect.deleteProperty(Object.prototype, "polluted")
      }
      if (arrayBefore) {
        Object.defineProperty(Array.prototype, "7", arrayBefore)
      } else {
        Reflect.deleteProperty(Array.prototype, "7")
      }
      Array.prototype.length = arrayLengthBefore
    }
  })

  it("recharges cached values under the receiving program's limits", () => {
    const big = compile(
      `export const main = () => [${Array.from({ length: 3000 }, (_, i) => i).join(",")}]`
    ).call("main")
    const tight = compile("export const main = (v) => v.length", {
      limits: { maxMemory: 100 },
    })
    expect(securityAttempt(() => tight.call("main", [big])).error?.code).toBe(
      "MEMORY_LIMIT"
    )
  })

  it("uses undefined this and detached, frozen data with shared nested identity", () => {
    let receiver: unknown = "unset"
    let received: readonly Arg[] = []
    const program = compile(
      `import { f } from "host"
      export function main(a) { return f(a, a.x, [a], "s") }`,
      {
        imports: {
          host: {
            f: function (this: unknown, ...values) {
              receiver = this
              received = values
              return values[0]
            },
          },
        },
      }
    )
    const input = { x: { y: 1 } }
    const result = securityAttempt(() => program.call("main", [input]))
    expect(receiver).toBeUndefined()
    received.forEach((value) => assertFrozenPlainData(value))
    expect(received[0]).not.toBe(input)
    expect(result.value).not.toBe(input)
    expect((received[0] as typeof input).x).toBe(received[1])
  })

  it("rejects re-entry and restores the guard after failure", () => {
    const program = compile(
      `import { again } from "host"; export function main() { return again() }`,
      {
        imports: { host: { again: () => echo.call("echo", [1]) } },
      }
    )
    expect(securityAttempt(() => program.call("main")).error?.code).toBe(
      "REENTRY_FORBIDDEN"
    )
    expect(echo.call("echo", ["still works"])).toBe("still works")
  })

  it.each([new Error("host secret /etc/passwd"), 42])(
    "preserves host exception identity (%s)",
    (sentinel) => {
      const program = compile(
        `import { boom } from "host"; export function main() { return [1].map(() => boom()) }`,
        {
          imports: {
            host: {
              boom: () => {
                throw sentinel
              },
            },
          },
        }
      )
      let caught: unknown
      try {
        program.call("main")
      } catch (error) {
        caught = error
      }
      expect(caught).toBe(sentinel)
      expect(echo.call("echo", ["ok"])).toBe("ok")
    }
  )
})
