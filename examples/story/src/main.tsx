import "./configure-zod"
import type { JsxElementSpan } from "@ts0/react"
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@ui-sdk/react/alert-dialog"
import { Button } from "@ui-sdk/react/button"
import {
  createResizableController,
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/react/resizable"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { Message } from "pixelarticons/react/Message.js"
import { Redo } from "pixelarticons/react/Redo.js"
import { Refresh } from "pixelarticons/react/Refresh.js"
import { SquareDashedCursor } from "pixelarticons/react/SquareDashedCursor.js"
import { Undo } from "pixelarticons/react/Undo.js"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { createRoot } from "react-dom/client"
import type { UIMessage } from "ai"
import studioLogo from "../../../site/public/favicon.svg?no-inline"
import { Chat } from "./chat"
import { storySelection } from "./chat-selection"
import { ElementInspector } from "./element-inspector"
import { ShareStory } from "./share-story"
import { SourceView } from "./source-view"
import { errorText } from "./story"
import type { Story, StoryError, StoryDirectResult, StoryResult } from "./story"
import { changedSourceLines } from "./story-changes"
import { elementAt, inspectElement, rebaseInspection } from "./story-elements"
import type { SourceLine } from "./story-elements"
import { createStoryPreview } from "./story-preview"
import type { StoryPreview } from "./story-preview"
import { useStoryReport } from "./story-report"
import { restore } from "./storage"
import "./story.css"

const narrowScreen = "(max-width: 760px)"
const chatPanelId = "story-chat-panel"

function Studio({
  story,
  preview,
  messages,
  storage,
}: {
  story: Story
  preview: StoryPreview
  messages: UIMessage[]
  storage?: Storage
}) {
  const snapshot = useSyncExternalStore(story.subscribe, story.read)
  const draft = useSyncExternalStore(preview.subscribe, preview.read)
  const { fuelUsed, peakMemory, maxMemory } = snapshot.metrics
  const [narrow, setNarrow] = useState(() => matchMedia(narrowScreen).matches)
  const [studioLayout] = useState(createResizableController)
  const [chatVisible, setChatVisible] = useState(false)
  const [tab, setTab] = useState("preview")
  const [inspecting, setInspecting] = useState(false)
  const showInspector = inspecting && tab === "preview"
  const [sourceToReveal, setSourceToReveal] = useState<
    SourceLine & { revision: number }
  >()
  const [editingText, setEditingText] = useState(false)
  const visibleDraft = editingText ? undefined : draft
  // Small screens hide Inspect and its source pane, so leave the mode there.
  useEffect(() => {
    const viewport = matchMedia(narrowScreen)
    const updateViewport = () => {
      setNarrow(viewport.matches)
      if (viewport.matches) {
        setInspecting(false)
      }
    }
    updateViewport()
    viewport.addEventListener("change", updateViewport)
    return () => viewport.removeEventListener("change", updateViewport)
  }, [])
  const [hovered, setHovered] = useState<{
    position: JsxElementSpan
    revision: number
  }>()
  const [picked, setPicked] = useState<{
    position: JsxElementSpan
    revision: number
    layer: number
    site: string
    selectionDismissed?: boolean
  }>()
  const composer = useRef<HTMLTextAreaElement>(null)
  const chatHandle = useRef<HTMLDivElement>(null)
  const [editFeedback, setEditFeedback] = useState<{
    revision: number
    result: { line: number; ms: number } | { error: StoryError }
  }>()
  // A failed reset or history move, shown until the report changes.
  const [notice, setNotice] = useState<{
    revision: number
    error: StoryError
  } | null>(null)
  const { revision, tree, changes, sourceOf, history } = snapshot
  // A pick points into the source it was made on.
  const inspection = useMemo(
    () =>
      showInspector && !visibleDraft?.frame && picked?.revision === revision
        ? inspectElement(snapshot, picked.position)
        : undefined,
    [
      picked?.position,
      picked?.revision,
      revision,
      showInspector,
      snapshot,
      visibleDraft?.frame,
    ]
  )
  const activeLayer = picked?.layer
  const active =
    activeLayer === undefined ? undefined : inspection?.targets[activeLayer]
  const selection = useMemo(() => {
    if (!inspection || !active || picked?.selectionDismissed) {
      return undefined
    }
    const related = active.usage
      ? inspection.targets.at(-1)
      : inspection.targets.find((target) => target.usage)
    return storySelection(snapshot, active, revision, related)
  }, [active, inspection, picked?.selectionDismissed, revision, snapshot])
  const follow = useMemo(
    () =>
      active && {
        ...active.position,
        endLine: active.element.endLine,
      },
    [active, picked]
  )
  const hoverRange = useMemo(() => {
    if (visibleDraft?.frame || hovered?.revision !== revision) {
      return undefined
    }
    const element = elementAt(snapshot, hovered.position)
    return {
      ...hovered.position,
      endLine: element?.endLine ?? hovered.position.line,
    }
  }, [hovered, revision, snapshot, visibleDraft?.frame])
  const selectedHighlight = useMemo(
    () =>
      inspection && active && picked?.revision === revision
        ? {
            site: picked.site,
            origin: picked.position,
            active: active.position,
            layer: picked.layer,
          }
        : undefined,
    [inspection, active, picked, revision]
  )
  const changed = useMemo(
    () => changedSourceLines(tree, changes, sourceOf),
    [tree, changes, sourceOf]
  )
  async function apply(change: Promise<StoryResult | undefined>) {
    const result = await change
    if (!result) {
      return
    }
    const error: StoryError | undefined = !result.ok
      ? result.error
      : result.skipped
        ? {
            code: "REVISION_SKIPPED",
            message: `Skipped ${result.skipped === 1 ? "a version that no longer renders" : `${result.skipped} versions that no longer render`}.`,
            line: null,
            column: null,
          }
        : undefined
    setNotice(error ? { revision: story.read().revision, error } : null)
  }

  async function applyDirect(
    position: JsxElementSpan,
    edit: () => Promise<StoryDirectResult | undefined>
  ) {
    const start = performance.now()
    const result = await edit()
    if (!result) {
      return
    }
    const next = story.read()
    if (!result.ok) {
      setEditFeedback({ revision, result: { error: result.error } })
      return
    }
    if (next.revision !== revision + 1) {
      return
    }
    const ms = performance.now() - start
    const origin =
      inspection &&
      rebaseInspection(inspection.targets, position.module, result.edit)
    setPicked((current) => {
      if (
        current?.revision !== revision ||
        current.position !== picked?.position
      ) {
        return current
      }
      return (
        origin && {
          ...current,
          position: origin,
          revision: next.revision,
        }
      )
    })
    setEditFeedback({
      revision: next.revision,
      result: { line: position.line, ms },
    })
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.key.toLowerCase() !== "z" ||
        (target instanceof Element &&
          target.closest("input, textarea, select, [contenteditable]"))
      ) {
        return
      }
      event.preventDefault()
      // Like the toolbar buttons, the shortcut does nothing at either end.
      const { at, revisions } = story.read().history
      if (event.shiftKey ? at < revisions.length - 1 : at > 0) {
        void apply(event.shiftKey ? story.redo() : story.undo())
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [story])

  const { report, inspectedNode, sites, findSource } = useStoryReport(
    story,
    snapshot,
    notice?.revision === revision ? notice.error : undefined,
    showInspector
      ? {
          selected: selectedHighlight,
          onHover: (position) => setHovered(position && { position, revision }),
          onPick: (position, site, layer) => {
            setHovered(undefined)
            setPicked({ position, revision, site, layer })
          },
          onEdit: (edit) => void applyDirect(edit, () => story.editText(edit)),
          onEditingChange: setEditingText,
        }
      : undefined,
    visibleDraft
  )
  const revealSource = useCallback(
    (source: SourceLine) => {
      setHovered(undefined)
      setInspecting(true)
      setTab("preview")
      setSourceToReveal({ ...source, revision })
    },
    [revision]
  )
  const preferredSite = picked?.revision === revision ? picked.site : undefined
  useLayoutEffect(() => {
    if (!sourceToReveal) {
      return
    }
    setSourceToReveal(undefined)
    if (!showInspector || sourceToReveal.revision !== revision) {
      return
    }
    const match = findSource(sourceToReveal, preferredSite)
    if (match) {
      const { node, ...target } = match
      setPicked({ ...target, revision })
      node.scrollIntoView({ block: "start", inline: "nearest" })
    }
  }, [sourceToReveal, showInspector, findSource, preferredSite, revision])

  return (
    <div className="studio" data-mobile-panel={chatVisible ? "chat" : "story"}>
      <header className="studio-header">
        <div className="studio-brand">
          <a className="studio-mark" href="/" aria-label="ts0 home">
            <img src={studioLogo} width={40} height={40} alt="" />
          </a>
          <span>Story Studio</span>
        </div>
        <div className="studio-header-actions">
          <Button
            className="mobile-toggle"
            onClick={() => setChatVisible((value) => !value)}
          >
            {chatVisible ? "Story" : "Chat"}
          </Button>
        </div>
      </header>
      <Resizable
        className="studio-layout"
        autoSaveId="story-studio-layout"
        controller={studioLayout}
        orientation={narrow ? "vertical" : "horizontal"}
        disabled={narrow}
      >
        <ResizablePanel
          id={chatPanelId}
          className="studio-panel studio-chat-panel"
          defaultSize="320px"
          minSize="240px"
          maxSize="480px"
          collapsible={!narrow}
        >
          <Chat
            story={story}
            preview={preview}
            initial={messages}
            storage={storage}
            selection={selection}
            composerRef={composer}
            editingText={editingText}
            onSelectionClear={() =>
              setPicked(
                (current) => current && { ...current, selectionDismissed: true }
              )
            }
            onRestore={(index) => void apply(story.restore(index))}
            onViewPreview={
              chatVisible || tab !== "preview"
                ? () => {
                    setTab("preview")
                    setChatVisible(false)
                  }
                : undefined
            }
          />
        </ResizablePanel>
        <ResizableHandle
          ref={chatHandle}
          className="studio-resize-handle"
          aria-label="Resize chat"
          title="Resize chat. Double-click to collapse or expand."
        />
        <ResizablePanel
          id="story-workspace-panel"
          className="studio-panel story-workspace"
          minSize="520px"
          render={<main />}
        >
          <Tabs
            className="workspace-tabs"
            value={tab}
            onValueChange={(value) => setTab(String(value))}
          >
            <div className="workspace-toolbar">
              <div className="workspace-navigation">
                <Button
                  className="studio-icon-button chat-reopen-button"
                  aria-label="Open chat"
                  aria-controls={chatPanelId}
                  title="Open chat"
                  onClick={() => {
                    if (studioLayout.expand(chatPanelId)) {
                      chatHandle.current?.focus({ preventScroll: true })
                    }
                  }}
                >
                  <Message aria-hidden="true" />
                </Button>
                <TabsList aria-label="Story workspace">
                  <TabsTab value="preview">Preview</TabsTab>
                  <TabsTab value="source">Source</TabsTab>
                </TabsList>
              </div>
              <div className="workspace-actions">
                {visibleDraft ? (
                  <span className="render-status stream-status" role="status">
                    {visibleDraft.streaming
                      ? "Writing the report…"
                      : "Proposed changes"}
                  </span>
                ) : (
                  <span className="render-status">
                    <span>
                      {fuelUsed.toLocaleString()} fuel ·{" "}
                      {snapshot.renderMs.toFixed(1)} ms
                    </span>{" "}
                    <span>
                      {peakMemory.toLocaleString()}/{maxMemory.toLocaleString()}{" "}
                      memory
                    </span>
                  </span>
                )}
                <span className="history-actions">
                  <Button
                    className="studio-icon-button"
                    aria-label="Undo"
                    title="Undo"
                    aria-keyshortcuts="Meta+Z Control+Z"
                    disabled={history.at === 0}
                    onClick={() => void apply(story.undo())}
                  >
                    <Undo aria-hidden="true" />
                  </Button>
                  <Button
                    className="studio-icon-button"
                    aria-label="Redo"
                    title="Redo"
                    aria-keyshortcuts="Shift+Meta+Z Shift+Control+Z"
                    disabled={history.at === history.revisions.length - 1}
                    onClick={() => void apply(story.redo())}
                  >
                    <Redo aria-hidden="true" />
                  </Button>
                </span>
                <Button
                  className="studio-icon-button inspect-button"
                  aria-label="Inspect"
                  title="Inspect"
                  aria-pressed={showInspector}
                  aria-controls={showInspector ? "story-inspector" : undefined}
                  onClick={() => {
                    setInspecting(!showInspector)
                    setHovered(undefined)
                    setTab("preview")
                  }}
                >
                  <SquareDashedCursor aria-hidden="true" />
                </Button>
                <ShareStory snapshot={snapshot} />
                <AlertDialog>
                  <AlertDialogTrigger
                    className="studio-icon-button"
                    aria-label="Reset"
                    title="Reset story"
                  >
                    <Refresh aria-hidden="true" />
                  </AlertDialogTrigger>
                  <AlertDialogBackdrop />
                  <AlertDialogContent>
                    <AlertDialogTitle>Reset this story?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This restores the original report and filters. You can
                      undo the reset.
                    </AlertDialogDescription>
                    <div className="story-dialog-actions">
                      <AlertDialogClose>Cancel</AlertDialogClose>
                      <AlertDialogClose
                        data-variant="destructive"
                        action={() => apply(story.reset())}
                      >
                        Reset story
                      </AlertDialogClose>
                    </div>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
            <Resizable
              className="workspace-body"
              autoSaveId="story-studio-workspace"
            >
              <ResizablePanel
                id="story-preview-panel"
                className="studio-panel workspace-canvas"
                minSize="240px"
              >
                <TabsPanel className="preview-panel" value="preview">
                  {report}
                </TabsPanel>
                <TabsPanel className="source-panel" value="source">
                  <SourceView
                    snapshot={snapshot}
                    changed={changed}
                    sites={sites}
                    onReveal={narrow ? undefined : revealSource}
                    onWrite={(module, base, next) =>
                      story.writeFile(module, base, next)
                    }
                    disabled={visibleDraft !== undefined}
                  />
                </TabsPanel>
              </ResizablePanel>
              {showInspector && (
                <>
                  <ResizableHandle
                    className="studio-resize-handle"
                    aria-label="Resize inspector"
                  />
                  <ResizablePanel
                    id="story-inspector"
                    className="studio-panel workspace-inspector"
                    defaultSize="320px"
                    minSize="240px"
                    maxSize="520px"
                    render={<aside aria-label="Inspector" />}
                  >
                    {inspection && active && (
                      <ElementInspector
                        targets={inspection.targets}
                        active={active}
                        node={inspectedNode}
                        onSelect={(layer) => {
                          setHovered(undefined)
                          if (layer !== activeLayer) {
                            setPicked(
                              (current) =>
                                current && {
                                  ...current,
                                  layer,
                                  selectionDismissed: false,
                                }
                            )
                          }
                        }}
                        onEdit={(update) =>
                          void applyDirect(active.position, () =>
                            story.editSource(
                              revision,
                              active.position.module,
                              update
                            )
                          )
                        }
                        onAsk={() => {
                          setPicked(
                            (current) =>
                              current && {
                                ...current,
                                selectionDismissed: false,
                              }
                          )
                          if (studioLayout.expand(chatPanelId)) {
                            requestAnimationFrame(() =>
                              composer.current?.focus()
                            )
                          } else {
                            composer.current?.focus()
                          }
                        }}
                      />
                    )}
                    {editFeedback?.revision === revision &&
                      ("error" in editFeedback.result ? (
                        <p className="inline-error" role="alert">
                          {errorText(editFeedback.result.error)}
                        </p>
                      ) : (
                        <p className="inspector-latency" role="status">
                          Updated line {editFeedback.result.line} in{" "}
                          {editFeedback.result.ms.toFixed(1)} ms · 0 LLM calls
                        </p>
                      ))}
                    <SourceView
                      snapshot={snapshot}
                      changed={changed}
                      sites={sites}
                      onReveal={revealSource}
                      hover={hoverRange}
                      follow={follow}
                      onWrite={(module, base, next) =>
                        story.writeFile(module, base, next)
                      }
                      disabled={visibleDraft !== undefined}
                    />
                  </ResizablePanel>
                </>
              )}
            </Resizable>
          </Tabs>
        </ResizablePanel>
      </Resizable>
    </div>
  )
}

function getStorage() {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

const storage = getStorage()
const { story, messages } = await restore(storage)
const preview = createStoryPreview(story)
const root = document.getElementById("root")
if (root) {
  createRoot(root).render(
    <Studio
      story={story}
      preview={preview}
      messages={messages}
      storage={storage}
    />
  )
}
