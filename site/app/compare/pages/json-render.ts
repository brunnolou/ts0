import { checkWithNode } from "../check-snippet"
import { readRepositoryFile } from "../files"
import { metricRatio, metricValue } from "../metric-format"
import { findMetric, loadResults } from "../results"
import type { ComparisonPage, SourceLink } from "../types"
import { JsonDiagram, Ts0Diagram } from "./json-render-diagrams"

const fromSpike = (file: string) =>
  readRepositoryFile(`spikes/json-render/${file}`).trim()

const incidentSource = fromSpike("incidents.tsx.txt")
const check = (name: string) =>
  checkWithNode("spikes/json-render/verify-snippet.mjs", name)

const jsonDocs = (label: string, page: string): SourceLink => ({
  label,
  href: `https://json-render.dev/docs/${page}`,
  version: "0.23.2",
})
const catalogDocs = jsonDocs("json-render catalog", "catalog")
const registryDocs = jsonDocs("React registry", "registry")
const visibilityDocs = jsonDocs("Visibility and filtering", "visibility")
const dataDocs = jsonDocs("Data binding", "data-binding")
const actionDocs = jsonDocs("Actions", "actions")
const jsonRelease = {
  label: "json-render source",
  href: "https://github.com/vercel-labs/json-render/tree/v0.23.2",
  version: "0.23.2",
}
const a2uiDocs = {
  label: "A2UI catalogs",
  href: "https://a2ui.org/concepts/catalogs/",
  version: "v1.0",
}
const a2uiActions = {
  label: "A2UI actions and functions",
  href: "https://a2ui.org/concepts/actions-and-functions/",
  version: "v1.0",
}
const a2uiRenderer = {
  label: "A2UI React renderer",
  href: "https://www.npmjs.com/package/@a2ui/react/v/0.15.0",
  version: "0.15.0",
}
const a2uiAgent = {
  label: "A2UI Agent SDK",
  href: "https://www.npmjs.com/package/@a2ui/agent/v/0.1.0",
  version: "0.1.0",
}
const repoDocs = "https://github.com/brunnolou/ts0/blob/main/docs/"
const review = {
  label: "Security review, Dec 6, 2026",
  href: repoDocs + "security-review.md",
}
const boundary = {
  label: "Boundary review",
  href: repoDocs + "boundary-review.md",
}
const limitations = {
  label: "Language limitations",
  href: repoDocs + "limitations.md",
}
const measured = {
  label: "Measured results",
  href: "/compare/json-render/#measurements",
}

const results = loadResults("json-render")
const bundle = findMetric(results, "bundle-gzip")
function bundleBytes(label: string) {
  const entry = bundle.values.find((value) => value.label === label)
  if (!entry) {
    throw new Error(`Missing browser bundle measurement for ${label}`)
  }
  return entry.value
}
const ts0Bytes = bundleBytes("ts0")
const jsonBytes = bundleBytes("json-render")
const a2uiBytes = bundleBytes("A2UI")
const jsonRatio = metricRatio(jsonBytes, ts0Bytes)
const a2uiRatio = metricRatio(a2uiBytes, ts0Bytes)
const size = (bytes: number) => metricValue(bytes, "bytes")
const bundleClaim =
  jsonRatio && a2uiRatio
    ? `Including the React renderer, the ${size(ts0Bytes)} gzip bundle is ${jsonRatio} smaller than json-render (${size(jsonBytes)}) and ${a2uiRatio} smaller than A2UI (${size(a2uiBytes)}).`
    : `Gzip browser bundles with React renderers measured ${size(ts0Bytes)} for ts0, ${size(jsonBytes)} for json-render and ${size(a2uiBytes)} for A2UI.`

const instructions = findMetric(results, "filtered-list-instructions").values
const ts0Instructions = instructions.find(({ subject }) => subject === "ts0")
const fewestOtherInstructions = Math.min(
  ...instructions
    .filter(({ subject }) => subject === "alternative")
    .map(({ value }) => value)
)
const instructionRatio =
  ts0Instructions && metricRatio(fewestOtherInstructions, ts0Instructions.value)
const tokenClaim = instructionRatio
  ? ` Its prompt instructions use ${instructionRatio} fewer tokens than either catalog’s.`
  : ""

