import assert from "node:assert/strict"

const customerId = "customer-123"
const orders = [
  { id: "order-1", status: "open" },
  { id: "order-2", status: "closed" },
  { id: "order-3", status: "open" },
  { id: "order-4", status: "open" },
  { id: "order-5", status: "closed" },
  { id: "order-6", status: "closed" },
]
const quotes = {
  "order-1": { cents: 1590 },
  "order-3": { cents: 3975 },
  "order-4": { cents: 900 },
}

const tools = {
  listOrders(id) {
    assert.equal(id, customerId)
    return orders
  },
  getQuote(id) {
    const quote = quotes[id]
    assert.ok(quote, `Expected a quote for ${id}`)
    return quote
  },
}

const effects = {
  tools: {
    listOrders: (_context, id) => tools.listOrders(id),
    getQuote: (_context, id) => tools.getQuote(id),
  },
}

function summaryBody({ prefix, wait, approval }) {
  return `
    const orders = ${wait}${prefix}listOrders(customerId)
    let openOrders = 0
    let totalCents = 0
    for (const order of orders) {
      if (order.status === "open") {
        const quote = ${wait}${prefix}getQuote(order.id)
        openOrders = openOrders + 1
        totalCents = totalCents + quote.cents
      }
    }
    ${approval ? `const approved = await ${prefix}approve(totalCents)` : ""}
    return { openOrders, totalCents${approval ? ", approved" : ""} }
  `
}

function ts0Source({ approval = false, sync = false } = {}) {
  return `
    import { listOrders, getQuote${approval ? ", approve" : ""} } from "tools"
    export ${sync ? "" : "async "}function summarize(customerId: string) {
      ${summaryBody({ prefix: "", wait: sync ? "" : "await ", approval })}
    }
  `
}

function runSource({ approval = false, sync = false } = {}) {
  return `
    const customerId: string = ${JSON.stringify(customerId)}
    ${summaryBody({ prefix: "tools.", wait: sync ? "" : "await ", approval })}
  `
}

function checkSummary(value, approved) {
  assert.equal(value.openOrders, 3)
  assert.equal(value.totalCents, 6465)
  assert.equal(value.approved, approved)
}

function completed(result) {
  assert.equal(result.status, "completed")
  return result.value
}

export {
  checkSummary,
  completed,
  customerId,
  effects,
  runSource,
  tools,
  ts0Source,
}
