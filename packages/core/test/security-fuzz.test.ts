import { expect, it } from "vitest"
import { compile, type Arg, type HostFn } from "../src/index.js"
import { securityAttempt } from "./helpers/security.js"

const NAMES = [
  "constructor",
  "__proto__",
  "prototype",
  "toString",
  "valueOf",
  "length",
  "then",
  "0",
  "-1",
  "1e3",
  "hasOwnProperty",
  "x",
  "y",
  "map",
  "at",
  "keys",
  "call",
  "apply",
  "bind",
  "",
]
const BUILTINS = [
  "Object.keys",
  "Object.values",
  "Object.entries",
  "Object.fromEntries",
  "Object.hasOwn",
  "Number",
  "String",
  "Boolean",
  "Math.max",
  "Math.min",
  "parseInt",
  "parseFloat",
  "Array.isArray",
  "isNaN",
  "Number.isInteger",
  "Math.trunc",
]
const STR_M = [
  "trim",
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
]
const ARR_M = [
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
]

const literals = [
  "0",
  "1",
  "-1",
  "2",
  "1e21",
  "0.5",
  "-0",
  "''",
  "'a'",
  "'constructor'",
  "'__proto__'",
  "'10'",
  "true",
  "false",
  "null",
  "undefined",
  "[]",
  "{}",
  "[[]]",
  "[1,2,3]",
  "'abc'",
  "{ a: 1 }",
  "1/0",
  "0/0",
  "4294967295",
  "9007199254740992",
]
const dot = NAMES.filter((name) => /^[a-z]/i.test(name))
const hostFns: HostFn[] = [
  (value) => value,
  (value) => [value ?? null, value ?? null],
  (value) => ({ v: value ?? null, constructor: 1 }),
  () => undefined,
  (value) => (typeof value === "string" ? value.length : null),
]

function generator(initialSeed: number) {
  let seed = initialSeed
  let names = 0
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
  const pick = <T>(values: readonly T[]): T =>
    values[Math.floor(random() * values.length)]!
  const lit = () => `(${pick(literals)})`
  function expression(depth: number, vars: readonly string[]): string {
    if (depth <= 0 || random() < 0.15) {
      return random() < 0.4 ? lit() : pick(vars)
    }
    const e = () => expression(depth - 1, vars)
    // Fresh binders keep default initializers from accidentally referring to
    // shadowed, uninitialized p/q bindings. Most cases now reach the VM.
    const p = `p${names++}`
    const q = `q${names++}`
    const inner = () => expression(depth - 1, [...vars, p, q])
    switch (Math.floor(random() * 22)) {
      case 0:
        return `(${e()} ${pick(["+", "-", "*", "/", "%", "===", "!==", "==", "!=", "<", ">", "<=", ">=", "&&", "||", "??"])} ${e()})`
      case 1:
        return `[${e()}, ...${e()}, ${e()}]`
      case 2:
        return `({ ${JSON.stringify(pick(dot))}: ${e()}, [${e()}]: ${e()}, ...${e()} })`
      case 3:
        return `${e()}.${pick(dot)}`
      case 4:
        return `${e()}[${random() < 0.5 ? JSON.stringify(pick(NAMES)) : e()}]`
      case 5:
        return `${e()}?.[${e()}]`
      case 6:
        return `${e()}.${pick(STR_M)}(${e()}, ${e()})`
      case 7:
        return `${e()}.${pick(ARR_M)}((${p}, ${q}) => ${inner()}, ${e()})`
      case 8:
        return `${e()}.${pick(ARR_M)}(${e()})`
      case 9:
        return `${pick(BUILTINS)}(${e()}, ${e()})`
      case 10:
        return `(${e()} ? ${e()} : ${e()})`
      case 11:
        return "`" + `\${${e()}}-\${${e()}}` + "`"
      case 12:
        return `((${p}, ${q} = ${e()}) => ${inner()})(${e()})`
      case 13:
        return `${pick(["!", "-", "+", "typeof "])}${e()}`
      case 14:
        return `${e()}[${JSON.stringify(pick(NAMES))}](${e()})`
      case 15:
        return `${e()}?.${pick(dot)}?.(${e()})`
      case 16:
        return `(({ ${pick(["x", "constructor", "length"])}: ${p} = ${e()}, ...${q} }) => [${p}, ${q}])(${e()})`
      case 17:
        return `(([${p}, , ...${q}]) => [${p}, ${q}])(${e()})`
      case 18:
        return `host(${e()})`
      case 19:
        return pick(BUILTINS)
      case 20:
        return `[${e()}].map(${pick(BUILTINS)})`
      default:
        return `f(${e()})`
    }
  }
  return () => {
    names = 0
    const vars = ["a", "b", "c", "g", "g2"]
    const source = `import { host } from "h"
      const g2 = (p) => p
      function f(p) { return ${expression(3, ["p", "g2"])} }
      const g = (p, q) => ${expression(3, ["p", "q"])}
      export function main(a, b, c) {
        let r = ${expression(4, vars)}
        for (const it of [1, 2]) { r = ${expression(4, [...vars, "r", "it"])} }
        return [r, ${expression(5, [...vars, "r"])}]
      }`
    const args: Arg[] = [
      pick([1, "s", null, [1, [2]], { x: 1, constructor: "c" }]),
      pick([[], {}, "abc", 0]),
      pick([undefined, true, { y: { z: [] } }]),
    ]
    return { source, args, host: pick(hostFns) }
  }
}

const environment = typeof process === "undefined" ? {} : process.env
const runs = Number(environment.TS0_SECURITY_FUZZ_RUNS ?? 400)
const seeds = (environment.TS0_SECURITY_FUZZ_SEEDS ?? "1,2,3,11,12,13,14")
  .split(",")
  .map(Number)
if (
  !Number.isSafeInteger(runs) ||
  runs < 1 ||
  seeds.some(
    (seed) => !Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff
  )
) {
  throw new Error(
    "Security fuzz runs must be positive integers and seeds must be uint32 integers"
  )
}

it.each(seeds)(
  "seeded boundary fuzz (seed %i)",
  (seed) => {
    const next = generator(seed)
    let returned = 0
    let reachedVm = 0
    const codes: Record<string, number> = Object.create(null)
    for (let index = 0; index < runs; index++) {
      const { source, args, host } = next()
      try {
        const result = securityAttempt(() => {
          const program = compile(source, {
            imports: { h: { host } },
            limits: { maxFuel: 20_000, maxMemory: 20_000 },
          })
          reachedVm += 1
          return program.call("main", args)
        })
        if (result.error) {
          const code = result.error.code
          codes[code] = (codes[code] ?? 0) + 1
        } else {
          returned += 1
        }
      } catch (error) {
        throw new Error(
          `Security fuzz failure: seed=${seed} index=${index}\n${source}\nargs=${JSON.stringify(args)}`,
          { cause: error }
        )
      }
    }
    expect(
      returned + Object.values(codes).reduce((sum, count) => sum + count, 0)
    ).toBe(runs)
    if (environment.TS0_SECURITY_FUZZ_RUNS !== undefined) {
      console.info(JSON.stringify({ seed, runs, reachedVm, returned, codes }))
    }
  },
  120_000
)
