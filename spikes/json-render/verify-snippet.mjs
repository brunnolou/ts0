import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { createElement, isValidElement } from "react"
import { renderToString } from "react-dom/server"
import "./built-ts0.mjs"
import { inputFingerprint, measuredVersions } from "./measurement-inputs.mjs"

const { compileTsxView, renderTree } = await import("@ts0/react")
const { catalog, renderIncidents } = await import("./ts0-host.ts")
const { thresholdCatalog } =
  await import("../../site/app/compare/pages/json-render-threshold.ts")

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8")
const fixtures = JSON.parse(read("./fixtures.json"))
const source = readFileSync(0, "utf8")

function checkIncidents() {
  const view = compileTsxView(source, { catalog })
  assert.equal(view.reducer, undefined)
  const tree = view.render(fixtures)
  assert.equal(tree.children[0].props.count, 2)
  assert.deepEqual(
    tree.children[1].children.map(({ props }) => [
      props.title,
      props.severity,
      props.minutes,
    ]),
    [
      ["API outage", 3, 11],
      ["Queue delay", 1, 3],
    ]
  )
}

function checkThreshold() {
  const view = compileTsxView(source, { catalog: thresholdCatalog })
  let state = view.initialState()
  const placeholder = () => null
  const components = {
    Panel: placeholder,
    Threshold: placeholder,
    Button: placeholder,
  }
  function render() {
    return renderTree(view.render(undefined, state), components, {
      onAction(action) {
        state = view.reducer(state, action)
      },
    })
  }
  for (const [label, threshold, escalated] of [
    ["Raise", 2, false],
    ["Toggle escalation", 2, true],
    ["Raise", 4, true],
    ["Raise", 5, true],
    ["Reset", 1, false],
  ]) {
    const button = render().props.children.find(
      (child) => child.props.label === label
    )
    assert(button, label)
    button.props.onPress()
    assert.deepEqual({ ...state }, { threshold, escalated })
    assert.equal(render().props.children[0].props.value, threshold)
  }
}

async function checkHost() {
  const howTo = new URL(
    "../../site/app/compare/pages/json-render-how-to.tsx",
    import.meta.url
  )
  assert.equal(source, readFileSync(howTo, "utf8").trim())
  const results = JSON.parse(read("./results.json"))
  assert.equal(
    results.inputsSha256,
    inputFingerprint(),
    "Re-run the json-render spike"
  )
  assert.deepEqual(
    results.versions,
    measuredVersions(),
    "Re-run the json-render spike"
  )
  const { tokenMetrics } = await import("./token-metrics.mjs")
  for (const metric of tokenMetrics()) {
    assert.deepEqual(
      results.metrics.find(({ id }) => id === metric.id),
      metric,
      "Re-run the json-render token measurements"
    )
  }
  assert(isValidElement(renderIncidents(read("./incidents.tsx.txt"), fixtures)))

  const { transformSync } = await import("esbuild")
  registerHooks({
    load(url, context, nextLoad) {
      if (url !== howTo.href) {
        return nextLoad(url, context)
      }
      const { code } = transformSync(source, {
        loader: "tsx",
        jsx: "automatic",
      })
      return { format: "module", source: code, shortCircuit: true }
    },
  })
  const { OpenTasks } = await import(howTo.href)
  const tasks = [
    { id: "a", title: "Write release notes", priority: 2, done: false },
    { id: "b", title: "Fix login", priority: 1, done: false },
    { id: "c", title: "Rotate keys", priority: 1, done: true },
  ]
  assert.equal(
    renderToString(createElement(OpenTasks, { tasks })).replaceAll(
      "<!-- -->",
      ""
    ),
    "<ul><li>Fix login · P1</li><li>Write release notes · P2</li></ul>"
  )
}

const checks = {
  incidents: checkIncidents,
  threshold: checkThreshold,
  host: checkHost,
}
await checks[process.argv[2]]()
