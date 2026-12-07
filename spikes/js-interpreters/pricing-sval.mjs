import { transform } from "sucrase"
import Sval from "sval"

const limits = { maxSourceLength: 4_096 }

function compilePricingRule(typedRule) {
  if (typedRule.length > limits.maxSourceLength) {
    throw new RangeError("Pricing rule is too long")
  }
  const { code } = transform(typedRule, {
    transforms: ["typescript"],
    disableESTransforms: true,
  })
  const interpreter = new Sval({ sourceType: "module" })
  interpreter.run(code)
  return (order) => interpreter.exports.price(order)
}

export { compilePricingRule }
