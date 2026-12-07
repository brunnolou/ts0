import { callNumbers, moduleFunction } from "./quickjs-api.mjs"
import { assertResult, pricing } from "./workloads.mjs"

async function firstResult(id, load, jsSource) {
  const start = performance.now()
  if (id === "ts0") {
    const engine = await load("ts0")
    const result = engine
      .compile(pricing.source)
      .call(pricing.name, pricing.args)
    const elapsed = performance.now() - start
    assertResult(pricing, result)
    return elapsed
  }

  const [wasm, source] = await Promise.all([
    load(id.replace(/-ts$/, "")).then((engine) => engine.loadQuickJS()),
    id.endsWith("-ts")
      ? load("strip").then(({ stripTypes }) => stripTypes(pricing.source))
      : jsSource,
  ])
  const vm = wasm.newContext()
  try {
    const fn = moduleFunction(vm, source, pricing.name)
    return fn.consume((handle) => {
      const result = callNumbers(vm, handle, pricing.args)
      const elapsed = performance.now() - start
      assertResult(pricing, result)
      return elapsed
    })
  } finally {
    vm.dispose()
  }
}

export { firstResult }
