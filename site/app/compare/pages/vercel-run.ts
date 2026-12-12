import { checkWithNode } from "../check-snippet"
import { readRepositoryFile } from "../files"
import { findMetric, loadResults } from "../results"
import type { ComparisonPage, SourceLink, VerifiedSnippet } from "../types"
import { RunDiagram, Ts0RunDiagram } from "./vercel-run-diagrams"

const version = "2.1.14"
const release = `https://unpkg.com/run@${version}/`
const readme = `https://github.com/vercel-labs/run/blob/run@${version}/packages/run/README.md`
const docs = (label: string, anchor: string): SourceLink => ({
  label,
  href: `${readme}#${anchor}`,
  version,
})
const runReadme = docs("Run SDK README", "run")
const runtime = {
  label: "Run package manifest",
  href: `${release}package.json`,
  version,
}
const worker = {
  label: "Run worker pool source",
  href: `${release}dist/runtime/manager.js`,
  version,
}
const bridge = docs("Host functions", "host-functions")
const limits = docs("Run resource limits", "configure-a-runner")
const replay = docs("Continuation replay", "replay-behavior")
const signing = docs("Continuation signing", "multi-process-signing")
const measured = {
  label: "Benchmark and bundle probe",
  href: "/compare/vercel-run/#measurements",
}
const guides = "https://github.com/brunnolou/ts0/blob/main/docs/"
const boundary = {
  label: "ts0 boundary review",
  href: `${guides}boundary-review.md`,
}
const review = {
  label: "ts0 security review, Dec 6, 2026",
  href: `${guides}security-review.md`,
}
const subset = {
  label: "ts0 language and limits",
  href: `${guides}limitations.md`,
}
const core = {
  label: "ts0 Core README",
  href: "https://github.com/brunnolou/ts0/blob/main/packages/core/README.md",
}
const durable = {
  label: "ts0 durable tasks",
  href: `${guides}durable-task-pilot.md`,
}
const react = {
  label: "ts0 React host catalog",
  href: "https://github.com/brunnolou/ts0/blob/main/packages/react/README.md",
}

const fromSpike = (file: string) =>
  readRepositoryFile(`spikes/vercel-run/${file}`).trim()

function verifiedHost(label: string, file: string): VerifiedSnippet {
  return {
    label,
    kind: "host",
    source: fromSpike(file),
    check: checkWithNode("spikes/vercel-run/verify-snippet.mjs", file),
  }
}

const results = loadResults("vercel-run")
const twoDigits = new Intl.NumberFormat("en-US", {
  maximumSignificantDigits: 2,
})

function readable(value: number, unit: string) {
  if (unit === "bytes") {
    return value >= 1_000_000
      ? `${twoDigits.format(value / 1_000_000)} MB`
      : `${Math.round(value / 1_000)} kB`
  }
  if (unit === "ms" && value < 1) {
    return `${twoDigits.format(value * 1_000)} µs`
  }
  return `${Math.round(value)} ${unit}`
}

function ratio(value: number) {
  return value >= 10 ? Math.round(value).toString() : value.toFixed(1)
}

function measuredPair(id: string) {
  const { values, unit } = findMetric(results, id)
  const ts0 = values.find((entry) => entry.subject === "ts0")
  const run = values.find((entry) => entry.subject === "alternative")
  if (!ts0 || !run || ts0.value <= 0) {
    throw new Error(`Missing comparison values for ${id}`)
  }
  return {
    values: `${readable(ts0.value, unit)} vs ${readable(run.value, unit)}`,
    ratio: ratio(run.value / ts0.value),
  }
}

const cold = measuredPair("cold-start")
const warm = measuredPair("warm-invocation")
const installed = measuredPair("installed-bytes")

