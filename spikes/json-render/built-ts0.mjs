import { registerHooks } from "node:module"
import { fileURLToPath } from "node:url"

const built = (path) =>
  fileURLToPath(new URL(`../../packages/${path}`, import.meta.url))
const builtTs0 = {
  "@ts0/core": built("core/dist/index.js"),
  "@ts0/core/source": built("core/dist/source.js"),
  "@ts0/react": built("react/dist/index.js"),
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(builtTs0[specifier] ?? specifier, context)
  },
})

export { builtTs0 }
