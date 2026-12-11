import type { Metadata } from "next"
import type { ReactNode } from "react"
import { BrandText } from "../brand"
import { Cross, Footer, Header } from "../chrome"
import { CodeBlock } from "../compare/shared"
import { UiSdkBoundaryDiagram } from "../diagrams"
import {
  LiveAgentRunner,
  ReleaseConfiguratorDemo,
  UiSdkPageBridge,
} from "./demos"
import { LiveExamples } from "./live-examples"
import {
  catalogGuest,
  catalogHost,
  primitiveGuest,
  primitiveHost,
} from "./snippets"

const metadata: Metadata = {
  title: "UI SDK",
  description:
    "Use 54 accessible UI SDK component families and bounded guest primitives in ts0 React views.",
  alternates: { canonical: "/ui-sdk/" },
}

const jumps = [
  ["start", "Two ways in"],
  ["boundaries", "Boundaries"],
  ["examples", "Live examples"],
  ["agent", "Agent & testing"],
  ["release", "Release configurator"],
]

const sectionShell = "mx-[clamp(1.2rem,4vw,5rem)] border-x border-rule"
const sectionPadding = "px-[clamp(1rem,3vw,3.8rem)] py-9 md:py-12"
const sectionTitle =
  "text-[clamp(2rem,4.2vw,4.2rem)] leading-none tracking-[-.04em]"
const blocked = [
  ["<script> / <a> / <form>", "Active and navigation tags"],
  ["onclick / id / href", "Unsafe attributes"],
  ['style: "url(...)"', "Only --* CSS tokens"],
  ["ColorPickerEyeDropper", "Excluded from the catalog"],
]

function More({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group border-t border-rule pt-3">
      <summary className="flex cursor-pointer list-none items-start gap-2 text-sm font-medium hover:text-accent [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden="true"
          className="mt-1.5 size-1.5 shrink-0 rotate-[-45deg] border-r border-b border-current transition-transform group-open:rotate-45 motion-reduce:transition-none"
        />
        {label}
      </summary>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted">
        {children}
      </div>
    </details>
  )
}

function EntryPoints() {
  return (
    <section
      id="start"
      aria-labelledby="start-title"
      className="scroll-mt-4 border-t border-rule"
    >
      <div className={`${sectionShell} ${sectionPadding}`}>
        <h2 id="start-title" className={sectionTitle}>
          Two ways in
        </h2>
        <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
          <article className="flex min-w-0 flex-col gap-4 border border-rule bg-face p-4 sm:p-5">
            <h3 className="text-xl font-medium tracking-tight">
              Catalog components
            </h3>
            <p className="text-sm leading-relaxed text-muted">
              <code>createUiSdkCatalog()</code> enables 54{" "}
              <code>@ui-sdk/react</code> families (360 parts) by default, with
              zero VM cost for unused parts and support for your own shadcn/ui
              wrappers.
            </p>
            <CodeBlock
              label="Host · catalog and renderer"
              source={catalogHost}
              kind="host"
            />
            <CodeBlock
              label="Guest · view.ts0.tsx"
              source={catalogGuest}
              kind="guest"
            />
            <More label="Learn more: allowlists, shadcn/ui styling & CI parity">
              <p>
                Pass{" "}
                <code>
                  allow: ["Tabs", "TabsList", "TabsTab", "TabsPanel", "Button"]
                </code>{" "}
                to expose just those parts. Declare <code>@layer ui-sdk;</code>{" "}
                before your CSS imports, then pass your styled shadcn/ui
                wrappers under <code>components</code> with the matching part
                names and props.
              </p>
              <p>
                <code>pnpm check:ui-sdk-parity</code> checks the generated
                catalog against the upstream exports. The inventory includes 54
                families and 360 parts, with six parts explicitly excluded,
                including <code>ColorPickerEyeDropper</code>.
              </p>
            </More>
          </article>
          <article className="flex min-w-0 flex-col gap-4 border border-rule bg-face p-4 sm:p-5">
            <h3 className="text-xl font-medium tracking-tight">
              Guest <code>definePrimitive()</code>
            </h3>
            <p className="text-sm leading-relaxed text-muted">
              Write a primitive and its <code>View</code> in one{" "}
              <code>.ts0.tsx</code> file. The guest SDK exposes{" "}
              <code>createRovingFocus</code>, <code>createGridFocus</code>,{" "}
              <code>createSelection</code> and <code>createReorder</code>.
            </p>
            <CodeBlock
              label="Guest · rating.ts0.tsx"
              source={primitiveGuest}
              kind="guest"
            />
            <CodeBlock
              label="Host · compile and render"
              source={primitiveHost}
              kind="host"
            />
            <More label="Learn more: 0 VM calls on focus, staged rollback & behaviors">
              <p>
                Per-state memoization lets the seat picker move focus with 0 VM
                calls and 0 fuel on steady-state arrow navigation. If a behavior
                refuses a command, the gate discards its staged guest patches.
              </p>
              <p>
                <code>createParts()</code> maps slots to inert HTML tags, and{" "}
                <code>
                  css({"{"}"--star-size": "20px"{"}"})
                </code>{" "}
                passes validated <code>--*</code> CSS custom properties to the
                host.
              </p>
            </More>
          </article>
        </div>
      </div>
    </section>
  )
}

