import type { ColorRange } from "./highlight"

const sortSource = `export function prioritize(accounts) {
  return accounts.toSorted(
    (a, b) => b.blockers - a.blockers
  )
}`

const awaitSource = `import { getQuote } from "app:shipping"

export async function quote(order) {
  const reply = await getQuote(order)
  return reply.priceCents
}`

const durableSource = `import { request, approval, record,
  publish, hold } from "app:release"

export async function deploy(id) {
  await request(id)
  const vote = await approval(id)
  await record(vote.comment)
  if (vote.approved) return await publish(id)
  return await hold(id)
}`

const widgets = [
  ["volume", "export const View = d =>\n  <BigNumber count={d.orders} />"],
  ["trend", "export const View = d =>\n  <Trend points={d.trend} />"],
  ["capacity", "export const View = d =>\n  <Capacity used={d.capacity} />"],
  ["region", "export const View = d =>\n  <Location name={d.region} />"],
] as const
const streamSource = widgets
  .map(([id, code]) => ["```tsx " + id, code, "```"].join("\n"))
  .join("\n")

const viewSource = `export const View = (d) => (
  <Report title={d.title} period={d.week}>
    <Highlights d={d} />
    <TopProducts items={d.products} />
    <Channels items={d.channels} />
    <NextSteps items={d.products} />
  </Report>
)

function change(now, before) {
  const delta = Math.round(((now - before) / before) * 100)
  return delta > 0 ? \`+\${delta}%\` : \`\${delta}%\`
}

function money(dollars) {
  return \`$\${Math.round(dollars / 100) / 10}k\`
}

function Highlights({ d }) {
  return (
    <Row>
      <Stat label="Revenue" value={money(d.revenue)}
        change={change(d.revenue, d.lastRevenue)} />
      <Stat label="Orders" value={\`\${d.orders}\`}
        change={change(d.orders, d.lastOrders)} />
      <Stat label="Conversion" value={\`\${d.conversion}%\`}
        change={change(d.conversion, d.lastConversion)} />
    </Row>
  )
}

function TopProducts({ items }) {
  const best = items.reduce((top, item) => Math.max(top, item.sold), 0)
  return (
    <Section title="Top products">
      {items.map((item) => (
        <Meter key={item.name} label={item.name}
          value={item.sold} max={best} />
      ))}
    </Section>
  )
}

function Channels({ items }) {
  return (
    <Section title="Where orders came from">
      {items.map((channel) => (
        <Meter key={channel.name} label={channel.name}
          value={channel.share} max={100} unit="%" />
      ))}
    </Section>
  )
}

function NextSteps({ items }) {
  const low = items.filter((item) => item.stock < 20)
  return (
    <Section title="Next steps">
      {low.map((item) => (
        <Note key={item.name} tone="warn">
          Restock {item.name}: {item.stock} left
        </Note>
      ))}
      <Note tone="good">Email drove more orders than paid social.</Note>
    </Section>
  )
}`

const sectionModuleSource = `type SectionProps = {
  title: string
  summary: string
  pinned?: boolean
}

export function Section({ title, summary, pinned }: SectionProps) {
  return (
    <SectionBox tone="subtle">
      {pinned && <Badge tone="accent">Pinned</Badge>}
      <Heading size="md">{title}</Heading>
      <Body tone="muted">{summary}</Body>
    </SectionBox>
  )
}`

const hybridEditSource = `import { Section } from "lib:section"

export const View = () => (
  <Article title="Field notes" subtitle="Malleable UI in practice">
    <Section
      title="Stream declarations"
      summary="Render finished views while tokens are still arriving."
      pinned
    />
    <Section
      title="Edit literals directly"
      summary="Patch props and copy in place with zero LLM calls."
    />
  </Article>
)`

