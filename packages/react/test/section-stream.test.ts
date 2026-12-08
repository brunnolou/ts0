import { Ts0Error } from "@ts0/core"
import {
  act,
  createElement,
  Fragment,
  startTransition,
  StrictMode,
  Suspense,
  useState,
  type ReactNode,
} from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { prerender } from "react-dom/static"
import { expect, it, vi } from "vitest"
import {
  actionFor,
  compileTsxView,
  defineCatalog,
  prop,
  resolveDashboardSlots,
  SectionStream,
  serializeTree,
  Ts0View,
  type RenderErrorInfo,
} from "../src/index.js"

class TestNode {
  parentNode: TextContainer | null = null

  constructor(
    readonly nodeType: 3 | 8,
    public nodeValue: string
  ) {}

  get data(): string {
    return this.nodeValue
  }

  get nextSibling(): TestNode | null {
    return this.parentNode?.sibling(this, 1) ?? null
  }

  get previousSibling(): TestNode | null {
    return this.parentNode?.sibling(this, -1) ?? null
  }
}

class TestDocument extends EventTarget {
  readonly defaultView = { HTMLIFrameElement: class {} }
  readonly activeElement = null

  createTextNode(value: string): TestNode {
    return new TestNode(3, value)
  }
}

// Text-only components need text nodes and React's hydration comments.
class TextContainer extends EventTarget {
  readonly nodeType = 1
  readonly tagName = "DIV"
  readonly ownerDocument = new TestDocument()
  private readonly children: TestNode[] = []

  get firstChild(): TestNode | null {
    return this.children[0] ?? null
  }

  sibling(node: TestNode, offset: number): TestNode | null {
    return this.children[this.children.indexOf(node) + offset] ?? null
  }

  get textContent(): string {
    return this.children
      .filter((node) => node.nodeType === 3)
      .map((node) => node.nodeValue)
      .join("")
  }

  set textContent(value: string) {
    for (const child of this.children) {
      child.parentNode = null
    }
    this.children.length = 0
    if (value) {
      this.appendChild(this.ownerDocument.createTextNode(value))
    }
  }

  appendChild(node: TestNode): void {
    node.parentNode = this
    this.children.push(node)
  }

  insertBefore(node: TestNode, before: TestNode): void {
    node.parentNode = this
    this.children.splice(this.children.indexOf(before), 0, node)
  }

  removeChild(node: TestNode): void {
    this.children.splice(this.children.indexOf(node), 1)
    node.parentNode = null
  }

  loadMarkup(markup: string): void {
    for (const [part] of markup.matchAll(/<!--.*?-->|[^<]+/g)) {
      this.appendChild(
        part.startsWith("<!--")
          ? new TestNode(8, part.slice(4, -3))
          : this.ownerDocument.createTextNode(part)
      )
    }
  }
}

async function withRoot(
  test: (root: Root, container: TextContainer) => Promise<void>,
  hydration?: {
    markup: string
    element: ReactNode
    onRecoverableError: (error: unknown) => void
  }
): Promise<void> {
  const container = new TextContainer()
  vi.stubGlobal("window", container.ownerDocument.defaultView)
  vi.stubGlobal("document", container.ownerDocument)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  let root: Root | undefined
  try {
    const element = container as unknown as HTMLElement
    if (hydration) {
      container.loadMarkup(hydration.markup)
      await act(() => {
        root = hydrateRoot(element, hydration.element, {
          onRecoverableError: hydration.onRecoverableError,
        })
      })
    } else {
      root = createRoot(element)
    }
    if (root === undefined) {
      throw new Error("Expected a React root.")
    }
    await test(root, container)
  } finally {
    try {
      await act(() => root?.unmount())
    } finally {
      vi.unstubAllGlobals()
    }
  }
}

const components = {
  Text: ({ children }: { children?: ReactNode }) => children,
}
const catalog = defineCatalog({ components: { Text: { children: true } } })
const fence = "```"

function frame(id: string, source: string): string {
  return `${fence}jsx ${id}\n${source}\n${fence}\n`
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle
    reject = fail
  })
  return { promise, resolve, reject }
}

function resource<T>(promise: Promise<T>): () => T {
  let state: { value: T } | { error: unknown } | undefined
  void promise.then(
    (value) => {
      state = { value }
    },
    (error) => {
      state = { error }
    }
  )
  return () => {
    if (state === undefined) {
      throw promise
    }
    if ("error" in state) {
      throw state.error
    }
    return state.value
  }
}

const resourceSource =
  'import { read } from "host"\nexport const View = data => <Text>{read(data.label)}</Text>'

const counterCatalog = defineCatalog({
  components: {
    Counter: {
      children: true,
      props: { onStep: prop.action(prop.number()), onReport: prop.command() },
    },
  },
  commands: { report: {} },
})
type CounterProps = {
  readonly children?: ReactNode
  readonly onStep: (value: number) => void
  readonly onReport: () => void
}

function compileCounter(initial: string) {
  return compileTsxView(
    `export const initialState = data => ${initial}
      export function reducer(state, action) {
        if (action.value === -1) { return null.bad }
        if (action.value === -2) { return undefined }
        if (action.value === -3) { return "x".repeat(65537) }
        return state + action.value
      }
      export function View(data, state) {
        if (state === 99) { return <unknown /> }
        return <Counter onStep={{type: "step"}} onReport={{type: "report"}}>{data?.label}:{String(state)}</Counter>
      }`,
    { catalog: counterCatalog }
  )
}

it.each([0, false, null])(
  "restores falsy state %s on the server",
  (defaultState) => {
    const view = compileCounter("5")
    const components = { Counter: ({ children }: CounterProps) => children }
    expect(
      renderToString(createElement(Ts0View, { view, defaultState, components }))
    ).toContain(String(defaultState))
  }
)

