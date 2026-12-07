import { BrandText } from "./brand"
import { Runtime } from "./runtime"
import { Safety } from "./safety"
import { Cross, Footer, Header } from "./chrome"
import { Install } from "./controls"
import { ExplodedDiagram, PackagePlan } from "./diagrams"
import { Icon } from "./icons"
import { exampleData } from "./examples"
import { syntaxLines } from "./syntax"
import { Lab } from "./lab"
import { packageData } from "./packages"

const margin = "mx-[clamp(1.2rem,4vw,5rem)]"
const sectionTitle =
  "text-[clamp(2.15rem,4.2vw,4.6rem)] font-normal leading-[1.03] tracking-[-.04em]"

const features = [
  {
    title: "Deterministic",
    description:
      "Given the same inputs and host replies, a program produces the same result.",
    href: "#sort",
  },
  {
    title: "Fast",
    description:
      "Compile a rule once and call it in-process as new data arrives.",
    href: "/docs/#core",
  },
  {
    title: "Lightweight",
    description:
      "The core compiler and runtime ship with zero external runtime dependencies. Add adapters as you need them.",
    href: "#packages",
  },
  {
    title: "Portable",
    description:
      "Run the same guest code in Node.js, at the edge, or in a browser with a strict Content Security Policy.",
    href: "#examples",
  },
  {
    title: "Streamable",
    description:
      "Validate and render each TSX section as it arrives, using the React components your app provides.",
    href: "#react",
  },
  {
    title: "Durable",
    description:
      "Pause a task for approval and resume it later using the host’s saved execution journal.",
    href: "#durable",
  },
]

const apps = [
  {
    title: "ts0.app",
    href: "https://ts0.app/",
    image: "/url-app.jpg",
    description: "Share an interactive TSX app with its source in the link.",
  },
  {
    title: "Story Studio",
    href: "/story/",
    image: "/story.jpg",
    description:
      "Ask an AI to rewrite an interactive report and the components it is built from.",
  },
  {
    title: "Malleable Ops Workbench",
    href: "/workbench/",
    image: "/workbench.png",
    description:
      "Rewrite a risk formula, stream dashboard widgets, and reshape a live incident queue.",
  },
] as const

