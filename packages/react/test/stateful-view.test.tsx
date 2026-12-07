// @vitest-environment jsdom
import type { Data } from "@ts0/core"
import {
  act,
  startTransition,
  StrictMode,
  Suspense,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  compileTsxView,
  defineCatalog,
  prop,
  SectionStream,
  Ts0View,
  type Action,
  type CatalogComponentProps,
  type StatefulTsxView,
  type StatelessTsxView,
  type Ts0ViewProps,
} from "../src/index.js"

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>()
  return { ...react, useState: vi.fn(react.useState) }
})

const config = {
  components: {
    Control: {
      children: true,
      props: { id: prop.string(), send: prop.action(prop.string()) },
    },
    Text: { children: true },
    Gate: { props: { stage: prop.string() } },
  },
} as const
const catalog = defineCatalog(config)
type ControlProps = CatalogComponentProps<typeof catalog, "Control">

// The acceptance branch predates these two Ts0View props.
type StateViewProps = Ts0ViewProps<typeof config> & {
  defaultState?: Data
  onStateChange?: (state: Data, action: Action) => void
}
const StatefulView = Ts0View<typeof config> as (
  props: StateViewProps
) => ReactNode

const countControl = `<Control id={data.label} send={{ type: "count", payload: data.label }}>{data.label}:{state}</Control>`
const countSource = `
  export const initialState = (data) => data.start
  export const reducer = (state, action) =>
    action.value === "same" ? state : state + 1
  export const View = (data, state) => ${countControl}
`

function counter() {
  return compileTsxView(countSource, { catalog })
}

function countingAction(value = "next", label = "A") {
  return { type: "count", payload: label, value }
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function gate() {
  const pending = deferred()
  let ready = false
  return {
    read: vi.fn(() => {
      if (!ready) {
        throw pending.promise
      }
    }),
    reveal() {
      ready = true
      pending.resolve()
    },
  }
}

let root: Root
let container: HTMLDivElement
const controls = new Map<string, ControlProps["send"]>()
const components = {
  Control({ id, send, children }: ControlProps) {
    // Keep retired handlers available to test dispatch after removal.
    useLayoutEffect(() => {
      controls.set(id, send)
    }, [id, send])
    return (
      <button id={id} onClick={() => send("next")}>
        {children}
      </button>
    )
  },
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  Gate: ({ stage }: { stage: string }) => <span>{stage}</span>,
}

function control(id = "A") {
  const send = controls.get(id)
  if (send === undefined) {
    throw new Error(`Expected a committed control for ${id}.`)
  }
  return send
}

function show(element: ReactNode) {
  return act(async () => root.render(element))
}

const defaultData = { label: "A", start: 0 }

function drawView(
  view: StateViewProps["view"],
  props: Partial<Omit<StateViewProps, "view">> = {}
) {
  return (
    <StatefulView
      view={view}
      data={defaultData}
      components={components}
      {...props}
    />
  )
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  try {
    await act(() => root.unmount())
  } finally {
    container.remove()
    controls.clear()
    vi.unstubAllGlobals()
  }
})

