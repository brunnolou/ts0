import { execFileSync } from "node:child_process"
import { expect, it } from "vitest"

// A server without a bundler imports these by path and runs TypeScript with
// Node's type stripping, so neither may import a relative module.
it("loads the tool definitions in plain Node", () => {
  const url = (file: string) =>
    JSON.stringify(new URL(`../src/${file}`, import.meta.url).href)
  const script = `
const { viewScriptSchema } = await import(${url("view-script-schema.ts")})
const { viewToolSchemas } = await import(${url("view-tool-schemas.ts")})
const { tools, instructions } = viewScriptSchema({ module: "ui", hasPreview: true })
console.log(JSON.stringify({
  script: Object.keys(tools),
  module: instructions.includes('"ui"'),
  direct: Object.keys(viewToolSchemas),
}))`
  const output = execFileSync(
    process.execPath,
    ["--input-type=module", "--eval", script],
    { encoding: "utf8" }
  )
  expect(JSON.parse(output)).toEqual({
    script: ["run_view_script"],
    module: true,
    direct: [
      "read_view",
      "write_view",
      "edit_view",
      "edit_element",
      "list_components",
    ],
  })
})
