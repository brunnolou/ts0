import { compileAsync } from "@ts0/core/async"
import { createRun, runDurable } from "@ts0/core/durable"
import type { RunOptions } from "@ts0/core/durable"
import { readId, type Shop } from "./shop.ts"

function createRefundRunner(
  source: string,
  getOrderTotal: Shop["getOrderTotal"],
  requestOrReadDecision: (key: string, orderId: string) => boolean | undefined
) {
  const program = compileAsync(source, {
    effects: {
      shop: {
        getOrderTotal: (_context, id) => getOrderTotal(readId(id)),
        askManager(context, id) {
          if (!("runId" in context)) {
            throw new Error("Approval requires a durable run")
          }
          return (
            requestOrReadDecision(context.key, readId(id)) ?? context.pending
          )
        },
      },
    },
  })

  return {
    start(orderId: string, identity: Pick<RunOptions, "runId" | "scope">) {
      return createRun(program, "refund", [orderId], identity)
    },
    activate(options: RunOptions) {
      return runDurable(program, options)
    },
  }
}

export { createRefundRunner }
