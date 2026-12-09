import { checkWithNode } from "../check-snippet"
import { readRepositoryFile } from "../files"
import { metricValue } from "../metric-format"
import { findMetric, loadResults } from "../results"
import type { ComparisonPage } from "../types"
import { QuickJsDiagram, Ts0Diagram } from "./quickjs-diagrams"

const release = "https://www.npmjs.com/package/quickjs-emscripten/v/0.32.0"
const docs =
  "https://github.com/justjake/quickjs-emscripten/blob/v0.32.0/doc/quickjs-emscripten-core/classes/"
const repoDocs = "https://github.com/brunnolou/ts0/blob/main/docs/"
const measurements = {
  label: "Benchmark results",
  href: "/compare/quickjs/#measurements",
}
const packaging = {
  label: "QuickJS packaging guide",
  href: release + "#reducing-package-size",
  version: "0.32.0",
}
const runtime = {
  label: "QuickJS runtime API",
  href: docs + "QuickJSRuntime.md",
  version: "0.32.0",
}
const context = {
  label: "QuickJS context API",
  href: docs + "QuickJSContext.md",
  version: "0.32.0",
}
const platforms = {
  label: "Supported platforms",
  href: release + "#supported-platforms",
  version: "0.32.0",
}
const wasm = {
  label: "WebAssembly security model",
  href: "https://webassembly.org/docs/security/",
}
const csp = {
  label: "CSP rules for WebAssembly",
  href: "https://w3c.github.io/webappsec-csp/#can-compile-wasm-bytes",
}
const sucrase = {
  label: "Sucrase TypeScript transform",
  href: "https://github.com/alangpierce/sucrase#transforms",
  version: "3.35.1",
}
const review = {
  label: "Security review, Dec 6, 2026",
  href:
    repoDocs +
    "security-review.md#2026-12-06--boundary-claim-and-critical-flaws",
}
const boundary = {
  label: "ts0 boundary review",
  href: repoDocs + "boundary-review.md",
}
const limitations = {
  label: "ts0 limitations",
  href: repoDocs + "limitations.md",
}

const results = loadResults("quickjs")

function compareWithMinimalQuickJs(id: string) {
  const { values } = findMetric(results, id)
  const ts0 = values.find((entry) => entry.subject === "ts0")
  const quickjs = values.find(
    (entry) =>
      entry.subject === "alternative" && entry.label === "QuickJS (minimal)"
  )
  if (!ts0 || ts0.value === 0 || !quickjs) {
    throw new Error(`Missing comparison values for ${id}`)
  }
  return {
    ts0: ts0.value,
    quickjs: quickjs.value,
    ratio: (quickjs.value / ts0.value).toFixed(1),
  }
}

const bundle = compareWithMinimalQuickJs("bundle-gzip")
const chromium = compareWithMinimalQuickJs("cold-chromium-typescript")
const node = compareWithMinimalQuickJs("cold-node-typescript")
const bundleClaim = `ts0 ships a ${bundle.ratio}× smaller browser bundle (${Math.round(bundle.ts0 / 1_000)} kB vs ${Math.round(bundle.quickjs / 1_000)} kB gzip)`

const spikeSnippet = (file: string) =>
  readRepositoryFile(`spikes/quickjs/${file}`).trim()
const check = (name: string) =>
  checkWithNode("spikes/quickjs/verify-snippet.mjs", name)

