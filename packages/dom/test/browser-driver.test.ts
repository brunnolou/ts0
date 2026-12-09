import type { Data } from "@ts0/core"
import { describe, expect, it, vi } from "vitest"
import {
  createBrowserDriver,
  createDomScope,
  FULL_SLOT_GRANT,
  type DomPolicy,
} from "../src/index.js"

function makeMockElement(tagName = "DIV") {
  const attrs = new Map<string, string>()
  const styles = new Map<string, string>()
  const children: unknown[] = []
  let textContent = ""
  let inputValue = ""
  let checked = false
  let selected = false
  let focusCalls = 0
  let scrollCalls = 0

  const el = {
    localName: tagName.toLowerCase(),
    tagName,
    clientLeft: 2,
    clientTop: 1,
    clientWidth: 320,
    clientHeight: 180,
    get textContent() {
      return textContent
    },
    set textContent(v: string) {
      textContent = v
    },
    get value() {
      return inputValue
    },
    set value(v: string) {
      inputValue = v
    },
    get checked() {
      return checked
    },
    set checked(v: boolean) {
      checked = v
    },
    get selected() {
      return selected
    },
    set selected(v: boolean) {
      selected = v
    },
    getBoundingClientRect() {
      return { left: 10, top: 20, width: 324, height: 182 }
    },
    getAttribute(k: string) {
      return attrs.get(k) ?? null
    },
    setAttribute(k: string, v: string) {
      attrs.set(k, v)
    },
    removeAttribute(k: string) {
      attrs.delete(k)
    },
    style: {
      position: "",
      width: "",
      height: "",
      overflow: "",
      clipPath: "",
      whiteSpace: "",
      getPropertyValue(k: string) {
        return styles.get(k) ?? ""
      },
      setProperty(k: string, v: string) {
        styles.set(k, v)
      },
      removeProperty(k: string) {
        styles.delete(k)
      },
    },
    appendChild(child: unknown) {
      children.push(child)
    },
    remove() {},
    focus() {
      focusCalls += 1
    },
    scrollIntoView() {
      scrollCalls += 1
    },
    _inspect() {
      return {
        attrs: Object.fromEntries(attrs),
        styles: Object.fromEntries(styles),
        textContent,
        inputValue,
        checked,
        selected,
        focusCalls,
        scrollCalls,
        children,
      }
    },
  }
  return el
}

it.each(["STYLE", "SCRIPT"])("refuses a writable %s attachment", (tag) => {
  const driver = createBrowserDriver()
  const scope = createDomScope(driver, {
    slots: { content: { text: true } },
    validateState: (value) => value as Data,
    validateEffect: (value) => value as Data,
  })
  const node = makeMockElement(tag) as unknown as HTMLElement
  expect(() => scope.attach("content", node, { write: true })).toThrow(
    expect.objectContaining({
      code: "INVALID_INPUT",
      slot: "content",
      path: ["grant", "write"],
    })
  )
  expect(() => scope.attach("content", node, { read: true })).not.toThrow()
})

