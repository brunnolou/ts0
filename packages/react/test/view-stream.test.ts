import { createElement } from "react"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import {
  defineCatalog,
  prop,
  renderTree,
  streamTsxSections,
  streamTsxView,
  type StreamTsxViewOptions,
  type TsxChunkSource,
  type ValidatedTreeNode,
  type ViewStreamEvent,
} from "../src/index.js"

const catalog = defineCatalog({
  components: {
    Stack: { children: true },
    Card: { props: { title: prop.string() }, children: true },
    Big: { props: { count: prop.number() } },
    Skeleton: {},
  },
})
const components = {
  Stack: ({ children }: { children?: ReactNode }) =>
    createElement("div", null, children),
  Card: ({ title, children }: { title: string; children?: ReactNode }) =>
    createElement("section", { title }, children),
  Big: ({ count }: { count: number }) => createElement("b", null, count),
  Skeleton: () => createElement("i", null, "…"),
}

const options = {
  catalog,
  data: { orders: 3, trend: 7 },
  pending: "Skeleton",
} as const satisfies StreamTsxViewOptions

function html(tree: ValidatedTreeNode) {
  return renderToStaticMarkup(
    createElement("div", null, renderTree(tree, components))
  ).slice(5, -6)
}

function describeEvent(event: ViewStreamEvent) {
  switch (event.type) {
    case "frame":
      return `frame ${html(event.tree)}`
    case "view":
      return `view ${html(event.tree)}`
    default:
      return `${event.type} ${event.error.code}`
  }
}

async function collect(
  chunks: TsxChunkSource,
  overrides: Partial<StreamTsxViewOptions<never>> = {}
) {
  const events: string[] = []
  for await (const event of streamTsxView(chunks, {
    ...options,
    ...overrides,
  } as StreamTsxViewOptions)) {
    events.push(describeEvent(event))
  }
  return events
}

const viewFirst = `export const View = (d) =>
  <Stack>
    <Volume d={d} />
    <Trend d={d} />
  </Stack>

function Volume({ d }) {
  return <Panel title="Orders"><Big count={d.orders} /></Panel>
}

function Panel({ title, children }) {
  return <Card title={title}>{children}</Card>
}

function Trend({ d }) {
  return <Panel title="Trend"><Big count={d.trend} /></Panel>
}
`

const layout = "<div><i>…</i><i>…</i></div>"
const volume = '<section title="Orders"><b>3</b></section>'
const trend = '<section title="Trend"><b>7</b></section>'

