import { BrandText } from "../brand"
import { Footer, Header } from "../chrome"
import { MetricChart } from "./metric-chart"
import { metricValue } from "./metric-format"
import { comparisons } from "./registry"
import { findMetric, loadResults, type Results } from "./results"
import {
  CodeBlock,
  ComparisonLinks,
  ComparisonTable,
  DetailList,
  Section,
  SourceLinks,
  linkClass,
  shell,
} from "./shared"
import type { ComparisonPage, SourceLink } from "./types"
import { useCaseCatalog } from "./use-cases"

type KeyStatSpec = ComparisonPage["keyStats"][number]

const isTs0Source = ({ href }: SourceLink) =>
  href.startsWith("/") || href.startsWith("https://github.com/brunnolou/ts0/")

function KeyStat({
  page,
  results,
  stat: { id, subject, label },
}: {
  page: ComparisonPage
  results: Results
  stat: KeyStatSpec
}) {
  const metric = findMetric(results, id)
  const primarySubject = subject ?? "ts0"
  const values = metric.values.filter(
    (value) =>
      value.subject === primarySubject &&
      (label === undefined || label === value.label)
  )
  if (values.length !== 1) {
    throw new Error(
      `Select exactly one value for ${page.slug}/${id}/${primarySubject}.`
    )
  }
  const value = values[0]
  if (subject === undefined) {
    return (
      <MetricChart
        compact
        metric={{
          ...metric,
          values: [
            value,
            ...metric.values.filter(({ subject }) => subject === "alternative"),
          ],
        }}
      />
    )
  }
  return (
    <dl className="min-w-0 border border-rule bg-face p-4 md:p-5">
      <dt className="text-xs leading-relaxed text-muted">
        <BrandText>{metric.label}</BrandText> ·{" "}
        <BrandText>{value.label}</BrandText>
      </dt>
      <dd className="mt-2 text-xl font-medium tracking-tight tabular-nums md:text-3xl">
        {metricValue(value.value, metric.unit)}
      </dd>
    </dl>
  )
}

function Stats({ page, results }: { page: ComparisonPage; results: Results }) {
  const stats = [
    ...page.keyStats.filter(({ subject }) => subject !== "alternative"),
    ...page.keyStats.filter(({ subject }) => subject === "alternative"),
  ]
  return (
    <div className="mt-8 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
      {stats.map((stat) => (
        <KeyStat
          key={JSON.stringify([stat.id, stat.subject, stat.label])}
          page={page}
          results={results}
          stat={stat}
        />
      ))}
    </div>
  )
}

function Measurements({
  page,
  results,
}: {
  page: ComparisonPage
  results: Results
}) {
  return (
    <Section title="Measured results" id="measurements">
      <p className="mb-6 max-w-[70ch] text-sm leading-relaxed text-muted">
        <BrandText>{page.measurementNotes}</BrandText>
      </p>
      <div className="grid gap-x-8 md:grid-cols-2">
        {results.metrics.map((metric) => (
          <MetricChart key={metric.id} metric={metric} />
        ))}
      </div>
      {results.probes?.length ? (
        <ComparisonTable
          title="Qualitative probes"
          columns={["ts0", page.alternative]}
          rows={results.probes.map(({ label, ts0, alternative }) => ({
            label,
            cells: [ts0, alternative],
          }))}
        />
      ) : null}
      <p className="mt-5 max-w-[80ch] text-xs leading-relaxed text-muted">
        Measured <BrandText>{results.measuredAt}</BrandText> on{" "}
        <BrandText>{Object.values(results.environment).join(" · ")}</BrandText>.{" "}
        <BrandText>
          {Object.entries(results.versions)
            .map(([name, version]) => `${name} ${version}`)
            .join(" · ")}
        </BrandText>
        . Sampled values are medians.{" "}
        <a
          className={linkClass}
          href={`https://github.com/brunnolou/ts0/tree/main/spikes/${page.slug}`}
        >
          Read the methodology and reproduce the spike
        </a>
        .
      </p>
    </Section>
  )
}