it("keeps local state across data changes and separates mounts under StrictMode", async () => {
  const view = compileCounter("data.start")
  const A = vi.fn(({ children }: CounterProps) => children)
  const B = vi.fn(({ children }: CounterProps) => children)
  const onStateChange = vi.fn()
  const onAction = vi.fn()
  const onCommand = vi.fn().mockReturnValue(false)
  const draw = (label: string, defaultState: number) =>
    createElement(
      StrictMode,
      null,
      createElement(Ts0View, {
        view,
        data: { label, start: 5 },
        defaultState,
        components: { Counter: A },
        onStateChange,
        onAction,
        onCommand,
      }),
      createElement(Ts0View, {
        view,
        data: { label: "second", start: 8 },
        components: { Counter: B },
      })
    )
  await withRoot(async (root, container) => {
    await act(() => root.render(draw("first", 0)))
    expect(container.textContent).toBe("first:0second:8")
    expect(onStateChange).not.toHaveBeenCalled()
    const { onStep: step, onReport } = A.mock.lastCall![0]
    expect(onReport()).toBe(false)
    expect(B.mock.lastCall![0].onReport()).toBe(false)
    expect(onStateChange).not.toHaveBeenCalled()
    await act(() => {
      step(1)
      step(1)
      step(0)
    })
    expect(onStateChange.mock.calls.map(([state]) => state)).toEqual([1, 2, 2])
    expect(onAction).toHaveBeenCalledTimes(3)
    const origin = onCommand.mock.calls[0][1]
    expect(onCommand).toHaveBeenCalledExactlyOnceWith(
      { type: "report" },
      {
        prop: "onReport",
        node: expect.objectContaining({
          type: "Counter",
          children: ["first", ":", "0"],
        }),
      }
    )
    expect(onAction).toHaveBeenNthCalledWith(
      1,
      { type: "step", value: 1 },
      { prop: "onStep", node: origin.node }
    )
    expect(onAction.mock.calls[0][1].node).toBe(origin.node)
    expect(onStateChange.mock.invocationCallOrder[0]).toBeLessThan(
      onAction.mock.invocationCallOrder[0]!
    )
    await act(() => root.render(draw("changed", 25)))
    expect(container.textContent).toBe("changed:2second:8")
    await act(() => B.mock.lastCall![0].onStep(1))
    expect(container.textContent).toBe("changed:2second:9")
    expect(onStateChange).toHaveBeenCalledTimes(3)
  })
})

it("retires callbacks across replacement, returning revisions, and unmount", async () => {
  const a = compileCounter("10")
  const b = compileCounter("20")
  const stateless = compileTsxView('export const View = () => "stateless"', {
    catalog: counterCatalog,
  })
  const Counter = vi.fn(({ children }: CounterProps) => children)
  const onStateChange = vi.fn()
  const onAction = vi.fn()
  const onError = vi.fn()
  const draw = (view: typeof a) =>
    createElement(Ts0View, {
      view,
      components: { Counter },
      defaultState: 4,
      onStateChange,
      onAction,
      onError,
    })
  await withRoot(async (root, container) => {
    await act(() => root.render(draw(a)))
    expect(container.textContent).toBe(":4")
    const originalA = Counter.mock.lastCall![0].onStep
    await act(() => root.render(draw(b)))
    expect(container.textContent).toBe(":20")
    const oldB = Counter.mock.lastCall![0].onStep
    await act(() => root.render(draw(a)))
    expect(container.textContent).toBe(":10")
    originalA(-1)
    oldB(1)
    expect(onAction).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
    const secondA = Counter.mock.lastCall![0].onStep
    await act(() => root.render(draw(stateless)))
    expect(container.textContent).toBe("stateless")
    await act(() => root.render(draw(a)))
    expect(container.textContent).toBe(":10")
    secondA(1)
    expect(onStateChange).not.toHaveBeenCalled()
    const current = Counter.mock.lastCall![0].onStep
    await act(() => current(1))
    expect(container.textContent).toBe(":11")
    await act(() => root.render(null))
    current(1)
    expect(onStateChange).toHaveBeenCalledOnce()

    await act(() => root.render(draw(stateless)))
    await act(() => root.render(draw(a)))
    expect(container.textContent).toBe(":10")
  })
})

it("preserves the visible revision when a suspended replacement is abandoned or accepted", async () => {
  const a = compileCounter("0")
  const b = compileCounter("10")
  const pending = deferred<void>()
  const read = resource(pending.promise)
  const Counter = vi.fn(({ children }: CounterProps) => children)
  const PendingCounter = vi.fn(({ children }: CounterProps) => {
    read()
    return children
  })
  const onStateChange = vi.fn()
  const draw = (pending: boolean, label: string) =>
    createElement(
      Suspense,
      { fallback: "[waiting]" },
      createElement(Ts0View, {
        view: pending ? b : a,
        data: { label },
        components: { Counter: pending ? PendingCounter : Counter },
        onStateChange,
      })
    )
  await withRoot(async (root, container) => {
    await act(() => root.render(draw(false, "A")))
    const originalA = Counter.mock.lastCall![0].onStep
    await act(() => startTransition(() => root.render(draw(true, "B"))))
    expect(PendingCounter).toHaveBeenCalled()
    expect(container.textContent).toBe("A:0")
    await act(() => originalA(1))
    await act(() => root.render(draw(false, "still A")))
    expect(container.textContent).toBe("still A:1")
    await act(() => startTransition(() => root.render(draw(true, "B"))))
    await act(() => originalA(1))
    expect(container.textContent).toBe("still A:2")
    await act(() => pending.resolve())
    expect(container.textContent).toBe("B:10")
    originalA(1)
    expect(onStateChange.mock.calls.map(([state]) => state)).toEqual([1, 2])
    await act(() => PendingCounter.mock.lastCall![0].onStep(1))
    expect(container.textContent).toBe("B:11")
  })
})

it.each(["outer", "registry"])(
  "admits actions on reveal after initial and action suspension under %s Suspense",
  async (placement) => {
    const view = compileCounter("0")
    const first = deferred<void>()
    const second = deferred<void>()
    const readFirst = resource(first.promise)
    const readSecond = resource(second.promise)
    let step: CounterProps["onStep"]
    const Content = ({ children, onStep }: CounterProps) => {
      if (Array.isArray(children) && children.at(-1) === "1") {
        readSecond()
      } else {
        readFirst()
      }
      step = onStep
      return children
    }
    const Counter = (props: CounterProps) => {
      const content = createElement(Content, props)
      return placement === "registry"
        ? createElement(Suspense, { fallback: "[waiting]" }, content)
        : content
    }
    const onStateChange = vi.fn()
    const element = createElement(Ts0View, {
      view,
      components: { Counter },
      onStateChange,
    })
    await withRoot(async (root, container) => {
      await act(() =>
        root.render(
          placement === "outer"
            ? createElement(Suspense, { fallback: "[waiting]" }, element)
            : element
        )
      )
      expect(container.textContent).toBe("[waiting]")
      await act(() => first.resolve())
      expect(container.textContent).toBe(":0")
      expect(onStateChange).not.toHaveBeenCalled()
      await act(() => step(1))
      expect(container.textContent).toBe("[waiting]")
      expect(onStateChange).toHaveBeenCalledExactlyOnceWith(1, {
        type: "step",
        value: 1,
      })
      await act(() => second.resolve())
      expect(container.textContent).toBe(":1")
      expect(onStateChange).toHaveBeenCalledOnce()
      await act(() => step(1))
      expect(container.textContent).toBe(":2")
      expect(onStateChange).toHaveBeenLastCalledWith(2, {
        type: "step",
        value: 1,
      })
    })
  }
)

