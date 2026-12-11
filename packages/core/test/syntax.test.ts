import { describe, expect, it } from "vitest"
import { compile, Ts0Error } from "../src/index.js"
import { compileAsync } from "../src/async.js"

function code(fn: () => unknown): string {
  try {
    fn()
  } catch (error) {
    if (error instanceof Ts0Error) {
      return error.code
    }
    throw error
  }
  return "OK"
}

describe("loops in async tasks", () => {
  const effects = {
    host: { read: (_context: unknown, n: unknown) => Number(n) * 10 },
  }

  it("awaits inside while and for (;;) bodies", async () => {
    const program = compileAsync(
      `import { read } from "host"
      export const run = async (n: number): Promise<number> => {
        let total = 0
        let i = 0
        while (i < n) {
          const v = await read(i)
          total += v
          i++
        }
        for (let j = 0; j < 2; j++) {
          const w = await read(j)
          total += w
        }
        return total
      }`,
      { effects }
    )
    await expect(program.call("run", [3])).resolves.toBe(40)
  })

  it.each([
    "let x = null; x ??= await read(1); return x",
    "let i = 0; while (await read(i)) { i++ } return i",
    "for (let i = await read(1); i < 3; i++) {} return 1",
    "for (let i = 0; i < 3; i = await read(i)) {} return 1",
  ])("keeps await out of expressions and loop headers: %s", (body) => {
    expect(
      code(() =>
        compileAsync(
          `import { read } from "host"\nexport async function run() { ${body} }`,
          { effects }
        )
      )
    ).toBe("DISALLOWED_SYNTAX")
  })
})

describe("loop limits", () => {
  it("charges fuel on every iteration", () => {
    for (const loop of [
      "while (true) {}",
      "for (;;) {}",
      "for (let i = 0; ; i++) {}",
    ]) {
      expect(
        code(() =>
          compile(`export function f() { ${loop} }`, {
            limits: { maxFuel: 1_000 },
          }).call("f")
        )
      ).toBe("FUEL_EXCEEDED")
    }
  })

  it("does not allocate per iteration when no closure captures the counter", () => {
    const program = compile(
      "export function f(n) { let s = 0; for (let i = 0; i < n; i++) { s += i } return s }"
    )
    const small = program.callWithMetrics("f", [10]).metrics.peakMemory
    const large = program.callWithMetrics("f", [200]).metrics.peakMemory
    expect(large).toBe(small)
  })
})

describe("spread arguments", () => {
  it("caps host calls at 4,096 arguments", () => {
    const program = compile(
      'import { f } from "h"\nexport const g = (xs) => f(...xs)',
      { imports: { h: { f: (...args: unknown[]) => args.length } } }
    )
    const ones = (n: number) => Array.from({ length: n }, () => 1)
    expect(program.call("g", [ones(4_096)])).toBe(4_096)
    expect(code(() => program.call("g", [ones(4_097)]))).toBe("RANGE_ERROR")
  })

  it("rejects spreading a record", () => {
    expect(
      code(() =>
        compile("export const f = (r) => Math.max(...r)").call("f", [{ a: 1 }])
      )
    ).toBe("TYPE_ERROR")
  })

  it("skips the arity check when a direct call spreads", () => {
    expect(
      compile(
        "function two(a, b) { return a + b }\nexport const f = (xs) => two(...xs)"
      ).call("f", [[1, 2, 3]])
    ).toBe(3)
  })
})
