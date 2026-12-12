import type { Arg, Data, SourceSpan } from "@ts0/core"
import { formatRenderError, renderTree } from "@ts0/react"
import type {
  Action,
  Command,
  CompiledTsxView,
  NodeAttributes,
  ReactRegistry,
  RenderErrorInfo,
  ValidatedElementNode,
  ValidatedTreeNode,
} from "@ts0/react"
import { Component, createElement } from "react"
import type { ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import type { Root } from "react-dom/client"
import { computeStyles } from "./view-refusal.js"
import type { ViewRefusal, ViewStyles } from "./view-refusal.js"
import type {
  CapturedImage,
  InteractAction,
  LayoutIssue,
  LayoutIssueKind,
  PreviewAdapter,
  PreviewFailure,
  PreviewSession,
  QueryMatch,
  SourceLocation,
  ViewportSize,
} from "./view-script.js"

type CaptureOptions = {
  readonly label?: string
  readonly dpr?: number
  readonly format?: "webp" | "jpeg" | "png"
  readonly quality?: number
  /** An opaque CSS colour to flatten the capture onto. */
  readonly background?: string
  readonly signal?: AbortSignal
}

type CaptureFn = (
  element: Element,
  options: CaptureOptions
) => Promise<
  { readonly ok: true; readonly image: CapturedImage } | PreviewFailure
>

type DomPreviewAdapterOptions = {
  readonly components: ReactRegistry
  readonly capture?: CaptureFn
  /**
   * Each session renders in its own off-screen same-origin `<iframe>`,
   * appended to this element. Defaults to `document.body`.
   */
  readonly container?: HTMLElement
  /** Prepares a session's iframe document. A returned function runs on dispose. */
  readonly setupDocument?: (doc: Document) => void | (() => void)
  /** Device pixels a capture may cover. Defaults to 8,388,608 (8 MP). */
  readonly maxCapturePixels?: number
  /** Defaults to 1280 x 800. */
  readonly defaultViewport?: ViewportSize
  /** Marks rendered elements for source mapping. Defaults to `data-ts0-preview-node`. */
  readonly nodeAttribute?: `data-${string}`
  /**
   * The audit reports visible text, outside `<svg>`, set in a smaller font, in
   * px. Defaults to 11.
   */
  readonly minFontSize?: number
  /**
   * Wraps each render in the frame, such as in the host's context providers.
   * Receives the frame's document.
   */
  readonly wrap?: (view: ReactNode, doc: Document) => ReactNode
}

type SnapdomCaptureOptions = {
  readonly useProxy?: string
}

type Box = {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly width: number
  readonly height: number
}

type Mounted = {
  readonly view: CompiledTsxView
  readonly components: ReactRegistry
  readonly data?: Arg
  readonly resolveElementId?: (span: SourceSpan) => string | undefined
  readonly styles?: ViewStyles
  readonly key: number
  /** Reduces and rerenders while this mount is current. */
  readonly dispatch: (action: Action) => boolean
  state?: Data
}

const INTERACTIVE =
  'button, a, input, select, textarea, [role="button"], [role="tab"]'
const CLIPPING = new Set(["hidden", "clip"])
// Replaced elements and an SVG root: one box each, even when inline.
const REPLACED = "img, svg, video, canvas, iframe"
// The style keys of each horizontal side, and its outward direction.
const SIDES = [
  {
    name: "left",
    sign: -1,
    padding: "paddingLeft",
    border: "borderLeftWidth",
    margin: "marginLeft",
  },
  {
    name: "right",
    sign: 1,
    padding: "paddingRight",
    border: "borderRightWidth",
    margin: "marginRight",
  },
] as const
const SETTLE_FONTS_MS = 150
// Outlasts the lull of 2 to 3 frames before a JS chart animation's first tick.
const SETTLE_QUIET_MS = 100
// Covers a JS chart animation such as Recharts' default 1,500 ms, after its
// 400 ms pie delay and the re-render that measures its container.
const SETTLE_MS = 2_500
const MUTATIONS = {
  childList: true,
  attributes: true,
  characterData: true,
  subtree: true,
}
const MAX_TEXT = 200
const MAX_ISSUE_TEXT = 80
const MAX_AUDIT_NODES = 2_000
// A capture that must fit a byte budget drops to these qualities, then to
// lower dprs down to MIN_FIT_DPR.
const FIT_QUALITIES = [0.8, 0.6, 0.4]
const MIN_FIT_DPR = 0.5
// The longest side of an image that a view script admits.
const MAX_CAPTURE_SIDE = 8192
const SVG = "http://www.w3.org/2000/svg"
const BLANK = "<!doctype html><html><head></head><body></body></html>"

// A CSS length in px, or 0.
function px(value: string) {
  return parseFloat(value) || 0
}

function failure(code: string, message: string) {
  return { ok: false as const, error: { code, message } }
}

// Resolves after `schedule` calls back, or rejects with the abort reason.
function waitFor(
  schedule: (done: () => void) => () => void,
  signal: AbortSignal | undefined
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason)
      return
    }
    let cancel = () => {}
    const abort = () => {
      cancel()
      reject(signal!.reason)
    }
    signal?.addEventListener("abort", abort, { once: true })
    cancel = schedule(() => {
      signal?.removeEventListener("abort", abort)
      resolve()
    })
  })
}

function nextFrame(win: Window | null, signal: AbortSignal | undefined) {
  return waitFor((done) => {
    if (typeof win?.requestAnimationFrame === "function") {
      const id = win.requestAnimationFrame(() => done())
      return () => win.cancelAnimationFrame(id)
    }
    const id = setTimeout(done, 0)
    return () => clearTimeout(id)
  }, signal)
}

// Waits until the stylesheets that `doc` links have loaded or failed, so a
// first render lays out with the host's CSS. Proceeds after SETTLE_MS.
function stylesheets(doc: Document, signal: AbortSignal | undefined) {
  const pending = Array.from(
    doc.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')
  ).filter((link) => !link.sheet)
  if (pending.length === 0) {
    return
  }
  return waitFor((done) => {
    let left = pending.length
    const stop = () => {
      clearTimeout(id)
      for (const link of pending) {
        link.removeEventListener("load", loaded)
        link.removeEventListener("error", loaded)
      }
    }
    const loaded = () => {
      left--
      if (left === 0) {
        stop()
        done()
      }
    }
    for (const link of pending) {
      link.addEventListener("load", loaded)
      link.addEventListener("error", loaded)
    }
    const id = setTimeout(() => {
      stop()
      done()
    }, SETTLE_MS)
    return stop
  }, signal)
}