it("reports initializer and unsafe restore failures through the render error path", async () => {
  const Counter = vi.fn(({ children }: CounterProps) => children)
  const onError = vi.fn()
  const getter = vi.fn(() => 1)
  const unsafe = Object.defineProperty({}, "amount", {
    get: getter,
    enumerable: true,
  })
  await withRoot(async (root, container) => {
    const draw = (initial: string, defaultState?: typeof unsafe) =>
      createElement(Ts0View, {
        view: compileCounter(initial),
        defaultState,
        components: { Counter },
        fallback: "[failed]",
        onError,
      })
    await act(() => root.render(draw("null.bad")))
    expect(container.textContent).toBe("[failed]")
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "TYPE_ERROR" })
    )
    await act(() => root.render(null))
    await act(() => root.render(draw("0", unsafe)))
    expect(container.textContent).toBe("[failed]")
    expect(onError).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: "UNSAFE_DATA" })
    )
    expect(onError).toHaveBeenCalledTimes(2)
    expect(getter).not.toHaveBeenCalled()
    expect(Counter).not.toHaveBeenCalled()
  })
})

it("reports each failed render when two host errors have the same public message", async () => {
  const view = compileTsxView(resourceSource, {
    catalog,
    extraImports: {
      host: {
        read() {
          throw new Error("Internal resource detail")
        },
      },
    },
  })
  const onError = vi.fn()
  const draw = (data: { label: string }) =>
    createElement(Ts0View, { view, data, components, onError })
  await withRoot(async (root) => {
    const first = { label: "first" }
    await act(() => root.render(draw(first)))
    await act(() => root.render(draw(first)))
    expect(onError).toHaveBeenCalledTimes(1)
    await act(() => root.render(draw({ label: "second" })))
    const diagnostic = {
      code: "RENDER_ERROR",
      category: "runtime",
      message: "Could not render the TSX view.",
    }
    expect(onError.mock.calls).toEqual([[diagnostic], [diagnostic]])
  })
})

it("copies restored containers before retaining the state and enforces the memory limit", async () => {
  const view = compileTsxView(
    `export const initialState = () => ({ a: [], b: [] })
      export const reducer = state => state
      export const View = (_, state) => String(state.a[0]) + ":" + String(state.a === state.b)`,
    { catalog, limits: { maxMemory: 128 } }
  )
  const shared = [1]
  const defaultState = { a: shared, b: shared }
  const draw = (label: string, state = defaultState) =>
    createElement(Ts0View, {
      view,
      data: label,
      defaultState: state,
      components,
    })
  expect(() =>
    renderToString(draw("initial", { a: Array(256).fill(1), b: [] }))
  ).toThrow(expect.objectContaining({ code: "MEMORY_LIMIT" }))
  await withRoot(async (root, container) => {
    await act(() => root.render(draw("initial")))
    expect(container.textContent).toBe("1:false")
    shared[0] = 7
    await act(() => root.render(draw("revised")))
    expect(container.textContent).toBe("1:false")
  })
})

it("keeps accepted state through failed actions, observers, and catalog admission", async () => {
  const view = compileCounter("0")
  const Counter = vi.fn(({ children }: CounterProps) => children)
  const exception = new Error("storage failed")
  const onStateChange = vi.fn().mockImplementationOnce(() => {
    throw exception
  })
  const onAction = vi.fn()
  const onError = vi.fn()
  await withRoot(async (root, container) => {
    await act(() =>
      root.render(
        createElement(Ts0View, {
          view,
          components: { Counter },
          fallback: "[failed]",
          onStateChange,
          onAction,
          onError,
        })
      )
    )
    const step = Counter.mock.lastCall![0].onStep
    step(NaN)
    step(-1)
    step(-2)
    step(-3)
    expect(onError.mock.calls.map(([error]) => error.code)).toEqual([
      "INVALID_ACTION_INPUT",
      "TYPE_ERROR",
      "UNSAFE_DATA",
      "MEMORY_LIMIT",
    ])
    expect(onAction).toHaveBeenCalledTimes(3)
    expect(onStateChange).not.toHaveBeenCalled()
    expect(container.textContent).toBe(":0")
    await act(() => {
      expect(() => step(1)).toThrow(exception)
      step(98)
    })
    expect(onAction).toHaveBeenCalledTimes(5)
    expect(container.textContent).toBe("[failed]")
    expect(onStateChange.mock.calls.map(([state]) => state)).toEqual([1, 99])
    expect(onError).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: "UNKNOWN_COMPONENT" })
    )
    await act(() => step(-96))
    expect(container.textContent).toBe(":3")
    expect(onStateChange).toHaveBeenLastCalledWith(3, {
      type: "step",
      value: -96,
    })
  })
})

it("throws a failed reducer call synchronously when no error observer is present", async () => {
  const view = compileCounter("0")
  const Counter = vi.fn(({ children }: CounterProps) => children)
  const onAction = vi.fn()
  await withRoot(async (root, container) => {
    await act(() =>
      root.render(
        createElement(Ts0View, {
          view,
          components: { Counter },
          onAction,
        })
      )
    )
    expect(() => Counter.mock.lastCall![0].onStep(-1)).toThrow(
      expect.objectContaining({ code: "TYPE_ERROR" })
    )
    expect(container.textContent).toBe(":0")
    expect(onAction).toHaveBeenCalledExactlyOnceWith(
      { type: "step", value: -1 },
      { node: expect.objectContaining({ type: "Counter" }), prop: "onStep" }
    )
  })
})

it("rejects stateful compiled seeds and retains the prior live slot on rejection", async () => {
  const source = `export const initialState = () => 0
    export const reducer = state => state
    export const View = () => <Text>stateful</Text>`
  const view = compileTsxView(source, { catalog })
  if (view.initialState === undefined) {
    expect.unreachable("Expected a stateful view")
  }
  const seed = { view, tree: view.render(undefined, 0) }
  const stream = (async function* () {
    yield frame("live", "export const View = () => <Text>accepted</Text>")
    yield frame("live", source)
  })()
  const onSectionError = vi.fn()
  await withRoot(async (root, container) => {
    await act(() =>
      root.render(
        createElement(SectionStream, {
          stream,
          catalog,
          components,
          slots: ["seed", "live"],
          initialSlots: new Map([["seed", seed]]),
          errorFallback: "[failed]",
          onSectionError,
        })
      )
    )
    expect(container.textContent).toBe("[failed]accepted")
    expect(onSectionError.mock.calls).toEqual([
      ["seed", expect.objectContaining({ code: "STATEFUL_SECTION" })],
      ["live", expect.objectContaining({ code: "STATEFUL_SECTION" })],
    ])
  })
})

it.each(["mount", "update"])(
  "retries a suspended Ts0View on %s with both error props set",
  async (phase) => {
    const pending = deferred<string>()
    const read = resource(pending.promise)
    const view = compileTsxView(resourceSource, {
      catalog,
      extraImports: {
        host: { read: (label) => (label === "cached" ? "Original" : read()) },
      },
    })
    const onError = vi.fn()
    const draw = (label: string) =>
      createElement(
        Suspense,
        { fallback: "[loading]" },
        createElement(Ts0View, {
          view,
          data: { label },
          components,
          fallback: "[failed]",
          onError,
        })
      )

    await withRoot(async (root, container) => {
      if (phase === "update") {
        await act(() => root.render(draw("cached")))
        expect(container.textContent).toBe("Original")
      }
      await act(() => root.render(draw("new")))
      expect(container.textContent).toBe("[loading]")
      expect(onError).not.toHaveBeenCalled()
      await act(() => pending.resolve("Ready"))
      expect(container.textContent).toBe("Ready")
      expect(onError).not.toHaveBeenCalled()
    })
  }
)

