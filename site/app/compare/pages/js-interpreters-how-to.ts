import { compile } from "@ts0/core"

// A shipping rule one store wrote in your rules editor
const rule = `
export function shippingCents(weightKg: number, express: boolean): number {
  const base = weightKg <= 2 ? 400 : 900
  return express ? base * 2 : base
}
`

// Compile once. Limits stop a rule that runs too long or uses too much memory
const shipping = compile(rule, {
  limits: { maxFuel: 2_000, maxMemory: 2_000 },
})

// Call it for each order
const cents = shipping.call("shippingCents", [3, true]) // 1800

export { cents, shipping }
