import variant from "@jitl/quickjs-wasmfile-release-sync"
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core"

function loadQuickJS() {
  return newQuickJSWASMModuleFromVariant(variant)
}

export { loadQuickJS }
