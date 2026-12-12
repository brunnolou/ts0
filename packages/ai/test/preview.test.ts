// @vitest-environment jsdom
import { compileTsxView, defineCatalog, prop } from "@ts0/react"
import type { CatalogComponentProps } from "@ts0/react"
import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react"
import type { ReactNode } from "react"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import {
  createDomPreviewAdapter,
  createSnapdomCapture,
} from "../src/preview.js"
import type {
  CaptureFn,
  DomPreviewAdapterOptions,
  PreviewSession,
  ViewStyles,
} from "../src/preview.js"
import { createTs0ViewScriptTools } from "../src/view-script.js"
import type {
  PreviewAdapter,
  ViewDocument,
  ViewScriptOutput,
  ViewSnapshot,
} from "../src/view-script.js"
import { png } from "./images.js"

const place = {
  x: prop.optional(prop.number()),
  y: prop.optional(prop.number()),
  w: prop.optional(prop.number()),
  h: prop.optional(prop.number()),
}
const catalog = defineCatalog({
  commands: { open: {} },
  components: {
    Box: { children: true, props: place },
    Pane: {
      children: true,
      props: {
        ...place,
        contentW: prop.optional(prop.number()),
        contentH: prop.optional(prop.number()),
        ellipsis: prop.optional(prop.boolean()),
      },
    },
    Button: {
      children: true,
      props: {
        ...place,
        onPress: prop.optional(prop.action()),
        onOpen: prop.optional(prop.command(["open"])),
      },
    },
    Field: {
      props: {
        ...place,
        value: prop.string(),
        onChange: prop.action(prop.string()),
      },
    },
    Tag: {
      children: true,
      props: {
        "data-ts0-preview-node": prop.optional(prop.string()),
        "data-custom-marker": prop.optional(prop.string()),
      },
    },
    Shift: { props: { frames: prop.number() } },
    Late: { props: { ms: prop.number() } },
    Copy: {
      children: true,
      props: {
        ...place,
        textW: prop.optional(prop.number()),
        scroll: prop.optional(prop.boolean()),
      },
    },
    Block: {
      children: true,
      props: {
        ...place,
        pad: prop.optional(prop.number()),
        margin: prop.optional(prop.number()),
        textW: prop.optional(prop.number()),
        scroll: prop.optional(prop.boolean()),
        float: prop.optional(prop.boolean()),
        scale: prop.optional(prop.number()),
      },
    },
    Hidden: { children: true },
    Print: { children: true, props: { ...place, size: prop.number() } },
    Plot: {},
    Themed: {},
    Chart: {},
    Link: { children: true },
    Form: { children: true },
    Entry: {},
  },
})
type Props<
  Name extends "Box" | "Pane" | "Button" | "Field" | "Copy" | "Block" | "Print",
> = CatalogComponentProps<typeof catalog, Name>

// A host context that a preview wrap provides.
const Theme = createContext("none")

// Lays elements out at absolute preview coordinates.
function layout({
  x = 0,
  y = 0,
  w = 0,
  h = 0,
}: {
  x?: number
  y?: number
  w?: number
  h?: number
}) {
  return { position: "absolute", left: x, top: y, width: w, height: h }
}

const components = {
  Box: ({ x, y, w, h, children, ...rest }: Props<"Box">) =>
    createElement("div", { ...rest, style: layout({ x, y, w, h }) }, children),
  // Hides horizontal overflow and scrolls vertically, or with ellipsis hides
  // both and ends cut text in an ellipsis. contentW and contentH fake the
  // scroll size, which jsdom does not measure.
  Pane: ({
    x,
    y,
    w,
    h,
    contentW,
    contentH,
    ellipsis,
    children,
    ...rest
  }: Props<"Pane">) =>
    createElement(
      "section",
      {
        ...rest,
        style: {
          ...layout({ x, y, w, h }),
          overflowX: "hidden",
          overflowY: ellipsis ? "hidden" : "auto",
          ...(ellipsis && { textOverflow: "ellipsis", whiteSpace: "nowrap" }),
        },
        ref: (node: HTMLElement | null) => {
          if (node) {
            Object.defineProperties(node, {
              clientWidth: { configurable: true, value: w ?? 0 },
              clientHeight: { configurable: true, value: h ?? 0 },
              scrollWidth: { configurable: true, value: contentW ?? w ?? 0 },
              scrollHeight: { configurable: true, value: contentH ?? h ?? 0 },
            })
          }
        },
      },
      children
    ),
  Button: ({
    x,
    y,
    w,
    h,
    onPress,
    onOpen,
    children,
    ...rest
  }: Props<"Button">) =>
    createElement(
      "button",
      {
        ...rest,
        style: layout({ x, y, w, h }),
        onClick: () => {
          onPress?.()
          onOpen?.()
        },
      },
      children
    ),
  Field: ({ x, y, w, h, value, onChange, ...rest }: Props<"Field">) =>
    createElement("input", {
      ...rest,
      style: layout({ x, y, w, h }),
      value,
      onChange: (event: { target: { value: string } }) =>
        onChange(event.target.value),
    }),
  Tag: ({ children, ...rest }: { children?: ReactNode }) =>
    createElement(
      "span",
      { ...rest, style: layout({ w: 40, h: 10 }) },
      children
    ),
  Link: ({ children }: { children?: ReactNode }) =>
    createElement("a", { href: "https://example.com/" }, children),
  Form: ({ children }: { children?: ReactNode }) =>
    createElement("form", { action: "https://example.com/" }, children),
  Entry: () => createElement("input", { "data-testid": "entry" }),
  // Hides its content from sight like an sr-only class. Its content is 120px
  // wide; jsdom does not measure it.
  Hidden: ({ children }: { children?: ReactNode }) =>
    createElement(
      "span",
      {
        style: {
          ...layout({ w: 1, h: 1 }),
          overflowX: "hidden",
          overflowY: "hidden",
          clip: "rect(0, 0, 0, 0)",
        },
        ref: (node: HTMLElement | null) => {
          if (node) {
            Object.defineProperties(node, {
              clientWidth: { configurable: true, value: 1 },
              clientHeight: { configurable: true, value: 1 },
              scrollWidth: { configurable: true, value: 120 },
              scrollHeight: { configurable: true, value: 16 },
            })
          }
        },
      },
      children
    ),
  // Renders 500px wide and narrows to 300px on the given animation frame, the
  // way a chart measures its container. It marks each frame until then.
  Shift: ({ frames }: { frames: number }) => {
    const ref = useRef<HTMLDivElement>(null)
    useEffect(() => {
      let frame = 0
      let id = 0
      const tick = () => {
        frame++
        ref.current!.dataset.frame = String(frame)
        if (frame >= frames) {
          ref.current!.style.width = "300px"
          return
        }
        id = requestAnimationFrame(tick)
      }
      id = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(id)
    }, [frames])
    return createElement(
      "div",
      { ref, style: layout({ w: 500, h: 20 }) },
      "Chart"
    )
  },
  // Draws its content once, `ms` after it mounts, like a chart's entry
  // animation.
  Late: ({ ms }: { ms: number }) => {
    const ref = useRef<HTMLDivElement>(null)
    useEffect(() => {
      const id = setTimeout(() => {
        ref.current!.dataset.drawn = "true"
      }, ms)
      return () => clearTimeout(id)
    }, [ms])
    return createElement("div", { ref, style: layout({ w: 100, h: 20 }) })
  },
  // A block whose text lays out textW wide; it scrolls with scroll.
  Copy: ({ x, y, w, h, textW, scroll, children, ...rest }: Props<"Copy">) =>
    createElement(
      "div",
      {
        ...rest,
        style: {
          ...layout({ x, y, w, h }),
          overflowX: scroll ? "auto" : "visible",
        },
        ...(textW !== undefined && { "data-text-w": textW }),
      },
      children
    ),
  // An in-flow block with `pad` px of horizontal padding and `margin` px of
  // horizontal margin. Its text lays out textW wide; it scrolls with scroll
  // and floats with float. With scale, it is drawn at that scale: x, y, w and
  // h give the drawn box, and its layout width is w / scale.
  Block: ({
    x,
    y,
    w,
    h,
    pad = 0,
    margin = 0,
    textW,
    scroll,
    float,
    scale,
    children,
    ...rest
  }: Props<"Block">) =>
    createElement(
      "div",
      {
        ...rest,
        style: {
          ...layout({ x, y, w, h }),
          position: "relative",
          padding: `0 ${pad}px`,
          margin: `0 ${margin}px`,
          overflowX: scroll ? "auto" : "visible",
          float: float ? "left" : "none",
          ...(scale !== undefined && {
            transform: `scale(${scale})`,
            transformOrigin: "0 0",
          }),
        },
        ...(textW !== undefined && { "data-text-w": textW }),
        ...(scale !== undefined && {
          ref: (node: HTMLElement | null) => {
            if (node) {
              Object.defineProperty(node, "offsetWidth", {
                configurable: true,
                value: (w ?? 0) / scale,
              })
            }
          },
        }),
      },
      children
    ),
  // Text set in a `size` px font.
  Print: ({ x, y, w, h, size, children, ...rest }: Props<"Print">) =>
    createElement(
      "div",
      { ...rest, style: { ...layout({ x, y, w, h }), fontSize: `${size}px` } },
      children
    ),
  // An SVG label set in an 8px font.
  Plot: () =>
    createElement(
      "svg",
      { style: layout({ w: 100, h: 50 }) },
      createElement(
        "text",
        { style: { ...layout({ w: 40, h: 10 }), fontSize: "8px" } },
        "Axis"
      )
    ),
  Themed: () =>
    createElement("p", { style: layout({ w: 100, h: 20 }) }, useContext(Theme)),
  // Text that browsers lay out without a box.
  Chart: () =>
    createElement(
      "div",
      { style: layout({ w: 200, h: 100 }) },
      createElement("svg", null, createElement("title", null, "Revenue")),
      createElement(
        "select",
        { style: layout({ w: 80, h: 20 }) },
        createElement("option", null, "One")
      ),
      createElement("div", { style: { display: "contents" } }, "Label")
    ),
}

// jsdom has no layout: an element's box is its inline position and size.
function fakeRect(this: Element) {
  const { style } = this as HTMLElement
  const fixed = style.position === "fixed"
  return rect(
    fixed ? 0 : parseFloat(style.left) || 0,
    fixed ? 0 : parseFloat(style.top) || 0,
    parseFloat(style.width) || 0,
    parseFloat(style.height) || 0
  )
}

