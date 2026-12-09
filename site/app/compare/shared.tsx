import type { ReactNode } from "react"
import { BrandText } from "../brand"
import { Highlight } from "../highlight"
import { syntaxLines } from "../syntax"
import type { CodeExample, ComparisonPage, Detail, SourceLink } from "./types"

const linkClass = "text-accent underline underline-offset-2 hover:text-ink"

const shell =
  "mx-[clamp(1.2rem,4vw,5rem)] border-x border-rule px-[clamp(1rem,4vw,5rem)]"

function SourceLinks({ links }: { links: readonly SourceLink[] }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {links.map(({ label, href, version }) => (
        <a className={linkClass} href={href} key={href}>
          <BrandText>{version ? `${label} · ${version}` : label}</BrandText>
        </a>
      ))}
    </span>
  )
}

function Copy({ detail }: { detail: Detail }) {
  if (typeof detail === "string") {
    return <BrandText>{detail}</BrandText>
  }
  return (
    <>
      <BrandText>{detail.text}</BrandText>
      <span className="mt-2 block text-xs">
        <SourceLinks links={detail.sources} />
      </span>
    </>
  )
}

function Section({
  title,
  children,
  id,
}: {
  title: string
  children: ReactNode
  id?: string
}) {
  return (
    <section id={id} className="min-w-0 border-t border-rule py-9 md:py-12">
      <h2 className="mb-5 text-2xl font-medium tracking-tight md:text-3xl">
        <BrandText>{title}</BrandText>
      </h2>
      {children}
    </section>
  )
}

function ComparisonTable({
  title,
  columns,
  rows,
}: {
  title: string
  columns: readonly string[]
  rows: readonly { label: string; cells: readonly Detail[] }[]
}) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={title}
      className="min-w-0 max-w-full overflow-x-auto"
    >
      <table className="w-full min-w-xl border-separate border-spacing-0 text-left text-sm leading-relaxed [&_tr>*]:border-b [&_tr>*]:border-rule">
        <caption className="sr-only">
          <BrandText>{title}</BrandText>
        </caption>
        <thead>
          <tr className="bg-face">
            <th
              scope="col"
              className="sticky left-0 z-10 min-w-28 border-r bg-face p-3"
            >
              Criterion
            </th>
            {columns.map((column) => (
              <th key={column} scope="col" className="p-3">
                <BrandText>{column}</BrandText>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, cells }) => (
            <tr key={label} className="align-top">
              <th
                scope="row"
                className="sticky left-0 z-10 border-r bg-paper p-3 font-medium"
              >
                <BrandText>{label}</BrandText>
              </th>
              {cells.map((detail, index) => (
                <td key={columns[index]} className="min-w-45 p-3 text-muted">
                  <Copy detail={detail} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CodeBlock({ label, source, kind }: CodeExample) {
  const host = kind === "host"
  return (
    <figure className={host ? "min-w-0 bg-[#1d2027]" : "min-w-0"}>
      <figcaption className="border border-rule bg-face px-3 py-2 text-sm font-medium">
        <BrandText>{label}</BrandText>
      </figcaption>
      <pre
        tabIndex={0}
        aria-label={label}
        className={`max-w-full overflow-x-auto p-4 text-xs leading-relaxed md:text-[13px] ${host ? "host-code" : "bg-[#181a20] text-[#e2e4e9]"}`}
      >
        <code>
          <Highlight code={source} lines={syntaxLines(source, host)} />
        </code>
      </pre>
    </figure>
  )
}

function DetailList({ items }: { items: readonly Detail[] }) {
  return (
    <ul className="list-disc space-y-3 pl-5 text-sm leading-relaxed text-muted">
      {items.map((item) => (
        <li key={typeof item === "string" ? item : item.text}>
          <Copy detail={item} />
        </li>
      ))}
    </ul>
  )
}

function ComparisonLinks({ pages }: { pages: readonly ComparisonPage[] }) {
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {pages.map((page) => (
        <li key={page.slug}>
          <a
            className="block h-full border border-rule bg-face p-4 hover:border-accent"
            href={`/compare/${page.slug}/`}
          >
            <span className="font-medium">
              <BrandText>{page.title}</BrandText>
            </span>
            <span className="mt-2 block text-sm leading-relaxed text-muted">
              <BrandText>{page.hero}</BrandText>
            </span>
          </a>
        </li>
      ))}
    </ul>
  )
}

export {
  CodeBlock,
  ComparisonLinks,
  ComparisonTable,
  Copy,
  DetailList,
  Section,
  SourceLinks,
  linkClass,
  shell,
}
