import { build } from "esbuild"
import { measureSize, printSizes } from "../../../benchmark/measure-size.mjs"

printSizes(
  await measureSize(build, import.meta.url, {
    name: "@ts0/react",
    external: ["react", "@ts0/core", "@ts0/core/source"],
    forbidden:
      /\b(?:eval|Function)\s*\(|\bnew\s+Function\b|["']node:|\b(?:meriyah|esbuild|zod)\b/,
  })
)
