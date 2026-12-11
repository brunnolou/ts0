import { compile, Ts0Error, type Limits } from "@ts0/core"
import { DomError } from "@ts0/dom"
import { CatalogError, formatRenderError } from "@ts0/react"
import {
  controllerSource,
  dryRunController,
  type TriageInput,
} from "../dom/triage-scope"
import { compileSlot } from "./programs"

type Preset = {
  label: string
  target: "core" | "react" | "dom"
  code: string
  source: string
  limits?: Limits
}

const stepOnly = controllerSource.slice(
  0,
  controllerSource.indexOf("export function project")
)
const presets: readonly Preset[] = [
  {
    label: "Fuel exhaustion",
    target: "core",
    code: "FUEL_EXCEEDED",
    limits: { maxFuel: 2_000, maxMemory: 16_384 },
    source: `export function main() {
  const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  let sum = 0
  for (const a of values) {
    for (const b of values) {
      for (const c of values) {
        sum = sum + a + b + c
      }
    }
  }
  return sum
}`,
  },
  {
    label: "Unbounded while",
    target: "core",
    code: "FUEL_EXCEEDED",
    limits: { maxFuel: 2_000, maxMemory: 16_384 },
    source: "export function main() { while (true) {} }",
  },
  {
    label: "Array allocation",
    target: "core",
    code: "MEMORY_LIMIT",
    limits: { maxFuel: 2_000, maxMemory: 128 },
    source: `export function main() {
  let values = [0]
  for (const _ of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    values = values.concat(values)
  }
  return values.length
}`,
  },
  {
    label: "Access eval",
    target: "core",
    code: "UNKNOWN_IDENTIFIER",
    source: 'export function main() { return eval("1 + 1") }',
  },
  {
    label: "Access window",
    target: "core",
    code: "UNKNOWN_IDENTIFIER",
    source: "export function main() { return window }",
  },
  {
    label: "Reserved object key",
    target: "core",
    code: "RESERVED_KEY",
    source: 'export function main() { return { ["__proto__"]: 0 } }',
  },
  {
    label: "Unknown component",
    target: "react",
    code: "UNKNOWN_COMPONENT",
    source:
      'export function View() { return { type: "MissingWidget", props: {}, children: [] } }',
  },
  {
    label: "Raw click prop",
    target: "react",
    code: "INVALID_PROP",
    source:
      'export function View() { return <Heading title="Test" onClick="blocked" /> }',
  },
  {
    label: "Script URL",
    target: "react",
    code: "INVALID_PROP",
    source:
      'export function View() { return <Link href="javascript:0" label="Test" /> }',
  },
  {
    label: "Invalid prop type",
    target: "react",
    code: "INVALID_PROP",
    source: "export function View() { return <Heading title={42} /> }",
  },
  {
    label: "Raw style attribute",
    target: "dom",
    code: "INVALID_PATCH",
    source:
      stepOnly +
      'export function project() { return { triage: { attrs: { style: "color: red" } } } }',
  },
  {
    label: "Raw event attribute",
    target: "dom",
    code: "INVALID_PATCH",
    source:
      stepOnly +
      'export function project() { return { triage: { attrs: { onclick: "blocked" } } } }',
  },
  {
    label: "Out-of-range CSS variable",
    target: "dom",
    code: "INVALID_PATCH",
    source:
      stepOnly +
      'export function project() { return { triage: { vars: { "--sla-pct": 101 } } } }',
  },
]

function runPreset(preset: Preset, data: TriageInput) {
  switch (preset.target) {
    case "core":
      return compile(preset.source, { limits: preset.limits }).call("main")
    case "react":
      return compileSlot(preset.source).render()
    case "dom":
      return dryRunController(preset.source, data)
  }
}

function describeError(error: unknown) {
  if (error instanceof DomError) {
    return {
      family: "DomError",
      code: error.code,
      category: "dom",
      message: error.message,
      span: undefined,
    }
  }
  const family =
    error instanceof Ts0Error
      ? "Ts0Error"
      : error instanceof CatalogError
        ? "CatalogError"
        : "Error"
  return { family, ...formatRenderError(error) }
}

export { describeError, presets, runPreset }
export type { Preset }