function Boundaries() {
  return (
    <section
      id="boundaries"
      aria-labelledby="boundaries-title"
      className="scroll-mt-4 border-y border-rule bg-face"
    >
      <div className={`${sectionShell} grid lg:grid-cols-[1fr_1.08fr]`}>
        <div className="p-[clamp(1rem,3vw,3.8rem)]">
          <h2 id="boundaries-title" className={sectionTitle}>
            How the boundary works
          </h2>
          <p className="mt-5 max-w-[43ch] text-lg leading-relaxed">
            Guest primitives and views run inside the <code>@ts0/core</code> VM.{" "}
            <code>@ui-sdk/core</code> behaviors and React parts run on the host.
          </p>
          <dl className="mt-6 max-w-[54ch] divide-y divide-rule border-y border-rule text-sm">
            <div className="py-3">
              <dt className="font-semibold">
                Guest VM (<code>@ts0/core</code>)
              </dt>
              <dd className="mt-1 text-muted">
                Compiles and runs <code>definePrimitive()</code> and{" "}
                <code>View</code> under fuel, memory and stack caps. Emits plain
                data, staged patches and behavior commands.
              </dd>
            </div>
            <div className="py-3">
              <dt className="font-semibold">
                <code>@ts0/ui-sdk</code> gate
              </dt>
              <dd className="mt-1 text-muted">
                Checks inert tags, ARIA and <code>--*</code> CSS properties,
                forces <code>type="button"</code> and commits staged patches
                when the behavior accepts.
              </dd>
            </div>
            <div className="py-3">
              <dt className="font-semibold">Host UI SDK &amp; catalog</dt>
              <dd className="mt-1 text-muted">
                Owns DOM focus, keyboard loops, drag drafts, 360 catalog parts,
                shadcn/ui wrappers and <code>createAgent()</code>.
              </dd>
            </div>
          </dl>
          <h3 className="mt-5 font-mono text-xs tracking-wide text-muted uppercase">
            Blocked by default
          </h3>
          <dl className="mt-2 grid max-w-[54ch] grid-cols-2 gap-2 text-xs">
            {blocked.map(([operation, result]) => (
              <div
                key={operation}
                className="min-w-0 border border-rule bg-paper p-2.5"
              >
                <dt className="wrap-anywhere font-semibold">
                  <code>{operation}</code>
                </dt>
                <dd className="mt-1 text-muted">{result}</dd>
              </div>
            ))}
          </dl>
        </div>
        <figure className="canvas-dots relative flex min-w-0 flex-col overflow-hidden border-t border-rule bg-paper lg:border-t-0 lg:border-l">
          <div className="flex flex-1 items-center p-4 sm:p-6">
            <UiSdkBoundaryDiagram />
          </div>
          <figcaption className="border-t border-rule bg-paper px-4 py-2.5 text-xs leading-relaxed text-muted">
            Guest primitives and views run walled off in the VM. Only validated
            attributes, behavior commands, and catalog trees cross the{" "}
            <code>@ts0/ui-sdk</code> gate.
          </figcaption>
        </figure>
      </div>
    </section>
  )
}

function UiSdkPage() {
  return (
    <>
      <Header />
      <main>
        <div
          className={`${sectionShell} relative px-[clamp(1rem,3vw,3.8rem)] py-9 md:py-14`}
        >
          <Cross />
          <Cross side="right" />
          <p className="font-mono text-xs tracking-wide text-muted">
            PACKAGE · <code>@ts0/ui-sdk</code>
          </p>
          <h1 className="mt-4 text-[clamp(2.75rem,6.6vw,6rem)] font-medium leading-none tracking-[-.04em]">
            UI SDK with <BrandText />.
          </h1>
          <p className="mt-5 max-w-[65ch] text-lg leading-relaxed text-muted">
            <code>@ts0/ui-sdk</code> connects 54 accessible{" "}
            <code>@ui-sdk/react</code> component families (360 parts) and
            bounded guest <code>definePrimitive()</code> behaviors to{" "}
            <code>@ts0/react</code>. Use the parts headless or style them with
            shadcn/ui wrappers.
          </p>
          <nav
            aria-label="On this page"
            className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-accent"
          >
            {jumps.map(([id, label]) => (
              <a key={id} href={`#${id}`} className="hover:underline">
                {label}
              </a>
            ))}
          </nav>
        </div>
        <EntryPoints />
        <Boundaries />
        <LiveExamples />
        <section
          id="release"
          aria-labelledby="release-title"
          className={sectionShell}
        >
          <div className={sectionPadding}>
            <h2 id="release-title" className={sectionTitle}>
              Release configurator
            </h2>
            <div className="mt-5 grid min-w-0 items-start gap-4 xl:grid-cols-2">
              <UiSdkPageBridge>
                <ReleaseConfiguratorDemo />
                <div id="create-agent" className="min-w-0">
                  <LiveAgentRunner />
                </div>
              </UiSdkPageBridge>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  )
}

export { metadata }
export default UiSdkPage
