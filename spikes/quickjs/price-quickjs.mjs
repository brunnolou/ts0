import variant from "@jitl/quickjs-wasmfile-release-sync"
import {
  newQuickJSWASMModuleFromVariant,
  Scope,
  shouldInterruptAfterDeadline,
} from "quickjs-emscripten-core"
import { transform } from "sucrase"

const deadlineMs = 50

async function preparePrice(typedSource) {
  const { code } = transform(typedSource, {
    transforms: ["typescript"],
    disableESTransforms: true,
  })
  const quickjs = await newQuickJSWASMModuleFromVariant(variant)
  const scope = new Scope()
  try {
    const runtime = scope.manage(
      quickjs.newRuntime({
        memoryLimitBytes: 1_048_576,
        maxStackSizeBytes: 262_144,
      })
    )
    const startDeadline = () =>
      runtime.setInterruptHandler(
        shouldInterruptAfterDeadline(Date.now() + deadlineMs)
      )
    const vm = scope.manage(runtime.newContext())
    startDeadline()
    using exports = vm.unwrapResult(
      vm.evalCode(code, "price.js", { type: "module" })
    )
    const price = scope.manage(vm.getProp(exports, "price"))

    return {
      priceLine(unitCents, quantity) {
        using amount = vm.newNumber(unitCents)
        using count = vm.newNumber(quantity)
        startDeadline()
        using result = vm.unwrapResult(
          vm.callFunction(price, vm.undefined, amount, count)
        )
        return vm.dump(result)
      },
      [Symbol.dispose]() {
        scope.dispose()
      },
    }
  } catch (error) {
    scope.dispose()
    throw error
  }
}

export { preparePrice }