function rect(x: number, y: number, width: number, height: number) {
  return {
    x,
    y,
    left: x,
    top: y,
    width,
    height,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({}),
  } as DOMRect
}

// Browsers give no box to display: contents, an SVG <title> or the <option>
// of a closed <select>.
function fakeRects(this: Element) {
  const win = this.ownerDocument.defaultView!
  const boxless =
    win.getComputedStyle(this).display === "contents" ||
    this.matches("title, option")
  return (boxless ? [] : [fakeRect.call(this)]) as unknown as DOMRectList
}

// A text node fills its parent's content box, or runs `data-text-w` pixels
// wide from its left edge.
function fakeTextRects(this: Range) {
  const parent = this.startContainer.parentElement
  if (!parent) {
    return [] as unknown as DOMRectList
  }
  const box = fakeRect.call(parent)
  const style = parent.ownerDocument.defaultView!.getComputedStyle(parent)
  const left = box.left + (parseFloat(style.paddingLeft) || 0)
  const right = box.right - (parseFloat(style.paddingRight) || 0)
  const width = Number(parent.getAttribute("data-text-w") ?? right - left)
  return [rect(left, box.top, width, box.height)] as unknown as DOMRectList
}

// Gives a preview iframe the same fake layout.
function geometry(doc: Document) {
  const win = doc.defaultView!
  const { prototype } = win.Element
  // jsdom has no Range#getClientRects to spy on.
  Object.defineProperty(win.Range.prototype, "getClientRects", {
    configurable: true,
    value: fakeTextRects,
  })
  const spies = [
    vi.spyOn(prototype, "getBoundingClientRect").mockImplementation(fakeRect),
    vi.spyOn(prototype, "getClientRects").mockImplementation(fakeRects),
  ]
  return () => spies.forEach((spy) => spy.mockRestore())
}

function previewAdapter(options: Partial<DomPreviewAdapterOptions> = {}) {
  return createDomPreviewAdapter({
    components,
    setupDocument: geometry,
    ...options,
  })
}

function frameDocument() {
  return document.querySelector("iframe")!.contentDocument!
}

// The CSS of the sheets a document adopted.
function adoptedCss(doc: Document) {
  return doc.adoptedStyleSheets
    .flatMap((sheet) => Array.from(sheet.cssRules, (rule) => rule.cssText))
    .join("\n")
}

beforeAll(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    fakeRect
  )
  // jsdom constructs stylesheets but has no adoptedStyleSheets: each frame
  // document gets a plain list.
  const frameDocument = Object.getOwnPropertyDescriptor(
    HTMLIFrameElement.prototype,
    "contentDocument"
  )!
  Object.defineProperty(HTMLIFrameElement.prototype, "contentDocument", {
    ...frameDocument,
    get(this: HTMLIFrameElement) {
      const doc = frameDocument.get!.call(this) as Document | null
      if (doc && !("adoptedStyleSheets" in doc)) {
        Object.defineProperty(doc, "adoptedStyleSheets", {
          value: [],
          writable: true,
        })
      }
      return doc
    },
  })
})

afterEach(() => {
  document.body.replaceChildren()
})

const execution = { toolCallId: "test", messages: [], context: {} }
// A real 320 x 200 PNG of about 200 KB base64.
const large = png(320, 200, 150_000)

function setup(
  source: string,
  preview: PreviewAdapter,
  options: {
    limits?: { maxMemory?: number; maxFuel?: number }
    maxResultBytes?: number
  } = {}
) {
  const snapshot: ViewSnapshot = { revision: 1, source }
  const document: ViewDocument = { read: () => snapshot, commit: () => true }
  const { tools } = createTs0ViewScriptTools({
    catalog,
    document,
    preview,
    ...options,
  })
  return (script: string, signal?: AbortSignal) =>
    tools.run_view_script!.execute!(
      { source: script },
      { ...execution, ...(signal && { abortSignal: signal }) }
    ) as Promise<ViewScriptOutput>
}

// Counts sessions and their disposals.
function tracked(adapter: PreviewAdapter) {
  const sessions: PreviewSession[] = []
  const dispose = vi.fn()
  return {
    sessions,
    dispose,
    adapter: {
      async createSession() {
        const session = await adapter.createSession()
        sessions.push(session)
        const close = session.dispose.bind(session)
        session.dispose = () => {
          dispose()
          return close()
        }
        return session
      },
    },
  }
}

const viewport = { width: 320, height: 200 }

const brokenSource = `function Action(p) {
  return <Button x={p.x} y={10} w={80} h={30}>{p.label}</Button>
}
export function View() {
  return <Box x={0} y={0} w={320} h={200}>
    <Box x={0} y={50} w={500} h={20}>Wide</Box>
    <Button x={10} y={100} w={0} h={20}>Ghost</Button>
    <Action x={10} label="One" />
    <Action x={50} label="Two" />
  </Box>
}`