it("prerenders a Ts0View after its resource settles", async () => {
  const started = deferred<void>()
  const pending = deferred<string>()
  const read = resource(pending.promise)
  const view = compileTsxView(resourceSource, {
    catalog,
    extraImports: {
      host: {
        read() {
          started.resolve()
          return read()
        },
      },
    },
  })
  const rendering = prerender(
    createElement(
      Suspense,
      { fallback: "[loading]" },
      createElement(Ts0View, {
        view,
        data: { label: "new" },
        components,
        fallback: "[failed]",
        onError: vi.fn(),
      })
    )
  )
  await started.promise
  pending.resolve("Ready on the server")
  const { prelude } = await rendering
  expect(await new Response(prelude).text()).toBe(
    "<!--$-->Ready on the server<!--/$-->"
  )
})

it.each([
  {
    failure: "catalog validation",
    body: "<Text extra={read()} />",
    code: "INVALID_PROP",
    message: expect.stringContaining("extra"),
  },
  {
    failure: "a rejected resource",
    body: "<Text>{read()}</Text>",
    code: "RENDER_ERROR",
    message: "Could not render the TSX view.",
  },
])(
  "reports $failure after a Ts0View suspends",
  async ({ body, code, message }) => {
    const pending = deferred<string>()
    const view = compileTsxView(
      `import { read } from "host"\nexport const View = () => ${body}`,
      { catalog, extraImports: { host: { read: resource(pending.promise) } } }
    )
    const onError = vi.fn()
    await withRoot(async (root, container) => {
      await act(() =>
        root.render(
          createElement(
            Suspense,
            { fallback: "[loading]" },
            createElement(Ts0View, {
              view,
              components,
              fallback: "[failed]",
              onError,
            })
          )
        )
      )
      expect(container.textContent).toBe("[loading]")
      expect(onError).not.toHaveBeenCalled()
      await act(() => {
        if (code === "RENDER_ERROR") {
          pending.reject(new Ts0Error("TYPE_ERROR", "Sample resource detail"))
        } else {
          pending.resolve("invalid")
        }
      })
      expect(container.textContent).toBe("[failed]")
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code, message })
      )
    })
  }
)

it("evaluates four staggered slots four times and refreshes only changed inputs", async () => {
  const slots = ["one", "two", "three", "four"]
  const writes = Array.from({ length: 6 }, () => deferred<void>())
  const evaluate = vi.fn((value) => value)
  const source = (id: string) =>
    `import { evaluate } from "host"
    export const View = data => <Text>{evaluate("${id}:" + data.label)}</Text>`
  const extraImports = { host: { evaluate } }
  const stream = (async function* () {
    for (const [index, id] of slots.entries()) {
      await writes[index].promise
      yield frame(id, source(id))
    }
    await writes[4].promise
    yield frame("one", source("one"))
    await writes[5].promise
    yield frame("two", source("updated"))
  })()
  const draw = (data: { label: string }) =>
    createElement(SectionStream, {
      stream,
      catalog,
      components,
      slots,
      data,
      extraImports,
      onCommand: () => undefined,
    })
  await withRoot(async (root, container) => {
    const data = { label: "a" }
    await act(() => root.render(draw(data)))
    for (let index = 0; index < slots.length; index++) {
      await act(() => writes[index].resolve())
      expect(evaluate).toHaveBeenCalledTimes(index + 1)
    }
    expect(container.textContent).toBe("one:atwo:athree:afour:a")
    await act(() => root.render(draw(data)))
    await act(() => writes[4].resolve())
    expect(evaluate).toHaveBeenCalledTimes(4)
    await act(() => writes[5].resolve())
    expect(evaluate).toHaveBeenCalledTimes(5)
    expect(container.textContent).toBe("one:aupdated:athree:afour:a")
    await act(() => root.render(draw({ label: "b" })))
    expect(evaluate).toHaveBeenCalledTimes(9)
    expect(container.textContent).toBe("one:bupdated:bthree:bfour:b")
  })
})

it("rebuilds Ts0View handlers without running the guest again", async () => {
  const evaluate = vi.fn()
  const controlCatalog = defineCatalog({
    components: {
      Button: {
        props: {
          onPress: prop.command(["pick"]),
          onPick: prop.action(prop.number()),
        },
      },
    },
    commands: { pick: { payload: { id: prop.number() } } },
  })
  const view = compileTsxView(
    `import { evaluate } from "host"
    export function View(data) {
      evaluate()
      return <Button onPress={{type: "pick", payload: {id: data.id}}} onPick={{type: "pick"}} />
    }`,
    { catalog: controlCatalog, extraImports: { host: { evaluate } } }
  )
  let press: (() => void) | undefined
  let pick: ((value: number) => void) | undefined
  const Button = ({
    onPress,
    onPick,
  }: {
    onPress: () => void
    onPick: (value: number) => void
  }) => {
    press = onPress
    pick = onPick
    return "Pick"
  }
  await withRoot(async (root) => {
    const first = vi.fn()
    const second = vi.fn()
    const firstAction = vi.fn()
    const secondAction = vi.fn()
    const onStateChange = vi.fn()
    const data = { id: 1 }
    await act(() =>
      root.render(
        createElement(Ts0View, {
          view,
          data,
          components: { Button },
          onCommand: first,
          onAction: firstAction,
          defaultState: 0,
          onStateChange,
        })
      )
    )
    expect(first).not.toHaveBeenCalled()
    expect(firstAction).not.toHaveBeenCalled()
    press?.()
    pick?.(4)
    await act(() =>
      root.render(
        createElement(Ts0View, {
          view,
          data,
          components: { Button },
          onCommand: second,
          onAction: secondAction,
          defaultState: false,
          onStateChange,
          onError: vi.fn(),
        })
      )
    )
    expect(second).not.toHaveBeenCalled()
    expect(secondAction).not.toHaveBeenCalled()
    press?.()
    pick?.(5)
    const node = first.mock.calls[0][1].node
    expect(node).toMatchObject({
      type: "Button",
      actions: { onPick: { type: "pick" } },
    })
    const command = { type: "pick", payload: { id: 1 } }
    expect(first).toHaveBeenCalledExactlyOnceWith(command, {
      node,
      prop: "onPress",
    })
    expect(second).toHaveBeenCalledExactlyOnceWith(command, {
      node,
      prop: "onPress",
    })
    expect(firstAction).toHaveBeenCalledExactlyOnceWith(
      { type: "pick", value: 4 },
      { node, prop: "onPick" }
    )
    expect(secondAction).toHaveBeenCalledExactlyOnceWith(
      { type: "pick", value: 5 },
      { node, prop: "onPick" }
    )
    expect(second.mock.calls[0][1].node).toBe(node)
    expect(firstAction.mock.calls[0][1].node).toBe(node)
    expect(secondAction.mock.calls[0][1].node).toBe(node)
    expect(evaluate).toHaveBeenCalledTimes(1)
    expect(onStateChange).not.toHaveBeenCalled()
  })
})

