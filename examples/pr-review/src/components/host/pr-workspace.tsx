"use client"

import type { Data } from "@ts0/core"
import { renderTree, Ts0View } from "@ts0/react"
import type { RenderErrorInfo, ValidatedTreeNode } from "@ts0/react"
import { Undo2Icon } from "lucide-react"
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import type { MouseEvent, PointerEvent } from "react"
import { SummaryRequestsContext } from "@/components/github/summary-request"
import { Ts0Logo } from "@/components/github/ts0-logo"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { prComponents } from "@/runtime/catalog"
import { PrSemanticScope } from "@/runtime/semantic-scope"
import { createGuestTailwind } from "@/runtime/guest-tailwind"
import type { CompiledUiSdkView } from "@ts0/ui-sdk"
import { FloatingChatPanel } from "./floating-chat-panel"
import { createHostRuntime } from "./host-runtime"
import { RepositoryHeader } from "./repository-header"
import { RuntimeErrorBoundary } from "./runtime-error-boundary"

type HoverBox = {
  readonly top: number
  readonly left: number
  readonly width: number
  readonly height: number
  readonly tag: string
}

type GuestState = {
  readonly view: CompiledUiSdkView
  readonly state: Data
}

// A relative path: webpack does not resolve a `?raw` query through the
// package's exports map.
function loadTheme(): Promise<string> {
  return import("../../../node_modules/tailwindcss/theme.css?raw").then(
    (module) => module.default
  )
}

function errorText(error: RenderErrorInfo): string {
  const where = error.span ? ` at ${error.span.line}:${error.span.column}` : ""
  return `${error.code}${where}: ${error.message}`
}

/** The guest tree on screen, so its Tailwind classes can be compiled. */
function liveTree(
  compiled: CompiledUiSdkView | undefined,
  data: Data,
  guestState: GuestState | undefined
): ValidatedTreeNode | undefined {
  const view = compiled?.view
  if (!view) {
    return undefined
  }
  try {
    if (view.initialState === undefined) {
      return view.render(data)
    }
    const state =
      guestState?.view === compiled ? guestState.state : view.initialState(data)
    return view.render(data, state)
  } catch {
    return undefined
  }
}

/**
 * The thin host shell: the guest PR page fills the canvas, and the host side
 * panel pushes it aside when open.
 */