// Waits until the DOM under `host` goes SETTLE_QUIET_MS without a mutation,
// a running animation that ends, or a loading web font (fonts count for at
// most SETTLE_FONTS_MS), and proceeds unsettled SETTLE_MS after `start`.
async function settle(
  host: HTMLElement,
  win: Window | null,
  signal: AbortSignal | undefined,
  start: number
) {
  const doc = host.ownerDocument
  let last = performance.now()
  const observer = new doc.defaultView!.MutationObserver(() => {
    last = performance.now()
  })
  observer.observe(host, MUTATIONS)
  try {
    while (performance.now() - start < SETTLE_MS) {
      await nextFrame(win, signal)
      const now = performance.now()
      const busy =
        (doc.fonts?.status === "loading" && now - start < SETTLE_FONTS_MS) ||
        doc.getAnimations?.().some(animating)
      if (busy) {
        last = now
      }
      if (now - last >= SETTLE_QUIET_MS) {
        return
      }
    }
  } finally {
    observer.disconnect()
  }
}

// An animation that repeats forever never settles, so it is not waited for.
function animating(animation: Animation) {
  return (
    animation.playState === "running" &&
    Number.isFinite(animation.effect?.getComputedTiming().endTime)
  )
}

// A computed colour without alpha, such as `rgb(255, 255, 255)`.
function opaque(color: string) {
  return (
    color !== "" &&
    color !== "transparent" &&
    !color.startsWith("rgba(") &&
    !color.includes("/")
  )
}

// The first opaque background of `element` or its ancestors, or white.
function backgroundOf(element: Element) {
  const win = element.ownerDocument.defaultView!
  for (
    let current: Element | null = element;
    current;
    current = current.parentElement
  ) {
    const color = win.getComputedStyle(current).backgroundColor
    if (opaque(color)) {
      return color
    }
  }
  return "#ffffff"
}

function boxOf(element: Element): Box {
  const { left, top, right, bottom, width, height } =
    element.getBoundingClientRect()
  return { left, top, right, bottom, width, height }
}

