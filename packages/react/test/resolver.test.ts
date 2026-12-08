import { Ts0Error, type Arg } from "@ts0/core"
import { describe, expect, it, vi } from "vitest"
import { defineCatalog, resolveDashboardSlots } from "../src/index.js"
import type {
  DashboardGenerateContext,
  DashboardResolveEvent,
} from "../src/index.js"

const catalog = defineCatalog({ components: { Text: { children: true } } })
const resourceSource =
  'import { read } from "host"\nexport const View = () => <Text>{read()}</Text>'
const suspensionLimit = {
  code: "SUSPENSION_LIMIT",
  category: "limit",
  message:
    "The view suspended more than 64 times. Load the data before rendering or batch the keys.",
}

describe("resolveDashboardSlots", () => {
  it("passes bounded, single-line diagnostics to the next attempt", async () => {
    const key = "section\nname\u2028" + "x".repeat(2000)
    const generate = vi.fn(({ feedback }: DashboardGenerateContext) =>
      feedback
        ? "export const View = () => <Text>Ready</Text>"
        : 'export const View = props => ({type: "Text", props, children: []})'
    )
    const result = await resolveDashboardSlots({
      slots: ["main"],
      catalog,
      data: { [key]: true },
      generate,
    })
    const feedback = generate.mock.calls[1]?.[0].feedback
    expect(feedback?.code).toBe("INVALID_PROP")
    expect(feedback?.message).toContain('"section\\nname\\u2028')
    expect(feedback?.message).not.toMatch(/[\n\u2028]/)
    expect(feedback!.message.length).toBeLessThan(160)
    expect(result.resolved.get("main")?.tree).toMatchObject({
      children: ["Ready"],
    })
  })

  it("rejects duplicate and unframeable slot IDs before scheduling generation", async () => {
    const generate = vi.fn()
    const onEvent = vi.fn()
    for (const slots of [["main", "main"], ["human title"]]) {
      await expect(
        resolveDashboardSlots({
          slots,
          catalog,
          generate,
          onEvent,
        })
      ).rejects.toMatchObject({ code: "INVALID_SLOT_LAYOUT" })
    }
    expect(generate).not.toHaveBeenCalled()
    expect(onEvent).not.toHaveBeenCalled()
  })

  it("settles on abort while generation is pending and ignores late results", async () => {
    const controller = new AbortController()
    let complete!: (source: string) => void
    let reject!: (error: Error) => void
    const late = new Promise<string>((resolve) => {
      complete = resolve
    })
    const failure = new Promise<string>((_, fail) => {
      reject = fail
    })
    const evaluate = vi.fn(() => "late")
    const onEvent = vi.fn()
    const pending = resolveDashboardSlots({
      slots: ["late", "failure"],
      catalog,
      signal: controller.signal,
      generate: ({ id }) => (id === "late" ? late : failure),
      extraImports: { host: { evaluate } },
      onEvent,
    })
    controller.abort()
    const result = await pending
    expect(result.resolved.size).toBe(0)
    expect([...result.errors.values()].map(({ code }) => code)).toEqual([
      "ABORTED",
      "ABORTED",
    ])
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual([
      "layout",
      "widget-error",
      "widget-error",
    ])
    complete(
      'import { evaluate } from "host"\nexport const View = () => <Text>{evaluate()}</Text>'
    )
    reject(new Error("Late generator rejection"))
    await Promise.resolve()
    expect(evaluate).not.toHaveBeenCalled()
    expect(onEvent).toHaveBeenCalledTimes(3)
  })

  it("isolates generator exceptions and gives other slots time to resolve", async () => {
    const generate = vi.fn(({ id }: DashboardGenerateContext) => {
      if (id === "offline") {
        throw new Ts0Error("TYPE_ERROR", "Sample generator detail")
      }
      return "export const View = () => <Text>Ready</Text>"
    })
    const onEvent = vi.fn()
    const result = await resolveDashboardSlots({
      slots: ["offline", "good"],
      catalog,
      generate,
      onEvent,
      maxAttempts: 3,
    })
    expect(generate.mock.calls.map(([ctx]) => [ctx.id, ctx.attempt])).toEqual([
      ["offline", 1],
      ["good", 1],
    ])
    expect(result.errors.get("offline")).toEqual({
      code: "RENDER_ERROR",
      category: "runtime",
      message: "Could not render the TSX view.",
    })
    expect(result.resolved.has("good")).toBe(true)
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual([
      "layout",
      "widget-error",
      "widget",
    ])
  })

  it("skips generation for a pre-aborted signal and forwards a live signal", async () => {
    const controller = new AbortController()
    controller.abort()
    const generate = vi.fn()
    const onEvent = vi.fn()
    const before = await resolveDashboardSlots({
      slots: ["bad"],
      catalog,
      signal: controller.signal,
      generate,
      onEvent,
    })
    expect(generate).not.toHaveBeenCalled()
    expect(before.errors.get("bad")).toMatchObject({ code: "ABORTED" })
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual([
      "layout",
      "widget-error",
    ])

    const live = new AbortController()
    const result = await resolveDashboardSlots({
      slots: ["during"],
      catalog,
      signal: live.signal,
      onEvent,
      generate: async ({ signal, attempt }) => {
        expect(signal).toBe(live.signal)
        expect(attempt).toBe(1)
        live.abort()
        return "export const View = () => <Text>Ready</Text>"
      },
    })
    expect(result.errors.get("during")).toMatchObject({ code: "ABORTED" })
    expect(result.resolved.size).toBe(0)
  })

  it("checks cancellation again before spending another attempt", async () => {
    const controller = new AbortController()
    const generate = vi.fn(() => "export const View = () => missing")
    const result = await resolveDashboardSlots({
      slots: ["retry"],
      catalog,
      generate,
      signal: controller.signal,
      onEvent: (event) => {
        if (event.type === "widget-retry") {
          controller.abort()
        }
      },
    })
    expect(generate).toHaveBeenCalledTimes(1)
    expect(result.errors.get("retry")).toMatchObject({ code: "ABORTED" })
  })

  it("waits for a suspended widget without spending a generation attempt", async () => {
    let start!: () => void
    const started = new Promise<void>((resolve) => {
      start = resolve
    })
    let release!: () => void
    const waiting = new Promise<void>((resolve) => {
      release = resolve
    })
    let value: string | undefined
    const read = vi.fn(() => {
      if (value === undefined) {
        start()
        throw waiting
      }
      return value
    })
    const generate = vi.fn(() => resourceSource)
    const onEvent = vi.fn()
    const pending = resolveDashboardSlots({
      slots: ["main"],
      catalog,
      extraImports: { host: { read } },
      generate,
      onEvent,
    })

    await started
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(["layout"])
    value = "Ready"
    release()
    const result = await pending
    expect(result.resolved.get("main")?.tree).toMatchObject({
      children: ["Ready"],
    })
    expect(result.errors.size).toBe(0)
    expect(read).toHaveBeenCalledTimes(2)
    expect(generate).toHaveBeenCalledTimes(1)
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual([
      "layout",
      "widget",
    ])
    expect(onEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "widget", attempt: 1 })
    )
  })

  it.each([
    ["fulfilled", "The view threw an already fulfilled thenable."],
    ["rejected", "Could not render the TSX view."],
  ])(
    "fails when a view throws the same %s thenable again",
    async (status, message) => {
      const thenable =
        status === "fulfilled"
          ? Promise.resolve()
          : Promise.reject(new Ts0Error("TYPE_ERROR", "Sample resource detail"))
      void thenable.catch(() => undefined)
      const read = vi.fn(() => {
        throw thenable
      })
      const result = await resolveDashboardSlots({
        slots: ["main"],
        catalog,
        extraImports: { host: { read } },
        generate: () => resourceSource,
        maxAttempts: 1,
      })
      expect(read).toHaveBeenCalledTimes(2)
      expect(result.errors.get("main")).toMatchObject({
        code: "RENDER_ERROR",
        message,
      })
    }
  )

  it.each([
    [64, "resolves"],
    [65, "fails"],
  ])(
    "evaluates a view that reads %i uncached keys 65 times and %s",
    async (keys, outcome) => {
      const values = new Map<Arg, string>()
      const load = vi.fn((key: Arg) => {
        const value = values.get(key)
        if (value !== undefined) {
          return value
        }
        throw Promise.resolve().then(() => {
          values.set(key, "v")
        })
      })
      const result = await resolveDashboardSlots({
        slots: ["main"],
        catalog,
        extraImports: { host: { load } },
        generate: () =>
          `import { load } from "host"
          const keys = (n) => "x".repeat(n).split("").map((c, i) => i)
          export const View = () => <Text>{keys(${keys}).map((key) => load(key)).join("")}</Text>`,
        maxAttempts: 1,
      })
      const evaluations = load.mock.calls.filter(([key]) => key === 0)
      expect(evaluations).toHaveLength(65)
      if (outcome === "resolves") {
        expect(result.resolved.get("main")?.tree).toMatchObject({
          children: ["v".repeat(64)],
        })
      } else {
        expect(result.resolved.size).toBe(0)
        expect(result.errors.get("main")).toEqual(suspensionLimit)
      }
    }
  )

  it.each(["fulfilled", "rejected"])(
    "stops a view whose import throws a fresh %s promise on every call",
    async (status) => {
      const read = vi.fn((): never => {
        // Ends the microtask spin that has no limit, so the test fails instead of hanging.
        if (read.mock.calls.length > 1000) {
          throw new Error("Suspended past the limit.")
        }
        throw status === "fulfilled"
          ? Promise.resolve()
          : Promise.reject(new Error("Sample resource detail"))
      })
      let fired = false
      setTimeout(() => {
        fired = true
      }, 0)
      const generate = vi.fn(() => resourceSource)
      const result = await resolveDashboardSlots({
        slots: ["main"],
        catalog,
        extraImports: { host: { read } },
        generate,
        maxAttempts: 2,
      })
      expect(read).toHaveBeenCalledTimes(130)
      expect(generate).toHaveBeenCalledTimes(2)
      expect(generate).toHaveBeenLastCalledWith(
        expect.objectContaining({ attempt: 2, feedback: suspensionLimit })
      )
      expect(result.errors.get("main")).toEqual(suspensionLimit)
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(fired).toBe(true)
    },
    5000
  )

  it("rejects a suspended view when its returned tree fails admission on retry", async () => {
    const waiting = Promise.resolve("bad")
    const read = vi
      .fn(() => "bad")
      .mockImplementationOnce(() => {
        throw waiting
      })
    const onEvent = vi.fn()
    const result = await resolveDashboardSlots({
      slots: ["main"],
      catalog,
      extraImports: { host: { read } },
      generate: () =>
        'import { read } from "host"\nexport const View = () => <Text extra={read()} />',
      onEvent,
      maxAttempts: 1,
    })
    expect(read).toHaveBeenCalledTimes(2)
    expect(result.resolved.size).toBe(0)
    expect(result.errors.get("main")).toEqual({
      category: "catalog",
      code: "INVALID_PROP",
      message: '<Text>: unknown prop "extra". Allowed props: none.',
      span: { line: 2, column: 27 },
    })
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual([
      "layout",
      "widget-error",
    ])
  })

  it("sends a generic diagnostic to the generator and event listeners when an import fails", async () => {
    const failure = new Ts0Error("TYPE_ERROR", "Sample connector detail", {
      line: 42,
      column: 7,
    })
    const generate = vi.fn(() => resourceSource)
    const onEvent = vi.fn()
    const result = await resolveDashboardSlots({
      slots: ["main"],
      catalog,
      generate,
      onEvent,
      extraImports: {
        host: {
          read() {
            throw failure
          },
        },
      },
    })
    const diagnostic = {
      code: "RENDER_ERROR",
      category: "runtime",
      message: "Could not render the TSX view.",
    }
    expect(generate.mock.calls).toHaveLength(2)
    expect(generate).toHaveBeenLastCalledWith(
      expect.objectContaining({ feedback: diagnostic })
    )
    expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
      { type: "layout", slots: ["main"] },
      { type: "widget-retry", id: "main", attempt: 1, error: diagnostic },
      { type: "widget-error", id: "main", attempt: 2, error: diagnostic },
    ])
    expect(result.errors.get("main")).toEqual(diagnostic)
  })

  it("stops a suspended evaluation on abort and ignores its late rejection", async () => {
    const controller = new AbortController()
    let start!: () => void
    const started = new Promise<void>((resolve) => {
      start = resolve
    })
    let reject!: (reason: Error) => void
    const waiting = new Promise<never>((_, fail) => {
      reject = fail
    })
    const read = vi.fn(() => {
      start()
      throw waiting
    })
    const onEvent = vi.fn()
    const pending = resolveDashboardSlots({
      slots: ["main"],
      catalog,
      signal: controller.signal,
      extraImports: { host: { read } },
      generate: () => resourceSource,
      onEvent,
    })

    await started
    controller.abort()
    const result = await pending
    expect(result.errors.get("main")).toMatchObject({ code: "ABORTED" })
    reject(new Error("Late resource rejection"))
    await Promise.resolve()
    expect(read).toHaveBeenCalledTimes(1)
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual([
      "layout",
      "widget-error",
    ])
  })

  it("emits fast slots independently and sends repair feedback to the failed slot only", async () => {
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })
    let fastSlotsReady!: () => void
    const fastSlots = new Promise<void>((resolve) => {
      fastSlotsReady = resolve
    })
    const events: DashboardResolveEvent[] = []
    const slots = ["revenue", "alerts", "regions"]
    const generate = vi.fn(
      async ({ id, attempt, feedback }: DashboardGenerateContext) => {
        if (id === "revenue") {
          if (attempt === 1) {
            return "export const View = () =>\n  <Text>{missing}</Text>"
          }
          expect(feedback).toMatchObject({
            code: "UNKNOWN_IDENTIFIER",
            category: "binding",
            span: { line: 2, column: 10 },
          })
          expect(
            events.find((event) => event.type === "widget-retry")?.error
          ).toBe(feedback)
          await wait
        } else {
          expect(feedback).toBeUndefined()
        }
        return `export const View = () => <Text>${id}</Text>`
      }
    )
    const pending = resolveDashboardSlots({
      slots,
      catalog,
      generate,
      onEvent(event) {
        events.push(event)
        if (event.type === "widget" && event.id === "regions") {
          fastSlotsReady()
        }
      },
    })
    expect(events[0]).toEqual({ type: "layout", slots })
    expect(generate.mock.calls.map(([ctx]) => ctx.id)).toEqual(slots)
    await fastSlots
    expect(events).toMatchObject([
      { type: "layout", slots },
      {
        type: "widget-retry",
        id: "revenue",
        attempt: 1,
        error: { code: "UNKNOWN_IDENTIFIER", span: { line: 2, column: 10 } },
      },
      { type: "widget", id: "alerts", attempt: 1 },
      { type: "widget", id: "regions", attempt: 1 },
    ])
    release()
    const result = await pending
    expect(events[4]).toMatchObject({
      type: "widget",
      id: "revenue",
      attempt: 2,
      tree: { children: ["revenue"] },
    })
    expect([...result.resolved.keys()]).toEqual(slots)
    expect(result.slots).toEqual(slots)
    expect(result.errors.size).toBe(0)
  })

  it("returns exhausted errors alongside successful slots", async () => {
    const onEvent = vi.fn()
    const result = await resolveDashboardSlots({
      slots: ["bad", "good"],
      catalog,
      maxAttempts: 1,
      onEvent,
      generate: ({ id }) =>
        id === "bad"
          ? "export const Other = () => <Text />"
          : "export const View = () => <Text>Good</Text>",
    })
    expect(result.errors.get("bad")).toMatchObject({ code: "MISSING_EXPORT" })
    expect(result.resolved.get("good")?.tree).toMatchObject({
      children: ["Good"],
    })
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: "widget-error", id: "bad", attempt: 1 })
    )
    expect(onEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "widget-retry" })
    )
  })
})
