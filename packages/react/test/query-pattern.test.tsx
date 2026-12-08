// @vitest-environment jsdom
import type { Data } from "@ts0/core"
import {
  act,
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  CatalogError,
  compileTsxView,
  defineCatalog,
  prop,
  renderTree,
  streamTsxView,
  Ts0View,
  type CatalogRegistry,
  type CompiledTsxView,
} from "../src/index.js"

type QueryKey = "sales" | "alerts" | "count" | "flag" | "empty" | "nothing"
type QueryEntry = { readonly value: Data } | null
type QuerySnapshot = Readonly<Partial<Record<QueryKey, QueryEntry>>>

const QUERY_KEYS = [
  "sales",
  "alerts",
  "count",
  "flag",
  "empty",
  "nothing",
] as const

const config = {
  components: {
    Skeleton: {},
    Panel: { children: true, props: { title: prop.string() } },
    Text: { children: true },
    Toggle: {
      children: true,
      props: { onPress: prop.action() },
    },
    Request: {
      children: true,
      props: { query: prop.enum(QUERY_KEYS) },
    },
  },
} as const
const catalog = defineCatalog(config)

const readsModule = `
export function queries(results) {
  return ({ query, fallback, error, children }) => {
    const entry = results[query]
    if (entry === undefined) {
      return <Request query={query}>{fallback ?? <Skeleton />}</Request>
    }
    if (entry === null) {
      return error ?? "Unavailable"
    }
    return children(entry.value)
  }
}
`

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function createQueryCache(
  loader: (key: QueryKey) => Promise<Data>,
  maxKeys = 16
) {
  let snapshot: QuerySnapshot = Object.freeze({})
  const started = new Set<QueryKey>()
  const listeners = new Set<() => void>()
  let disposed = false

  function publish(key: QueryKey, entry: QueryEntry) {
    if (disposed) {
      return
    }
    snapshot = Object.freeze({ ...snapshot, [key]: entry })
    for (const listener of listeners) {
      listener()
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot() {
      return snapshot
    },
    ensure(key: QueryKey) {
      if (disposed || started.has(key)) {
        return
      }
      if (started.size >= maxKeys) {
        publish(key, null)
        return
      }
      started.add(key)
      void loader(key).then(
        (value) => publish(key, Object.freeze({ value })),
        () => publish(key, null)
      )
    },
    dispose() {
      disposed = true
      listeners.clear()
    },
  }
}

const RequestsEnabled = createContext(false)

function createComponents(cache: ReturnType<typeof createQueryCache>) {
  function Request({
    query,
    children,
  }: {
    query: QueryKey
    children?: ReactNode
  }) {
    const enabled = useContext(RequestsEnabled)
    useEffect(() => {
      if (enabled) {
        cache.ensure(query)
      }
    }, [enabled, query])
    return children
  }

  return {
    Skeleton: () => <span data-skeleton="true">Loading…</span>,
    Panel: ({ title, children }: { title: string; children?: ReactNode }) => (
      <section data-panel={title}>
        <h3>{title}</h3>
        <div>{children}</div>
      </section>
    ),
    Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    Toggle: ({
      onPress,
      children,
    }: {
      onPress: () => void
      children?: ReactNode
    }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
    Request,
  } satisfies CatalogRegistry<typeof catalog>
}

function LiveView({
  view,
  cache,
  components,
}: {
  view: CompiledTsxView<typeof config>
  cache: ReturnType<typeof createQueryCache>
  components: CatalogRegistry<typeof catalog>
}) {
  const data = useSyncExternalStore(cache.subscribe, cache.getSnapshot)
  return (
    <RequestsEnabled value={true}>
      <Ts0View view={view} data={data} components={components} />
    </RequestsEnabled>
  )
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(() => {
    root.unmount()
  })
  container.remove()
})

describe("on-demand <Query> pattern with catalog Request and shared guest module", () => {
  it("starts sibling reads in parallel and reveals resolved siblings while others stay pending", async () => {
    const sales = deferred<Data>()
    const alerts = deferred<Data>()
    const loader = vi.fn((key: QueryKey) =>
      key === "sales" ? sales.promise : alerts.promise
    )
    const cache = createQueryCache(loader)
    const components = createComponents(cache)

    const source = `
      import { queries } from "reads"

      function SalesPanel({ data }) {
        return <Text>Sales: {data.total}</Text>
      }

      function AlertsPanel({ data }) {
        return <Text>Alerts: {data.open}</Text>
      }

      export function View(results) {
        const Query = queries(results)
        return (
          <>
            <Panel title="sales">
              <Query query="sales">
                {(data) => <SalesPanel data={data} />}
              </Query>
            </Panel>
            <Panel title="alerts">
              <Query query="alerts" fallback={<Text>Checking alerts…</Text>}>
                {(data) => <AlertsPanel data={data} />}
              </Query>
            </Panel>
          </>
        )
      }
    `
    const view = compileTsxView(source, {
      catalog,
      modules: { reads: readsModule },
    })

    await act(() => {
      root.render(
        <LiveView view={view} cache={cache} components={components} />
      )
    })

    // Both sibling reads start after the same commit without Suspense.
    expect(loader).toHaveBeenCalledTimes(2)
    expect(loader).toHaveBeenCalledWith("sales")
    expect(loader).toHaveBeenCalledWith("alerts")
    expect(
      container.querySelector('[data-panel="sales"]')?.textContent
    ).toContain("Loading…")
    expect(
      container.querySelector('[data-panel="alerts"]')?.textContent
    ).toContain("Checking alerts…")

    // Alerts resolves first while sales remains pending.
    await act(async () => {
      alerts.resolve({ open: 3 })
      await alerts.promise
    })

    expect(
      container.querySelector('[data-panel="alerts"]')?.textContent
    ).toContain("Alerts: 3")
    expect(
      container.querySelector('[data-panel="sales"]')?.textContent
    ).toContain("Loading…")

    // Sales resolves afterwards without re-requesting alerts.
    await act(async () => {
      sales.resolve({ total: 1284 })
      await sales.promise
    })

    expect(
      container.querySelector('[data-panel="sales"]')?.textContent
    ).toContain("Sales: 1284")
    expect(loader).toHaveBeenCalledTimes(2)
    cache.dispose()
  })

  it("starts zero reads during streamTsxView preview frames and loads on the final view", async () => {
    const sales = deferred<Data>()
    const alerts = deferred<Data>()
    const loader = vi.fn((key: QueryKey) =>
      key === "sales" ? sales.promise : alerts.promise
    )
    const cache = createQueryCache(loader)
    const components = createComponents(cache)

    const source = [
      'import { queries } from "reads"\n',
      "export function View(results) {\n",
      "  const Query = queries(results)\n",
      "  return (\n",
      "    <>\n",
      '      <Panel title="sales">\n',
      '        <Query query="sales">{(data) => <SalesPanel data={data} />}</Query>\n',
      "      </Panel>\n",
      '      <Panel title="alerts">\n',
      '        <Query query="alerts">{(data) => <AlertsPanel data={data} />}</Query>\n',
      "      </Panel>\n",
      "    </>\n",
      "  )\n",
      "}\n",
      "function SalesPanel({ data }) {\n",
      "  return <Text>Sales: {data.total}</Text>\n",
      "}\n",
      "function AlertsPanel({ data }) {\n",
      "  return <Text>Alerts: {data.open}</Text>\n",
      "}\n",
    ].join("")

    // Feed declaration-sized chunks so intermediate frames emit before the end.
    const split = source.indexOf("function SalesPanel")
    const chunks = [source.slice(0, split), source.slice(split)]

    let frameCount = 0
    let finalView: CompiledTsxView<typeof config> | undefined

    for await (const event of streamTsxView(chunks, {
      catalog,
      modules: { reads: readsModule },
      data: cache.getSnapshot(),
      pending: "Skeleton",
    })) {
      if (event.type === "frame") {
        frameCount += 1
        await act(() => {
          root.render(<>{renderTree(event.tree, components)}</>)
        })
      } else if (event.type === "view") {
        finalView = event.view
      } else if (event.type === "error") {
        throw new Error(event.error.message)
      }
    }

    expect(frameCount).toBeGreaterThan(0)
    expect(loader).not.toHaveBeenCalled()
    expect(finalView).toBeDefined()

    await act(() => {
      root.render(
        <LiveView view={finalView!} cache={cache} components={components} />
      )
    })

    expect(loader).toHaveBeenCalledTimes(2)
    await act(async () => {
      alerts.resolve({ open: 2 })
      await alerts.promise
    })
    expect(
      container.querySelector('[data-panel="alerts"]')?.textContent
    ).toContain("Alerts: 2")
    expect(
      container.querySelector('[data-panel="sales"]')?.textContent
    ).toContain("Loading…")
    cache.dispose()
  })

  it("preserves falsy values and renders default or custom error fallbacks", async () => {
    const loader = vi.fn(async (key: QueryKey): Promise<Data> => {
      if (key === "count") {
        return 0
      }
      if (key === "flag") {
        return false
      }
      if (key === "empty") {
        return ""
      }
      if (key === "nothing") {
        return null
      }
      throw new Error("boom")
    })
    const cache = createQueryCache(loader)
    const components = createComponents(cache)

    const source = `
      import { queries } from "reads"

      export function View(results) {
        const Query = queries(results)
        return (
          <>
            <Panel title="count">
              <Query query="count">{(v) => <Text>count={String(v)}</Text>}</Query>
            </Panel>
            <Panel title="flag">
              <Query query="flag">{(v) => <Text>flag={String(v)}</Text>}</Query>
            </Panel>
            <Panel title="empty">
              <Query query="empty">{(v) => <Text>empty=[{v}]</Text>}</Query>
            </Panel>
            <Panel title="nothing">
              <Query query="nothing">{(v) => <Text>nothing={String(v)}</Text>}</Query>
            </Panel>
            <Panel title="sales">
              <Query query="sales">{(v) => <Text>{v}</Text>}</Query>
            </Panel>
            <Panel title="alerts">
              <Query query="alerts" error={<Text>Alerts offline</Text>}>
                {(v) => <Text>{v}</Text>}
              </Query>
            </Panel>
          </>
        )
      }
    `
    const view = compileTsxView(source, {
      catalog,
      modules: { reads: readsModule },
    })

    await act(async () => {
      root.render(
        <LiveView view={view} cache={cache} components={components} />
      )
      await Promise.resolve()
    })

    expect(
      container.querySelector('[data-panel="count"]')?.textContent
    ).toContain("count=0")
    expect(
      container.querySelector('[data-panel="flag"]')?.textContent
    ).toContain("flag=false")
    expect(
      container.querySelector('[data-panel="empty"]')?.textContent
    ).toContain("empty=[]")
    expect(
      container.querySelector('[data-panel="nothing"]')?.textContent
    ).toContain("nothing=null")
    expect(
      container.querySelector('[data-panel="sales"]')?.textContent
    ).toContain("Unavailable")
    expect(
      container.querySelector('[data-panel="alerts"]')?.textContent
    ).toContain("Alerts offline")
    cache.dispose()
  })

  it("preserves reducer state in stateful views as query snapshots settle", async () => {
    const sales = deferred<Data>()
    const cache = createQueryCache(() => sales.promise)
    const components = createComponents(cache)

    const source = `
      import { queries } from "reads"

      export function initialState() {
        return { clicks: 0 }
      }

      export function reducer(state) {
        return { clicks: state.clicks + 1 }
      }

      export function View(results, state) {
        const Query = queries(results)
        return (
          <>
            <Toggle onPress={{ type: "inc" }}>Clicks: {state.clicks}</Toggle>
            <Panel title="sales">
              <Query query="sales">
                {(data) => <Text>Total: {data.total}</Text>}
              </Query>
            </Panel>
          </>
        )
      }
    `
    const view = compileTsxView(source, {
      catalog,
      modules: { reads: readsModule },
    })

    await act(() => {
      root.render(
        <LiveView view={view} cache={cache} components={components} />
      )
    })

    const button = container.querySelector("button")!
    await act(() => {
      button.click()
      button.click()
    })
    expect(button.textContent).toBe("Clicks: 2")
    expect(
      container.querySelector('[data-panel="sales"]')?.textContent
    ).toContain("Loading…")

    await act(async () => {
      sales.resolve({ total: 99 })
      await sales.promise
    })

    // Reducer state survives the incoming data snapshot.
    expect(container.querySelector("button")?.textContent).toBe("Clicks: 2")
    expect(
      container.querySelector('[data-panel="sales"]')?.textContent
    ).toContain("Total: 99")
    cache.dispose()
  })

  it("rejects unlisted queries at catalog admission before starting any host read", () => {
    const loader = vi.fn(async () => "secret")
    const cache = createQueryCache(loader)

    const source = `
      import { queries } from "reads"

      export function View(results) {
        const Query = queries(results)
        return (
          <Query query="secret">
            {(data) => <Text>{data}</Text>}
          </Query>
        )
      }
    `
    const view = compileTsxView(source, {
      catalog,
      modules: { reads: readsModule },
    })

    expect("initialState" in view).toBe(false)
    if (!("initialState" in view)) {
      expect(() => view.render(cache.getSnapshot())).toThrow(CatalogError)
    }
    expect(loader).not.toHaveBeenCalled()
    cache.dispose()
  })
})
