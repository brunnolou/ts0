// @vitest-environment jsdom
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import type { Data } from "@ts0/core"
import { createSnapshotStream, renderTree, streamTsxView } from "@ts0/react"
import type {
  Action,
  Command,
  ValidatedElementNode,
  ValidatedTreeNode,
  ViewStreamEvent,
} from "@ts0/react"
import { createElement } from "react"
import type { ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { mockPr } from "../src/data/mock-pr.ts"
import {
  compilePrView,
  describeCatalogForModel,
  PR_CORE_LIMITS,
  PR_TREE_LIMITS,
  prCatalog,
  prComponents,
} from "../src/runtime/catalog.ts"
import {
  collectTreeClasses,
  createGuestTailwind,
} from "../src/runtime/guest-tailwind.ts"
import { buildSystemPrompt, createPrViewTools } from "../src/runtime/prompt.ts"
import {
  READS_MODULE_NAME,
  readsModuleSource,
} from "../src/runtime/reads-module.ts"
import { createSummarizeBoundary } from "../src/runtime/summarize-boundary.ts"
import { summaryKey } from "../src/runtime/summary-key.ts"
import type { SummaryEntry } from "../src/runtime/types.ts"
import { createPrViewStore } from "../src/runtime/view-store.ts"

const reviewView = `import { createSummarizer } from "reads"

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
    <main className="mx-auto flex max-w-5xl flex-col gap-4 p-6">
      <Header pr={data.pr} />
      <Summary data={data} />
      <Tabs value={state.tab} onValueChange={{ type: "setTab" }}>
        <TabsList variant="line">
          <TabsTrigger value="files">Files</TabsTrigger>
          <TabsTrigger value="checks">Checks</TabsTrigger>
        </TabsList>
        <TabsContent value="files">
          <FileList files={data.pr.files} open={state.open} />
        </TabsContent>
        <TabsContent value="checks">
          <Checks checks={data.pr.checks} />
        </TabsContent>
      </Tabs>
    </main>
  )
}

export function Header({ pr }) {
  return (
    <header className="flex items-center gap-2 border-b border-gh-border pb-3">
      <Ts0Logo size={20} />
      <Badge variant="success">
        <Icon name="git-pull-request" size={12} />
        Open
      </Badge>
      <h1 className="text-xl font-semibold">
        {pr.title} <span className="text-gh-fg-muted">#{pr.number}</span>
      </h1>
      <Button variant="outline" size="sm" onCommand={{ type: "copyText", payload: { text: pr.headBranch } }}>
        <Icon name="copy" />
        Copy branch
      </Button>
    </header>
  )
}

export function Summary({ data }) {
  const Summarize = createSummarizer(data.summaries)
  return (
    <Summarize
      id="billing-risk"
      focus="billing risk"
      files={["src/server/billing.ts"]}
      render={(summary) => (
        <Card>
          <CardHeader>
            <CardTitle>{summary.summary}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul>{summary.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}</ul>
          </CardContent>
        </Card>
      )}
    />
  )
}

export function FileList({ files, open }) {
  return (
    <div className="flex flex-col gap-2">
      {files.map((file) => (
        <Collapsible
          key={file.path}
          open={open.includes(file.path)}
          onOpenChange={{ type: "toggleFile", payload: { path: file.path } }}
        >
          <CollapsibleTrigger className="flex w-full items-center gap-2">
            <Icon name="file-diff" />
            <code>{file.path}</code>
            <Badge variant={file.category === "noise" ? "secondary" : "accent"}>
              {file.category}
            </Badge>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <DiffView path={file.path} patch={file.patch} language={file.language} maxLines={40} />
          </CollapsibleContent>
        </Collapsible>
      ))}
    </div>
  )
}

export function Checks({ checks }) {
  return (
    <Table>
      <TableBody>
        {checks.map((check) => (
          <TableRow key={check.name}>
            <TableCell>{check.name}</TableCell>
            <TableCell>
              <Badge variant={check.status === "passed" ? "success" : check.status === "failed" ? "destructive" : "attention"}>
                {check.status}
              </Badge>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
`

const primitiveView = `import { createParts, definePrimitive } from "@ts0/ui-sdk/guest"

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
  return (
    <Card>
      <CardContent>
        <Status.Root className="text-gh-success-fg">{data.pr.title}</Status.Root>
      </CardContent>
    </Card>
  )
}
`

const billingRequest = {
  id: "billing-risk",
  focus: "billing risk",
  files: ["src/server/billing.ts"],
}
const billingKey = summaryKey(
  billingRequest.id,
  billingRequest.focus,
  billingRequest.files
)

const ready: SummaryEntry = {
  status: "ready",
  data: {
    summary: "Billing caps need an atomic update.",
    bullets: ["Lock the account row.", "Add an idempotency key."],
    cached: false,
    creditsCharged: 1,
    focus: "billing risk",
    cacheKey: "k",
  },
}

function data(summaries: Record<string, SummaryEntry> = {}) {
  return { pr: mockPr, summaries } as unknown as Data
}

function elements(tree: ValidatedTreeNode): ValidatedElementNode[] {
  if (tree === null || typeof tree === "string") {
    return []
  }
  return [tree, ...tree.children.flatMap(elements)]
}

function byType(tree: ValidatedTreeNode, type: string) {
  return elements(tree).filter((node) => node.type === type)
}

function textOf(tree: ValidatedTreeNode): string {
  if (tree === null) {
    return ""
  }
  return typeof tree === "string" ? tree : tree.children.map(textOf).join("")
}

function stateful(source: string) {
  const { view } = compilePrView(source)
  if (view.initialState === undefined) {
    throw new Error("Expected a stateful view.")
  }
  return view
}

function stateless(source: string) {
  const compiled = compilePrView(source)
  const { view } = compiled
  if (view.initialState !== undefined) {
    throw new Error("Expected a stateless view.")
  }
  return { ...compiled, view }
}

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
}

