import type { Metadata } from "next"
import type { ReactNode } from "react"
import { ArrowRight } from "pixelarticons/react/ArrowRight.js"
import { ExternalLink } from "pixelarticons/react/ExternalLink.js"
import { BrandText } from "../brand"
import { Footer, Header } from "../chrome"
import { Section, linkClass, shell } from "../compare/shared"
import { socialImage } from "../social-image"

const title = "TypeScript subset"
const description =
  "What ts0 supports, what is cut by design for determinism and isolation, and when to pick another runtime."
const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/subset/" },
  openGraph: { title, description, url: "/subset/", images: [socialImage] },
}

const jumpLinks = [
  { href: "#supported", label: "What’s in" },
  { href: "#cut-by-design", label: "Cut by design" },
  { href: "#when-not-to-use", label: "When not to use ts0" },
]

const supported = [
  {
    title: "Syntax & control flow",
    body: (
      <p>
        Named imports and exports, <code>const</code> / <code>let</code>{" "}
        (local), <code>if / else</code>, <code>switch</code>,{" "}
        <code>for...of</code>, <code>break</code>, <code>continue</code>,{" "}
        <code>return</code>, arrow functions, closures (read-only captures),
        destructuring with defaults/rest, spread in array/object literals,
        template literals, optional chaining (<code>?.</code>), nullish
        coalescing (<code>??</code>), and ternaries.
      </p>
    ),
  },
  {
    title: "TypeScript & TSX",
    body: (
      <p>
        Parameter and variable annotations, named function return types and
        generics, <code>type</code> aliases, <code>interface</code>,{" "}
        <code>import type</code>, <code>as</code>, <code>satisfies</code>,
        postfix <code>!</code> (erased at compile time). Full JSX elements,
        fragments, spreads, and guest function components.
      </p>
    ),
  },
  {
    title: "Immutable built-ins",
    body: (
      <>
        <p>
          <code>Number</code>, <code>String</code>, <code>Boolean</code>,{" "}
          <code>Array.isArray</code>,{" "}
          <code>Object.keys / values / entries / fromEntries / hasOwn</code>,{" "}
          <code>
            Math.round / floor / ceil / trunc / abs / sign / min / max
          </code>
          .
        </p>
        <p>
          <strong>Array:</strong>{" "}
          <code>
            map, filter, reduce, find, findIndex, some, every, includes,
            indexOf, lastIndexOf, slice, concat, join, at, flat, toSorted,
            toReversed
          </code>
          .
        </p>
        <p>
          <strong>String:</strong>{" "}
          <code>
            trim*, slice, substring, startsWith, endsWith, includes, indexOf,
            lastIndexOf, split, toLowerCase, toUpperCase, padStart, padEnd,
            repeat, at, charAt
          </code>
          .
        </p>
      </>
    ),
  },
  {
    title: "Host capabilities & async",
    body: (
      <p>
        Explicit named host imports (functions and JSX element types), static
        shared guest modules (<code>modules</code>), stateful view reducers (
        <code>initialState</code> + <code>reducer</code>), streaming TSX views
        and sections, scoped DOM turns (<code>@ts0/dom</code>), inline style
        validation (<code>@ts0/style</code>
        ), and sequential <code>await</code> host effects (
        <code>@ts0/core/async</code> &amp; <code>/durable</code>).
      </p>
    ),
  },
]

const determinism = [
  {
    feature: (
      <>
        <code>Math.random()</code>, <code>Date</code>, <code>Intl</code>, timers
      </>
    ),
    why: "Breaks replayable determinism across browser, server, and durable journals",
    instead: (
      <>
        Pass timestamps/locale in <code>data</code>, or grant an explicit host
        import / async effect
      </>
    ),
  },
  {
    feature: (
      <>
        <code>.sort()</code>, <code>.reverse()</code>, <code>.push()</code>,
        property assignment (<code>obj.x = 1</code>)
      </>
    ),
    why: "Hidden mutation breaks referential safety and pure React view evaluation",
    instead: (
      <>
        <code>toSorted()</code>, <code>toReversed()</code>, spread (
        <code>[...items, x]</code>, <code>{"{ ...obj, x: 1 }"}</code>)
      </>
    ),
  },
  {
    feature: (
      <>
        Top-level <code>let</code>, module-level mutable state
      </>
    ),
    why: "Programs must stay stateless between calls so hosts control persistence",
    instead: (
      <>
        Export <code>initialState</code> + <code>reducer</code> or pass state
        from the host
      </>
    ),
  },
  {
    feature: (
      <>
        <code>while</code>, <code>do...while</code>, <code>for (;;)</code>,{" "}
        <code>for...in</code>
      </>
    ),
    why: (
      <>
        Unbounded loop shapes complicate static analysis; <code>for...of</code>{" "}
        covers collection iteration
      </>
    ),
    instead: (
      <>
        <code>for...of</code> and array methods (<code>map</code>,{" "}
        <code>filter</code>, <code>reduce</code>), always metered by fuel
      </>
    ),
  },
]