it("recompiles arrived sections without restarting an active stream on inline prop changes", async () => {
  let release!: () => void
  const tail = new Promise<void>((resolve) => {
    release = resolve
  })
  const iterator = vi.fn(async function* () {
    yield frame(
      "first",
      'import { label } from "host"\nexport const View = () => <Text>first:{label()}</Text>'
    )
    await tail
    yield frame(
      "second",
      'import { label } from "host"\nexport const View = () => <Text>second:{label()}</Text>'
    )
  })
  const stream = { [Symbol.asyncIterator]: iterator }
  const draw = (label: string) =>
    createElement(SectionStream, {
      stream,
      catalog: defineCatalog({ components: { Text: { children: true } } }),
      components,
      slots: ["first", "second"],
      limits: { maxFuel: 100 },
      extraImports: { host: { label: () => label } },
      placeholder: "[waiting]",
    })

  await withRoot(async (root, container) => {
    await act(() => root.render(draw("a")))
    expect(container.textContent).toBe("first:a[waiting]")
    await act(() => root.render(draw("b")))
    expect(container.textContent).toBe("first:b[waiting]")
    expect(iterator).toHaveBeenCalledTimes(1)
    await act(async () => release())
    expect(container.textContent).toBe("first:bsecond:b")
    expect(iterator).toHaveBeenCalledTimes(1)
  })
})

it("shows per-slot fallbacks for framing, compile, render, and missing-section errors", async () => {
  const stream = [
    "```tsx unclosed\n",
    frame("compile", "export const View = () => missing"),
    frame("render", "export const View = () => <Text extra={1} />"),
  ]
  const onSectionError = vi.fn<(id: string, error: RenderErrorInfo) => void>()
  await withRoot(async (root, container) => {
    await act(() =>
      root.render(
        createElement(SectionStream, {
          stream,
          catalog,
          components,
          slots: ["unclosed", "compile", "render", "missing"],
          placeholder: "[waiting]",
          errorFallback: (id, error) => `[${id}:${error.code}]`,
          onSectionError,
        })
      )
    )
    expect(container.textContent).toBe(
      "[unclosed:UNCLOSED_SECTION][compile:UNKNOWN_IDENTIFIER][render:INVALID_PROP][missing:MISSING_SLOT]"
    )
    expect(onSectionError.mock.calls.map(([id]) => id).sort()).toEqual([
      "compile",
      "missing",
      "render",
      "unclosed",
    ])
  })
})

it("shows a stream-level error in pending slots", async () => {
  const onSectionError = vi.fn()
  const stream = (async function* () {
    yield frame("ready", "export const View = () => <Text>Ready</Text>")
    throw new Error("Sample producer detail")
  })()
  await withRoot(async (root, container) => {
    await act(() =>
      root.render(
        createElement(SectionStream, {
          stream,
          catalog,
          components,
          slots: ["ready", "pending"],
          errorFallback: (_, error) => error.message,
          onSectionError,
        })
      )
    )
    expect(container.textContent).toBe("ReadyCould not read the TSX stream.")
    expect(onSectionError).toHaveBeenCalledExactlyOnceWith("", {
      code: "STREAM_ERROR",
      category: "stream",
      message: "Could not read the TSX stream.",
    })
  })
})

it("shows a later sibling while the first arrival is suspended", async () => {
  const pending = deferred<string>()
  const read = vi.fn(resource(pending.promise))
  const stream = [
    frame("main", resourceSource),
    frame("sibling", "export const View = () => <Text>Sibling</Text>"),
  ]
  const onSectionError = vi.fn()
  await withRoot(async (root, container) => {
    await act(() =>
      root.render(
        createElement(SectionStream, {
          stream,
          catalog,
          components,
          slots: ["main", "sibling"],
          data: { label: "new" },
          extraImports: { host: { read } },
          placeholder: "[waiting]",
          errorFallback: "[failed]",
          onSectionError,
        })
      )
    )
    expect(read).toHaveBeenCalledTimes(1)
    expect(container.textContent).toBe("[waiting]Sibling")
    const sibling = container.firstChild?.nextSibling
    await act(() => pending.resolve("Ready"))
    expect(container.textContent).toBe("ReadySibling")
    expect(container.firstChild?.nextSibling).toBe(sibling)
    expect(onSectionError).not.toHaveBeenCalled()
  })
})

it.each(["data", "compile options"] as const)(
  "retries a suspended arrival when %s change without restarting the stream",
  async (change) => {
    const never = new Promise<never>(() => undefined)
    const subscribe = vi.spyOn(never, "then")
    const read = vi.fn((label) => {
      if (label === "cached") {
        return "Ready"
      }
      throw never
    })
    const readCached = vi.fn(() => "Ready")
    const iterator = vi.fn(function* () {
      yield frame("main", resourceSource)
      yield frame("later", "export const View = () => <Text>Later</Text>")
    })
    const stream = { [Symbol.iterator]: iterator }
    const slots = ["main", "later"]
    const onSectionError = vi.fn()
    const data = { label: "pending" }
    const extraImports = { host: { read } }
    const cachedImports = { host: { read: readCached } }
    const draw = (label: string) =>
      createElement(SectionStream, {
        stream,
        catalog,
        components,
        slots,
        data: change === "data" ? { label } : data,
        extraImports:
          change === "compile options" && label === "cached"
            ? cachedImports
            : extraImports,
        placeholder: "[waiting]",
        errorFallback: "[failed]",
        onSectionError,
      })

    await withRoot(async (root, container) => {
      await act(() => root.render(draw("pending")))
      expect(container.textContent).toBe("[waiting]Later")
      expect(read).toHaveBeenCalledExactlyOnceWith("pending")
      if (change === "data") {
        await act(() => root.render(draw("still pending")))
        expect(container.textContent).toBe("[waiting]Later")
        expect(read).toHaveBeenLastCalledWith("still pending")
        expect(onSectionError).not.toHaveBeenCalled()
      }
      await act(() => root.render(draw("cached")))
      expect(container.textContent).toBe("ReadyLater")
      if (change === "data") {
        expect(read.mock.calls).toEqual([
          ["pending"],
          ["still pending"],
          ["cached"],
        ])
      } else {
        expect(readCached).toHaveBeenCalledExactlyOnceWith("pending")
      }
      expect(subscribe).toHaveBeenCalledTimes(1)
      expect(iterator).toHaveBeenCalledTimes(1)
      expect(onSectionError).not.toHaveBeenCalled()
    })
  }
)

