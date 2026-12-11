import { describe, expect, it } from "vitest"
import {
  createSnapshotStream,
  defineCatalog,
  prop,
  streamTsxView,
  type ViewStreamEvent,
} from "../src/index.js"

const catalog = defineCatalog({
  components: {
    Big: { props: { count: prop.number() } },
    Skeleton: {},
  },
})

async function drain(chunks: AsyncIterable<string>) {
  const values: string[] = []
  for await (const chunk of chunks) {
    values.push(chunk)
  }
  return values
}

function kinds(events: ViewStreamEvent[]) {
  return events.map((event) =>
    event.type === "frame" || event.type === "view"
      ? event.type
      : `${event.type} ${event.error.code}`
  )
}

describe("createSnapshotStream", () => {
  it("queues only the text each snapshot appends", async () => {
    const stream = createSnapshotStream()
    expect(stream.push("a")).toBe(true)
    expect(stream.push("abc")).toBe(true)
    expect(stream.push("abcdef")).toBe(true)
    stream.end()
    expect(await drain(stream.chunks)).toEqual(["a", "bc", "def"])
  })

  it("wakes a pending read", async () => {
    const stream = createSnapshotStream()
    const iterator = stream.chunks[Symbol.asyncIterator]()
    const first = iterator.next()
    const second = iterator.next()
    stream.push("ab")
    stream.push("abc")
    expect(await first).toEqual({ done: false, value: "ab" })
    expect(await second).toEqual({ done: false, value: "c" })
    const last = iterator.next()
    stream.end()
    expect(await last).toEqual({ done: true, value: undefined })
  })

  it("ignores a repeated snapshot", async () => {
    const stream = createSnapshotStream()
    expect(stream.push("")).toBe(true)
    expect(stream.push("abc")).toBe(true)
    expect(stream.push("abc")).toBe(true)
    stream.end()
    expect(await drain(stream.chunks)).toEqual(["abc"])
  })

  it("rejects a snapshot that does not extend the text", async () => {
    const stream = createSnapshotStream()
    stream.push("abc")
    expect(stream.push("xyz")).toBe(false)
    expect(stream.push("ab")).toBe(false)
    expect(stream.push("abcd")).toBe(true)
    stream.end()
    expect(await drain(stream.chunks)).toEqual(["abc", "d"])
  })

  it("rejects pushes after it finishes", async () => {
    const ended = createSnapshotStream()
    ended.push("a")
    ended.end()
    expect(ended.push("ab")).toBe(false)
    ended.abort(new Error("late"))
    expect(await drain(ended.chunks)).toEqual(["a"])

    const aborted = createSnapshotStream()
    aborted.abort()
    expect(aborted.push("a")).toBe(false)
    aborted.end()

    const returned = createSnapshotStream()
    await returned.chunks[Symbol.asyncIterator]().return!()
    expect(returned.push("a")).toBe(false)
  })

  it("fails the pending or next read once on abort", async () => {
    const reason = new Error("stop")
    const pending = createSnapshotStream()
    const iterator = pending.chunks[Symbol.asyncIterator]()
    const read = iterator.next()
    const other = iterator.next()
    pending.abort(reason)
    await expect(read).rejects.toBe(reason)
    expect(await other).toEqual({ done: true, value: undefined })
    expect(await iterator.next()).toEqual({ done: true, value: undefined })

    // Abort drops queued text.
    const queued = createSnapshotStream()
    queued.push("abc")
    queued.abort(reason)
    await expect(drain(queued.chunks)).rejects.toBe(reason)
    expect(await drain(queued.chunks)).toEqual([])

    const unnamed = createSnapshotStream()
    unnamed.abort()
    await expect(drain(unnamed.chunks)).rejects.toThrow("aborted")
  })

  it("settles a pending read on return", async () => {
    const stream = createSnapshotStream()
    const iterator = stream.chunks[Symbol.asyncIterator]()
    const read = iterator.next()
    expect(await iterator.return!()).toEqual({ done: true, value: undefined })
    expect(await read).toEqual({ done: true, value: undefined })
    expect(await iterator.next()).toEqual({ done: true, value: undefined })
  })

  it("feeds streamTsxView", async () => {
    const source = `export const View = () => <Later />
function Later() { return <Big count={2} /> }
const padding = "a later declaration"
`
    const stream = createSnapshotStream()
    const events: ViewStreamEvent[] = []
    const reading = (async () => {
      for await (const event of streamTsxView(stream.chunks, {
        catalog,
        pending: "Skeleton",
      })) {
        events.push(event)
      }
    })()
    for (let at = 1; at <= source.length; at += 7) {
      expect(stream.push(source.slice(0, at))).toBe(true)
      await Promise.resolve()
    }
    stream.push(source)
    stream.end()
    await reading
    // Frames depend only on the text, so they match a single chunk.
    const whole: ViewStreamEvent[] = []
    for await (const event of streamTsxView([source], {
      catalog,
      pending: "Skeleton",
    })) {
      whole.push(event)
    }
    expect(kinds(events)).toEqual(kinds(whole))
    expect(kinds(events)).toEqual(["frame", "view"])
    expect(events.at(-1)).toMatchObject({
      type: "view",
      tree: { type: "Big", props: { count: 2 } },
    })
  })

  it("reports an abort as a stream error", async () => {
    const stream = createSnapshotStream()
    const reading = (async () => {
      const events: ViewStreamEvent[] = []
      for await (const event of streamTsxView(stream.chunks, { catalog })) {
        events.push(event)
      }
      return events
    })()
    stream.push("export const View = () => <Big count={1} />")
    stream.abort(new Error("secret transport detail"))
    expect(kinds(await reading)).toEqual(["error STREAM_ERROR"])
  })

  it("settles when the caller aborts streamTsxView", async () => {
    const stream = createSnapshotStream()
    const controller = new AbortController()
    const reading = (async () => {
      const events: ViewStreamEvent[] = []
      for await (const event of streamTsxView(stream.chunks, {
        catalog,
        signal: controller.signal,
      })) {
        events.push(event)
      }
      return events
    })()
    stream.push("export const View = () => <Big count={1} />")
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.abort()
    expect(await reading).toEqual([])
    // The stream ended its iterator, so a later push reports it.
    expect(stream.push("export const View = () => <Big count={1} />\n")).toBe(
      false
    )
  })
})
