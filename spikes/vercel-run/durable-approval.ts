import { compileAsync } from "@ts0/core/async"
import { createRun, runDurable } from "@ts0/core/durable"

// The agent wrote this: refunds over $100 wait for a manager
const agentCode = `
import { askManager } from "shop"

export async function refund(orderId: string, cents: number) {
  if (cents > 10000) {
    const approved = await askManager(orderId)
    if (!approved) {
      return 0
    }
  }
  return cents
}
`

// Manager decisions, keyed by the paused call
const decisions = new Map<string, boolean>()

const program = compileAsync(agentCode, {
  effects: {
    shop: {
      askManager(context) {
        if (!("runId" in context)) {
          throw new Error("Approvals need a durable run")
        }
        // No decision yet: pause the run here
        return decisions.get(context.key) ?? context.pending
      },
    },
  },
})

// The journal records each completed step. Keep it in your database.
const run = { runId: "refund-order-7", scope: "refunds:v1" }
const journal: unknown[] = JSON.parse(
  createRun(program, "refund", ["order-7", 25_000], run)
)

function activate() {
  return runDurable(program, {
    ...run,
    journal: JSON.stringify(journal),
    async append({ expectedPosition, record }) {
      if (expectedPosition !== journal.length - 1) {
        return false
      }
      journal.push(record)
      return true
    },
  })
}

const paused = await activate() // status: "suspended"
if (paused.status === "suspended") {
  decisions.set(paused.key, true) // Later, the manager approves
}
const result = await activate() // status: "done", value: 25000

export { paused, result }
