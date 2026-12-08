import { BrandText } from "../brand"
import type { Metadata } from "next"
import { Footer, Header } from "../chrome"
import { Install } from "../controls"
import { syntaxLines } from "../syntax"
import { Highlight } from "../highlight"
import { ArrowRight } from "pixelarticons/react/ArrowRight.js"

const metadata: Metadata = { title: "API guide" }
const benchmarkResults = [
  ["1,000", "1", "0.60", "0.82"],
  ["10,000", "1", "7.31", "11.56"],
  ["100,000", "10 × 10,000 lines", "74.51", "87.74"],
] as const
const guides = [
  {
    name: "core",
    title: "Compile a rule",
    body: "compile() accepts TypeScript source and returns a program. Arguments and return values pass through the host boundary. The guest has no ambient globals. Grant capabilities through imports and set limits on fuel, memory, or source length.",
    code: 'import { compile } from "@ts0/core"\n\nconst program = compile(\n  "export const double = (n: number) => n * 2"\n)\nprogram.call("double", [21]) // 42',
  },
  {
    name: "async",
    title: "Await a host effect",
    body: "The app registers getQuote() under the name app:shipping. That name exists inside the guest program. When the guest calls getQuote(), ts0 passes control to the registered host function and waits for its reply.",
    code: 'import { compileAsync } from "@ts0/core/async"\n\nconst source = `import { getQuote } from "app:shipping"\nexport async function estimate(id) {\n  const quote = await getQuote(id)\n  return quote.priceCents\n}`\nconst task = compileAsync(source, {\n  effects: { "app:shipping": { getQuote: async () => ({ priceCents: 1240 }) } }\n})\nawait task.call("estimate", ["1042"]) // 1240',
  },
  {
    name: "durable",
    title: "Resume a durable run",
    body: "The durable runner records completed effects. When an effect returns pending, the run suspends. The host stores the journal and calls runDurable() again when a decision arrives. Fence appends by run ID and position, and deduplicate external writes by effect key.",
    code: 'import { createRun, runDurable } from "@ts0/core/durable"\n\nconst identity = { runId: "job-42", scope: "app:v1" }\nconst journal = createRun(task, "estimate", ["1042"], identity)\n// Persist journal. Supply a fenced append from your store.\nawait runDurable(task, { ...identity, journal, append })',
  },
  {
    name: "react",
    title: "Stream React sections",
    body: "Define a catalog of components and props. streamTsxSections reads fenced TSX chunks, emits a layout, and delivers each completed, validated section. Map accepted trees to your React components with renderTree().",
    code: 'import { defineCatalog, streamTsxSections } from "@ts0/react"\n\nconst catalog = defineCatalog({\n  components: { Text: { props: {}, children: true } }\n})\nconst stream = streamTsxSections(chunks, {\n  catalog, slots: ["summary"]\n})',
  },
  {
    name: "react-view",
    title: "Stream one React view",
    body: "streamTsxView reads one program while the model writes it. When more top-level declarations settle, so that no later text can change them, it emits a validated frame of them. A component tag that has not arrived yet renders the catalog component named by pending. Frames never call host functions. The last event compiles the whole source with the normal rules and carries the view.",
    code: 'import { renderTree, streamTsxView } from "@ts0/react"\n\nfor await (const event of streamTsxView(chunks, {\n  catalog, data, pending: "Skeleton"\n})) {\n  if (event.type === "frame") setPreview(renderTree(event.tree, components))\n  if (event.type === "view") setView(event.view)\n}',
  },
  {
    name: "guest-modules",
    title: "Compose shared guest modules",
    body: "Build malleable apps in three layers with host catalog primitives, shared guest libraries passed in `modules`, and each page’s local view source. Libraries share the host grants and execution budget. Cycles fail at compile time, and `view.modules` lists reachable dependencies. Update a shared module to sync every page that uses it, or fork it into a local copy for one user to customize.",
    guest: [
      {
        label: "Shared guest module",
        file: "lib:kpi",
        code: `type KpiProps = { title: string; threshold: number }

export function KpiCard({ title, threshold }: KpiProps) {
  return (
    <Card>
      <Heading>{title}</Heading>
      <ThresholdBadge value={threshold} />
    </Card>
  )
}`,
      },
      {
        label: "Local guest source",
        file: "View.ts0.tsx",
        code: `import { KpiCard } from "lib:kpi"

export const View = () => (
  <KpiCard title="Pipeline Health" threshold={14} />
)`,
      },
    ],
    code: `import { compileTsxView, defineCatalog, prop } from "@ts0/react"

const catalog = defineCatalog({
  components: {
    Card: { children: true },
    Heading: { children: true },
    ThresholdBadge: { props: { value: prop.number() } },
  },
})

// kpiModule and pageSource are the guest sources above.
const view = compileTsxView(pageSource, {
  catalog,
  modules: { "lib:kpi": kpiModule },
  jsxCallSites: true,
})
view.modules // ["lib:kpi"]`,
  },
  {
    name: "source-edit",
    title: "Inspect usage vs. component source and edit directly",
    body: "With `jsxCallSites: true`, `view.sourceOf(node)` gives the opening tag’s definition coordinates (`module`, `line`, `column`) and, when guest JSX invocations rendered it, the enclosing `callSites` chain (nearest caller first, across nested modules). Match those coordinates to a handle from `jsxElements()`. The handle lists typed attributes, literal children and the structural reason for a blocked deletion. For an unavailable edit, pass `source.slice(handle.start, handle.end)` to Edit with AI. For inline literal text, pass a handle from `literalChildren` to `replaceLiteral()`.",
    code: `import { jsxElements, setLiteralProp } from "@ts0/core/source"

// Continue with the view compiled above.
if (view.initialState !== undefined) {
  throw new Error("Expected a stateless view.")
}

const tree = view.render()
const span = view.sourceOf(tree)
// { module: "lib:kpi", line: 5, column: 5,
//   callSites: [{ line: 4, column: 3 }] }

const callSite = span?.callSites?.[0]
const usage = jsxElements(pageSource, { jsx: true }).find(
  (el) =>
    callSite !== undefined && callSite.module === undefined &&
    el.line === callSite.line && el.column === callSite.column
)
const updatedPage = usage ? setLiteralProp(usage, "threshold", 20).source : pageSource
// Pass undefined to remove a prop, or use renameElement / removeElement / replaceElement.`,
  },
  {
    name: "ai",
    title: "Give an agent a TypeScript tool",
    body: "`@ts0/ai` wraps `@ts0/core` as Vercel AI SDK tools without adding AI dependencies to the core runtime. `createTs0Tools()` returns a `run_ts` tool and compact `instructions` derived from the guest subset reference. The host fixes grants and limits once; each model call compiles and executes under that budget and returns bounded JSON or a repairable diagnostic with source coordinates. Use `@ts0/ai/async` for `run_ts_async` with host effects and `abortSignal` forwarding.",
    code: `import { streamText } from "ai"
import { createTs0Tools } from "@ts0/ai"

const { tools, instructions } = createTs0Tools({
  imports: {
    "app:pricing": {
      taxRate: (region) => (region === "EU" ? 0.2 : 0.08),
    },
  },
  limits: { maxFuel: 50_000, maxMemory: 32_768 },
})

const result = streamText({
  model,
  system: instructions,
  prompt: "Compute the taxed total for 3 items at 1200 cents in EU.",
  tools,
})`,
  },
  {
    name: "ai-react",
    title: "Let an agent read and edit a live view",
    body: "`@ts0/ai/react` turns a catalog-backed view into coding-agent tools: `read_view` (declaration outline by default, ranged/declaration slices, or `full: true`), `edit_element` (the same `@ts0/core/source` JSX primitives as a host inspector, guarded by `expected_tag` and returning `lineDelta`), `edit_view` (`old_string` / `new_string` / `replace_all`), `write_view` (compatible with `streamTsxView` live previews), and `list_components`. Pass a host `document` for server execution, or omit it to share schema-only definitions with client-executed browser tools. Pair with `formatSelectionContext()` when a user clicks an element so the model edits directly without reading the full file.",
    code: `import { streamText } from "ai"
import { createTs0ViewTools } from "@ts0/ai/react"

const { tools, instructions } = createTs0ViewTools({
  catalog,
  data,
  document, // { read(), commit(expectedRevision, next) }
})

const result = streamText({
  model,
  system: instructions,
  messages,
  tools,
})`,
  },
  {
    name: "dom",
    title: "Scope an element",
    body: "createDomScope() binds the host's driver and patch policy. Attach a named slot with explicit grants. During a turn the guest can measure an allowed slot. The scope validates the full revision before flush() applies it.",
    code: 'import { createDomScope } from "@ts0/dom"\n\nconst scope = createDomScope(driver, policy)\nscope.attach("pane", pane, { read: true, write: true })\nconst revision = scope.run(input, reduce, project)\nscope.flush(revision)',
  },
  {
    name: "style",
    title: "Validate a style",
    body: "Pass an inline declaration map through styleAttribute() to validate and serialize it. sanitizeStyle() returns a frozen map of canonical properties for a rendering adapter.",
    code: 'import { styleAttribute } from "@ts0/style"\n\nconst css = styleAttribute({\n  backgroundColor: "tomato", width: 120\n})',
  },
  {
    name: "react-controls",
    title: "Use UI SDK components and custom behaviors",
    body: "Register `@ui-sdk/react` components directly in a `@ts0/react` catalog, or wrap `@ui-sdk/core` behaviors such as `createGridFocus` and `createReorder` into reusable host primitives. Declare controlled props paired with `prop.action()` callbacks. UI SDK handles focus, keyboard navigation, ARIA, and drag drafts on the host. The guest reducer owns domain values and rules.",
    code: 'import { compileTsxView, defineCatalog, prop, Ts0View } from "@ts0/react"\nimport { Switch } from "@ui-sdk/react/switch"\n\nconst catalog = defineCatalog({\n  components: { Switch: { props: {\n    "aria-label": prop.string(),\n    checked: prop.boolean(),\n    onCheckedChange: prop.action(prop.boolean()),\n  } } }\n})\nconst view = compileTsxView(source, { catalog })\nconst control = <Ts0View view={view} data={data} components={{ Switch }} />',
  },
]
export { metadata }
export default function Docs() {
  return (
    <>
      <Header />
      <main className="mx-[clamp(1.2rem,4vw,5rem)] border-x border-rule px-[clamp(1rem,4vw,5rem)] py-12 md:py-18">
        <h1 className="text-[clamp(3rem,6vw,6rem)] font-medium leading-none tracking-[-.04em]">
          API guide.
        </h1>
        <p className="mt-6 max-w-[58ch] text-lg leading-relaxed text-muted">
          Start with one guest function. Add effects, views and UI capabilities
          as your application needs them.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Install />
          <span className="text-sm text-muted">
            Published sync API · core 0.1.0
          </span>
        </div>
        <p className="mt-5 max-w-[68ch] text-sm leading-relaxed text-muted">
          Examples below use the workspace packages. Async and durable execution
          are previews. Try the{" "}
          <a
            href="/#ui-sdk"
            className="text-accent underline underline-offset-2"
          >
            UI SDK behavior demo
          </a>
          {", read the "}
          <a
            href="/ui-sdk/"
            className="text-accent underline underline-offset-2"
          >
            UI SDK deep dive
          </a>
          {", "}
          <a
            href="/workbench/"
            className="text-accent underline underline-offset-2"
          >
            open the workbench
          </a>
          {", or "}
          <a
            href="/subset/"
            className="text-accent underline underline-offset-2"
          >
            read the <BrandText /> subset at a glance
          </a>
          .
        </p>
        <p className="mt-3 max-w-[68ch] text-sm leading-relaxed text-muted">
          Use{" "}
          <a
            className="text-accent underline underline-offset-2"
            href="/ui-sdk/"
          >
            <code>@ts0/ui-sdk</code>
          </a>{" "}
          for accessible catalog parts and bounded, interactive guest
          primitives.
        </p>
        <div className="mt-12 grid grid-cols-[minmax(0,1fr)] items-start gap-8 md:grid-cols-[minmax(12rem,.45fr)_minmax(0,1fr)]">
          <nav
            aria-label="API guide"
            className="flex flex-wrap gap-x-5 gap-y-2 md:sticky md:top-6 md:flex-col"
          >
            {guides.map((g) => (
              <a
                className="w-fit text-sm text-muted hover:text-accent"
                href={`#${g.name}`}
                key={g.name}
              >
                <BrandText>{g.title}</BrandText>
              </a>
            ))}
            <a
              className="w-fit text-sm text-muted hover:text-accent"
              href="#compile-run-benchmark"
            >
              Compile and run benchmark
            </a>
          </nav>
          <div className="min-w-0">
            {guides.map((g) => (
              <section
                key={g.name}
                id={g.name}
                className="scroll-mt-6 border-t border-rule py-8 first:pt-5"
              >
                <h2 className="text-3xl font-normal tracking-tight">
                  <BrandText>{g.title}</BrandText>
                </h2>
                <p className="my-4 max-w-[66ch] text-[15px] leading-relaxed text-muted">
                  {g.body
                    .split("`")
                    .map((part, index) =>
                      index % 2 === 0 ? (
                        <BrandText key={index}>{part}</BrandText>
                      ) : (
                        <code key={index}>{part}</code>
                      )
                    )}
                  {g.name === "react-controls" && (
                    <>
                      {" "}
                      Read the{" "}
                      <a
                        href="/ui-sdk/"
                        className="text-accent underline underline-offset-2"
                      >
                        UI SDK deep dive
                      </a>{" "}
                      for catalog adapters, custom behaviors, testing, and{" "}
                      <code>createAgent()</code>.
                    </>
                  )}
                </p>
                {[
                  ...(g.guest ?? []).map((snippet) => ({
                    ...snippet,
                    host: false,
                  })),
                  {
                    label: g.guest ? "Host TypeScript" : undefined,
                    file: undefined,
                    code: g.code,
                    host: true,
                  },
                ].map(({ label, file, code, host }) => (
                  <figure
                    key={label ?? g.name}
                    className={host ? "mt-4 bg-[#1d2027]" : "mt-4"}
                  >
                    {label && (
                      <figcaption className="border border-rule bg-face px-5 py-2 text-xs font-medium text-muted">
                        {label}
                        {file && (
                          <>
                            {" "}
                            · <code>{file}</code>
                          </>
                        )}
                      </figcaption>
                    )}
                    <pre
                      className={`max-w-full overflow-x-auto whitespace-pre-wrap [overflow-wrap:anywhere] sm:whitespace-pre sm:[overflow-wrap:normal] p-5 text-[13px] leading-6 ${host ? "host-code" : "bg-[#1d2027] text-[#eff0ef]"}`}
                    >
                      <code>
                        <Highlight
                          code={code}
                          lines={syntaxLines(code, host)}
                        />
                      </code>
                    </pre>
                  </figure>
                ))}
              </section>
            ))}
            <section
              id="compile-run-benchmark"
              aria-labelledby="compile-run-benchmark-title"
              className="scroll-mt-6 border-t border-rule py-8"
            >
              <h2
                id="compile-run-benchmark-title"
                className="text-3xl font-normal tracking-tight"
              >
                Compile and run benchmark
              </h2>
              <p className="my-4 max-w-[66ch] text-[15px] leading-relaxed text-muted">
                Each sample compiles synthetic TypeScript scoring rules and
                calls the compiled program once. The 100,000-line case times a
                sequential batch of ten distinct 10,000-line programs. Each
                10,000-line program uses a 262,144-character source limit.
              </p>
              <table className="w-full border-y border-rule text-left text-sm tabular-nums">
                <thead className="border-b border-rule">
                  <tr>
                    <th scope="col" className="py-2 pr-2">
                      Lines
                    </th>
                    <th scope="col" className="py-2 pr-2">
                      Programs
                    </th>
                    <th scope="col" className="py-2 pr-2">
                      p50 (ms)
                    </th>
                    <th scope="col" className="py-2">
                      p95 (ms)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {benchmarkResults.map(([lines, programs, median, p95]) => (
                    <tr key={lines}>
                      <th scope="row" className="py-2 pr-2 font-medium">
                        {lines}
                      </th>
                      <td className="py-2 pr-2">{programs}</td>
                      <td className="py-2 pr-2">{median}</td>
                      <td className="py-2">{p95}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="my-4 max-w-[66ch] text-[15px] leading-relaxed text-muted">
                December 9, 2026 on an Apple M4 Pro with macOS 27.2.1 and
                Node.js 24.18.0. The table shows the median of three processes
                for each percentile. Each process used 100 warmup iterations and
                300 timed samples per workload. Run{" "}
                <code>pnpm bench:compile-run</code> from the repository root.
              </p>
              <a
                className="text-sm text-accent underline underline-offset-2"
                href="https://github.com/brunnolou/ts0/blob/main/packages/core/benchmark/compile-run.mjs"
              >
                Read the benchmark source
              </a>
            </section>
            <a
              className="inline-flex items-center gap-3 text-sm font-semibold text-accent"
              href="/#examples"
            >
              Try the examples
              <ArrowRight aria-hidden="true" className="size-4" />
            </a>
          </div>
        </div>
      </main>
      <Footer />
    </>
  )
}