function shortText(element: Element, max = MAX_TEXT) {
  const text = (element.textContent ?? "").replace(/\s+/g, " ").trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function cssIdent(value: string) {
  return /^-?[A-Za-z_][\w-]*$/.test(value) ? value : undefined
}

function createDomPreviewAdapter(
  options: DomPreviewAdapterOptions
): PreviewAdapter {
  const {
    components,
    capture,
    container,
    setupDocument,
    defaultViewport = { width: 1280, height: 800 },
    nodeAttribute = "data-ts0-preview-node",
    maxCapturePixels = 8_388_608,
    minFontSize = 11,
    wrap,
  } = options
  if (!/^data-[a-z0-9-]+$/.test(nodeAttribute)) {
    throw new TypeError(
      "nodeAttribute must be a lowercase data-* attribute name."
    )
  }
  if (!Number.isSafeInteger(maxCapturePixels) || maxCapturePixels < 1) {
    throw new RangeError("maxCapturePixels must be a positive safe integer.")
  }
  if (!(Number.isFinite(minFontSize) && minFontSize > 0)) {
    throw new RangeError("minFontSize must be a positive finite number.")
  }
  return {
    createSession: () =>
      createSession({
        components,
        capture,
        container,
        setupDocument,
        viewport: defaultViewport,
        nodeAttribute,
        maxCapturePixels,
        minFontSize,
        wrap,
      }),
  }
}

function createSession({
  components,
  capture,
  container,
  setupDocument,
  viewport: initialViewport,
  nodeAttribute,
  maxCapturePixels,
  minFontSize,
  wrap,
}: {
  readonly components: ReactRegistry
  readonly capture: CaptureFn | undefined
  readonly container: HTMLElement | undefined
  readonly setupDocument: DomPreviewAdapterOptions["setupDocument"]
  readonly viewport: ViewportSize
  readonly nodeAttribute: `data-${string}`
  readonly maxCapturePixels: number
  readonly minFontSize: number
  readonly wrap: DomPreviewAdapterOptions["wrap"]
}): PreviewSession {
  let viewport = initialViewport
  let frame: HTMLIFrameElement | undefined
  let host: HTMLElement | undefined
  let root: Root | undefined
  // The styles hook's CSS, adopted by the frame document. A strict CSP
  // blocks an inline <style> but not a constructed stylesheet.
  let sheet: CSSStyleSheet | undefined
  let teardown: (() => void) | undefined
  let unguard: (() => void) | undefined
  let mounted: Mounted | undefined
  let mounts = 0
  // The default target of a key without one.
  let lastTarget: Element | undefined
  let disposed = false
  let commands: Command[] = []
  let errors: RenderErrorInfo[] = []
  // The latest render and its styled commit; an earlier render never commits.
  let styleRun = 0
  let styled: Promise<unknown> = Promise.resolve()
  const nodes = new Map<string, ValidatedElementNode>()
  const ids = new WeakMap<ValidatedElementNode, string>()
  // Guest values cannot name a session's marks.
  const token = `ts0p_${Math.random().toString(36).slice(2, 10)}_`
  let nextNode = 0
  let instances = new Map<string, Element>()
  let instanceIds = new WeakMap<Element, string>()
  let nextInstance = 0

  // A guest name that matches the mark in any case keeps the node unmarked.
  function nodeAttributes(
    node: ValidatedElementNode
  ): NodeAttributes | undefined {
    const guest = [node.props, node.commands, node.actions ?? {}].flatMap(
      (group) => Object.keys(group)
    )
    if (guest.some((name) => name.toLowerCase() === nodeAttribute)) {
      return undefined
    }
    let id = ids.get(node)
    if (id === undefined) {
      id = `${token}${++nextNode}`
      ids.set(node, id)
    }
    nodes.set(id, node)
    return { [nodeAttribute]: id } as NodeAttributes
  }

  const onCommand = (command: Command) => {
    commands.push(command)
  }
  const onError = (error: RenderErrorInfo) => {
    errors.push(error)
  }

  function size() {
    const { width, height } = viewport
    const box = `top: 0; width: ${width}px; height: ${height}px;`
    frame!.style.cssText = `position: fixed; left: -99999px; ${box} border: 0; opacity: 0; pointer-events: none;`
    host!.style.cssText = `position: fixed; left: 0; ${box} overflow: auto; visibility: visible; box-sizing: border-box;`
  }

  // Lays the host out at its full content height until the returned function
  // restores its size and scroll position.
  function unfold(element: HTMLElement) {
    const { scrollTop, scrollLeft } = element
    element.style.height = `${Math.max(viewport.height, element.scrollHeight)}px`
    element.style.overflow = "hidden"
    return () => {
      size()
      element.scrollTop = scrollTop
      element.scrollLeft = scrollLeft
    }
  }

  // Frames advance in the outer window; off-screen iframes may be throttled.
  function clock() {
    return frame!.ownerDocument.defaultView
  }

  // Synthetic clicks and keys never follow a link or submit a form.
  function guard(doc: Document) {
    const onClick = (event: Event) => {
      const target = event.target as Element | null
      if (target?.closest?.("a[href], area[href]")) {
        event.preventDefault()
      }
    }
    const onSubmit = (event: Event) => event.preventDefault()
    doc.addEventListener("click", onClick, true)
    doc.addEventListener("submit", onSubmit, true)
    return () => {
      doc.removeEventListener("click", onClick, true)
      doc.removeEventListener("submit", onSubmit, true)
    }
  }

  function resetFrame() {
    root?.unmount()
    unguard?.()
    unguard = undefined
    host?.remove()
    frame?.remove()
    nodes.clear()
    instances.clear()
    mounted = undefined
    root = undefined
    host = undefined
    frame = undefined
    sheet = undefined
    const cleanup = teardown
    teardown = undefined
    cleanup?.()
  }

  // Mounts in a fresh iframe document. Guest DOM and styles never reach the
  // outer document.
  function open() {
    const outer = container?.ownerDocument ?? document
    frame = outer.createElement("iframe")
    frame.tabIndex = -1
    frame.setAttribute("aria-hidden", "true")
    ;(container ?? outer.body).appendChild(frame)
    const doc = frame.contentDocument
    if (!doc) {
      resetFrame()
      return false
    }
    try {
      // A written doctype keeps the preview in standards mode.
      doc.open()
      doc.write(BLANK)
      doc.close()
      doc.body.style.margin = "0"
      host = doc.createElement("div")
      size()
      doc.body.appendChild(host)
      unguard = guard(doc)
      if (setupDocument) {
        const cleanup = setupDocument(doc)
        teardown = typeof cleanup === "function" ? cleanup : undefined
      }
      // The frame's own constructor: a document adopts only sheets of its realm.
      sheet = new doc.defaultView!.CSSStyleSheet()
      doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]
      root = createRoot(host)
      return true
    } catch (error) {
      resetFrame()
      throw error
    }
  }

  // Commits a render once the styles hook's CSS for its tree applies, so
  // components first measure a styled layout. A later render supersedes one
  // that still waits. A refusal clears the CSS and reports a render error.
  function commit(
    node: ReactNode,
    sync: boolean,
    hook: ViewStyles | undefined,
    tree: ValidatedTreeNode | undefined
  ) {
    const run = ++styleRun
    const pending =
      hook === undefined
        ? ""
        : tree === undefined
          ? undefined
          : computeStyles(hook, tree)
    styled = Promise.resolve(pending).then((css) => {
      if (run !== styleRun || !root) {
        return
      }
      if (typeof css === "string") {
        sheet!.replaceSync(css)
      } else if (css !== undefined) {
        sheet!.replaceSync("")
        onError({ ...css, category: "catalog" })
      }
      if (sync) {
        flushSync(() => root!.render(node))
      } else {
        root!.render(node)
      }
    })
  }

  // Waits for the latest render's commit, or rejects once the signal aborts.
  function stylesReady(signal: AbortSignal | undefined) {
    return waitFor((done) => {
      void styled.then(done, done)
      return () => {}
    }, signal)
  }

  // Waits for the latest render's styled commit and a quiet DOM. A render
  // during the wait, such as an asynchronous action, starts it again within
  // one SETTLE_MS deadline.
  async function ready(element: HTMLElement, signal: AbortSignal | undefined) {
    const start = performance.now()
    for (
      let run = -1;
      run !== styleRun && performance.now() - start < SETTLE_MS;
    ) {
      run = styleRun
      await stylesReady(signal)
      await settle(element, clock(), signal, start)
    }
  }

  // Ends the instanceIds of earlier queries.
  function forget() {
    instances = new Map()
    instanceIds = new WeakMap()
  }

  // A callback kept from an earlier mount changes nothing.
  function dispatcher(key: number) {
    return (action: Action) => {
      const current = mounted
      if (current?.key !== key || current.view.reducer === undefined) {
        return false
      }
      try {
        current.state = current.view.reducer(current.state!, action)
      } catch (error) {
        onError(formatRenderError(error))
        return false
      }
      render(false)
      return true
    }
  }

  function render(sync = true) {
    const { view, components, data, state, key, dispatch, styles } = mounted!
    forget()
    let tree: ValidatedTreeNode | undefined
    try {
      tree =
        view.initialState === undefined
          ? view.render(data)
          : view.render(data, state!)
    } catch (error) {
      onError(formatRenderError(error))
    }
    let content: ReactNode =
      tree === undefined
        ? null
        : createElement(PreviewView, {
            tree,
            components,
            nodeAttributes,
            onAction: dispatch,
            onCommand,
            onError,
          })
    if (wrap && tree !== undefined) {
      try {
        content = wrap(content, host!.ownerDocument)
      } catch (error) {
        onError(formatRenderError(error))
        content = null
      }
    }
    // A new state object retries a tree that failed to render.
    const element = createElement(
      PreviewBoundary,
      { key, onError, retry: state },
      content
    )
    commit(element, sync, styles, tree)
  }

  // Drops marks that no longer reach the DOM.
  function prune() {
    const live = new Set(
      Array.from(host!.querySelectorAll(`[${nodeAttribute}]`)).map((element) =>
        element.getAttribute(nodeAttribute)
      )
    )
    for (const id of nodes.keys()) {
      if (!live.has(id)) {
        nodes.delete(id)
      }
    }
  }

  function requireHost() {
    if (disposed) {
      throw new Error("The preview session is disposed.")
    }
    if (!host || !mounted) {
      throw new Error("Call mount() first.")
    }
    return host
  }

  function sourceOf(element: Element): SourceLocation | undefined {
    const stamped = element.closest(`[${nodeAttribute}]`)
    if (!stamped || !host!.contains(stamped) || !mounted) {
      return undefined
    }
    const node = nodes.get(stamped.getAttribute(nodeAttribute)!)
    const span = node && mounted.view.sourceOf(node)
    if (!span) {
      return undefined
    }
    const resolve = mounted.resolveElementId
    const elementId = resolve?.(span)
    const caller = span.callSites?.[0]
    const callerId = caller && resolve?.(caller)
    return {
      ...(span.module !== undefined && { module: span.module }),
      line: span.line,
      column: span.column,
      ...(node.type !== null && { expectedTag: node.type }),
      ...(elementId !== undefined && { elementId }),
      ...(caller && {
        callSite: {
          ...(caller.module !== undefined && { module: caller.module }),
          line: caller.line,
          column: caller.column,
          ...(callerId !== undefined && { elementId: callerId }),
        },
      }),
    }
  }

  // A short selector that `query()` and `interact()` resolve inside the preview.
  function selectorOf(element: Element): string {
    const path: string[] = []
    for (
      let current: Element | null = element;
      current && current !== host;
      current = current.parentElement
    ) {
      const id = current.id && cssIdent(current.id)
      if (id) {
        path.unshift(`#${id}`)
        return path.join(" > ")
      }
      const tag = current.tagName.toLowerCase()
      const testId = current.getAttribute("data-testid")
      const twins = current.parentElement
        ? Array.from(current.parentElement.children).filter(
            (sibling) => sibling.tagName === current!.tagName
          )
        : [current]
      path.unshift(
        testId !== null
          ? `${tag}[data-testid=${JSON.stringify(testId)}]`
          : twins.length > 1
            ? `${tag}:nth-of-type(${twins.indexOf(current) + 1})`
            : tag
      )
    }
    return [":scope", ...path].join(" > ")
  }

  // Hidden by display: none, aria-hidden or visibility: hidden.
  function invisible(target: Element) {
    const win = target.ownerDocument.defaultView!
    if (win.getComputedStyle(target).visibility === "hidden") {
      return true
    }
    for (
      let current: Element | null = target;
      current && current !== host;
      current = current.parentElement
    ) {
      if (
        current.getAttribute("aria-hidden") === "true" ||
        win.getComputedStyle(current).display === "none"
      ) {
        return true
      }
    }
    return false
  }

  function relative(box: Box) {
    const origin = boxOf(host!)
    return {
      x: Math.round(box.left - origin.left),
      y: Math.round(box.top - origin.top),
      width: Math.round(box.width),
      height: Math.round(box.height),
    }
  }

  function select(selector: string) {
    const element = requireHost()
    try {
      return Array.from(element.querySelectorAll(selector))
    } catch {
      return failure(
        "INVALID_SELECTOR",
        `${JSON.stringify(selector)} is not a valid CSS selector.`
      )
    }
  }

  function instanceOf(element: Element) {
    let id = instanceIds.get(element)
    if (id === undefined) {
      id = `inst_${++nextInstance}`
      instanceIds.set(element, id)
      instances.set(id, element)
    }
    return id
  }

  // Resolves an instanceId or a selector to exactly one element.
  function resolve(ref: string, text?: string) {
    const element = requireHost()
    const contains = (target: Element) =>
      text === undefined || (target.textContent ?? "").includes(text)
    // The audit names the preview root `:scope`.
    const known = ref === ":scope" ? element : instances.get(ref)
    if (!known && /^inst_\d+$/.test(ref)) {
      return failure(
        "STALE_INSTANCE",
        `${ref} named an element before the last render or interaction. Call query() again.`
      )
    }
    const found = known ? [known] : select(ref)
    if (!Array.isArray(found)) {
      return found
    }
    const matches = found.filter(
      (target) =>
        target.isConnected && element.contains(target) && contains(target)
    )
    if (matches.length === 0) {
      return failure(
        "TARGET_NOT_FOUND",
        `No element in the preview matches ${JSON.stringify(ref)}.`
      )
    }
    if (matches.length > 1) {
      return failure(
        "AMBIGUOUS_TARGET",
        `${matches.length} elements match ${JSON.stringify(ref)}${text === undefined ? "" : ` with text ${JSON.stringify(text)}`}. Pass an instanceId from query() or a more specific selector.`
      )
    }
    return { ok: true as const, target: matches[0]! }
  }

  function audit(maxIssues: number, maxNodes: number) {
    const element = requireHost()
    const win = element.ownerDocument.defaultView!
    const styles = new Map<Element, CSSStyleDeclaration>()
    const styleOf = (target: Element) => {
      let style = styles.get(target)
      if (!style) {
        style = win.getComputedStyle(target)
        styles.set(target, style)
      }
      return style
    }
    const hostBox = boxOf(element)
    const all: Element[] = []
    let truncated = false
    const walker = element.ownerDocument.createTreeWalker(element, 1)
    for (let next = walker.nextNode(); next; next = walker.nextNode()) {
      if (all.length >= maxNodes) {
        truncated = true
        break
      }
      all.push(next as Element)
    }
    const boxes = new Map(all.map((target) => [target, boxOf(target)]))

    function ancestors(target: Element) {
      const chain: Element[] = []
      for (
        let current = target.parentElement;
        current && current !== element;
        current = current.parentElement
      ) {
        chain.push(current)
      }
      return chain
    }

    function srOnly(target: Element, box: Box) {
      const style = styleOf(target)
      return (
        /^rect\(\s*0(px)?[\s,]+0(px)?[\s,]+0(px)?[\s,]+0(px)?\s*\)$/.test(
          style.clip
        ) ||
        /^inset\(\s*50%\s*\)$/.test(style.clipPath) ||
        (box.width <= 1 && box.height <= 1 && CLIPPING.has(style.overflow))
      )
    }

    // The nearest ancestor that keeps content from overflowing on this axis.
    function boundary(
      chain: readonly Element[],
      axis: "overflowX" | "overflowY"
    ) {
      return chain.find((parent) => styleOf(parent)[axis] !== "visible")
    }

    // Whether a box hides content on this axis. A box with text-overflow:
    // ellipsis hides its horizontal overflow on purpose.
    function hides(target: Element, axis: "overflowX" | "overflowY") {
      const style = styleOf(target)
      return (
        CLIPPING.has(style[axis]) &&
        (axis === "overflowY" || style.textOverflow !== "ellipsis")
      )
    }

    // The nearest boundary on this axis if it hides content instead of scrolling.
    function clipOn(
      chain: readonly Element[],
      axis: "overflowX" | "overflowY"
    ) {
      const parent = boundary(chain, axis)
      return parent && hides(parent, axis) ? parent : undefined
    }

    function hasText(target: Element) {
      return Array.from(target.childNodes).some(
        (child) => child.nodeType === 3 && (child.nodeValue ?? "").trim() !== ""
      )
    }

    const issues: LayoutIssue[] = []
    // True once the issue list is full. The audit then stops early.
    function full() {
      if (issues.length < maxIssues) {
        return false
      }
      truncated = true
      return true
    }
    function report(
      kind: LayoutIssueKind,
      severity: LayoutIssue["severity"],
      target: Element,
      message: string
    ) {
      const source = sourceOf(target)
      const root = target === element
      const text = shortText(target, MAX_ISSUE_TEXT)
      issues.push({
        kind,
        severity,
        message,
        selector: root ? ":scope" : selectorOf(target),
        ...(!root && { instanceId: instanceOf(target) }),
        rect: relative(root ? hostBox : boxes.get(target)!),
        ...(text !== "" && { text }),
        ...(source && { source }),
      })
      if (issues.length >= maxIssues) {
        truncated = true
      }
    }

    const shown = all.filter((target) => {
      const box = boxes.get(target)!
      return !invisible(target) && box.width > 0 && box.height > 0
    })

    // overflow-x: content past either side of the preview outside a
    // horizontal scroller.
    const overflowing = new Set<Element>()
    for (const target of shown) {
      if (full()) {
        return { issues, truncated }
      }
      const box = boxes.get(target)!
      const chain = ancestors(target)
      const left = hostBox.left - box.left
      const right = box.right - hostBox.right
      if (
        Math.max(left, right) > 2 &&
        !chain.some((parent) => overflowing.has(parent)) &&
        boundary(chain, "overflowX") === undefined
      ) {
        overflowing.add(target)
        const tag = `<${target.tagName.toLowerCase()}>`
        report(
          "overflow-x",
          "error",
          target,
          left > right
            ? `${tag} extends ${Math.round(left)}px past the left edge of the ${viewport.width}px preview.`
            : `${tag} extends ${Math.round(right)}px past the ${viewport.width}px preview width.`
        )
      }
    }
    if (full()) {
      return { issues, truncated }
    }
    if (
      overflowing.size === 0 &&
      element.scrollWidth > element.clientWidth + 2
    ) {
      report(
        "overflow-x",
        "error",
        element,
        `The content is ${element.scrollWidth}px wide in a ${element.clientWidth}px preview.`
      )
    }

    // clipped: content cut off by an overflow: hidden or clip box. The set
    // also holds sr-only elements, which hide their content on purpose, so
    // neither they nor their descendants are reported.
    const clipped = new Set<Element>()
    for (const target of shown) {
      if (full()) {
        return { issues, truncated }
      }
      const box = boxes.get(target)!
      if (srOnly(target, box)) {
        clipped.add(target)
        continue
      }
      // Each axis is checked only where it hides content. A scrolling axis
      // keeps its content reachable.
      const hiddenX = hides(target, "overflowX")
        ? target.scrollWidth - target.clientWidth
        : 0
      const hiddenY = hides(target, "overflowY")
        ? target.scrollHeight - target.clientHeight
        : 0
      if (hiddenX > 2 || hiddenY > 2) {
        clipped.add(target)
        report(
          "clipped",
          "warning",
          target,
          `<${target.tagName.toLowerCase()}> hides ${Math.max(hiddenX, 0)}px x ${Math.max(hiddenY, 0)}px of its content.`
        )
        continue
      }
      const chain = ancestors(target)
      const role = target.getAttribute("role")
      if (
        chain.some((parent) => clipped.has(parent)) ||
        role === "presentation" ||
        role === "none"
      ) {
        continue
      }
      const clipX = clipOn(chain, "overflowX")
      const clipY = clipOn(chain, "overflowY")
      const cutX =
        clipX &&
        (box.right > boxes.get(clipX)!.right + 4 ||
          box.left < boxes.get(clipX)!.left - 4)
      const cutY =
        clipY &&
        (box.bottom > boxes.get(clipY)!.bottom + 4 ||
          box.top < boxes.get(clipY)!.top - 4)
      const clip = cutX ? clipX : cutY ? clipY : undefined
      if (clip) {
        clipped.add(target)
        report(
          "clipped",
          "warning",
          target,
          `<${target.tagName.toLowerCase()}> extends past its clipping <${clip.tagName.toLowerCase()}>.`
        )
      }
    }

    // A block box that can hold padding. An SVG subtree counts as one box.
    function isBlock(target: Element) {
      const { display } = styleOf(target)
      return (
        target.namespaceURI !== SVG &&
        display !== "inline" &&
        display !== "contents"
      )
    }
    function outOfFlow(target: Element) {
      const { position, float } = styleOf(target)
      return position === "absolute" || position === "fixed" || float !== "none"
    }
    // The nearest block from `from` up with padding on this side. None when a
    // box on the way, that block included, clips or scrolls, or a box below it
    // is out of flow or has a negative margin on this side.
    function paddedOf(
      from: Element,
      { padding, margin }: (typeof SIDES)[number]
    ) {
      for (
        let current: Element | null = from;
        current && current !== element;
        current = current.parentElement
      ) {
        const style = styleOf(current)
        if (style.overflowX !== "visible") {
          return undefined
        }
        if (isBlock(current) && px(style[padding]) > 0) {
          return current
        }
        if (outOfFlow(current) || px(style[margin]) < 0) {
          return undefined
        }
      }
      return undefined
    }

    // spill: text or an in-flow box that reaches more than 2px into the
    // padding of its nearest ancestor with padding on that side, checked
    // horizontally. A box's text and descendants do not repeat its report, and
    // content that overflow-x or clipped reports is not checked again.
    const reported = { left: new Set<Element>(), right: new Set<Element>() }
    function spill(
      owner: Element,
      from: Element,
      extent: { left: number; right: number },
      what: string
    ) {
      for (const side of SIDES) {
        const { name, sign, padding, border, margin } = side
        const container =
          px(styleOf(owner)[margin]) < 0 ? undefined : paddedOf(from, side)
        if (!container) {
          continue
        }
        const box = boxes.get(container)!
        const style = styleOf(container)
        // Computed widths are in CSS pixels; a transform scales the box.
        const layoutWidth = (container as HTMLElement).offsetWidth
        const scale = layoutWidth > 0 ? box.width / layoutWidth : 1
        const edge =
          box[name] - sign * scale * (px(style[border]) + px(style[padding]))
        const into = sign * (extent[name] - edge)
        let repeated = false
        for (
          let current: Element | null = owner;
          current && current !== container;
          current = current.parentElement
        ) {
          repeated ||= reported[name].has(current)
        }
        if (into <= 2 || repeated) {
          continue
        }
        if (full()) {
          return
        }
        reported[name].add(owner)
        const past =
          sign * (extent[name] - box[name]) > 2 ? " and past its border" : ""
        report(
          "spill",
          "warning",
          owner,
          `${what} runs ${Math.round(into)}px into the ${name} padding of its <${container.tagName.toLowerCase()}>${past}.`
        )
      }
    }
    const range = element.ownerDocument.createRange()
    for (const target of shown) {
      if (full()) {
        return { issues, truncated }
      }
      const parent = target.parentElement!
      if (
        parent.namespaceURI === SVG ||
        outOfFlow(target) ||
        [target, ...ancestors(target)].some(
          (current) => overflowing.has(current) || clipped.has(current)
        )
      ) {
        continue
      }
      const tag = `<${target.tagName.toLowerCase()}>`
      if (isBlock(target) || target.matches(REPLACED)) {
        spill(target, parent, boxes.get(target)!, tag)
      }
      let left = Infinity
      let right = -Infinity
      for (const child of Array.from(target.childNodes)) {
        if (child.nodeType !== 3 || (child.nodeValue ?? "").trim() === "") {
          continue
        }
        range.selectNodeContents(child)
        for (const line of Array.from(range.getClientRects())) {
          if (line.width > 0) {
            left = Math.min(left, line.left)
            right = Math.max(right, line.right)
          }
        }
      }
      if (left < right) {
        spill(target, target, { left, right }, `${tag} text`)
      }
    }

    // zero-size: controls and text that render a box without area. An element
    // that generates no box, such as an SVG <title>, is not drawn at all.
    for (const target of all) {
      if (full()) {
        return { issues, truncated }
      }
      const box = boxes.get(target)!
      if (
        (box.width === 0 || box.height === 0) &&
        (target.matches(INTERACTIVE) || hasText(target)) &&
        !invisible(target) &&
        target.getClientRects().length > 0 &&
        !srOnly(target, box)
      ) {
        report(
          "zero-size",
          "error",
          target,
          `<${target.tagName.toLowerCase()}> renders at ${Math.round(box.width)}px x ${Math.round(box.height)}px.`
        )
      }
    }

    // small-text: visible text outside <svg> set below the host's minimum.
    // Text inside a reported element is not reported again.
    const small = new Set<Element>()
    for (const target of shown) {
      if (full()) {
        return { issues, truncated }
      }
      const size = px(styleOf(target).fontSize)
      const chain = ancestors(target)
      if (
        size >= minFontSize ||
        !hasText(target) ||
        target.closest("svg") !== null ||
        chain.some((parent) => small.has(parent)) ||
        [target, ...chain].some((current) =>
          srOnly(current, boxes.get(current)!)
        )
      ) {
        continue
      }
      small.add(target)
      report(
        "small-text",
        "error",
        target,
        `<${target.tagName.toLowerCase()}> text is ${Math.round(size * 10) / 10}px, below the ${minFontSize}px minimum.`
      )
    }

    // The part of a box its clipping and scrolling ancestors let show.
    function visible(target: Element) {
      let { left, top, right, bottom } = boxes.get(target)!
      for (const parent of ancestors(target)) {
        const style = styleOf(parent)
        const bounds = boxes.get(parent)!
        if (style.overflowX !== "visible") {
          left = Math.max(left, bounds.left)
          right = Math.min(right, bounds.right)
        }
        if (style.overflowY !== "visible") {
          top = Math.max(top, bounds.top)
          bottom = Math.min(bottom, bounds.bottom)
        }
      }
      return { left, top, right, bottom }
    }

    // overlap: two controls covering each other where they show.
    const controls = shown
      .filter((target) => target.matches(INTERACTIVE))
      .map((target) => ({ target, box: visible(target) }))
      .filter(({ box }) => box.right > box.left && box.bottom > box.top)
    for (let i = 0; i < controls.length; i++) {
      for (let j = i + 1; j < controls.length; j++) {
        if (full()) {
          return { issues, truncated }
        }
        const { target: a, box: boxA } = controls[i]!
        const { target: b, box: boxB } = controls[j]!
        if (a.contains(b) || b.contains(a)) {
          continue
        }
        const overlapX =
          Math.min(boxA.right, boxB.right) - Math.max(boxA.left, boxB.left)
        const overlapY =
          Math.min(boxA.bottom, boxB.bottom) - Math.max(boxA.top, boxB.top)
        if (overlapX > 4 && overlapY > 4) {
          report(
            "overlap",
            "error",
            b,
            `<${b.tagName.toLowerCase()}> overlaps ${selectorOf(a)} by ${Math.round(overlapX)}px x ${Math.round(overlapY)}px.`
          )
        }
      }
    }
    return { issues, truncated }
  }

  // Runs one DOM interaction. Returns an error for a missing, ambiguous or wrong target.
  function act(action: Exclude<InteractAction, { dispatch: unknown }>) {
    const element = requireHost()
    const doc = element.ownerDocument
    const win = doc.defaultView!
    if ("click" in action) {
      const found = resolve(action.click, action.text)
      if (!found.ok) {
        return found
      }
      lastTarget = found.target
      found.target.dispatchEvent(
        new win.MouseEvent("click", { bubbles: true, cancelable: true })
      )
      return undefined
    }
    if ("value" in action) {
      const found = resolve(action.type)
      if (!found.ok) {
        return found
      }
      const { target } = found
      const Field =
        target instanceof win.HTMLInputElement
          ? win.HTMLInputElement
          : target instanceof win.HTMLTextAreaElement
            ? win.HTMLTextAreaElement
            : undefined
      if (!Field) {
        return failure(
          "TARGET_NOT_EDITABLE",
          `${JSON.stringify(action.type)} matches a <${target.tagName.toLowerCase()}>, not an input or textarea.`
        )
      }
      const field = target as HTMLInputElement | HTMLTextAreaElement
      // Focus would leave the host page for the hidden iframe.
      lastTarget = field
      const next =
        action.clear === false ? `${field.value}${action.value}` : action.value
      // React tracks the value through the prototype setter.
      Object.getOwnPropertyDescriptor(Field.prototype, "value")!.set!.call(
        field,
        next
      )
      field.dispatchEvent(new win.Event("input", { bubbles: true }))
      field.dispatchEvent(new win.Event("change", { bubbles: true }))
      return undefined
    }
    if ("scroll" in action) {
      const found = resolve(action.scroll)
      if (!found.ok) {
        return found
      }
      const { target } = found
      lastTarget = target
      if (action.top !== undefined) {
        target.scrollTop = action.top
      }
      if (action.left !== undefined) {
        target.scrollLeft = action.left
      }
      target.dispatchEvent(new win.Event("scroll"))
      return undefined
    }
    let target: Element = element
    if (action.target !== undefined) {
      const found = resolve(action.target)
      if (!found.ok) {
        return found
      }
      target = found.target
      lastTarget = target
    } else if (lastTarget?.isConnected && element.contains(lastTarget)) {
      target = lastTarget
    }
    for (const type of ["keydown", "keyup"]) {
      target.dispatchEvent(
        new win.KeyboardEvent(type, {
          key: action.key,
          bubbles: true,
          cancelable: true,
        })
      )
    }
    return undefined
  }

  return {
    async mount({
      view,
      data,
      state,
      resolveElementId,
      signal,
      styles,
      ...input
    }) {
      if (disposed) {
        throw new Error("The preview session is disposed.")
      }
      viewport = input.viewport ?? viewport
      let initial: Data | undefined
      if (view.initialState !== undefined) {
        try {
          initial =
            state !== undefined
              ? view.restoreState(state)
              : view.initialState(data)
        } catch (error) {
          return { ok: false, error: formatRenderError(error) }
        }
      }
      if (!host) {
        let opened: boolean
        try {
          opened = open()
        } catch (error) {
          return failure(
            "PREVIEW_SETUP_FAILED",
            error instanceof Error ? error.message : String(error)
          )
        }
        if (!opened) {
          return failure(
            "PREVIEW_ISOLATION_UNAVAILABLE",
            "Preview iframe document is unavailable."
          )
        }
        await stylesheets(host!.ownerDocument, signal)
      } else {
        size()
      }
      const key = ++mounts
      mounted = {
        view,
        components: input.components ?? components,
        ...(data !== undefined && { data }),
        ...(resolveElementId && { resolveElementId }),
        ...(styles && { styles }),
        key,
        dispatch: dispatcher(key),
        ...(initial !== undefined && { state: initial }),
      }
      lastTarget = undefined
      commands = []
      errors = []
      nodes.clear()
      render()
      await ready(host!, signal)
      prune()
      const current = mounted.state
      return {
        ok: true,
        viewport,
        ...(current !== undefined && { state: current }),
        errors: [...errors],
      }
    },

    async auditLayout({
      maxIssues = 50,
      maxAuditNodes = MAX_AUDIT_NODES,
      signal,
    } = {}) {
      signal?.throwIfAborted()
      const { issues, truncated } = audit(maxIssues, maxAuditNodes)
      return { ok: true, viewport, issues, ...(truncated && { truncated }) }
    },

    async interact(action, signal) {
      const element = requireHost()
      const current = mounted!
      const before = JSON.stringify(current.state ?? null)
      commands = []
      errors = []
      function outcome(error?: { code: string; message: string }) {
        const state = mounted?.state
        return {
          ok: error === undefined && errors.length === 0,
          ...(state !== undefined && {
            state,
            stateChanged: JSON.stringify(state) !== before,
          }),
          commands: [...commands],
          errors: [...errors],
          ...(error && { error }),
        }
      }
      if ("dispatch" in action) {
        if (current.view.reducer === undefined) {
          return {
            ok: false,
            commands: [],
            errors: [],
            error: {
              code: "NOT_STATEFUL",
              message: "The mounted view has no reducer.",
            },
          }
        }
        if (!current.dispatch(action.dispatch)) {
          return outcome()
        }
        await ready(element, signal)
        prune()
        return outcome()
      }
      const failed = act(action)
      if (failed) {
        return outcome(failed.error)
      }
      forget()
      await ready(element, signal)
      prune()
      return outcome()
    },

    async query(selector, { limit = 50 } = {}) {
      const all = select(selector)
      if (!Array.isArray(all)) {
        return all
      }
      return {
        ok: true,
        count: all.length,
        matches: all.slice(0, limit).map((target): QueryMatch => {
          const box = boxOf(target)
          const source = sourceOf(target)
          return {
            instanceId: instanceOf(target),
            tag: target.tagName.toLowerCase(),
            text: shortText(target),
            visible: box.width > 0 && box.height > 0 && !invisible(target),
            rect: relative(box),
            ...(source && { source }),
          }
        }),
      }
    },

    async capture({ target, ...opts } = {}) {
      if (!capture) {
        return failure(
          "CAPTURE_UNAVAILABLE",
          "No capture function configured on the preview adapter."
        )
      }
      const element = requireHost()
      let subject: Element = element
      if (target !== undefined) {
        const found = resolve(target)
        if (!found.ok) {
          return found
        }
        subject = found.target
      }
      // A capture of the view shows all of its content, not the first screen.
      const restore = subject === element ? unfold(element) : undefined
      try {
        const { width, height } = boxOf(subject)
        const fits = (dpr: number) => {
          const sides = [Math.ceil(width * dpr), Math.ceil(height * dpr)]
          return (
            sides.every((side) => side <= MAX_CAPTURE_SIDE) &&
            sides[0]! * sides[1]! <= maxCapturePixels
          )
        }
        // Without a dpr, the largest one up to 1, in hundredths, that fits.
        let dpr = opts.dpr ?? 1
        if (opts.dpr === undefined) {
          while (dpr > 0.01 && !fits(dpr)) {
            dpr = (Math.round(dpr * 100) - 1) / 100
          }
        }
        if (!fits(dpr)) {
          return failure(
            "CAPTURE_TOO_LARGE",
            `A ${Math.round(width)} x ${Math.round(height)} capture at dpr ${dpr} is ${Math.ceil(width * dpr)} x ${Math.ceil(height * dpr)} pixels; a capture can be at most ${MAX_CAPTURE_SIDE} pixels a side and ${maxCapturePixels} pixels in all. Lower dpr, or capture one element with target.`
          )
        }
        const { maxBytes, ...rest } = opts
        const format = opts.format ?? "webp"
        const background = backgroundOf(subject)
        // Without a dpr or quality, a capture over maxBytes is taken again at
        // a lower quality, then at a lower dpr down to MIN_FIT_DPR.
        const fit =
          maxBytes !== undefined &&
          opts.dpr === undefined &&
          opts.quality === undefined
        const qualities =
          opts.quality !== undefined
            ? [opts.quality]
            : fit && format !== "png"
              ? FIT_QUALITIES
              : FIT_QUALITIES.slice(0, 1)
        let step = 0
        for (;;) {
          const quality = qualities[step]!
          const shot = await capture(subject, {
            ...rest,
            dpr,
            format,
            quality,
            background,
          })
          const bytes = shot.ok ? shot.image.data.length : 0
          if (!fit || !shot.ok || bytes <= maxBytes) {
            return shot.ok ? { ...shot, dpr } : shot
          }
          if (step < qualities.length - 1) {
            step++
          } else if (dpr > MIN_FIT_DPR) {
            // Bytes grow about with pixels, which grow with the dpr squared.
            const scaled = Math.floor(dpr * Math.sqrt(maxBytes / bytes) * 90)
            dpr = Math.max(MIN_FIT_DPR, scaled / 100)
          } else {
            return failure(
              "CAPTURE_TOO_LARGE",
              `A ${Math.round(width)} x ${Math.round(height)} capture takes ${bytes} base64 bytes at quality ${quality} and dpr ${dpr}; the limit is ${maxBytes}. Capture one element with target.`
            )
          }
        }
      } catch (error) {
        return failure(
          "CAPTURE_FAILED",
          error instanceof Error ? error.message : String(error)
        )
      } finally {
        restore?.()
      }
    },

    dispose() {
      if (disposed) {
        return
      }
      disposed = true
      resetFrame()
    },
  }
}

