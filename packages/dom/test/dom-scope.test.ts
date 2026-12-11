import { compile, type Data } from "@ts0/core"
import { describe, expect, it } from "vitest"
import {
  createDomScope,
  FULL_SLOT_GRANT,
  createHeadlessDriver,
  DomError,
  normalizeDomEvent,
  type DomPolicy,
  type DomTraceEntry,
  type SlotGrant,
  type TurnInput,
} from "../src/index.js"

const BOARD_SOURCE = `
import { measure, focus, preventDefault, scrollIntoView, announce } from "@ts0/dom/guest"

type Ticket = {
  readonly id: string
  readonly title: string
  readonly amount: number
  readonly status: "open" | "refunded"
}

type State = {
  readonly tickets: readonly Ticket[]
  readonly focusedId: string | null
  readonly selectedId: string | null
  readonly layout: "compact" | "split"
  readonly paneWidth: number
  readonly query: string
  readonly searchSeq: number
  readonly loadingSearch: boolean
  readonly searchError: string | null
  readonly confirmTicketId: string | null
  readonly refundSeq: number
  readonly refundPending: boolean
  readonly refundError: string | null
  readonly audit: readonly { readonly id: number; readonly msg: string }[]
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max)
}

export const init = (
  tickets: readonly Ticket[],
  audit: readonly { readonly id: number; readonly msg: string }[]
) => {
  const firstId = tickets.length > 0 ? tickets[0].id : null
  return {
    state: {
      tickets,
      focusedId: firstId,
      selectedId: firstId,
      layout: "split",
      paneWidth: 320,
      query: "",
      searchSeq: 0,
      loadingSearch: false,
      searchError: null,
      confirmTicketId: null,
      refundSeq: 0,
      refundPending: false,
      refundError: null,
      audit,
    },
    effects: [],
  }
}

export function onResize(state: State, boxWidth: number) {
  if (boxWidth <= 0) {
    return { state, effects: [] }
  }
  const compact = boxWidth < 640
  const maxPane = Math.max(200, Math.floor(boxWidth * 0.5))
  return {
    state: {
      ...state,
      layout: compact ? "compact" : "split",
      paneWidth: clamp(state.paneWidth, 200, maxPane),
    },
    effects: [],
  }
}

export function onDividerDrag(state: State, clientX: number) {
  const box = measure("root")
  if (!box || box.clientWidth <= 0) {
    return { state, effects: [] }
  }
  const left = box.left + box.clientLeft
  const maxPane = Math.max(200, Math.floor(box.clientWidth * 0.5))
  const nextWidth = clamp(Math.round(clientX - left), 200, maxPane)
  return {
    state: { ...state, paneWidth: nextWidth },
    effects: [],
  }
}

export function onCardKeyDown(state: State, ev: { key: string }) {
  const count = state.tickets.length
  if (count === 0) {
    return { state, effects: [] }
  }
  const curIdx = state.tickets.findIndex((t) => t.id === state.focusedId)
  const idx = curIdx < 0 ? 0 : curIdx
  let nextIdx = -1
  if (ev.key === "ArrowDown") {
    nextIdx = (idx + 1) % count
  } else if (ev.key === "ArrowUp") {
    nextIdx = (idx - 1 + count) % count
  } else if (ev.key === "Home") {
    nextIdx = 0
  } else if (ev.key === "End") {
    nextIdx = count - 1
  } else if (ev.key === "Enter") {
    preventDefault()
    return {
      state: { ...state, selectedId: state.tickets[idx].id },
      effects: [],
    }
  } else {
    return { state, effects: [] }
  }
  preventDefault()
  const nextId = state.tickets[nextIdx].id
  focus(\`card:\${nextId}\`)
  scrollIntoView(\`card:\${nextId}\`)
  return {
    state: { ...state, focusedId: nextId, selectedId: nextId },
    effects: [],
  }
}

export function onSearchInput(state: State, query: string) {
  const nextSeq = state.searchSeq + 1
  return {
    state: {
      ...state,
      query,
      searchSeq: nextSeq,
      loadingSearch: true,
      searchError: null,
    },
    effects: [{ type: "search", requestId: nextSeq, query }],
  }
}

export function onSearchResult(
  state: State,
  requestId: number,
  tickets: readonly Ticket[] | null,
  error: string | null
) {
  if (requestId !== state.searchSeq) {
    return { state, effects: [] }
  }
  if (error !== null || tickets === null) {
    return {
      state: { ...state, loadingSearch: false, searchError: error ?? "Search failed" },
      effects: [],
    }
  }
  const stillFocused = tickets.some((t) => t.id === state.focusedId)
  const nextFocused = stillFocused
    ? state.focusedId
    : tickets.length > 0
      ? tickets[0].id
      : null
  return {
    state: {
      ...state,
      tickets,
      focusedId: nextFocused,
      selectedId: nextFocused,
      loadingSearch: false,
      searchError: null,
    },
    effects: [],
  }
}

export function onRequestRefund(state: State, ticketId: string) {
  const ticket = state.tickets.find((t) => t.id === ticketId)
  if (!ticket || ticket.status === "refunded") {
    return { state, effects: [] }
  }
  focus("confirm-yes")
  return {
    state: { ...state, confirmTicketId: ticketId, refundError: null },
    effects: [],
  }
}

export function onConfirmKeyDown(state: State, ev: { key: string }) {
  if (ev.key !== "Escape" || state.refundPending) {
    return { state, effects: [] }
  }
  preventDefault()
  if (state.focusedId !== null) {
    focus(\`card:\${state.focusedId}\`)
  }
  return {
    state: { ...state, confirmTicketId: null, refundError: null },
    effects: [],
  }
}

export function onConfirmRefund(state: State, reason: string) {
  if (state.confirmTicketId === null || state.refundPending) {
    return { state, effects: [] }
  }
  const nextSeq = state.refundSeq + 1
  return {
    state: {
      ...state,
      refundSeq: nextSeq,
      refundPending: true,
      refundError: null,
    },
    effects: [
      {
        type: "refund",
        requestId: nextSeq,
        ticketId: state.confirmTicketId,
        reason,
      },
    ],
  }
}

export function onRefundResult(
  state: State,
  requestId: number,
  ok: boolean,
  error: string | null
) {
  if (requestId !== state.refundSeq) {
    return { state, effects: [] }
  }
  if (!ok) {
    return {
      state: {
        ...state,
        refundPending: false,
        refundError: error ?? "Refund failed",
      },
      effects: [],
    }
  }
  const targetId = state.confirmTicketId
  const nextTickets = state.tickets.map((t) =>
    t.id === targetId ? { ...t, status: "refunded" } : t
  )
  if (targetId !== null) {
    announce(\`Refunded \${targetId}\`)
    focus(\`card:\${targetId}\`)
  }
  return {
    state: {
      ...state,
      tickets: nextTickets,
      confirmTicketId: null,
      refundPending: false,
      refundError: null,
    },
    effects: [],
  }
}

export function render(state: State) {
  const cardEntries = state.tickets.map((t) => [
    \`card:\${t.id}\`,
    {
      attrs: {
        role: "option",
        tabindex: t.id === state.focusedId ? "0" : "-1",
        "aria-selected": String(t.id === state.selectedId),
        "data-status": t.status,
      },
    },
  ])
  return {
    ...Object.fromEntries(cardEntries),
    root: {
      attrs: { "data-layout": state.layout },
      vars: { "--pane-width": state.paneWidth },
    },
    search: {
      attrs: {
        role: "searchbox",
        value: state.query,
        "aria-busy": String(state.loadingSearch),
      },
    },
    confirm: {
      attrs: {
        role: "alertdialog",
        "data-open": state.confirmTicketId !== null,
        "data-pending": state.refundPending,
        "data-error": state.refundError ?? undefined,
      },
    },
  }
}
`