describe("Ts0View state lifetimes", () => {
  it("restores through copied compiled methods", async () => {
    const view = counter()
    if (view.initialState === undefined) {
      expect.unreachable("Expected a stateful view")
    }
    const copy: StatefulTsxView<typeof config> = { ...view }
    await show(drawView(copy, { defaultState: 4 }))
    expect(container.textContent).toBe("A:4")
  })

  it("keeps accepted state when host data changes on the same compilation", async () => {
    const view = counter()
    const onStateChange = vi.fn()
    const draw = (label: string, start: number) =>
      drawView(view, { data: { label, start }, onStateChange })
    await show(draw("A", 4))
    await act(() => container.querySelector("button")!.click())
    await show(draw("new", 900))
    expect(container.textContent).toBe("new:5")
    expect(onStateChange.mock.calls).toEqual([[5, countingAction()]])
  })

  it("retries a failed initializer for new data and preserves the accepted state", async () => {
    const view = compileTsxView(
      countSource.replace("data.start", "data.start ?? 1 / 0"),
      { catalog }
    )
    const onError = vi.fn()
    const onStateChange = vi.fn()
    const draw = (label: string, start: number | null) =>
      drawView(view, {
        data: { label, start },
        fallback: "initializer failed",
        onError,
        onStateChange,
      })
    await show(draw("A", null))
    expect(container.textContent).toBe("initializer failed")
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "NON_FINITE_NUMBER" })
    )
    await show(draw("A", 4))
    expect(container.textContent).toBe("A:4")
    expect(onStateChange).not.toHaveBeenCalled()
    await act(() => control()("next"))
    await show(draw("new", null))
    expect(container.textContent).toBe("new:5")
    expect(onStateChange.mock.calls).toEqual([[5, countingAction()]])
    expect(onError).toHaveBeenCalledOnce()
  })

  it("retries the mount's original default after a restore failure on new data", async () => {
    const view = compileTsxView(
      `export const initialState = () => ({ value: 100 })
       export const reducer = state => state
       export const View = (data, state) => <Text>{data}:{state.value}</Text>`,
      { catalog }
    )
    const onError = vi.fn()
    const draw = (data: string, defaultState: Data) =>
      drawView(view, {
        data,
        defaultState,
        fallback: "restore failed",
        onError,
      })
    const original = { value: NaN }
    await show(draw("first", original))
    expect(container.textContent).toBe("restore failed")
    original.value = 7
    await show(draw("first", { value: 50 }))
    expect(container.textContent).toBe("restore failed")
    expect(onError).toHaveBeenCalledOnce()
    await show(draw("new", { value: 50 }))
    expect(container.textContent).toBe("new:7")
    original.value = 8
    await show(draw("again", { value: 60 }))
    expect(container.textContent).toBe("again:7")
    expect(onError).toHaveBeenCalledOnce()
  })

  it.each([null, false, 0, ""])(
    "restores %j without initializing or rereading the default",
    async (restored) => {
      const view = compileTsxView(
        `
      export const initialState = () => 1 / 0
      export const reducer = (state) => state
      export const View = (data, state) =>
        <Text>{data === state ? "restored" : "wrong"}</Text>
    `,
        { catalog }
      )
      const onStateChange = vi.fn()
      const onError = vi.fn()
      const draw = (defaultState: Data) =>
        drawView(view, { data: restored, defaultState, onStateChange, onError })
      await show(draw(restored))
      expect(container.textContent).toBe("restored")
      await show(draw(999))
      expect(container.textContent).toBe("restored")
      expect(onError).not.toHaveBeenCalled()
      expect(onStateChange).not.toHaveBeenCalled()
    }
  )

  it("snapshots restored shared data with the same value semantics as JSON restore", async () => {
    const readZero = vi.fn((value: unknown) => Number(value))
    const restoreCatalog = defineCatalog({
      components: {
        ...config.components,
        Read: { props: { zero: readZero } },
      },
    })
    const view = compileTsxView(
      `
      export const initialState = () => 1 / 0
      export const reducer = (state) => state
      export const View = (data, state) =>
        <><Text>{state.left === state.right ? "shared" : "independent"}:{state.left[0]}:{data}</Text><Read zero={state.zero}/></>
    `,
      { catalog: restoreCatalog }
    )
    const localComponents = { ...components, Read: () => null }
    const leaf = [4]
    const shared = { left: leaf, right: leaf, zero: -0 }
    const decoded: Data = JSON.parse(JSON.stringify(shared))
    const draw = (key: string, data: string, defaultState: Data) => (
      <StatefulView
        key={key}
        view={view}
        data={data}
        components={localComponents}
        defaultState={defaultState}
        fallback="failed"
      />
    )
    await show(draw("live", "first", shared))
    expect(container.textContent).toBe("independent:4:first")
    expect(readZero).toHaveBeenLastCalledWith(0)
    leaf[0] = 9
    await show(draw("live", "changed", shared))
    expect(container.textContent).toBe("independent:4:changed")
    await show(draw("restored", "changed", decoded))
    expect(container.textContent).toBe("independent:4:changed")
    expect(readZero).toHaveBeenLastCalledWith(0)
  })

  it("rejects oversized restored state via the render error path", async () => {
    const view = compileTsxView(countSource, {
      catalog,
      limits: { maxMemory: 256 },
    })
    const onStateChange = vi.fn()
    const onError = vi.fn()
    await show(
      drawView(view, {
        defaultState: Array(1_024).fill(0),
        fallback: "restore failed",
        onError,
        onStateChange,
      })
    )
    expect(container.textContent).toBe("restore failed")
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onStateChange).not.toHaveBeenCalled()
  })

  it("resets on a new compilation even with identical source and a stale default", async () => {
    const A = counter()
    const B = counter()
    const onStateChange = vi.fn()
    const rendered = vi.fn(components.Control)
    const registry = { ...components, Control: rendered }
    const draw = (view: typeof A, start: number) =>
      drawView(view, {
        data: { label: "A", start },
        defaultState: 80,
        components: registry,
        onStateChange,
      })
    await show(draw(A, 0))
    expect(container.textContent).toBe("A:80")
    await act(() => control()("next"))
    rendered.mockClear()
    await show(draw(B, 20))
    expect(container.textContent).toBe("A:20")
    expect(rendered.mock.calls.length).toBeGreaterThan(0)
    for (const [{ children }] of rendered.mock.calls) {
      expect(children).toEqual(["A", ":", "20"])
    }
    expect(onStateChange.mock.calls).toEqual([[81, countingAction()]])
  })

  it("keeps two mounts of the same handle independent", async () => {
    const view = counter()
    const onA = vi.fn()
    const onB = vi.fn()
    await show(
      <>
        {drawView(view, { onStateChange: onA })}
        {drawView(view, {
          data: { label: "B", start: 10 },
          onStateChange: onB,
        })}
      </>
    )
    await act(() => {
      control("A")("next")
      control("B")("next")
    })
    expect(container.textContent).toBe("A:1B:11")
    expect(onA.mock.calls).toEqual([[1, countingAction()]])
    expect(onB.mock.calls).toEqual([[11, countingAction("next", "B")]])
  })

  it("retires saved controls across A → B → A and after unmount", async () => {
    const A = counter()
    const B = counter()
    const onStateChange = vi.fn()
    const onAction = vi.fn()
    const onError = vi.fn()
    const draw = (view: typeof A, start: number) =>
      drawView(view, {
        data: { label: "A", start },
        onStateChange,
        onAction,
        onError,
      })
    function AfterRemoval({ children }: { children?: ReactNode }) {
      useLayoutEffect(() => {
        if (children === undefined) {
          // Invoke during the removal commit, before passive cleanup can run.
          control()("next")
        }
      }, [children])
      return children
    }
    await show(<AfterRemoval>{draw(A, 1)}</AfterRemoval>)
    const first = control()
    await show(<AfterRemoval>{draw(B, 20)}</AfterRemoval>)
    const second = control()
    await show(<AfterRemoval>{draw(A, 100)}</AfterRemoval>)
    const third = control()
    await act(() => {
      expect(first("next")).toBe(false)
      expect(second("next")).toBe(false)
      expect(Reflect.apply(first, undefined, [1])).toBe(false)
      expect(Reflect.apply(second, undefined, [1])).toBe(false)
      expect(third("next")).toBe(true)
    })
    expect(container.textContent).toBe("A:101")
    await show(<AfterRemoval />)
    await act(() => {
      expect(third("next")).toBe(false)
      expect(Reflect.apply(third, undefined, [1])).toBe(false)
    })
    expect(onStateChange.mock.calls).toEqual([[101, countingAction()]])
    expect(onAction.mock.calls.map(([action]) => action)).toEqual([
      countingAction(),
    ])
    expect(onError).not.toHaveBeenCalled()
  })

  it("switches between stateless and stateful controls without restoring again", async () => {
    const stateful = counter()
    const stateless = compileTsxView(
      `
      export const View = () => <Control id="A" send={{ type: "stateless" }}>Plain</Control>
    `,
      { catalog }
    )
    const onStateChange = vi.fn()
    const onAction = vi.fn()
    const draw = (view: typeof stateful, start: number) =>
      drawView(view, {
        data: { label: "A", start },
        defaultState: 90,
        onAction,
        onStateChange,
      })
    await show(draw(stateless, 10))
    expect(container.textContent).toBe("Plain")
    await act(() => control()("next"))
    await show(draw(stateful, 10))
    expect(container.textContent).toBe("A:10")
    const expired = control()
    await show(draw(stateless, 20))
    await act(() => expired("next"))
    expect(container.textContent).toBe("Plain")
    await show(draw(stateful, 20))
    expect(container.textContent).toBe("A:20")
    expect(onAction.mock.calls.map(([action]) => action)).toEqual([
      { type: "stateless", value: "next" },
    ])
    expect(onStateChange).not.toHaveBeenCalled()
  })
})