// Reports a registered component that throws while rendering.
class PreviewBoundary extends Component<
  {
    readonly onError: (error: RenderErrorInfo) => void
    readonly retry: unknown
    readonly children?: ReactNode
  },
  { readonly failed: boolean; readonly retry: unknown }
> {
  override state = { failed: false, retry: this.props.retry }

  static getDerivedStateFromProps(
    props: { readonly retry: unknown },
    state: { readonly retry: unknown }
  ) {
    return props.retry === state.retry
      ? null
      : { failed: false, retry: props.retry }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown) {
    this.props.onError(formatRenderError(error))
  }

  override render() {
    return this.state.failed ? null : this.props.children
  }
}

function PreviewView({
  tree,
  components,
  nodeAttributes,
  onAction,
  onCommand,
  onError,
}: {
  readonly tree: ValidatedTreeNode
  readonly components: ReactRegistry
  readonly nodeAttributes: (
    node: ValidatedElementNode
  ) => NodeAttributes | undefined
  readonly onAction: (action: Action) => boolean
  readonly onCommand: (command: Command) => void
  readonly onError: (error: RenderErrorInfo) => void
}) {
  try {
    return renderTree(tree, components, {
      onAction,
      onCommand,
      onError,
      nodeAttributes,
    })
  } catch (error) {
    onError(formatRenderError(error))
    return null
  }
}

