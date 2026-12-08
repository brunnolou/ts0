import { build } from "esbuild"
import { measureSize, printSizes } from "../../../benchmark/measure-size.mjs"

const peers = ["ai", "zod"]
const entries = [
  ["@ts0/ai", "src/index.ts", ["@ts0/core"]],
  ["@ts0/ai/async", "src/async.ts", ["@ts0/core", "@ts0/core/async"]],
  ["@ts0/ai/react", "src/react.ts", ["@ts0/core/source", "@ts0/react"]],
]

printSizes(
  ...(await Promise.all(
    entries.map(([name, entry, packages]) =>
      measureSize(build, import.meta.url, {
        name,
        entry,
        external: [...peers, ...packages],
        assembledExternal: peers,
        ...(name.endsWith("/async") && {
          forbidden: /\beval\s*\(|\bnew\s+Function\b|["'`]node:|JOURNAL_/,
        }),
      })
    )
  ))
)
