import { readFileSync } from "node:fs"
import { transform } from "sucrase"
import Sval from "sval"

function compilePricingFixture() {
  // Sval shares host prototypes. Keep this bundled fixture trusted.
  const typedRule = readFileSync(
    new URL("./pricing.ts.txt", import.meta.url),
    "utf8"
  )
  const { code } = transform(typedRule, {
    transforms: ["typescript"],
    disableESTransforms: true,
  })
  const interpreter = new Sval({ sourceType: "module" })
  interpreter.run(code)
  return (order) => interpreter.exports.price(order)
}

export { compilePricingFixture }
