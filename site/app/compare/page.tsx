import type { Metadata } from "next"
import { ArrowRight } from "pixelarticons/react/ArrowRight.js"
import { BrandText } from "../brand"
import { Footer, Header } from "../chrome"
import { KeyStat } from "./comparison"
import { comparisons } from "./registry"
import { loadResults } from "./results"
import { Copy, Section, linkClass, shell } from "./shared"
import type { Detail, Matrix } from "./types"
import { socialImage } from "../social-image"

const alternatives = new Intl.ListFormat("en", {
  style: "long",
  type: "conjunction",
}).format(comparisons.map((page) => page.alternative))
const title = "Compare ts0"
const description = `Compare ts0 with ${alternatives}. Each comparison measures the same workload on both sides.`

const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/compare/" },
  openGraph: { title, description, url: "/compare/", images: [socialImage] },
}

const decisions = [
  {
    need: "AI-generated React UI with filters, logic, streaming & direct editing",
    fit: "ts0",
    why: "Runs a TSX subset directly into your React catalog under strict CSP, with source spans for 0 ms literal edits.",
  },
  {
    need: "Strict declarative UI with zero guest logic (pure JSON payloads)",
    fit: "json-render / A2UI",
    why: "Smaller conceptual surface when your views never need custom sorting, formulas, or local reducers.",
  },
  {
    need: "Existing npm libraries, full JS syntax, or a WASM memory wall",
    fit: "QuickJS-WASM",
    why: "Full ES interpreter in WASM linear memory; trades larger bundle, 'wasm-unsafe-eval', and a separate TS/React bridge.",
  },
  {
    need: "Untrusted full web apps, arbitrary DOM/CSS, or browser-process isolation",
    fit: "Sandboxed iframe",
    why: "True browser origin boundary; trades per-widget startup weight and postMessage serialization.",
  },
]

const matrix: { key: keyof Matrix; label: string; ts0: string }[] = [
  {
    key: "isolation",
    label: "Isolation",
    ts0: "In-process interpreter. Host functions are explicit imports.",
  },
  {
    key: "language",
    label: "Language",
    ts0: "TypeScript and TSX subset, with source-span diagnostics.",
  },
  {
    key: "react",
    label: "React integration",
    ts0: "Validated TSX trees map to the host catalog. Sections can stream.",
  },
  {
    key: "weight",
    label: "Browser weight",
    ts0: "JS interpreter and optional React adapter. See each measured workload.",
  },
  { key: "csp", label: "CSP", ts0: "Works with script-src 'self'." },
  {
    key: "ssr",
    label: "SSR and Edge",
    ts0: "Runs in browsers, Node and Edge runtimes. Trees can render on the server.",
  },
  {
    key: "state",
    label: "Logic and state",
    ts0: "Guest functions and reducers process data passed by the host.",
  },
  {
    key: "limits",
    label: "Determinism and limits",
    ts0: "Deterministic for fixed inputs and capabilities. Fuel, memory and stack limits.",
  },
]