it("does not count input changes on the same pending thenable as suspensions", async () => {
  const never = new Promise<never>(() => undefined)
  const read = vi.fn((label) => {
    if (label === "cached") {
      return "Ready"
    }
    throw never
  })
  const stream = [frame("main", resourceSource)]
  const slots = ["main"]
  const extraImports = { host: { read } }
  const onSectionError = vi.fn()
  const draw = (label: string) =>
    createElement(SectionStream, {
      stream,
      catalog,
      components,
      slots,
      data: { label },
      extraImports,
      placeholder: "[waiting]",
      errorFallback: "[failed]",
      onSectionError,
    })

  await withRoot(async (root, container) => {
    for (let i = 0; i < 70; i++) {
      await act(() => root.render(draw(`pending ${i}`)))
    }
    expect(container.textContent).toBe("[waiting]")
    expect(read).toHaveBeenCalledTimes(70)
    await act(() => root.render(draw("cached")))
    expect(container.textContent).toBe("Ready")
    expect(onSectionError).not.toHaveBeenCalled()
  })
})

it("keeps the accepted view mounted while a revision suspends and after it fails", async () => {
  const bad = deferred<void>()
  const pending = deferred<string>()
  const repaired = deferred<void>()
  const read = vi.fn(resource(pending.promise))
  const catalog = defineCatalog({
    components: {
      Text: {
        children: true,
        props: {
          onPick: prop.optional(prop.action(prop.number())),
          onInspect: prop.optional(prop.command()),
        },
      },
    },
    commands: { inspect: {} },
  })
  const Text = vi.fn(
    ({
      children,
    }: {
      children?: ReactNode
      onPick?: (value: number) => void
      onInspect?: () => void
    }) => children
  )
  const components = { Text }
  const onAction = vi.fn()
  const onCommand = vi.fn()
  const stream = (async function* () {
    yield frame(
      "main",
      'export const View = () => <Text onPick={{type: "first"}} onInspect={{type: "inspect"}}>First</Text>'
    )
    await bad.promise
    yield frame(
      "main",
      'import { read } from "host"\nexport const View = () => <Text extra={read()} />'
    )
    await repaired.promise
    yield frame(
      "main",
      'export const View = () => <Text onPick={{type: "last"}}>Last</Text>'
    )
  })()
  const onSectionError = vi.fn()
  await withRoot(async (root, container) => {
    await act(() =>
      root.render(
        createElement(SectionStream, {
          stream,
          catalog,
          components,
          slots: ["main"],
          extraImports: { host: { read } },
          placeholder: "[waiting]",
          errorFallback: "[failed]",
          onAction,
          onCommand,
          onSectionError,
        })
      )
    )
    expect(container.textContent).toBe("First")
    const original = container.firstChild
    await act(() => bad.resolve())
    expect(read).toHaveBeenCalledTimes(1)
    expect(container.textContent).toBe("First")
    expect(container.firstChild).toBe(original)
    expect(onSectionError).not.toHaveBeenCalled()
    expect(onAction).not.toHaveBeenCalled()
    const first = Text.mock.lastCall![0]
    expect(() => Reflect.apply(first.onPick!, undefined, ["invalid"])).toThrow(
      expect.objectContaining({ code: "INVALID_ACTION_INPUT" })
    )
    expect(first.onPick!(1)).toBe(true)
    expect(first.onInspect!()).toBe(true)
    const firstNode = onAction.mock.calls[0][1].node
    expect(firstNode.children).toEqual(["First"])
    expect(onAction).toHaveBeenCalledExactlyOnceWith(
      { type: "first", value: 1 },
      { node: firstNode, prop: "onPick" }
    )
    expect(onCommand).toHaveBeenCalledExactlyOnceWith(
      { type: "inspect" },
      { node: firstNode, prop: "onInspect" }
    )
    expect(onCommand.mock.calls[0][1].node).toBe(firstNode)
    await act(() => pending.resolve("invalid"))
    expect(onSectionError).toHaveBeenCalledExactlyOnceWith(
      "main",
      expect.objectContaining({
        code: "INVALID_PROP",
        message:
          '<Text>: unknown prop "extra". Allowed props: onPick, onInspect.',
        span: { line: 2, column: 27 },
      })
    )
    expect(container.textContent).toBe("First")
    expect(container.firstChild).toBe(original)
    await act(() => repaired.resolve())
    expect(container.textContent).toBe("Last")
    expect(onAction).toHaveBeenCalledTimes(1)
    Text.mock.lastCall![0].onPick!(2)
    expect(onAction).toHaveBeenLastCalledWith(
      { type: "last", value: 2 },
      { node: expect.objectContaining({ children: ["Last"] }), prop: "onPick" }
    )
  })
})

it("suspends just the visible slot that needs new data", async () => {
  const pending = deferred<string>()
  const read = resource(pending.promise)
  const extraImports = {
    host: {
      read: (label: unknown) => (label === "cached" ? "Original" : read()),
    },
  }
  const stream = [
    frame("main", resourceSource),
    frame("sibling", "export const View = () => <Text>Sibling</Text>"),
  ]
  const onSectionError = vi.fn()
  const draw = (label: string) =>
    createElement(SectionStream, {
      stream,
      catalog,
      components,
      slots: ["main", "sibling"],
      data: { label },
      extraImports,
      placeholder: "[waiting]",
      errorFallback: "[failed]",
      onSectionError,
    })
  await withRoot(async (root, container) => {
    await act(() => root.render(draw("cached")))
    expect(container.textContent).toBe("OriginalSibling")
    const sibling = container.firstChild?.nextSibling
    await act(() => root.render(draw("new")))
    expect(container.textContent).toBe("[waiting]Sibling")
    await act(() => pending.resolve("Ready"))
    expect(container.textContent).toBe("ReadySibling")
    expect(container.firstChild?.nextSibling).toBe(sibling)
    expect(onSectionError).not.toHaveBeenCalled()
  })
})

it("retries a first section's data validation when its inputs change", async () => {
  const revise = deferred<void>()
  const stream = (async function* () {
    yield frame(
      "main",
      "export const View = data => <Text>{data.label.trim()}</Text>"
    )
    await revise.promise
    yield frame("main", "export const View = () => <Text extra={1} />")
  })()
  const onSectionError = vi.fn()
  const draw = (data: { label: string } | Record<string, never>) =>
    createElement(SectionStream, {
      catalog,
      components,
      slots: ["main"],
      stream,
      data,
      errorFallback: "[failed]",
      onSectionError,
    })
  await withRoot(async (root, container) => {
    await act(() => root.render(draw({})))
    expect(container.textContent).toBe("[failed]")
    expect(onSectionError).toHaveBeenCalledTimes(1)
    await act(() => root.render(draw({ label: " Ready " })))
    expect(container.textContent).toBe("Ready")
    expect(onSectionError).toHaveBeenCalledTimes(1)
    await act(() => revise.resolve())
    expect(container.textContent).toBe("Ready")
    expect(onSectionError).toHaveBeenCalledTimes(2)
  })
})