describe("createDomPreviewAdapter", () => {
  it("audits overflow, zero-size and overlap with resolved sources", async () => {
    const run = setup(brokenSource, previewAdapter())
    const result = await run(`
import { listElements } from "ts0:view"
import { mount, auditLayout } from "ts0:preview"
export async function run() {
  const m = await mount({ viewport: { width: 320, height: 200 } })
  const listed = await listElements({})
  const a = await auditLayout({})
  return { m, ids: listed.elements.map((e) => [e.elementId, e.line, e.name]), issues: a.issues }
}`)
    expect(result.ok).toBe(true)
    const { value } = result as { value: Record<string, unknown> }
    const ids = new Map(
      (value.ids as [string, number, string][]).map(([id, line, name]) => [
        `${line}:${name}`,
        id,
      ])
    )
    expect(value.m).toEqual({ ok: true, viewport, errors: [] })
    expect(value.issues).toEqual([
      {
        kind: "overflow-x",
        severity: "error",
        message: "<div> extends 180px past the 320px preview width.",
        selector: ":scope > div > div",
        instanceId: expect.stringMatching(/^inst_\d+$/),
        rect: { x: 0, y: 50, width: 500, height: 20 },
        text: "Wide",
        source: {
          line: 6,
          column: 5,
          expectedTag: "Box",
          elementId: ids.get("6:Box"),
        },
      },
      {
        kind: "zero-size",
        severity: "error",
        message: "<button> renders at 0px x 20px.",
        selector: ":scope > div > button:nth-of-type(1)",
        instanceId: expect.stringMatching(/^inst_\d+$/),
        rect: { x: 10, y: 100, width: 0, height: 20 },
        text: "Ghost",
        source: {
          line: 7,
          column: 5,
          expectedTag: "Button",
          elementId: ids.get("7:Button"),
        },
      },
      {
        kind: "overlap",
        severity: "error",
        message:
          "<button> overlaps :scope > div > button:nth-of-type(2) by 40px x 30px.",
        selector: ":scope > div > button:nth-of-type(3)",
        instanceId: expect.stringMatching(/^inst_\d+$/),
        rect: { x: 50, y: 10, width: 80, height: 30 },
        text: "Two",
        source: {
          line: 2,
          column: 10,
          expectedTag: "Button",
          elementId: ids.get("2:Button"),
          callSite: {
            line: 9,
            column: 5,
            expectedTag: "Action",
            elementId: ids.get("9:Action"),
          },
        },
      },
    ])
  })

  it("checks clipping only on the axis that hides content", async () => {
    const run = setup(
      `export function View() {
  return <Box w={320} h={200}>
    <Pane w={100} h={50} contentH={300}>
      <Box y={30} w={50} h={60}>Tall</Box>
    </Pane>
    <Pane y={60} w={100} h={50}>
      <Box x={80} y={60} w={50} h={20}>Wide</Box>
    </Pane>
    <Pane y={120} w={100} h={50} contentW={160}>Text</Pane>
  </Box>
}`,
      previewAdapter()
    )
    const result = await run(`
import { mount, auditLayout } from "ts0:preview"
export async function run() {
  await mount({ viewport: { width: 320, height: 200 } })
  const a = await auditLayout({})
  return a.issues.map((issue) => [issue.kind, issue.message, issue.source.line])
}`)
    expect(result).toMatchObject({
      ok: true,
      value: [
        ["clipped", "<div> extends past its clipping <section>.", 7],
        ["clipped", "<section> hides 60px x 0px of its content.", 9],
      ],
    })
  })

  it("never reports the content an sr-only element hides", async () => {
    const run = setup(
      `export function View() {
  return <Box w={320} h={200}>
    <Hidden><Box w={120} h={16}>Zone temperatures</Box></Hidden>
  </Box>
}`,
      previewAdapter()
    )
    const result = await run(`
import { mount, auditLayout } from "ts0:preview"
export async function run() {
  await mount({ viewport: { width: 320, height: 200 } })
  const a = await auditLayout({})
  return a.issues
}`)
    expect(result).toMatchObject({ ok: true, value: [] })
  })

  it("checks overlap only where controls show", async () => {
    const run = setup(
      `export function View() {
  return <Box w={320} h={200}>
    <Pane w={100} h={50} contentH={120}>
      <Button x={10} y={10} w={80} h={20}>Shown</Button>
      <Button x={10} y={60} w={80} h={30}>Scrolled</Button>
    </Pane>
    <Button x={10} y={60} w={80} h={30}>Outside</Button>
    <Button x={50} y={15} w={80} h={20}>Covering</Button>
  </Box>
}`,
      previewAdapter()
    )
    const result = await run(`
import { mount, auditLayout } from "ts0:preview"
export async function run() {
  await mount({ viewport: { width: 320, height: 200 } })
  const a = await auditLayout({})
  return a.issues.map((issue) => [issue.kind, issue.message, issue.source.line])
}`)
    expect(result).toMatchObject({
      ok: true,
      value: [
        [
          "overlap",
          "<button> overlaps :scope > div > section > button:nth-of-type(1) by 40px x 15px.",
          8,
        ],
      ],
    })
  })

  it("caps issues and answers queries", async () => {
    const adapter = previewAdapter()
    const session = await adapter.createSession()
    const view = compileTsxView(brokenSource, { catalog, jsxCallSites: true })
    await session.mount({ view, viewport })
    expect((await session.auditLayout({ maxIssues: 1 })).issues).toHaveLength(1)
    expect(await session.query("button", { limit: 1 })).toEqual({
      ok: true,
      count: 3,
      matches: [
        {
          instanceId: expect.stringMatching(/^inst_\d+$/),
          tag: "button",
          text: "Ghost",
          visible: false,
          rect: { x: 10, y: 100, width: 0, height: 20 },
          source: { line: 7, column: 5, expectedTag: "Button" },
        },
      ],
    })
    await session.dispose()
    await session.dispose()
    expect(document.body.children).toHaveLength(0)
  })

  it("leaves guest-owned marker attributes alone", async () => {
    const source = `export const View = () => <Box x={0} y={0} w={100} h={50}>
  <Tag data-ts0-preview-node="n1" data-custom-marker="n1">Hi</Tag>
</Box>`
    const view = compileTsxView(source, { catalog })
    for (const nodeAttribute of [undefined, "data-custom-marker"] as const) {
      const session = await previewAdapter({
        ...(nodeAttribute && { nodeAttribute }),
      }).createSession()
      expect(await session.mount({ view, viewport })).toMatchObject({
        ok: true,
        errors: [],
      })
      const tag = await session.query("span")
      expect(tag).toMatchObject({ matches: [{ text: "Hi" }] })
      expect(tag.ok && tag.matches[0]).not.toHaveProperty("source")
      expect(await session.query(":scope > div")).toMatchObject({
        matches: [{ source: { expectedTag: "Box" } }],
      })
      await session.dispose()
    }
    expect(document.body.innerHTML.includes("data-ts0-preview-node")).toBe(
      false
    )
    expect(() =>
      createDomPreviewAdapter({
        components,
        nodeAttribute: "data-Bad" as `data-${string}`,
      })
    ).toThrow(TypeError)
  })

  it("interacts with a stateful view through clicks, typing and dispatch", async () => {
    const source = `export const initialState = () => ({ count: 0, text: "" })
export const reducer = (state, action) =>
  action.type === "inc" ? { ...state, count: state.count + 1 }
  : action.type === "text" ? { ...state, text: action.value }
  : state
export const View = (data, state) => <Box x={0} y={0} w={320} h={200}>
  <Button x={0} y={0} w={80} h={30} onPress={{ type: "inc" }} onOpen={{ type: "open" }}>Add</Button>
  <Field x={0} y={40} w={100} h={20} value={state.text} onChange={{ type: "text" }} />
  {state.count > 0 ? <Button x={0} y={80} w={0} h={30}>Count {state.count}</Button> : null}
</Box>`
    const run = setup(source, previewAdapter())
    const result = await run(`
import { mount, auditLayout, interact, query } from "ts0:preview"
export async function run() {
  const m = await mount({ viewport: { width: 320, height: 200 } })
  const before = await auditLayout({})
  const click = await interact({ click: "button", text: "Add" })
  const after = await auditLayout({})
  const typed = await interact({ type: "input", value: "hi" })
  const more = await interact({ type: "input", value: "!", clear: false })
  const dispatched = await interact({ dispatch: { type: "inc" } })
  const label = await query("button:nth-of-type(2)")
  const missing = await interact({ click: "a" })
  const same = await interact({ key: "Enter" })
  return { m: m.state, before: before.issues.length, click, after: after.issues.map((i) => i.kind), typed, more: more.state, dispatched, label: label.matches[0].text, missing: missing.error.code, same: same.stateChanged }
}`)
    expect(result).toMatchObject({
      ok: true,
      value: {
        m: { count: 0, text: "" },
        before: 0,
        click: {
          ok: true,
          state: { count: 1, text: "" },
          stateChanged: true,
          commands: [{ type: "open" }],
          errors: [],
        },
        after: ["zero-size"],
        typed: {
          ok: true,
          state: { count: 1, text: "hi" },
          stateChanged: true,
        },
        more: { count: 1, text: "hi!" },
        dispatched: {
          ok: true,
          state: { count: 2, text: "hi!" },
          stateChanged: true,
          commands: [],
        },
        label: "Count 2",
        missing: "TARGET_NOT_FOUND",
        same: false,
      },
    })
  })

  it("reports a stateless dispatch and reducer failures", async () => {
    const session = await previewAdapter().createSession()
    const stateless = compileTsxView("export const View = () => <Box />", {
      catalog,
    })
    await session.mount({ view: stateless, viewport })
    const invalid = compileTsxView(
      'export const View = () => <Button onOpen={{ type: "close" }}>x</Button>',
      { catalog }
    )
    expect(await session.mount({ view: invalid, viewport })).toMatchObject({
      ok: true,
      errors: [{ code: "UNKNOWN_COMMAND" }],
    })
    expect(await session.interact({ dispatch: { type: "x" } })).toEqual({
      ok: false,
      commands: [],
      errors: [],
      error: {
        code: "NOT_STATEFUL",
        message: "The mounted view has no reducer.",
      },
    })
    const failing = compileTsxView(
      `export const initialState = () => 0
export const reducer = (state, action) => action.payload.missing.value
export const View = (data, state) => <Box />`,
      { catalog }
    )
    await session.mount({ view: failing, viewport })
    expect(await session.interact({ dispatch: { type: "x" } })).toMatchObject({
      ok: false,
      state: 0,
      stateChanged: false,
      errors: [{ code: "TYPE_ERROR" }],
    })
    await session.dispose()
  })

  it("keeps a large capture outside VM memory", async () => {
    const capture = vi.fn<CaptureFn>(async (_element, { label }) => ({
      ok: true,
      image: {
        id: "",
        ...(label && { label }),
        mediaType: "image/png",
        data: large,
        width: 320,
        height: 200,
      },
    }))
    const run = setup(
      "export const View = () => <Box x={0} y={0} w={320} h={200}>Hi</Box>",
      previewAdapter({ capture }),
      { limits: { maxMemory: 16_384 }, maxResultBytes: 8_192 }
    )
    const result = await run(`
import { mount, capture } from "ts0:preview"
export async function run() {
  const m = await mount({ viewport: { width: 320, height: 200 } })
  const missing = await capture({ target: "nav" })
  const c = await capture({ label: "hero" })
  return !missing.ok && missing.error.code === "TARGET_NOT_FOUND" ? c : missing
}`)
    expect(result).toMatchObject({
      ok: true,
      value: {
        ok: true,
        captureId: "cap_1",
        label: "hero",
        width: 320,
        height: 200,
      },
      captures: [
        {
          id: "cap_1",
          label: "hero",
          mediaType: "image/png",
          data: large,
        },
      ],
    })
    expect(capture.mock.calls[0]![1]).toMatchObject({
      dpr: 1,
      format: "webp",
      quality: 0.8,
      background: "#ffffff",
    })
    const session = await previewAdapter().createSession()
    expect(await session.capture()).toMatchObject({
      ok: false,
      error: { code: "CAPTURE_UNAVAILABLE" },
    })
  })

  it.each([
    ["success", "return m.ok", { ok: true, value: true }],
    [
      "fuel exhaustion",
      "const xs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]\n  let n = 0\n  for (const a of xs) { for (const b of xs) { for (const c of xs) { for (const d of xs) { for (const e of xs) { n = n + e } } } } }\n  return n",
      { ok: false, error: { code: "FUEL_EXCEEDED" } },
    ],
    [
      "abort",
      "const a = await auditLayout({})\n  return a.ok",
      { ok: false, error: { code: "TASK_ABORTED" } },
    ],
  ])("disposes the session after %s", async (kind, body, expected) => {
    const { adapter, dispose, sessions } = tracked(previewAdapter())
    const controller = new AbortController()
    const original = adapter.createSession
    adapter.createSession = async () => {
      const session = await original()
      if (kind === "abort") {
        const mount = session.mount.bind(session)
        session.mount = async (input) => {
          const reply = await mount(input)
          controller.abort()
          return reply
        }
      }
      return session
    }
    const run = setup(brokenSource, adapter, {
      limits: { maxFuel: 200_000 },
    })
    expect(
      await run(
        `import { mount, auditLayout } from "ts0:preview"
export async function run() {
  const m = await mount({})
  ${body}
}`,
        controller.signal
      )
    ).toMatchObject(expected)
    expect(sessions).toHaveLength(1)
    expect(dispose).toHaveBeenCalledOnce()
    expect(document.body.children).toHaveLength(0)
  })
})

