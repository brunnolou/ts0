import type {
  Box,
  DomDriver,
  SlotOwnedState,
  SlotRef,
  ValidatedSlotPatch,
} from "./types.js"
import { validateBudget } from "./types.js"

/** Pure deterministic node tracked by `createHeadlessDriver` for SSR and replay tests. @experimental */
type HeadlessNode = {
  box: Box
  readonly attrs: Map<string, string | boolean>
  readonly vars: Map<string, string>
  text: string
  focusCount: number
  scrollCount: number
}

/** Trace event recorded deterministically by `createHeadlessDriver`. @experimental */
type HeadlessTraceEntry =
  | { readonly op: "measure"; readonly hit: boolean }
  | { readonly op: "patch" }
  | { readonly op: "clear" }
  | { readonly op: "focus" }
  | { readonly op: "scrollIntoView" }
  | { readonly op: "announce"; readonly text: string }

type HeadlessDriverOptions = {
  /** Maximum retained entries in each of `trace` and `announcements`. Zero disables both. */
  readonly maxHistory?: number
}

/** Headless deterministic `DomDriver` for SSR, unit tests, and replay verification. @experimental */
type HeadlessDriver = DomDriver<HeadlessNode> & {
  createNode(initialBox?: Partial<Box>): HeadlessNode
  setMetrics(node: HeadlessNode, patch: Partial<Box>): void
  triggerResize(
    ref: SlotRef,
    onResize: (ref: SlotRef, box: Box) => void,
    node: HeadlessNode
  ): void
  readSnapshot(node: HeadlessNode): {
    readonly attrs: Readonly<Record<string, string | boolean>>
    readonly vars: Readonly<Record<string, string>>
    readonly text: string
  }
  focusedNode: HeadlessNode | null
  scrolledNode: HeadlessNode | null
  readonly announcements: readonly string[]
  readonly trace: readonly HeadlessTraceEntry[]
}

function makeBox(metrics: Partial<Box> = {}): Box {
  const width = metrics.width ?? metrics.clientWidth ?? 0
  const height = metrics.height ?? metrics.clientHeight ?? 0
  const left = metrics.left ?? 0
  const top = metrics.top ?? 0
  return {
    left,
    top,
    clientLeft: metrics.clientLeft ?? 0,
    clientTop: metrics.clientTop ?? 0,
    clientWidth: metrics.clientWidth ?? width,
    clientHeight: metrics.clientHeight ?? height,
    width,
    height,
    dir: metrics.dir === "rtl" ? "rtl" : "ltr",
  }
}

/** Creates a zero-DOM, deterministic driver for SSR, unit tests, and replay. */
function createHeadlessDriver(
  options: HeadlessDriverOptions = {}
): HeadlessDriver {
  const { maxHistory } = options
  validateBudget(maxHistory, "maxHistory", ["maxHistory"])
  let focusedNode: HeadlessNode | null = null
  let scrolledNode: HeadlessNode | null = null
  const announcements: string[] = []
  const trace: HeadlessTraceEntry[] = []

  function record<T>(history: T[], entry: T): void {
    if (maxHistory === 0) {
      return
    }
    if (history.length === maxHistory) {
      history.shift()
    }
    history.push(entry)
  }

  function createNode(initialBox?: Partial<Box>): HeadlessNode {
    return {
      box: makeBox(initialBox),
      attrs: new Map<string, string | boolean>(),
      vars: new Map<string, string>(),
      text: "",
      focusCount: 0,
      scrollCount: 0,
    }
  }

  function setMetrics(node: HeadlessNode, patch: Partial<Box>): void {
    node.box = makeBox({ ...node.box, ...patch })
  }

  function triggerResize(
    ref: SlotRef,
    onResize: (ref: SlotRef, box: Box) => void,
    node: HeadlessNode
  ): void {
    onResize(ref, { ...node.box })
  }

  function readSnapshot(node: HeadlessNode): {
    readonly attrs: Readonly<Record<string, string | boolean>>
    readonly vars: Readonly<Record<string, string>>
    readonly text: string
  } {
    return {
      attrs: Object.fromEntries(node.attrs),
      vars: Object.fromEntries(node.vars),
      text: node.text,
    }
  }

  const driver: HeadlessDriver = {
    createNode,
    setMetrics,
    triggerResize,
    readSnapshot,
    get focusedNode() {
      return focusedNode
    },
    get scrolledNode() {
      return scrolledNode
    },
    announcements,
    trace,

    measure(node: HeadlessNode): Box | null {
      record(trace, { op: "measure", hit: true })
      return { ...node.box }
    },

    applyPatch(
      node: HeadlessNode,
      patch: ValidatedSlotPatch,
      owned: SlotOwnedState
    ): void {
      for (const attr of owned.attrs) {
        if (!Object.hasOwn(patch.attrs, attr)) {
          node.attrs.delete(attr)
        }
      }
      for (const [attr, val] of Object.entries(patch.attrs)) {
        node.attrs.set(attr, val)
      }
      owned.attrs = new Set(Object.keys(patch.attrs))

      for (const v of owned.vars) {
        if (!Object.hasOwn(patch.vars, v)) {
          node.vars.delete(v)
        }
      }
      for (const [v, val] of Object.entries(patch.vars)) {
        node.vars.set(v, val)
      }
      owned.vars = new Set(Object.keys(patch.vars))

      if (patch.text !== undefined) {
        node.text = patch.text
        owned.hadText = true
      } else if (owned.hadText) {
        node.text = ""
        owned.hadText = false
      }
      record(trace, { op: "patch" })
    },

    clearOwned(node: HeadlessNode, owned: SlotOwnedState): void {
      for (const attr of owned.attrs) {
        node.attrs.delete(attr)
      }
      for (const v of owned.vars) {
        node.vars.delete(v)
      }
      if (owned.hadText) {
        node.text = ""
      }
      owned.attrs.clear()
      owned.vars.clear()
      owned.hadText = false
      record(trace, { op: "clear" })
    },

    focus(node: HeadlessNode): void {
      focusedNode = node
      node.focusCount += 1
      record(trace, { op: "focus" })
    },

    scrollIntoView(node: HeadlessNode): void {
      scrolledNode = node
      node.scrollCount += 1
      record(trace, { op: "scrollIntoView" })
    },

    announce(text: string): void {
      record(announcements, text)
      record(trace, { op: "announce", text })
    },

    dispose(): void {
      focusedNode = null
      scrolledNode = null
    },
  }

  return driver
}

export { createHeadlessDriver }
export type {
  HeadlessDriver,
  HeadlessDriverOptions,
  HeadlessNode,
  HeadlessTraceEntry,
}
