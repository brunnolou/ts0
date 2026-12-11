import { ArrowRight } from "pixelarticons/react/ArrowRight.js"
import { BrandText } from "./brand"
import { SortDemo, AwaitDemo, DurableDemo } from "./backend-demos"
import { DashboardDemo, UiSdkDemo, DomDemo } from "./frontend-demos"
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
  "ui-sdk": UiSdkDemo,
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
      <div>
        {hosts.map((side) => (
          <section
            key={side}
            id={side.toLowerCase()}
            aria-label={side}
            className="mt-10 min-w-0 scroll-mt-0 sm:mt-16"
          >
            <h3 className="sticky top-0 z-20 border-b border-ink bg-paper pt-4 pb-3 text-3xl font-medium tracking-tight sm:text-4xl">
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
                    className="@container/example min-w-0 scroll-mt-20 border-b border-rule py-8 last:border-b-0 last:pb-0 sm:py-11"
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
                      <div>
                        <p className="max-w-[65ch] text-[15px] leading-relaxed text-muted">
                          {example.description
                            .split("`")
                            .map((part, index) =>
                              index % 2 === 0 ? (
                                <BrandText key={index}>{part}</BrandText>
                              ) : (
                                <code key={index}>{part}</code>
                              )
                            )}
                        </p>
                        {"link" in example && (
                          <a
                            href={example.link.href}
                            className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-accent underline-offset-4 hover:underline"
                          >
                            <span>
                              <BrandText>{example.link.label}</BrandText>
                            </span>
                            <ArrowRight
                              aria-hidden="true"
                              className="size-3.5"
                            />
                          </a>
                        )}
                      </div>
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
