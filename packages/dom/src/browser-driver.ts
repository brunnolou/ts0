import {
  DomError,
  type Box,
  type DomDriver,
  type SlotOwnedState,
  type SlotRef,
  type ValidatedSlotPatch,
} from "./types.js"

// Resolve the native type only in consumer projects that load lib.dom.
type BrowserElement = typeof globalThis extends {
  readonly HTMLElement: { readonly prototype: infer Element }
}
  ? Element
  : never

/** Options configuring `createBrowserDriver`. @experimental */
type BrowserDriverOptions = {
  readonly announcerContainer?: BrowserElement | null
  readonly onAnnounce?: (text: string) => void
}

const VALUE_CONTROLS: ReadonlySet<string> = new Set([
  "INPUT",
  "TEXTAREA",
  "SELECT",
])

const BOOLEAN_IDL_CONTROLS: ReadonlyMap<
  string,
  { readonly tag: string; readonly prop: "checked" | "selected" }
> = new Map([
  ["checked", { tag: "INPUT", prop: "checked" }],
  ["selected", { tag: "OPTION", prop: "selected" }],
])

function finiteOrZero(n: number): number {
  return Number.isFinite(n) ? n : 0
}

function syncBooleanControl(
  node: HTMLElement,
  attr: string,
  next: boolean
): boolean {
  const spec = BOOLEAN_IDL_CONTROLS.get(attr.toLowerCase())
  if (spec === undefined) {
    return false
  }
  const tag = typeof node.tagName === "string" ? node.tagName.toUpperCase() : ""
  if (tag !== spec.tag) {
    return false
  }
  const control = node as unknown as Record<"checked" | "selected", boolean>
  if (control[spec.prop] !== next) {
    control[spec.prop] = next
  }
  if (next) {
    if (node.getAttribute(attr) !== "") {
      node.setAttribute(attr, "")
    }
  } else {
    node.removeAttribute(attr)
  }
  return true
}

function writeAttribute(
  node: HTMLElement,
  attr: string,
  val: string | boolean
): void {
  if (syncBooleanControl(node, attr, val === true || val === "")) {
    return
  }
  if (val === true) {
    if (node.getAttribute(attr) !== "") {
      node.setAttribute(attr, "")
    }
    return
  }
  if (val === false) {
    node.removeAttribute(attr)
    return
  }
  if (
    attr === "value" &&
    typeof node.tagName === "string" &&
    VALUE_CONTROLS.has(node.tagName.toUpperCase())
  ) {
    const input = node as HTMLInputElement
    if (input.value !== val) {
      input.value = val
    }
    return
  }
  if (node.getAttribute(attr) !== val) {
    node.setAttribute(attr, val)
  }
}

function clearAttribute(node: HTMLElement, attr: string): void {
  if (syncBooleanControl(node, attr, false)) {
    return
  }
  if (
    attr === "value" &&
    typeof node.tagName === "string" &&
    VALUE_CONTROLS.has(node.tagName.toUpperCase())
  ) {
    const input = node as HTMLInputElement
    if (input.value !== "") {
      input.value = ""
    }
    return
  }
  node.removeAttribute(attr)
}

/**
 * Creates a live browser `DomDriver` backed by real `HTMLElement`s,
 * `ResizeObserver`, and an isolated `aria-live` announcer region.
 * Never touches browser globals at module import time (safe in SSR/edge).
 */