describe("@ts0/dom browser driver & SSR safety", () => {
  it("imports and runs in Node without window or document globals", () => {
    expect(typeof (globalThis as Record<string, unknown>).window).toBe(
      "undefined"
    )
    expect(typeof (globalThis as Record<string, unknown>).document).toBe(
      "undefined"
    )

    const driver = createBrowserDriver()
    // measure works purely against a node without touching document
    const el = makeMockElement()
    const box = driver.measure(el as unknown as HTMLElement)
    expect(box).toEqual({
      left: 10,
      top: 20,
      clientLeft: 2,
      clientTop: 1,
      clientWidth: 320,
      clientHeight: 180,
      width: 324,
      height: 182,
      dir: "ltr",
    })
    // announce degrades cleanly when document is absent
    driver.announce("SSR safe")
    driver.dispose?.()
  })

  it("diffs attributes, boolean attrs, CSS vars, text, controlled input value, focus, scroll, and cleanup", () => {
    const driver = createBrowserDriver()
    const policy: DomPolicy<Data, Data> = {
      slots: {
        root: {
          attrs: { "data-open": "boolean", role: "string" },
          vars: { "--w": { min: 0, max: 500, unit: "px" } },
          text: true,
        },
        input: {
          attrs: { value: "string" },
        },
      },
      validateState: (s) => s as Data,
      validateEffect: (e) => e as Data,
    }

    const scope = createDomScope(driver, policy)
    const root = makeMockElement("DIV")
    const input = makeMockElement("INPUT")
    scope.attach("root", root as unknown as HTMLElement, FULL_SLOT_GRANT)
    scope.attach("input", input as unknown as HTMLElement, FULL_SLOT_GRANT)

    const rev1 = scope.run(
      { kind: "user-event", allowedIntents: [] },
      () => {
        scope.imports.focus("input")
        scope.imports.scrollIntoView("root")
        return { state: 1, effects: [] }
      },
      () => ({
        root: {
          attrs: { "data-open": true, role: "region" },
          vars: { "--w": 240 },
          text: "Hello",
        },
        input: { attrs: { value: "abc" } },
      })
    )
    scope.flush(rev1)

    expect(root._inspect()).toMatchObject({
      attrs: { "data-open": "", role: "region" },
      styles: { "--w": "240px" },
      textContent: "Hello",
      scrollCalls: 1,
    })
    expect(input._inspect()).toMatchObject({
      inputValue: "abc",
      focusCalls: 1,
    })

    // Omit data-open, --w, and text on rev2; all previously owned keys are cleaned up
    const rev2 = scope.run(
      { kind: "user-event", allowedIntents: [] },
      () => ({ state: 2, effects: [] }),
      () => ({
        root: { attrs: { role: "region" } },
        input: { attrs: { value: "abc" } },
      })
    )
    scope.flush(rev2)
    expect(root._inspect()).toMatchObject({
      attrs: { role: "region" },
      styles: {},
      textContent: "",
    })

    scope.dispose()
    expect(root._inspect().attrs).toEqual({})
    expect(input._inspect().inputValue).toBe("")
  })

  it("deduplicates unchanged ResizeObserver notifications and disconnects on dispose", () => {
    const callbacks: (() => void)[] = []
    let disconnectCount = 0
    class MockResizeObserver {
      constructor(cb: () => void) {
        callbacks.push(cb)
      }
      observe(): void {}
      disconnect(): void {
        disconnectCount += 1
      }
    }

    const g = globalThis as unknown as {
      ResizeObserver?: typeof MockResizeObserver
    }
    const prevRO = g.ResizeObserver
    g.ResizeObserver = MockResizeObserver
    try {
      const driver = createBrowserDriver()
      const scope = createDomScope(driver, {
        slots: { root: {} },
        validateState: (s) => s as Data,
        validateEffect: (e) => e as Data,
      })
      const el = makeMockElement("DIV")
      scope.attach("root", el as unknown as HTMLElement, FULL_SLOT_GRANT)

      const seenWidths: number[] = []
      scope.observeResize("root", (_ref, box) => {
        seenWidths.push(box.clientWidth)
      })

      // Fire 1st callback -> observed (320)
      callbacks[0]!()
      // Fire 2nd callback with same dimensions -> suppressed!
      callbacks[0]!()
      // Change clientWidth -> observed (480)
      el.clientWidth = 480
      callbacks[0]!()

      expect(seenWidths).toEqual([320, 480])

      scope.dispose()
      expect(disconnectCount).toBe(1)
    } finally {
      if (prevRO === undefined) {
        delete g.ResizeObserver
      } else {
        g.ResizeObserver = prevRO
      }
    }
  })

  it("syncs live checked and selected IDL properties after user toggles", () => {
    const driver = createBrowserDriver()
    const policy: DomPolicy<Data, Data> = {
      slots: {
        checkbox: { attrs: { checked: "boolean" } },
        opt: { attrs: { selected: "boolean" } },
      },
      validateState: (s) => s as Data,
      validateEffect: (e) => e as Data,
    }
    const scope = createDomScope(driver, policy)
    const checkbox = makeMockElement("INPUT")
    const option = makeMockElement("OPTION")
    scope.attach(
      "checkbox",
      checkbox as unknown as HTMLElement,
      FULL_SLOT_GRANT
    )
    scope.attach("opt", option as unknown as HTMLElement, FULL_SLOT_GRANT)

    // Rev 1: guest checks both
    let rev = scope.run(
      { kind: "user-event", allowedIntents: [] },
      () => ({ state: 1, effects: [] }),
      () => ({
        checkbox: { attrs: { checked: true } },
        opt: { attrs: { selected: true } },
      })
    )
    scope.flush(rev)
    expect(checkbox._inspect().checked).toBe(true)
    expect(option._inspect().selected).toBe(true)

    // User toggles both off in the live DOM (attribute still present)
    checkbox.checked = false
    option.selected = false

    // Rev 2: guest patches checked/selected=true again -> IDL props re-synced
    rev = scope.run(
      { kind: "user-event", allowedIntents: [] },
      () => ({ state: 2, effects: [] }),
      () => ({
        checkbox: { attrs: { checked: true } },
        opt: { attrs: { selected: true } },
      })
    )
    scope.flush(rev)
    expect(checkbox._inspect().checked).toBe(true)
    expect(option._inspect().selected).toBe(true)

    // Rev 3: guest clears checked/selected -> IDL props reset to false
    rev = scope.run(
      { kind: "user-event", allowedIntents: [] },
      () => ({ state: 3, effects: [] }),
      () => ({
        checkbox: { attrs: { checked: false } },
        opt: { attrs: { selected: false } },
      })
    )
    scope.flush(rev)
    expect(checkbox._inspect().checked).toBe(false)
    expect(checkbox._inspect().attrs.checked).toBeUndefined()
    expect(option._inspect().selected).toBe(false)
    expect(option._inspect().attrs.selected).toBeUndefined()

    // User checks again manually, then guest sets checked=true and disposes
    checkbox.checked = false
    rev = scope.run(
      { kind: "user-event", allowedIntents: [] },
      () => ({ state: 4, effects: [] }),
      () => ({ checkbox: { attrs: { checked: true } } })
    )
    scope.flush(rev)
    expect(checkbox._inspect().checked).toBe(true)

    scope.dispose()
    expect(checkbox._inspect().checked).toBe(false)
    expect(checkbox._inspect().attrs.checked).toBeUndefined()
  })

  it("clears identical aria-live announcements before re-speaking and cancels pending RAF on dispose", () => {
    const body = makeMockElement("BODY")
    const g = globalThis as unknown as {
      document?: {
        body: unknown
        createElement: (tag: string) => ReturnType<typeof makeMockElement>
      }
      requestAnimationFrame?: (cb: () => void) => number
      cancelAnimationFrame?: (id: number) => void
    }
    const prevDoc = g.document
    const prevRaf = g.requestAnimationFrame
    const prevCancel = g.cancelAnimationFrame

    const rafQueue = new Map<number, () => void>()
    const cancelledIds: number[] = []
    let nextRafId = 1

    g.document = {
      body,
      createElement: (tag: string) => makeMockElement(tag.toUpperCase()),
    }
    g.requestAnimationFrame = (cb: () => void) => {
      const id = nextRafId++
      rafQueue.set(id, cb)
      return id
    }
    g.cancelAnimationFrame = (id: number) => {
      cancelledIds.push(id)
      rafQueue.delete(id)
    }

    try {
      const announcements: string[] = []
      const customDriver = createBrowserDriver({
        onAnnounce: (text) => announcements.push(text),
      })
      const traced: unknown[] = []
      const scope = createDomScope(customDriver, {
        slots: {},
        validateState: () => null,
        validateEffect: () => null,
        onTrace: (entry) => traced.push(entry),
      })
      const revision = scope.run(
        { kind: "init" },
        () => {
          scope.imports.announce("Custom announcement")
          return { state: null, effects: [] }
        },
        () => ({})
      )
      scope.flush(revision)
      expect(traced).toEqual([
        {
          op: "announce",
          revisionId: revision.id,
          text: "Custom announcement",
        },
      ])
      expect(announcements).toEqual(["Custom announcement"])
      expect(body._inspect().children).toEqual([])
      scope.dispose()

      const driver = createBrowserDriver()
      driver.announce("Saved")
      const region = body._inspect().children[0] as ReturnType<
        typeof makeMockElement
      >
      expect(region.textContent).toBe("Saved")

      // Repeating identical announcement clears first, then re-applies in RAF
      driver.announce("Saved")
      expect(region.textContent).toBe("")
      expect(rafQueue.size).toBe(1)

      const firstCb = rafQueue.values().next().value!
      rafQueue.clear()
      firstCb()
      expect(region.textContent).toBe("Saved")

      // Repeating again then disposing cancels the queued RAF cleanly
      driver.announce("Saved")
      expect(region.textContent).toBe("")
      expect(rafQueue.size).toBe(1)
      driver.dispose?.()
      expect(cancelledIds).toEqual([2])
      expect(rafQueue.size).toBe(0)

      // Without requestAnimationFrame, re-announcement falls back synchronously
      delete g.requestAnimationFrame
      delete g.cancelAnimationFrame
      const fallbackDriver = createBrowserDriver()
      fallbackDriver.announce("Saved")
      fallbackDriver.announce("Saved")
      const fallbackRegion = body._inspect().children[1] as ReturnType<
        typeof makeMockElement
      >
      expect(fallbackRegion.textContent).toBe("Saved")
      fallbackDriver.dispose?.()
    } finally {
      if (prevDoc === undefined) {
        delete g.document
      } else {
        g.document = prevDoc
      }
      if (prevRaf === undefined) {
        delete g.requestAnimationFrame
      } else {
        g.requestAnimationFrame = prevRaf
      }
      if (prevCancel === undefined) {
        delete g.cancelAnimationFrame
      } else {
        g.cancelAnimationFrame = prevCancel
      }
    }
  })

  it("tracks attribute writes incrementally so rollback clears partial writes when a later write throws", () => {
    const throwingInput = makeMockElement("INPUT")
    Object.defineProperty(throwingInput, "value", {
      get() {
        return ""
      },
      set() {
        throw new Error("InvalidStateError: file input value cannot be set")
      },
    })

    const errors: unknown[] = []
    const driver = createBrowserDriver()
    const policy: DomPolicy<Data, Data> = {
      slots: {
        fileInput: {
          attrs: { title: "string", value: "string" },
        },
      },
      validateState: (s) => s as Data,
      validateEffect: (e) => e as Data,
      onDriverError(err) {
        errors.push(err)
      },
    }

    const scope = createDomScope(driver, policy)
    const lease = scope.attach(
      "fileInput",
      throwingInput as unknown as HTMLElement,
      FULL_SLOT_GRANT
    )

    const rev = scope.run(
      { kind: "user-event", allowedIntents: [] },
      () => ({ state: "err", effects: [] }),
      () => ({
        fileInput: { attrs: { title: "partial-title", value: "C:\\fakepath" } },
      })
    )

    // value assignment throws after title was written; reconcileLastCleanView must clear title
    expect(scope.flush(rev)).toEqual({
      error: new Error("InvalidStateError: file input value cannot be set"),
    })
    expect(errors).toHaveLength(1)
    expect(throwingInput._inspect().attrs.title).toBeUndefined()

    lease.release()
    scope.dispose()
  })

  it("delivers the final throttled resize snapshot after burst window and cancels trailing timer on cleanup", () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)

    const callbacks: (() => void)[] = []
    class MockResizeObserver {
      constructor(cb: () => void) {
        callbacks.push(cb)
      }
      observe(): void {}
      disconnect(): void {}
    }

    const g = globalThis as unknown as {
      ResizeObserver?: typeof MockResizeObserver
    }
    const prevRO = g.ResizeObserver
    g.ResizeObserver = MockResizeObserver

    try {
      const driver = createBrowserDriver()
      const scope = createDomScope(driver, {
        slots: { root: {} },
        validateState: (s) => s as Data,
        validateEffect: (e) => e as Data,
      })
      const el = makeMockElement("DIV")
      scope.attach("root", el as unknown as HTMLElement, FULL_SLOT_GRANT)

      const widths: number[] = []
      scope.observeResize("root", (_ref, box) => {
        widths.push(box.clientWidth)
      })

      // Fire 12 distinct widths within the same millisecond (burst cap = 10)
      for (let i = 1; i <= 12; i++) {
        el.clientWidth = 100 + i
        callbacks[0]!()
      }

      // First 10 delivered immediately; 11th and 12th coalesced into trailing delivery
      expect(widths).toEqual([101, 102, 103, 104, 105, 106, 107, 108, 109, 110])

      // Advance past the 50ms throttle window -> final (12th) width is delivered
      vi.advanceTimersByTime(50)
      expect(widths).toEqual([
        101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 112,
      ])

      // Start another burst and verify snapping back to lastKey cancels stale trailing timer
      vi.advanceTimersByTime(60)
      for (let i = 1; i <= 10; i++) {
        el.clientWidth = 200 + i
        callbacks[0]!()
      }
      el.clientWidth = 999
      callbacks[0]!() // throttled (pending = 999)
      el.clientWidth = 210
      callbacks[0]!() // snapped back to lastKey=210 -> cancels trailing timer
      vi.advanceTimersByTime(60)
      expect(widths.at(-1)).toBe(210)

      // Disposing cancels any queued trailing resize timer
      vi.advanceTimersByTime(60)
      for (let i = 1; i <= 11; i++) {
        el.clientWidth = 300 + i
        callbacks[0]!()
      }
      expect(widths.at(-1)).toBe(310)
      const countBeforeDispose = widths.length
      scope.dispose()
      vi.advanceTimersByTime(100)
      expect(widths).toHaveLength(countBeforeDispose)
    } finally {
      if (prevRO === undefined) {
        delete g.ResizeObserver
      } else {
        g.ResizeObserver = prevRO
      }
      vi.useRealTimers()
    }
  })
})