describe("preview isolation and targets", () => {
  it("mounts in an off-screen iframe with styles and a document setup", async () => {
    const teardown = vi.fn()
    const hostSheet = new CSSStyleSheet()
    const setupDocument = vi.fn((doc: Document) => {
      doc.documentElement.lang = "en"
      doc.adoptedStyleSheets = [hostSheet]
      return teardown
    })
    const session = await createDomPreviewAdapter({
      components,
      setupDocument,
    }).createSession()
    const view = compileTsxView(
      "export const View = () => <Box x={0} y={0} w={100} h={50}>Inside</Box>",
      { catalog }
    )
    expect(
      await session.mount({
        view,
        viewport,
        styles: () => "div { color: red }",
      })
    ).toMatchObject({ ok: true, errors: [] })
    const frame = document.body.querySelector("iframe")!
    expect(frame.getAttribute("aria-hidden")).toBe("true")
    expect(frame.tabIndex).toBe(-1)
    expect(frame.style).toMatchObject({ width: "320px", height: "200px" })
    const doc = frame.contentDocument!
    expect(doc.compatMode).toBe("CSS1Compat")
    expect(setupDocument).toHaveBeenCalledExactlyOnceWith(doc)
    // A constructed sheet of the frame's realm, which a strict CSP allows.
    const [kept, guest] = doc.adoptedStyleSheets
    expect(kept).toBe(hostSheet)
    expect(guest).toBeInstanceOf(doc.defaultView!.CSSStyleSheet)
    expect(doc.querySelector("style")).toBeNull()
    expect(adoptedCss(doc)).toBe("div { color: red; }")
    expect(doc.body.textContent).toBe("Inside")
    expect(document.body.textContent).toBe("")
    expect(await session.query("div")).toMatchObject({
      count: 1,
      matches: [{ tag: "div", text: "Inside" }],
    })
    await session.mount({ view, viewport: { width: 640, height: 480 } })
    expect(frame.style.width).toBe("640px")
    expect(doc.adoptedStyleSheets).toEqual([hostSheet, guest])
    expect(adoptedCss(doc)).toBe("")
    await session.dispose()
    expect(teardown).toHaveBeenCalledOnce()
    expect(document.body.children).toHaveLength(0)
  })

  it("renders the first mount once the frame's linked stylesheets load", async () => {
    const links: HTMLLinkElement[] = []
    const session = await previewAdapter({
      setupDocument(doc) {
        geometry(doc)
        for (const href of ["/app.css", "/fonts.css"]) {
          const link = doc.createElement("link")
          link.rel = "stylesheet"
          link.href = href
          doc.head.append(link)
          links.push(link)
        }
      },
    }).createSession()
    const view = compileTsxView(`export const View = () => <Box>Styled</Box>`, {
      catalog,
    })
    let mounted = false
    const mounting = session.mount({ view, viewport })
    void mounting.then(() => {
      mounted = true
    })
    await vi.waitFor(() => expect(links).toHaveLength(2))
    links[0]!.dispatchEvent(new Event("load"))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(mounted).toBe(false)
    expect(frameDocument().body.textContent).toBe("")
    links[1]!.dispatchEvent(new Event("error"))
    expect(await mounting).toMatchObject({ ok: true, errors: [] })
    expect(frameDocument().body.textContent).toBe("Styled")
    await session.dispose()
  })

  it("places the iframe in a container and keeps guest DOM and styles inside it", async () => {
    const container = document.createElement("section")
    document.body.append(container)
    const setupDocument = vi.fn(geometry)
    const session = await previewAdapter({
      container,
      setupDocument,
    }).createSession()
    const view = compileTsxView("export const View = () => <Box>Guest</Box>", {
      catalog,
    })
    await session.mount({ view, viewport, styles: () => "p { margin: 0 }" })
    const frame = container.querySelector("iframe")!
    const doc = frame.contentDocument!
    expect(setupDocument).toHaveBeenCalledExactlyOnceWith(doc)
    expect(adoptedCss(doc)).toBe("p { margin: 0px; }")
    expect(document.querySelector("style")).toBeNull()
    expect(container.children).toHaveLength(1)
    expect(container.textContent).toBe("")
    expect(doc.body.textContent).toBe("Guest")
    await session.dispose()
    expect(container.children).toHaveLength(0)
  })

  it("fails a mount when the iframe has no document", async () => {
    const contentDocument = vi
      .spyOn(HTMLIFrameElement.prototype, "contentDocument", "get")
      .mockReturnValue(null)
    try {
      const session = await previewAdapter().createSession()
      expect(
        await session.mount({
          view: compileTsxView("export const View = () => <Box>Hi</Box>", {
            catalog,
          }),
          viewport,
        })
      ).toEqual({
        ok: false,
        error: {
          code: "PREVIEW_ISOLATION_UNAVAILABLE",
          message: "Preview iframe document is unavailable.",
        },
      })
      expect(document.body.children).toHaveLength(0)
      expect(document.body.textContent).toBe("")
      await session.dispose()
    } finally {
      contentDocument.mockRestore()
    }
  })

  it("never follows a link or submits a form", async () => {
    const prevented: string[] = []
    // Bubbling listeners run after the preview's capturing guard.
    const setupDocument = (doc: Document) => {
      for (const type of ["click", "submit"]) {
        doc.addEventListener(type, (event) => {
          prevented.push(`${type}:${event.defaultPrevented}`)
        })
      }
      return geometry(doc)
    }
    const run = setup(
      `export const View = () => <Box x={0} y={0} w={320} h={200}>
  <Link>Away</Link>
  <Form><Button>Send</Button></Form>
  <Button>Plain</Button>
</Box>`,
      previewAdapter({ setupDocument })
    )
    const result = await run(`
import { interact } from "ts0:preview"
export async function run() {
  const link = await interact({ click: "a" })
  const send = await interact({ click: "button", text: "Send" })
  const plain = await interact({ click: "button", text: "Plain" })
  return [link.ok, send.ok, plain.ok]
}`)
    expect(result).toMatchObject({ ok: true, value: [true, true, true] })
    expect(prevented).toEqual([
      "click:true",
      "click:false",
      "submit:true",
      "click:false",
    ])
  })

  it("names repeated elements by instanceId and refuses ambiguous targets", async () => {
    const source = `export const initialState = () => ({ picked: "" })
export const reducer = (state, action) => ({ picked: action.payload })
export const View = (data, state) => <Box x={0} y={0} w={320} h={200}>
  {["a", "b"].map((name) => <Button x={0} y={0} w={40} h={20} onPress={{ type: "pick", payload: name }}>Pick</Button>)}
  <Box>{state.picked}</Box>
</Box>`
    const run = setup(source, previewAdapter())
    const result = await run(`
import { query, interact } from "ts0:preview"
export async function run() {
  const q = await query("button")
  const ambiguous = await interact({ click: "button", text: "Pick" })
  const picked = await interact({ click: q.matches[1].instanceId })
  const typed = await interact({ type: "button" })
  const scrolled = await interact({ scroll: "button" })
  const keyed = await interact({ key: "Enter", target: "button" })
  const invalid = await interact({ click: "[" })
  const badQuery = await query("[")
  return { ids: q.matches.map((m) => m.instanceId), sources: q.matches.map((m) => m.source.line), ambiguous: ambiguous.error.code, picked: picked.state, scrolled: scrolled.error.code, keyed: keyed.error.code, invalid: invalid.error.code, badQuery: badQuery.error.code, typed: typed.ok }
}`)
    expect(result).toMatchObject({
      ok: true,
      value: {
        sources: [4, 4],
        ambiguous: "AMBIGUOUS_TARGET",
        picked: { picked: "b" },
        scrolled: "AMBIGUOUS_TARGET",
        keyed: "AMBIGUOUS_TARGET",
        invalid: "INVALID_SELECTOR",
        badQuery: "INVALID_SELECTOR",
        typed: false,
      },
    })
    const { ids } = (result as { value?: { ids: string[] } }).value!
    expect(new Set(ids).size).toBe(2)
  })

  it("never attributes a guest marker value to a host node", async () => {
    const source = `export const View = () => <Box x={0} y={0} w={100} h={50}>
  <Tag data-ts0-preview-node="n1">Hi</Tag>
  <Tag data-ts0-preview-node="n2"><Box>Inner</Box></Tag>
</Box>`
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView(source, { catalog, jsxCallSites: true }),
      viewport,
    })
    const spans = await session.query("span")
    expect(spans.ok && spans.matches.map((match) => match.source)).toEqual([
      undefined,
      undefined,
    ])
    const marks = Array.from(
      frameDocument().querySelectorAll("[data-ts0-preview-node]"),
      (element) => element.getAttribute("data-ts0-preview-node")
    )
    expect(marks.filter((mark) => mark!.startsWith("ts0p_"))).toHaveLength(2)
    await session.dispose()
  })

  it("bounds the audited elements", async () => {
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView(brokenSource, { catalog }),
      viewport,
    })
    expect(await session.auditLayout({ maxAuditNodes: 2 })).toMatchObject({
      ok: true,
      truncated: true,
    })
    expect(await session.auditLayout()).not.toHaveProperty("truncated")
    await session.dispose()
  })

  it("audits the edited draft without a second mount", async () => {
    const run = setup(
      "export const View = () => <Box x={0} y={0} w={320} h={200}>Hi</Box>",
      previewAdapter()
    )
    expect(
      await run(`
import { editView } from "ts0:view"
import { mount, auditLayout, query } from "ts0:preview"
export async function run() {
  const m = await mount({ viewport: { width: 320, height: 200 } })
  const before = await auditLayout({})
  const e = await editView({ edits: [{ old_string: "w={320}", new_string: "w={500}" }] })
  const after = await auditLayout({})
  const t = await editView({ edits: [{ old_string: "Hi", new_string: "Hello" }] })
  const q = await query(":scope > div")
  return [before.issues.length, after.issues.map((i) => i.kind), q.matches[0].text]
}`)
    ).toMatchObject({ ok: true, value: [0, ["overflow-x"], "Hello"] })
  })
})

