import type { Metadata } from "next"
import { Footer, Header } from "../../chrome"
import { linkClass, shell, Section } from "../../compare/shared"
import { securityReview as post } from "../post"
import { socialImage } from "../../social-image"

const metadata: Metadata = {
  title: post.title,
  description: post.description,
  alternates: { canonical: post.path },
  openGraph: {
    type: "article",
    title: post.title,
    description: post.description,
    url: post.path,
    publishedTime: post.date,
    tags: [post.tag],
    images: [socialImage],
  },
}

const coverage = [
  [
    "Core isolation",
    "360 repository cases and 30 additional escape probes. All 390 held. No host object leaked, no prototype changed, and guest code gained no ambient authority.",
  ],
  [
    "Boundary fuzzing",
    "25,000 programs from seeds 101–105, 5,000 per seed. 22,162 reached the VM. Every error was a Ts0Error.",
  ],
  [
    "Cross-realm inputs and recovery",
    "Node vm values, re-entry and recovery from host exceptions held. String, array and shared-graph cases reached MEMORY_LIMIT with a reported +480 KB RSS delta.",
  ],
  [
    "Async and durable execution",
    "12/12 replay, tampering, divergence and abort-race cases held. Replay made zero new host calls. Every tampered journal produced a DurableError. Aborting stopped the second effect.",
  ],
  [
    "React tag rendering",
    "All 33/33 script and network cases were refused in Chromium 159, Firefox 159 and WebKit 27.2 without CSP. The second-origin logger recorded zero unauthorized requests. No script ran.",
  ],
  [
    "Style policy",
    "746 non-restricted properties × 5 functions (image-set, -webkit-image-set, cross-fade, src and -moz-element) gave 3,730 live declarations across the same three engines. Zero were accepted in the DOM. Zero second-origin requests.",
  ],
  [
    "DOM capabilities",
    "The policy refused all 21/21 blocked attributes. When a driver threw during a flush, the scope cleared the owned slot and called onDriverError.",
  ],
  [
    "Example hosts",
    "50 MB and 100 MB gzip inputs stopped at the 64 KiB output limit (18.3 ms reported). The URL app rejected arbitrary URLs, selectors and rule breakouts, and enforced its 512-class cap. Story chat stripped javascript:, data: and vbscript: links, escaped raw HTML and dropped images. Story CSS refused the tested URLs, -webkit-image-set, variants and selectors. F6 records the element-image exception.",
  ],
  [
    "Layers and dependencies",
    "The import check covered 38 files. The typecheck covered 15 of 16 projects. The dependency audit reported zero advisories in published @ts0/* packages.",
  ],
] as const
const excluded = [
  "React 18 runtime behavior. The review used React 19.3.1.",
  "Deno, Bun, Cloudflare Workers and mobile browsers on iOS and Android.",
  "Live HTTPS Attribution Reporting enrollment. The local headless run observed the attribute but no request.",
  "Deployed infrastructure. The review inspected the Story hosted-chat and chat-quota server code and the site in source only.",
  "Side channels and microarchitectural timing, live Proxy inputs, pre-mutated host prototypes and arbitrary side effects inside granted host functions.",
]

export { metadata }

