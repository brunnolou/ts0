import { BrandText } from "./brand"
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
    </section>
  )
}
export { Safety }
