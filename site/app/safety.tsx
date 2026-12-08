import { BrandText } from "./brand"
import { CountUp } from "./count-up"
import { SafetyDiagram } from "./diagrams"
import { ExternalLink } from "pixelarticons/react/ExternalLink.js"

const repoDocs = "https://github.com/brunnolou/ts0/blob/main/docs/"

const blocked = [
  ["eval / Function / globalThis", "No ambient globals"],
  ["__proto__ / constructor", "Rejected at boundary"],
  ["while (true)", "Cut by fuel budget"],
  ["fetch / url(...) / <script>", "No network or raw URLs"],
] as const

const checks = [
  {
    value: 360,
    unit: "cases",
    duration: 850,
    title: "Attack corpus",
    description:
      "310 guest escape attempts and 50 hostile host inputs run on every test pass, verifying that host prototypes stay untouched.",
  },
  {
    value: 2800,
    unit: "/ run",
    duration: 950,
    title: "Seeded fuzzing",
    description:
      "Generated guest programs exercise dangerous names, coercions and boundary shapes across fixed seeds, scaled to 161,000 in review.",
  },
  {
    value: 3,
    unit: "browsers + CSP",
    duration: 500,
    title: "Cross-engine verification",
    description: (
      <>
        CI tests in Chromium, Firefox and WebKit, including checks under{" "}
        <code className="font-mono text-[12px]">
          default-src &apos;none&apos;; script-src &apos;self&apos;
        </code>
        . CI also checks package import boundaries.
      </>
    ),
  },
] as const

function Safety() {
  return (
    <section
      id="safety"
      aria-labelledby="safety-title"
      className="border-y border-rule bg-face"
    >
      <div className="mx-[clamp(1.2rem,4vw,5rem)] grid border-x border-rule lg:grid-cols-[1fr_1.08fr]">
        <div className="p-[clamp(1rem,3vw,3.8rem)]">
          <h2
            id="safety-title"
            className="text-[clamp(2.15rem,4.2vw,4.6rem)] font-normal leading-none tracking-[-.04em]"
          >
            Why it’s safe
          </h2>
          <p className="mt-5 max-w-[43ch] text-lg leading-relaxed">
            Untrusted guest code runs inside a bounded pure-JS TypeScript
            interpreter separated from your app by one validated boundary. Your
            host decides every value, function and UI component it can reach.
          </p>
          <dl className="mt-7 max-w-[52ch] divide-y divide-rule border-y border-rule text-sm">
            <div className="py-3">
              <dt className="font-semibold">Explicit capabilities</dt>
              <dd className="mt-1 text-muted">
                Guest code receives only plain data, named host functions, and
                registered catalog components. There is no ambient network,
                filesystem, clock, or DOM access.
              </dd>
            </div>
            <div className="py-3">
              <dt className="font-semibold">Deterministic resource caps</dt>
              <dd className="mt-1 text-muted">
                Fuel caps total computation without wall-clock timers. Memory,
                stack-depth, tree-node, and source-length limits stop infinite
                loops and payload bombs.
              </dd>
            </div>
            <div className="py-3">
              <dt className="font-semibold">Checked UI &amp; style output</dt>
              <dd className="mt-1 text-muted">
                Every returned value crosses a validated boundary. React
                catalogs verify components and props, CSS/SVG/HTML URLs are
                stripped by default, and DOM patches validate atomically before
                flush.
              </dd>
            </div>
          </dl>
          <div className="mt-6">
            <h3 className="font-mono text-xs tracking-[0.06em] text-muted uppercase">
              Blocked by default
            </h3>
            <dl className="mt-2 grid max-w-[52ch] grid-cols-2 gap-2 font-mono text-xs">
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
        </div>
        <figure
          aria-label="ts0 in-process containment plan"
          className="canvas-dots relative flex min-w-0 flex-col justify-center overflow-hidden border-t border-rule bg-paper lg:border-t-0 lg:border-l"
        >
          <div className="flex flex-1 items-center p-4 sm:p-6">
            <SafetyDiagram />
          </div>
          <figcaption className="border-t border-rule bg-paper px-4 py-2.5 text-xs leading-relaxed text-muted">
            Guest code runs walled off inside the host process. Only frozen data
            and explicit grants cross the boundary gate.
          </figcaption>
        </figure>
      </div>
      <div className="mx-[clamp(1.2rem,4vw,5rem)] border-x border-t border-rule bg-paper">
        <div className="flex flex-wrap items-end justify-between gap-4 px-[clamp(1rem,3vw,3.8rem)] py-7">
          <div>
            <h3 className="text-xl font-medium tracking-tight">
              Security testing &amp; reviews
            </h3>
            <p className="mt-2 max-w-[66ch] text-sm leading-relaxed text-muted">
              Agent-run reviews found 0 Critical issues. All High and Medium
              findings are fixed, and the 8 Low findings remain open.{" "}
              <BrandText /> has not had an external audit.
            </p>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
            <a
              href={`${repoDocs}security-review.md`}
              className="inline-flex items-center gap-1.5 text-accent hover:underline"
            >
              Read the security review
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
            <a
              href={`${repoDocs}limitations.md#security-posture`}
              className="inline-flex items-center gap-1.5 text-muted hover:text-accent hover:underline"
            >
              Security posture
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
          </div>
        </div>
        <ul className="grid gap-px border-t border-rule bg-rule md:grid-cols-3">
          {checks.map(({ value, unit, duration, title, description }) => (
            <li
              key={title}
              className="bg-paper px-[clamp(1rem,3vw,3.8rem)] py-7 md:px-7 md:first:pl-[clamp(1rem,3vw,3.8rem)]"
            >
              <p className="font-pixel flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <CountUp
                  value={value}
                  duration={duration}
                  className="text-[clamp(2.5rem,3.8vw,3.5rem)] leading-none tracking-tight text-accent"
                />
                <span className="text-xs leading-none text-muted sm:text-sm">
                  {unit}
                </span>
              </p>
              <h4 className="mt-3 text-base font-medium tracking-tight">
                {title}
              </h4>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">
                {description}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
export { Safety }
