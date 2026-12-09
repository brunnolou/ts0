import { checkWithNode } from "../check-snippet"
import { readRepositoryFile } from "../files"
import { findMetric, loadResults } from "../results"
import type { ComparisonPage } from "../types"
import { LimitsDiagram, ValuesDiagram } from "./js-interpreters-diagrams"

const slug = "js-interpreters"
const fromSpike = (file: string) =>
  readRepositoryFile(`spikes/${slug}/${file}`).trim()
const check = (name: string) =>
  checkWithNode(`spikes/${slug}/verify-snippet.mjs`, name)
const pricing = fromSpike("pricing.ts.txt")
const bundles = findMetric(loadResults(slug), "bundle-typescript-gzip")

function bundleBytes(label: string) {
  const entry = bundles.values.find((value) => value.label === label)
  if (!entry || entry.value === 0) {
    throw new Error(`Missing browser bundle size for ${label}.`)
  }
  return entry.value
}

const ts0Bytes = bundleBytes("ts0")
const svalBytes = bundleBytes("Sval")
const jsInterpreterBytes = bundleBytes("JS-Interpreter")
const kilobytes = (bytes: number) => `${Math.round(bytes / 1_000)} kB`
const ts0Size = kilobytes(ts0Bytes)
const svalSize = kilobytes(svalBytes)
const jsInterpreterSize = kilobytes(jsInterpreterBytes)
const svalRatio = (svalBytes / ts0Bytes).toFixed(1)
const jsInterpreterRatio = (jsInterpreterBytes / ts0Bytes).toFixed(1)
const measured = {
  label: "Chromium measurements and probes",
  href: "#measurements",
}
const hubMeasured = {
  ...measured,
  href: "/compare/js-interpreters/#measurements",
}
const svalDocs = {
  label: "Sval usage",
  href: "https://github.com/Siubaak/sval#usage",
  version: "0.6.12",
}
const interpreterDocs = {
  label: "JS-Interpreter documentation",
  href: "https://neil.fraser.name/software/JS-Interpreter/docs.html",
  version: "6.0.2",
}
const interpreterPackage = {
  label: "JS-Interpreter npm distribution",
  href: "https://www.npmjs.com/package/js-interpreter",
  version: "6.0.2",
}
const sucraseDocs = {
  label: "Sucrase transforms and JSX",
  href: "https://github.com/alangpierce/sucrase#transforms",
  version: "3.35.1",
}
const nodeVm = {
  label: "Node.js vm documentation",
  href: "https://nodejs.org/api/vm.html#vm-executing-javascript",
}
const isolatedVm = {
  label: "isolated-vm documentation",
  href: "https://github.com/laverdet/isolated-vm#isolated-vm",
}
const repoDocs = "https://github.com/brunnolou/ts0/blob/main/docs/"
const boundary = {
  label: "Boundary review",
  href: repoDocs + "boundary-review.md",
}
const review = {
  label: "Security review, Dec 6, 2026",
  href: repoDocs + "security-review.md",
}
const limitations = {
  label: "Language and runtime limitations",
  href: repoDocs + "limitations.md",
}

