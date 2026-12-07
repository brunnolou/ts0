import { compile } from "@ts0/core"

const limits = { maxSourceLength: 4_096 }

function compilePricingRule(typedRule) {
  const program = compile(typedRule, { limits })
  return (order) => program.call("price", [order])
}

export { compilePricingRule }
