import type { Metadata } from "next"
import { BrandText } from "../brand"
import { Footer, Header } from "../chrome"
import { KeyStat } from "./comparison"
import { comparisons } from "./registry"
import { loadResults } from "./results"
import { Copy, Section, linkClass, shell } from "./shared"
import type { Detail, Matrix } from "./types"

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
  openGraph: { title, description, url: "/compare/" },
}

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