const jsonRender: ComparisonPage = {
  slug: "json-render",
  alternative: "JSON UI catalogs",
  title: "ts0 vs json-render and A2UI",
  description: `ts0 renders generated TSX in your React catalog with model-written logic. ${bundleClaim}`,
  hero: `ts0 renders model-written TSX through your React catalog. ${bundleClaim}${tokenClaim} The model can also write the filters, calculations and state transitions behind the view, which json-render and A2UI leave to host code.`,
  keyStats: [{ id: "bundle-gzip" }, { id: "filtered-list-instructions" }],
  diagrams: [
    {
      title: "ts0",
      description:
        "The model writes the view and its local logic. The host still owns the catalog.",
      Diagram: Ts0Diagram,
    },
    {
      title: "JSON catalog",
      description:
        "The model chooses components and refers to behavior the host already implements.",
      Diagram: JsonDiagram,
    },
  ],
  measurementNotes:
    "Example 1: a filtered list hides closed incidents, sorts by severity, and shows minutes open and an open count. Example 2: a stateful control adjusts an escalation threshold with Raise, Toggle and Reset. All three use the same presentation components. The ts0 instructions use the fewest prompt tokens. A2UI’s Direct JSON uses the fewest output tokens for these examples.",
  matrix: {
    isolation: {
      text: "The model sends data for an allowlisted catalog. Registered actions and functions run in the host.",
      sources: [catalogDocs, a2uiDocs],
    },
    language: {
      text: "Declarative JSON with bindings and catalog-defined components and functions.",
      sources: [dataDocs, a2uiDocs],
    },
    react: {
      text: "json-render maps specs to a React registry. The measured A2UI React renderer maps protocol messages to components registered with its catalog.",
      sources: [registryDocs, a2uiRenderer],
    },
    weight: {
      text: `${size(jsonBytes)} for json-render and ${size(a2uiBytes)} for A2UI React, gzip excluding React and React DOM.`,
      sources: [measured, a2uiRenderer],
    },
    csp: {
      text: "JSON payloads are interpreted as data. The renderer and custom components determine page CSP requirements.",
      sources: [catalogDocs, a2uiDocs],
    },
    ssr: {
      text: "json-render rendered HTML on Node. A2UI React 0.15.0 requires browser globals at import and could only be measured in Chromium.",
      sources: [measured, a2uiRenderer],
    },
    state: {
      text: "Bindings, conditions and predefined actions are declarative. General calculations live in registered host code.",
      sources: [dataDocs, actionDocs, a2uiActions],
    },
    limits: {
      text: "The catalog bounds the model’s vocabulary. Determinism and cost of registered functions depend on host code.",
      sources: [catalogDocs, a2uiDocs],
    },
  },
  table: [
    {
      label: "What the model controls",
      alternative: {
        text: "The model can select, arrange and bind catalog components. json-render supports repeat filtering. A2UI lists components and permitted functions in its catalog.",
        sources: [visibilityDocs, a2uiDocs],
      },
      ts0: {
        text: "The model can write view logic and reducers in a TypeScript subset. Unsupported constructs return diagnostics with source spans.",
        sources: [limitations],
      },
    },
    {
      label: "Where logic lives",
      alternative: {
        text: "Use built-in bindings and actions where they fit. Register host functions for operations like sorting or derived values.",
        sources: [dataDocs, actionDocs, a2uiActions],
      },
      ts0: "Filtering, sorting, derived metrics and state transitions can live in the guest source.",
    },
    {
      label: "Validation and render latency",
      alternative: {
        text: "The browser measurements include validation and React commit for both examples. json-render also produced server HTML. A2UI React 0.15.0 requires browser globals at import.",
        sources: [measured, jsonRelease, a2uiRenderer],
      },
      ts0: "The validation timing includes compiling the TSX, running it once and checking the resulting component tree.",
    },
    {
      label: "Security boundary",
      alternative: {
        text: "The model supplies data. Fixed widgets avoid guest-code execution. The host still authorizes actions and validates inputs.",
        sources: [catalogDocs, a2uiActions],
      },
      ts0: {
        text: "ts0 interprets guest code in-process with fuel, memory and stack limits. Safety depends on the compiler, runtime and boundary. Capabilities enter through host imports.",
        sources: [boundary, review],
      },
    },
    {
      label: "Runtime and compatibility",
      alternative: {
        text: "json-render provides a React adapter. A2UI is a protocol with platform-specific renderers.",
        sources: [registryDocs, a2uiDocs],
      },
      ts0: "Runs in browsers under strict CSP, on Node, and in Edge runtimes. ts0 is a beta with no compatibility guarantees before v1.",
    },
  ],
  code: [
    {
      title: "Example 1: a filtered list",
      description:
        "Say your app tracks incidents, and users ask the model for a list of the open ones. Each view hides closed incidents, puts the highest severity first and displays elapsed minutes and an open count. json-render uses built-in repeat filtering and calls host code for sorting, elapsed minutes and the count. A2UI binds a row template to the app’s filtered and sorted data.",
      alternative: {
        label: "json-render · generated spec",
        kind: "guest",
        source: fromSpike("incidents.json"),
      },
      ts0: {
        label: "ts0 · generated TSX",
        kind: "guest",
        source: incidentSource,
        check: check("incidents"),
      },
      supportingCode: [
        {
          label: "json-render · app logic for the filtered list",
          kind: "host",
          source: fromSpike("incident-extensions.mjs"),
        },
        {
          label: "A2UI · generated messages",
          kind: "guest",
          source: readRepositoryFile("spikes/a2ui/filtered-list.json").trim(),
        },
        {
          label: "A2UI · app logic for the filtered list",
          kind: "host",
          source: readRepositoryFile(
            "spikes/a2ui/filtered-list-logic.mjs"
          ).trim(),
        },
      ],
    },
    {
      title: "Example 2: a stateful control",
      description:
        "Say users ask the model for a control that sets when incidents escalate. Each view raises the threshold by one or two depending on escalation mode, caps it at five, and supports toggling and resetting. json-render uses built-in setState for toggle and reset. A2UI emits events the app handles locally.",
      alternative: {
        label: "json-render · generated spec",
        kind: "guest",
        source: fromSpike("threshold.json"),
      },
      ts0: {
        label: "ts0 · generated TSX and reducer",
        kind: "guest",
        source: fromSpike("threshold.tsx.txt"),
        check: check("threshold"),
      },
      supportingCode: [
        {
          label: "json-render · app action to raise the threshold",
          kind: "host",
          source: fromSpike("threshold-extension.mjs"),
        },
        {
          label: "A2UI · generated messages",
          kind: "guest",
          source: readRepositoryFile(
            "spikes/a2ui/stateful-control.json"
          ).trim(),
        },
        {
          label: "A2UI · app actions to update the threshold",
          kind: "host",
          source: readRepositoryFile(
            "spikes/a2ui/stateful-control-logic.mjs"
          ).trim(),
        },
      ],
    },
  ],
  pick: {
    alternative: [
      {
        text: "Choose json-render for fixed answer cards, forms and summaries that fit an existing React catalog. It validated model output and rendered the examples faster in this benchmark.",
        sources: [catalogDocs, registryDocs, measured],
      },
      {
        text: "Choose A2UI when a shared protocol needs to reach multiple native renderers and the supported catalog can express the interaction.",
        sources: [a2uiDocs, a2uiRenderer],
      },
    ],
    ts0: [
      "Choose ts0 when each response needs its own filter, calculation or state transition without a new host extension.",
      "Keep your React catalog and pass current app data as an argument. Stream catalog-validated TSX sections when you want widgets to arrive independently.",
    ],
  },
  howTo: {
    description:
      "Say your app has a task list, and users ask the model for views like “my open tasks, most urgent first”. List the components the model may use, map them to your React components, compile what the model wrote once, and render it with your data.",
    install: "pnpm add @ts0/core @ts0/react",
    snippets: [
      {
        label: "Render a model-written view of your tasks",
        kind: "host",
        source: readRepositoryFile(
          "site/app/compare/pages/json-render-how-to.tsx"
        ).trim(),
        check: check("host"),
      },
    ],
  },
  useCases: {
    ts0: [
      {
        id: "malleable-dashboards",
        description:
          "ts0 lets each dashboard compute new filters, groupings, and metrics over live app data without a custom host function for every change.",
      },
      {
        id: "generative-ui",
        description:
          "ts0 lets the model write new interaction logic directly in views made from your app’s own components.",
      },
      {
        id: "mini-apps",
        description:
          "ts0 lets a prompt generate a shareable mini app with its own view and state transitions in one TSX module.",
      },
    ],
    alternative: {
      title: "Fixed-layout widgets",
      description:
        "The model fills recurring layouts such as summaries, confirmations, and forms.",
    },
  },
  faq: [
    {
      question: "Is ts0 safer than a JSON UI catalog?",
      answer:
        "A JSON catalog gives the model the narrowest surface for a fixed widget. ts0 executes guest code inside an in-process interpreter. It validates input and output and bounds execution, with safety depending on the compiler, runtime and boundary.",
    },
    {
      question: "Can json-render filter lists and update state?",
      answer:
        "Yes. The React adapter can filter repeated items with visibility conditions, and built-in actions can update state. A registered function or action handler can implement additional calculations and transitions.",
    },
    {
      question: "Can I keep my existing React components?",
      answer:
        "Yes. Reuse your React components and give ts0 a catalog that declares their accepted props, children and actions. Map validated nodes back to the same components.",
    },
    {
      question: "Does TSX use fewer tokens than JSON?",
      answer:
        "The ts0 instructions use fewer tokens than either catalog’s generated prompt. For the output in these examples, TSX uses fewer tokens than json-render’s streamed patches, while the compact json-render spec and A2UI Direct JSON use fewer tokens than TSX. The static ts0 instructions can be reused as a cacheable prefix on providers that support prompt caching.",
    },
    {
      question: "Did the benchmark measure A2UI?",
      answer:
        "Yes. A2UI React and web core 0.15.0 render both examples in Chromium using protocol 1.0. We also measure bundle bytes, app logic and tokens using the Agent SDK’s Direct JSON prompt. The pinned React renderer requires browser globals at import, so the Node server HTML chart covers ts0 and json-render.",
    },
  ],
  sources: [
    jsonRelease,
    catalogDocs,
    registryDocs,
    visibilityDocs,
    dataDocs,
    actionDocs,
    jsonDocs("Spec validation", "specs"),
    jsonDocs("Streaming and SpecStream", "streaming"),
    a2uiDocs,
    a2uiActions,
    a2uiRenderer,
    a2uiAgent,
    boundary,
    review,
    limitations,
  ],
}

export { jsonRender }