// A SnapDOM capture result, an image element, or a data URL.
type SnapdomOutput =
  | string
  | {
      readonly src?: string
      readonly naturalWidth?: number
      readonly naturalHeight?: number
      readonly width?: number
      readonly height?: number
      readonly toWebp?: (options?: object) => unknown
      readonly toJpg?: (options?: object) => unknown
      readonly toPng?: (options?: object) => unknown
      readonly toCanvas?: (options?: object) => unknown
      readonly skippedAssets?: number
    }

type Snapdom = (element: Element, options: object) => unknown

const ENCODERS = {
  webp: ["toWebp", "image/webp"],
  jpeg: ["toJpg", "image/jpeg"],
  png: ["toPng", "image/png"],
} as const

async function encode(
  output: SnapdomOutput,
  format: keyof typeof ENCODERS,
  quality: number
): Promise<SnapdomOutput> {
  if (typeof output === "string") {
    return output
  }
  const [method, mediaType] = ENCODERS[format]
  const encoder = output[method]
  if (typeof encoder === "function") {
    return (await encoder.call(output, { quality })) as SnapdomOutput
  }
  if (typeof output.toCanvas === "function") {
    const canvas = (await output.toCanvas()) as HTMLCanvasElement
    return {
      src: canvas.toDataURL(mediaType, quality),
      width: canvas.width,
      height: canvas.height,
    }
  }
  return output
}

