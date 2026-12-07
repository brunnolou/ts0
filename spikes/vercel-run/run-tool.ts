import { compileAsync } from "@ts0/core/async"

// Your shop's orders. A real app would read them from its database.
const orders = new Map([
  ["order-1", { status: "late", cents: 2_500 }],
  ["order-2", { status: "delivered", cents: 4_000 }],
])

// The agent wrote this. It can only call the shop functions you pass in below.
const agentCode = `
import { getOrder } from "shop"

export async function refundCents(orderId: string) {
  const order = await getOrder(orderId)
  return order.status === "late" ? order.cents : 0
}
`

const program = compileAsync(agentCode, {
  effects: {
    shop: {
      getOrder(_context, orderId) {
        const order = orders.get(String(orderId))
        if (!order) {
          throw new Error("Unknown order")
        }
        return order
      },
    },
  },
})

const refund = await program.call("refundCents", ["order-1"]) // 2500

export { program, refund }