const jsInterpreters: ComparisonPage = {
  slug,
  alternative: "JavaScript interpreters",
  title: "ts0 vs Sval and JS-Interpreter",
  description: `ts0 compiles TypeScript and TSX in a ${ts0Size} gzip browser bundle with built-in fuel, memory and stack limits, ${svalRatio}× smaller than Sval + Sucrase and ${jsInterpreterRatio}× smaller than JS-Interpreter + Sucrase.`,
  hero: `ts0 compiles TypeScript and TSX in a ${ts0Size} gzip browser bundle: ${svalRatio}× smaller than Sval + Sucrase (${svalSize}) and ${jsInterpreterRatio}× smaller than JS-Interpreter + Sucrase (${jsInterpreterSize}). It compiles faster at the median and enforces its own fuel, memory and stack limits, which neither interpreter does: both needed the host to stop runaway code, and Sval guest code changed host prototypes in the probes.`,
  keyStats: [
    { id: "bundle-typescript-gzip" },
    { id: "compile-pricing" },
    { id: "compile-tsx" },
  ],
  diagrams: [
    {
      title: "How guest values reach the host",
      description:
        "ts0 values have no prototype chain. Sval shares host intrinsics. JS-Interpreter uses separate pseudo-objects.",
      Diagram: ValuesDiagram,
    },
    {
      title: "Who stops execution",
      description:
        "ts0 applies limits inside the interpreter. Sval needs host supervision. JS-Interpreter lets the host cap steps.",
      Diagram: LimitsDiagram,
    },
  ],
  measurementNotes:
    "In Chromium, each tool ran a pricing rule, a ranking rule over 1,000 records, a counter update, and a TSX view. The TypeScript bundle comparison includes Sucrase for Sval and JS-Interpreter. The measurements and isolation observations apply to these versions and configurations.",
  matrix: {
    isolation: {
      text: "Both are in-process. Sval guest objects share host intrinsics. JS-Interpreter models objects separately and uses explicit host conversion.",
      sources: [svalDocs, interpreterDocs, hubMeasured],
    },
    language: {
      text: "Sval supports modern JavaScript. JS-Interpreter targets ES5. TypeScript and JSX need a transform.",
      sources: [svalDocs, interpreterDocs, sucraseDocs],
    },
    react: {
      text: "Transform JSX into function calls. The host decides which components the guest can use and renders them.",
      sources: [sucraseDocs, hubMeasured],
    },
    weight: {
      text: "Both measured TypeScript bundles include Sucrase for the source transform.",
      sources: [hubMeasured],
    },
    csp: {
      text: "Sval documents operation where native eval and Function are disabled. JS-Interpreter documents a browser build and host-controlled stepping.",
      sources: [svalDocs, interpreterDocs],
    },
    ssr: {
      text: "Both ship npm packages. Run the guest logic on the server and choose a separate renderer for any UI.",
      sources: [svalDocs, interpreterPackage, sucraseDocs],
    },
    state: {
      text: "Sval can reuse imported values and guest exports. JS-Interpreter can keep a guest context and append code. The host chooses how to exchange state.",
      sources: [svalDocs, interpreterDocs],
    },
    limits: {
      text: "Sval exposes no documented step budget. JS-Interpreter exposes step() for a host cap. Both expose clock and randomness to the guest.",
      sources: [svalDocs, interpreterDocs, hubMeasured],
    },
  },
  table: [
    {
      label: "Language coverage",
      alternative: {
        text: "Sval supports modern JavaScript with mutable objects and classes. JS-Interpreter runs ES5 JavaScript, including loops and property assignment. Both need a TypeScript transform. General modern code for JS-Interpreter also needs ES5 lowering.",
        sources: [svalDocs, interpreterDocs, sucraseDocs],
      },
      ts0: {
        text: "Compiles TypeScript and TSX directly. The subset excludes property assignment, prototypes and ambient globals. Unsupported syntax has a source span.",
        sources: [limitations],
      },
    },
    {
      label: "Host objects and globals",
      alternative: {
        text: "Guest code in Sval changed both host object and array prototypes in the recorded probes. JS-Interpreter kept the host unchanged in every recorded pollution and escape probe. Sval can share raw imported records with the host.",
        sources: [measured, svalDocs, interpreterDocs],
      },
      ts0: {
        text: "Guest values have no prototype chain. The boundary validates host data, and capabilities enter through named imports. Safety depends on the in-process compiler, runtime and boundary.",
        sources: [boundary, review],
      },
    },
    {
      label: "Runaway code and memory",
      alternative: {
        text: "The host can terminate a worker or cap calls to JS-Interpreter’s step API. Neither interpreter enforced its own memory budget in the browser checks.",
        sources: [measured, interpreterDocs],
      },
      ts0: {
        text: "ts0 meters fuel and memory, bounds its stack, and has no built-in clock or randomness.",
        sources: [measured, limitations],
      },
    },
    {
      label: "Browser bundle size and compile time",
      alternative: {
        text: "Both measured stacks use Sucrase for TypeScript input. The transform adds browser bytes and runs before parsing.",
        sources: [measured, sucraseDocs],
      },
      ts0: {
        text: "One browser bundle handles TypeScript and TSX. The synchronous core runs in browsers under strict CSP, on servers, and in Edge runtimes.",
        sources: [measured, boundary],
      },
    },
    {
      label: "Running compiled code",
      alternative: {
        text: "Sval can pass objects by reference. JS-Interpreter converts inputs to guest objects.",
        sources: [svalDocs, interpreterDocs, measured],
      },
      ts0: {
        text: "Each call validates and converts raw host data. Eligible values previously returned by ts0 can be passed back without full conversion.",
        sources: [limitations],
      },
    },
    {
      label: "React integration",
      alternative: {
        text: "A transform turns JSX into calls to an element factory. The host validates the result and maps it to components.",
        sources: [sucraseDocs],
      },
      ts0: "Compile TSX for a host React catalog. The host validates the returned view against its component and prop rules.",
    },
    {
      label: "Node alternatives",
      alternative: {
        text: "Node documents node:vm as unsuitable as a security boundary. isolated-vm is a Node-only native addon that exposes V8 isolates.",
        sources: [nodeVm, isolatedVm],
      },
      ts0: "Use a separate isolation boundary when the threat model needs one. ts0 is beta and has no compatibility guarantee before v1.",
    },
  ],
  code: [
    {
      title: "Run a pricing rule from the host",
      description:
        "Say each store in your app writes its own pricing rule in TypeScript. Both hosts set the same source length limit, use the same rule, and call its price export. ts0 compiles the rule directly and applies its default fuel, memory and stack limits. Sval uses Sucrase to turn it into JavaScript and has no built-in limits, so stopping a runaway rule needs host supervision, such as a worker with a timeout, which this example leaves out.",
      alternative: {
        label: "Sval host",
        kind: "host",
        source: fromSpike("pricing-sval.mjs"),
      },
      ts0: {
        label: "ts0 host",
        kind: "host",
        source: fromSpike("pricing-ts0.mjs"),
        check: check("price"),
      },
      supportingCode: [
        {
          label: "Pricing rule written by the model",
          source: pricing,
          kind: "guest",
        },
      ],
    },
  ],
  pick: {
    alternative: [
      {
        text: "Pick Sval for trusted modern JavaScript that needs more language coverage. It led warm calls even with copied inputs and had a lower p95 for TSX compilation.",
        sources: [svalDocs, measured],
      },
      {
        text: "Pick JS-Interpreter when ES5 and step-by-step execution fit. Its standalone browser bundle was smaller, and the host stayed unchanged in every recorded pollution and escape probe.",
        sources: [interpreterDocs, measured],
      },
      {
        text: "Pick an isolation boundary appropriate to the risk when running hostile code. Workers can provide a host deadline. V8 isolates are available through a native Node addon.",
        sources: [measured, isolatedVm],
      },
    ],
    ts0: [
      "Pick ts0 for generated business rules, filters or reducers that fit a deterministic TypeScript subset. Keep authority in validated, narrow host imports.",
      "Pick ts0 when the model also needs to write view logic for your React catalog. Reuse the same source and catalog contract on the server and in the browser.",
    ],
  },
  howTo: {
    description:
      "Say you’re building a shipping rules system, and each store writes its own rule in TypeScript. Compile the rule once with fuel and memory limits, then call its export for each order. ts0 runs the TypeScript directly, with no transform step.",
    install: "pnpm add @ts0/core",
    snippets: [
      {
        label: "Run a store’s shipping rule",
        kind: "host",
        source: readRepositoryFile(
          "site/app/compare/pages/js-interpreters-how-to.ts"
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
          "Business rules written in TypeScript compile directly and run within built-in execution limits.",
      },
      {
        id: "backend-plugins",
        description:
          "Per-tenant extensions call only the named capabilities the host grants and run with engine-enforced fuel and memory budgets.",
      },
      {
        id: "generative-ui",
        description:
          "Generated TSX compiles directly and is checked against the app’s component and prop rules.",
      },
    ],
    alternative: {
      title: "Step-through debuggers and teaching tools",
      description:
        "JS-Interpreter’s step API suits ES5 lessons and editors that pause and inspect execution.",
    },
  },
  faq: [
    {
      question: "Can Sval or JS-Interpreter run TypeScript or JSX directly?",
      answer:
        "Both parse JavaScript. A tool such as Sucrase can strip TypeScript annotations and turn JSX into function calls. JS-Interpreter may also need ES5 lowering.",
    },
    {
      question: "What does ts0 leave out of JavaScript?",
      answer:
        "ts0 omits prototypes, classes, mutable objects, ambient globals and while loops. It accepts a TypeScript subset, including functions, records, array methods and TSX for a host catalog.",
    },
    {
      question: "Which JavaScript interpreter is fastest in the browser?",
      answer:
        "ts0 had lower median compile times for TypeScript in the browser benchmark. The call and throughput measurements show how the choice changes when code is already compiled.",
    },
    {
      question: "Does JS-Interpreter stop an infinite loop automatically?",
      answer:
        "The step API lets the host cap the number of steps. If the host calls run and cannot guarantee that code will finish, it needs a separate way to stop execution.",
    },
    {
      question: "Can I use ts0 to sandbox arbitrary npm code?",
      answer:
        "ts0 accepts a subset of TypeScript and local guest logic. Use a stronger isolation boundary for arbitrary packages or higher-risk workloads, and pass only the capabilities the guest needs.",
    },
  ],
  sources: [
    svalDocs,
    interpreterDocs,
    interpreterPackage,
    sucraseDocs,
    nodeVm,
    isolatedVm,
    boundary,
    review,
    limitations,
  ],
}

export { jsInterpreters }