describe("streamTsxView", () => {
  it("renders the layout first and resolves each component as it arrives", async () => {
    expect(await collect([viewFirst])).toEqual([
      `frame ${layout}`,
      // Volume waits for Panel.
      "frame <div><i>…</i><i>…</i></div>",
      `frame <div>${volume}<i>…</i></div>`,
      `view <div>${volume}${trend}</div>`,
    ])
  })

  it("emits the same events for every chunk boundary", async () => {
    const expected = await collect([viewFirst])
    for (let at = 0; at <= viewFirst.length; at++) {
      expect(
        await collect([viewFirst.slice(0, at), viewFirst.slice(at)])
      ).toEqual(expected)
    }
    expect(await collect(viewFirst.split(""))).toEqual(expected)
  })

  it("never calls the host in a frame", async () => {
    const ping = vi.fn(() => 2)
    const extraImports = { h: { ping } }
    const stateful = [
      'import {ping} from "h";export const View=()=>ping();'.padEnd(64) + "\n",
      "export const initialState=()=>0; export const reducer=(s)=>s;\n",
    ]
    expect(await collect(stateful, { extraImports })).toEqual([
      "frame-error UNKNOWN_IMPORT",
      "error UNKNOWN_IMPORT",
    ])
    expect(ping).not.toHaveBeenCalled()
    const stateless = `import { ping } from "h"
export const View = () => <Big count={ping()} />
const padding = "a later declaration"
`
    expect(await collect([stateless], { extraImports })).toEqual([
      "frame-error UNKNOWN_IMPORT",
      "view <b>2</b>",
    ])
    expect(ping).toHaveBeenCalledTimes(1)
  })

  it("measures the whole source, so earlier text decides later tokens", async () => {
    // The `as T<` lookahead window spans both declarations.
    const a = "const n=1 as T<" + " ".repeat(3500) + "1"
    const b = "\nexport const View=()=>2 as X<" + " ".repeat(1000) + "1>0;"
    // `View` returns `false`, which renders nothing.
    expect(await collect([a + b + " ".repeat(400)])).toEqual([
      "frame ",
      "view ",
    ])
    // Source positions in a frame match the final compile.
    const v = "\nexport const View=()=>null;".padEnd(64)
    const errors: unknown[] = []
    const decorated = v + "\n@".padEnd(64) + "\n"
    for await (const event of streamTsxView([decorated], options)) {
      if (event.type !== "frame" && event.type !== "view") {
        errors.push(event.error.span)
      }
    }
    expect(errors).toEqual([
      { line: 3, column: 1 },
      { line: 3, column: 1 },
    ])
  })

  it("keeps measuring past errors that more text can still fix", async () => {
    // A provisional type is first scanned as JSX, measured at offset 64.
    const typed = "export const View=()=>1 as T<[<B>()=>".padStart(64)
    expect(await collect([typed, "B]>;\n"])).toEqual(["view 1"])
    const deep = "export const View=()=>0 as T<" + "T<".repeat(46) + "A"
    expect(
      await collect([
        deep,
        ">".repeat(47) + ";\nconst padding = 0\nconst more = 1\n",
      ])
    ).toEqual(["frame 0", "view 0"])
  })

  it("leaves binding errors to the frame compile", async () => {
    const source = `const a = 1; const a = 2
export const View = () => <Big count={a} />
const padding = "a later declaration"
`
    expect(await collect([source])).toEqual([
      "frame-error DUPLICATE_BINDING",
      "error DUPLICATE_BINDING",
    ])
  })

  it("measures a long source in small chunks a bounded number of times", async () => {
    let source = "export const View = (d) => <Stack><C0 d={d} /></Stack>\n"
    for (let i = 0; source.length < 20_000; i++) {
      source += `function C${i}({ d }) { return <Big count={d.orders + ${i}} /> }\n`
    }
    const chunks = source.match(/[\s\S]{1,4}/g)!
    const events = await collect(chunks)
    // At most 14 measures before 20,000 characters, plus the final view.
    expect(events.length).toBeGreaterThan(10)
    expect(events.length).toBeLessThanOrEqual(15)
    expect(events.at(-1)).toBe("view <div><b>3</b></div>")
    expect(await collect([source])).toEqual(events)
  })

  it("stays silent until the view arrives", async () => {
    const source = `function Panel({ title, children }) {
  return <Card title={title}>{children}</Card>
}

export function View(d) {
  return <Panel title="Orders"><Big count={d.orders} /></Panel>
}
`
    expect(await collect([source])).toEqual([`view ${volume}`])
  })

  it("stays silent until the state exports and the view arrive", async () => {
    const source = `export function initialState(d) { return { count: d.orders } }
const step = 1
function bump(count) { return count + step }
export function reducer(state, action) {
  return action.type === "add" ? { count: bump(state.count) } : state
}
export function View(d, state) {
  return <Stack><Counter count={state.count} /></Stack>
}
function Counter({ count }) {
  const label = "Counter renders the count after the view arrives"
  return <Big count={count} />
}
`
    const events = await collect([source])
    expect(events).toEqual([
      "frame <div><i>…</i></div>",
      "view <div><b>3</b></div>",
    ])
    expect(await collect(source.split(""))).toEqual(events)
  })

  it("still reports errors in declarations before the view", async () => {
    const padding = "\nconst padding = 0\n".padEnd(80)
    const cases = {
      "frame-error DUPLICATE_BINDING": "const a = 1; const a = 2",
      // The guest exports a value, which is a binding error, not a pending view.
      "frame-error MISSING_EXPORT": "export const state = 1",
      "frame-error UNKNOWN_IMPORT": 'import { ping } from "h"',
      "frame-error SYNTAX_ERROR": "const a = ;",
    }
    for (const [event, declaration] of Object.entries(cases)) {
      const events = await collect([declaration + padding], {
        extraImports: { h: { ping: () => 1 } },
      })
      expect(events[0]).toBe(event)
    }
  })

  it("reports a missing view or reducer at the end of the stream", async () => {
    const helpers = 'function Panel() { return <Card title="x" /> }\n'
    expect(await collect([helpers.padEnd(200)])).toEqual([
      "error MISSING_EXPORT",
    ])
    const unpaired = `export function initialState() { return 0 }
export const View = (d, state) => <Big count={state} />
const padding = "a later declaration"
`
    expect(await collect([unpaired])).toEqual(["error MISSING_EXPORT"])
  })

  it("is strict again at the end of the stream", async () => {
    const source = `export const View = () => <Stack><Missing /></Stack>
const unused = 1
`
    expect(await collect([source])).toEqual([
      "frame <div><i>…</i></div>",
      "error UNKNOWN_IDENTIFIER",
    ])
  })

  it("fails frames with an undeclared component without a pending element", async () => {
    expect(await collect([viewFirst], { pending: undefined })).toEqual([
      "frame-error UNKNOWN_IDENTIFIER",
      "frame-error UNKNOWN_IDENTIFIER",
      "frame-error UNKNOWN_IDENTIFIER",
      `view <div>${volume}${trend}</div>`,
    ])
  })

  it("draws the pending element only for a tag, never for a call", async () => {
    const source = `export const View = () => true ? Missing() : <Missing />
const later = 0
const padding = 0
`
    expect(await collect([source])).toEqual([
      "frame-error UNKNOWN_IDENTIFIER",
      "error UNKNOWN_IDENTIFIER",
    ])
  })

  it("draws the pending element for a member tag until its root arrives", async () => {
    const source = `export const View = () => <Stack><UI.A /></Stack>
const UI = { A: () => <Big count={1} /> }
`
    expect(await collect([source])).toEqual([
      "frame <div><i>…</i></div>",
      "view <div><b>1</b></div>",
    ])
  })

  it("follows declarations, not lines", async () => {
    const source =
      "export const View = () => <Stack><A /><B /></Stack>; function A() { return <Big count={1} /> }; " +
      "function B() { return <Big count={2} /> }; const end = 0; const more = 1;"
    expect(await collect([source])).toEqual([
      "frame <div><i>…</i><i>…</i></div>",
      "frame <div><b>1</b><i>…</i></div>",
      "view <div><b>1</b><b>2</b></div>",
    ])
  })

  it("stops the frames when the source can never compile", async () => {
    const source = `export const View = () => <Stack />
const bad = "${String.fromCharCode(0x202e)}"
const padding = 0
`
    expect(await collect([source])).toEqual([
      "frame-error TROJAN_SOURCE",
      "error TROJAN_SOURCE",
    ])
  })

  it("stops previews after fuel exhaustion and still renders the final view", async () => {
    const source = `export const View = (_, s) => s ? 1 : [1,2,3,4,5].map(x=>x+1);
const label = "A later declaration before the state exports arrive"
const note = "Another declaration still before the state exports arrive"
export const initialState = () => true
export const reducer = (s) => s
`
    const overrides = { limits: { maxFuel: 18 } }
    const expected = ["frame-error FUEL_EXCEEDED", "view 1"]
    expect(await collect([source], overrides)).toEqual(expected)
    expect(await collect(source.split(""), overrides)).toEqual(expected)
  })

  it("keeps the last good frame when a frame fails", async () => {
    const source = `export const View = (d) => <Stack><Volume d={d} /><Bad /></Stack>
function Volume({ d }) { return <Big count={d.orders} /> }
function Bad() { return <Big count="many" /> }
function Fine() { return null }
`
    expect(await collect([source])).toEqual([
      "frame <div><b>3</b><i>…</i></div>",
      "frame-error INVALID_PROP",
      "error INVALID_PROP",
    ])
    const crash = `export const View = (d) => <Stack><Volume d={d} /></Stack>
function Volume({ d }) { return <Big count={d.missing.count} /> }
const later = 1
`
    expect(await collect([crash])).toEqual([
      "frame-error TYPE_ERROR",
      "error TYPE_ERROR",
    ])
  })

  it("needs plain functions before the frame that calls them", async () => {
    const source = `export const View = (d) => <Big count={double(d.orders)} />
const note = "double arrives on the next line"
function double(n) { return n * 2 }
`
    expect(await collect([source])).toEqual([
      "frame-error UNKNOWN_IDENTIFIER",
      "view <b>6</b>",
    ])
  })

  it("renders a stateful program with its initial state once both exports arrive", async () => {
    const source = `export function initialState(d) { return { count: d.orders } }
export function reducer(state, action) {
  return action.type === "add" ? { count: state.count + 1 } : state
}
export const View = (d, state) => <Stack><Counter count={state.count} /></Stack>
function Counter({ count }) { return <Big count={count} /> }
`
    const events: ViewStreamEvent[] = []
    for await (const event of streamTsxView([source], options)) {
      events.push(event)
    }
    expect(events.map(describeEvent)).toEqual([
      "frame <div><i>…</i></div>",
      "view <div><b>3</b></div>",
    ])
    const last = events.at(-1)!
    if (last.type !== "view" || last.view.initialState === undefined) {
      throw new Error("Expected a stateful view.")
    }
    expect(last.view.reducer({ count: 3 }, { type: "add" })).toEqual({
      count: 4,
    })
  })

  it("stops without a final event when the caller aborts", async () => {
    const controller = new AbortController()
    const producer = vi.fn(async function* (signal: AbortSignal) {
      yield "export const View = () => <Stack><Later /></Stack>\n"
      yield "const a = 1\nconst b = 2\n"
      await new Promise((resolve) => signal.addEventListener("abort", resolve))
      yield "function Later() { return null }\n"
    })
    const events: string[] = []
    for await (const event of streamTsxView(producer, {
      ...options,
      signal: controller.signal,
    })) {
      events.push(describeEvent(event))
      controller.abort()
    }
    expect(events).toEqual(["frame <div><i>…</i></div>"])
    expect(producer.mock.calls[0]![0].aborted).toBe(true)
  })

  it("reports producer failures and invalid chunks as the final event", async () => {
    const failing = (async function* () {
      yield "export const View = () => <Big count={1} />\nconst a = 1\nconst b = 2\n"
      throw new Error("secret producer detail")
    })()
    expect(await collect(failing)).toEqual([
      "frame <b>1</b>",
      "error STREAM_ERROR",
    ])
    expect(await collect([1 as unknown as string])).toEqual([
      "error INVALID_CHUNK",
    ])
  })

  it("bounds the buffered source by maxSourceLength", async () => {
    const limits = { maxSourceLength: 64 }
    const line = "export const View = () => <Big count={1} />\n"
    // The frames before the limit do not depend on chunking.
    expect(await collect([line, line], { limits })).toEqual([
      "frame <b>1</b>",
      "error SOURCE_LIMIT",
    ])
    expect(await collect([line + line], { limits })).toEqual([
      "frame <b>1</b>",
      "error SOURCE_LIMIT",
    ])
    const v = "\nexport const View=()=>null;".padEnd(64)
    expect(await collect([v, "x"], { limits })).toEqual(
      await collect([v + "x"], { limits })
    )
    const returned = vi.fn()
    const endless = {
      [Symbol.iterator]: () => ({
        next: () => ({ value: "x".repeat(40), done: false }),
        return: () => {
          returned()
          return { value: undefined, done: true as const }
        },
      }),
    }
    expect(await collect(endless, { limits })).toEqual(["error SOURCE_LIMIT"])
    expect(returned).toHaveBeenCalled()
    expect(await collect([line], { limits })).toEqual(["view <b>1</b>"])
    // An oversized chunk can preview first. Aborting on that preview ends the stream.
    const controller = new AbortController()
    const events: string[] = []
    for await (const event of streamTsxView([line + line], {
      ...options,
      limits,
      signal: controller.signal,
    })) {
      events.push(describeEvent(event))
      controller.abort()
    }
    expect(events).toEqual(["frame <b>1</b>"])
  })

  it("rejects a pending element outside the catalog before reading", async () => {
    const producer = vi.fn(() => [])
    await expect(
      streamTsxView(producer, {
        ...options,
        pending: "Nope" as "Skeleton",
      }).next()
    ).rejects.toMatchObject({ code: "INVALID_PENDING" })
    expect(producer).not.toHaveBeenCalled()
  })

  it("leaves streamed sections strict about undeclared components", async () => {
    const fence = "```"
    const events = []
    for await (const event of streamTsxSections(
      [`${fence}tsx main\nexport const View = () => <Later />\n${fence}\n`],
      { catalog, slots: ["main"] }
    )) {
      events.push(event)
    }
    expect(events.at(-1)).toMatchObject({
      type: "section-error",
      error: { code: "UNKNOWN_IDENTIFIER" },
    })
  })
})

it("links library components in frames and grants host functions only to the final view", async () => {
  const source =
    'import { Panel } from "cards";\nexport const View = () => <Panel/>;\n' +
    " ".repeat(128)
  const inert = await collect([source], {
    modules: { cards: "export const Panel = () => <Big count={3}/>" },
  })
  expect(inert).toContain("frame <b>3</b>")
  expect(inert.at(-1)).toBe("view <b>3</b>")
  const read = vi.fn(() => 4)
  const events = await collect([source], {
    modules: {
      cards:
        'import { read } from "api"; export const Panel = () => <Big count={read()}/>',
    },
    extraImports: { api: { read } },
  })
  expect(events).toContain("frame-error UNKNOWN_IMPORT")
  expect(events.at(-1)).toBe("view <b>4</b>")
  expect(read).toHaveBeenCalledTimes(1)
})
