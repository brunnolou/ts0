import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip"
import { BrandText } from "./brand"
import { Runtime } from "./runtime"
import { Safety } from "./safety"
import { Cross, Footer, Header } from "./chrome"
import { Install } from "./controls"
import { ExplodedDiagram, PackagePlan } from "./diagrams"
import { ArrowRight } from "pixelarticons/react/ArrowRight.js"
import { ExternalLink } from "pixelarticons/react/ExternalLink.js"
import { InfoBox } from "pixelarticons/react/InfoBox.js"
import { exampleData } from "./examples"
import { guestSyntaxLines, syntaxLines } from "./syntax"
import { Lab } from "./lab"
import { packageData } from "./packages"
import { formatBundleSize } from "./package-treemap"
import { PackageHighlights } from "./package-highlights"
import { MetricGrid } from "./metric-grid"
import { AnimatedNumber } from "./animated-number"

const margin = "mx-[clamp(1.2rem,4vw,5rem)]"
const sectionTitle =
  "text-[clamp(2.15rem,4.2vw,4.6rem)] font-normal leading-[1.03] tracking-[-.04em]"

function ClaimNote({
  description,
  label,
}: {
  description: string
  label: string
}) {
  return (
    <span className="inline-flex items-center">
      {label}
      <Tooltip type="description">
        <TooltipTrigger
          render={<a href="#safety" />}
          aria-label={`Why it’s safe: ${label}`}
          className="inline-flex h-6 min-w-6 items-center justify-center border-0 bg-transparent p-0 text-accent underline underline-offset-2 shadow-none hover:bg-transparent hover:text-ink"
        >
          *
        </TooltipTrigger>
        <TooltipContent className="max-w-60 rounded-none border border-ink/60 bg-ink px-3 py-2 text-xs leading-relaxed text-paper">
          {description}
        </TooltipContent>
      </Tooltip>
    </span>
  )
}

const zeroClaims = [
  [
    "eval",
    <>
      Zero <code>eval</code>
    </>,
  ],
  ["iframes", "Zero iframes"],
  [
    "escapes",
    <ClaimNote label="Zero escapes" description="Zero escapes found so far" />,
  ],
  [
    "leakage",
    <ClaimNote
      label="Zero leakage"
      description="No host objects leaked in testing"
    />,
  ],
  ["wasm", "Zero WASM"],
  ["infrastructure", "Zero VM infrastructure"],
] as const

const features = [
  {
    title: "Streamable",
    description:
      "Validate and render TSX declarations as tokens arrive, using your app’s own React components and placeholders.",
    href: "#view",
  },
  {
    title: "Inspectable & editable",
    description: (
      <>
        Map rendered elements to their definitions and call sites (
        <code>sourceOf</code>), slice exact TSX ranges (<code>jsxElements</code>
        ), and patch literal props or text (<code>setLiteralProp</code>,{" "}
        <code>replaceLiteral</code>) without an LLM.
      </>
    ),
    href: "#hybrid-edit",
  },
  {
    title: "Deterministic",
    description: (
      <>
        Non-deterministic APIs (<code>Math.random</code>, <code>Date</code>,
        mutating <code>.sort()</code>) are cut by design. Same inputs and host
        replies always produce the same output.
      </>
    ),
    href: "/subset/",
  },
  {
    title: "Fast & lightweight",
    description:
      "Pure-JS AST interpreter with zero core dependencies. Compile once and run in-process in sub-millisecond calls without downloading or initializing WASM.",
    href: "/compare/quickjs/",
  },
  {
    title: "Cross-engine portable",
    description: (
      <>
        Identical behavior in Chromium, Firefox, WebKit/Safari, Node.js, and
        Edge runtimes under strict <code>script-src 'self'</code>.
      </>
    ),
    href: "#examples",
  },
  {
    title: "Durable",
    description:
      "Pause an async guest task for human approval and resume it later on any worker using a host-stored execution journal.",
    href: "#durable",
  },
]

