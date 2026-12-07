import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { compileSpecStream, defineCatalog } from "@json-render/core"
import { schema } from "@json-render/react/schema"
import { a2uiOutput, a2uiPrompt } from "@ts0-spike/a2ui/prompts"
import { countTokens } from "gpt-tokenizer/encoding/o200k_base"
import { guestReference } from "../../examples/story/server/guest-reference.ts"
import { catalog } from "./json-render-host.mjs"

const examples = [
  {
    id: "filtered-list",
    a2ui: "list",
    name: "filtered list",
    fixture: "incidents",
    components: ["Panel", "List", "Summary", "IncidentRow"],
    jsonRules: [
      "The app supplies /incidents sorted by descending severity. Each incident has id, title, open, severity and openedAt. It also supplies /openCount and /now. Keep this app-owned data out of the generated state.",
      "A registered $computed function minutesOpen takes now and openedAt in Unix milliseconds and returns the elapsed whole minutes.",
    ],
    tsxRules: [
      "Export View(data). The host supplies now and incidents. Each incident has id and title strings, an open boolean and numeric severity and openedAt fields. Timestamps are Unix milliseconds.",
      "Use Panel and List as containers, Summary with a numeric count, and IncidentRow with a string title and numeric severity and minutes.",
    ],
  },
  {
    id: "stateful-control",
    a2ui: "control",
    name: "stateful control",
    fixture: "threshold",
    components: ["Panel", "Threshold", "Button"],
    actions: catalog.data.actions,
    jsonRules: [
      "Button emits press. The registered raise action updates the policy threshold. It increases by two in escalation mode or by one otherwise, capped at five.",
      "Keep a policy object in state with numeric threshold and boolean escalated fields.",
    ],
    tsxRules: [
      "Export initialState(), reducer(state, action), and View(data, state). State has numeric threshold and boolean escalated fields.",
      "Use Panel as a container, Threshold with a numeric value, and Button with a string label and an onPress action descriptor.",
    ],
  },
]

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8")

function streamPatches(spec) {
  const pointer = (key) => key.replaceAll("~", "~0").replaceAll("/", "~1")
  const add = (path, value) => ({ op: "add", path, value })
  const elements = Object.entries(spec.elements).map(([key, element]) =>
    add(`/elements/${pointer(key)}`, element)
  )
  const state = Object.entries(spec.state ?? {}).map(([key, value]) =>
    add(`/state/${pointer(key)}`, value)
  )
  // The second element in the stateful example reads the policy from state.
  const output = [
    add("/root", spec.root),
    ...elements.slice(0, 2),
    ...state,
    ...elements.slice(2),
  ]
    .map((patch) => JSON.stringify(patch))
    .join("\n")
  assert.deepEqual(compileSpecStream(output), spec)
  return output
}

function tokenMetric(id, label, method, tsx, alternatives) {
  return {
    id,
    label,
    unit: "count",
    better: "lower",
    method: `o200k_base tokens. ${method}`,
    values: [
      { subject: "ts0", label: tsx.label, value: countTokens(tsx.text) },
      ...alternatives.map(({ label, text }) => ({
        subject: "alternative",
        label,
        value: countTokens(text),
      })),
    ],
  }
}

function tokenMetrics() {
  return examples.flatMap((example) => {
    const {
      id,
      name,
      fixture,
      components,
      actions,
      jsonRules,
      tsxRules,
      a2ui,
    } = example
    const tsx = read(`./${fixture}.tsx.txt`).trim()
    const spec = JSON.parse(read(`./${fixture}.json`))
    const jsonPrompt = defineCatalog(schema, {
      components: Object.fromEntries(
        components.map((name) => [name, catalog.data.components[name]])
      ),
      actions,
    }).prompt({ mode: "standalone", customRules: jsonRules })
    assert.match(jsonPrompt, /OUTPUT FORMAT \(JSONL/)
    const tsxPrompt = [
      guestReference.trim(),
      "Output only a TSX module. Use the catalog tags without imports.",
      ...tsxRules,
    ].join("\n\n")
    return [
      tokenMetric(
        `${id}-output`,
        `Model output tokens · ${name}`,
        "The displayed TSX, json-render’s requested JSONL patches and its minified spec, and A2UI’s minified Direct JSON wire messages. Shared app data is excluded.",
        { label: "ts0, TSX", text: tsx },
        [
          { label: "json-render, streamed patches", text: streamPatches(spec) },
          { label: "json-render, compact JSON", text: JSON.stringify(spec) },
          {
            label: "A2UI, Direct JSON",
            text: JSON.stringify(JSON.parse(a2uiOutput(a2ui))),
          },
        ]
      ),
      tokenMetric(
        `${id}-instructions`,
        `Instruction tokens · ${name}`,
        "ts0 uses the Story Studio guest reference and app contracts. json-render uses catalog.prompt() with app rules. A2UI uses the Agent SDK’s Direct JSON promptSnippet for the example catalog. The user request and API framing are excluded.",
        { label: "ts0", text: tsxPrompt },
        [
          { label: "json-render", text: jsonPrompt },
          { label: "A2UI", text: a2uiPrompt(a2ui) },
        ]
      ),
    ]
  })
}

export { tokenMetrics }