describe("preview bounds and lifetimes", () => {
  it("stops the audit once the issue list is full", async () => {
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView(brokenSource, { catalog }),
      viewport,
    })
    const win = frameDocument().defaultView!
    const styles = vi.spyOn(win, "getComputedStyle")
    const capped = await session.auditLayout({ maxIssues: 1 })
    const cappedCalls = styles.mock.calls.length
    styles.mockClear()
    const all = await session.auditLayout({ maxIssues: 50 })
    expect(capped).toMatchObject({ ok: true, truncated: true })
    expect(capped.issues).toHaveLength(1)
    expect(all.issues).toHaveLength(3)
    expect(all).not.toHaveProperty("truncated")
    expect(cappedCalls).toBeLessThan(styles.mock.calls.length)
    const [issue] = all.issues
    expect(
      await session.interact({ scroll: issue!.instanceId!, left: 0 })
    ).toMatchObject({ ok: true })
    await session.dispose()
  })

  it("refuses a capture larger than maxCapturePixels before encoding", async () => {
    const capture = vi.fn<CaptureFn>()
    const session = await previewAdapter({
      capture,
      maxCapturePixels: 320 * 200,
    }).createSession()
    await session.mount({
      view: compileTsxView("export const View = () => <Box />", { catalog }),
      viewport,
    })
    expect(await session.capture({ dpr: 2 })).toMatchObject({
      ok: false,
      error: { code: "CAPTURE_TOO_LARGE" },
    })
    expect(capture).not.toHaveBeenCalled()
    capture.mockResolvedValue({
      ok: false,
      error: { code: "CAPTURE_FAILED", message: "x" },
    })
    expect(await session.capture({ dpr: 1 })).toMatchObject({
      error: { code: "CAPTURE_FAILED" },
    })
    expect(capture).toHaveBeenCalledOnce()
    await session.dispose()
    expect(() =>
      createDomPreviewAdapter({ components, maxCapturePixels: 0 })
    ).toThrow(RangeError)
  })

  it("ends instanceIds at each interaction and resets fields on remount", async () => {
    const source = `export const initialState = () => ({ count: 0 })
export const reducer = (state, action) => ({ count: state.count + 1 })
export const View = (data, state) => <Box x={0} y={0} w={320} h={200}>
  <Entry />
  <Button x={0} y={40} w={80} h={30} onPress={{ type: "inc" }}>Add {state.count}</Button>
</Box>`
    const view = compileTsxView(source, { catalog })
    const session = await previewAdapter().createSession()
    await session.mount({ view, viewport })
    // The first match of a selector.
    const first = async (selector: string) => {
      const reply = await session.query(selector)
      if (!reply.ok) {
        throw new Error(reply.error.message)
      }
      return reply.matches[0]!
    }
    const entry = await first("input")
    expect(
      await session.interact({
        type: entry.instanceId,
        value: "hi",
      })
    ).toMatchObject({ ok: true })
    const button = await first("button")
    expect(await session.interact({ click: button.instanceId })).toMatchObject({
      ok: true,
      state: { count: 1 },
      stateChanged: true,
    })
    expect(await session.interact({ click: button.instanceId })).toMatchObject({
      ok: false,
      error: { code: "STALE_INSTANCE" },
    })
    const input = () =>
      frameDocument().querySelector("input") as HTMLInputElement
    // An uncontrolled field keeps its text across state renders.
    expect(input().value).toBe("hi")
    const again = await first("button")
    expect(again.text).toBe("Add 1")
    expect(await session.interact({ click: again.instanceId })).toMatchObject({
      ok: true,
      state: { count: 2 },
    })
    // A remount starts the view and its fields over.
    expect(await session.mount({ view, viewport })).toMatchObject({
      ok: true,
      state: { count: 0 },
    })
    expect(input().value).toBe("")
    // Direct dispatch updates state in place without clearing uncontrolled fields.
    const freshInput = await first("input")
    await session.interact({ type: freshInput.instanceId, value: "kept" })
    expect(await session.interact({ dispatch: { type: "inc" } })).toMatchObject(
      { ok: true, state: { count: 1 }, stateChanged: true }
    )
    expect(input().value).toBe("kept")
    await session.dispose()
  })

  it("captures the whole view at its full content height, then restores it", async () => {
    const shown: string[] = []
    const capture = vi.fn<CaptureFn>(async (element) => {
      const { height, overflow } = (element as HTMLElement).style
      shown.push(`${height} ${overflow}`)
      return {
        ok: true,
        image: {
          id: "",
          mediaType: "image/png",
          data: "",
          width: 1,
          height: 1,
        },
      }
    })
    const session = await previewAdapter({
      capture,
      maxCapturePixels: 320 * 900,
    }).createSession()
    await session.mount({
      view: compileTsxView("export const View = () => <Box />", { catalog }),
      viewport,
    })
    const host = frameDocument().body.firstElementChild as HTMLElement
    Object.defineProperty(host, "scrollHeight", {
      configurable: true,
      value: 900,
    })
    expect(await session.capture()).toMatchObject({ ok: true })
    expect(capture.mock.calls[0]![0]).toBe(host)
    expect(shown).toEqual(["900px hidden"])
    expect([host.style.height, host.style.overflow]).toEqual(["200px", "auto"])
    // The limit applies to the unfolded box. Without a dpr, the capture
    // lowers it to fit: 317 x 892 pixels at 0.99.
    Object.defineProperty(host, "scrollHeight", {
      configurable: true,
      value: 901,
    })
    expect(await session.capture()).toMatchObject({ ok: true, dpr: 0.99 })
    expect(capture.mock.calls[1]![1]).toMatchObject({ dpr: 0.99 })
    expect(await session.capture({ dpr: 1 })).toMatchObject({
      ok: false,
      error: {
        code: "CAPTURE_TOO_LARGE",
        message: expect.stringContaining("A 320 x 901 capture at dpr 1"),
      },
    })
    expect(capture).toHaveBeenCalledTimes(2)
    expect([host.style.height, host.style.overflow]).toEqual(["200px", "auto"])
    await session.dispose()
    // Even dpr 0.01 covers more than one pixel.
    const tiny = await previewAdapter({
      capture,
      maxCapturePixels: 1,
    }).createSession()
    await tiny.mount({
      view: compileTsxView("export const View = () => <Box />", { catalog }),
      viewport,
    })
    expect(await tiny.capture()).toMatchObject({
      ok: false,
      error: {
        code: "CAPTURE_TOO_LARGE",
        message: expect.stringContaining("at dpr 0.01"),
      },
    })
    expect(capture).toHaveBeenCalledTimes(2)
    await tiny.dispose()
  })

  it("keeps each side of a capture within the image side limit", async () => {
    const capture = vi.fn<CaptureFn>(async () => ({
      ok: true,
      image: { id: "", mediaType: "image/png", data: "", width: 1, height: 1 },
    }))
    const session = await previewAdapter({ capture }).createSession()
    await session.mount({
      view: compileTsxView(
        "export const View = () => <Box x={0} y={0} w={375} h={10000} />",
        { catalog }
      ),
      viewport,
    })
    // 375 x 10000 fits the pixel budget, but 10000 is over 8192 pixels.
    expect(await session.capture({ target: ":scope > div" })).toMatchObject({
      ok: true,
      dpr: 0.81,
    })
    expect(
      await session.capture({ target: ":scope > div", dpr: 1 })
    ).toMatchObject({
      ok: false,
      error: {
        code: "CAPTURE_TOO_LARGE",
        message: expect.stringContaining(
          "is 375 x 10000 pixels; a capture can be at most 8192 pixels a side"
        ),
      },
    })
    expect(capture).toHaveBeenCalledOnce()
    await session.dispose()
  })

  it("captures one element by instanceId or selector", async () => {
    const capture = vi.fn<CaptureFn>(async () => ({
      ok: true,
      image: { id: "", mediaType: "image/png", data: "", width: 1, height: 1 },
    }))
    const session = await previewAdapter({
      capture,
      maxCapturePixels: 80 * 30,
    }).createSession()
    await session.mount({
      view: compileTsxView(
        `export const View = () => <Box x={0} y={0} w={320} h={200}>
  <Button x={0} y={0} w={80} h={30}>A</Button>
  <Button x={0} y={40} w={80} h={30}>B</Button>
</Box>`,
        { catalog }
      ),
      viewport,
    })
    expect(await session.capture({ target: "button" })).toMatchObject({
      ok: false,
      error: { code: "AMBIGUOUS_TARGET" },
    })
    expect(await session.capture({ target: "nav" })).toMatchObject({
      ok: false,
      error: { code: "TARGET_NOT_FOUND" },
    })
    const found = await session.query("button")
    const second = found.ok ? found.matches[1]!.instanceId : ""
    expect(await session.capture({ target: second, label: "b" })).toMatchObject(
      { ok: true }
    )
    const [element, options] = capture.mock.calls[0]!
    expect(element.textContent).toBe("B")
    expect(options).toMatchObject({ label: "b", dpr: 1 })
    expect(options).not.toHaveProperty("target")
    expect(
      await session.capture({ target: "button:nth-of-type(1)", dpr: 2 })
    ).toMatchObject({
      ok: false,
      error: {
        code: "CAPTURE_TOO_LARGE",
        message: expect.stringContaining("A 80 x 30 capture at dpr 2"),
      },
    })
    expect(capture).toHaveBeenCalledOnce()
    // A target over the budget without a dpr fits: 61 x 38 pixels at 0.19.
    expect(await session.capture({ target: ":scope > div" })).toMatchObject({
      ok: true,
      dpr: 0.19,
    })
    await session.dispose()
  })

  it("flattens each capture onto the nearest opaque background", async () => {
    const capture = vi.fn<CaptureFn>(async () => ({
      ok: true,
      image: { id: "", mediaType: "image/png", data: "", width: 1, height: 1 },
    }))
    const session = await previewAdapter({
      capture,
      setupDocument(doc) {
        const style = doc.createElement("style")
        style.textContent = `body { background-color: rgb(1, 2, 3) }
button { background-color: rgba(0, 0, 0, 0.5) }
button:nth-of-type(2) { background-color: rgb(4, 5, 6) }`
        doc.head.append(style)
        return geometry(doc)
      },
    }).createSession()
    await session.mount({
      view: compileTsxView(
        `export const View = () => <Box x={0} y={0} w={320} h={200}>
  <Button x={0} y={0} w={80} h={30}>A</Button>
  <Button x={0} y={40} w={80} h={30}>B</Button>
</Box>`,
        { catalog }
      ),
      viewport,
    })
    await session.capture()
    await session.capture({ target: "button:nth-of-type(1)" })
    await session.capture({ target: "button:nth-of-type(2)" })
    expect(capture.mock.calls.map(([, { background }]) => background)).toEqual([
      "rgb(1, 2, 3)",
      "rgb(1, 2, 3)",
      "rgb(4, 5, 6)",
    ])
    await session.dispose()
  })

  it("cleans up iframe when setupDocument throws, checks measured capture size, and sets truncated on final-pair overlap", async () => {
    let failOnce = true
    const session = await createDomPreviewAdapter({
      components,
      setupDocument: () => {
        if (failOnce) {
          failOnce = false
          throw new Error("boom")
        }
      },
    }).createSession()
    const simpleView = compileTsxView("export const View = () => <Box />", {
      catalog,
    })
    expect(await session.mount({ view: simpleView, viewport })).toMatchObject({
      ok: false,
      error: { code: "PREVIEW_SETUP_FAILED", message: "boom" },
    })
    expect(document.querySelectorAll("iframe")).toHaveLength(0)
    // Subsequent mount retries cleanly.
    expect(await session.mount({ view: simpleView, viewport })).toMatchObject({
      ok: true,
    })
    await session.dispose()

    // Measured capture element larger than requested viewport fails maxCapturePixels.
    const capture = vi.fn<CaptureFn>()
    const sized = await createDomPreviewAdapter({
      components,
      capture,
      maxCapturePixels: 100,
    }).createSession()
    await sized.mount({ view: simpleView, viewport: { width: 10, height: 10 } })
    const hostEl = frameDocument().body.firstElementChild as HTMLElement
    vi.spyOn(hostEl, "getBoundingClientRect").mockReturnValue(
      rect(0, 0, 15, 15)
    )
    expect(await sized.capture({ dpr: 1 })).toMatchObject({
      ok: false,
      error: { code: "CAPTURE_TOO_LARGE" },
    })
    expect(capture).not.toHaveBeenCalled()
    await sized.dispose()

    // Overlap filling maxIssues on the final pair still reports truncated: true.
    const overlapSource = `export const View = () => <Box x={0} y={0} w={320} h={200}>
  <Button x={10} y={10} w={80} h={30}>A</Button>
  <Button x={20} y={15} w={80} h={30}>B</Button>
</Box>`
    const overlapSession = await previewAdapter().createSession()
    await overlapSession.mount({
      view: compileTsxView(overlapSource, { catalog }),
      viewport,
    })
    expect(await overlapSession.auditLayout({ maxIssues: 1 })).toMatchObject({
      ok: true,
      truncated: true,
      issues: [expect.objectContaining({ kind: "overlap" })],
    })
    await overlapSession.dispose()
  })

  it("names an aliased element by its source spelling for edits", async () => {
    const source = `import { Box, Button as Action } from "${catalog.module}"
export const View = () => <Box x={0} y={0} w={320} h={200}>
  <Action x={10} y={10} w={0} h={20}>Go</Action>
</Box>`
    const snapshot = { revision: 1, source }
    const commit = vi.fn<ViewDocument["commit"]>(() => true)
    const { tools } = createTs0ViewScriptTools({
      catalog,
      document: { read: () => snapshot, commit },
      preview: previewAdapter(),
    })
    const result = await tools.run_view_script!.execute!(
      {
        source: `import { editElement, commit } from "ts0:view"
import { auditLayout, query } from "ts0:preview"
export async function run() {
  const a = await auditLayout({})
  const q = await query("button")
  const s = a.issues[0].source
  const e = await editElement({ elementId: s.elementId, expected_tag: s.expectedTag, action: "set_prop", prop: "w", value: 40 })
  const c = await commit()
  return [s.expectedTag, q.matches[0].source.expectedTag, e.ok, c.ok]
}`,
      },
      execution
    )
    expect(result).toMatchObject({
      ok: true,
      committed: true,
      value: ["Action", "Action", true, true],
    })
    expect(commit.mock.calls[0]![1].source).toContain(
      "<Action x={10} y={10} w={40} h={20}>"
    )
  })

  it("reports render errors instead of auditing a failed render", async () => {
    const run = setup(
      'export const View = () => <Button onOpen={{ type: "close" }}>x</Button>',
      previewAdapter()
    )
    expect(
      await run(`
import { auditLayout, query } from "ts0:preview"
export async function run() {
  const a = await auditLayout({})
  const q = await query("button")
  return [a.ok, a.error.code, q.error.code]
}`)
    ).toMatchObject({
      ok: true,
      value: [false, "UNKNOWN_COMMAND", "UNKNOWN_COMMAND"],
    })
  })
})

