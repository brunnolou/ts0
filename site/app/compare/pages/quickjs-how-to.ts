import { compile } from "@ts0/core"

// A pricing rule one store wrote: 10% off orders of 10 or more
const rule = `
export function price(unitCents: number, quantity: number): number {
  const subtotal = unitCents * quantity
  return quantity >= 10 ? Math.floor(subtotal * 0.9) : subtotal
}
`

// Compile once. Limits stop a rule that runs too long or uses too much memory
const pricing = compile(rule, {
  limits: { maxFuel: 2_000, maxMemory: 2_000 },
})

// Call it synchronously for each order line
const cents = pricing.call("price", [250, 12]) // 2700

export { cents, pricing }