function CriterionTable({
  id,
  label,
  rows,
}: {
  id: string
  label: string
  rows: readonly { name: string; detail: Detail }[]
}) {
  return (
    <div className="min-w-0">
      <h3 id={id} className="mb-2 text-lg font-medium">
        {label}
      </h3>
      <table
        aria-labelledby={id}
        className="w-full border-separate border-spacing-0 text-left text-sm leading-relaxed [&_tr>*]:border-t [&_tr>*]:border-rule"
      >
        <tbody>
          {rows.map(({ name, detail }) => (
            <tr key={name} className="align-top">
              <th scope="row" className="w-28 py-3 pr-4 font-medium md:w-40">
                <BrandText>{name}</BrandText>
              </th>
              <td className="py-3 text-muted">
                <Copy detail={detail} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DecisionTable() {
  return (
    <table
      role="table"
      aria-label="Pick the right tool in 60 seconds"
      className="w-full border border-rule text-left text-sm leading-relaxed wrap-anywhere max-sm:block sm:table-fixed"
    >
      <thead role="rowgroup" className="bg-face max-sm:sr-only">
        <tr role="row">
          <th
            role="columnheader"
            scope="col"
            className="w-[36%] p-3 font-medium"
          >
            If your app needs…
          </th>
          <th
            role="columnheader"
            scope="col"
            className="w-[22%] p-3 font-medium"
          >
            Best fit
          </th>
          <th role="columnheader" scope="col" className="p-3 font-medium">
            Why
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup" className="max-sm:block">
        {decisions.map(({ need, fit, why }) => (
          <tr
            role="row"
            className="align-top max-sm:grid max-sm:gap-1 max-sm:border-t max-sm:border-rule max-sm:p-4 max-sm:first:border-t-0 sm:[&>*]:border-t sm:[&>*]:border-rule sm:[&>*]:p-3"
            key={fit}
          >
            <th role="rowheader" scope="row" className="font-medium">
              {need}
            </th>
            <td role="cell" className="font-semibold max-sm:text-accent">
              <BrandText>{fit}</BrandText>
            </td>
            <td role="cell" className="text-muted">
              {why}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export { metadata }

export default function CompareHub() {
  return (
    <>
      <Header />
      <main className={shell}>
        <header className="py-10 md:py-16">
          <h1 className="max-w-[16ch] text-[clamp(2.5rem,6.5vw,6rem)] font-medium leading-none tracking-[-.045em]">
            Compare <BrandText />
          </h1>
          <p className="mt-6 max-w-[65ch] text-lg leading-relaxed text-muted">
            <BrandText>{`How ts0 compares with ${alternatives}, measured on the same workload on both sides.`}</BrandText>
          </p>
        </header>
        <Section title="Pick the right tool in 60 seconds">
          <p className="mb-6 max-w-[65ch] text-sm leading-relaxed text-muted">
            Benchmarks only matter after you know your use case fits the model.
            Start with the trade-off below, then inspect the measured numbers
            for each alternative.
          </p>
          <DecisionTable />
          <p className="mt-5 text-sm leading-relaxed text-muted">
            Want the exact syntax and built-in boundaries?{" "}
            <a className={linkClass} href="/subset/">
              Read the <BrandText /> subset at a glance{" "}
              <ArrowRight
                aria-hidden="true"
                className="inline-block size-3.5 align-text-bottom"
              />
            </a>
          </p>
        </Section>
        <Section title="Comparisons">
          <ul className="grid gap-x-6 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
            {comparisons.map((page) => (
              <li
                className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-3"
                key={page.slug}
              >
                <a
                  className={`${linkClass} self-start text-lg font-medium`}
                  href={`/compare/${page.slug}/`}
                >
                  <BrandText>{page.title}</BrandText>
                </a>
                <p className="text-sm leading-relaxed text-muted">
                  <BrandText>{page.description}</BrandText>
                </p>
                <KeyStat
                  page={page}
                  results={loadResults(page.slug)}
                  stat={page.keyStats[0]}
                />
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Compare the trade-offs">
          <p className="mb-8 max-w-[65ch] text-sm leading-relaxed text-muted">
            <BrandText>{`Each criterion lists ts0 first, then ${alternatives}. The measured numbers are on each comparison page.`}</BrandText>
          </p>
          <div className="grid gap-x-10 gap-y-10 lg:grid-cols-2">
            {matrix.map(({ key, label, ts0 }) => (
              <CriterionTable
                key={key}
                id={`criterion-${key}`}
                label={label}
                rows={[
                  { name: "ts0", detail: ts0 },
                  ...comparisons.map((page) => ({
                    name: page.alternative,
                    detail: page.matrix[key],
                  })),
                ]}
              />
            ))}
          </div>
        </Section>
      </main>
      <Footer />
    </>
  )
}