describe("Ts0View actions", () => {
  it("reports invalid control input during the first render", async () => {
    const onError = vi.fn()
    const onAction = vi.fn()
    const onStateChange = vi.fn()
    await show(
      drawView(counter(), {
        onError,
        onAction,
        onStateChange,
        components: {
          ...components,
          Control({ send, children }) {
            Reflect.apply(send, undefined, [1])
            return children
          },
        },
      })
    )
    expect(container.textContent).toBe("A:0")
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "INVALID_ACTION_INPUT" })
    )
    expect(onAction).not.toHaveBeenCalled()
    expect(onStateChange).not.toHaveBeenCalled()
  })

  it("runs the guest reducer without host observers", async () => {
    await show(drawView(counter()))
    expect(container.textContent).toBe("A:0")
    await act(() => container.querySelector("button")!.click())
    expect(container.textContent).toBe("A:1")
  })

  it("publishes every accepted action synchronously before observing it under StrictMode", async () => {
    const view = counter()
    const seen = vi.fn()
    await show(
      <StrictMode>
        {drawView(view, {
          onStateChange: (state, action) => seen("state", state, action),
          onAction: (action) => {
            seen("action", action)
            return false
          },
        })}
      </StrictMode>
    )
    expect(container.textContent).toBe("A:0")
    const send = control()
    expect(seen).not.toHaveBeenCalled()
    await act(() => {
      expect(send("next")).toBe(true)
      expect(send("next")).toBe(true)
      expect(send("same")).toBe(true)
      expect(seen.mock.calls).toEqual([
        ["state", 1, countingAction()],
        ["action", countingAction()],
        ["state", 2, countingAction()],
        ["action", countingAction()],
        ["state", 2, countingAction("same")],
        ["action", countingAction("same")],
      ])
    })
    expect(container.textContent).toBe("A:2")
    expect(seen).toHaveBeenCalledTimes(6)
  })

  it("reports an initializer exception via the render fallback", async () => {
    const view = compileTsxView(countSource.replace("data.start", "1 / 0"), {
      catalog,
    })
    const onError = vi.fn()
    const onStateChange = vi.fn()
    await show(
      drawView(view, { fallback: "initializer failed", onError, onStateChange })
    )
    expect(container.textContent).toBe("initializer failed")
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "NON_FINITE_NUMBER" })
    )
    expect(onStateChange).not.toHaveBeenCalled()
  })

  it.each([
    ["reducer error", "return 1 / 0"],
    ["invalid state", "return undefined"],
    [
      "resource exhaustion",
      `
      let total = state
      for (const n of [${Array(500).fill(1).join(",")}]) { total = total + n }
      return total
    `,
    ],
  ])(
    "retains accepted state after %s and accepts the next valid action",
    async (_, failure) => {
      const view = compileTsxView(
        `
      export const initialState = () => 10
      export function reducer(state, action) {
        if (action.value === "fail") { ${failure} }
        return state + 1
      }
      export const View = (data, state) => ${countControl}
    `,
        { catalog, limits: { maxFuel: 150 } }
      )
      const onAction = vi.fn()
      const onError = vi.fn()
      const onStateChange = vi.fn()
      await show(drawView(view, { onAction, onError, onStateChange }))
      const send = control()
      await act(() => {
        expect(Reflect.apply(send, undefined, [1])).toBe(false)
      })
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: "INVALID_ACTION_INPUT" })
      )
      expect(onAction).not.toHaveBeenCalled()
      expect(onStateChange).not.toHaveBeenCalled()
      onError.mockClear()
      await act(() => {
        expect(send("fail")).toBe(false)
      })
      expect(container.textContent).toBe("A:10")
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onAction.mock.calls.map(([action]) => action)).toEqual([
        countingAction("fail"),
      ])
      expect(onStateChange).not.toHaveBeenCalled()
      await act(() => {
        expect(send("next")).toBe(true)
      })
      expect(container.textContent).toBe("A:11")
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onAction.mock.calls.map(([action]) => action)).toEqual([
        countingAction("fail"),
        countingAction(),
      ])
      expect(onStateChange.mock.calls).toEqual([[11, countingAction()]])
    }
  )

  it("throws the reducer failure at dispatch without an error handler and still observes the action", async () => {
    const view = compileTsxView(
      countSource.replace(
        'action.value === "same" ? state : state + 1',
        "1 / 0"
      ),
      { catalog }
    )
    const onAction = vi.fn()
    const onStateChange = vi.fn()
    await show(drawView(view, { onAction, onStateChange }))
    await act(() =>
      expect(() => control()("next")).toThrow(
        expect.objectContaining({ code: "NON_FINITE_NUMBER" })
      )
    )
    expect(container.textContent).toBe("A:0")
    expect(onAction.mock.calls.map(([action]) => action)).toEqual([
      countingAction(),
    ])
    expect(onStateChange).not.toHaveBeenCalled()
  })

  it.each(["onStateChange", "onAction"] as const)(
    "keeps accepted state when %s throws",
    async (observer) => {
      const view = counter()
      const hostError = new Error("Host observer failed")
      const onError = vi.fn()
      const onStateChange = vi.fn()
      const onAction = vi.fn()
      const callbacks = { onStateChange, onAction }
      callbacks[observer].mockImplementationOnce(() => {
        throw hostError
      })
      await show(drawView(view, { onError, ...callbacks }))
      const send = control()
      await act(() => {
        let thrown: unknown
        try {
          send("next")
        } catch (error) {
          thrown = error
        }
        expect(thrown).toBe(hostError)
      })
      expect(container.textContent).toBe("A:1")
      await act(() => send("next"))
      expect(container.textContent).toBe("A:2")
      expect(onError).not.toHaveBeenCalled()
      expect(onStateChange.mock.calls).toEqual([
        [1, countingAction()],
        [2, countingAction()],
      ])
    }
  )

  it("preserves persistence and action failures in dispatch order", async () => {
    const persistence = new Error("storage failed")
    const action = new Error("action observer failed")
    await show(
      drawView(counter(), {
        onStateChange() {
          throw persistence
        },
        onAction() {
          throw action
        },
      })
    )
    await act(() => {
      expect(() => control()("next")).toThrow(
        expect.objectContaining({ errors: [persistence, action] })
      )
    })
    expect(container.textContent).toBe("A:1")
  })

  it.each([false, true])(
    "preserves the reducer and observer failures with onError present: %s",
    async (withErrorObserver) => {
      const view = compileTsxView(
        countSource.replace(
          'action.value === "same" ? state : state + 1',
          "1 / 0"
        ),
        { catalog }
      )
      const observerError = new Error("error observer failed")
      const actionError = new Error("action observer failed")
      const onError = vi.fn(() => {
        throw observerError
      })
      await show(
        drawView(view, {
          onError: withErrorObserver ? onError : undefined,
          onAction() {
            throw actionError
          },
        })
      )
      const guest = expect.objectContaining({ code: "NON_FINITE_NUMBER" })
      const errors = withErrorObserver
        ? [guest, observerError, actionError]
        : [guest, actionError]
      expect(() => control()("next")).toThrow(
        expect.objectContaining({ errors })
      )
      expect(container.textContent).toBe("A:0")
    }
  )

  it("keeps a valid transition accepted when its tree fails catalog admission", async () => {
    const view = compileTsxView(
      countSource.replace(
        countControl,
        `state === 1 ? <Text invalid={true}/> : ${countControl}`
      ),
      { catalog }
    )
    const onStateChange = vi.fn()
    const onError = vi.fn()
    await show(
      drawView(view, { fallback: "invalid tree", onStateChange, onError })
    )
    const send = control()
    await act(() => send("next"))
    expect(container.textContent).toBe("invalid tree")
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "INVALID_PROP" })
    )
    expect(onStateChange.mock.calls).toEqual([[1, countingAction()]])
    await act(() => send("next"))
    expect(container.textContent).toBe("A:2")
    expect(onStateChange.mock.calls).toEqual([
      [1, countingAction()],
      [2, countingAction()],
    ])
  })

  it("does no observable state work for a reducer-free view", async () => {
    const evaluate = vi.fn((data) => String(data))
    const view = compileTsxView(
      `
      import { evaluate } from "host"
      export const View = (data) => <Control id="A" send={{ type: "plain" }}>{evaluate(data)}</Control>
    `,
      { catalog, extraImports: { host: { evaluate } } }
    )
    const onStateChange = vi.fn()
    const onError = vi.fn()
    const onAction = vi.fn()
    const draw = (data: string, observer = onAction) =>
      drawView(view, {
        data,
        defaultState: NaN,
        onStateChange,
        onError,
        onAction: observer,
      })
    await show(draw("first"))
    const updatedObserver = vi.fn<() => unknown>().mockReturnValueOnce(false)
    await show(draw("first", updatedObserver))
    await act(() => {
      expect(control()("next")).toBe(false)
      expect(control()("next")).toBe(true)
    })
    expect(evaluate.mock.calls).toEqual([["first"]])
    expect(container.textContent).toBe("first")
    await show(draw("second", updatedObserver))
    expect(evaluate.mock.calls).toEqual([["first"], ["second"]])
    expect(updatedObserver).toHaveBeenCalledTimes(2)
    expect(onAction).not.toHaveBeenCalled()
    expect(onStateChange).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it("uses one render per consecutive stateless compilation", async () => {
    vi.mocked(useState).mockClear()
    const evaluate = vi.fn((data) => String(data))
    for (const label of ["first", "second", "third"]) {
      const view = compileTsxView(
        `import { evaluate } from "host"
         export const View = () => evaluate("${label}")`,
        { catalog, extraImports: { host: { evaluate } } }
      )
      if (view.initialState !== undefined) {
        expect.unreachable("Expected a stateless view")
      }
      const stateless: StatelessTsxView<typeof config> = view
      await show(drawView(stateless, { defaultState: 100 }))
      expect(container.textContent).toBe(label)
    }
    expect(useState).toHaveBeenCalledTimes(3)
    expect(evaluate.mock.calls).toEqual([["first"], ["second"], ["third"]])
    await show(drawView(counter(), { defaultState: 100 }))
    expect(container.textContent).toBe("A:0")
  })
})