const prioritySource = `import {
  createParts, createReorder, createRovingFocus, css, definePrimitive
} from "@ts0/ui-sdk/guest"

const defaults = ["P0", "P1", "P2"]

export const priorities = () => definePrimitive({
  name: "priority-queue",
  options: { value: "list", onValueChange: "callback" },
  controlled: ["value"],
  state: options => ({ value: options.value ?? defaults }),
  api: context => {
    const reorder = createReorder(context, {
      slot: "item", key: "value", preview: true,
      disabled: (state, item) => item.key === "P0",
      accept: (state, next) => next[0] === "P0",
    })
    const roving = createRovingFocus(context, {
      slot: "item", orientation: "vertical",
    })
    return {
      reorder, roving,
      move: (key, index) => reorder.move(key, index),
      choices: () =>
        context.store.get().value.map(value => ({ value, label: value })),
    }
  },
  slots: slot => ({
    root: slot({ attrs: () => ({
      role: "listbox", "aria-label": "Priority queue",
    }) }),
    item: slot({
      props: { value: "string" },
      attrs: (state, { key }) => ({
        role: "option",
        "aria-selected": String(state.reorderDraft?.key === key),
        "data-dragging":
          state.reorderDraft?.pointer && state.reorderDraft.key === key
            ? "" : undefined,
        "data-pinned": key === "P0" ? "" : undefined,
        style: css({
          "--priority-order":
            (state.reorderDraft?.order ?? state.value).indexOf(key),
        }),
      }),
    }),
  }),
  agent: { actions: ["move"], items: api => api.choices() },
})

export const initialState = () => ({ order: defaults, history: [] })

export function reducer(state, action) {
  if (action.type === "undo" && state.history.length > 0) {
    const last = state.history.length - 1
    return {
      order: state.history[last],
      history: state.history.slice(0, last),
    }
  }
  if (
    action.type === "reorder" &&
    action.value.length === state.order.length &&
    !state.order.every((key, i) => key === action.value[i])
  ) {
    return {
      order: action.value,
      history: [...state.history.slice(-9), state.order],
    }
  }
  return state
}

export function View(data, state) {
  const Queue = createParts(priorities, { root: "div", item: "div" })
  return (
    <>
      <Queue.Root value={state.order} onValueChange={{ type: "reorder" }}>
        {state.order.map(key => (
          <Queue.Item key={key} value={key}>
            {key} · {data.labels[key]}
          </Queue.Item>
        ))}
      </Queue.Root>
      <Button disabled={state.history.length === 0} onClick={{ type: "undo" }}>
        Undo
      </Button>
    </>
  )
}`

const domSource = `import { scrollIntoView } from "@ts0/dom/guest"

export function nextFailure(checks, previous) {
  const failures = checks.filter(check => check.failed)
  const index = failures.findIndex(check => check.name === previous)
  const next = failures[index + 1] ?? failures[0]
  if (next) {
    scrollIntoView(next.name)
  }
  return { state: next ? next.name : null, effects: [] }
}`