function makeBoardPolicy(
  onDriverError?: (err: unknown, phase: string) => void
): DomPolicy<Data, Data> {
  return {
    slots: {
      root: {
        attrs: { "data-layout": "string" },
        vars: {
          "--pane-width": { min: 200, max: 600, unit: "px", integer: true },
        },
      },
      search: {
        attrs: { role: "string", value: "string", "aria-busy": "string" },
      },
      confirm: {
        attrs: {
          role: "string",
          "data-open": "boolean",
          "data-pending": "boolean",
          "data-error": "string",
        },
      },
      "confirm-yes": {
        attrs: { type: { enum: ["button"] }, disabled: "boolean" },
      },
      "card:*": {
        attrs: {
          role: "string",
          tabindex: "tabindex",
          "aria-selected": "string",
          "data-status": "string",
        },
      },
    },
    validateState: (s) => s as Data,
    validateEffect: (e) => {
      if (
        e === null ||
        typeof e !== "object" ||
        Array.isArray(e) ||
        typeof (e as Record<string, unknown>).type !== "string"
      ) {
        throw new DomError("INVALID_EFFECT", "Effect must declare string type.")
      }
      return e as Data
    },
    intentKind: (e) => (e as { type: string }).type,
    onDriverError,
  }
}

function keyEvent(cancelable: boolean, targetRef = "root") {
  return normalizeDomEvent(
    { type: "keydown", key: "Enter", cancelable, targetRef },
    { selfRef: "root" }
  )
}

function expectDomError(fn: () => unknown, code: DomError["code"]): DomError {
  try {
    fn()
  } catch (err) {
    expect(err).toBeInstanceOf(DomError)
    const domErr = err as DomError
    expect(domErr.code).toBe(code)
    return domErr
  }
  throw new Error(`Expected DomError(${code}) but succeeded`)
}