const apps = [
  {
    title: "Story Studio",
    href: "/story/",
    image: "/story.jpg",
    description:
      "Prompt an AI to stream an interactive data report, click any element to inspect its TSX and edit props in place, or let the model make surgical element edits without re-reading the whole file.",
  },
  {
    title: "Malleable Ops Workbench",
    href: "/workbench/",
    image: "/workbench.png",
    description:
      "Rewrite live risk rules, stream React dashboard widgets, and reshape an incident queue without redeploying.",
  },
  {
    title: "ts0.app",
    href: "https://ts0.app/",
    image: "/url-app.jpg",
    description:
      "Share an interactive TSX mini-app with its full source encoded directly in the URL.",
  },
] as const

export default function Home() {
  const examples = exampleData.map((example) => ({
    ...example,
    sourceLines: guestSyntaxLines(example.source, example.id === "react"),
    hostLines: "host" in example ? syntaxLines(example.host, true) : [],
  }))
  const packages = packageData()
  const core = packages.find(({ name }) => name === "core")
  if (!core) {
    throw new Error("Missing @ts0/core bundle measurement")
  }
  return (
    <>
      <Header />
      <main>
        <div className="border-b border-rule">
          <div
            className={`${margin} relative grid border-x border-rule lg:grid-cols-[1.08fr_1fr]`}
          >
            <Cross />
            <Cross side="right" />
            <section
              aria-labelledby="hero-title"
              className="flex flex-col justify-center py-8 pr-4 pl-[clamp(1rem,2.4vw,2.8rem)] sm:py-15 lg:py-[clamp(3.2rem,5vw,6rem)]"
            >
              <p className="mb-3 font-mono text-xs uppercase tracking-[0.08em] text-accent">
                For apps users reshape after launch
              </p>
              <h1
                id="hero-title"
                className="max-w-[18ch] text-[clamp(2.5rem,4.4vw,5.25rem)] font-medium leading-[1.02] tracking-[-.04em]"
              >
                Run AI-generated{" "}
                <span className="text-accent">TypeScript &amp; TSX</span> safely
                inside your app.
              </h1>
              <p className="mt-5 max-w-[46ch] text-lg font-medium tracking-tight text-ink sm:text-xl">
                <BrandText /> is an embeddable TypeScript runtime for malleable
                UI and user-defined logic. Users and in-app AI can extend your
                app after you ship.
              </p>
              <div className="mt-7 flex">
                <Install />
              </div>
              <a
                href="/subset/"
                className="mt-3 self-start text-xs font-medium text-muted underline underline-offset-4 hover:text-accent"
              >
                See what’s in the TypeScript subset{" "}
                <ArrowRight
                  aria-hidden="true"
                  className="inline-block size-3.5 align-text-bottom"
                />
              </a>
            </section>
            <section
              aria-labelledby="runtime-metrics-title"
              className="border-t border-rule lg:col-span-2"
            >
              <h2 id="runtime-metrics-title" className="sr-only">
                Runtime measurements
              </h2>
              <MetricGrid
                metrics={[
                  {
                    value: (
                      <AnimatedNumber
                        value={core.gzBytes / 1_000}
                        decimals={1}
                        suffix=" KB"
                      />
                    ),
                    unit: "gzipped",
                    title: "Core bundle",
                    description: (
                      <>
                        <code>@ts0/core</code> ships as pure JavaScript with no
                        WASM binaries, iframes, or native bindings.
                      </>
                    ),
                  },
                  {
                    value: (
                      <AnimatedNumber value={0.6} decimals={1} suffix=" ms" />
                    ),
                    unit: "median",
                    title: "Compile and run",
                    description: (
                      <>
                        Compiles and executes a 1,000-line TypeScript program in
                        Node.js 24 on an Apple M4 Pro. Under 4% of a 60 fps
                        frame budget.{" "}
                        <Popover openOnHover>
                          <PopoverTrigger
                            aria-label="About the compile and run benchmark"
                            className="inline-flex size-6 items-center justify-center rounded-none border-0 bg-transparent p-0 align-middle text-accent shadow-none hover:bg-transparent hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          >
                            <InfoBox aria-hidden="true" className="size-4" />
                          </PopoverTrigger>
                          <PopoverContent
                            side="top"
                            className="max-w-60 rounded-none border border-ink/60 bg-ink px-3 py-2 text-xs leading-relaxed text-paper shadow-none"
                          >
                            <PopoverTitle className="sr-only">
                              Compile and run benchmark
                            </PopoverTitle>
                            <a
                              className="text-paper underline underline-offset-2 focus-visible:outline-paper"
                              href="/docs/#compile-run-benchmark"
                            >
                              See results and methodology
                            </a>
                          </PopoverContent>
                        </Popover>
                      </>
                    ),
                  },
                  {
                    value: <AnimatedNumber value={0} from={7} />,
                    unit: "dependencies",
                    title: "In-process runtime",
                    description: (
                      <>
                        <code>@ts0/core</code> runs inside your app without
                        separate sandbox infrastructure.
                      </>
                    ),
                  },
                ]}
              />
            </section>
            <figure className="canvas-dots relative flex min-w-0 flex-col justify-center overflow-hidden border-t border-rule lg:col-start-2 lg:row-start-1 lg:border-t-0 lg:border-l">
              <ExplodedDiagram />
              <figcaption className="border-t border-rule bg-paper px-4 py-2.5 text-xs text-muted">
                The pure JavaScript interpreter runs identically in Chrome,
                Safari, Firefox, Node, and Edge.
              </figcaption>
            </figure>
          </div>
        </div>
        <div className="border-b border-rule">
          <div className={`${margin} relative border-x border-rule`}>
            <Cross />
            <Cross side="right" />
            <ul
              aria-label="Runtime highlights"
              className="flex flex-wrap gap-x-6 gap-y-2 px-[clamp(1rem,2.4vw,2.8rem)] py-4 text-sm font-medium"
            >
              {zeroClaims.map(([name, item]) => (
                <li key={name} className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 bg-accent"
                  />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <section
          id="why"
          aria-labelledby="why-title"
          className={`${margin} relative grid scroll-mt-4 gap-8 border-x border-b border-rule px-[clamp(1rem,2.4vw,2.8rem)] py-[clamp(2.8rem,5vw,6rem)] lg:grid-cols-[1fr_1fr] lg:gap-[clamp(3rem,6vw,8rem)]`}
        >
          <Cross />
          <Cross side="right" />
          <div>
            <h2 id="why-title" className={sectionTitle}>
              Why <BrandText />?
            </h2>
            <h3 className="mt-3 text-[clamp(1.65rem,2.85vw,3.2rem)] leading-[1.08] font-medium tracking-[-.035em] text-balance">
              Let users reshape your app without shipping a sandbox cluster or
              locking them into JSON.
            </h3>
            <div className="mt-5 max-w-[49ch] space-y-4 text-base leading-relaxed sm:text-lg">
              <p>
                JSON component schemas break down the moment a user asks for a
                custom filter, a derived metric, or conditional layout. Full VM
                sandboxes solve logic, but add containers, iframes, or
                WebAssembly overhead for every widget.
              </p>
              <p>
                Custom AI languages force you to prompt-engineer or fine-tune
                for today’s model and give up its design intuition.{" "}
                <BrandText />{" "}
                <strong className="font-semibold text-accent">
                  runs a deterministic subset of TypeScript and TSX
                </strong>
                . Frontier models already write TypeScript and TSX well.
              </p>
            </div>
          </div>
          <div className="divide-y divide-rule border-y border-rule">
            <div className="py-5">
              <h3 className="text-xl font-medium tracking-tight">
                Malleable React UI
              </h3>
              <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-muted">
                Stream AI-generated TSX directly into your app’s React component
                catalog. Guest code owns filters, reducers, and layout while
                your host enforces allowed components, props, and styles.
              </p>
              <a
                href="#frontend"
                className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-accent hover:underline"
              >
                See frontend examples{" "}
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </a>
            </div>
            <div className="py-5">
              <h3 className="text-xl font-medium tracking-tight">
                Direct human + AI editing
              </h3>
              <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-muted">
                Prompt-only UI breaks down on small edits. With{" "}
                <code>jsxCallSites: true</code>, users trace any rendered
                element to its definition and usage, edit literal text and props
                in place, or point the AI at that exact element. Through{" "}
                <code>@ts0/ai</code>, the model uses the same surgical
                primitives (<code>edit_element</code>, ranged{" "}
                <code>read_view</code>, <code>edit_view</code>) to make focused
                changes without reading and rewriting the whole file.
              </p>
              <a
                href="#hybrid-edit"
                className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-accent hover:underline"
              >
                Try direct editing{" "}
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </a>
            </div>
            <div className="py-5">
              <h3 className="text-xl font-medium tracking-tight">
                Portable to Node and Edge
              </h3>
              <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-muted">
                Because guest code is pure, deterministic TypeScript, the same
                runtime handles SSR, user-defined server rules, async host
                effects, and durable workflows that pause and replay from a
                journal.
              </p>
              <a
                href="#backend"
                className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-accent hover:underline"
              >
                See backend examples{" "}
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </a>
            </div>
          </div>
        </section>
        <section
          id="features"
          aria-labelledby="features-title"
          className={`${margin} relative scroll-mt-4 border-x border-b border-rule px-[clamp(1rem,2.4vw,2.8rem)] py-[clamp(2.8rem,5vw,6rem)]`}
        >
          <Cross />
          <Cross side="right" />
          <h2 id="features-title" className={sectionTitle}>
            Runtime features
          </h2>
          <ul className="mt-7 grid grid-cols-1 gap-px border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ title, description, href }) => (
              <li key={title} className="bg-paper">
                <a
                  href={href}
                  className="group flex h-full flex-col px-5 py-5 hover:bg-face sm:p-6"
                >
                  <h3 className="flex items-center justify-between gap-3 text-xl font-medium tracking-tight group-hover:text-accent">
                    <BrandText>{title}</BrandText>
                    <ArrowRight
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted group-hover:text-accent"
                    />
                  </h3>
                  <p className="mt-2 max-w-[42ch] text-sm leading-relaxed text-muted">
                    {description}
                  </p>
                </a>
              </li>
            ))}
          </ul>
        </section>
        <Runtime />
        <section
          id="examples"
          className={`${margin} relative scroll-mt-4 border-x border-rule px-[clamp(1rem,2.4vw,2.8rem)] py-[clamp(2.8rem,5vw,6rem)]`}
        >
          <Cross />
          <Cross side="right" />
          <div className="mb-7 grid items-end gap-4 md:grid-cols-[1fr_.85fr]">
            <h2 className={sectionTitle}>Run the examples</h2>
            <p className="max-w-[42ch] self-end text-[15px] leading-relaxed text-muted md:justify-self-end">
              This page is the host. Frontend examples compile and render live
              TSX against React components below, including streaming and direct
              editing. Backend examples run the same interpreter with local mock
              services.{" "}
              <a
                href="#example-apps"
                className="text-accent underline underline-offset-2"
              >
                Browse the example apps.
              </a>
            </p>
          </div>
          <Lab examples={examples} />
          <noscript>
            <p className="mt-4 text-sm">
              Read examples in the{" "}
              <a href="/docs/" className="underline">
                API guide
              </a>
              , or enable JavaScript to run them here.
            </p>
          </noscript>
        </section>
        <Safety />
        <section
          id="packages"
          className={`${margin} relative scroll-mt-4 border-x border-rule px-[clamp(1rem,2.4vw,2.8rem)] py-[clamp(2.8rem,5vw,6rem)]`}
        >
          <Cross />
          <Cross side="right" />
          <h2 className={sectionTitle}>Pick the pieces you need.</h2>
          <p className="mt-4 max-w-[56ch] text-[15px] leading-relaxed text-muted">
            Start with <code>@ts0/core</code> for rules and{" "}
            <code>@ts0/core/source</code> for direct editing. Add{" "}
            <code>@ts0/react</code>, <code>@ts0/style</code>, or{" "}
            <code>@ts0/dom</code> for malleable UI, and <code>@ts0/ai</code> to
            hand your model ready-to-use AI SDK tools.
          </p>
          <PackageHighlights>
            <div className="canvas-dots flex items-center border-b border-rule lg:border-r lg:border-b-0">
              <PackagePlan packages={packages} />
            </div>
            <div>
              <div className="flex justify-between gap-4 border-b border-rule bg-face px-4 py-2.5 text-[11px] text-muted sm:px-6">
                <span>Package / workspace version</span>
                <span>Incremental gzip-9</span>
              </div>
              {packages.map((p) => (
                <a
                  href={p.href}
                  key={p.name}
                  data-package-for={`package-tile-${p.name}`}
                  className="group grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-b border-rule px-4 py-3 last:border-0 hover:bg-face sm:px-6"
                >
                  <div className="flex flex-wrap items-baseline gap-2">
                    <code className="text-sm font-bold group-hover:text-accent">
                      @<BrandText />/{p.name}
                    </code>
                    <span className="font-mono text-[10px] text-muted">
                      {p.version}
                    </span>
                  </div>
                  <span className="font-mono text-xs">
                    {formatBundleSize(p.gzBytes)}
                  </span>
                  <p className="col-span-2 text-[13px] leading-snug text-muted">
                    <BrandText>{p.description}</BrandText>
                  </p>
                </a>
              ))}
            </div>
          </PackageHighlights>
          <p className="mt-3 text-xs leading-relaxed text-muted">
            Block volume represents incremental gzip-9 size. Measurements
            exclude dependencies and use minified browser ESM targeting ES2022.
            Versions shown are workspace builds.
          </p>
        </section>
        <section
          id="example-apps"
          aria-labelledby="example-apps-title"
          className="scroll-mt-4 border-t border-rule"
        >
          <div
            className={`${margin} relative border-x border-rule p-[clamp(1rem,2.4vw,2.8rem)] py-[clamp(2.8rem,5vw,6rem)]`}
          >
            <Cross />
            <Cross side="right" />
            <h2 id="example-apps-title" className={sectionTitle}>
              Example apps
            </h2>
            <ul className="mt-7 grid gap-px border border-rule bg-rule md:grid-cols-3">
              {apps.map(({ title, href, image, description }) => {
                const LinkIcon = href.startsWith("https:")
                  ? ExternalLink
                  : ArrowRight
                return (
                  <li key={href} className="min-w-0 bg-paper">
                    <a href={href} className="group block h-full hover:bg-face">
                      <div className="aspect-[16/10] overflow-hidden border-b border-rule bg-face">
                        <img
                          alt=""
                          src={image}
                          loading="lazy"
                          className="h-full w-full object-cover object-top transition-transform duration-300 motion-safe:group-hover:scale-[1.025]"
                        />
                      </div>
                      <div className="p-5 sm:p-6">
                        <h3 className="flex items-start justify-between gap-3 text-xl font-medium tracking-tight group-hover:text-accent">
                          <span>
                            <BrandText>{title}</BrandText>
                          </span>
                          <LinkIcon
                            aria-hidden="true"
                            className="mt-1 size-4 shrink-0"
                          />
                        </h3>
                        <p className="mt-2 max-w-[48ch] text-sm leading-relaxed text-muted">
                          <BrandText>{description}</BrandText>
                        </p>
                      </div>
                    </a>
                  </li>
                )
              })}
            </ul>
          </div>
        </section>
      </main>
      <Footer />
    </>
  )
}
