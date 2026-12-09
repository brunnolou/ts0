import type { ComponentType } from "react"
import type { UseCaseId } from "./use-cases"

type SourceLink = { label: string; href: string; version?: string }
type Detail = string | { text: string; sources: readonly SourceLink[] }

type TableRow = {
  label: string
  ts0: Detail
  alternative: Detail
}

type Matrix = Record<
  | "isolation"
  | "language"
  | "react"
  | "weight"
  | "csp"
  | "ssr"
  | "state"
  | "limits",
  Detail
>

type CodeExample = {
  label: string
  source: string
  kind: "host" | "guest" | "shell"
}
type Snippet = CodeExample & { kind: "host" | "guest" }
type VerifiedSnippet = Snippet & {
  check: (source: string) => void | Promise<void>
}

type ComparisonPage = {
  slug: string
  alternative: string
  title: string
  description: string
  hero: string
  keyStats: readonly {
    id: string
    subject?: "ts0" | "alternative"
    label?: string
  }[]
  diagrams: readonly {
    title: string
    description: string
    Diagram: ComponentType
  }[]
  measurementNotes: string
  matrix: Matrix
  table: readonly TableRow[]
  code: readonly {
    title: string
    description: string
    alternative: Snippet
    ts0: VerifiedSnippet
    sharedCode?: VerifiedSnippet
    supportingCode?: readonly Snippet[]
  }[]
  pick: { ts0: readonly Detail[]; alternative: readonly Detail[] }
  howTo: {
    description: string
    install: string
    snippets: readonly VerifiedSnippet[]
  }
  useCases: {
    ts0: readonly { id: UseCaseId; description: string }[]
    alternative: { title: string; description: string }
  }
  faq: readonly { question: string; answer: string }[]
  sources: readonly SourceLink[]
}

export type {
  CodeExample,
  ComparisonPage,
  Detail,
  Matrix,
  SourceLink,
  VerifiedSnippet,
}