it("reports each distinct slot failure once when the parent updates state", async () => {
  const stream = [
    frame(
      "main",
      "export const View = data => <Text>{data.label.trim()}</Text>"
    ),
  ]
  const validData = { label: "Ready" }
  const invalidData = {}
  const onError = vi.fn()

  function Parent({ failure }: { failure?: "data" | "registry" }) {
    const [reports, setReports] = useState(0)
    return createElement(
      Fragment,
      null,
      createElement(SectionStream, {
        stream,
        catalog,
        slots: ["main"],
        data: failure === "data" ? invalidData : validData,
        components: failure === "registry" ? {} : components,
        errorFallback: "[failed]",
        onCommand: () => undefined,
        onSectionError(id, error) {
          onError(id, error)
          // Cap the updates so the old reporting loop fails by count.
          setReports((count) => Math.min(count + 1, 3))
        },
      }),
      `:reports=${reports}`
    )
  }

  await withRoot(async (root, container) => {
    await act(() => root.render(createElement(Parent)))
    expect(container.textContent).toBe("Ready:reports=0")

    await act(() => root.render(createElement(Parent, { failure: "data" })))
    expect(onError).toHaveBeenCalledTimes(1)
    expect(container.textContent).toBe("[failed]:reports=1")

    await act(() => root.render(createElement(Parent, { failure: "registry" })))
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenLastCalledWith(
      "main",
      expect.objectContaining({ code: "UNKNOWN_COMPONENT" })
    )
    expect(container.textContent).toBe("[failed]:reports=2")
  })
})

it("aborts the producer and calls its return while next is still pending on unmount", async () => {
  const blocked = deferred<IteratorResult<string>>()
  const close = vi.fn(async () => ({ done: true, value: undefined }) as const)
  const next = vi.fn(() => blocked.promise)
  const stream = vi.fn((_signal: AbortSignal) => ({
    [Symbol.asyncIterator]: () => ({ next, return: close }),
  }))
  const onSectionError = vi.fn()
  await withRoot(async (root) => {
    await act(() =>
      root.render(
        createElement(SectionStream, {
          stream,
          catalog,
          components,
          slots: ["main"],
          onSectionError,
        })
      )
    )
    expect(next).toHaveBeenCalledTimes(1)
    expect(stream.mock.calls[0][0].aborted).toBe(false)
  })
  expect(stream.mock.calls[0][0].aborted).toBe(true)
  expect(close).toHaveBeenCalledTimes(1)
  blocked.resolve({ done: false, value: "ignored" })
  expect(onSectionError).not.toHaveBeenCalled()
})

it("ends a suspended arrival on unmount and ignores its late rejection", async () => {
  const pending = deferred<string>()
  const read = vi.fn(resource(pending.promise))
  const blocked = deferred<IteratorResult<string>>()
  const next = vi
    .fn(() => blocked.promise)
    .mockResolvedValueOnce({
      done: false,
      value: frame("main", resourceSource),
    })
  const close = vi.fn(async () => ({ done: true, value: undefined }) as const)
  const stream = vi.fn((_signal: AbortSignal) => ({
    [Symbol.asyncIterator]: () => ({ next, return: close }),
  }))
  const onSectionError = vi.fn()
  await withRoot(async (root, container) => {
    await act(() =>
      root.render(
        createElement(SectionStream, {
          stream,
          catalog,
          components,
          slots: ["main"],
          data: { label: "new" },
          extraImports: { host: { read } },
          placeholder: "[waiting]",
          onSectionError,
        })
      )
    )
    expect(container.textContent).toBe("[waiting]")
    expect(read).toHaveBeenCalledTimes(1)
    expect(close).not.toHaveBeenCalled()
  })
  expect(stream.mock.calls[0][0].aborted).toBe(true)
  expect(close).toHaveBeenCalledTimes(1)
  blocked.resolve({ done: true, value: undefined })
  pending.reject(new Error("Late resource rejection"))
  await pending.promise.catch(() => undefined)
  expect(read).toHaveBeenCalledTimes(1)
  expect(onSectionError).not.toHaveBeenCalled()
})

it("hydrates a server-resolved slot from revalidated inert data without rerunning the view", async () => {
  const evaluate = vi.fn(() => "42")
  const parseValue = vi.fn((input: unknown) => {
    if (typeof input !== "string") {
      throw new Error("Expected a string.")
    }
    return Number(input)
  })
  const metricCatalog = defineCatalog({
    components: {
      Metric: {
        props: {
          value: parseValue,
          onChange: prop.action(prop.number()),
          onInspect: prop.command(),
        },
      },
    },
    commands: { inspect: {} },
  })
  const { resolved, slots } = await resolveDashboardSlots({
    slots: ["main"],
    catalog: metricCatalog,
    extraImports: { host: { evaluate } },
    generate: () =>
      'import { evaluate } from "host"\nexport const View = () => <Metric value={evaluate()} onChange={{type: "setMetric"}} onInspect={{type: "inspect"}} />',
  })
  const stream = vi.fn(() => [])
  const Metric = vi.fn(
    ({
      value,
    }: {
      value: number
      onChange: (value: number) => void
      onInspect: () => void
    }) => `Metric ${value}`
  )
  const onAction = vi.fn()
  const onCommand = vi.fn()
  const props = {
    stream,
    slots,
    catalog: metricCatalog,
    components: { Metric },
    onAction,
    onCommand,
    errorFallback: "[failed]",
  }
  const markup = renderToString(
    createElement(SectionStream, { ...props, initialSlots: resolved })
  )
  expect(markup).toBe("<!--$-->Metric 42<!--/$-->")
  expect(parseValue).toHaveBeenCalledExactlyOnceWith("42")
  expect(stream).not.toHaveBeenCalled()
  expect(onAction).not.toHaveBeenCalled()
  expect(onCommand).not.toHaveBeenCalled()
  const seed = resolved.get("main")!.tree
  const serverProps = Metric.mock.lastCall![0]
  serverProps.onChange(10)
  serverProps.onInspect()
  expect(onAction).toHaveBeenCalledExactlyOnceWith(
    { type: "setMetric", value: 10 },
    { node: seed, prop: "onChange" }
  )
  expect(onCommand).toHaveBeenCalledExactlyOnceWith(
    { type: "inspect" },
    { node: seed, prop: "onInspect" }
  )
  expect(onAction.mock.calls[0][1].node).toBe(seed)
  expect(onCommand.mock.calls[0][1].node).toBe(seed)
  onAction.mockClear()
  onCommand.mockClear()
  Metric.mockClear()
  const tree: unknown = JSON.parse(JSON.stringify(serializeTree(seed)))
  const element = createElement(SectionStream, {
    ...props,
    initialSlots: new Map([["main", { tree }]]),
  })
  const onRecoverableError = vi.fn()
  await withRoot(
    async (_, container) => {
      expect(container.textContent).toBe("Metric 42")
      expect(onRecoverableError).not.toHaveBeenCalled()
      expect(Metric).toHaveBeenCalledTimes(1)
      expect(stream).toHaveBeenCalledTimes(1)
      expect(evaluate).toHaveBeenCalledTimes(1)
      expect(parseValue).toHaveBeenCalledTimes(2)
      expect(onAction).not.toHaveBeenCalled()
      const { onChange, onInspect } = Metric.mock.lastCall![0]
      expect(() => onChange(Infinity)).toThrow(
        expect.objectContaining({ code: "INVALID_ACTION_INPUT" })
      )
      expect(onAction).not.toHaveBeenCalled()
      onChange(12)
      onInspect()
      const node = onAction.mock.calls[0][1].node
      expect(node).not.toBe(seed)
      expect(node).toEqual(seed)
      expect(onAction).toHaveBeenCalledExactlyOnceWith(
        actionFor(node, "onChange", 12),
        { node, prop: "onChange" }
      )
      expect(onCommand).toHaveBeenCalledExactlyOnceWith(
        { type: "inspect" },
        { node, prop: "onInspect" }
      )
      expect(onCommand.mock.calls[0][1].node).toBe(node)
    },
    { markup, element, onRecoverableError }
  )
  const forged = { type: "Metric", props: { value: 42 }, children: [] }
  const onSectionError = vi.fn()
  const invalid = createElement(SectionStream, {
    ...props,
    initialSlots: new Map([["main", { tree: forged }]]),
    onSectionError,
  })
  expect(renderToString(invalid)).toBe("[failed]")
  await withRoot(async (root, container) => {
    await act(() => root.render(invalid))
    expect(container.textContent).toBe("[failed]")
    expect(onSectionError).toHaveBeenCalledExactlyOnceWith(
      "main",
      expect.objectContaining({
        code: "INVALID_PROP",
        message:
          '<Metric>: invalid value for prop "value": The schema rejected the value.',
      })
    )
  })
})