const vercelRun: ComparisonPage = {
  slug: "vercel-run",
  alternative: "Vercel Run",
  title: "ts0 vs Vercel Run",
  description: `ts0 returns the first result ${cold.ratio}× sooner than Vercel Run in a new Node process and runs the same generated TypeScript in browsers and at the edge.`,
  hero: `ts0 returns the first result ${cold.ratio}× sooner than Vercel Run in a new Node process (${cold.values}), runs the same tool program ${warm.ratio}× faster when warm (${warm.values}), and installs ${installed.ratio}× smaller (${installed.values}). It also runs in browsers and web-only edge runtimes and renders generated TSX through your React catalog, which Run cannot: it needs Node worker threads and fails the browser bundle check.`,
  keyStats: [
    { id: "cold-start" },
    { id: "warm-invocation" },
    { id: "installed-bytes" },
  ],
  diagrams: [
    {
      title: "ts0",
      description:
        "The compiled program runs in the host process. A durable effect can leave a journal so the host can resume with the recorded replies.",
      Diagram: Ts0RunDiagram,
    },
    {
      title: "Vercel Run",
      description:
        "The worker pool gives every invocation a fresh QuickJS context and its own guest heap. The host stores a signed token when a host call interrupts the run.",
      Diagram: RunDiagram,
    },
  ],
  measurementNotes:
    "The benchmark uses one example: an online shop’s agent adds up a customer’s open orders. The shop gives it two functions, one that lists a customer’s orders and one that returns an order’s total. Both runtimes run it for the same customer with in-memory data. The code examples below show the same program with a customer ID passed per request. Warm Run reuses a worker and creates a fresh QuickJS context. Warm ts0 reuses a compiled program. Approval timings use immediate host replies and in-memory storage.",
  matrix: {
    isolation: {
      text: "Fresh QuickJS context and guest heap in a separate worker thread.",
      sources: [worker, runReadme],
    },
    language: {
      text: "Full JavaScript and type-stripped TypeScript in a hardened QuickJS guest.",
      sources: [runReadme],
    },
    react: {
      text: "The SDK returns serialized values. The host supplies any UI validation and rendering.",
      sources: [bridge],
    },
    weight: {
      text: "The installed package embeds the QuickJS worker and WASM. See its measured footprint.",
      sources: [worker, measured],
    },
    csp: {
      text: "Run requires Node worker APIs and its browser ESM bundle fails.",
      sources: [worker, measured],
    },
    ssr: {
      text: "Runs on Node servers from Node 20.19 and on Bun. Requires worker and Node APIs outside the guest.",
      sources: [runtime, runReadme],
    },
    state: {
      text: "Signed continuation tokens replay host results, clock readings and random values.",
      sources: [replay, signing],
    },
    limits: {
      text: "Wall-clock and guest execution limits, a QuickJS heap limit and serialized payload byte limits.",
      sources: [limits],
    },
  },
  table: [
    {
      label: "Where the code runs",
      ts0: {
        text: "In-process TypeScript interpreter with explicit capability grants. Its safety depends on the compiler, runtime and boundary.",
        sources: [boundary, review],
      },
      alternative: {
        text: "Stronger separation for server-side guest code. The worker has a separate QuickJS heap and crosses to host functions through serialization.",
        sources: [worker, bridge],
      },
    },
    {
      label: "Which language features are available",
      ts0: {
        text: "A subset of TypeScript and TSX. Unsupported code returns diagnostics with source spans for repair. The package is beta with no pre-v1 compatibility guarantees.",
        sources: [subset, core],
      },
      alternative: {
        text: "Full JavaScript with type-stripped TypeScript support. The hardened guest exposes only approved host functions and supports host-provided module loading.",
        sources: [runReadme, docs("Native ES modules", "native-es-modules")],
      },
    },
    {
      label: "Browser, edge and React",
      ts0: {
        text: "The same source runs in the browser, at the edge and on the server. TSX can render through your React catalog under strict CSP.",
        sources: [react],
      },
      alternative: {
        text: "The host runs on Node or Bun and handles UI separately. The browser bundle probe fails on Node built-ins.",
        sources: [runtime, runReadme, measured],
      },
    },
    {
      label: "Approval and replay",
      ts0: {
        text: "The guest gets time and randomness through explicit host imports. Durable runs replay recorded effects from the host’s authoritative journal.",
        sources: [durable, subset],
      },
      alternative: {
        text: "The SDK signs a continuation token and replays completed host calls on resume. Replay preserves guest Date and Math.random values.",
        sources: [signing, replay],
      },
    },
    {
      label: "Execution limits and data sizes",
      ts0: {
        text: "Fuel and memory are metered in engine units. Tune maxFuel and maxMemory within the allowed bounds for larger workloads.",
        sources: [subset, measured],
      },
      alternative: {
        text: "The defaults accepted larger source and data payloads in the benchmark. The worker applies configurable wall-clock and guest execution limits.",
        sources: [limits, measured],
      },
    },
  ],
  code: [
    {
      title: "Let agent code call your app’s functions",
      description:
        "The same example as the benchmark: the agent adds up a customer’s open orders with the shop’s two functions. The shop and its function names belong to the example, not to ts0 or Run. Both hosts check each ID before calling the shop. ts0 passes the customer ID as an argument to the compiled program. Run supplies it through a host function. The agent’s code stays the same for every customer.",
      ts0: verifiedHost("ts0 · Host code", "order-ts0.ts"),
      alternative: {
        label: "Run · Host code",
        kind: "host",
        source: fromSpike("order-run.ts"),
      },
      supportingCode: [
        {
          label: "ts0 · What the agent writes",
          kind: "guest",
          source: fromSpike("order-ts0.ts.txt"),
        },
        {
          label: "Run · What the agent writes",
          kind: "guest",
          source: fromSpike("order-run.js.txt"),
        },
        {
          label: "Both hosts · The example shop and ID check",
          kind: "host",
          source: fromSpike("shop.ts"),
        },
      ],
    },
    {
      title: "Pause for approval and resume",
      description:
        "The same shop’s agent refunds an order only after a manager approves. It reads the order total once, then waits for the decision. The ts0 host saves the journal and an approval request keyed by the paused call. On resume, ts0 appends to the journal only if the saved position still matches. The Run host stores a signed token and the interruption ID.",
      ts0: verifiedHost("ts0 · Host code", "approval-ts0.ts"),
      alternative: {
        label: "Run · Host code",
        kind: "host",
        source: fromSpike("approval-run.ts"),
      },
      supportingCode: [
        {
          label: "ts0 · What the agent writes",
          kind: "guest",
          source: fromSpike("approval-ts0.ts.txt"),
        },
        {
          label: "Run · What the agent writes",
          kind: "guest",
          source: fromSpike("approval-run.js.txt"),
        },
      ],
    },
  ],
  pick: {
    ts0: [
      "Use the same TypeScript rules on a server and in the browser or at the edge.",
      "Use in-process synchronous calls for local rules or give generated TSX access to your validated React catalog.",
      "Use explicit clock and random capabilities when deterministic execution matters. Pin compatible host runtimes for durable replay.",
    ],
    alternative: [
      {
        text: "Choose Run for server-side agent tools that need full JavaScript, a separate worker, and the mature QuickJS runtime.",
        sources: [runReadme, worker],
      },
      {
        text: "Choose Run when you want signed approval continuations, familiar Date and Math.random APIs that survive replay, or larger payloads at the defaults.",
        sources: [signing, replay, limits],
      },
    ],
  },
  howTo: {
    description:
      "Say an agent handles refunds for your online shop. First, run the code it writes with only the shop functions you grant. Then, for refunds over $100, pause the run until a manager approves and resume it from a journal you store.",
    install: "pnpm add @ts0/core",
    snippets: [
      verifiedHost("Run agent code with your shop’s functions", "run-tool.ts"),
      verifiedHost("Pause for a manager’s approval", "durable-approval.ts"),
    ],
  },
  useCases: {
    ts0: [
      {
        id: "durable-workflows",
        description:
          "Run durable workflows on the server or at the edge and resume from a host-owned journal that records completed calls.",
      },
      {
        id: "backend-plugins",
        description:
          "TypeScript plugins can run in edge runtimes without a Node worker and make synchronous calls in the host process.",
      },
      {
        id: "generative-ui",
        description:
          "Render model-written TSX with your own React components after ts0 checks the view against your catalog.",
      },
    ],
    alternative: {
      title: "Full-JavaScript server sandboxes",
      description:
        "Run tool programs that need the full JavaScript language in a separate worker on Node or Bun.",
    },
  },
  faq: [
    {
      question: "Can Vercel Run run in a browser or at the edge?",
      answer:
        "Run needs Node-compatible worker APIs. The pinned release runs on Node 20.19 or newer and Bun. The esbuild browser bundle fails on Node built-ins. ts0 has a browser ESM build and can also run in web-only edge runtimes.",
    },
    {
      question: "Can I run AI-generated React components with Vercel Run?",
      answer:
        "Run executes guest JavaScript and returns serialized data to the host. For generated TSX that renders as your React components, ts0 validates the resulting tree against an explicit host catalog.",
    },
    {
      question: "How do Run and ts0 resume after human approval?",
      answer:
        "Run accepts a signed continuation token and the interruption resolution. ts0 reads an authoritative journal and calls the pending effect again with the same stable key. Both reuse recorded replies for earlier completed host calls.",
    },
    {
      question: "Is Vercel Run deterministic on replay?",
      answer:
        "Yes. Run preserves Date, Date.now and Math.random values when replaying a continuation. ts0 requires explicit host imports for time and randomness and can replay their recorded results.",
    },
    {
      question: "What happens when AI-generated code runs too long?",
      answer:
        "Run enforces guest execution and wall-clock deadlines. ts0 meters work against its fuel budget. The infinite while loop stopped at the limit in both runtimes.",
    },
    {
      question: "Will existing JavaScript tools run unchanged in ts0?",
      answer:
        "ts0 accepts a subset of TypeScript. Use Run when the source needs full JavaScript semantics. Keep the tool implementations in the host for both engines and expose narrowly scoped functions to guest code.",
    },
  ],
  sources: [
    runReadme,
    runtime,
    worker,
    bridge,
    limits,
    replay,
    signing,
    boundary,
    review,
    subset,
    core,
    durable,
    react,
  ],
}

export { vercelRun }