describe("preview settling", () => {
  const shift = (frames: number) =>
    compileTsxView(
      `export const View = () => <Box x={0} y={0} w={320} h={200}><Shift frames={${frames}} /></Box>`,
      { catalog }
    )

  it("audits the layout once the DOM stops changing", async () => {
    const session = await previewAdapter().createSession()
    await session.mount({ view: shift(5), viewport })
    expect(frameDocument().querySelector("[data-frame]")).toMatchObject({
      dataset: { frame: "5" },
    })
    expect(await session.auditLayout()).toMatchObject({ issues: [] })
    await session.dispose()
  })

  it("waits out a lull before a late first change", async () => {
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView(
        "export const View = () => <Box x={0} y={0} w={320} h={200}><Late ms={50} /></Box>",
        { catalog }
      ),
      viewport,
    })
    expect(frameDocument().querySelector("[data-drawn]")).not.toBeNull()
    await session.dispose()
  })

  it("waits for running animations that end", async () => {
    const animation = (endTime: number) =>
      ({
        playState: "running",
        effect: { getComputedTiming: () => ({ endTime }) },
      }) as unknown as Animation
    let ends = 0
    const session = await previewAdapter({
      setupDocument(doc) {
        const restore = geometry(doc)
        const spinner = animation(Infinity)
        doc.getAnimations = () =>
          performance.now() < ends ? [spinner, animation(300)] : [spinner]
        return restore
      },
    }).createSession()
    const view = compileTsxView("export const View = () => <Box />", {
      catalog,
    })
    let start = performance.now()
    await session.mount({ view, viewport })
    // A spinner that repeats forever is not waited for.
    expect(performance.now() - start).toBeLessThan(1_000)
    start = performance.now()
    ends = start + 300
    await session.mount({ view, viewport })
    // 100 ms after the last frame that saw it run, at most a frame before 300.
    expect(performance.now() - start).toBeGreaterThanOrEqual(380)
    await session.dispose()
  })

  it("proceeds at the deadline and stops on abort while the DOM keeps changing", async () => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
    })
    try {
      const session = await previewAdapter().createSession()
      const start = performance.now()
      let waited = 0
      const mounted = session.mount({ view: shift(1e9), viewport })
      void mounted.then(() => {
        waited = performance.now() - start
      })
      await vi.advanceTimersByTimeAsync(3_000)
      expect(await mounted).toMatchObject({ ok: true, errors: [] })
      // Settling stops at the first frame past 2,500 ms.
      expect(waited).toBeGreaterThanOrEqual(2_500)
      expect(waited).toBeLessThan(2_520)
      expect(await session.auditLayout()).toMatchObject({
        issues: [{ kind: "overflow-x" }],
      })
      const stop = new AbortController()
      const aborted = session.mount({
        view: shift(1e9),
        viewport,
        signal: stop.signal,
      })
      await vi.advanceTimersByTimeAsync(100)
      stop.abort(new Error("stop"))
      await expect(aborted).rejects.toThrow("stop")
      await session.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("preview audit rules", () => {
  it("reports text that reaches into a padding", async () => {
    const long = `0.8282208588957052 ${"of a long label ".repeat(6)}`
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView(
        `export const View = () => <Block x={0} y={0} w={320} h={200} pad={20}>
  <Block x={20} y={0} w={280} h={20} textW={300}>{${JSON.stringify(`  ${long}\n  `)}}</Block>
  <Block x={20} y={30} w={280} h={20} textW={282}>Fits</Block>
  <Block x={20} y={60} w={280} h={20} textW={400} scroll>Scrolls</Block>
  <Block x={20} y={90} w={500} h={20}>Wide</Block>
</Block>`,
        { catalog }
      ),
      viewport,
    })
    const { issues } = await session.auditLayout()
    expect(issues.map(({ kind }) => kind)).toEqual(["overflow-x", "spill"])
    expect(issues[1]).toEqual({
      kind: "spill",
      severity: "warning",
      message: "<div> text runs 20px into the right padding of its <div>.",
      selector: ":scope > div > div:nth-of-type(1)",
      instanceId: expect.stringMatching(/^inst_\d+$/),
      rect: { x: 20, y: 0, width: 280, height: 20 },
      text: `${long.replace(/\s+/g, " ").slice(0, 79)}…`,
      source: { line: 2, column: 3, expectedTag: "Block" },
    })
    expect(issues[1]!.text).toHaveLength(80)
    expect(await session.auditLayout({ maxIssues: 1 })).toMatchObject({
      issues: [{ kind: "overflow-x" }],
      truncated: true,
    })
    await session.dispose()
  })

  it("reports a box in its parent's padding and text in its own", async () => {
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView(
        `export const View = () => <Block x={0} y={0} w={320} h={200} pad={20}>
  <Block x={10} y={0} w={200} h={20} />
  <Block x={20} y={30} w={100} h={20} pad={10} textW={90}>Chip</Block>
  <Block x={20} y={60} w={290} h={20} pad={10}>
    <Block x={30} y={60} w={290} h={20}>Row</Block>
  </Block>
</Block>`,
        { catalog }
      ),
      viewport,
    })
    const { issues } = await session.auditLayout()
    expect(
      issues.map(({ kind, message, text }) => ({ kind, message, text }))
    ).toEqual([
      {
        kind: "spill",
        message: "<div> runs 10px into the left padding of its <div>.",
        text: undefined,
      },
      {
        kind: "spill",
        message: "<div> text runs 10px into the right padding of its <div>.",
        text: "Chip",
      },
      {
        kind: "spill",
        message: "<div> runs 10px into the right padding of its <div>.",
        text: "Row",
      },
      {
        kind: "spill",
        message:
          "<div> runs 20px into the right padding of its <div> and past its border.",
        text: "Row",
      },
    ])
    await session.dispose()
  })

  it.each([
    [
      "out-of-flow boxes",
      `<Box x={0} y={0} w={40} h={20}>Badge</Box>
  <Block x={0} y={30} w={40} h={20} float>Float</Block>`,
    ],
    [
      "content a box on the way clips or scrolls, the padded one included",
      `<Block x={20} y={0} w={280} h={20} scroll>
    <Block x={20} y={0} w={400} h={20}>Scrolled</Block>
  </Block>
  <Block x={20} y={30} w={280} h={20} pad={10} scroll>
    <Block x={30} y={30} w={400} h={20}>Padded</Block>
  </Block>`,
    ],
    [
      "boxes with a negative margin on that side",
      `<Block x={0} y={0} w={320} h={20} margin={-20}>
    <Block x={0} y={0} w={320} h={20}>Bleed</Block>
  </Block>`,
    ],
  ])("never reports %s as spill", async (_, children) => {
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView(
        `export const View = () => <Block x={0} y={0} w={320} h={200} pad={20}>
  ${children}
</Block>`,
        { catalog }
      ),
      viewport,
    })
    expect(await session.auditLayout()).toMatchObject({ issues: [] })
    await session.dispose()
  })

  it("never reports nowrap text inside a scroller as spill", async () => {
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView(
        `export const View = () => <Block x={0} y={0} w={320} h={200} pad={20}>
  <Block x={20} y={0} w={280} h={40} scroll>
    <Block x={20} y={0} w={280} h={20} textW={600}>A long line that never wraps</Block>
  </Block>
</Block>`,
        { catalog }
      ),
      viewport,
    })
    expect(await session.auditLayout()).toMatchObject({ issues: [] })
    await session.dispose()
  })

  it("reports content past the left edge of the preview", async () => {
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView(
        `export const View = () => <Box x={0} y={0} w={320} h={200}>
  <Button x={-100} y={0} w={80} h={20}>Off</Button>
  <Button x={-2} y={30} w={80} h={20}>Edge</Button>
</Box>`,
        { catalog }
      ),
      viewport,
    })
    const { issues } = await session.auditLayout()
    expect(issues.map(({ kind, message }) => ({ kind, message }))).toEqual([
      {
        kind: "overflow-x",
        message:
          "<button> extends 100px past the left edge of the 320px preview.",
      },
    ])
    await session.dispose()
  })

  it("reports clipping in an ellipsis box only vertically", async () => {
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView(
        `export const View = () => <Box x={0} y={0} w={320} h={200}>
  <Pane x={0} y={0} w={100} h={20} contentW={300} ellipsis>
    <Box x={0} y={0} w={300} h={20}>A long label that ends in an ellipsis</Box>
    <Box x={0} y={30} w={100} h={20}>Below</Box>
  </Pane>
</Box>`,
        { catalog }
      ),
      viewport,
    })
    const { issues } = await session.auditLayout()
    expect(
      issues.map(({ kind, message, text }) => ({ kind, message, text }))
    ).toEqual([
      {
        kind: "clipped",
        message: "<div> extends past its clipping <section>.",
        text: "Below",
      },
    ])
    await session.dispose()
  })

  it("measures padding at the scale its box is drawn", async () => {
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView(
        `export const View = () => <Block x={0} y={0} w={160} h={100} pad={20} scale={0.5}>
  <Block x={10} y={0} w={140} h={10}>Fits</Block>
  <Block x={5} y={20} w={150} h={10}>Spills</Block>
</Block>`,
        { catalog }
      ),
      viewport,
    })
    const { issues } = await session.auditLayout()
    expect(
      issues.map(({ kind, message, text }) => ({ kind, message, text }))
    ).toEqual([
      {
        kind: "spill",
        message: "<div> runs 5px into the left padding of its <div>.",
        text: "Spills",
      },
      {
        kind: "spill",
        message: "<div> runs 5px into the right padding of its <div>.",
        text: "Spills",
      },
    ])
    await session.dispose()
  })

  it("never reports zero-size text that generates no box", async () => {
    const session = await previewAdapter().createSession()
    await session.mount({
      view: compileTsxView("export const View = () => <Chart />", { catalog }),
      viewport,
    })
    expect(await session.query("title, option")).toMatchObject({
      matches: [
        { tag: "title", text: "Revenue", visible: false },
        { tag: "option", text: "One", visible: false },
      ],
    })
    expect(await session.auditLayout()).toMatchObject({ issues: [] })
    await session.dispose()
  })
})

