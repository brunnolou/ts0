import { compileAsync } from "@ts0/core/async"
import { readId, type Shop } from "./shop.ts"

function createOrderRunner(source: string, shop: Shop) {
  const program = compileAsync(source, {
    effects: {
      shop: {
        listOrders: (_context, id) => shop.listOrders(readId(id)),
        getOrderTotal: (_context, id) => shop.getOrderTotal(readId(id)),
      },
    },
  })
  return (customerId: string) => program.call("totalOpenOrders", [customerId])
}

export { createOrderRunner }