export default function SecurityReview() {
  return (
    <>
      <Header />
      <main className={shell}>
        <article className="mx-auto max-w-[48rem] pb-10 leading-relaxed">
          <header className="py-10 md:py-16">
            <a href="/blog/" className={linkClass}>
              Blog
            </a>
            <p className="mt-8 text-sm text-muted">
              <time dateTime={post.date}>{post.displayDate}</time> · {post.tag}
            </p>
            <h1 className="mt-3 text-[clamp(2.5rem,5vw,4.75rem)] font-medium leading-[1.03] tracking-[-.045em]">
              {post.title}
            </h1>
            <p className="mt-6 text-lg text-muted">{post.description}</p>
          </header>
          <Section title="The review in plain English">
            <p>
              Host applications choose which functions a guest program can call.
              In 390 targeted tests, guest code never reached a host object,
              changed a prototype or ran arbitrary JavaScript. The same boundary
              held during 25,000 generated programs. Earlier fixes for SVG
              script execution and CSS network requests also held in all three
              browser engines.
            </p>
            <p className="mt-4">
              Time on the host thread was a different matter. In one test, a
              streamed view small enough to fit the default limits occupied the
              thread for roughly two to three seconds. A page could also let a
              guest button operate a host control simply by allowing the wrong
              HTML attribute. Both outcomes matter to someone trusting the rest
              of the page to keep working.
            </p>
            <p className="mt-4 text-sm text-muted">
              This maintainer-directed, AI-assisted review covered commit{" "}
              <code>28470ea</code> on Node 24.18.0, pnpm 10.34.5, React 19.3.1,
              Chromium 159.0.8154.6, Firefox 159.0 and WebKit 27.2. It tested
              built core, async, durable, source, React, DOM and style entries,
              plus the Story, URL app, workbench and gzip examples.
            </p>
          </Section>
          <Section title="What changed">
            <p className="mb-5">
              The review recorded eight new findings. One was High, three were
              Medium, and four were Low. It also raised an earlier React finding
              to Medium. All measurements here describe the reviewed commit.
            </p>
            <dl className="space-y-5 [&_dt]:font-semibold [&_dd]:mt-1 [&_dd]:text-muted">
              <div>
                <dt>F1 · High · Streamed source</dt>
                <dd>
                  A type lookahead repeatedly scanned template interpolations.
                  The scanner now stops at unsupported template types, and
                  previews measure fewer prefixes. The original case took 3,067
                  ms in Node, 2,262 ms in Chromium, 2,118 ms in Firefox and
                  1,954 ms in WebKit.
                </dd>
              </div>
              <div>
                <dt>F2 and F4 · Medium · Work charged to the guest</dt>
                <dd>
                  Resetting local variables at each switch entry and inspecting
                  record keys both cost host time. The interpreter now charges
                  fuel for those operations, including keys it later discards.
                  Stream previews stop after a resource-limit failure. In the
                  review, one record workload took 4,132 ms while consuming only
                  39 of 100,000 fuel units.
                </dd>
              </div>
              <div>
                <dt>F3 · Medium and F8 · Low · HTML in a shared document</dt>
                <dd>
                  Direct tag entries refuse document names and references,
                  controls targeting host elements, explicit opener links,
                  attribution sources and document titles. Story keeps SVG
                  titles through its scoped component catalog. Attribution
                  requests on enrolled HTTPS sites remain unmeasured.
                </dd>
              </div>
              <div>
                <dt>L8 · Raised to Medium · React Suspense</dt>
                <dd>
                  Caching every fetch still allowed 2,001 evaluations and
                  2,003,000 host import calls for 2,000 keys. A mounted view now
                  has a budget of 64 suspensions per evaluation cycle. Exceeding
                  it uses the view’s error fallback and reports
                  SUSPENSION_LIMIT.
                </dd>
              </div>
              <div>
                <dt>F5 and F6 · Low · Guest styles</dt>
                <dd>
                  The default style policy reserves names used by document
                  transitions, anchors, containers and timelines. A custom host
                  policy controls its own grants. Story also refuses CSS
                  functions that draw another element as an image.
                </dd>
              </div>
              <div>
                <dt>F7 · Low · Accepted TypeScript syntax</dt>
                <dd>
                  The parser now requires a named import list after the comma in
                  a default type import. The limitations guide specifies when
                  TSX can erase call type arguments.
                </dd>
              </div>
            </dl>
          </Section>
          <Section title="What held">
            <table className="w-full border-separate border-spacing-0 text-left text-sm leading-relaxed [&_tr>*]:border-b [&_tr>*]:border-rule [&_tr>*]:py-3">
              <caption className="sr-only">
                Checks and observations on the reviewed commit
              </caption>
              <thead>
                <tr>
                  <th scope="col">Area</th>
                  <th scope="col">Result</th>
                </tr>
              </thead>
              <tbody>
                {coverage.map(([area, result]) => (
                  <tr key={area} className="align-top">
                    <th scope="row" className="w-1/4 pr-3 font-medium">
                      {area}
                    </th>
                    <td className="text-muted">{result}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
          <Section title="What the review did not cover">
            <ul className="list-disc space-y-2 pl-5">
              {excluded.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </Section>
          <Section title="Choosing a host boundary">
            <p>
              Dashboards, reports and business rules fit the tested model when
              hosts expose a small component catalog and validate and authorize
              every imported operation. Durable workflows follow the same
              principle for each effect. Three host choices deserve particular
              care.
            </p>
            <ol className="my-4 list-decimal space-y-2 pl-5">
              <li>
                Wrap sensitive HTML controls in a host component that owns their
                identifiers and references.
              </li>
              <li>
                Limit distinct fetches per view, even when resources cache each
                request.
              </li>
              <li>
                Use a strict Content Security Policy and paint containment for
                guest UI. Use an opaque-origin sandboxed iframe when the UI
                needs a separate document.
              </li>
            </ol>
            <p>
              Unlike evaluating a string in the host JavaScript environment, ts0
              interprets a private syntax tree over its own values. It can
              produce React trees and replay durable effects in-process. That
              also puts its interpreter on the host thread. For a wall-clock
              deadline, run compilation and execution in a worker or process the
              host can terminate. Mutually hostile tenants need a stronger
              isolation boundary. Running third-party packages or full
              JavaScript requires a different runtime.
            </p>
          </Section>
          <Section title="Post-fix verification">
            <p>
              Gemini 4 Neon re-ran the full Node and cross-browser test suites
              against the rebuilt <code>packages/*/dist</code> bundles (440,559
              bytes total, +0.89%) on Node 24.18.0, React 19.3.1, Chromium
              159.0.8154.6, Firefox 159.0 and WebKit 27.2. All nine findings
              (F1–F8 and escalated L8) verified as fixed:
            </p>
            <ul className="mt-4 list-disc space-y-2 pl-5">
              <li>
                <strong>F1 (streamed TSX, default limits):</strong> dropped from
                3,067 ms → <strong>54 ms</strong> in Node, 2,262 ms →{" "}
                <strong>43 ms</strong> in Chromium, 2,118 ms →{" "}
                <strong>65 ms</strong> in Firefox and 1,954 ms →{" "}
                <strong>49 ms</strong> in WebKit (262 KB scan-only dropped from
                1,241 ms → <strong>17 ms</strong>).
              </li>
              <li>
                <strong>F2 (switch slot resets):</strong> raised-limit calls
                dropped from 4,157–9,724 ms to <strong>1–2 ms</strong> across
                all four runtimes; default-limit streamed views dropped from
                737–1,914 ms to <strong>18–27 ms</strong> with a single preview
                error.
              </li>
              <li>
                <strong>F3 and F8 (raw HTML tags):</strong> all 11 cross-element
                form, popover, dialog, label, DOM-clobbering, opener, top-level{" "}
                <code>&lt;title&gt;</code> and <code>attributionsrc</code> cases
                were refused in Chromium, Firefox and WebKit.
              </li>
              <li>
                <strong>F4 (boundary skipped keys):</strong> 500 × 60,000
                undefined-valued keys changed from 4,132 ms allowed (39 fuel) to{" "}
                <strong>197 ms refused</strong> with <code>FUEL_EXCEEDED</code>.
              </li>
              <li>
                <strong>L8 (React Suspense):</strong> 2,000 cached keys dropped
                from 2,001 renders and 2,003,000 host import calls (1,597 ms) to{" "}
                <strong>65 renders and 2,145 calls</strong>, showing the
                fallback and reporting <code>SUSPENSION_LIMIT</code>.
              </li>
              <li>
                <strong>F5–F7 (styles, Story CSS and parser):</strong>{" "}
                document-scoped CSS naming properties, Story{" "}
                <code>-moz-element()</code>/<code>element()</code> rules and
                malformed <code>import type</code> syntax were all refused.
              </li>
            </ul>
            <p className="mt-4">
              <a
                className={linkClass}
                href="https://github.com/brunnolou/ts0/blob/main/docs/security-review.md#2026-12-07--built-bundle-and-example-host-review"
              >
                Read the technical review and regression evidence
              </a>
            </p>
          </Section>
        </article>
      </main>
      <Footer />
    </>
  )
}