describe("preview text size and wrap", () => {
  const source = `export const View = () => <Box x={0} y={0} w={320} h={200}>
  <Print x={0} y={0} w={200} h={20} size={9}>Tiny <Print x={0} y={0} w={100} h={10} size={9}>nested</Print></Print>
  <Print x={0} y={30} w={200} h={20} size={12}>Fine</Print>
  <Print x={0} y={60} w={200} h={20} size={11.5}>Close</Print>
  <Print x={0} y={90} w={200} h={20} size={6}></Print>
  <Plot />
  <Hidden><Print x={0} y={0} w={100} h={10} size={8}>Skip</Print></Hidden>
</Box>`

  it("reports visible text outside svg below minFontSize", async () => {
    const session = await previewAdapter({ minFontSize: 12 }).createSession()
    await session.mount({ view: compileTsxView(source, { catalog }), viewport })
    const { issues } = await session.auditLayout()
    expect(issues).toEqual([
      {
        kind: "small-text",
        severity: "error",
        message: "<div> text is 9px, below the 12px minimum.",
        selector: ":scope > div > div:nth-of-type(1)",
        instanceId: expect.stringMatching(/^inst_\d+$/),
        rect: { x: 0, y: 0, width: 200, height: 20 },
        text: "Tiny nested",
        source: { line: 2, column: 3, expectedTag: "Print" },
      },
      expect.objectContaining({
        kind: "small-text",
        message: "<div> text is 11.5px, below the 12px minimum.",
        text: "Close",
      }),
    ])
    await session.dispose()
    // The default minimum is 11px.
    const standard = await previewAdapter().createSession()
    await standard.mount({
      view: compileTsxView(source, { catalog }),
      viewport,
    })
    expect((await standard.auditLayout()).issues).toMatchObject([
      { kind: "small-text", text: "Tiny nested" },
    ])
    await standard.dispose()
    for (const minFontSize of [0, -1, Number.NaN, Infinity]) {
      expect(() =>
        createDomPreviewAdapter({ components, minFontSize })
      ).toThrow(RangeError)
    }
  })

  it("renders each view inside the host's wrap with the frame document", async () => {
    const docs: Document[] = []
    const session = await previewAdapter({
      wrap: (view, doc) => {
        docs.push(doc)
        return createElement(Theme.Provider, { value: "host theme" }, view)
      },
    }).createSession()
    expect(
      await session.mount({
        view: compileTsxView("export const View = () => <Themed />", {
          catalog,
        }),
        viewport,
      })
    ).toMatchObject({ ok: true, errors: [] })
    expect(frameDocument().querySelector("p")!.textContent).toBe("host theme")
    expect(docs[0]).toBe(frameDocument())
    await session.dispose()
    const failing = await previewAdapter({
      wrap: () => {
        throw new Error("no provider")
      },
    }).createSession()
    expect(
      await failing.mount({
        view: compileTsxView("export const View = () => <Themed />", {
          catalog,
        }),
        viewport,
      })
    ).toMatchObject({
      ok: true,
      errors: [{ message: "Could not render the TSX view." }],
    })
    await failing.dispose()
  })
})

describe("capture byte budget", () => {
  // An image whose base64 size grows with quality and the dpr squared.
  const capture = vi.fn<CaptureFn>(
    async (_element, { dpr = 1, quality = 1 }) => ({
      ok: true,
      image: {
        id: "",
        mediaType: "image/webp",
        data: "A".repeat(Math.round(1000 * quality * dpr * dpr)),
        width: 1,
        height: 1,
      },
    })
  )
  const tried = () =>
    capture.mock.calls.map(([, { quality, dpr }]) => [quality, dpr])

  async function session() {
    capture.mockClear()
    const opened = await previewAdapter({ capture }).createSession()
    await opened.mount({
      view: compileTsxView(
        "export const View = () => <Box w={320} h={200} />",
        {
          catalog,
        }
      ),
      viewport,
    })
    return opened
  }

  it("lowers quality, then dpr, until a capture fits maxBytes", async () => {
    const preview = await session()
    expect(await preview.capture({ maxBytes: 500 })).toMatchObject({
      ok: true,
      dpr: 1,
      image: { data: "A".repeat(400) },
    })
    expect(tried()).toEqual([
      [0.8, 1],
      [0.6, 1],
      [0.4, 1],
    ])
    capture.mockClear()
    expect(await preview.capture({ maxBytes: 200 })).toMatchObject({
      ok: true,
      dpr: 0.63,
    })
    expect(tried().at(-1)).toEqual([0.4, 0.63])
    capture.mockClear()
    expect(await preview.capture({ maxBytes: 50 })).toMatchObject({
      ok: false,
      error: {
        code: "CAPTURE_TOO_LARGE",
        message: expect.stringContaining("at quality 0.4 and dpr 0.5"),
      },
    })
    expect(tried().at(-1)).toEqual([0.4, 0.5])
    capture.mockClear()
    // PNG has no quality to lower.
    expect(
      await preview.capture({ maxBytes: 500, format: "png" })
    ).toMatchObject({ ok: true, dpr: 0.71 })
    expect(tried()).toEqual([
      [0.8, 1],
      [0.8, 0.71],
    ])
    await preview.dispose()
  })

  it("takes one capture with an explicit dpr or quality, or no budget", async () => {
    const preview = await session()
    for (const options of [
      { maxBytes: 50, dpr: 1 },
      { maxBytes: 50, quality: 0.8 },
      {},
    ]) {
      capture.mockClear()
      expect(await preview.capture(options)).toMatchObject({ ok: true })
      expect(capture).toHaveBeenCalledOnce()
    }
    await preview.dispose()
  })
})

