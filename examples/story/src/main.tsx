import "./configure-zod"
import { Button } from "@ui-sdk/react/button"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"
import type { UIMessage } from "ai"
import studioLogo from "../../../site/public/favicon.svg?no-inline"
import { Chat } from "./chat"
import { storySelection } from "./chat-selection"
import { ShareStory } from "./share-story"
import { SourceView } from "./source-view"
import type { Story, StoryError, StoryResult } from "./story"
import { changedLines } from "./story-changes"
import { createStoryPreview } from "./story-preview"
import type { StoryPreview } from "./story-preview"
import { useStoryReport } from "./story-report"
import { restore } from "./storage"
import "./story.css"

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
  const [chatVisible, setChatVisible] = useState(false)
  const [tab, setTab] = useState("preview")
  const [inspecting, setInspecting] = useState(false)
  const showInspector = inspecting && tab === "preview"
  const [editingText, setEditingText] = useState(false)
  const visibleDraft = editingText ? undefined : draft
  // Small screens hide Inspect and its source pane, so leave the mode there.
  useEffect(() => {
    const narrow = matchMedia("(max-width: 760px)")
    const leave = () => {
      if (narrow.matches) {
        setInspecting(false)
      }
    }
    leave()
    narrow.addEventListener("change", leave)
    return () => narrow.removeEventListener("change", leave)
  }, [])
  const [hovered, setHovered] = useState<number>()
  const [picked, setPicked] = useState<{ line: number; revision: number }>()
  // A failed reset or history move, shown until the report changes.
  const [notice, setNotice] = useState<{
    revision: number
    error: StoryError
  } | null>(null)
  const { revision, tree, changes, sourceOf, history } = snapshot
  // A pick points into the source it was made on.
  const selection = useMemo(
    () =>
      picked?.revision === revision
        ? storySelection(snapshot.source, picked.line)
        : undefined,
    [picked, revision, snapshot.source]
  )
  const changed = useMemo(
    () => changedLines(tree, changes, sourceOf),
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

  const report = useStoryReport(
    story,
    snapshot,
    notice?.revision === revision ? notice.error : undefined,
    showInspector
      ? {
          onHover: setHovered,
          onPick: (line) => setPicked({ line, revision }),
          onEdit: (edit) => void apply(story.editText(edit)),
          onEditingChange: setEditingText,
        }
      : undefined,
    visibleDraft
  )

  return (
    <div className="studio" data-mobile-panel={chatVisible ? "chat" : "story"}>
      <header className="studio-header">
        <div className="studio-brand">
          <img
            className="studio-mark"
            src={studioLogo}
            width={40}
            height={40}
            alt="ts0"
          />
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
      <div className="studio-layout">
        <Chat
          story={story}
          preview={preview}
          initial={messages}
          storage={storage}
          selection={selection}
          editingText={editingText}
          onSelectionClear={() => setPicked(undefined)}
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
        <main className="story-workspace">
          <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
            <div className="workspace-toolbar">
              <TabsList aria-label="Story workspace">
                <TabsTab value="preview">Preview</TabsTab>
                <TabsTab value="source">Source</TabsTab>
              </TabsList>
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
                    aria-keyshortcuts="Meta+Z Control+Z"
                    disabled={history.at === 0}
                    onClick={() => void apply(story.undo())}
                  >
                    Undo
                  </Button>
                  <Button
                    aria-keyshortcuts="Shift+Meta+Z Shift+Control+Z"
                    disabled={history.at === history.revisions.length - 1}
                    onClick={() => void apply(story.redo())}
                  >
                    Redo
                  </Button>
                </span>
                <Button
                  className="inspect-button"
                  aria-pressed={showInspector}
                  aria-controls={showInspector ? "story-inspector" : undefined}
                  onClick={() => {
                    setInspecting(!showInspector)
                    setHovered(undefined)
                    setTab("preview")
                  }}
                >
                  Inspect
                </Button>
                <ShareStory snapshot={snapshot} />
                <Button
                  className="reset-button"
                  onClick={() => void apply(story.reset())}
                >
                  Reset
                </Button>
              </div>
            </div>
            <div
              className="workspace-body"
              data-inspecting={showInspector ? "" : undefined}
            >
              <div className="workspace-canvas">
                <TabsPanel className="preview-panel" value="preview">
                  {report}
                </TabsPanel>
                <TabsPanel className="source-panel" value="source">
                  <SourceView source={snapshot.source} changed={changed} />
                </TabsPanel>
              </div>
              {showInspector && (
                <aside
                  id="story-inspector"
                  className="workspace-inspector"
                  aria-label="Inspector"
                >
                  <SourceView
                    source={snapshot.source}
                    changed={changed}
                    active={hovered ?? selection?.line}
                    follow={selection}
                  />
                </aside>
              )}
            </div>
          </Tabs>
        </main>
      </div>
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