function createBrowserDriver(
  options: BrowserDriverOptions = {}
): DomDriver<BrowserElement> {
  const observerCleanups = new Set<() => void>()
  let liveRegion: HTMLElement | null = null
  let pendingAnnounceRaf: number | null = null

  function cancelPendingAnnounce(): void {
    if (
      pendingAnnounceRaf !== null &&
      typeof cancelAnimationFrame === "function"
    ) {
      cancelAnimationFrame(pendingAnnounceRaf)
    }
    pendingAnnounceRaf = null
  }

  function ensureLiveRegion(): HTMLElement | null {
    if (liveRegion !== null) {
      return liveRegion
    }
    if (typeof document === "undefined") {
      return null
    }
    const container = options.announcerContainer ?? document.body
    if (!container) {
      return null
    }
    const region = document.createElement("div")
    region.setAttribute("role", "status")
    region.setAttribute("aria-live", "polite")
    region.setAttribute("aria-atomic", "true")
    region.style.position = "absolute"
    region.style.width = "1px"
    region.style.height = "1px"
    region.style.overflow = "hidden"
    region.style.clipPath = "inset(50%)"
    region.style.whiteSpace = "nowrap"
    container.appendChild(region)
    liveRegion = region
    return region
  }

  function measure(node: HTMLElement): Box | null {
    const rect = node.getBoundingClientRect()
    let dir: "ltr" | "rtl" = "ltr"
    if (typeof getComputedStyle === "function") {
      dir = getComputedStyle(node).direction === "rtl" ? "rtl" : "ltr"
    }
    return {
      left: finiteOrZero(rect.left),
      top: finiteOrZero(rect.top),
      clientLeft: finiteOrZero(node.clientLeft),
      clientTop: finiteOrZero(node.clientTop),
      clientWidth: finiteOrZero(node.clientWidth),
      clientHeight: finiteOrZero(node.clientHeight),
      width: finiteOrZero(rect.width),
      height: finiteOrZero(rect.height),
      dir,
    }
  }

  function applyPatch(
    node: HTMLElement,
    patch: ValidatedSlotPatch,
    owned: SlotOwnedState
  ): void {
    for (const attr of [...owned.attrs]) {
      if (!Object.hasOwn(patch.attrs, attr)) {
        clearAttribute(node, attr)
        owned.attrs.delete(attr)
      }
    }
    for (const [attr, val] of Object.entries(patch.attrs)) {
      writeAttribute(node, attr, val)
      owned.attrs.add(attr)
    }

    for (const v of [...owned.vars]) {
      if (!Object.hasOwn(patch.vars, v)) {
        node.style.removeProperty(v)
        owned.vars.delete(v)
      }
    }
    for (const [v, val] of Object.entries(patch.vars)) {
      if (node.style.getPropertyValue(v) !== val) {
        node.style.setProperty(v, val)
      }
      owned.vars.add(v)
    }

    if (patch.text !== undefined) {
      if (node.textContent !== patch.text) {
        node.textContent = patch.text
      }
      owned.hadText = true
    } else if (owned.hadText) {
      node.textContent = ""
      owned.hadText = false
    }
  }

  function clearOwned(node: HTMLElement, owned: SlotOwnedState): void {
    for (const attr of [...owned.attrs]) {
      clearAttribute(node, attr)
      owned.attrs.delete(attr)
    }
    for (const v of [...owned.vars]) {
      node.style.removeProperty(v)
      owned.vars.delete(v)
    }
    if (owned.hadText) {
      node.textContent = ""
      owned.hadText = false
    }
  }

  function focus(node: HTMLElement): void {
    node.focus()
  }

  function scrollIntoView(node: HTMLElement): void {
    node.scrollIntoView({ block: "nearest", inline: "nearest" })
  }

  function announce(text: string): void {
    if (options.onAnnounce !== undefined) {
      options.onAnnounce(text)
      return
    }
    cancelPendingAnnounce()
    const region = ensureLiveRegion()
    if (region === null) {
      return
    }
    if (region.textContent === text) {
      region.textContent = ""
      if (typeof requestAnimationFrame === "function") {
        pendingAnnounceRaf = requestAnimationFrame(() => {
          pendingAnnounceRaf = null
          if (liveRegion !== null) {
            liveRegion.textContent = text
          }
        })
      } else {
        region.textContent = text
      }
      return
    }
    region.textContent = text
  }

  function observeResize(
    node: HTMLElement,
    ref: SlotRef,
    onResize: (ref: SlotRef, box: Box) => void
  ): () => void {
    if (typeof ResizeObserver !== "function") {
      return () => {}
    }
    let active = true
    let lastKey = ""
    let burstCount = 0
    let burstStart = 0
    let pendingBox: Box | null = null
    let pendingKey = ""
    let trailingTimer: ReturnType<typeof setTimeout> | null = null

    function cancelTrailing(): void {
      if (trailingTimer !== null) {
        clearTimeout(trailingTimer)
        trailingTimer = null
      }
      pendingBox = null
      pendingKey = ""
    }

    const observer = new ResizeObserver(() => {
      if (!active) {
        return
      }
      const box = measure(node)
      if (box === null) {
        return
      }
      const key = `${box.width}:${box.height}:${box.clientWidth}:${box.clientHeight}`
      if (key === lastKey) {
        cancelTrailing()
        return
      }
      const now = Date.now()
      const elapsed = now - burstStart
      if (burstStart === 0 || elapsed > 50) {
        cancelTrailing()
        burstStart = now
        burstCount = 1
        lastKey = key
        onResize(ref, box)
        return
      }
      if (burstCount < 10) {
        cancelTrailing()
        burstCount += 1
        lastKey = key
        onResize(ref, box)
        return
      }
      pendingBox = box
      pendingKey = key
      if (trailingTimer === null) {
        trailingTimer = setTimeout(
          () => {
            trailingTimer = null
            if (!active) {
              return
            }
            const boxToSend = pendingBox
            const keyToSend = pendingKey
            pendingBox = null
            pendingKey = ""
            if (boxToSend !== null && keyToSend !== lastKey) {
              burstStart = Date.now()
              burstCount = 1
              lastKey = keyToSend
              onResize(ref, boxToSend)
            }
          },
          Math.max(1, 50 - elapsed)
        )
      }
    })

    observer.observe(node)
    const cleanup = (): void => {
      active = false
      cancelTrailing()
      observer.disconnect()
      observerCleanups.delete(cleanup)
    }
    observerCleanups.add(cleanup)
    return cleanup
  }

  function dispose(): void {
    cancelPendingAnnounce()
    for (const cleanup of [...observerCleanups]) {
      cleanup()
    }
    observerCleanups.clear()
    if (liveRegion !== null) {
      liveRegion.remove()
      liveRegion = null
    }
  }

  return {
    validateWritable(node, ref) {
      const tag = node.localName.toLowerCase()
      if (tag === "style" || tag === "script") {
        throw new DomError(
          "INVALID_INPUT",
          "Script and style elements cannot be writable slots.",
          { phase: "input", slot: ref, path: ["grant", "write"] }
        )
      }
    },
    measure,
    applyPatch,
    clearOwned,
    focus,
    scrollIntoView,
    announce,
    observeResize,
    dispose,
  }
}

export { createBrowserDriver }
export type { BrowserDriverOptions }