describe("Ts0View evaluation with Suspense", () => {
  it.each([
    ["stateless", 64],
    ["stateless", 65],
    ["stateful", 64],
    ["stateful", 65],
  ] as const)("handles %s mount with %i suspensions", async (kind, count) => {
    const compiled = compileTsxView(
      kind === "stateful"
        ? `export const initialState = () => ({})
           export const reducer = state => state
           export const View = () => <Text/>`
        : "export const View = () => <Text/>",
      { catalog }
    )
    const stages = Array.from({ length: count }, deferred)
    let ready = 0
    const render = vi.fn((data: unknown) => {
      if (data === "loading" && ready < stages.length) {
        throw stages[ready]!.promise
      }
      return String(data)
    })
    const view = { ...compiled, render }
    const onError = vi.fn()
    function Parent({ data }: { data: string }) {
      return drawView(view, { data, fallback: "failed", onError })
    }
    const draw = (data: string) => (
      <Suspense fallback="waiting">
        <Parent data={data} />
      </Suspense>
    )

    await show(draw("loading"))
    for (let i = 0; i < 64; i++) {
      expect(container.textContent).toBe("waiting")
      expect(onError).not.toHaveBeenCalled()
      await act(() => stages[ready++]!.resolve())
    }

    if (count === 65) {
      expect(container.textContent).toBe("failed")
      expect(onError).toHaveBeenCalledExactlyOnceWith({
        code: "SUSPENSION_LIMIT",
        category: "limit",
        message:
          "The view suspended more than 64 times. Load the data before rendering or batch the keys.",
      })
    } else {
      expect(container.textContent).toBe("loading")
      expect(onError).not.toHaveBeenCalled()
    }
    await show(draw("ready"))
    expect(container.textContent).toBe("ready")
    if (count === 65) {
      render.mockClear()
      await act(() => stages[ready++]!.resolve())
      expect(render).not.toHaveBeenCalled()
      expect(onError).toHaveBeenCalledOnce()
    }
  })

  it("bounds unfinished scalar mounts and releases capacity when one completes", async () => {
    const resource = gate()
    const blocked = gate()
    const view = {
      ...compileTsxView("export const View = () => <Text/>", { catalog }),
      render(data?: Data) {
        if (data === 0) {
          resource.read()
        } else {
          blocked.read()
        }
        return "ready"
      },
    }
    const error = vi.fn()
    const draw = (extra: number) => (
      <>
        {[...Array.from({ length: 64 }, (_, i) => i), extra].map((data) => (
          <Suspense key={data} fallback={<i>waiting</i>}>
            {drawView(view, { data, fallback: "failed", onError: error })}
          </Suspense>
        ))}
      </>
    )
    await show(draw(64))
    expect(container.querySelectorAll("i")).toHaveLength(64)
    expect(error).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "SUSPENSION_LIMIT" })
    )
    await act(async () => resource.reveal())
    await show(draw(65))
    expect(container.querySelectorAll("i")).toHaveLength(64)
    expect(container.textContent).toContain("ready")
    expect(container.textContent).not.toContain("failed")
  })

  it("renders a new state before an abandoned evaluation settles", async () => {
    const compiled = counter()
    if (compiled.initialState === undefined) {
      expect.unreachable("Expected a stateful view")
    }
    const pending = gate()
    const render = vi.fn<StatefulTsxView<typeof config>["render"]>(
      (data, state) => {
        if (state === 1) {
          pending.read()
        }
        return compiled.render(data, state)
      }
    )
    const onError = vi.fn()
    await show(
      <Suspense fallback="waiting">
        {drawView({ ...compiled, render }, { onError })}
      </Suspense>
    )
    expect(container.textContent).toBe("A:0")
    const next = control()
    await act(() => next("next"))
    expect(container.textContent).toContain("waiting")
    await act(() => next("next"))
    expect(container.textContent).toBe("A:2")

    render.mockClear()
    await act(() => pending.reveal())
    expect(render).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })
})