function parseImage(output: SnapdomOutput) {
  const image = typeof output === "string" ? { src: output } : output
  const match =
    /^data:(image\/(?:webp|jpeg|png))(?:;[^,;]*)*;base64,(.*)$/s.exec(
      image.src ?? ""
    )
  if (!match) {
    return undefined
  }
  return {
    mediaType: match[1] as CapturedImage["mediaType"],
    data: match[2]!,
    width: image.naturalWidth || image.width || 0,
    height: image.naturalHeight || image.height || 0,
  }
}

/**
 * Wraps a SnapDOM-compatible `snapdom(element, options)` function as a
 * preview capture. WebP falls back to JPEG where the browser cannot encode it.
 * `skippedAssets` counts images that failed to load plus any count SnapDOM
 * reports.
 */
function createSnapdomCapture(
  snapdom: Snapdom,
  options: SnapdomCaptureOptions = {}
): CaptureFn {
  let count = 0
  return async (
    element,
    { label, dpr = 1, format = "webp", quality = 0.8, background }
  ) => {
    try {
      // An explicit dpr keeps SnapDOM from using window.devicePixelRatio.
      const output = (await snapdom(element, {
        dpr,
        scale: 1,
        embedFonts: true,
        ...(background !== undefined && { backgroundColor: background }),
        ...(options.useProxy !== undefined && { useProxy: options.useProxy }),
      })) as SnapdomOutput
      let image: ReturnType<typeof parseImage>
      try {
        image = parseImage(await encode(output, format, quality))
      } catch (error) {
        if (format !== "webp") {
          throw error
        }
      }
      if (format === "webp" && image?.mediaType !== "image/webp") {
        image = parseImage(await encode(output, "jpeg", quality))
      }
      if (!image) {
        return failure("CAPTURE_FAILED", "SnapDOM returned no image data URL.")
      }
      const box = element.getBoundingClientRect()
      const broken = Array.from(element.querySelectorAll("img")).filter(
        (img) => img.complete && img.naturalWidth === 0
      ).length
      const reported =
        typeof output === "object" && Number.isSafeInteger(output.skippedAssets)
          ? output.skippedAssets!
          : 0
      return {
        ok: true,
        image: {
          id: `snap_${++count}`,
          ...(label !== undefined && { label }),
          mediaType: image.mediaType,
          data: image.data,
          width: Math.max(1, Math.round(image.width || box.width * dpr)),
          height: Math.max(1, Math.round(image.height || box.height * dpr)),
          skippedAssets: broken + reported,
        },
      }
    } catch (error) {
      return failure(
        "CAPTURE_FAILED",
        error instanceof Error ? error.message : String(error)
      )
    }
  }
}

export { createDomPreviewAdapter, createSnapdomCapture }
export type {
  CapturedImage,
  CaptureFn,
  CaptureOptions,
  DomPreviewAdapterOptions,
  InteractAction,
  LayoutIssue,
  LayoutIssueKind,
  PreviewAdapter,
  PreviewFailure,
  PreviewSession,
  SnapdomCaptureOptions,
  SourceLocation,
  ViewportSize,
  ViewRefusal,
  ViewStyles,
}