describe("preview styles", () => {
  const counter = compileTsxView(
    `export const initialState = () => ({ count: 0 })
export const reducer = (state, action) => ({ count: state.count + 1 })
export const View = (data, state) => <Box>Count {state.count}</Box>`,
    { catalog }
  )
  // The count a rendered counter tree shows.
  const countOf = (tree: unknown) =>
    Number(JSON.stringify(tree).match(/Count ","?(\d+)/)?.[1])
  const styleText = () => adoptedCss(frameDocument())
  const failed = {
    code: "STYLES_FAILED",
    category: "catalog",
    message: "The host could not compute styles for this view.",
  }

  it("reruns the hook on each render's tree and applies only the latest", async () => {
    let releaseFirst: (css: string) => void = () => {}
    const styles = vi.fn<ViewStyles>((tree) => {
      const count = countOf(tree)
      return count === 1
        ? new Promise<string>((resolve) => {
            releaseFirst = resolve
          })
        : `.c${count} {}`
    })
    const session = await previewAdapter().createSession()
    expect(
      await session.mount({ view: counter, viewport, styles })
    ).toMatchObject({ ok: true, errors: [] })
    expect(styles).toHaveBeenCalledOnce()
    expect(styles.mock.calls[0]![0]).toMatchObject({ type: "Box" })
    expect(styleText()).toBe(".c0 { }")
    // The first dispatch's styles are still pending when its interaction aborts.
    const stop = new AbortController()
    const pending = session.interact({ dispatch: { type: "inc" } }, stop.signal)
    stop.abort(new Error("stop"))
    await expect(pending).rejects.toThrow("stop")
    expect(await session.interact({ dispatch: { type: "inc" } })).toMatchObject(
      { ok: true, state: { count: 2 }, errors: [] }
    )
    expect(styleText()).toBe(".c2 { }")
    releaseFirst(".c1 {}")
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(styleText()).toBe(".c2 { }")
    expect(styles).toHaveBeenCalledTimes(3)
    await session.dispose()
  })

  it("commits each render only once its styles apply", async () => {
    const seen: string[] = []
    // Records the CSS that the first layout of each commit sees.
    const Probe = ({ children }: Props<"Box">) => {
      const ref = useRef<HTMLDivElement>(null)
      useLayoutEffect(() => {
        seen.push(adoptedCss(ref.current!.ownerDocument))
      })
      return createElement("div", { ref }, children)
    }
    const session = await previewAdapter({
      components: { ...components, Box: Probe },
    }).createSession()
    const styles = async (tree: unknown) => `.c${countOf(tree)} {}`
    await session.mount({ view: counter, viewport, styles })
    await session.interact({ dispatch: { type: "inc" } })
    expect(seen).toEqual([".c0 { }", ".c1 { }"])
    await session.dispose()
  })

  it("waits for the styles of a render that an asynchronous action starts", async () => {
    let fired = false
    // Presses itself once, a moment after it mounts.
    const Auto = ({ onPress, children }: Props<"Button">) => {
      useEffect(() => {
        if (!fired) {
          fired = true
          setTimeout(() => onPress?.(), 0)
        }
      }, [onPress])
      return createElement("button", {}, children)
    }
    const view = compileTsxView(
      `export const initialState = () => ({ count: 0 })
export const reducer = (state, action) => ({ count: state.count + 1 })
export const View = (data, state) => <Button onPress={{ type: "inc" }}>Count {state.count}</Button>`,
      { catalog }
    )
    let release: (() => void) | undefined
    const styles = vi.fn<ViewStyles>((tree) =>
      countOf(tree) === 0
        ? ".c0 {}"
        : new Promise((resolve) => {
            release = () => resolve(".c1 {}")
          })
    )
    const session = await previewAdapter({
      components: { ...components, Button: Auto },
    }).createSession()
    let mounted = false
    const mounting = session.mount({ view, viewport, styles })
    void mounting.then(() => {
      mounted = true
    })
    await vi.waitFor(() => expect(release).toBeDefined())
    // Long enough for the DOM to settle; the mount still waits for styles.
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(mounted).toBe(false)
    release!()
    expect(await mounting).toMatchObject({
      ok: true,
      state: { count: 1 },
      errors: [],
    })
    expect(styleText()).toBe(".c1 { }")
    await session.dispose()
  })

  it("reports a refusal as a render error on mount and after an interaction", async () => {
    const refusal = { code: "INVALID_CLASS", message: 'Unknown class "x".' }
    const styles = vi.fn<ViewStyles>(async (tree) =>
      countOf(tree) === 0 ? ".ok {}" : refusal
    )
    const session = await previewAdapter().createSession()
    expect(
      await session.mount({ view: counter, viewport, styles })
    ).toMatchObject({ ok: true, errors: [] })
    expect(styleText()).toBe(".ok { }")
    expect(await session.interact({ dispatch: { type: "inc" } })).toMatchObject(
      {
        ok: false,
        state: { count: 1 },
        errors: [{ ...refusal, category: "catalog" }],
      }
    )
    expect(styleText()).toBe("")
    expect(
      await session.mount({
        view: counter,
        viewport,
        state: { count: 3 },
        styles,
      })
    ).toEqual({
      ok: true,
      viewport,
      state: { count: 3 },
      errors: [{ ...refusal, category: "catalog" }],
    })
    await session.dispose()
  })

  it.each([
    [
      "throws",
      () => {
        throw new Error("host secret")
      },
    ],
    ["rejects", () => Promise.reject(new Error("host secret"))],
    ["returns a number", () => 42],
    ["returns a lowercase code", () => ({ code: "bad", message: "x" })],
    ["returns an empty message", () => ({ code: "BAD", message: "" })],
    [
      "returns an oversized message",
      () => ({ code: "BAD", message: "é".repeat(2049) }),
    ],
    [
      "returns a throwing getter",
      () => ({
        code: "BAD",
        get message(): string {
          throw new Error("host secret")
        },
      }),
    ],
  ])("refuses with a fixed reason when the hook %s", async (_case, hook) => {
    const session = await previewAdapter().createSession()
    const reply = await session.mount({
      view: counter,
      viewport,
      styles: hook as unknown as ViewStyles,
    })
    expect(reply).toMatchObject({ ok: true, errors: [failed] })
    expect(JSON.stringify(reply)).not.toContain("host secret")
    await session.dispose()
  })
})

describe("createSnapdomCapture", () => {
  function element() {
    const host = document.createElement("div")
    host.style.width = "100px"
    host.style.height = "50px"
    host.append(document.createElement("img"))
    return host
  }

  it("falls back from webp to jpeg and strips the data URL prefix", async () => {
    const snapdom = vi.fn(async () => ({
      toWebp: async () => ({ src: "data:image/png;base64,UE5H" }),
      toJpg: async () => ({
        src: "data:image/jpeg;base64,SlBFRw==",
        naturalWidth: 200,
        naturalHeight: 100,
      }),
      skippedAssets: 2,
    }))
    const capture = createSnapdomCapture(snapdom, { useProxy: "/proxy?url=" })
    expect(await capture(element(), { label: "a", dpr: 2 })).toEqual({
      ok: true,
      image: {
        id: "snap_1",
        label: "a",
        mediaType: "image/jpeg",
        data: "SlBFRw==",
        width: 200,
        height: 100,
        skippedAssets: 3,
      },
    })
    expect(snapdom.mock.calls[0]).toMatchObject([
      expect.any(HTMLElement),
      { dpr: 2, scale: 1, embedFonts: true, useProxy: "/proxy?url=" },
    ])
  })

  it("flattens the capture onto the background it is given", async () => {
    const snapdom = vi.fn(() => "data:image/png;base64,UE5H")
    const capture = createSnapdomCapture(snapdom)
    await capture(element(), { background: "rgb(1, 2, 3)" })
    expect(snapdom.mock.calls[0]).toMatchObject([
      expect.any(HTMLElement),
      { backgroundColor: "rgb(1, 2, 3)" },
    ])
  })

  it("accepts a data URL and sizes it from the element", async () => {
    const capture = createSnapdomCapture(() => "data:image/png;base64,UE5H")
    expect(await capture(element(), { format: "png" })).toMatchObject({
      ok: true,
      image: { mediaType: "image/png", data: "UE5H", width: 100, height: 50 },
    })
  })

  it("never throws", async () => {
    const throwing = createSnapdomCapture(() => {
      throw new Error("tainted canvas")
    })
    expect(await throwing(element(), {})).toEqual({
      ok: false,
      error: { code: "CAPTURE_FAILED", message: "tainted canvas" },
    })
    const empty = createSnapdomCapture(() => ({ src: "blob:x" }))
    expect(await empty(element(), {})).toMatchObject({
      ok: false,
      error: { code: "CAPTURE_FAILED" },
    })
  })
})

describe("preview render failures and interaction targets", () => {
  const stateful = `export const initialState = () => ({ text: "" })
export const reducer = (state, action) => ({
  text: action.payload === undefined ? action.value : action.payload,
})
export const View = (data, state) => <Box x={0} y={0} w={320} h={200}>
  <Field x={0} y={0} w={100} h={20} value={state.text} onChange={{ type: "text" }} />
  <Button x={0} y={40} w={80} h={30} onPress={{ type: "text", payload: "pressed" }}>Go</Button>
</Box>`

  // A Field that throws while it renders the value "boom".
  const fragile = {
    ...components,
    Field: (props: Props<"Field">) => {
      if (props.value === "boom") {
        throw new Error("boom")
      }
      return components.Field(props)
    },
  }

  it("reports a registered component that throws as a failed render", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {})
    const view = compileTsxView(stateful, { catalog })
    const session = await previewAdapter({
      components: fragile,
    }).createSession()
    expect(
      await session.mount({ view, viewport, state: { text: "boom" } })
    ).toMatchObject({ ok: true, errors: [{ code: expect.any(String) }] })
    expect(await session.mount({ view, viewport })).toMatchObject({
      ok: true,
      errors: [],
    })
    expect(
      await session.interact({ type: "input", value: "boom" })
    ).toMatchObject({ ok: false, errors: [{ code: expect.any(String) }] })
    // A new state renders the tree again.
    expect(
      await session.interact({ dispatch: { type: "text", value: "fine" } })
    ).toMatchObject({ ok: true, errors: [], state: { text: "fine" } })
    expect(frameDocument().querySelector("input")!.value).toBe("fine")
    await session.dispose()
    quiet.mockRestore()
  })

  it("reports a failed rerender to later audits, queries and captures", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {})
    const run = setup(stateful, previewAdapter({ components: fragile }))
    const result = await run(`
import { auditLayout, interact, query, capture, mount } from "ts0:preview"
export async function run() {
  const clean = await auditLayout({})
  const typed = await interact({ type: "input", value: "boom" })
  const a = await auditLayout({})
  const q = await query("input")
  const c = await capture({})
  const m = await mount({})
  const after = await auditLayout({})
  return [clean.ok, typed.ok, a.ok, q.ok, c.ok, m.ok, after.ok]
}`)
    quiet.mockRestore()
    expect(result).toMatchObject({
      ok: true,
      value: [true, false, false, false, false, true, true],
    })
  })

  it("ignores an action callback kept from an earlier mount", async () => {
    let kept: (() => unknown) | undefined
    const keeping = {
      ...components,
      Button: (props: Props<"Button">) => {
        kept ??= props.onPress
        return components.Button(props)
      },
    }
    const view = compileTsxView(stateful, { catalog })
    const session = await previewAdapter({
      components: keeping,
    }).createSession()
    await session.mount({ view, viewport })
    const stale = kept!
    await session.mount({ view, viewport })
    expect(stale()).toBe(false)
    // An unchanged state reports the reducer's own result only.
    expect(
      await session.interact({ dispatch: { type: "text", value: "" } })
    ).toMatchObject({ ok: true, state: { text: "" }, stateChanged: false })
    await session.dispose()
  })

  it("types without moving focus and keys the last target", async () => {
    const view = compileTsxView(stateful, { catalog })
    const session = await previewAdapter().createSession()
    await session.mount({ view, viewport })
    const keyed: string[] = []
    frameDocument().addEventListener("keydown", (event) =>
      keyed.push((event.target as Element).tagName.toLowerCase())
    )
    const outer = document.activeElement
    expect(
      await session.interact({ type: "input", value: "hi" })
    ).toMatchObject({ ok: true, state: { text: "hi" } })
    expect(document.activeElement).toBe(outer)
    expect(frameDocument().activeElement).toBe(frameDocument().body)
    await session.interact({ key: "Enter" })
    await session.interact({ click: "button" })
    await session.interact({ key: "Enter" })
    expect(keyed).toEqual(["input", "button"])
    await session.dispose()
  })

  it("resolves the audit's :scope selector to the preview root", async () => {
    const view = compileTsxView(stateful, { catalog })
    const session = await previewAdapter().createSession()
    await session.mount({ view, viewport })
    expect(await session.interact({ scroll: ":scope", top: 12 })).toMatchObject(
      { ok: true }
    )
    expect(frameDocument().body.firstElementChild!.scrollTop).toBe(12)
    await session.dispose()
  })
})
