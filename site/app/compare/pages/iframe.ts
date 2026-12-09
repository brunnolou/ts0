import { checkWithNode } from "../check-snippet"
import { readRepositoryFile } from "../files"
import { metricValue } from "../metric-format"
import { findMetric, loadResults } from "../results"
import type { ComparisonPage } from "../types"
import { ApproveSequence, IframeArchitecture } from "./iframe-diagrams"

const fromSpike = (file: string) =>
  readRepositoryFile(`spikes/iframe/${file}`).trim()
const check = (name: string) =>
  checkWithNode("spikes/iframe/verify-snippet.mjs", name)

const frameHost = fromSpike("frame-host.mjs")
const frameRuntime = fromSpike("frame-runtime.mjs")
const widget = {
  label: "Widget the model writes",
  kind: "guest" as const,
  source: fromSpike("view.tsx"),
  check: check("guest"),
}

function excerpt(source: string, start: string, end: string) {
  const first = source.indexOf(start)
  const last = source.indexOf(end, first)
  if (first < 0 || last < 0) {
    throw new Error(`Missing iframe snippet excerpt: ${start}`)
  }
  return source.slice(first, last).trimEnd()
}

const frameExcerpt = [
  'import { transform } from "sucrase"',
  "",
  "// Host checks the widget ID before handling Approve",
  excerpt(frameHost, '    if (message?.type === "approve"', "\n  }\n"),
  "",
  "// Host connects to the sandboxed document",
  excerpt(frameHost, "  function connect", "  function mount"),
  "",
  "// Host transforms the generated TSX once and opens the iframe",
  excerpt(frameHost, "    code ??=", "    return {"),
  "",
  "// Frame loads JavaScript through a blob module",
  excerpt(frameRuntime, "async function loadView", "function startFrame"),
  "",
  "// Frame creates a React root and renders the widget",
  excerpt(
    frameRuntime,
    "function startFrame",
    '    if (message?.type === "focus-approve")'
  ),
  "  }",
  excerpt(frameRuntime, "  parent.postMessage(", "\n}"),
  "}",
].join("\n")

const sandbox = {
  label: "HTML iframe sandbox",
  href: "https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#sandbox",
}
const isolation = {
  label: "Chromium Site Isolation",
  href: "https://www.chromium.org/Home/chromium-security/site-isolation/",
}
const messages = {
  label: "Window.postMessage",
  href: "https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage",
}
const ports = {
  label: "MessageChannel",
  href: "https://developer.mozilla.org/en-US/docs/Web/API/MessageChannel",
}
const resize = {
  label: "ResizeObserver",
  href: "https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver",
}
const csp = {
  label: "Content Security Policy",
  href: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP",
}
const sucrase = {
  label: "Sucrase TSX transform",
  href: "https://github.com/alangpierce/sucrase",
  version: "3.35.1",
}
const react = {
  label: "React createRoot",
  href: "https://react.dev/reference/react-dom/client/createRoot",
  version: "19.3.1",
}
const renderToString = {
  label: "React renderToString",
  href: "https://react.dev/reference/react-dom/server/renderToString",
  version: "19.3.1",
}
const find = {
  label: "Chromium Find in Page",
  href: "https://chromedevtools.github.io/devtools-protocol/tot/FindInPage/",
}
const measurements = {
  label: "Chromium measurements and probes",
  href: "/compare/iframe/#measurements",
}
const docs = "https://github.com/brunnolou/ts0/blob/main/docs/"
const boundary = { label: "Boundary review", href: docs + "boundary-review.md" }
const review = {
  label: "Security review, Dec 6, 2026",
  href: docs + "security-review.md",
}
const limitations = {
  label: "Language limitations",
  href: docs + "limitations.md",
}

const results = loadResults("iframe")
function pair(id: string) {
  const metric = findMetric(results, id)
  const value = (subject: "ts0" | "alternative") =>
    metric.values.find((entry) => entry.subject === subject)!.value
  const ts0 = value("ts0")
  const iframe = value("alternative")
  return {
    ts0: metricValue(ts0, metric.unit),
    iframe: metricValue(iframe, metric.unit),
    ratio: (iframe / ts0).toFixed(1),
  }
}
const show50 = pair("mount-50")
const memory50 = pair("memory-50")
const firstBytes = pair("bundle-gzip")

