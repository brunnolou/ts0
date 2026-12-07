import { compile } from "@ts0/core"

function preparePrice(source) {
  const program = compile(source)

  return {
    priceLine(unitCents, quantity) {
      return program.call("price", [unitCents, quantity])
    },
  }
}

export { preparePrice }
