import { admitA2ui, renderA2ui } from "@ts0-spike/a2ui/host"
import { compileTsxView, Ts0View } from "@ts0/react"
import { createElement } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { catalog, components } from "./ts0-host.ts"
import {
  thresholdCatalog,
  thresholdComponents,
} from "../../site/app/compare/pages/json-render-threshold.ts"
import { admitJson, renderJson } from "./json-render-host.mjs"

const statefulComponents = { Panel: components.Panel, ...thresholdComponents }

function frame() {
  return new Promise((resolve) => requestAnimationFrame(resolve))
}

function stats(durations) {
  durations.sort((a, b) => a - b)
  const at = (p) =>
    Math.round(durations[Math.ceil(durations.length * p) - 1] * 100) / 100
  return { value: at(0.5), p95: at(0.95), samples: durations.length }
}

function presentation(container) {
  const copy = container.cloneNode(true)
  for (const element of copy.querySelectorAll("*")) {
    if (
      element.localName.startsWith("a2ui-react-") &&
      element.style.display === "contents"
    ) {
      element.replaceWith(...element.childNodes)
    }
  }
  return copy.innerHTML
}

async function measure({ fixtures, examples, expected }) {
  const container = document.getElementById("app")
  const root = createRoot(container)
  const measurements = {}
  for (const [example, { tsx, spec, a2ui }] of Object.entries(examples)) {
    const data = example === "list" ? fixtures : undefined
    const views = [
      () =>
        createElement(Ts0View, {
          view: compileTsxView(tsx, {
            catalog: data ? catalog : thresholdCatalog,
          }),
          data,
          components: data ? components : statefulComponents,
        }),
      () => renderJson(admitJson(spec), data),
      () => renderA2ui(admitA2ui(a2ui, example), data),
    ]
    for (const [index, view] of views.entries()) {
      flushSync(() => root.render(view()))
      if (presentation(container) !== expected[example]) {
        throw new Error(`${example} renderer ${index}: ${container.innerHTML}`)
      }
      if (example === "control") {
        const [raise, toggle, reset] = container.querySelectorAll("button")
        for (const [button, threshold] of [
          [raise, "2"],
          [toggle, "2"],
          [raise, "4"],
          [raise, "5"],
          [reset, "1"],
          [raise, "2"],
        ]) {
          button.click()
          await frame()
          if (container.querySelector("output")?.textContent !== threshold) {
            throw new Error(
              `${example} renderer ${index}: expected ${threshold}, got ${container.innerHTML}`
            )
          }
        }
      }
      flushSync(() => root.render(null))
    }

    const samples = 240
    const warmup = 60
    const durations = views.map(() => [])
    for (let i = 0; i < warmup + samples; i++) {
      for (let offset = 0; offset < views.length; offset++) {
        const index = (i + offset) % views.length
        const start = performance.now()
        flushSync(() => root.render(views[index]()))
        const elapsed = (performance.now() - start) * 1000
        if (i >= warmup) {
          durations[index].push(elapsed)
        }
        flushSync(() => root.render(null))
      }
    }
    measurements[example] = durations.map(stats)
  }
  root.unmount()
  return measurements
}

export { measure }
