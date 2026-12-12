import type { Arg } from "@ts0/core"
import { createTs0ViewTools } from "@ts0/ai/react"
import type { ViewDocument } from "@ts0/ai/react"
import { mockPr } from "../data/mock-pr.ts"
import {
  compilePrView,
  describeCatalogForModel,
  PR_CORE_LIMITS,
  prCatalog,
} from "./catalog.ts"
import { READS_MODULE_NAME } from "./reads-module.ts"
import type { PullRequest, SummaryEntry } from "./types.ts"

type PrViewData = {
  readonly pr: PullRequest
  readonly summaries: Readonly<Record<string, SummaryEntry>>
}

type PrViewToolsOptions = {
  /** The live view. Omit it on the server, where tools are schema-only. */
  readonly document?: ViewDocument
  /** The data each candidate view is measured with. */
  readonly data?: PrViewData
}

const componentNotes = [
  `Import createSummarizer from ${JSON.stringify(READS_MODULE_NAME)} to show AI summaries. Never render SummaryRequest yourself.`,
  "Prefer Card, Badge, Tabs, Collapsible, Alert, DiffView, Icon, Ts0Logo, Button and Table over plain div elements.",
]

/**
 * The view tools for the PR page. The server passes no document and gets
 * schema-only tools for the model; the browser passes its live document and
 * runs `execute`. Both compile every candidate the same way.
 */
function createPrViewTools(options: PrViewToolsOptions = {}) {
  return createTs0ViewTools({
    catalog: prCatalog,
    data: (options.data ?? { pr: mockPr, summaries: {} }) as Arg,
    limits: PR_CORE_LIMITS,
    document: options.document,
    componentNotes,
    compileView: ({ source, modules }) => compilePrView(source, { modules }),
  })
}

const dataShape = `type Data = {
  pr: PullRequest
  summaries: Record<string, SummaryEntry> // pass to createSummarizer; keys are host-managed
}

type PullRequest = {
  number: number // ${mockPr.number}
  repo: string // ${JSON.stringify(mockPr.repo)}
  title: string // ${JSON.stringify(mockPr.title)}
  state: "open" | "merged" | "closed"
  author: string
  baseBranch: string
  headBranch: string
  createdAt: string // ISO 8601, such as ${JSON.stringify(mockPr.createdAt)}
  updatedAt: string
  description: string // ${JSON.stringify(mockPr.description)}
  labels: { name: string; color: string }[] // color is hex without "#"
  reviewers: { handle: string; status: "approved" | "changes_requested" | "pending" }[]
  additions: number
  deletions: number
  changedFiles: number
  commits: { sha: string; message: string; author: string; date: string }[]
  checks: { name: string; status: "passed" | "failed" | "running"; duration: string; details: string }[]
  comments: { id: string; author: string; role: string; timestamp: string; body: string; filePath?: string; line?: number }[]
  files: PrFile[]
}

type PrFile = {
  path: string
  status: "added" | "modified" | "deleted"
  additions: number
  deletions: number
  category: "ui" | "logic" | "tests" | "noise"
  language: string // pass it to DiffView
  patch: string // unified diff; pass it to DiffView, never parse it
}

type SummaryEntry =
  | { status: "ready"; data: { summary: string; bullets: string[]; cached: boolean; creditsCharged: number; focus: string; cacheKey: string } }
  | { status: "error"; code: "CREDIT_LIMIT" | "VIEW_CALL_LIMIT" | "REQUEST_FAILED"; message: string }`

function fileListing(): string {
  return mockPr.files
    .map(
      ({ path, category, status, additions, deletions }) =>
        `- ${path} (${category}, ${status}, +${additions} -${deletions})`
    )
    .join("\n")
}

const summaries = `Summaries are host reads that never block the rest of the page:

\`\`\`tsx
import { createSummarizer } from "${READS_MODULE_NAME}"

export function View(data) {
  const Summarize = createSummarizer(data.summaries)
  return (
    <Summarize
      id="billing-risk"
      focus="billing risk and schema permissions"
      files={["src/server/billing.ts", "supabase/migrations/20261201_credit_limits.sql"]}
    >
      {(summary) => (
        <Card>
          <CardHeader><CardTitle>{summary.summary}</CardTitle></CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-1">
              {summary.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}
            </ul>
          </CardContent>
        </Card>
      )}
    </Summarize>
  )
}
\`\`\`

- Give each Summarize a stable, unique id and a short focus. files lists PR file paths; input is optional extra text.
- It shows a skeleton until the summary arrives; pass fallback={...} to replace it, and error={(entry) => ...} to replace the warning Alert.
- Each summary costs a credit and a view may request only a few. Request one to three summaries, never one per file.
- Never use fetch, await or promises. The host loads the summary and renders the view again with it in data.summaries.`

