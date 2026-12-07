import { registerHooks } from "node:module"
import { pathToFileURL } from "node:url"
import { transformSync } from "esbuild"
import { ts0Dist } from "./assets.mjs"

function registerTs0Modules(sources) {
  const tsx = new Map(
    Object.entries(sources).map(([file, source]) => [
      new URL(file, import.meta.url).href,
      source,
    ])
  )

  return registerHooks({
    resolve(specifier, context, next) {
      const path = ts0Dist[specifier]
      return next(path ? pathToFileURL(path).href : specifier, context)
    },
    load(url, context, next) {
      const source = tsx.get(url)
      if (source === undefined) {
        return next(url, context)
      }
      return {
        format: "module",
        source: transformSync(source, { loader: "tsx", jsx: "automatic" }).code,
        shortCircuit: true,
      }
    },
  })
}

export { registerTs0Modules }
