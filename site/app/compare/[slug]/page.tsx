import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { buildComparison } from "../comparison"
import { comparisons } from "../registry"

type Props = { params: Promise<{ slug: string }> }

function generateStaticParams() {
  return comparisons.map(({ slug }) => ({ slug }))
}

function getPage(slug: string) {
  return comparisons.find((page) => page.slug === slug) ?? notFound()
}

async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, title, description } = getPage((await params).slug)
  const canonical = `/compare/${slug}/`
  return {
    title: { absolute: title },
    description,
    alternates: { canonical },
    openGraph: { type: "article", title, description, url: canonical },
  }
}

export { generateMetadata, generateStaticParams }
export const dynamicParams = false

export default async function ComparePage({ params }: Props) {
  return buildComparison(getPage((await params).slug))
}
