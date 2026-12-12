import { describe, expect, it } from "vitest"
import { compile, Ts0Error } from "../src/index.js"
import { compileAsync } from "../src/async.js"

function refusal(source: string, args: unknown[] = []) {
  try {
    compile(source).call("f", args as never)
  } catch (error) {
    if (error instanceof Ts0Error) {
      return { code: error.code, message: error.message, span: error.span }
    }
    throw error
  }
  return expect.unreachable("Expected a refusal.")
}

const record = { ok: true, text: "hi" }

describe("implicit conversions accept only strings, numbers and booleans", () => {
  it.each([
    [
      "s + r",
      ["x", record],
      "`+` got a record; use one of its fields: ok, text.",
    ],
    [
      "r + s",
      ["x", record],
      "`+` got a record; use one of its fields: ok, text.",
    ],
    [
      "`${r}`",
      ["x", record],
      "A template got a record; use one of its fields: ok, text.",
    ],
    [
      "s + r.missing",
      ["x", record],
      "`+` got undefined; check the value or give a default with ??.",
    ],
    [
      "`a${r.missing}`",
      ["x", record],
      "A template got undefined; check the value or give a default with ??.",
    ],
    [
      "s + null",
      ["x", record],
      "`+` got null; check the value or give a default with ??.",
    ],
    [
      "10 / r.missing",
      ["x", record],
      "`/` got undefined; check the value or give a default with ??.",
    ],
    [
      "null + 1",
      ["x", record],
      "`+` got null; check the value or give a default with ??.",
    ],
    [
      "r.missing * 2",
      ["x", record],
      "`*` got undefined; check the value or give a default with ??.",
    ],
    [
      "2 - null",
      ["x", record],
      "`-` got null; check the value or give a default with ??.",
    ],
    [
      "r.missing % 2",
      ["x", record],
      "`%` got undefined; check the value or give a default with ??.",
    ],
    [
      "r.missing ** 2",
      ["x", record],
      "`**` got undefined; check the value or give a default with ??.",
    ],
    [
      "-r.missing",
      ["x", record],
      "`-` got undefined; check the value or give a default with ??.",
    ],
    [
      "+null",
      ["x", record],
      "`+` got null; check the value or give a default with ??.",
    ],
    [
      "s + [1, 2]",
      ["x", record],
      "`+` got an array; use .join() or one of its items.",
    ],
    [
      "`${[r]}`",
      ["x", record],
      "A template got an array; use .join() or one of its items.",
    ],
    ["s + ((n: number) => n)", ["x", record], "`+` got a function; call it."],
    ["s + {}", ["x", record], "`+` got a record; use one of its fields: none."],
  ])("refuses %s", (expr, args, message) => {
    expect(
      refusal(`export function f(s, r) { return ${expr} }`, args)
    ).toMatchObject({ code: "TYPE_ERROR", message })
  })

  it("points a template refusal at the substitution", () => {
    const source = "export function f(r) { return `a${r}b` }"
    expect(refusal(source, [record]).span).toMatchObject({
      line: 1,
      column: source.indexOf("${r}") + 3,
    })
  })

  it("caps and escapes the listed keys", () => {
    const keys = Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`k${i}`, i])
    )
    expect(
      refusal("export function f(r) { return '' + r }", [keys]).message
    ).toBe(
      "`+` got a record; use one of its fields: k0, k1, k2, k3, k4, k5, k6, k7."
    )
  })

  it("refuses compound assignment and ++ through the same rule", () => {
    expect(
      refusal("export function f(r) { let t = 0; t += r.missing; return t }", [
        record,
      ])
    ).toMatchObject({ code: "TYPE_ERROR" })
    expect(
      refusal("export function f() { let n; n++; return n }")
    ).toMatchObject({
      code: "TYPE_ERROR",
      message: "`+` got undefined; check the value or give a default with ??.",
    })
  })

  it("keeps explicit conversions, fallbacks, comparisons and equality", () => {
    const program = compile(`
      export function f(r, xs) {
        return [
          String(r), String(r.missing), String(null), Number(null),
          Number.isNaN(Number(r.missing)), xs.join("-"), [r, null].join(),
          "n: " + (r.missing ?? 0), r.missing == null, r.missing === undefined,
          r.missing > 1, null < 1, 1 + true, "a" + 1, \`\${false}\`, "3" * "4", -"2",
        ]
      }
    `)
    expect(program.call("f", [record, [1, 2]])).toEqual([
      "[object Object]",
      "undefined",
      "null",
      0,
      true,
      "1-2",
      "[object Object],",
      "n: 0",
      true,
      true,
      false,
      true,
      2,
      "a1",
      "false",
      12,
      -2,
    ])
  })

  it("refuses in async tasks too", async () => {
    const program = compileAsync(
      `import { read } from "host"
      export async function run() {
        const r = await read()
        return "got " + r
      }`,
      { effects: { host: { read: () => record } } }
    )
    await expect(program.call("run", [])).rejects.toMatchObject({
      code: "TYPE_ERROR",
      message: "`+` got a record; use one of its fields: ok, text.",
    })
  })
})
