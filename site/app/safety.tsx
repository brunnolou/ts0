import { BrandText } from "./brand"

const blocked = [
  ["eval / Function / globalThis", "No ambient globals"],
  ["__proto__ / constructor", "Rejected at boundary"],
  ["while (true)", "Cut by fuel budget"],
  ["fetch / url(...) / <script>", "No network or raw URLs"],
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
            Guest code runs with zero ambient authority. A generated billing
            rule can read an invoice without gaining the power to refund it —
            and a generated UI cannot reach <code>window</code>,{" "}
            <code>fetch</code>, or external URLs.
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
          <figcaption>
            <p className="mt-3 max-w-[55ch] bg-paper text-xs leading-relaxed text-muted">
              The host still checks whether this user may read the requested
              invoice. A grant exposes only what its host implementation allows.
            </p>
            <div className="mt-5 border border-rule bg-face p-4 text-xs leading-relaxed text-muted">
              <h3 className="font-semibold text-ink">
                Security posture (in-process, pre-audit)
              </h3>
              <p className="mt-1">
                <BrandText /> runs in the host JavaScript realm — there is no
                OS, iframe, or WASM memory wall behind it. Isolation depends on
                the interpreter, boundary, and the capabilities your host
                grants. No external security audit has been completed yet; read
                our{" "}
                <a
                  href="https://github.com/brunnolou/ts0/blob/main/docs/security-review.md"
                  className="text-accent underline underline-offset-2"
                >
                  agent-run security review
                </a>{" "}
                and{" "}
                <a
                  href="https://github.com/brunnolou/ts0/blob/main/docs/limitations.md#security-posture"
                  className="text-accent underline underline-offset-2"
                >
                  limitations
                </a>{" "}
                before running hostile untrusted code.
              </p>
            </div>
          </figcaption>
        </figure>
      </div>
    </section>
  )
}
export { Safety }
