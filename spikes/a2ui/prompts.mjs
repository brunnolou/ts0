import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  A2uiGenerator,
  CatalogConfig,
  DirectJsonDecompiler,
  DirectJsonFormatFactory,
} from "@a2ui/agent"
import { catalogs } from "./catalogs.mjs"

const examples = {
  list: "filtered-list.json",
  control: "stateful-control.json",
}

function a2uiOutput(example) {
  return readFileSync(new URL(examples[example], import.meta.url), "utf8")
}

function a2uiPrompt(example) {
  const catalog = catalogs[example]
  const generator = new A2uiGenerator([new CatalogConfig(catalog)])
  const processor = generator.createProcessor(
    { "1.0": { supportedCatalogIds: [catalog.id] } },
    new DirectJsonFormatFactory()
  )
  const messages = JSON.parse(a2uiOutput(example))
  const json = new DirectJsonDecompiler()
  const reply = json.wrap([
    { type: "a2ui", a2uiRaw: json.decompile(messages), isFinal: true },
  ])
  assert.deepEqual(
    processor.parseResponse(reply).flatMap(({ a2ui }) => a2ui ?? []),
    messages
  )
  return processor.promptSnippet
}

export { a2uiOutput, a2uiPrompt }