function testBoundary() {
  return createSummarizeBoundary({
    storage: memoryStorage(),
    fetcher: async (_input, focus) => ({
      summary: `Summary of ${focus}.`,
      bullets: ["One point."],
    }),
  })
}

async function settle() {
  for (let index = 0; index < 5; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

describe("PR catalog", () => {
  it("compiles and renders a stateful GitHub Dark review with reads", () => {
    const view = stateful(reviewView)
    const state = view.initialState(data())
    const { tree, metrics } = view.renderWithMetrics(data(), state)

    const [request] = byType(tree, "SummaryRequest")
    expect(request?.props).toMatchObject({
      id: "billing-risk",
      focus: "billing risk",
      files: ["src/server/billing.ts"],
    })
    expect(byType(request!, "Skeleton")).toHaveLength(1)
    expect(byType(tree, "DiffView")).toHaveLength(mockPr.files.length)
    expect(byType(tree, "TabsList")[0]?.props.variant).toBe("line")
    expect(byType(tree, "Button")[0]?.props).toMatchObject({
      variant: "outline",
      size: "sm",
    })
    expect(byType(tree, "Button")[0]?.commands.onCommand).toEqual({
      type: "copyText",
      payload: { text: mockPr.headBranch },
    })

    // Budget: a full 14-file page stays well inside the documented limits.
    expect(metrics.maxFuel).toBe(PR_CORE_LIMITS.maxFuel)
    expect(metrics.maxMemory).toBe(PR_CORE_LIMITS.maxMemory)
    expect(metrics.fuelUsed).toBeLessThan(PR_CORE_LIMITS.maxFuel / 4)
    expect(metrics.peakMemory).toBeLessThan(PR_CORE_LIMITS.maxMemory / 2)

    const next = view.reducer(state, { type: "setTab", value: "checks" })
    expect(next).toEqual({ tab: "checks", open: [] })
    const opened = view.reducer(next, {
      type: "toggleFile",
      payload: { path: "package-lock.json" },
      value: true,
    })
    expect(opened).toEqual({ tab: "checks", open: ["package-lock.json"] })
  })

  it("renders ready and failed summaries through the guest", () => {
    const view = stateful(reviewView)
    const state = view.initialState(data())

    const done = view.render(data({ [billingKey]: ready }), state)
    expect(byType(done, "SummaryRequest")).toHaveLength(0)
    expect(textOf(byType(done, "CardTitle")[0]!)).toBe(
      "Billing caps need an atomic update."
    )

    const failed = view.render(
      data({
        [billingKey]: {
          status: "error",
          code: "CREDIT_LIMIT",
          message: "No summary credits remaining.",
        },
      }),
      state
    )
    const [alert] = byType(failed, "Alert")
    expect(alert?.props.variant).toBe("warning")
    expect(textOf(alert!)).toContain("AI Summary unavailable (CREDIT_LIMIT)")
    expect(textOf(alert!)).toContain("No summary credits remaining.")
  })

  it("renders the admitted tree with the shadcn components", () => {
    const view = stateful(reviewView)
    const tree = view.render(
      data({ [billingKey]: ready }),
      view.initialState(data())
    )
    const html = renderToStaticMarkup(
      renderTree(tree, prComponents) as ReactElement
    )
    expect(html).toContain('data-slot="ts0-logo"')
    expect(html).toContain('data-slot="badge"')
    expect(html).toContain('data-slot="card"')
    expect(html).toContain('data-variant="line"')
    expect(html).toContain("Billing caps need an atomic update.")
  })

  it("admits the largest patch whole and rejects unknown props", () => {
    const largest = Math.max(...mockPr.files.map((file) => file.patch.length))
    expect(largest).toBeLessThan(PR_TREE_LIMITS.maxTextLength)
    expect(() =>
      stateless(
        `export function View() { return <Badge tone="loud">x</Badge> }`
      ).view.render()
    ).toThrow(/tone/)
    expect(() =>
      stateless(
        `export function View() { return <Button variant="huge">x</Button> }`
      ).view.render()
    ).toThrow(/variant/)
  })

  it("passes the first argument of (value, details) callbacks to actions", () => {
    const view = stateful(reviewView)
    const tree = view.render(data(), view.initialState(data()))
    const captured = new Map<string, Record<string, any>>()
    function capture(name: string) {
      return (props: Record<string, any>) => {
        if (!captured.has(name)) {
          captured.set(name, props)
        }
        return createElement(prComponents[name]!, props)
      }
    }
    const actions: Action[] = []
    const commands: Command[] = []
    renderToStaticMarkup(
      renderTree(
        tree,
        {
          ...prComponents,
          Tabs: capture("Tabs"),
          Collapsible: capture("Collapsible"),
          Button: capture("Button"),
        },
        {
          onAction: (action) => void actions.push(action),
          onCommand: (command) => void commands.push(command),
        }
      ) as ReactElement
    )

    captured.get("Tabs")!.onValueChange("checks", { reason: "trigger-press" })
    captured.get("Collapsible")!.onOpenChange(true, { reason: "trigger-press" })
    expect(actions).toEqual([
      { type: "setTab", value: "checks" },
      {
        type: "toggleFile",
        payload: { path: mockPr.files[0]!.path },
        value: true,
      },
    ])

    // The adapter's command prop reaches the shadcn button's onClick.
    const PrButton = prComponents.Button as (props: object) => ReactElement<{
      onClick: (event: unknown, details: unknown) => void
    }>
    PrButton(captured.get("Button")!).props.onClick({}, { reason: "press" })
    expect(commands).toEqual([
      { type: "copyText", payload: { text: mockPr.headBranch } },
    ])
  })

  it("lists the catalog for the model without host plumbing", () => {
    const listing = describeCatalogForModel()
    expect(listing).toContain('- Badge(className?: string, variant?: "default"')
    expect(listing).toContain("- TabsTrigger(")
    expect(listing).toContain("inside TabsList")
    expect(listing).toContain("- DiffView(")
    expect(listing).toContain("<div>")
    expect(listing).not.toContain("Pending")
    expect(listing).not.toContain("SummaryRequest")
    expect(listing).not.toMatch(/- (TabsTab|TabsPanel|CollapsiblePanel)\(/)
  })

  it("builds a system prompt from the catalog and the tool instructions", () => {
    const prompt = buildSystemPrompt()
    expect(prompt).toContain("#418")
    expect(prompt).toContain(`import { createSummarizer } from "reads"`)
    expect(prompt).toContain("export function initialState(data)")
    expect(prompt).toContain("@ts0/ui-sdk/guest")
    expect(prompt).toContain(describeCatalogForModel())
    expect(prompt).toContain("package-lock.json (noise")
    expect(prompt).toContain("read_view({ full: true }) before write_view")
    expect(prompt).not.toContain("import catalog names from")
    expect(prompt).toContain("onClick?: action (no action.value)")
    expect(prompt).toContain(
      "onValueChange?: action (control supplies action.value: string)"
    )
  })

  it("compiles and renders every TSX example sent to the agent", () => {
    const snippets = [...buildSystemPrompt().matchAll(/```tsx\n([\s\S]*?)```/g)]
    expect(snippets).toHaveLength(3)
    for (const [, source] of snippets) {
      const { view } = compilePrView(source!)
      const tree = view.initialState
        ? view.render(data(), view.initialState(data()))
        : view.render(data())
      expect(tree).toBeTruthy()
      collectTreeClasses(tree)
    }
  })
})

describe("guest primitives", () => {
  it("compiles a guest primitive with compilePrView", () => {
    const compiled = stateless(primitiveView)
    expect(Object.keys(compiled.primitives)).toEqual(["Status"])
    const tree = compiled.view.render(data())
    const [root] = byType(tree, "Status$Root")
    expect(root?.props.className).toBe("text-gh-success-fg")
    const html = renderToStaticMarkup(
      renderTree(tree, compiled.components) as ReactElement
    )
    expect(html).toContain('role="status"')
    expect(html).toContain(mockPr.title)
  })

  it("writes a guest primitive view through createPrViewTools", async () => {
    const store = createPrViewStore({
      source: "export function View() { return <p>Empty</p> }",
      boundary: testBoundary(),
    })
    const { execute, tools } = createPrViewTools({ document: store.document })
    expect(Object.keys(tools).toSorted()).toEqual([
      "edit_element",
      "edit_view",
      "list_components",
      "read_view",
      "write_view",
    ])
    await execute("read_view", { full: true })
    const written = await execute("write_view", { source: primitiveView })
    expect(written).toMatchObject({ ok: true })
    const snapshot = store.getSnapshot()
    expect(snapshot.source).toBe(primitiveView)
    expect(snapshot.error).toBeUndefined()
    expect(Object.keys(snapshot.view!.primitives)).toEqual(["Status"])
  })
})

describe("streaming", () => {
  it("streams a stateful view without MISSING_EXPORT frames", async () => {
    const stream = createSnapshotStream()
    const events: ViewStreamEvent[] = []
    const reading = (async () => {
      for await (const event of streamTsxView(stream.chunks, {
        catalog: prCatalog,
        data: data(),
        limits: PR_CORE_LIMITS,
        modules: { [READS_MODULE_NAME]: readsModuleSource },
        pending: "Pending",
      })) {
        events.push(event)
      }
    })()
    for (let end = 37; end < reviewView.length; end += 37) {
      expect(stream.push(reviewView.slice(0, end))).toBe(true)
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    stream.push(reviewView)
    stream.end()
    await reading

    const errors = events.filter((event) => event.type === "frame-error")
    expect(
      errors.filter(
        (event) =>
          event.type === "frame-error" && event.error.code === "MISSING_EXPORT"
      )
    ).toEqual([])
    const frames = events.filter((event) => event.type === "frame")
    expect(frames.length).toBeGreaterThan(0)
    // Components that have not arrived yet render the Pending placeholder.
    expect(
      frames.some(
        (event) =>
          event.type === "frame" && byType(event.tree, "Pending").length > 0
      )
    ).toBe(true)
    expect(events.at(-1)?.type).toBe("view")
  })

  it("previews a streamed write in the store and restarts on a reset", async () => {
    const store = createPrViewStore({
      source: "export function View() { return <p>Empty</p> }",
      boundary: testBoundary(),
    })
    const pushes: string[] = []
    for (let end = 50; end < reviewView.length; end += 50) {
      pushes.push(reviewView.slice(0, end))
    }
    for (const partial of pushes.slice(0, 20)) {
      store.streamSource(partial)
      await settle()
    }
    // The model restarted its argument: the text no longer extends.
    for (const partial of pushes) {
      store.streamSource(partial)
      await settle()
    }
    // The complete tool input can contain text not seen in a preview snapshot.
    await store.endStream(reviewView)

    const { stream, metrics } = store.getSnapshot()
    expect(stream?.done).toBe(true)
    expect(stream?.error).toBeUndefined()
    expect(byType(stream!.tree!, "DiffView")).toHaveLength(mockPr.files.length)
    expect(metrics.llmStreamMs).not.toBeNull()

    store.clearStream()
    expect(store.getSnapshot().stream).toBeUndefined()
  })
})

describe("guest Tailwind", () => {
  function tree(className: string): ValidatedTreeNode {
    return {
      type: "div",
      props: { className },
      children: [
        {
          type: "span",
          props: { className: "text-gh-fg" },
          children: [],
          commands: {},
        },
      ],
      commands: {},
    } as ValidatedTreeNode
  }

  it("accepts Tailwind utilities, variants and gh-* tokens", () => {
    expect([
      ...collectTreeClasses(
        tree(
          "flex gap-2 p-4 md:grid hover:bg-gh-subtle data-open:block border-gh-border/40 w-[320px] text-[#e6edf3] -mt-1 group-hover:underline"
        )
      ),
    ]).toEqual([
      "flex",
      "gap-2",
      "p-4",
      "md:grid",
      "hover:bg-gh-subtle",
      "data-open:block",
      "border-gh-border/40",
      "w-[320px]",
      "text-[#e6edf3]",
      "-mt-1",
      "group-hover:underline",
      "text-gh-fg",
    ])
  })

  it.each([
    "bg-[url(https://x.test/a.png)]",
    "[color:red]",
    "content-['x']",
    "text-112233",
    "nonsense:p-2",
    "group-[.x]:p-2",
    "w-(--x)",
    `p-4 ${"x".repeat(97)}`,
  ])("rejects %s", (className) => {
    expect(() => collectTreeClasses(tree(className))).toThrow()
  })

  it("bounds classes per element", () => {
    const many = Array.from({ length: 65 }, (_, index) => `p-${index}`)
    expect(() => collectTreeClasses(tree(many.join(" ")))).toThrow(/64/)
  })

  it("compiles guest classes into one adopted stylesheet", async () => {
    const require = createRequire(import.meta.url)
    const loadTheme = vi.fn(() =>
      readFile(require.resolve("tailwindcss/theme.css"), "utf8")
    )
    const tailwind = createGuestTailwind({ doc: document, loadTheme })
    const css = await tailwind.apply(tree("p-4 bg-gh-subtle md:flex"))
    expect(css).toContain(".bg-gh-subtle")
    expect(css).toContain("var(--gh-subtle)")
    expect(css).toContain("--spacing")
    expect(css).not.toContain("box-sizing")
    expect(document.adoptedStyleSheets).toHaveLength(1)

    await tailwind.apply(tree("p-4 gap-3"))
    expect(loadTheme).toHaveBeenCalledTimes(1)
    expect(document.adoptedStyleSheets).toHaveLength(1)

    tailwind.detach()
    expect(document.adoptedStyleSheets).toHaveLength(0)
  })
})

describe("view store", () => {
  const first = "export function View() { return <p>First</p> }"
  const second = "export function View() { return <p>Second</p> }"

  it("tracks revisions with undo and redo", () => {
    const store = createPrViewStore({
      source: first,
      presetId: "minimal",
      boundary: testBoundary(),
    })
    const listener = vi.fn()
    store.subscribe(listener)
    expect(store.getSnapshot()).toMatchObject({
      revision: 0,
      presetId: "minimal",
      canUndo: false,
      canRedo: false,
    })

    store.setSource(second)
    expect(store.getSnapshot()).toMatchObject({
      source: second,
      revision: 1,
      canUndo: true,
    })
    store.undo()
    expect(store.getSnapshot()).toMatchObject({
      source: first,
      revision: 2,
      canRedo: true,
    })
    store.redo()
    expect(store.getSnapshot()).toMatchObject({ source: second, revision: 3 })
    expect(listener).toHaveBeenCalledTimes(3)

    const { metrics } = store.getSnapshot()
    expect(metrics.loc).toBe(1)
    expect(metrics.vmRoundTrips).toBe(0)
    expect(metrics.fuelUsed).toBeGreaterThan(0)
    expect(metrics.maxFuel).toBe(PR_CORE_LIMITS.maxFuel)
    expect(metrics.totalMs).toBeGreaterThanOrEqual(metrics.compileMs)
  })

  it("keeps at most 30 revisions of history", () => {
    const store = createPrViewStore({ source: first, boundary: testBoundary() })
    for (let index = 0; index < 40; index += 1) {
      store.setSource(`export function View() { return <p>${index}</p> }`)
    }
    for (let index = 0; index < 40; index += 1) {
      store.undo()
    }
    expect(store.getSnapshot().source).toContain("<p>10</p>")
    expect(store.getSnapshot().canUndo).toBe(false)
  })

  it("keeps the last good view when a source fails", () => {
    const store = createPrViewStore({ source: first, boundary: testBoundary() })
    store.setSource("export function View() { return <Nope /> }")
    const snapshot = store.getSnapshot()
    expect(snapshot.error?.code).toBe("UNKNOWN_IDENTIFIER")
    expect(snapshot.viewRevision).toBe(0)
    expect(snapshot.view).toBeDefined()
  })

  it("runs every view tool against the store document", async () => {
    const store = createPrViewStore({
      source: reviewView,
      boundary: testBoundary(),
    })
    const { execute } = createPrViewTools({ document: store.document })

    const outline = await execute("read_view", {})
    expect(outline).toMatchObject({ ok: true })

    const line = reviewView
      .split("\n")
      .findIndex((text) => text.includes('<Badge variant="success">'))
    const element = await execute("edit_element", {
      line: line + 1,
      expected_tag: "Badge",
      action: "set_prop",
      prop: "variant",
      value: "done",
    })
    expect(element).toMatchObject({ ok: true })
    expect(store.getSnapshot().source).toContain('<Badge variant="done">')
    expect(store.getSnapshot().revision).toBe(1)

    const edited = await execute("edit_view", {
      edits: [{ old_string: "Copy branch", new_string: "Copy head branch" }],
    })
    expect(edited).toMatchObject({ ok: true })
    expect(store.getSnapshot().revision).toBe(2)

    const stale = await execute("write_view", { source: first })
    expect(stale).toMatchObject({ ok: false })
    await execute("read_view", { full: true })
    const written = await execute("write_view", { source: first })
    expect(written).toMatchObject({ ok: true })
    expect(store.getSnapshot()).toMatchObject({ source: first, revision: 3 })

    const invalid = await execute("edit_view", {
      edits: [{ old_string: "<p>First</p>", new_string: "<Nope />" }],
    })
    expect(invalid).toMatchObject({ ok: false })
    expect(store.getSnapshot().revision).toBe(3)

    expect(store.document.commit(1, { source: second })).toBe(false)
  })

  it("refuses unsupported classes before saving and accepts a corrected retry", async () => {
    const store = createPrViewStore({ source: first, boundary: testBoundary() })
    const { execute } = createPrViewTools({ document: store.document })
    const bad =
      'export function View() { return <div className="xl:grid-cols-[minmax(0,1fr)_280px]">Review</div> }'
    await execute("read_view", { full: true })
    expect(await execute("write_view", { source: bad })).toMatchObject({
      ok: false,
      error: {
        code: "GUEST_STYLE",
        message: expect.stringContaining("xl:grid-cols-[minmax(0,1fr)_280px]"),
      },
    })
    expect(store.getSnapshot()).toMatchObject({ revision: 0, source: first })
    const fixed = bad.replace("grid-cols-[minmax(0,1fr)_280px]", "grid-cols-2")
    expect(await execute("write_view", { source: fixed })).toMatchObject({
      ok: true,
    })
    expect(store.getSnapshot()).toMatchObject({ revision: 1, source: fixed })
  })

  it("loads summaries for SummaryRequest and keeps them across renders", async () => {
    const store = createPrViewStore({
      source: reviewView,
      boundary: testBoundary(),
    })
    store.requestSummary(billingRequest)
    store.requestSummary(billingRequest)
    await settle()
    const entry = store.getSnapshot().data.summaries[billingKey]
    expect(entry).toMatchObject({
      status: "ready",
      data: { summary: "Summary of billing risk.", creditsCharged: 1 },
    })

    const view = stateful(store.getSnapshot().source)
    const tree = view.render(
      store.getSnapshot().data as unknown as Data,
      view.initialState(data())
    )
    expect(textOf(byType(tree, "CardTitle")[0]!)).toBe(
      "Summary of billing risk."
    )
  })

  it("shows a summary carried into a new view as cached and free", async () => {
    const boundary = testBoundary()
    const store = createPrViewStore({ source: reviewView, boundary })
    store.requestSummary(billingRequest)
    await settle()
    expect(boundary.getState().creditsRemaining).toBe(9)

    store.setSource(first)
    store.setSource(reviewView)
    expect(store.getSnapshot().data.summaries[billingKey]).toMatchObject({
      status: "ready",
      data: {
        summary: "Summary of billing risk.",
        cached: true,
        creditsCharged: 0,
      },
    })
    store.undo()
    expect(store.getSnapshot().data.summaries[billingKey]).toMatchObject({
      data: { cached: true, creditsCharged: 0 },
    })
    expect(boundary.getState().creditsRemaining).toBe(9)
  })

  it.each([
    ['focus="billing risk"', 'focus="regression risk"'],
    ['files={["src/server/billing.ts"]}', 'files={["package.json"]}'],
    ['focus="billing risk"', 'focus="billing risk" input="Include tests"'],
  ])("requests again when %s changes under the same id", async (old, next) => {
    const store = createPrViewStore({
      source: reviewView,
      boundary: testBoundary(),
    })
    store.requestSummary(billingRequest)
    await settle()
    store.setSource(reviewView.replace(old, next))
    const { view, data } = store.getSnapshot()
    const compiled = view!.view
    expect(
      byType(
        compiled.render(data, compiled.initialState!(data)),
        "SummaryRequest"
      )
    ).toHaveLength(1)
  })

  it("does not publish an in-flight result after a source revision changes", async () => {
    let rejectOld!: (reason: Error) => void
    const pending = new Promise<never>((_, reject) => {
      rejectOld = reject
    })
    const boundary = createSummarizeBoundary({
      storage: memoryStorage(),
      fetcher: (_input, focus) =>
        focus === "billing risk"
          ? pending
          : Promise.resolve({ summary: "Current summary", bullets: [] }),
    })
    const store = createPrViewStore({ source: reviewView, boundary })
    store.requestSummary(billingRequest)
    store.setSource(
      reviewView.replace('focus="billing risk"', 'focus="new focus"')
    )
    store.requestSummary({ ...billingRequest, focus: "new focus" })
    await settle()
    rejectOld(new Error("Old request failed"))
    await settle()
    expect(store.getSnapshot().data.summaries).toMatchObject({
      [summaryKey(billingRequest.id, "new focus", billingRequest.files)]: {
        status: "ready",
        data: { summary: "Current summary" },
      },
    })
    expect(store.getSnapshot().data.summaries[billingKey]).toBeUndefined()
  })

  it("clears failed summary state and allows a retry after refilling credits", async () => {
    const boundary = createSummarizeBoundary({
      initialCredits: 1,
      storage: memoryStorage(),
      fetcher: async () => ({ summary: "Ready", bullets: [] }),
    })
    await boundary.summarize("other request", "other focus", 0)
    const store = createPrViewStore({ source: reviewView, boundary })
    store.requestSummary(billingRequest)
    await settle()
    expect(store.getSnapshot().data.summaries[billingKey]).toMatchObject({
      code: "CREDIT_LIMIT",
    })

    boundary.resetAll()
    store.resetSummaries()
    expect(store.getSnapshot().data.summaries).toEqual({})
    store.requestSummary(billingRequest)
    await settle()
    expect(store.getSnapshot().data.summaries[billingKey]?.status).toBe("ready")
  })

  it("ignores a pre-reset response for the same request", async () => {
    let resolveOld!: (result: { summary: string; bullets: string[] }) => void
    const pending = new Promise<{ summary: string; bullets: string[] }>(
      (resolve) => {
        resolveOld = resolve
      }
    )
    const fetcher = vi
      .fn()
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce({ summary: "After reset", bullets: [] })
    const boundary = createSummarizeBoundary({
      storage: memoryStorage(),
      fetcher,
    })
    const store = createPrViewStore({ source: reviewView, boundary })
    store.requestSummary(billingRequest)
    await settle()
    boundary.resetAll()
    store.resetSummaries()
    store.requestSummary(billingRequest)
    await settle()
    resolveOld({ summary: "Before reset", bullets: [] })
    await settle()
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(store.getSnapshot().data.summaries[billingKey]).toMatchObject({
      status: "ready",
      data: { summary: "After reset" },
    })
  })

  it("stores summary failures as error entries", async () => {
    const store = createPrViewStore({
      source: reviewView,
      boundary: createSummarizeBoundary({
        storage: memoryStorage(),
        initialCredits: 0,
      }),
    })
    store.requestSummary({ id: "a", focus: "tests" })
    await settle()
    expect(
      store.getSnapshot().data.summaries[summaryKey("a", "tests")]
    ).toMatchObject({
      status: "error",
      code: "CREDIT_LIMIT",
    })
  })

  it("handles catalog commands", async () => {
    const copyText = vi.fn()
    const store = createPrViewStore({
      source: reviewView,
      boundary: testBoundary(),
      copyText,
    })
    expect(
      store.onCommand({ type: "copyText", payload: { text: "branch" } })
    ).toBe(true)
    expect(copyText).toHaveBeenCalledWith("branch")
    expect(
      store.onCommand({
        type: "requestSummary",
        payload: { id: "x", focus: "noise" },
      })
    ).toBe(true)
    await settle()
    expect(
      store.getSnapshot().data.summaries[summaryKey("x", "noise")]?.status
    ).toBe("ready")
  })

  it("counts local interactions without host round trips", () => {
    const store = createPrViewStore({ source: first, boundary: testBoundary() })
    store.onStateChange()
    store.onStateChange()
    expect(store.getSnapshot().metrics).toMatchObject({
      localInteractions: 2,
      vmRoundTrips: 0,
    })
  })

  it("maps a clicked element to a selection chip and model context", () => {
    const store = createPrViewStore({
      source: reviewView,
      boundary: testBoundary(),
    })
    const view = store.getSnapshot().view!.view
    if (view.initialState === undefined) {
      throw new Error("Expected a stateful view.")
    }
    const tree = view.render(data(), view.initialState(data()))
    const badge = byType(tree, "Badge")[0]!
    const attributes = store.nodeAttributes(badge)!
    expect(attributes["data-ts0-tag"]).toBe("Badge")

    const host = document.createElement("span")
    for (const [name, value] of Object.entries(attributes)) {
      host.setAttribute(name, String(value))
    }
    const child = document.createElement("svg")
    host.append(child)

    const first = store.inspect(child)!
    expect(first.active).toBe(0)
    expect(first.layers.length).toBeGreaterThan(1)
    expect(first.layers.at(-1)?.name).toBe("Badge")
    for (let index = 1; index < first.layers.length; index++) {
      expect(store.inspect(child)?.active).toBe(index)
    }
    const selection = store.getSnapshot().selection
    expect(selection?.chip).toEqual({
      label: "Badge in Header",
      tag: "Badge",
      line: expect.any(Number),
      column: expect.any(Number),
    })
    expect(selection?.chip.label).not.toContain("<")
    expect(selection?.context).toContain('<Badge variant="success">')
    expect(store.getSnapshot().selection).toBe(selection)

    expect(store.inspect(child)?.active).toBe(first.layers.length - 1)
    expect(store.selectLayer(0)?.context).toContain(
      `Selected <${first.layers[0]!.name}>`
    )
    expect(store.inspect(child)?.active).toBe(
      Math.min(1, first.layers.length - 1)
    )
    const other = host.cloneNode(true) as Element
    expect(store.inspect(other)?.active).toBe(0)

    store.clearSelection()
    expect(store.getSnapshot().selection).toBeUndefined()
    expect(store.inspect(document.createElement("div"))).toBeUndefined()
    store.inspect(child)
    store.setSource(reviewView + "\n")
    expect(store.getSnapshot().selection).toBeUndefined()
    expect(store.inspect(child)?.active).toBe(0)
    store.setSource("export function broken(")
    expect(store.inspect(child)).toBeUndefined()
  })
})