describe("stateful views with Suspense", () => {
  it("uses the latest committed observers for a saved control", async () => {
    const view = compileTsxView(
      countSource.replace(
        'action.value === "same" ? state : state + 1',
        'action.value === "fail" ? 1 / 0 : action.value === "same" ? state : state + 1'
      ),
      { catalog }
    )
    const old = { onStateChange: vi.fn(), onAction: vi.fn(), onError: vi.fn() }
    const next = { onStateChange: vi.fn(), onAction: vi.fn(), onError: vi.fn() }
    const pending = gate()
    function Wait() {
      pending.read()
      return null
    }
    const draw = (observers: Partial<typeof old>, wait: boolean) => (
      <Suspense fallback="waiting">
        {drawView(view, observers)}
        {wait && <Wait />}
      </Suspense>
    )
    await show(draw(old, false))
    const saved = control()
    await act(() => startTransition(() => root.render(draw(next, true))))
    expect(pending.read).toHaveBeenCalled()
    expect(container.textContent).toBe("A:0")
    await act(() => {
      saved("same")
      saved("fail")
    })
    expect(old.onStateChange).toHaveBeenCalledExactlyOnceWith(
      0,
      countingAction("same")
    )
    expect(old.onAction).toHaveBeenCalledTimes(2)
    expect(old.onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "NON_FINITE_NUMBER" })
    )
    expect(next.onStateChange).not.toHaveBeenCalled()
    expect(next.onAction).not.toHaveBeenCalled()
    expect(next.onError).not.toHaveBeenCalled()
    await act(() => pending.reveal())
    await act(() => Reflect.apply(saved, undefined, [1]))
    expect(next.onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "INVALID_ACTION_INPUT" })
    )
    next.onError.mockClear()
    await act(() => {
      saved("next")
      saved("fail")
    })
    expect(container.textContent).toBe("A:1")
    expect(next.onStateChange).toHaveBeenCalledExactlyOnceWith(
      1,
      countingAction()
    )
    expect(next.onAction).toHaveBeenCalledTimes(2)
    expect(next.onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "NON_FINITE_NUMBER" })
    )
    expect(old.onStateChange).toHaveBeenCalledOnce()
    expect(old.onAction).toHaveBeenCalledTimes(2)
    expect(old.onError).toHaveBeenCalledOnce()

    await show(draw({ ...next, onError: undefined }, false))
    expect(() => Reflect.apply(saved, undefined, [1])).toThrow(
      expect.objectContaining({ code: "INVALID_ACTION_INPUT" })
    )
    expect(old.onError).toHaveBeenCalledOnce()
    expect(next.onError).toHaveBeenCalledOnce()
  })

  it("keeps visible A active while B suspends and retires it only when B commits", async () => {
    const A = counter()
    const B = compileTsxView(
      countSource.replace(
        countControl,
        `<><Gate stage="B ready"/>${countControl}</>`
      ),
      { catalog }
    )
    let pending = gate()
    const registry = {
      ...components,
      Gate: ({ stage }: { stage: string }) => {
        pending.read()
        return <span>{stage}</span>
      },
    }
    const onStateChange = vi.fn()
    const onAction = vi.fn()
    const draw = (label: "A" | "B") => (
      <Suspense fallback={<p>waiting</p>}>
        {drawView(label === "A" ? A : B, {
          data: { label, start: label === "A" ? 0 : 20 },
          components: registry,
          onStateChange,
          onAction,
        })}
      </Suspense>
    )
    const tryB = () =>
      act(async () => startTransition(() => root.render(draw("B"))))
    await show(draw("A"))
    const firstA = control()
    await tryB()
    expect(pending.read).toHaveBeenCalled()
    expect(container.textContent).toBe("A:0")
    await act(() => firstA("next"))
    expect(container.textContent).toBe("A:1")
    await show(draw("A"))
    await act(async () => pending.reveal())
    expect(container.textContent).toBe("A:1")
    expect(controls.has("B")).toBe(false)

    pending = gate()
    await tryB()
    expect(pending.read).toHaveBeenCalled()
    expect(container.textContent).toBe("A:1")
    await act(() => firstA("next"))
    expect(container.textContent).toBe("A:2")
    await act(async () => pending.reveal())
    expect(container.textContent).toBe("B readyB:20")
    await act(() => {
      firstA("next")
      control("B")("next")
    })
    expect(container.textContent).toBe("B readyB:21")
    expect(onStateChange.mock.calls).toEqual([
      [1, countingAction()],
      [2, countingAction()],
      [21, countingAction("next", "B")],
    ])
    expect(onAction.mock.calls.map(([action]) => action)).toEqual([
      countingAction(),
      countingAction(),
      countingAction("next", "B"),
    ])
  })

  it.each(["outer", "registry"] as const)(
    "survives suspension on mount and after dispatch at the %s boundary",
    async (boundary) => {
      const view = compileTsxView(
        countSource.replace(
          countControl,
          `<><Gate stage={state === 0 ? "mount" : state === 1 ? "update" : "next"}/>${countControl}</>`
        ),
        { catalog }
      )
      const mount = gate()
      const update = gate()
      const onStateChange = vi.fn()
      const onAction = vi.fn()
      const waiting = <p>waiting</p>
      function ReadGate({ stage }: { stage: string }) {
        if (stage === "mount") {
          mount.read()
        } else if (stage === "update") {
          update.read()
        }
        return <span>{stage}</span>
      }
      const registry = {
        ...components,
        Gate:
          boundary === "outer"
            ? ReadGate
            : ({ stage }: { stage: string }) => (
                <Suspense fallback={waiting}>
                  <ReadGate stage={stage} />
                </Suspense>
              ),
      }
      await show(
        <Suspense fallback={waiting}>
          {drawView(view, { components: registry, onStateChange, onAction })}
        </Suspense>
      )
      expect(mount.read).toHaveBeenCalled()
      expect(container.querySelector("p")?.textContent).toBe("waiting")
      expect(onStateChange).not.toHaveBeenCalled()
      await act(async () => mount.reveal())
      expect(container.textContent).toBe("mountA:0")
      expect(onStateChange).not.toHaveBeenCalled()

      await act(() => control()("next"))
      expect(update.read).toHaveBeenCalled()
      expect(container.querySelector("p")?.textContent).toBe("waiting")
      expect(onStateChange.mock.calls).toEqual([[1, countingAction()]])
      await act(async () => update.reveal())
      expect(container.textContent).toBe("updateA:1")
      expect(onStateChange.mock.calls).toEqual([[1, countingAction()]])
      await act(() => control()("next"))
      expect(container.textContent).toBe("nextA:2")
      expect(onStateChange.mock.calls).toEqual([
        [1, countingAction()],
        [2, countingAction()],
      ])
      expect(onAction.mock.calls.map(([action]) => action)).toEqual([
        countingAction(),
        countingAction(),
      ])
    }
  )
})

