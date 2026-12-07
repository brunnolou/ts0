// The example shop's functions. Your app passes in its own.
type Order = { id: string; status: string }
type Shop = {
  listOrders: (
    customerId: string
  ) => readonly Order[] | Promise<readonly Order[]>
  getOrderTotal: (orderId: string) => number | Promise<number>
}

function readId(value: unknown): string {
  if (typeof value !== "string") {
    throw new TypeError("Expected an ID")
  }
  return value
}

export { readId }
export type { Order, Shop }
