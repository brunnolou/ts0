import { describe, expect, it } from "vitest"
import { compile, Ts0Error, type Arg, type Limits } from "../src/index.js"

function failure(source: string, args: readonly Arg[] = [], limits?: Limits) {
  try {
    compile(source, { limits }).call("f", args)
  } catch (error) {
    if (error instanceof Ts0Error) {
      return { code: error.code, message: error.message }
    }
    throw error
  }
  throw new Error("Expected a Ts0Error.")
}

describe("number methods", () => {
  it("throws RangeError for digits and radix outside the JS range", () => {
    for (const [call, message] of [
      ["n.toFixed(101)", "toFixed() digits must be between 0 and 100."],
      ["n.toFixed(-1)", "toFixed() digits must be between 0 and 100."],
      ["n.toFixed(1 / 0)", "toFixed() digits must be between 0 and 100."],
      ["n.toString(1)", "toString() radix must be between 2 and 36."],
      ["n.toString(37)", "toString() radix must be between 2 and 36."],
    ]) {
      expect(failure(`export const f = (n) => ${call}`, [1])).toEqual({
        code: "RANGE_ERROR",
        message,
      })
    }
  })

  it("formats fractions only in base 10, where every engine agrees", () => {
    expect(failure("export const f = (n) => n.toString(16)", [0.1])).toEqual({
      code: "RANGE_ERROR",
      message: "toString(radix) formats fractions only in base 10.",
    })
  })

  it("keeps records with the same method names", () => {
    expect(
      compile(
        "export const f = (n) => { const r = { toFixed: (d) => `fixed ${d}`, toString: () => '!' }; return r.toFixed(2) + r.toString() + n.toFixed(2) }"
      ).call("f", [1.5])
    ).toBe("fixed 2!1.50")
  })

  it("reads number methods only as calls", () => {
    expect(failure("export const f = (n) => n.toFixed", [1])).toEqual({
      code: "DISALLOWED_METHOD",
      message: 'Method "toFixed" can only be called, not read.',
    })
  })

  it("names the number methods when another one is called", () => {
    expect(failure("export const f = (n) => n.toPrecision(2)", [1])).toEqual({
      code: "DISALLOWED_METHOD",
      message:
        'Method "toPrecision" is not allowed on number. Number methods: toFixed, toString.',
    })
  })
})

describe("replace and replaceAll", () => {
  it("checks memory before building an expanded result", () => {
    const source = 'export const f = (s) => s.replaceAll("a", "$`")'
    const input = "a".repeat(2_000)
    expect(failure(source, [input], { maxMemory: 100_000 }).code).toBe(
      "MEMORY_LIMIT"
    )
  })

  it("checks memory as callback results accumulate", () => {
    const source = 'export const f = (s, big) => s.replaceAll("a", () => big)'
    const out = failure(source, ["a".repeat(100), "b".repeat(2_000)], {
      maxMemory: 100_000,
    })
    expect(out.code).toBe("MEMORY_LIMIT")
  })

  it("charges fuel for every match", () => {
    const source = 'export const f = (s) => s.replaceAll("", "-")'
    expect(failure(source, ["a".repeat(5_000)], { maxFuel: 1_000 }).code).toBe(
      "FUEL_EXCEEDED"
    )
  })

  it("does not expand $ patterns in a callback result", () => {
    expect(
      compile('export const f = (s) => s.replace("b", () => "$&$$")').call(
        "f",
        ["abc"]
      )
    ).toBe("a$&$$c")
  })

  it("expands a template with many substitutions over many matches", () => {
    const source = 'export const f = (s, t) => s.replaceAll("a", t).length'
    const out = compile(source, {
      limits: { maxMemory: 524_288, maxFuel: 1_000_000 },
    }).call("f", ["a".repeat(4), "$&".repeat(70_000)])
    expect(out).toBe(280_000)
  })
})

describe("array methods", () => {
  it("throws RangeError when with() is out of bounds", () => {
    expect(
      failure("export const f = (a) => a.with(3, 0)", [[1, 2, 3]])
    ).toEqual({ code: "RANGE_ERROR", message: "Invalid index: 3." })
    expect(
      failure("export const f = (a) => a.with(-4, 0)", [[1, 2, 3]])
    ).toEqual({ code: "RANGE_ERROR", message: "Invalid index: -4." })
  })

  it("charges memory for flatMap results", () => {
    const source = "export const f = (a, b) => a.flatMap(() => b)"
    const big = Array.from({ length: 500 }, (_, i) => i)
    expect(failure(source, [big, big], { maxMemory: 20_000 }).code).toBe(
      "MEMORY_LIMIT"
    )
  })

  it("appends a large flatMap result without spreading it", () => {
    const source = "export const f = (a, b) => a.flatMap(() => b).length"
    const big = Array.from({ length: 130_000 }, (_, i) => i)
    const out = compile(source, {
      limits: { maxMemory: 524_288, maxFuel: 1_000_000 },
    }).call("f", [[0], big])
    expect(out).toBe(130_000)
  })

  it("points splice and push at the new methods", () => {
    expect(failure("export const f = () => [1].splice(0)").message).toContain(
      "Use toSpliced() to return a new array."
    )
    expect(failure("export const f = () => [1].push(2)").message).toContain(
      "use map, filter or flatMap"
    )
  })
})

describe("for...of over strings", () => {
  it("runs in async tasks too", async () => {
    const { compileAsync } = await import("../src/async.js")
    const program = compileAsync(
      "export async function f(s) { let n = 0; for (const _c of s) { n = n + 1 } return n }"
    )
    await expect(program.call("f", ["a😀"])).resolves.toBe(2)
  })

  it("still rejects records", () => {
    expect(
      failure("export function f(r) { for (const x of r) { return x } }", [
        { a: 1 },
      ])
    ).toEqual({
      code: "TYPE_ERROR",
      message: "for...of expects an array or a string, got object.",
    })
  })
})

describe("Math and Number constants", () => {
  it("binds constants at compile time, so module constants can use them", () => {
    expect(
      compile("const TAU = 2 * Math.PI\nexport const f = () => TAU").call("f")
    ).toBe(2 * Math.PI)
  })

  it("rejects calling a constant at compile time", () => {
    expect(() => compile("export const f = (x) => Math.PI(x)")).toThrow(
      '"Math.PI" is a number, not a function.'
    )
    expect(() => compile("export const f = () => Number.EPSILON?.()")).toThrow(
      '"Number.EPSILON" is a number, not a function.'
    )
  })

  it("passes Math functions as values", () => {
    expect(
      compile("export const f = (xs) => xs.map(Math.sqrt)").call("f", [[4, 9]])
    ).toEqual([2, 3])
  })
})