it("recompiles a seeded section with the current library on changed inputs", async () => {
  const source =
    'import { Card } from "cards"; export const View = d => <Card value={d}/>'
  const old = {
    cards: "export const Card = ({value}) => <Text>old{value}</Text>",
  }
  const current = {
    cards: "export const Card = ({value}) => <Text>new{value}</Text>",
  }
  const pinned = {
    cards: "export const Card = ({value}) => <Text>fork{value}</Text>",
  }
  const { resolved } = await resolveDashboardSlots({
    catalog,
    modules: old,
    slots: ["main"],
    data: 1,
    generate: () => source,
  })
  expect(resolved.has("main")).toBe(true)
  const stream: string[] = []
  const section = (modules: typeof old, data: number) =>
    createElement(SectionStream, {
      catalog,
      components,
      stream,
      slots: ["main"],
      initialSlots: resolved,
      modules,
      data,
    })
  expect(renderToString(section(current, 1))).toContain("old")
  await withRoot(async (root, container) => {
    await act(() => root.render(section(current, 1)))
    expect(container.textContent).toBe("old1")
    await act(() => root.render(section(current, 2)))
    expect(container.textContent).toBe("new2")
    await act(() => root.render(section(pinned, 2)))
    expect(container.textContent).toBe("fork2")
  })
})

it("detects in-place module mutations and reuses seeds for equal module copies", async () => {
  const source =
    'import { Card } from "cards"; export const View = d => <Card value={d}/>'
  const mutable = {
    cards: "export const Card = ({value}) => <Text>v1:{value}</Text>",
  }
  const { resolved } = await resolveDashboardSlots({
    catalog,
    modules: mutable,
    slots: ["main"],
    data: 1,
    generate: () => source,
  })
  const stream: string[] = []
  const section = (modules: Readonly<Record<string, string>>, data: number) =>
    createElement(SectionStream, {
      catalog,
      components,
      stream,
      slots: ["main"],
      initialSlots: resolved,
      modules,
      data,
    })
  // Fresh object with equal source still reuses the seeded view.
  await withRoot(async (root, container) => {
    await act(() => root.render(section({ cards: mutable.cards }, 1)))
    expect(container.textContent).toBe("v1:1")
    await act(() => root.render(section({ cards: mutable.cards }, 2)))
    expect(container.textContent).toBe("v1:2")
  })
  // Mutating the original modules object in place invalidates the cached view.
  mutable.cards = "export const Card = ({value}) => <Text>v2:{value}</Text>"
  await withRoot(async (root, container) => {
    await act(() => root.render(section(mutable, 1)))
    expect(container.textContent).toBe("v1:1")
    await act(() => root.render(section(mutable, 2)))
    expect(container.textContent).toBe("v2:2")
  })
})

it("renders per-slot placeholders while waiting, on default error fallback, and on suspense", async () => {
  const release = deferred<void>()
  const stream = (async function* () {
    yield frame("ready", "export const View = () => <Text>ok</Text>")
    yield frame("broken", "export const View = () => <Text extra={1} />")
    await release.promise
    yield frame("suspended", "export const View = () => <Text>late</Text>")
  })()

  let resumeHost: (() => void) | undefined
  let hostReady = false
  const hostPromise = new Promise<void>((resolve) => {
    resumeHost = () => {
      hostReady = true
      resolve()
    }
  })
  const lazyComponents = {
    Text: ({ children }: { children?: ReactNode }) => {
      if (children === "late" && !hostReady) {
        throw hostPromise
      }
      return children
    },
  }
  const placeholder = vi.fn((id: string) => `[loading:${id}]`)
  const onSectionError = vi.fn()

  await withRoot(async (root, container) => {
    await act(() =>
      root.render(
        createElement(SectionStream, {
          stream,
          catalog,
          components: lazyComponents,
          slots: ["ready", "broken", "suspended", "missing"],
          placeholder,
          onSectionError,
        })
      )
    )
    expect(container.textContent).toBe(
      "ok[loading:broken][loading:suspended][loading:missing]"
    )

    placeholder.mockClear()
    await act(async () => release.resolve())
    expect(container.textContent).toBe(
      "ok[loading:broken][loading:suspended][loading:missing]"
    )
    // Resolved non-suspending slots do not invoke the placeholder callback.
    expect(placeholder).not.toHaveBeenCalledWith("ready")
    expect(placeholder).toHaveBeenCalledWith("suspended")

    placeholder.mockClear()
    await act(async () => resumeHost?.())
    expect(container.textContent).toBe(
      "ok[loading:broken]late[loading:missing]"
    )
    expect(placeholder).not.toHaveBeenCalledWith("ready")
    expect(placeholder).not.toHaveBeenCalledWith("suspended")
  })
})
