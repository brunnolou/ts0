import { firstResult } from "./cold.mjs"

const paths = {
  ts0: "./node_modules/@ts0/core/dist/index.js",
  minimal: "./quickjs-minimal.mjs",
  default: "./quickjs-default.mjs",
  strip: "./strip.mjs",
}

const [, , id, jsSource] = process.argv
console.log(await firstResult(id, (name) => import(paths[name]), jsSource))