const exampleData = [
  {
    id: "view",
    title: "Streaming a whole view",
    api: "streamTsxView()",
    description:
      "The model writes one TSX program, view first, and the page renders it while the code is still arriving. Every frame compiles the declarations finished so far. Components not written yet draw a placeholder. Use it when the model writes the layout too.",
    side: "Frontend",
    file: "report.ts0.tsx",
    prompt: "Write a weekly store report with highlights and next steps.",
    source: viewSource,
    host: 'for await (const event of streamTsxView(chunks, {\n  catalog, data, pending: "Skeleton", signal\n})) {\n  if (event.type === "frame" || event.type === "view") {\n    setPreview(renderTree(event.tree, components))\n  } else if (event.type === "error") {\n    setError(event.error)\n  }\n}',
  },
  {
    id: "hybrid-edit",
    title: "Direct editing without an LLM",
    api: "modules · view.sourceOf() · jsxElements() · setLiteralProp() · replaceLiteral()",
    description:
      "Trace a guest element’s call stack from article.ts0.tsx to lib:section. Patch literal props or text directly with zero LLM calls.",
    side: "Frontend",
    file: "article.ts0.tsx",
    prompt:
      "Select a guest element to edit its page usage. Select it again to go deeper in the call stack and edit its shared definition.",
    source: hybridEditSource,
  },
  {
    id: "ui-sdk",
    title: "Custom UI behaviors in guest code",
    api: "compileUiSdkView() · definePrimitive()",
    description:
      "Define interactive behaviors in guest code with `@ts0/ui-sdk` instead of wiring them on the host. Focus, keyboard movement, and drag previews stay on the host UI SDK; the guest owns the rules and committed state. In this example, drag a row or press Space and arrow keys to reorder — the guest keeps P0 pinned and records Undo history.",
    side: "Frontend",
    file: "priority-queue.ts0.tsx",
    prompt:
      "Let people reorder tasks by drag or keyboard, keep P0 pinned first, and support Undo.",
    link: { href: "/ui-sdk/", label: "Explore @ts0/ui-sdk" },
    source: prioritySource,
    host: `import { compileUiSdkView, createUiSdkCatalog } from "@ts0/ui-sdk"
import { Ts0View } from "@ts0/react"

const ui = createUiSdkCatalog({ allow: ["Button"] })
const { view, components } = compileUiSdkView(source, { ui })
const queue = <Ts0View view={view} data={data} components={components} />`,
  },
  {
    id: "react",
    title: "Streaming a dashboard",
    api: "streamTsxSections()",
    description:
      "Show the first widget while the model is still writing the next one. Each completed TSX section is checked against the host’s component catalog and rendered into its named slot. Use it when your app fixes the layout.",
    side: "Frontend",
    file: "dashboard.ts0.md",
    prompt: "Build my operations dashboard one widget at a time.",
    source: streamSource,
    host: 'const slots = ["volume", "trend", "capacity", "region"]\n\nfor await (const event of streamTsxSections(chunks, {\n  slots, catalog, data, signal\n})) {\n  if (event.type === "section") {\n    const widget = renderTree(event.tree, components)\n    setViews(previous => ({ ...previous, [event.id]: widget }))\n  }\n}',
  },
  {
    id: "dom",
    title: "Jump to the next failed test",
    api: "scrollIntoView()",
    description:
      "Review the failures in a checkout test run. Each click finds the next failed test and scrolls its result into view. Your app grants scroll access to the result rows.",
    side: "Frontend",
    file: "test-results.ts0.ts",
    prompt: "Take me to the next failed test. Skip the ones that passed.",
    source: domSource,
    host: `const scope = createDomScope(createBrowserDriver(), policy)
for (const row of resultRows) {
  scope.attach(row.dataset.check, row, { scroll: true })
}
const rule = compile(source, {
  imports: { "@ts0/dom/guest": scope.imports }
})
function nextFailure() {
  const previous = scope.currentRevision()?.state ?? null
  scope.flush(scope.run({ kind: "user-event" },
    () => rule.call("nextFailure", [checks, previous]),
    () => ({})
  ))
}`,
  },
  {
    id: "sort",
    title: "Deterministic transformations",
    api: "compile()",
    description:
      "Give each team its own queue order. Compile the rule once and call it with fresh accounts whenever the queue changes. The same input produces the same order.",
    side: "Backend",
    file: "queue.ts0.ts",
    prompt: "Put the accounts with the most blockers first.",
    source: sortSource,
    host: 'const rule = compile(source)\nconst ordered = rule.call("prioritize", [accounts])',
  },
  {
    id: "await",
    title: "Async host effects",
    api: "compileAsync()",
    description:
      "A shipping rule can ask for a quote while your app keeps the carrier credentials. The host grants one function, getQuote, and the guest waits for its reply. Change the parcel weight and restart to see a new price.",
    side: "Backend",
    file: "shipping.ts0.ts",
    prompt: "Get a shipping quote for this order before showing the price.",
    source: awaitSource,
    host: 'const effects = {\n  "app:shipping": {\n    getQuote: async (_ctx, order) => {\n      await delay(1200, signal)\n      return { priceCents: order.weightKg * 310 }\n    }\n  }\n}\nconst task = compileAsync(source, { effects })\nawait task.call("quote", [order], { signal })',
  },
  {
    id: "durable",
    title: "Durable execution",
    api: "createRun() · runDurable()",
    description:
      "A release can wait for a reviewer after the backend worker exits. The host saves the journal and starts a new activation when the decision arrives. ts0 replays the saved replies, then calls the pending approval effect with the same key.",
    side: "Backend",
    file: "release.ts0.ts",
    prompt:
      "Hold this release until someone reviews it. Record their decision and act on it.",
    source: durableSource,
  },
] as const
type LabExample = (typeof exampleData)[number] & {
  sourceLines: ColorRange[][]
  hostLines: ColorRange[][]
}
export { sectionModuleSource, exampleData, widgets, streamSource }
export type { LabExample }