const isolation = [
  {
    feature: (
      <>
        <code>eval</code>, <code>Function</code>, <code>window</code>,{" "}
        <code>document</code>, <code>fetch</code>, <code>globalThis</code>
      </>
    ),
    why: "Zero ambient authority — guest code cannot touch anything the host didn’t grant",
    instead: "Explicit named host imports and catalog components",
  },
  {
    feature: (
      <>
        Classes, <code>this</code>, <code>new</code>, prototypes,{" "}
        <code>try / catch / throw</code>
      </>
    ),
    why: "Keeps the runtime surface small, audit-friendly, and free of prototype-chain escapes",
    instead: "Plain records, arrow functions, and returned error/status values",
  },
  {
    feature: (
      <>
        <code>RegExp</code> literals &amp; <code>.replace()</code> /{" "}
        <code>.match()</code>
      </>
    ),
    why: "Avoids ReDoS backtracking hazards inside an in-process interpreter",
    instead: (
      <>
        <code>split</code> / <code>join</code>, string methods, or a bounded
        host import
      </>
    ),
  },
  {
    feature: (
      <>
        React hooks (<code>useState</code>, <code>useEffect</code>,{" "}
        <code>useContext</code>, refs)
      </>
    ),
    why: "React does not run inside the guest; views return pure validated trees",
    instead: (
      <>
        Guest <code>reducer</code> for state, host Suspense/data loading for
        effects, catalog <code>within</code> for context
      </>
    ),
  },
]

