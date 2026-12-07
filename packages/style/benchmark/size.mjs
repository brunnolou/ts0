import { build } from "esbuild"
import { measureSize, printSizes } from "../../../benchmark/measure-size.mjs"

printSizes(await measureSize(build, import.meta.url, { name: "@ts0/style" }))
