import { BrandText } from "./brand"
import { Icon } from "./icons"

const repoDocs = "https://github.com/brunnolou/ts0/blob/main/docs/"

const checks = [
  {
    stat: "360 cases",
    title: "Attack corpus",
    description:
      "310 guest escape attempts and 50 hostile host inputs run on every test pass, verifying that host prototypes stay untouched.",
  },
  {
    stat: "2,800 / run",
    title: "Seeded fuzzing",
    description:
      "Generated guest programs exercise dangerous names, coercions and boundary shapes across fixed seeds, scaled to 161,000 in review.",
  },
  {
    stat: "3 browsers + CSP",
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
            A generated billing rule can read an invoice without gaining the
            power to refund it. Your app decides which operations to grant.
          </p>
          <dl className="mt-7 max-w-[52ch] divide-y divide-rule border-y border-rule text-sm">
            <div className="py-3">
              <dt className="font-semibold">Explicit access</dt>
              <dd className="mt-1 text-muted">
                The interpreter accepts a subset of TypeScript. Guest code gets
                plain data and named host functions. There’s no ambient network,
                filesystem or DOM access.
              </dd>
            </div>
            <div className="py-3">
              <dt className="font-semibold">Bounded execution</dt>
              <dd className="mt-1 text-muted">
                Fuel limits the work a guest can do. Memory and call-depth
                limits stop oversized computations.
              </dd>
            </div>
            <div className="py-3">
              <dt className="font-semibold">Checked output</dt>
              <dd className="mt-1 text-muted">
                Values cross a validated boundary. For UI, the React catalog
                checks components and props, and the DOM scope checks patches
                before applying them.
              </dd>
            </div>
          </dl>
        </div>
        <figure
          aria-label="Permissions granted to a billing rule"
          className="flex min-w-0 flex-col justify-center border-t border-rule bg-paper bg-[radial-gradient(var(--rule)_0.75px,transparent_0.85px)] bg-size-[14px_14px] p-[clamp(1rem,4vw,4rem)] lg:border-t-0 lg:border-l"
        >
          <div className="border border-ink bg-paper">
            <p className="border-b border-ink px-4 py-2 text-sm font-medium">
              Billing app
            </p>
            <div className="grid gap-5 p-4 sm:grid-cols-[1.4fr_1fr] sm:items-center sm:p-6">
              <div className="border-2 border-accent">
                <p className="border-b border-accent bg-brand px-3 py-2 text-sm font-semibold text-brand-ink">
                  <BrandText /> guest
                </p>
                <div className="px-3 py-4">
                  <span className="block text-xs text-muted">
                    Granted by the app
                  </span>
                  <code className="mt-2 block text-sm font-semibold">
                    readInvoice(id)
                  </code>
                </div>
              </div>
              <div className="border-l border-rule pl-4">
                <p className="text-xs text-muted">Kept by the app</p>
                <code className="mt-2 block text-sm">issueRefund()</code>
                <span className="mt-1 block text-sm">Payment credentials</span>
              </div>
            </div>
          </div>
          <figcaption className="mt-3 max-w-[55ch] bg-paper text-xs leading-relaxed text-muted">
            The host still checks whether this user may read the requested
            invoice. A grant exposes only what its host implementation allows.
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
              <Icon name="external" className="size-3.5" />
            </a>
            <a
              href={`${repoDocs}limitations.md#security-posture`}
              className="inline-flex items-center gap-1.5 text-muted hover:text-accent hover:underline"
            >
              Security posture
              <Icon name="external" className="size-3.5" />
            </a>
          </div>
        </div>
        <ul className="grid gap-px border-t border-rule bg-rule md:grid-cols-3">
          {checks.map(({ stat, title, description }) => (
            <li key={title} className="bg-paper px-5 py-5 sm:p-6">
              <p className="font-mono text-xs font-medium text-accent">
                {stat}
              </p>
              <h4 className="mt-1.5 text-base font-medium tracking-tight">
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