const interactive = `An interactive view keeps its state in the guest, without calling the host:

\`\`\`tsx
export function initialState(data) {
  return { tab: "files", open: [] }
}

export function reducer(state, action) {
  switch (action.type) {
    case "setTab":
      return { ...state, tab: action.value }
    case "toggleFile":
      return state.open.includes(action.payload.path)
        ? { ...state, open: state.open.filter((path) => path !== action.payload.path) }
        : { ...state, open: [...state.open, action.payload.path] }
    default:
      return state
  }
}

export function View(data, state) {
  return (
    <Tabs value={state.tab} onValueChange={{ type: "setTab" }}>
      <TabsList variant="line">
        <TabsTrigger value="files">Files</TabsTrigger>
        <TabsTrigger value="checks">Checks</TabsTrigger>
      </TabsList>
      <TabsContent value="files"><FileList data={data} state={state} /></TabsContent>
      <TabsContent value="checks"><Checks data={data} /></TabsContent>
    </Tabs>
  )
}
\`\`\`

- Bind a control with { type, payload? }. The control adds value, such as the new tab or open state, and the reducer receives { type, payload?, value? }.
- A Button with onCommand={{ type: "copyText", payload: { text } }} copies text. onCommand={{ type: "requestSummary", payload: { id, focus, files } }} refreshes a summary.
- Only when no listed component fits, define an accessible primitive in the file:

\`\`\`tsx
import { createParts, definePrimitive } from "@ts0/ui-sdk/guest"

export const primitive = () =>
  definePrimitive({
    name: "status",
    state: () => ({}),
    api: () => ({}),
    slots: (slot) => ({
      root: slot({ attrs: () => ({ role: "status" }) }),
    }),
  })

export function View(data) {
  const Status = createParts(primitive, { root: "span" })
  return <Status.Root className="text-gh-success-fg">Ready to merge</Status.Root>
}
\`\`\``

const streaming = `Your file streams to the user while you write it. The preview updates each
time a top-level declaration is complete, so order the file like this:
1. If the view has state, write export function initialState(data) and
   export function reducer(state, action) first.
2. Then write export function View(data, state). Lay out the pull request
   content with named components, like <PrHeader />, <Summary /> and <FileList />.
3. Then write any wrapper you use in several places, like a Section.
4. Then write each component as its own top-level function, in page order.
   Split a large component into smaller named ones.
Declare every plain helper function and constant before the code that calls
it. Export each function where you declare it, never in an export { … } at
the end.`

const guestRules = `- View is a pure function of its arguments. There is no await, fetch, Date,
  Math.random, window, document or other global, and no React hooks.
- Uppercase JSX tags can be your own functions in this file. Build them from
  the listed components. A function with a listed component's name replaces
  that component in this file.
- Use local const and let, if/else, switch, for…of, break, continue and
  return. Never while, do-while, for (;;) or for-in. Write i = i + 1, never
  i++ or +=.
- Build new arrays and objects; never assign to a property. Use toSorted
  and toReversed, never sort or reverse. No forEach.
- No classes, try/catch, throw, regex literals, async, generators or
  bitwise operators. Return error values instead.
- No toFixed, toLocaleString or Intl. Round with Math.round(x * 10) / 10.
- Strings have trim, slice, split, startsWith, endsWith, includes, indexOf,
  padStart, toLowerCase and toUpperCase. Arrays have map, filter, find, some,
  every, reduce, slice, concat, join, flat, includes, toSorted, toReversed.
- Declare a binding before a closure that reads it. Captured bindings are
  read-only.
- Keep a return value on the return line. Start a line with ; when it opens
  with a parenthesis, bracket or template.
- Keep JSX shallow and aggregate rows in one pass. The view runs under a fuel
  and memory budget.`

const design = `Design rules:
- The page is GitHub Dark (Primer). Prefer the design-system components:
  Card, Badge, Tabs, Collapsible, Alert, DiffView, Icon, Ts0Logo, Button and
  Table. Use plain HTML tags only for layout and text.
- Style with Tailwind classes. Use the gh-* tokens, such as bg-gh-subtle,
  border-gh-border, text-gh-fg-muted, text-gh-success-fg and
  text-gh-danger-fg, and the theme colors bg-card, text-muted-foreground
  and border-border. An element may use up to 64 classes. Bracket values
  take only hex colors or numbers with units, such as w-[320px].
- Badge variants map PR states: success for approved or passed, destructive
  for failed or changes requested, attention for pending or running, done
  for merged, accent for info.
- Show a diff with <DiffView path={file.path} patch={file.patch}
  language={file.language} maxLines={40} />. Group files by category:
  noise files, such as lock files, belong collapsed at the end.`

const selection = `When the user selects an element, their message includes its source location
and snippet. Change that element, or the component it belongs to, and leave
the rest of the file as it is.`

/** The system prompt for the model that edits the live PR view. */
function buildSystemPrompt(): string {
  const { instructions } = createPrViewTools()
  return [
    `You edit a live GitHub Dark review page for pull request #${mockPr.number} in ${mockPr.repo}. The editable pull request content is one TSX view that ts0 runs in the browser. The host renders the repository header, search and repository navigation separately. Do not recreate them. You change the content only with the view tools: read_view, edit_element, edit_view, write_view and list_components. Every change must compile, and the user sees it stream in.`,
    `## Tools\n\n${instructions}`,
    `## Data\n\nView receives one argument, data:\n\n\`\`\`ts\n${dataShape}\n\`\`\`\n\nThe ${mockPr.files.length} files in this pull request:\n\n${fileListing()}`,
    `## AI summaries\n\n${summaries}`,
    `## Interactive views\n\n${interactive}`,
    `## Streaming order\n\n${streaming}`,
    `## Guest rules\n\n${guestRules}`,
    `## Components\n\nImport nothing for these; use them as JSX tags.\n\n${describeCatalogForModel()}\n\n${design}`,
    `## Selections\n\n${selection}`,
  ].join("\n\n")
}

export { buildSystemPrompt, createPrViewTools }
export type { PrViewData, PrViewToolsOptions }
