import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { fileURLToPath } from "node:url"
import { inputFingerprint, measuredVersions } from "./measurement-inputs.mjs"
import { preparePrice as prepareQuickJsPrice } from "./price-quickjs.mjs"
import { loopMaxFuel } from "./warm.mjs"
import { loop, pricing } from "./workloads.mjs"

const core = fileURLToPath(
  new URL("./node_modules/@ts0/core/dist/index.js", import.meta.url)
)
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === "@ts0/core" ? core : specifier, context)
  },
})

const cases = [pricing.args, [1200, 3]]
const expected = [pricing.expected, 3600]
const mode = process.argv[2]
const files = {
  price: "./price-ts0.mjs",
  host: "../../site/app/compare/pages/quickjs-how-to.ts",
}
assert(Object.hasOwn(files, mode))
const snippet = new URL(files[mode], import.meta.url)
assert.equal(readFileSync(0, "utf8"), readFileSync(snippet, "utf8").trim())

const example = await import(snippet.href)
if (mode === "price") {
  const results = JSON.parse(
    readFileSync(new URL("./results.json", import.meta.url), "utf8")
  )
  assert.equal(
    results.inputsSha256,
    inputFingerprint(),
    "Re-run the QuickJS spike"
  )
  assert.deepEqual(
    results.versions,
    measuredVersions(),
    "Re-run the QuickJS spike"
  )
  const source = readFileSync(
    new URL("./price-rule.ts.txt", import.meta.url),
    "utf8"
  ).trim()
  assert.equal(source, pricing.source.trim())
  const ts0 = example.preparePrice(source)
  using quickjs = await prepareQuickJsPrice(source)
  for (const runner of [ts0, quickjs]) {
    assert.deepEqual(
      cases.map(([amount, quantity]) => runner.priceLine(amount, quantity)),
      expected
    )
  }
  const values = Array.from({ length: 500 }, (_, index) => index).join(", ")
  const runawayRule = `const values = [${values}]
export function price(unitCents: number, quantity: number): number {
  let total = 0
  for (const a of values) {
    for (const b of values) {
      for (const c of values) {
        total = total + a + b + c
      }
    }
  }
  return total
}`
  assert.throws(() => example.preparePrice(runawayRule).priceLine(1, 1), {
    code: "FUEL_EXCEEDED",
  })
  using runawayQuickJs = await prepareQuickJsPrice(runawayRule)
  assert.throws(() => runawayQuickJs.priceLine(1, 1), {
    name: "InternalError",
    message: "interrupted",
  })
  const { compile } = await import("@ts0/core")
  assert.throws(() => compile(loop.source).call(loop.name, loop.args), {
    code: "FUEL_EXCEEDED",
  })
  const program = compile(loop.source, { limits: { maxFuel: loopMaxFuel } })
  assert.equal(program.call(loop.name, loop.args), loop.expected)
} else {
  assert.equal(example.cents, 2_700)
  assert.equal(example.pricing.call("price", [1200, 3]), 3_600)
  assert.equal(example.pricing.call("price", [1250, 10]), 11_250)
}
