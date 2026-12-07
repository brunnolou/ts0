import { run } from "run"
import { readId, type Shop } from "./shop.ts"

function totalOpenOrders(source: string, customerId: string, shop: Shop) {
  return run({
    source,
    hostFunctions: {
      request: { customerId: () => customerId },
      shop: {
        listOrders: (id: unknown) => shop.listOrders(readId(id)),
        getOrderTotal: (id: unknown) => shop.getOrderTotal(readId(id)),
      },
    },
  })
}

export { totalOpenOrders }
