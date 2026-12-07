import { BrandText } from "./brand"
import { SortDemo, AwaitDemo, DurableDemo } from "./backend-demos"
import { DashboardDemo, PickerDemo, DomDemo } from "./frontend-demos"
import { HybridEditDemo } from "./hybrid-edit-demo"
import { ViewStreamDemo } from "./view-stream-demo"
import type { LabExample } from "./examples"

const scenes = {
  sort: SortDemo,
  await: AwaitDemo,
  durable: DurableDemo,
  react: DashboardDemo,
  view: ViewStreamDemo,
  "hybrid-edit": HybridEditDemo,
  picker: PickerDemo,
  dom: DomDemo,
}
const hosts = ["Frontend", "Backend"] as const

function Lab({ examples }: { examples: LabExample[] }) {
  return (
    <>
      <nav
        aria-label="Example index"
        className="grid border-y border-rule sm:grid-cols-2 sm:divide-x sm:divide-rule"
      >
        {hosts.map((side) => (
          <div
            key={side}
            className="py-4 first:border-b first:border-rule sm:first:border-b-0 sm:last:pl-6"
          >
            <a
              className="font-semibold hover:text-accent"
              href={`#${side.toLowerCase()}`}
            >
              {side}
            </a>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
              {examples
                .filter((e) => e.side === side)
                .map((e) => (
                  <li key={e.id}>
                    <a
                      href={`#${e.id}`}
                      className="text-sm text-muted underline decoration-rule underline-offset-4 hover:text-accent"
                    >
                      <BrandText>{e.title}</BrandText>
                    </a>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="grid xl:grid-cols-2 xl:items-start xl:gap-x-12">
        {hosts.map((side) => (
          <section
            key={side}
            id={side.toLowerCase()}
            aria-label={side}
            className="mt-14 min-w-0 scroll-mt-6 sm:mt-20"
          >
            <h3 className="border-b border-ink pb-3 text-3xl font-medium tracking-tight sm:text-4xl">
              {side}
            </h3>
            {examples
              .filter((example) => example.side === side)
              .map((example) => {
                const Scene = scenes[example.id]
                return (
                  <article
                    key={example.id}
                    id={example.id}
                    aria-labelledby={`title-${example.id}`}
                    className="@container/example min-w-0 scroll-mt-5 border-b border-rule py-8 last:border-b-0 last:pb-0 sm:py-11"
                  >
                    <div className="mb-5 grid items-end gap-3 @min-[42rem]/example:grid-cols-[1fr_1.1fr] @min-[42rem]/example:gap-8">
                      <div>
                        <code className="text-xs text-accent">
                          {example.api}
                        </code>
                        <h4
                          id={`title-${example.id}`}
                          className="mt-1 text-[clamp(1.6rem,2.4vw,2.5rem)] font-medium leading-tight tracking-tight"
                        >
                          <BrandText>{example.title}</BrandText>
                        </h4>
                      </div>
                      <p className="max-w-[65ch] text-[15px] leading-relaxed text-muted">
                        {example.id === "hybrid-edit" ? (
                          <>
                            Once an AI generates a view, users shouldn’t need a
                            4-second prompt just to fix a title or adjust a
                            threshold. <BrandText /> tracks each rendered
                            element’s source span (<code>view.sourceOf</code>)
                            and rewrites literal text or props in place (
                            <code>replaceLiteral</code>) with zero LLM
                            round-trip.
                          </>
                        ) : (
                          <BrandText>{example.description}</BrandText>
                        )}
                      </p>
                    </div>
                    <div className="min-w-0 border border-rule">
                      <Scene example={example} />
                    </div>
                  </article>
                )
              })}
          </section>
        ))}
      </div>
    </>
  )
}
export { Lab }