function PrWorkspace() {
  const [host] = useState(createHostRuntime)
  const { store, friction } = host
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot
  )
  const ai = useSyncExternalStore(
    host.ai.subscribe,
    host.ai.getSnapshot,
    host.ai.getSnapshot
  )
  const [open, setOpen] = useState(true)
  const [inspectMode, setInspectMode] = useState(false)
  const [hover, setHover] = useState<HoverBox>()
  const [guestState, setGuestState] = useState<GuestState>()
  const [guestTailwind] = useState(() => createGuestTailwind({ loadTheme }))
  const guestRef = useRef<HTMLDivElement>(null)
  const recordedStreamError = useRef<RenderErrorInfo>(undefined)

  useEffect(() => {
    try {
      store.restore(window.localStorage)
    } catch {
      /* Browser storage is optional. */
    }
  }, [store])

  const data = snapshot.data as Data
  const previewTree = snapshot.stream?.tree
  const isStreamingPreview = previewTree !== undefined
  const tree = useMemo(
    () => previewTree ?? liveTree(snapshot.view, data, guestState),
    [previewTree, snapshot.view, data, guestState]
  )

  // Guest classes are compiled at runtime, after an allowlist check.
  useEffect(() => {
    if (tree === undefined) {
      return
    }
    guestTailwind.apply(tree).catch((error: unknown) => {
      friction.record({
        kind: "render_error",
        errorCode: "GUEST_STYLE",
        message: error instanceof Error ? error.message : String(error),
      })
    })
  }, [tree, guestTailwind, friction])

  useEffect(() => () => guestTailwind.detach(), [guestTailwind])

  useEffect(() => {
    const error = snapshot.error
    if (error) {
      friction.record({
        kind: "compile_error",
        errorCode: error.code,
        errorCategory: error.category,
        message: error.message,
        line: error.span?.line ?? null,
        column: error.span?.column ?? null,
      })
    }
  }, [snapshot.error, friction])

  useEffect(() => {
    const error = snapshot.stream?.error
    if (error && error !== recordedStreamError.current) {
      recordedStreamError.current = error
      friction.record({
        kind: "stream_frame_error",
        errorCode: error.code,
        errorCategory: error.category,
        message: error.message,
        line: error.span?.line ?? null,
        column: error.span?.column ?? null,
      })
    }
  }, [snapshot.stream?.error, friction])

  useEffect(() => {
    if (!inspectMode) {
      setHover(undefined)
      return
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setInspectMode(false)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [inspectMode])

  const inspecting = inspectMode && !isStreamingPreview

  useEffect(() => {
    const container = guestRef.current
    const layer = snapshot.selection?.layers[snapshot.selection.active]
    if (!container || !layer || isStreamingPreview) {
      return
    }
    const marked: Element[] = []
    for (const element of container.querySelectorAll("[data-ts0-node]")) {
      const origin = JSON.parse(element.getAttribute("data-ts0-node")!)
      const positions = [...(origin.callSites ?? []), origin]
      if (
        positions.some(
          (position) =>
            position.line === layer.position.line &&
            position.column === layer.position.column &&
            position.module === layer.position.module
        ) &&
        !marked.some((parent) => parent.contains(element))
      ) {
        element.setAttribute("data-ts0-selected", "")
        marked.push(element)
      }
    }
    return () =>
      marked.forEach((element) => element.removeAttribute("data-ts0-selected"))
  }, [snapshot.selection, snapshot.view, tree, isStreamingPreview])

  function blockGuest(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
  }

  function onInspectClick(event: MouseEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (store.inspect(event.target as Element)) {
      setOpen(true)
    }
  }

  function onInspectHover(event: MouseEvent<HTMLDivElement>) {
    const container = guestRef.current
    const element = (event.target as Element).closest("[data-ts0-node]")
    if (!container || !element) {
      setHover(undefined)
      return
    }
    const outer = container.getBoundingClientRect()
    const inner = element.getBoundingClientRect()
    setHover({
      top: inner.top - outer.top,
      left: inner.left - outer.left,
      width: inner.width,
      height: inner.height,
      tag: element.getAttribute("data-ts0-tag") ?? "element",
    })
  }

  function resetToDefault() {
    store.resetView()
  }

  const guest = isStreamingPreview ? (
    renderTree(previewTree, prComponents)
  ) : snapshot.view ? (
    <Ts0View
      view={snapshot.view.view}
      components={snapshot.view.components}
      data={data}
      // A discarded draft remounts the same compiled view, not a new revision.
      defaultState={
        guestState?.view === snapshot.view ? guestState.state : undefined
      }
      onCommand={store.onCommand}
      onStateChange={(state) => {
        store.onStateChange()
        if (snapshot.view) {
          setGuestState({ view: snapshot.view, state })
        }
      }}
      nodeAttributes={store.nodeAttributes}
      onError={(error) =>
        friction.record({
          kind: "render_error",
          errorCode: error.code,
          errorCategory: error.category,
          message: error.message,
          line: error.span?.line ?? null,
          column: error.span?.column ?? null,
        })
      }
    />
  ) : null

  return (
    <div className="flex min-h-screen w-full bg-gh-canvas text-gh-fg">
      <div className="min-w-0 flex-1">
        <RepositoryHeader repository={snapshot.data.pr.repo} />
        <main className="relative">
          {snapshot.error ? (
            <div
              role="alert"
              className="ts0-host-surface sticky top-0 z-30 flex items-center gap-2 border-b px-4 py-2 text-xs"
            >
              <Ts0Logo size={16} />
              <span className="min-w-0 flex-1 truncate font-mono text-destructive">
                {errorText(snapshot.error)}
              </span>
              <span className="text-muted-foreground">
                {snapshot.view ? "Showing the last working view." : ""}
              </span>
              <Button
                size="xs"
                variant="outline"
                disabled={!snapshot.canUndo}
                onClick={() => store.undo()}
              >
                <Undo2Icon />
                Undo
              </Button>
            </div>
          ) : null}
          {isStreamingPreview ? (
            <div className="ts0-host-surface mt-3 ml-6 flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
              <span className="size-1.5 animate-pulse rounded-full bg-primary" />
              {snapshot.stream?.done ? "Preview ready" : "Streaming preview"}
            </div>
          ) : null}
          <div
            ref={guestRef}
            data-inspecting={inspecting || undefined}
            className={cn(
              "relative isolate [&_[data-ts0-selected]]:outline-2 [&_[data-ts0-selected]]:outline-host-mint",
              inspecting && "cursor-crosshair [&_*]:cursor-crosshair"
            )}
            onClickCapture={inspecting ? onInspectClick : undefined}
            onPointerDownCapture={inspecting ? blockGuest : undefined}
            onKeyDownCapture={
              inspecting
                ? (event) => {
                    if (event.key === "Escape") {
                      setInspectMode(false)
                    }
                    if (event.key !== "Tab") {
                      event.preventDefault()
                      event.stopPropagation()
                    }
                  }
                : undefined
            }
            onMouseOver={inspecting ? onInspectHover : undefined}
            onMouseLeave={() => setHover(undefined)}
          >
            <SummaryRequestsContext.Provider
              value={{
                enabled: !isStreamingPreview,
                epoch: `${snapshot.revision}:${snapshot.summaryEpoch}`,
                request: store.requestSummary,
              }}
            >
              <RuntimeErrorBoundary
                resetKey={isStreamingPreview ? previewTree : snapshot.revision}
                canRestore={snapshot.canUndo}
                onRestore={() => store.undo()}
                onReset={resetToDefault}
                onError={(error) =>
                  friction.record({
                    kind: "render_error",
                    errorCode: "REACT_RENDER",
                    message: error.message,
                  })
                }
              >
                <PrSemanticScope>{guest}</PrSemanticScope>
              </RuntimeErrorBoundary>
            </SummaryRequestsContext.Provider>
            {inspecting && hover ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute z-20 rounded-sm bg-host-mint-dim outline-2 outline-host-mint"
                style={{
                  top: hover.top,
                  left: hover.left,
                  width: hover.width,
                  height: hover.height,
                }}
              >
                <span className="absolute -top-5 left-0 rounded-sm bg-host-graphite px-1 font-mono text-[10px] text-host-mint">
                  {hover.tag}
                </span>
              </div>
            ) : null}
          </div>
        </main>
      </div>

      <FloatingChatPanel
        host={host}
        snapshot={snapshot}
        open={open}
        onClose={() => {
          setOpen(false)
          setInspectMode(false)
        }}
        inspectMode={inspectMode}
        onInspectModeChange={setInspectMode}
      />

      {open ? null : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="ts0-host-surface fixed right-5 bottom-5 z-40 flex items-center gap-2 rounded-full border py-1.5 pr-1.5 pl-2 text-sm font-medium shadow-lg shadow-black/40 transition-colors hover:border-primary/60"
        >
          <Ts0Logo size={22} />
          Reshape PR
          <span className="rounded-full border bg-card px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
            {ai.boundary.creditsRemaining} cr
          </span>
        </button>
      )}
    </div>
  )
}

export { PrWorkspace }