export default function Home() {
  const examples = exampleData.map((example) => ({
    ...example,
    // Preserve line positions while parsing just the TSX inside Markdown fences.
    sourceLines: syntaxLines(
      example.id === "react"
        ? example.source.replace(/^```[^\n]*/gm, "")
        : example.source
    ),
    hostLines: "host" in example ? syntaxLines(example.host) : [],
  }))
  const packages = packageData()
  return (
    <>
      <Header />
      <main>
        <section className="relative border-b border-rule">
          <div
            className={`${margin} relative grid border-x border-rule lg:grid-cols-[1.08fr_1fr]`}
          >
            <Cross />
            <Cross side="right" />
            <div className="flex flex-col justify-center py-11 pr-4 pl-[clamp(1rem,2.4vw,2.8rem)] sm:py-15 lg:py-[clamp(3.2rem,5vw,6rem)]">
              <h1 className="max-w-[18ch] text-[clamp(2.5rem,4.4vw,5.25rem)] font-medium leading-[1.02] tracking-[-.04em]">
                <BrandText /> is an embeddable{" "}
                <span className="text-accent">TypeScript runtime.</span>
              </h1>
              <p className="mt-5 text-lg font-medium tracking-tight sm:text-xl">
                The missing layer to run AI-generated TypeScript &amp; TSX
                safely inside your app.
              </p>
              <div className="mt-7 flex flex-wrap gap-2.5">
                <a
                  href="/docs/"
                  className="inline-flex min-h-11 items-center gap-4 border border-accent bg-brand px-4 text-sm font-medium text-brand-ink hover:brightness-95"
                >
                  Read the docs
                  <Icon name="arrow" />
                </a>
                <Install />
              </div>
            </div>
            <figure className="canvas-dots relative flex min-w-0 flex-col justify-center overflow-hidden border-t border-rule lg:border-t-0 lg:border-l">
              <ExplodedDiagram />
              <figcaption className="border-t border-rule bg-paper px-4 py-2.5 text-xs text-muted">
                Run <BrandText /> on the server, in the browser, or in both.
              </figcaption>
            </figure>
          </div>
        </section>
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
              To let users change how your app works after you ship it
            </h3>
            <div className="mt-5 max-w-[49ch] space-y-4 text-base leading-relaxed sm:text-lg">
              <p>
                Today, making apps malleable often means adding infrastructure
                for full VM sandboxes. <BrandText /> runs right where your code
                lives, whether that’s Node.js, the edge, or the browser.
              </p>
              <p>
                As a TypeScript subset, <BrandText /> lets LLMs write code they
                know and love. Using TypeScript and TSX can get you better
                results than translating your app into a JSON schema or relying
                on a custom language.
              </p>
            </div>
          </div>
          <div className="divide-y divide-rule border-y border-rule">
            <div className="py-5">
              <h3 className="text-xl font-medium tracking-tight">Backend</h3>
              <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-muted">
                Rules that affect shared data belong on the server, where your
                app enforces permissions. <BrandText /> lets users add rules and
                workflows between app releases. Their code can use only the data
                and operations your app grants it.
              </p>
              <a
                href="#backend"
                className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-accent hover:underline"
              >
                See backend examples <Icon name="arrow" className="size-3.5" />
              </a>
            </div>
            <div className="py-5">
              <h3 className="text-xl font-medium tracking-tight">Frontend</h3>
              <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-muted">
                Let users change what a view shows and how it responds to input.{" "}
                <BrandText /> runs their code in the browser, where interactions
                can use the current view state and respond locally. Your app
                supplies the data and components that code can use.
              </p>
              <a
                href="#frontend"
                className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-accent hover:underline"
              >
                See frontend examples <Icon name="arrow" className="size-3.5" />
              </a>
            </div>
          </div>
        </section>
        <div className="border-b border-rule">
          <div className={`${margin} relative border-x border-rule`}>
            <Cross />
            <Cross side="right" />
            <ul className="flex flex-wrap gap-x-6 gap-y-2 px-[clamp(1rem,2.4vw,2.8rem)] py-4 text-sm font-medium">
              {["Zero eval.", "Zero iframes.", "Zero core dependencies."].map(
                (item) => (
                  <li key={item} className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 bg-accent"
                    />
                    {item}
                  </li>
                )
              )}
            </ul>
          </div>
        </div>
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
                    <Icon
                      name="arrow"
                      className="size-4 shrink-0 text-muted group-hover:text-accent"
                    />
                  </h3>
                  <p className="mt-2 max-w-[42ch] text-sm leading-relaxed text-muted">
                    <BrandText>{description}</BrandText>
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
              This page is the host. Frontend examples run against the interface
              below. Backend examples use the same runtime with local mock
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
              Read all six examples in the{" "}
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
            Start with the interpreter. Add the packages your host needs for
            views, styles, or interaction.
          </p>
          <div className="mt-8 grid items-stretch border border-rule lg:grid-cols-[.9fr_1.1fr]">
            <div className="canvas-dots flex items-center border-b border-rule lg:border-r lg:border-b-0">
              <PackagePlan />
            </div>
            <div>
              <div className="flex justify-between gap-4 border-b border-rule bg-face px-4 py-2.5 text-[11px] text-muted sm:px-6">
                <span>Package / workspace version</span>
                <span>Incremental gzip-9</span>
              </div>
              {packages.map((p) => (
                <a
                  href={`/docs/#${p.name}`}
                  key={p.name}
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
                  <span className="font-mono text-xs">{p.size}</span>
                  <p className="col-span-2 text-[13px] leading-snug text-muted">
                    <BrandText>{p.description}</BrandText>
                  </p>
                </a>
              ))}
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted">
            Minified browser ESM targeting ES2022. Incremental sizes exclude
            dependencies. Versions shown are workspace builds.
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
              {apps.map(({ title, href, image, description }) => (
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
                        <Icon
                          name={
                            href.startsWith("https:") ? "external" : "arrow"
                          }
                          className="mt-1 size-4 shrink-0"
                        />
                      </h3>
                      <p className="mt-2 max-w-[48ch] text-sm leading-relaxed text-muted">
                        <BrandText>{description}</BrandText>
                      </p>
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <Footer />
    </>
  )
}
