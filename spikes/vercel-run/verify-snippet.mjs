import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomBytes, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { fileURLToPath } from "node:url"
import { createRefundRunner as createRunRefund } from "./approval-run.ts"
import { totalOpenOrders } from "./order-run.ts"
import { completed, customerId, tools } from "./workload.mjs"

const dist = new URL("../../packages/core/dist/", import.meta.url)
const entries = {
  "@ts0/core/async": new URL("async.js", dist).href,
  "@ts0/core/durable": new URL("durable.js", dist).href,
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(entries[specifier] ?? specifier, context)
  },
})

const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").trim()
const shop = {
  listOrders: tools.listOrders,
  getOrderTotal: (id) => tools.getQuote(id).cents,
}

async function checkTools({ createOrderRunner }) {
  execFileSync(
    process.execPath,
    [
      fileURLToPath(import.meta.resolve("typescript/bin/tsc")),
      "-p",
      fileURLToPath(new URL("snippet-tsconfig.json", import.meta.url)),
    ],
    { stdio: "inherit" }
  )

  const ts0Source = read("order-ts0.ts.txt")
  const runSource = read("order-run.js.txt")
  const customerShop = {
    ...shop,
    listOrders: (id) => (id === customerId ? shop.listOrders(id) : []),
  }
  const summarize = createOrderRunner(ts0Source, customerShop)
  for (const [id, total] of [
    [customerId, 6465],
    ["another-customer", 0],
  ]) {
    assert.equal(await summarize(id), total)
    assert.equal(
      completed(await totalOpenOrders(runSource, id, customerShop)),
      total
    )
  }

  const invalidCall = (source) =>
    source.replace("listOrders(customerId)", "listOrders(42)")
  await assert.rejects(
    createOrderRunner(invalidCall(ts0Source), shop)(customerId),
    {
      name: "TypeError",
      message: "Expected an ID",
    }
  )
  await assert.rejects(
    totalOpenOrders(invalidCall(runSource), customerId, shop),
    {
      code: "RUN_HOST_FUNCTION_ERROR",
    }
  )
}

async function checkApproval({ createRefundRunner }) {
  for (const approved of [true, false]) {
    const id = "order-1"
    const identity = { runId: randomUUID(), scope: "test:approval:v1" }
    const decisions = new Map()
    let reads = 0
    const getOrderTotal = (id) => {
      reads++
      return shop.getOrderTotal(id)
    }
    const runner = createRefundRunner(
      read("approval-ts0.ts.txt"),
      getOrderTotal,
      (key, requestedId) => {
        assert.equal(requestedId, id)
        if (!decisions.has(key)) {
          decisions.set(key, undefined)
        }
        return decisions.get(key)
      }
    )

    const initial = runner.start(id, identity)
    const records = JSON.parse(initial)
    const append = async ({ runId, expectedPosition, record }) => {
      assert.equal(runId, identity.runId)
      assert.equal(expectedPosition, records.length - 1)
      records.push(record)
      return true
    }
    const paused = await runner.activate({
      ...identity,
      journal: initial,
      append,
    })
    assert.equal(paused.status, "suspended")
    assert.equal(reads, 1)
    assert(decisions.has(paused.key))
    decisions.set(paused.key, approved)
    const resumed = await runner.activate({
      ...identity,
      journal: JSON.stringify(records),
      append,
    })
    assert.equal(resumed.status, "done")
    assert.equal(resumed.value, approved ? 1590 : 0)
    assert.equal(reads, 1)

    const source = read("approval-run.js.txt")
    const secret = randomBytes(32).toString("base64")
    const run = createRunRefund(source, id, getOrderTotal, secret)
    const interrupted = await run.start()
    assert.equal(interrupted.status, "interrupted")
    assert.equal(reads, 2)
    const [interruption] = interrupted.interruptions
    assert.equal(interruption.payload.id, id)
    const otherOrder = createRunRefund(source, "order-3", getOrderTotal, secret)
    await assert.rejects(
      otherOrder.resume(interrupted.continuation, interruption.id, approved),
      { code: "RUN_PROTOCOL_ERROR" }
    )
    const result = await createRunRefund(
      source,
      id,
      getOrderTotal,
      secret
    ).resume(interrupted.continuation, interruption.id, approved)
    assert.equal(completed(result), resumed.value)
    assert.equal(reads, 2)
  }
}

async function checkRunTool({ program, refund }) {
  assert.equal(refund, 2_500)
  assert.equal(await program.call("refundCents", ["order-2"]), 0)
  await assert.rejects(program.call("refundCents", ["order-3"]), {
    message: "Unknown order",
  })
}

async function checkDurableApproval({ paused, result }) {
  assert.equal(paused.status, "suspended")
  assert.equal(result.status, "done")
  assert.equal(result.value, 25_000)
}

const file = process.argv[2]
const checks = {
  "order-ts0.ts": checkTools,
  "approval-ts0.ts": checkApproval,
  "run-tool.ts": checkRunTool,
  "durable-approval.ts": checkDurableApproval,
}
assert(Object.hasOwn(checks, file), `Unknown snippet ${file}`)
assert.equal(readFileSync(0, "utf8"), read(file))
await checks[file](await import(new URL(file, import.meta.url).href))
