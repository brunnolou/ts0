import uiSdkReact from "@ui-sdk/react/package.json" with { type: "json" }
import { build } from "esbuild"
import { measureSize, printSizes } from "../../../benchmark/measure-size.mjs"

const peers = ["@ui-sdk/core", "@ui-sdk/react", "react", "react-dom"]
const reactSubpaths = Object.keys(uiSdkReact.exports).map(
  (subpath) => `@ui-sdk/react${subpath.slice(1)}`
)

printSizes(
  await measureSize(build, import.meta.url, {
    name: "@ts0/ui-sdk",
    external: [
      ...peers,
      ...reactSubpaths,
      "@ts0/core",
      "@ts0/core/source",
      "@ts0/react",
    ],
    assembledExternal: peers,
  })
)