describe("React section admission", () => {
  const source = `
    export const initialState = () => 0
    export const reducer = (state) => state
    export const View = () => <Text>Stateful</Text>
  `
  const frame = (body: string) => `\`\`\`tsx main\n${body}\n\`\`\`\n`

  it.each(["same", "new stream", "new catalog"])(
    "retains an accepted seed on rejection only in the same scope (%s)",
    async (scope) => {
      const accepted = compileTsxView(
        "export const View = () => <Text>Accepted</Text>",
        { catalog }
      )
      const rejected = compileTsxView(source, { catalog })
      if (
        accepted.initialState !== undefined ||
        rejected.initialState === undefined
      ) {
        expect.unreachable(
          "Expected a stateless seed and a stateful replacement"
        )
      }
      const saved = { view: accepted, tree: accepted.render() }
      const invalid = { view: rejected, tree: rejected.render(undefined, 0) }
      const stream: readonly string[] = []
      const onSectionError = vi.fn()
      const draw = (replace: boolean) => (
        <SectionStream
          stream={replace && scope === "new stream" ? [] : stream}
          slots={["main"]}
          catalog={
            replace && scope === "new catalog" ? defineCatalog(config) : catalog
          }
          components={components}
          initialSlots={new Map([["main", replace ? invalid : saved]])}
          errorFallback="rejected"
          onSectionError={onSectionError}
        />
      )
      await show(draw(false))
      const originalNode = container.firstChild
      expect(container.textContent).toBe("Accepted")
      await show(draw(true))
      expect(container.textContent).toBe(
        scope === "same" ? "Accepted" : "rejected"
      )
      if (scope === "same") {
        expect(container.firstChild).toBe(originalNode)
      }
      expect(onSectionError).toHaveBeenCalledExactlyOnceWith(
        "main",
        expect.objectContaining({ code: "STATEFUL_SECTION" })
      )
    }
  )

  it("keeps the last accepted slot visible when a stateful revision arrives", async () => {
    const revise = deferred()
    async function* chunks() {
      yield frame("export const View = () => <Text>Accepted</Text>")
      await revise.promise
      yield frame(source)
    }
    const onSectionError = vi.fn()
    await show(
      <SectionStream
        stream={chunks()}
        slots={["main"]}
        catalog={catalog}
        components={components}
        errorFallback="rejected"
        onSectionError={onSectionError}
      />
    )
    expect(container.textContent).toBe("Accepted")
    await act(async () => revise.resolve())
    expect(container.textContent).toBe("Accepted")
    expect(onSectionError).toHaveBeenCalledExactlyOnceWith(
      "main",
      expect.objectContaining({ message: expect.any(String) })
    )
  })

  it.each(["same", "changed"] as const)(
    "rejects a compiled seed before reusing its tree with the %s catalog",
    async (mode) => {
      const view = compileTsxView(source, { catalog })
      const tree: ReturnType<typeof view.render> = Reflect.apply(
        view.render,
        view,
        [undefined, 0]
      )
      const seedCatalog = mode === "same" ? catalog : defineCatalog(config)
      const onSectionError = vi.fn()
      await show(
        <SectionStream
          stream={[]}
          slots={["main"]}
          catalog={seedCatalog}
          components={components}
          initialSlots={new Map([["main", { view, tree }]])}
          errorFallback="rejected"
          onSectionError={onSectionError}
        />
      )
      expect(container.textContent).toBe("rejected")
      expect(onSectionError).toHaveBeenCalledExactlyOnceWith(
        "main",
        expect.objectContaining({ code: "STATEFUL_SECTION" })
      )
    }
  )
})