const iframe: ComparisonPage = {
  slug: "iframe",
  alternative: "iframes",
  title: "ts0 vs iframes",
  description: `ts0 shows 50 generated widgets ${show50.ratio}× faster than iframes with ${memory50.ratio}× less JavaScript memory, and renders them into your app’s server HTML with its own components.`,
  hero: `ts0 shows 50 generated widgets ${show50.ratio}× faster than iframes (${show50.ts0} vs ${show50.iframe}) with ${memory50.ratio}× less JavaScript memory (${memory50.ts0} vs ${memory50.iframe}), and the first widget needs ${firstBytes.ratio}× fewer bytes. Widgets render into your app’s server HTML with its theme and components, and send typed commands straight to your handlers instead of through a message protocol.`,
  keyStats: [{ id: "mount-50" }, { id: "memory-50" }, { id: "first-render" }],
  diagrams: [
    {
      title: "Where the widget renders",
      description:
        "Ts0View renders the app’s React components. The iframe has its own React root and stylesheet.",
      Diagram: IframeArchitecture,
    },
    {
      title: "How a click reaches the app",
      description:
        "ts0 calls the app with a validated command. The iframe sends a message across documents.",
      Diagram: ApproveSequence,
    },
  ],
  measurementNotes:
    "Both paths receive the same TSX card and use the same React components, styles and data. ts0 compiles the source once. The iframe host transforms it once with Sucrase and sends the JavaScript to each frame, where it loads as a blob module. First paint tracks when the last row appears.",
  matrix: {
    isolation: {
      text: "Sandbox flags enforce an opaque origin. Chromium Site Isolation can also place frame content in a separate renderer process.",
      sources: [sandbox, isolation],
    },
    language: {
      text: "Full browser JavaScript and CSS, with libraries permitted by the frame’s policies.",
      sources: [sandbox, csp],
    },
    react: {
      text: "The frame runs a separate React root. Bundle the components and styles it needs.",
      sources: [react, sandbox],
    },
    weight: {
      text: "Depends on the libraries, widget source and CSS loaded in the frame.",
      sources: [measurements],
    },
    csp: {
      text: "The frame allows scripts and styles from the bootstrap origin and blob: scripts for generated modules. A srcdoc frame also inherits the enclosing page’s policy.",
      sources: [csp, sandbox],
    },
    ssr: {
      text: "The frame is a separate document. A host can provide server-rendered frame content through srcdoc.",
      sources: [sandbox, renderToString],
    },
    state: {
      text: "Keep state in the frame and explicitly send data and commands across the document boundary.",
      sources: [messages, ports],
    },
    limits: {
      text: "Sandbox flags limit browser capabilities. The host chooses how to constrain guest computation and messages.",
      sources: [sandbox, messages],
    },
  },
  table: [
    {
      label: "Isolation",
      alternative: {
        text: "The browser enforces the sandbox and opaque origin. Site isolation can provide a separate renderer process, depending on the browser and site.",
        sources: [sandbox, isolation],
      },
      ts0: {
        text: "ts0 runs in-process, with fuel, memory and stack limits and host imports as capabilities. Safety depends on its compiler, runtime and boundary.",
        sources: [boundary, review],
      },
    },
    {
      label: "Code and presentation",
      alternative: {
        text: "Run full browser JavaScript. Use custom CSS and whatever browser libraries the frame policy allows.",
        sources: [sandbox, csp],
      },
      ts0: {
        text: "Write logic in a TypeScript and TSX subset. The host chooses the components and styles. Unsupported source produces diagnostics with source spans.",
        sources: [limitations],
      },
    },
    {
      label: "Render on the server",
      alternative: {
        text: "A server can generate HTML for the iframe. The browser renders that HTML in a separate document.",
        sources: [sandbox, renderToString],
      },
      ts0: {
        text: "Ts0View renders the host’s React components. The same widget can render into the host’s server HTML.",
        sources: [measurements, renderToString],
      },
    },
    {
      label: "Connect to the app",
      alternative: {
        text: "Send data and commands through a message protocol. The app can use the same protocol to coordinate theme, height and focus.",
        sources: [messages, ports, resize],
      },
      ts0: "Pass data as props, inherit the host theme and handle catalog commands in the same React app.",
    },
    {
      label: "Find, accessibility and keyboard",
      alternative: {
        text: "Chromium can find text inside an iframe, expose the frame’s content in the accessibility tree and move keyboard focus across its boundary.",
        sources: [measurements, find],
      },
      ts0: "Widget text and controls are part of the host document, so they participate in the page’s search, accessibility tree and tab order.",
    },
    {
      label: "Browser and server support",
      alternative: {
        text: "The iframe needs a browser and a policy that allows its bootstrap, blob modules and styles. A srcdoc frame inherits the enclosing page’s policy.",
        sources: [sandbox, csp],
      },
      ts0: "Runs in browsers under strict CSP, on Node and on Edge runtimes. ts0 is a beta with no compatibility guarantees before v1.",
    },
  ],
  code: [
    {
      title: "What the host adds",
      description:
        "Say the model writes an approval card for a review queue. Both hosts accept the same TSX and check the review ID before handling Approve. ts0 compiles and renders the view in the app. The iframe host uses Sucrase once so the frames can share the JavaScript without loading a compiler in each frame.",
      sharedCode: widget,
      alternative: {
        label: "iframe · browser setup and messages",
        kind: "host",
        source: frameExcerpt,
      },
      ts0: {
        label: "ts0 · app setup and rendering",
        kind: "host",
        source: fromSpike("ts0-host.tsx"),
        check: check("host"),
      },
      supportingCode: [
        { label: "Full iframe host code", source: frameHost, kind: "host" },
        {
          label: "Full code inside the iframe",
          source: frameRuntime,
          kind: "host",
        },
      ],
    },
  ],
  pick: {
    alternative: [
      {
        text: "Use iframes for code playgrounds, visual prototypes and mini apps that need their own libraries or CSS.",
        sources: [sandbox, csp],
      },
      {
        text: "Use a sandboxed frame when you need the browser to enforce a separate origin. Renderer-process isolation depends on the browser and site.",
        sources: [sandbox, isolation],
      },
    ],
    ts0: [
      "Use ts0 for generated widgets that must appear in server HTML and match the host’s layout and theme.",
      "Use a catalog when widgets need access to approved components and typed commands over current app data.",
    ],
  },
  howTo: {
    description:
      "Say the model writes approval cards for a review queue in your app, and Approve must call your own handler. List the components the model may use and the command Approve sends. Compile the card once, render it in your page with your data, and check the request ID before you act on the command.",
    install: "pnpm add @ts0/core @ts0/react",
    snippets: [
      {
        label: "Render a model-written approval card",
        kind: "host",
        source: fromSpike("review-app.tsx"),
        check: check("app"),
      },
    ],
  },
  useCases: {
    ts0: [
      {
        id: "malleable-dashboards",
        description:
          "Users can reshape views over live app data with new filters, groupings and metrics while keeping the dashboard in the host’s layout and theme.",
      },
      {
        id: "generative-ui",
        description:
          "Interactive responses use the app’s own components and send typed commands directly to the host.",
      },
      {
        id: "mini-apps",
        description:
          "A prompt-built mini app can manage its own state while sharing the host’s React components, theme and command handlers.",
      },
    ],
    alternative: {
      title: "Arbitrary web previews",
      description:
        "Use an iframe for code playgrounds, prototypes and other previews that need their own framework, scripts or CSS.",
    },
  },
  faq: [
    {
      question: "Can I render AI-generated React widgets without an iframe?",
      answer:
        "Yes. With ts0, generate TSX in its supported subset and declare the components and commands the widget may use. Ts0View renders those components in the host React app.",
    },
    {
      question: "Is ts0 as isolated as a sandboxed iframe?",
      answer:
        "The iframe has a browser-enforced sandbox and opaque origin. Chromium can also isolate sites into separate renderer processes. ts0 runs inside the host process. Its compiler, runtime and boundary enforce the rules.",
    },
    {
      question: "Can my iframe reuse the host’s React components?",
      answer:
        "You can bundle copies in the frame and load their stylesheet there. Pass app data, theme changes and commands across the document boundary explicitly.",
    },
    {
      question: "Can iframe content render on the server?",
      answer:
        "A server can pre-render HTML for srcdoc or serve a separate frame document. That content belongs to the iframe document. Ts0View can render the widget directly into the host’s server HTML.",
    },
    {
      question: "Does Chromium Find in Page search iframes?",
      answer:
        "Chromium can find and scroll to text inside an iframe. It can also expose frame content to assistive technology and move focus into and out of the frame with Tab.",
    },
    {
      question: "Why does opening many React iframes use more memory?",
      answer:
        "Each iframe adds a document and can load its own copy of React. Multiple ts0 views can share the app’s React runtime and reuse a compiled view.",
    },
  ],
  sources: [
    sandbox,
    isolation,
    messages,
    ports,
    resize,
    csp,
    sucrase,
    react,
    renderToString,
    find,
    boundary,
    review,
    limitations,
  ],
}

export { iframe }
