import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { compilePricingFixture } from "./pricing-sval.mjs"
import { workloads } from "./workloads.mjs"

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8")
const source = readFileSync(0, "utf8")
const [pricing] = workloads
const host = "../../site/app/compare/pages/js-interpreters-how-to.ts"

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@ts0/core") {
      const entry = new URL(
        "./node_modules/@ts0/core/dist/index.js",
        import.meta.url
      )
      return nextResolve(entry.href, context)
    }
    return nextResolve(specifier, context)
  },
})

const { compilePricingRule: compileTs0PricingRule } =
  await import("./pricing-ts0.mjs")
const { compile } = await import("@ts0/core")

function checkPrice() {
  const typedRule = read("./pricing.ts.txt").trim()
  assert.equal(
    typedRule,
    pricing.source.replace("function price", "export function price")
  )
  assert.equal(source, read("./pricing-ts0.mjs").trim())
  const ts0Price = compileTs0PricingRule(typedRule)
  const svalPrice = compilePricingFixture()
  assert.equal(ts0Price(pricing.input), pricing.expected)
  assert.equal(svalPrice(pricing.input), pricing.expected)
  const smallOrder = { unitCents: 500, quantity: 3 }
  assert.equal(ts0Price(smallOrder), 1_500)
  assert.equal(svalPrice(smallOrder), 1_500)
  const storeRule = "export function price(): number { return 200 }"
  assert.equal(compileTs0PricingRule(storeRule)(smallOrder), 200)
  assert.equal(compilePricingFixture(storeRule)(smallOrder), 1_500)
  const oversizedRule = typedRule.padEnd(4_097)
  assert.throws(() => compileTs0PricingRule(oversizedRule), {
    code: "SOURCE_LIMIT",
  })
}

async function checkHost() {
  assert.equal(source, read(host).trim())
  const { cents, shipping } = await import(host)
  assert.equal(cents, 1_800)
  assert.match(source, /\/\/ 1800$/m)
  assert.equal(shipping.call("shippingCents", [1, false]), 400)
  assert.equal(shipping.call("shippingCents", [5, false]), 900)
  const runaway = compile(
    "export function spin(n: number): number { return spin(n + 1) }",
    { limits: { maxFuel: 2_000, maxMemory: 2_000 } }
  )
  assert.throws(() => runaway.call("spin", [0]), { name: "Ts0Error" })
}

const checks = {
  price: checkPrice,
  host: checkHost,
}

await checks[process.argv[2]]()