const quickjs: ComparisonPage = {
  slug: "quickjs",
  alternative: "QuickJS-WASM",
  title: "ts0 vs QuickJS (WebAssembly)",
  description: `${bundleClaim} than QuickJS-WASM, starts sooner in Chromium and Node, and runs a TypeScript and TSX subset under strict CSP.`,
  hero: `${bundleClaim} before QuickJS adds Sucrase for TypeScript. With TypeScript input, ts0 reaches the first result ${chromium.ratio}× sooner in Chromium (${metricValue(chromium.ts0, "ms")} vs ${metricValue(chromium.quickjs, "ms")}) and ${node.ratio}× sooner in Node (${metricValue(node.ts0, "ms")} vs ${metricValue(node.quickjs, "ms")}). ts0 runs under script-src 'self', compiles a TypeScript and TSX subset directly, and renders views through your React catalog. QuickJS-WASM needs a WASM allowance such as 'wasm-unsafe-eval', a transform for TypeScript or TSX, and a host bridge for React.`,
  keyStats: [
    { id: "bundle-gzip" },
    { id: "cold-chromium-typescript" },
    { id: "cold-node-typescript" },
  ],
  diagrams: [
    {
      title: "ts0",
      description:
        "The program and host share a JavaScript heap. ts0 validates inputs and outputs. Named imports expose only the capabilities the host supplies.",
      Diagram: Ts0Diagram,
    },
    {
      title: "QuickJS-WASM",
      description:
        "Host data crosses through JSON or handles. QuickJS runs in WASM linear memory. The 'wasm-unsafe-eval' source expression can permit WASM compilation.",
      Diagram: QuickJsDiagram,
    },
  ],
  measurementNotes:
    "ts0 ships fewer browser bytes and returns the first result sooner in Chromium and Node. QuickJS runs full JavaScript behind a stronger WASM memory boundary. It was faster on the 1,000-record call even with marshalling, and much faster on the arithmetic loop. Both QuickJS setups ship the same WASM for this use. The minimal setup saves local install space.",
  matrix: {
    isolation: {
      text: "QuickJS runs in WASM linear memory. The host chooses which APIs to expose.",
      sources: [wasm, runtime],
    },
    language: {
      text: "Full JavaScript. TypeScript and JSX need a host transform before execution.",
      sources: [context, sucrase],
    },
    react: {
      text: "Guest code can compute data for React. The host supplies the bridge and renders the view.",
      sources: [context],
    },
    weight: {
      text: "JavaScript glue plus a WASM binary. The minimal install uses core and one release variant.",
      sources: [packaging, measurements],
    },
    csp: {
      text: "Chromium blocks WASM compilation under script-src 'self'. The 'wasm-unsafe-eval' source expression can allow it.",
      sources: [csp, measurements],
    },
    ssr: {
      text: "Run JavaScript in Node and render the result on the server.",
      sources: [platforms, context],
    },
    state: {
      text: "A live context can retain guest state. The host controls context lifetime.",
      sources: [context, runtime],
    },
    limits: {
      text: "The host configures a memory limit, a stack limit, and an interrupt handler.",
      sources: [runtime],
    },
  },
  table: [
    {
      label: "Isolation",
      alternative: {
        text: "WASM linear memory provides a stronger isolation boundary. The host defines the available bridge APIs.",
        sources: [wasm, runtime],
      },
      ts0: {
        text: "An in-process TypeScript interpreter with no ambient authority. Isolation depends on correctness in the compiler, runtime, and boundary.",
        sources: [boundary, review],
      },
    },
    {
      label: "Supported languages",
      alternative: {
        text: "Run full JavaScript and load compatible modules with a host module loader. Transform TypeScript and JSX before evaluation.",
        sources: [runtime, context, sucrase],
      },
      ts0: {
        text: "Compile a TypeScript and TSX subset directly. Unsupported source returns a diagnostic with a source span. The API is beta, with no compatibility guarantee before v1.",
        sources: [limitations],
      },
    },
    {
      label: "React and portability",
      alternative: {
        text: "Run JavaScript in a browser or Node. Marshal output to the host before rendering React.",
        sources: [platforms, context],
      },
      ts0: "Run the same source in the browser, on Node, or at the edge. For React, validate and stream TSX into a host component catalog.",
    },
    {
      label: "Browser startup",
      alternative: {
        text: "Loads the JavaScript wrapper and compiles and instantiates WASM. TypeScript input adds a host transform.",
        sources: [packaging, measurements],
      },
      ts0: "Loads a smaller JavaScript bundle and compiles the typed source directly. It returned the first result sooner in both measured hosts.",
    },
    {
      label: "Speed after startup",
      alternative: {
        text: "The measured data-heavy call finished sooner with conversion included, and the compute workload ran at higher throughput.",
        sources: [measurements],
      },
      ts0: "Pass host data into a synchronous call. The boundary validates and converts it. Eligible ts0 results can keep their identity on later calls.",
    },
    {
      label: "Strict CSP",
      alternative: {
        text: "Both measured setups failed to load under script-src 'self'. Permitting WASM restored execution.",
        sources: [csp, measurements],
      },
      ts0: "ts0 ran under script-src 'self' in Chromium.",
    },
    {
      label: "Execution limits",
      alternative: {
        text: "A runtime interrupt handler can enforce a wall-clock deadline. Configure memory and stack limits separately.",
        sources: [runtime],
      },
      ts0: "Execution is bounded by deterministic fuel, memory, and stack limits. Host imports run with the authority and time budget of the host.",
    },
  ],
  code: [
    {
      title: "Prepare a pricing rule once and reuse it",
      description:
        "Say each store in your app writes its own pricing rule in TypeScript. Both hosts get the same rule, prepare it once, then price each order line with it. Both stop a runaway rule. ts0 compiles the TypeScript directly and applies its default fuel, memory and stack limits. QuickJS needs a type-stripping transform, memory and stack limits, and a deadline before each call. Use a using declaration for the QuickJS runner so its runtime, context and saved function are released when you finish.",
      alternative: {
        label: "QuickJS",
        kind: "host",
        source: spikeSnippet("price-quickjs.mjs"),
      },
      ts0: {
        label: "ts0",
        kind: "host",
        source: spikeSnippet("price-ts0.mjs"),
        check: check("price"),
      },
      supportingCode: [
        {
          label: "Pricing rule used by both engines",
          kind: "guest",
          source: spikeSnippet("price-rule.ts.txt"),
        },
      ],
    },
  ],
  pick: {
    alternative: [
      {
        text: "Run existing JavaScript plugins or libraries that need full language support. Supply any host APIs those modules expect.",
        sources: [runtime, context],
      },
      {
        text: "Use a separate WASM memory boundary for guest execution.",
        sources: [wasm],
      },
      {
        text: "Favor throughput after startup for compute-heavy or data-heavy calls, where QuickJS was faster in these measurements.",
        sources: [measurements],
      },
    ],
    ts0: [
      "Start interactive rules or generated views in a browser that enforces strict CSP.",
      "Let users or models write typed source with a narrow set of host capabilities and synchronous calls from the app.",
      {
        text: "Render validated TSX into a catalog shared by server and client. Keep rules within the supported language subset.",
        sources: [limitations],
      },
    ],
  },
  howTo: {
    description:
      "Say your app lets each store write its own pricing rule in TypeScript. Compile the rule once with fuel and memory limits, then call its export synchronously for each order line. It runs in the browser under strict CSP, with no WebAssembly and no transform step.",
    install: "pnpm add @ts0/core",
    snippets: [
      {
        label: "Run a store’s pricing rule",
        kind: "host",
        source: readRepositoryFile(
          "site/app/compare/pages/quickjs-how-to.ts"
        ).trim(),
        check: check("host"),
      },
    ],
  },
  useCases: {
    ts0: [
      {
        id: "rules",
        description:
          "Direct TypeScript input and faster measured browser startup fit rules that users edit and run inside the app.",
      },
      {
        id: "malleable-dashboards",
        description:
          "Reshape live app data with new filters, groupings, and metrics using generated TSX that renders through the dashboard’s own React components.",
      },
      {
        id: "mini-apps",
        description:
          "A smaller browser bundle and support for strict CSP make prompt-built mini apps easier to embed in an existing page.",
      },
    ],
    alternative: {
      title: "Running existing JavaScript",
      description:
        "Run plugins and libraries that need full JavaScript behind a separate WebAssembly memory boundary.",
    },
  },
  faq: [
    {
      question: "Can QuickJS-WASM run TypeScript or TSX?",
      answer:
        "QuickJS evaluates JavaScript. A host transform can strip TypeScript types and compile JSX before evaluation. ts0 accepts a subset of TypeScript and TSX directly.",
    },
    {
      question: "Does QuickJS-WASM work with a strict Content Security Policy?",
      answer:
        "Under script-src 'self', Chromium blocked WASM compilation for both measured QuickJS setups. Adding 'wasm-unsafe-eval' allowed them to run. ts0 ran under the original policy.",
    },
    {
      question: "Is QuickJS-WASM more isolated than ts0?",
      answer:
        "Yes. WebAssembly provides a separate linear memory for QuickJS. ts0 runs in the host JavaScript heap and relies on its interpreter and data boundary to enforce isolation. Both hosts need to control the capabilities they grant.",
    },
    {
      question: "Is ts0 faster than QuickJS?",
      answer:
        "ts0 returned the first result sooner in Chromium and Node. After startup, QuickJS ran the measured data-heavy call faster and showed higher compute throughput.",
    },
    {
      question: "Can I render AI-generated React components with these tools?",
      answer:
        "ts0 validates generated TSX against the app's React catalog and renders through the host's components. With QuickJS, the host defines a data bridge and renders the guest's output.",
    },
    {
      question: "How do I stop runaway code?",
      answer:
        "ts0 meters work in fuel units and raises a limit error when a call exhausts its budget, with no host timer. QuickJS lets the host register an interrupt handler and set a deadline.",
    },
  ],
  sources: [
    packaging,
    platforms,
    runtime,
    context,
    sucrase,
    wasm,
    csp,
    boundary,
    review,
    limitations,
  ],
}

export { quickjs }
