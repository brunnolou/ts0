import { compile } from "@ts0/core"
import { compileTsxView, defineCatalog, prop, Ts0View } from "@ts0/react"
import React, { memo, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

const sizes = [50, 500, 2_000]
const samples = 20
const warmups = 5
const leafCount = 64
const listLimits = { maxFuel: 1_000_000, maxMemory: 524_288 }

const rowComponents = {
  Item: { props: { id: prop.number() }, children: true },
  Cell: { children: true },
}
const listComponent = { children: { max: Math.max(...sizes) } }
const treeLimits = { maxNodes: 1 + 5 * Math.max(...sizes) }
const rowCatalog = defineCatalog({ components: rowComponents })
const listCatalog = defineCatalog({
  components: { ...rowComponents, List: listComponent },
  limits: treeLimits,
})
const storeCatalog = defineCatalog({
  components: {
    List: listComponent,
    RowById: { props: { id: prop.number() } },
  },
  limits: treeLimits,
})

const rowSource = `
  function Row({ row }) {
    return <Item key={row.id} id={row.id}>
      <Cell>{row.title}</Cell><Cell>{String(row.value)}</Cell>
    </Item>
  }
`

function Item({ id, children }) {
  return <li data-id={id}>{children}</li>
}

const components = { List: "ul", Item, Cell: "span" }
const NativeRow = memo(function NativeRow({ row }) {
  return (
    <Item id={row.id}>
      <span>{row.title}</span>
      <span>{String(row.value)}</span>
    </Item>
  )
})

function trackView(view, onRender) {
  return {
    ...view,
    render(data) {
      onRender(data)
      return view.render(data)
    },
  }
}

function createStore(rows) {
  const snapshots = [...rows]
  const entries = rows.map(({ id }) => {
    const listeners = new Set()
    return {
      listeners,
      getSnapshot: () => snapshots[id],
      subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    }
  })
  return {
    entries,
    write(patches) {
      for (const row of patches) {
        snapshots[row.id] = row
      }
      for (const { id } of patches) {
        for (const listener of entries[id].listeners) {
          listener()
        }
      }
    },
  }
}

function prepareList(variant, rows, counts, root) {
  if (variant === "eager") {
    const view = trackView(
      compileTsxView(
        `${rowSource}
         export function View(rows) {
           return <List>{rows.map((row) => <Row row={row} />)}</List>
         }`,
        { catalog: listCatalog, limits: listLimits }
      ),
      (data) => {
        counts.parentViews++
        // The guest maps every item through its local Row function.
        counts.rowBodies += data.length
      }
    )
    return (next) =>
      root.render(<Ts0View view={view} data={next} components={components} />)
  }

  const guest = variant === "split" || variant === "guest-store"
  const Row = guest ? prepareGuestRow(counts) : NativeRow
  if (variant === "native" || variant === "split") {
    return (next) =>
      root.render(
        <ul>
          {next.map((row) => (
            <Row key={row.id} row={row} />
          ))}
        </ul>
      )
  }

  const store = createStore(rows)
  const SubscribedRow = memo(function SubscribedRow({ id }) {
    const { subscribe, getSnapshot } = store.entries[id]
    return <Row row={useSyncExternalStore(subscribe, getSnapshot)} />
  })
  const ids = rows.map(({ id }) => id)
  let list
  if (guest) {
    const view = trackView(
      compileTsxView(
        `export function View(ids) {
           return <List>{ids.map((id) => <RowById key={id} id={id} />)}</List>
         }`,
        { catalog: storeCatalog, limits: listLimits }
      ),
      () => {
        counts.parentViews++
      }
    )
    const registry = { List: "ul", RowById: SubscribedRow }
    list = <Ts0View view={view} data={ids} components={registry} />
  } else {
    list = (
      <ul>
        {ids.map((id) => (
          <SubscribedRow key={id} id={id} />
        ))}
      </ul>
    )
  }
  return (_next, patches) => {
    if (patches) {
      store.write(patches)
    } else {
      root.render(list)
    }
  }
}

function prepareGuestRow(counts) {
  const view = trackView(
    compileTsxView(
      `${rowSource} export function View(row) { return <Row row={row} /> }`,
      {
        catalog: rowCatalog,
      }
    ),
    () => {
      counts.rowViews++
      counts.rowBodies++
    }
  )
  return memo(function GuestRow({ row }) {
    return <Ts0View view={view} data={row} components={components} />
  })
}

function verifyRows(container, rows) {
  const list = container.firstElementChild
  if (list?.tagName !== "UL" || list.childElementCount !== rows.length) {
    throw new Error("Unexpected list markup or length")
  }
  let item = list.firstElementChild
  for (const { id, title, value } of rows) {
    if (
      item.tagName !== "LI" ||
      item.dataset.id !== String(id) ||
      item.childElementCount !== 2 ||
      item.firstElementChild?.textContent !== title ||
      item.lastElementChild?.textContent !== String(value)
    ) {
      throw new Error(`Unexpected markup for row ${id}`)
    }
    item = item.nextElementSibling
  }
}

function measureCommits(sample, percentiles) {
  for (let i = 0; i < warmups; i++) {
    sample(i)
  }
  return percentiles(
    Array.from({ length: samples }, (_, i) => sample(i + warmups))
  )
}

function withRoot(run) {
  const container = document.getElementById("root")
  let renderError
  const root = createRoot(container, {
    onUncaughtError(error) {
      renderError = error
    },
  })
  function commit(update) {
    const start = performance.now()
    flushSync(update)
    const ms = performance.now() - start
    if (renderError) {
      throw renderError
    }
    return ms
  }
  try {
    return run(root, container, commit)
  } finally {
    root.unmount()
  }
}

function measureRows(variant, size, percentiles) {
  return withRoot((root, container, commit) => {
    let rows = Array.from({ length: size }, (_, id) => ({
      id,
      title: `Row ${id}`,
      value: 0,
    }))
    const empty = { parentViews: 0, rowViews: 0, rowBodies: 0 }
    const counts = { ...empty }
    const update = prepareList(variant, rows, counts, root)
    commit(() => update(rows))
    verifyRows(container, rows)

    const updates = {}
    for (const workload of ["singleRow", "full"]) {
      const eager = variant === "eager"
      const split = variant === "split" || variant === "guest-store"
      const rowViews = split ? (workload === "full" ? size : 1) : 0
      const expected = {
        parentViews: Number(eager),
        rowViews,
        rowBodies: eager ? size : rowViews,
      }
      const ms = measureCommits((i) => {
        let patches
        if (workload === "full") {
          rows = rows.map((row) => ({ ...row, value: row.value + 1 }))
          patches = rows
        } else {
          const index = (i * 7) % size
          const row = { ...rows[index], value: rows[index].value + 1 }
          rows = rows.slice()
          rows[index] = row
          patches = [row]
        }
        Object.assign(counts, empty)
        const duration = commit(() => update(rows, patches))
        verifyRows(container, rows)
        for (const key of Object.keys(expected)) {
          if (counts[key] !== expected[key]) {
            throw new Error(
              `${variant}, ${size} rows, ${workload}: expected ${expected[key]} ${key}, saw ${counts[key]}`
            )
          }
        }
        return duration
      }, percentiles)
      updates[workload] = { ms, guestEvaluations: expected }
    }
    return { variant, size, updates }
  })
}

const nestingCatalog = defineCatalog({
  components: { Wrap: { children: true }, Leaf: { children: true } },
})
const nestingRegistry = { Wrap: "div", Leaf: "span" }

function measureNesting(depth, percentiles) {
  const source = `
    import { Wrap, Leaf } from "@ui"
    export function View(text) {
      return <>${"<Wrap>".repeat(depth)}${"<Leaf>{text}</Leaf>".repeat(leafCount)}${"</Wrap>".repeat(depth)}</>
    }
  `
  const view = compileTsxView(source, { catalog: nestingCatalog })
  const program = compile(source, {
    jsx: true,
    imports: { [nestingCatalog.module]: nestingCatalog.imports },
  })
  const { metrics } = program.callWithMetrics("View", ["a"])

  const ms = withRoot((root, container, commit) => {
    commit(() =>
      root.render(<Ts0View view={view} data="b" components={nestingRegistry} />)
    )
    return measureCommits((i) => {
      const data = i % 2 === 0 ? "a" : "b"
      const duration = commit(() =>
        root.render(
          <Ts0View view={view} data={data} components={nestingRegistry} />
        )
      )
      let parent = container
      for (let level = 0; level < depth; level++) {
        if (
          parent.childElementCount !== 1 ||
          parent.firstElementChild?.tagName !== "DIV"
        ) {
          throw new Error(
            `Unexpected nesting at level ${level + 1} of ${depth}`
          )
        }
        parent = parent.firstElementChild
      }
      if (
        parent.childElementCount !== leafCount ||
        Array.from(parent.children).some(
          (leaf) => leaf.tagName !== "SPAN" || leaf.textContent !== data
        )
      ) {
        throw new Error(`Unexpected leaf markup at depth ${depth}`)
      }
      return duration
    }, percentiles)
  })
  return { depth, metrics, ms }
}

function measureReact(percentiles) {
  const variants = ["native", "eager", "split", "native-store", "guest-store"]
  return {
    samples,
    warmups,
    rows: sizes.flatMap((size) =>
      variants.map((variant) => measureRows(variant, size, percentiles))
    ),
    nesting: {
      leaves: leafCount,
      depths: Array.from({ length: 7 }, (_, depth) =>
        measureNesting(depth, percentiles)
      ),
    },
  }
}

export { measureReact }