function RestrictionTable({
  id,
  title,
  rows,
}: {
  id: string
  title: string
  rows: readonly { feature: ReactNode; why: ReactNode; instead: ReactNode }[]
}) {
  return (
    <div>
      <h3 id={id} className="mb-3 text-lg font-medium">
        {title}
      </h3>
      <table
        role="table"
        aria-labelledby={id}
        className="w-full border border-rule text-left text-sm leading-relaxed wrap-anywhere max-sm:block sm:table-fixed"
      >
        <thead role="rowgroup" className="bg-face max-sm:sr-only">
          <tr role="row">
            <th
              role="columnheader"
              scope="col"
              className="w-[30%] p-3 font-medium"
            >
              Feature
            </th>
            <th
              role="columnheader"
              scope="col"
              className="w-[35%] p-3 font-medium"
            >
              Why it’s excluded
            </th>
            <th role="columnheader" scope="col" className="p-3 font-medium">
              Use instead
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-sm:block">
          {rows.map(({ feature, why, instead }, index) => (
            <tr
              role="row"
              className="align-top max-sm:grid max-sm:gap-2 max-sm:border-t max-sm:border-rule max-sm:p-4 max-sm:first:border-t-0 sm:[&>*]:border-t sm:[&>*]:border-rule sm:[&>*]:p-3"
              key={index}
            >
              <th role="rowheader" scope="row" className="font-medium">
                {feature}
              </th>
              <td role="cell" className="text-muted">
                <span
                  aria-hidden="true"
                  className="block text-xs font-medium text-ink sm:hidden"
                >
                  Why it’s excluded
                </span>
                {why}
              </td>
              <td role="cell" className="text-muted">
                <span
                  aria-hidden="true"
                  className="block text-xs font-medium text-ink sm:hidden"
                >
                  Use instead
                </span>
                {instead}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export { metadata }

export default function SubsetPage() {
  return (
    <>
      <Header />
      <main className={`${shell} [&_code]:text-[.92em] [&_code]:text-ink`}>
        <header className="py-10 md:py-16">
          <h1 className="text-[clamp(2.5rem,6vw,5.25rem)] font-medium leading-none tracking-[-.04em]">
            The <BrandText /> subset.
          </h1>
          <p className="mt-5 max-w-[62ch] text-lg leading-relaxed text-muted">
            <BrandText /> runs a deliberate subset of TypeScript and TSX.
            Everything outside it fails at compile time with a source span and a
            repair hint — so humans and LLMs know the exact boundary
            immediately.
          </p>
          <nav aria-label="On this page" className="mt-6 flex flex-wrap gap-2">
            {jumpLinks.map(({ href, label }) => (
              <a
                key={href}
                href={href}
                className="rounded-full border border-rule bg-face px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent"
              >
                <BrandText>{label}</BrandText>
              </a>
            ))}
          </nav>
        </header>

        <Section title="Does your app fit?">
          <div className="grid gap-px border border-rule bg-rule md:grid-cols-2">
            <div className="bg-paper p-5">
              <h3 className="text-lg font-medium text-ink">
                Great fit for <BrandText />
              </h3>
              <ul className="mt-3 list-disc space-y-2 pl-4 text-sm leading-relaxed text-muted">
                <li>
                  <strong className="text-ink">
                    AI-generated &amp; malleable React UI:
                  </strong>{" "}
                  layouts, filters, groupings, computed stats, and stateful
                  reducers validated against your component catalog.
                </li>
                <li>
                  <strong className="text-ink">
                    Direct human + AI editing:
                  </strong>{" "}
                  mapping rendered elements back to component definitions and
                  call sites (<code>view.sourceOf</code>) and patching literal
                  props or text deterministically without an LLM.
                </li>
                <li>
                  <strong className="text-ink">
                    User-defined business rules:
                  </strong>{" "}
                  pricing, routing, scoring, and formatting functions running
                  safely in the browser, Node, or Edge.
                </li>
                <li>
                  <strong className="text-ink">
                    Human-in-the-loop workflows:
                  </strong>{" "}
                  deterministic async tasks that pause and resume via a
                  host-stored journal.
                </li>
              </ul>
            </div>
            <div id="when-not-to-use" className="scroll-mt-6 bg-face p-5">
              <h3 className="text-lg font-medium text-ink">
                Pick another tool instead
              </h3>
              <ul className="mt-3 list-disc space-y-2 pl-4 text-sm leading-relaxed text-muted">
                <li>
                  <strong className="text-ink">
                    Running existing npm packages or arbitrary JS plugins
                  </strong>{" "}
                  → use{" "}
                  <a className={linkClass} href="/compare/quickjs/">
                    QuickJS-WASM
                  </a>{" "}
                  or a container/microVM.
                </li>
                <li>
                  <strong className="text-ink">
                    Heavy numerical compute or large datasets
                  </strong>{" "}
                  (tens of thousands of rows inside guest loops) → compute in
                  the host or WebAssembly and pass summaries to <BrandText />.
                </li>
                <li>
                  <strong className="text-ink">
                    Hostile multi-tenant code requiring hardware/memory
                    isolation
                  </strong>{" "}
                  → <BrandText /> runs in-process with no WASM/iframe/OS wall;
                  layer an iframe, Worker, or microVM when your threat model
                  demands one.
                </li>
              </ul>
            </div>
          </div>
        </Section>

        <Section id="supported" title="What’s supported">
          <div className="grid gap-px border border-rule bg-rule md:grid-cols-2">
            {supported.map(({ title, body }) => (
              <div key={title} className="min-w-0 bg-paper p-5">
                <h3 className="text-lg font-medium">{title}</h3>
                <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted wrap-anywhere">
                  {body}
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section id="cut-by-design" title="Cut by design">
          <p className="mb-6 max-w-[65ch] text-sm leading-relaxed text-muted">
            Every restriction below protects one of three guarantees:{" "}
            <strong>determinism</strong>,{" "}
            <strong>zero ambient authority</strong>, or{" "}
            <strong>predictable resource bounds</strong>.
          </p>
          <div className="space-y-8">
            <RestrictionTable
              id="determinism"
              title="Cut for determinism & immutability"
              rows={determinism}
            />
            <RestrictionTable
              id="isolation"
              title="Cut for isolation & lean core"
              rows={isolation}
            />
          </div>
        </Section>

        <Section title="Cross-engine parity & strict CSP">
          <p className="mb-5 text-sm leading-relaxed text-muted">
            Parity checks cover Chromium, Firefox, WebKit and Node. Browser runs
            pass with <code>script-src 'self'</code>.
          </p>
          <div className="border border-rule bg-face p-5">
            <h3 className="text-lg font-medium">
              Full language reference &amp; open gaps
            </h3>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-muted">
              Our docs track deliberate design choices and open gaps such as{" "}
              <code>toLocaleString</code>, regular expressions, and exporting
              shared data constants from guest modules.
            </p>
            <ul className="mt-4 space-y-2 text-sm">
              <li>
                <a
                  className={linkClass}
                  href="https://github.com/brunnolou/ts0/blob/main/docs/guest-reference.md"
                >
                  Guest language reference (GitHub){" "}
                  <ExternalLink
                    aria-hidden="true"
                    className="inline-block size-3.5 align-text-bottom"
                  />
                </a>
              </li>
              <li>
                <a
                  className={linkClass}
                  href="https://github.com/brunnolou/ts0/blob/main/docs/limitations.md"
                >
                  Complete limitations table (GitHub){" "}
                  <ExternalLink
                    aria-hidden="true"
                    className="inline-block size-3.5 align-text-bottom"
                  />
                </a>
              </li>
              <li>
                <a className={linkClass} href="/compare/">
                  Compare <BrandText /> with QuickJS, json-render &amp; iframes{" "}
                  <ArrowRight
                    aria-hidden="true"
                    className="inline-block size-3.5 align-text-bottom"
                  />
                </a>
              </li>
            </ul>
          </div>
        </Section>
      </main>
      <Footer />
    </>
  )
}