describe("@ts0/dom DomScope release gates & @ts0/core integration", () => {
  it("requires a valid explicit grant before replacing an attachment", () => {
    const driver = createHeadlessDriver()
    const scope = createDomScope(driver, makeBoardPolicy())
    const saved = driver.createNode()
    const replacement = driver.createNode()
    scope.attach("root", saved, FULL_SLOT_GRANT)
    for (const [grant, path] of [
      [undefined, ["grant"]],
      [{ focsu: true }, ["grant", "focsu"]],
      [{ focus: "yes" }, ["grant", "focus"]],
      [{ scroll: null }, ["grant", "scroll"]],
    ] as const) {
      expect(
        expectDomError(
          () =>
            scope.attach("root", replacement, grant as unknown as SlotGrant),
          "INVALID_INPUT"
        )
      ).toMatchObject({ slot: "root", phase: "input", path })
    }
    const revision = scope.run(
      { kind: "init" },
      () => {
        scope.imports.focus("root")
        return { state: null, effects: [] }
      },
      () => ({})
    )
    scope.flush(revision)
    expect(saved.focusCount).toBe(1)
    expect(replacement.focusCount).toBe(0)
  })

  it("clears guest-owned output when the same node loses its write grant", () => {
    const driver = createHeadlessDriver()
    const node = driver.createNode()
    node.attrs.set("title", "Owned by the host")
    const scope = createDomScope(driver, {
      slots: {
        root: {
          attrs: { "data-open": "boolean" },
          text: true,
          vars: { "--w": { min: 0, max: 100, unit: "px" } },
        },
      },
      validateState: (value) => value as Data,
      validateEffect: (value) => value as Data,
    })
    scope.attach("root", node, { write: true })
    const revision = scope.run(
      { kind: "init", allowedIntents: [] },
      () => ({ state: null, effects: [] }),
      () => ({
        root: {
          attrs: { "data-open": true },
          text: "Ready",
          vars: { "--w": 20 },
        },
      })
    )
    scope.flush(revision)
    expect(driver.readSnapshot(node)).toMatchObject({
      attrs: { "data-open": true },
      vars: { "--w": "20px" },
      text: "Ready",
    })
    scope.attach("root", node, { read: true })
    expect(driver.readSnapshot(node)).toEqual({
      attrs: { title: "Owned by the host" },
      vars: {},
      text: "",
    })
  })

  it("rejects malformed budgets at construction and preserves zero caps", () => {
    const driver = createHeadlessDriver()
    const policy = makeBoardPolicy()
    for (const key of [
      "maxSlots",
      "maxTextLength",
      "maxAttrLength",
      "maxTotalViewBytes",
      "maxEffects",
      "maxMeasures",
      "maxCommands",
      "maxAnnouncementLength",
    ]) {
      for (const invalid of [-1, 0.5, Infinity, NaN, "2", null]) {
        const error = expectDomError(
          () => createDomScope(driver, { ...policy, [key]: invalid }),
          "INVALID_INPUT"
        )
        expect(error).toMatchObject({ phase: "input", path: [key] })
        expect(error.message).toContain(key)
      }
      expect(() =>
        createDomScope(driver, { ...policy, [key]: 0 })
      ).not.toThrow()
    }
    expect(
      expectDomError(
        () =>
          createDomScope(driver, {
            ...policy,
            slots: { root: { text: { maxLength: NaN } } },
          }),
        "INVALID_INPUT"
      )
    ).toMatchObject({ path: ["slots", "root", "text", "maxLength"] })
    const scope = createDomScope(driver, { ...policy, maxEffects: 0 })
    expectDomError(
      () =>
        scope.run(
          { kind: "init", allowedIntents: ["search"] },
          () => ({ state: null, effects: [{ type: "search" }] }),
          () => ({})
        ),
      "BUDGET_EXCEEDED"
    )
  })

  it("admits a raw guest step result with one call per policy validator", () => {
    let states = 0
    let effects = 0
    const scope = createDomScope(createHeadlessDriver(), {
      ...makeBoardPolicy(),
      validateState(raw) {
        states += 1
        return Number(raw)
      },
      validateEffect(raw) {
        effects += 1
        return raw as { type: string }
      },
    })
    const program = compile(
      'import { announce } from "@ts0/dom/guest"\nexport function step() { announce("Ready"); return { state: "2", effects: [{ type: "search" }] } }',
      { imports: { "@ts0/dom/guest": scope.imports } }
    )
    const revision = scope.run(
      { kind: "init", allowedIntents: ["search"] },
      () => program.call("step"),
      (state) => {
        expect(state).toBe(2)
        return {}
      }
    )
    expect(revision).toMatchObject({
      state: 2,
      effects: [{ type: "search" }],
      commands: [{ type: "announce", text: "Ready" }],
    })
    expect([states, effects]).toEqual([1, 1])
    expectDomError(
      () =>
        scope.run(
          { kind: "init" },
          () => ({ effects: [] }),
          () => ({})
        ),
      "INVALID_STATE"
    )
    expect([states, effects]).toEqual([1, 1])
    expect(scope.currentRevision()).toBe(revision)
  })

  it("grants only the explicitly enabled capabilities when a grant is supplied", () => {
    const driver = createHeadlessDriver()
    const scope = createDomScope(driver, makeBoardPolicy())
    const readOnly = driver.createNode({ width: 800 })
    const focusOnly = driver.createNode({ width: 400 })
    scope.attach("root", readOnly, { read: true })
    scope.attach("card:t1", focusOnly, { focus: true })
    for (const badGrant of [null, [], new Date()]) {
      expectDomError(
        () => scope.attach("root", readOnly, badGrant as SlotGrant),
        "INVALID_INPUT"
      )
    }

    const revision = scope.run(
      { kind: "init" },
      () => {
        expect(scope.imports.measure("root")).toMatchObject({ width: 800 })
        expect(scope.imports.measure("card:t1")).toBeNull()
        for (const ref of ["root", "card:t1"]) {
          scope.imports.focus(ref)
          scope.imports.scrollIntoView(ref)
        }
        return { state: null, effects: [] }
      },
      () => ({
        root: { attrs: { "data-layout": "split" } },
        "card:t1": { attrs: { role: "option" } },
      })
    )
    scope.flush(revision)
    expect(readOnly.attrs.size).toBe(0)
    expect(focusOnly.attrs.size).toBe(0)
    expect(readOnly.focusCount).toBe(0)
    expect(focusOnly.focusCount).toBe(1)
    expect(driver.scrolledNode).toBeNull()
  })

  it("denies effects without an intent allowlist and rejects malformed allowlists", () => {
    const scope = createDomScope(createHeadlessDriver(), makeBoardPolicy())
    const step = () => ({ state: null, effects: [{ type: "search" }] })
    const error = expectDomError(
      () => scope.run({ kind: "init" }, step, () => ({})),
      "INTENT_DENIED"
    )
    expect(error).toMatchObject({ phase: "step", path: ["effects", 0] })
    expect(error.message).toMatch(/"search".*Allowed intents are none/)
    expect(scope.currentRevision()).toBeNull()
    for (const allowedIntents of ["search", [1], new Array(1)]) {
      expectDomError(
        () =>
          scope.run(
            { kind: "init", allowedIntents } as TurnInput,
            () => ({ state: null, effects: [] }),
            () => ({})
          ),
        "INVALID_INPUT"
      )
    }
    expect(
      scope.run(
        { kind: "init" },
        () => ({ state: null, effects: [] }),
        () => ({})
      ).effects
    ).toEqual([])
  })

  it("traces measurements and flushed operations even when an observer throws", () => {
    const driver = createHeadlessDriver()
    const entries: DomTraceEntry[] = []
    const errors: [unknown, string][] = []
    const failure = new Error("trace observer failed")
    const scope = createDomScope(driver, {
      ...makeBoardPolicy((err, phase) => {
        errors.push([err, phase])
        throw new Error("error observer failed")
      }),
      onTrace(entry) {
        entries.push(entry)
        if (entry.op === "measure" || entry.op === "patch") {
          throw failure
        }
      },
    })
    const node = driver.createNode({ width: 800 })
    scope.attach("root", node, FULL_SLOT_GRANT)
    scope.attach("search", driver.createNode(), FULL_SLOT_GRANT)
    const revision = scope.run(
      { kind: "init" },
      () => {
        scope.imports.measure("root")
        scope.imports.focus("root")
        scope.imports.scrollIntoView("root")
        scope.imports.announce("Updated")
        return { state: null, effects: [] }
      },
      () => ({ root: { attrs: { "data-layout": "split" } } })
    )
    scope.flush(revision)
    scope.flush(revision)
    const revisionId = revision.id
    expect(entries).toMatchObject([
      { op: "measure", ref: "root", box: { width: 800 } },
      { op: "patch", revisionId, ref: "root", patch: revision.view.root },
      { op: "clear", revisionId, ref: "search" },
      { op: "focus", revisionId, ref: "root" },
      { op: "scrollIntoView", revisionId, ref: "root" },
      { op: "announce", revisionId, text: "Updated" },
    ])
    expect(entries.every(Object.isFrozen)).toBe(true)
    expect(errors).toEqual([
      [failure, "trace"],
      [failure, "trace"],
    ])
    expect(driver.trace.map(({ op }) => op)).toEqual(
      entries.map(({ op }) => op)
    )
    expect(driver.readSnapshot(node).attrs["data-layout"]).toBe("split")
    expect(scope.currentRevision()).toBe(revision)
  })

  it("Gate 1: isolates two simultaneously mounted tenant scopes with identical slot names", () => {
    const driverA = createHeadlessDriver()
    const driverB = createHeadlessDriver()
    const scopeA = createDomScope(driverA, makeBoardPolicy())
    const scopeB = createDomScope(driverB, makeBoardPolicy())

    const rootA = driverA.createNode({ left: 10, clientWidth: 800, width: 800 })
    const rootB = driverB.createNode({ left: 99, clientWidth: 420, width: 420 })
    scopeA.attach("root", rootA, FULL_SLOT_GRANT)
    scopeB.attach("root", rootB, FULL_SLOT_GRANT)

    const revA = scopeA.run(
      { kind: "user-event", allowedIntents: [] },
      () => {
        const box = scopeA.imports.measure("root") as { left: number } | null
        return { state: { left: box?.left ?? -1 }, effects: [] }
      },
      () => ({ root: { attrs: { "data-layout": "split" } } })
    )
    const revB = scopeB.run(
      { kind: "user-event", allowedIntents: [] },
      () => {
        const box = scopeB.imports.measure("root") as { left: number } | null
        scopeB.imports.focus("root")
        return { state: { left: box?.left ?? -1 }, effects: [] }
      },
      () => ({ root: { attrs: { "data-layout": "compact" } } })
    )

    scopeA.flush(revA)
    scopeB.flush(revB)

    expect(revA.state).toEqual({ left: 10 })
    expect(revB.state).toEqual({ left: 99 })
    expect(driverA.readSnapshot(rootA).attrs["data-layout"]).toBe("split")
    expect(driverB.readSnapshot(rootB).attrs["data-layout"]).toBe("compact")
    expect(driverA.focusedNode).toBeNull()
    expect(driverB.focusedNode).toBe(rootB)

    scopeA.dispose()
    scopeB.dispose()
  })

  it("Gate 2: denies privileged refund effect returned during search input turn", () => {
    const driver = createHeadlessDriver()
    const scope = createDomScope(driver, makeBoardPolicy())
    const root = driver.createNode({ width: 800, clientWidth: 800 })
    scope.attach("root", root, FULL_SLOT_GRANT)

    const initialRev = scope.run(
      { kind: "init", allowedIntents: [] },
      () => ({ state: { step: "clean" }, effects: [] }),
      () => ({ root: { attrs: { "data-layout": "split" } } })
    )
    scope.flush(initialRev)

    // Untrusted guest tries to smuggle a refund effect from search input
    expectDomError(
      () =>
        scope.run(
          {
            kind: "user-event",
            allowedIntents: ["search"],
            event: keyEvent(true),
            onPreventDefault: () => {
              throw new Error("should not preventDefault on denied intent")
            },
          },
          () => {
            scope.imports.preventDefault()
            scope.imports.focus("root")
            return {
              state: { step: "hijacked" },
              effects: [{ type: "refund", ticketId: "t1" }],
            }
          },
          () => ({ root: { attrs: { "data-layout": "compact" } } })
        ),
      "INTENT_DENIED"
    )

    expect(scope.currentRevision()?.id).toBe(initialRev.id)
    expect(driver.readSnapshot(root).attrs["data-layout"]).toBe("split")
    expect(driver.focusedNode).toBeNull()
  })

  it("Gate 3: rolls back state, commands, and preventDefault when projection fails after reducer", () => {
    const driver = createHeadlessDriver()
    const scope = createDomScope(driver, makeBoardPolicy())
    const root = driver.createNode({ width: 800, clientWidth: 800 })
    scope.attach("root", root, FULL_SLOT_GRANT)

    let preventCount = 0
    expectDomError(
      () =>
        scope.run(
          {
            kind: "user-event",
            allowedIntents: [],
            event: keyEvent(true),
            onPreventDefault: () => {
              preventCount += 1
            },
          },
          () => {
            scope.imports.preventDefault()
            scope.imports.focus("root")
            scope.imports.announce("Should never announce")
            return { state: { ok: true }, effects: [] }
          },
          () => ({
            root: { attrs: { onclick: "alert(1)" } },
          })
        ),
      "INVALID_PATCH"
    )

    expect(preventCount).toBe(0)
    expect(scope.currentRevision()).toBeNull()
    expect(driver.focusedNode).toBeNull()
    expect(driver.announcements).toEqual([])
  })

  it("Gate 4: rejects stale revisions and late operations after scope disposal", () => {
    const driver = createHeadlessDriver()
    const scope = createDomScope(driver, makeBoardPolicy())
    const root = driver.createNode({ width: 800 })
    const lease = scope.attach("root", root, FULL_SLOT_GRANT)

    const rev1 = scope.run(
      { kind: "init", allowedIntents: [] },
      () => ({ state: 1, effects: [] }),
      () => ({ root: { attrs: { "data-layout": "split" } } })
    )
    const rev2 = scope.run(
      { kind: "resize", allowedIntents: [] },
      () => ({ state: 2, effects: [] }),
      () => ({ root: { attrs: { "data-layout": "compact" } } })
    )

    // Flushing rev1 after rev2 was accepted fails as stale
    expectDomError(() => scope.flush(rev1), "STALE_REVISION")
    scope.flush(rev2)
    expect(driver.readSnapshot(root).attrs["data-layout"]).toBe("compact")

    // Disposing clears owned attributes and rejects further turns/flushes, while lease.release stays safe
    scope.dispose()
    expect(driver.readSnapshot(root).attrs["data-layout"]).toBeUndefined()
    lease.release()

    expectDomError(() => scope.flush(rev2), "DISPOSED")
    expectDomError(
      () =>
        scope.run(
          { kind: "async-result", allowedIntents: [] },
          () => ({ state: 3, effects: [] }),
          () => ({})
        ),
      "DISPOSED"
    )
  })

  it("Gate 5: clears stale attributes, CSS vars, and omitted slots across revisions", () => {
    const driver = createHeadlessDriver()
    const scope = createDomScope(driver, makeBoardPolicy())
    const confirm = driver.createNode()
    const card1 = driver.createNode()
    scope.attach("confirm", confirm, FULL_SLOT_GRANT)
    scope.attach("card:t1", card1, FULL_SLOT_GRANT)

    const rev1 = scope.run(
      { kind: "init", allowedIntents: [] },
      () => ({ state: 1, effects: [] }),
      () => ({
        confirm: {
          attrs: {
            role: "alertdialog",
            "data-open": true,
            "data-error": "Timeout",
          },
        },
        "card:t1": {
          attrs: { role: "option", "aria-selected": "true" },
        },
      })
    )
    scope.flush(rev1)
    expect(driver.readSnapshot(confirm).attrs).toEqual({
      role: "alertdialog",
      "data-open": true,
      "data-error": "Timeout",
    })
    expect(driver.readSnapshot(card1).attrs["aria-selected"]).toBe("true")

    // Next revision omits data-open, data-error, and removes card:t1 entirely
    const rev2 = scope.run(
      { kind: "user-event", allowedIntents: [] },
      () => ({ state: 2, effects: [] }),
      () => ({
        confirm: { attrs: { role: "alertdialog" } },
      })
    )
    scope.flush(rev2)
    expect(driver.readSnapshot(confirm).attrs).toEqual({ role: "alertdialog" })
    expect(driver.readSnapshot(card1).attrs).toEqual({})
  })

  it("Gate 6: focuses newly mounted dialog control after run() and makes flush() idempotent", () => {
    const driver = createHeadlessDriver()
    const scope = createDomScope(driver, makeBoardPolicy())
    const triggerCard = driver.createNode()
    scope.attach("card:t1", triggerCard, FULL_SLOT_GRANT)

    // Guest requests focus on "confirm-yes" before it is mounted
    const rev = scope.run(
      { kind: "user-event", allowedIntents: [] },
      () => {
        scope.imports.focus("confirm-yes")
        return { state: { open: true }, effects: [] }
      },
      () => ({
        "card:t1": { attrs: { role: "option" } },
        "confirm-yes": { attrs: { type: "button", disabled: false } },
      })
    )

    // Simulate framework mount attaching confirm-yes before commit flush
    const confirmYes = driver.createNode()
    scope.attach("confirm-yes", confirmYes, { write: true, focus: true })

    scope.flush(rev)
    expect(driver.focusedNode).toBe(confirmYes)
    expect(confirmYes.focusCount).toBe(1)
    expect(driver.readSnapshot(confirmYes).attrs).toEqual({ type: "button" })

    // Re-flushing same revision is an idempotent no-op
    scope.flush(rev)
    expect(confirmYes.focusCount).toBe(1)
  })

  it("Gate 7: invokes onPreventDefault synchronously before run() returns only when admitted", () => {
    const driver = createHeadlessDriver()
    const scope = createDomScope(driver, makeBoardPolicy())
    let order: string[] = []

    const revCancelable = scope.run(
      {
        kind: "user-event",
        allowedIntents: [],
        event: keyEvent(true),
        onPreventDefault: () => {
          order.push("prevented")
        },
      },
      () => {
        order.push("step")
        scope.imports.preventDefault()
        return { state: 1, effects: [] }
      },
      () => {
        order.push("view")
        return {}
      }
    )
    order.push("after-run")
    expect(revCancelable.prevented).toBe(true)
    expect(order).toEqual(["step", "view", "prevented", "after-run"])

    // Non-cancelable or non-user-event never triggers onPreventDefault
    let blockedCount = 0
    const revNonCancelable = scope.run(
      {
        kind: "user-event",
        allowedIntents: [],
        event: keyEvent(false),
        onPreventDefault: () => {
          blockedCount += 1
        },
      },
      () => {
        scope.imports.preventDefault()
        return { state: 2, effects: [] }
      },
      () => ({})
    )
    expect(revNonCancelable.prevented).toBe(false)
    expect(blockedCount).toBe(0)
  })

  it("requires the host to opt in to cancelable delegated turns", () => {
    const scope = createDomScope(createHeadlessDriver(), makeBoardPolicy())
    let calls = 0
    const input = {
      kind: "user-event" as const,
      event: keyEvent(true, "descendant"),
      onPreventDefault: () => {
        calls++
      },
    }
    const step = () => {
      calls++
      scope.imports.preventDefault()
      return { state: 1, effects: [] }
    }
    expectDomError(() => scope.run(input, step, () => ({})), "INVALID_INPUT")
    expect(calls).toBe(0)
    expect(scope.currentRevision()).toBeNull()
    expect(
      scope.run(
        { ...input, allowDelegatedCancellation: true },
        step,
        () => ({})
      ).prevented
    ).toBe(true)
    expect(calls).toBe(2)
    expect(
      scope.run(
        { ...input, event: keyEvent(false, "descendant") },
        step,
        () => ({})
      ).prevented
    ).toBe(false)
    expect(calls).toBe(3)
  })

  it("bounds and escapes denied intent names while retaining the effect path", () => {
    const scope = createDomScope(createHeadlessDriver(), makeBoardPolicy())
    const name = "intent\n\u2028" + "x".repeat(200)
    const error = expectDomError(
      () =>
        scope.run(
          { kind: "user-event" },
          () => ({ state: 1, effects: [{ type: name }] }),
          () => ({})
        ),
      "INTENT_DENIED"
    )
    expect(error.message).toContain("…")
    expect(error.message).not.toContain("x".repeat(64))
    expect(error.message).not.toMatch(/[\n\u2028]/)
    expect(error.path).toEqual(["effects", 0])
  })

  it("reconciles back to last clean view and reports onDriverError when driver throws during flush", () => {
    const errors: string[] = []
    const baseDriver = createHeadlessDriver()
    let failWrites = false
    const flakyDriver = {
      ...baseDriver,
      applyPatch(
        node: Parameters<typeof baseDriver.applyPatch>[0],
        patch: Parameters<typeof baseDriver.applyPatch>[1],
        owned: Parameters<typeof baseDriver.applyPatch>[2]
      ) {
        if (failWrites && patch.attrs["data-layout"] === "compact") {
          throw new Error("Simulated DOM write failure")
        }
        return baseDriver.applyPatch(node, patch, owned)
      },
    }

    const scope = createDomScope(
      flakyDriver,
      makeBoardPolicy((err, phase) => {
        errors.push(`${phase}:${(err as Error).message}`)
      })
    )
    const root = baseDriver.createNode()
    scope.attach("root", root, FULL_SLOT_GRANT)

    const rev1 = scope.run(
      { kind: "init", allowedIntents: [] },
      () => ({ state: 1, effects: [] }),
      () => ({ root: { attrs: { "data-layout": "split" } } })
    )
    scope.flush(rev1)
    expect(baseDriver.readSnapshot(root).attrs["data-layout"]).toBe("split")

    failWrites = true
    const rev2 = scope.run(
      { kind: "resize", allowedIntents: [] },
      () => ({ state: 2, effects: [] }),
      () => ({ root: { attrs: { "data-layout": "compact" } } })
    )
    expect(scope.flush(rev2)).toEqual({
      error: new Error("Simulated DOM write failure"),
    })
    expect(errors).toEqual(["flush:Simulated DOM write failure"])
    expect(baseDriver.readSnapshot(root).attrs["data-layout"]).toBe("split")

    // Re-trying flush once driver recovers succeeds because rev2 was not marked flushed
    failWrites = false
    scope.flush(rev2)
    expect(baseDriver.readSnapshot(root).attrs["data-layout"]).toBe("compact")
  })

  it("resumes commands after a partial flush without repeating attempts", () => {
    const base = createHeadlessDriver()
    const failure = new Error("Scroll outcome is unknown")
    const reported: unknown[] = []
    const driver = {
      ...base,
      scrollIntoView(node: ReturnType<typeof base.createNode>) {
        base.scrollIntoView(node)
        throw failure
      },
    }
    const scope = createDomScope(
      driver,
      makeBoardPolicy((err) => {
        reported.push(err)
        throw new Error("Observer failure")
      })
    )
    const node = base.createNode()
    scope.attach("root", node, FULL_SLOT_GRANT)
    const revision = scope.run(
      { kind: "init" },
      () => {
        scope.imports.focus("root")
        scope.imports.scrollIntoView("root")
        scope.imports.announce("Completed")
        return { state: null, effects: [] }
      },
      () => ({ root: { attrs: { "data-layout": "split" } } })
    )
    expect(() => scope.flush(revision)).toThrow(failure)
    expect(reported).toEqual([failure])
    expect(node.focusCount).toBe(1)
    expect(node.scrollCount).toBe(1)
    expect(base.announcements).toEqual([])
    expect(node.attrs.size).toBe(0)
    expect(scope.currentRevision()).toBe(revision)

    scope.flush(revision)
    expect(node.attrs.get("data-layout")).toBe("split")
    expect(node.focusCount).toBe(1)
    expect(node.scrollCount).toBe(1)
    expect(base.announcements).toEqual(["Completed"])
    const traceLength = base.trace.length
    scope.flush(revision)
    expect(base.trace).toHaveLength(traceLength)
  })

  it("retains the newest headless history and can disable recording", () => {
    for (const maxHistory of [undefined, 2, 0]) {
      const driver = createHeadlessDriver({ maxHistory })
      const node = driver.createNode()
      driver.announce("first")
      driver.announce("second")
      driver.announce("third")
      driver.focus(node)
      expect(driver.announcements).toEqual(
        ["first", "second", "third"].slice(
          maxHistory === undefined ? 0 : 3 - maxHistory
        )
      )
      expect(driver.trace.map((entry) => entry.op)).toEqual(
        ["announce", "announce", "announce", "focus"].slice(
          maxHistory === undefined ? 0 : 4 - maxHistory
        )
      )
      expect(driver.focusedNode).toBe(node)
      expect(node.focusCount).toBe(1)
    }
    expectDomError(
      () => createHeadlessDriver({ maxHistory: -1 }),
      "INVALID_INPUT"
    )
  })

  it("Gate 8: runs end-to-end Ticket Triage UI on @ts0/core + @ts0/dom with === sharing & deterministic replay", () => {
    const tickets = [
      { id: "t1", title: "Billing duplicate", amount: 49, status: "open" },
      { id: "t2", title: "Card declined", amount: 120, status: "open" },
      { id: "t3", title: "Card chargeback", amount: 85, status: "open" },
    ]
    const audit = Array.from({ length: 200 }, (_, i) => ({
      id: i,
      msg: `entry-${i}`,
    }))

    function replayScenario() {
      const driver = createHeadlessDriver()
      const scope = createDomScope(driver, makeBoardPolicy())
      const program = compile(BOARD_SOURCE, {
        imports: { "@ts0/dom/guest": scope.imports },
        limits: { maxFuel: 200_000, maxMemory: 524_288 },
      })

      expect(program.imports).toEqual([
        { module: "@ts0/dom/guest", name: "announce" },
        { module: "@ts0/dom/guest", name: "focus" },
        { module: "@ts0/dom/guest", name: "measure" },
        { module: "@ts0/dom/guest", name: "preventDefault" },
        { module: "@ts0/dom/guest", name: "scrollIntoView" },
      ])

      const rootEl = driver.createNode({
        left: 20,
        clientLeft: 2,
        width: 1000,
        clientWidth: 1000,
        height: 600,
      })
      const searchEl = driver.createNode({ width: 300, height: 36 })
      const confirmEl = driver.createNode({ width: 400, height: 220 })
      const confirmYesEl = driver.createNode({ width: 100, height: 36 })
      const cardEls = new Map(
        tickets.map((t) => [
          t.id,
          driver.createNode({ width: 300, height: 80 }),
        ])
      )

      scope.attach("root", rootEl, FULL_SLOT_GRANT)
      scope.attach("search", searchEl, FULL_SLOT_GRANT)
      scope.attach("confirm", confirmEl, FULL_SLOT_GRANT)
      for (const [id, node] of cardEls) {
        scope.attach(`card:${id}`, node, FULL_SLOT_GRANT)
      }

      const project = (s: Data) => program.call("render", [s])
      let preventCount = 0

      // 1. Init
      let rev = scope.run(
        { kind: "init", allowedIntents: [] },
        () =>
          program.call("init", [tickets, audit]) as {
            state: Data
            effects: readonly Data[]
          },
        project
      )
      scope.flush(rev)
      const initialAuditRef = (rev.state as { audit: unknown }).audit

      // 2. Resize to compact, then back to split
      driver.setMetrics(rootEl, { width: 480, clientWidth: 480 })
      rev = scope.run(
        { kind: "resize", allowedIntents: [] },
        () =>
          program.call("onResize", [
            rev.state,
            (scope.imports.measure("root") as { clientWidth: number })
              .clientWidth,
          ]) as { state: Data; effects: readonly Data[] },
        project
      )
      scope.flush(rev)
      expect((rev.state as { layout: string }).layout).toBe("compact")

      driver.setMetrics(rootEl, { width: 1000, clientWidth: 1000 })
      rev = scope.run(
        { kind: "resize", allowedIntents: [] },
        () =>
          program.call("onResize", [rev.state, 1000]) as {
            state: Data
            effects: readonly Data[]
          },
        project
      )
      scope.flush(rev)
      expect((rev.state as { layout: string }).layout).toBe("split")

      // 3. Drag divider using measure("root")
      rev = scope.run(
        { kind: "user-event", allowedIntents: [] },
        () =>
          program.call("onDividerDrag", [rev.state, 400]) as {
            state: Data
            effects: readonly Data[]
          },
        project
      )
      scope.flush(rev)
      expect(driver.readSnapshot(rootEl).vars["--pane-width"]).toBe("378px")
      expect(
        Object.is((rev.state as { audit: unknown }).audit, initialAuditRef)
      ).toBe(true)

      // 4. Roving ArrowDown -> focuses card:t2 & prevents default
      const downEv = normalizeDomEvent(
        {
          type: "keydown",
          key: "ArrowDown",
          cancelable: true,
          targetRef: "card:t1",
        },
        { selfRef: "card:t1" }
      )
      rev = scope.run(
        {
          kind: "user-event",
          allowedIntents: [],
          event: downEv,
          onPreventDefault: () => {
            preventCount += 1
          },
        },
        () =>
          program.call("onCardKeyDown", [rev.state, downEv]) as {
            state: Data
            effects: readonly Data[]
          },
        project
      )
      scope.flush(rev)
      expect(preventCount).toBe(1)
      expect(driver.focusedNode).toBe(cardEls.get("t2"))
      expect(driver.scrolledNode).toBe(cardEls.get("t2"))

      // 5. Async search -> filters cards and clears omitted card:t1
      rev = scope.run(
        { kind: "user-event", allowedIntents: ["search"] },
        () =>
          program.call("onSearchInput", [rev.state, "card"]) as {
            state: Data
            effects: readonly Data[]
          },
        project
      )
      scope.flush(rev)
      expect(rev.effects).toEqual([
        { type: "search", requestId: 1, query: "card" },
      ])
      expect(driver.readSnapshot(searchEl).attrs["aria-busy"]).toBe("true")

      const filtered = tickets.filter((t) =>
        t.title.toLowerCase().includes("card")
      )
      rev = scope.run(
        { kind: "async-result", allowedIntents: [] },
        () =>
          program.call("onSearchResult", [rev.state, 1, filtered, null]) as {
            state: Data
            effects: readonly Data[]
          },
        project
      )
      scope.flush(rev)
      expect(driver.readSnapshot(cardEls.get("t1")!).attrs).toEqual({})

      // 6. Open refund dialog, mount confirm-yes, flush focuses confirm-yes
      rev = scope.run(
        { kind: "user-event", allowedIntents: [] },
        () =>
          program.call("onRequestRefund", [rev.state, "t2"]) as {
            state: Data
            effects: readonly Data[]
          },
        project
      )
      scope.attach("confirm-yes", confirmYesEl, FULL_SLOT_GRANT)
      scope.flush(rev)
      expect(driver.focusedNode).toBe(confirmYesEl)
      expect(driver.readSnapshot(confirmEl).attrs["data-open"]).toBe(true)

      // 7. Confirm refund -> 1st failure -> retry success -> announces & restores focus
      rev = scope.run(
        { kind: "user-event", allowedIntents: ["refund"] },
        () =>
          program.call("onConfirmRefund", [rev.state, "Customer request"]) as {
            state: Data
            effects: readonly Data[]
          },
        project
      )
      scope.flush(rev)
      expect(rev.effects).toEqual([
        {
          type: "refund",
          requestId: 1,
          ticketId: "t2",
          reason: "Customer request",
        },
      ])

      rev = scope.run(
        { kind: "async-result", allowedIntents: [] },
        () =>
          program.call("onRefundResult", [
            rev.state,
            1,
            false,
            "Gateway timeout",
          ]) as { state: Data; effects: readonly Data[] },
        project
      )
      scope.flush(rev)
      expect(driver.readSnapshot(confirmEl).attrs["data-error"]).toBe(
        "Gateway timeout"
      )

      rev = scope.run(
        { kind: "user-event", allowedIntents: ["refund"] },
        () =>
          program.call("onConfirmRefund", [rev.state, "Customer request"]) as {
            state: Data
            effects: readonly Data[]
          },
        project
      )
      scope.flush(rev)

      rev = scope.run(
        { kind: "async-result", allowedIntents: [] },
        () =>
          program.call("onRefundResult", [rev.state, 2, true, null]) as {
            state: Data
            effects: readonly Data[]
          },
        project
      )
      scope.flush(rev)

      expect(driver.announcements).toEqual(["Refunded t2"])
      expect(driver.focusedNode).toBe(cardEls.get("t2"))
      expect(driver.readSnapshot(confirmEl).attrs["data-open"]).toBeUndefined()
      expect(driver.readSnapshot(cardEls.get("t2")!).attrs["data-status"]).toBe(
        "refunded"
      )

      return {
        state: rev.state,
        trace: driver.trace,
        rootSnap: driver.readSnapshot(rootEl),
        confirmSnap: driver.readSnapshot(confirmEl),
        t2Snap: driver.readSnapshot(cardEls.get("t2")!),
      }
    }

    const r1 = replayScenario()
    const r2 = replayScenario()
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2))
  })

  it("rejects revisions minted by another scope even when numeric revision ids match", () => {
    const driverA = createHeadlessDriver()
    const driverB = createHeadlessDriver()
    const scopeA = createDomScope(driverA, {
      slots: { root: { attrs: { role: "string" } } },
      validateState: (s) => s as Data,
      validateEffect: (e) => e as Data,
    })
    const scopeB = createDomScope(driverB, {
      slots: { root: { attrs: { "data-b": "string" } } },
      validateState: (s) => s as Data,
      validateEffect: (e) => e as Data,
    })

    const nodeA = driverA.createNode()
    const nodeB = driverB.createNode()
    scopeA.attach("root", nodeA, FULL_SLOT_GRANT)
    scopeB.attach("root", nodeB, FULL_SLOT_GRANT)

    const revA = scopeA.run(
      { kind: "init", allowedIntents: [] },
      () => ({ state: "a", effects: [] }),
      () => ({ root: { attrs: { role: "main" } } })
    )
    const revB = scopeB.run(
      { kind: "init", allowedIntents: [] },
      () => ({ state: "b", effects: [] }),
      () => ({ root: { attrs: { "data-b": "forged" } } })
    )

    expect(revA.id).toBe(1)
    expect(revB.id).toBe(1)
    expectDomError(() => scopeA.flush(revB), "STALE_REVISION")
    expect(driverA.readSnapshot(nodeA).attrs).toEqual({})

    scopeA.flush(revA)
    expect(driverA.readSnapshot(nodeA).attrs).toEqual({ role: "main" })

    scopeA.dispose()
    scopeB.dispose()
  })

  it("keeps the latest observeResize cleanup handle active when an older cleanup runs", () => {
    const activeCleanups: string[] = []
    let nextObserverId = 0
    const driver = {
      ...createHeadlessDriver(),
      observeResize(
        _node: unknown,
        _ref: string,
        _onResize: (
          ref: string,
          box: {
            left: number
            top: number
            clientLeft: number
            clientTop: number
            clientWidth: number
            clientHeight: number
            width: number
            height: number
            dir: "ltr" | "rtl"
          }
        ) => void
      ) {
        const id = `obs-${++nextObserverId}`
        activeCleanups.push(id)
        return () => {
          const idx = activeCleanups.indexOf(id)
          if (idx >= 0) {
            activeCleanups.splice(idx, 1)
          }
        }
      },
    }

    const scope = createDomScope(driver, {
      slots: { root: {} },
      validateState: (s) => s as Data,
      validateEffect: (e) => e as Data,
    })
    const node = driver.createNode()
    const lease = scope.attach("root", node, FULL_SLOT_GRANT)

    const stop1 = scope.observeResize("root", () => {})
    const stop2 = scope.observeResize("root", () => {})
    expect(activeCleanups).toEqual(["obs-2"])

    // Re-invoking the stale first cleanup must not drop the active handle.
    stop1()
    expect(activeCleanups).toEqual(["obs-2"])

    // Releasing the lease or calling stop2 cleans up the second observer.
    lease.release()
    expect(activeCleanups).toEqual([])
    stop2()
    scope.dispose()
  })
})
