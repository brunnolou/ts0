import { createRunner, getHostFunctionContext } from "run"
import { readId, type Shop } from "./shop.ts"

function createRefundRunner(
  source: string,
  orderId: string,
  getOrderTotal: Shop["getOrderTotal"],
  continuationSecret: string
) {
  const runner = createRunner({ continuationSecret })
  const input = {
    source,
    continuationContext: { orderId },
    hostFunctions: {
      request: { orderId: () => orderId },
      shop: {
        getOrderTotal: (id: unknown) => getOrderTotal(readId(id)),
        askManager(value: unknown) {
          const id = readId(value)
          const context = getHostFunctionContext()
          const resume = context.resume
          if (!resume) {
            return context.interrupt({ kind: "approval", id })
          }
          return resume.resolution === true
        },
      },
    },
  }

  return {
    start: () => runner.run(input),
    resume(continuation: string, interruptionId: string, approved: boolean) {
      return runner.run({
        ...input,
        continuation,
        resolutions: [{ interruptionId, value: approved }],
      })
    },
  }
}

export { createRefundRunner }