function FAQ({ entries }: { entries: ComparisonPage["faq"] }) {
  const schema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: entries.map(({ question, answer }) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer },
    })),
  }
  return (
    <Section title="Frequently asked questions">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(schema).replaceAll("<", "\\u003c"),
        }}
      />
      <dl className="max-w-[72ch] space-y-5">
        {entries.map(({ question, answer }) => (
          <div key={question}>
            <dt className="font-medium">
              <BrandText>{question}</BrandText>
            </dt>
            <dd className="mt-1 text-sm leading-relaxed text-muted">
              <BrandText>{answer}</BrandText>
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  )
}

function Comparison({
  page,
  results,
}: {
  page: ComparisonPage
  results: Results
}) {
  const others = comparisons.filter(({ slug }) => slug !== page.slug)

  return (
    <>
      <Header />
      <main className={shell}>
        <header className="py-10 md:py-16">
          <a href="/compare/" className={linkClass}>
            All comparisons
          </a>
          <h1 className="mt-5 text-[clamp(2.5rem,6.5vw,6rem)] font-medium leading-none tracking-[-.045em]">
            <BrandText>{page.title}</BrandText>
          </h1>
          <p className="mt-5 max-w-[65ch] text-lg leading-relaxed text-muted md:text-xl">
            <BrandText>{page.hero}</BrandText>
          </p>
          <Stats page={page} results={results} />
        </header>

        <Section title="How each one runs">
          <div className="grid gap-4 md:grid-cols-2">
            {page.diagrams.map(({ title, description, Diagram }) => (
              <figure
                key={title}
                className="min-w-0 border border-rule bg-face p-4"
              >
                <figcaption className="mb-4">
                  <h3 className="font-medium">
                    <BrandText>{title}</BrandText>
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted">
                    <BrandText>{description}</BrandText>
                  </p>
                </figcaption>
                <Diagram />
              </figure>
            ))}
          </div>
        </Section>

        <Measurements page={page} results={results} />

        <Section title="Feature comparison">
          <ComparisonTable
            title={`ts0 and ${page.alternative}`}
            columns={["ts0", page.alternative]}
            rows={page.table.map(({ label, ts0, alternative }) => ({
              label,
              cells: [ts0, alternative],
            }))}
          />
        </Section>

        <Section title="Side-by-side code">
          <div className="space-y-8">
            {page.code.map(
              ({
                title,
                description,
                ts0,
                alternative,
                sharedCode,
                supportingCode,
              }) => (
                <article className="min-w-0" key={title}>
                  <h3 className="font-medium">
                    <BrandText>{title}</BrandText>
                  </h3>
                  <p className="mt-1 mb-4 max-w-[75ch] text-sm leading-relaxed text-muted">
                    <BrandText>{description}</BrandText>
                  </p>
                  {sharedCode && (
                    <div className="mb-3">
                      <CodeBlock {...sharedCode} />
                    </div>
                  )}
                  <div className="grid gap-3 md:grid-cols-2">
                    <CodeBlock {...ts0} />
                    <CodeBlock {...alternative} />
                  </div>
                  {supportingCode?.map((snippet) => (
                    <details key={snippet.label} className="mt-3 min-w-0">
                      <summary className="cursor-pointer py-2 text-sm font-medium text-accent">
                        <BrandText>{snippet.label}</BrandText>
                      </summary>
                      <CodeBlock {...snippet} />
                    </details>
                  ))}
                </article>
              )
            )}
          </div>
        </Section>

        <Section title="When to pick each">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="border-t border-brand pt-4">
              <h3 className="mb-3 font-medium">
                Pick <BrandText />
              </h3>
              <DetailList items={page.pick.ts0} />
            </div>
            <div className="border-t border-rule pt-4">
              <h3 className="mb-3 font-medium">
                <BrandText>{`Pick ${page.alternative}`}</BrandText>
              </h3>
              <DetailList items={page.pick.alternative} />
            </div>
          </div>
        </Section>

        <Section title="How to use ts0" id="how-to-use">
          <p className="mb-5 max-w-[75ch] text-sm leading-relaxed text-muted">
            <BrandText>{page.howTo.description}</BrandText>
          </p>
          <div className="grid gap-3">
            <CodeBlock
              label="Install"
              source={page.howTo.install}
              kind="shell"
            />
            {page.howTo.snippets.map((snippet) => (
              <CodeBlock key={snippet.label} {...snippet} />
            ))}
          </div>
        </Section>

        <Section title="Use cases">
          <ul className="grid gap-4 md:grid-cols-2">
            {page.useCases.ts0.map(({ id, description }) => {
              const { title, example } = useCaseCatalog[id]
              return (
                <li
                  className="border-t border-rule pt-3"
                  data-use-case={id}
                  key={id}
                >
                  <h3 className="font-medium">
                    <BrandText>{title}</BrandText>
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted">
                    <BrandText>{description}</BrandText>
                  </p>
                  {example && (
                    <a
                      href={example.href}
                      className={`${linkClass} mt-2 inline-block text-xs`}
                    >
                      <BrandText>{`Example: ${example.label}`}</BrandText>
                    </a>
                  )}
                </li>
              )
            })}
            <li className="border-t border-rule pt-3">
              <p className="mb-1 text-xs font-medium text-accent">
                <BrandText>{`Better with ${page.alternative}`}</BrandText>
              </p>
              <h3 className="font-medium">
                <BrandText>{page.useCases.alternative.title}</BrandText>
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                <BrandText>{page.useCases.alternative.description}</BrandText>
              </p>
            </li>
          </ul>
        </Section>

        <FAQ entries={page.faq} />

        <Section title="Sources">
          <SourceLinks
            links={[
              ...page.sources.filter(isTs0Source),
              ...page.sources.filter((source) => !isTs0Source(source)),
            ]}
          />
        </Section>

        {others.length > 0 ? (
          <Section title="Other comparisons">
            <ComparisonLinks pages={others} />
          </Section>
        ) : (
          <Section title="Compare approaches">
            <a href="/compare/" className={linkClass}>
              See all comparisons
            </a>
          </Section>
        )}
      </main>
      <Footer />
    </>
  )
}

async function buildComparison(page: ComparisonPage) {
  const results = loadResults(page.slug)
  for (const snippet of [
    ...page.code.flatMap(({ ts0, sharedCode }) =>
      sharedCode ? [sharedCode, ts0] : [ts0]
    ),
    ...page.howTo.snippets,
  ]) {
    await snippet.check(snippet.source)
  }
  return <Comparison page={page} results={results} />
}

export { buildComparison, KeyStat }
