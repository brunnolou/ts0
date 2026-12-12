import { useChat } from "@ai-sdk/react"
import { Button } from "@ui-sdk/react/button"
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible"
import { FileInput, FileInputTrigger } from "@ui-sdk/react/file-input"
import { Textarea } from "@ui-sdk/react/textarea"
import {
  DefaultChatTransport,
  getToolName,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithToolCalls,
} from "ai"
import type { FileUIPart, UIMessage } from "ai"
import { Check } from "pixelarticons/react/Check.js"
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import type { FormEvent } from "react"
import { imageTypes, maxImageFileBytes, prepareChatImage } from "./chat-images"
import {
  chatRequest,
  hostedChatBodyBytes,
  latestCaptures,
} from "./chat-request"
import { selectionLabel, userParts } from "./chat-selection"
import type { StorySelection } from "./chat-selection"
import { scriptPreview } from "./script-preview"
import { errorText, staleStorySource } from "./story"
import type {
  Story,
  StoryError,
  StoryProposal,
  StoryResult,
  StorySnapshot,
} from "./story"
import { streamedWrite } from "./story-preview"
import type { StoryPreview } from "./story-preview"
import { declinedChange, runViewScript, withLayout } from "./story-script"
import {
  executeTool,
  isChangeTool,
  isWriteTool,
  proposeToolWrite,
  reportReview,
} from "./story-tools"
import type { ChangeTool } from "./story-tools"
import { persist } from "./storage"

const api = import.meta.env.DEV ? "/api/chat" : "/api/chat/"
// With VITE_STORY_PREVIEW=off, writes return no layout audit and scripts get
// no preview effects.
const layoutPreview =
  import.meta.env.VITE_STORY_PREVIEW?.trim() === "off"
    ? undefined
    : scriptPreview
const storySourceUrl =
  "https://github.com/brunnolou/ts0/tree/main/examples/story"

// A proposed change that waits for the user. `settle` passes on their answer.
type WriteReview = {
  id: string
  proposal: StoryProposal
  settle: (result: StoryResult) => void
}

class ChatLimitError extends Error {
  constructor(readonly daily: boolean) {
    super(
      daily
        ? "The demo has reached its daily chat limit. Try again after midnight UTC. The report still works."
        : "You've reached the chat limit for now. Wait a few minutes, then retry. Your message is still here."
    )
  }
}

const transport = new DefaultChatTransport({
  api,
  async fetch(input, init) {
    const response = await fetch(input, init)
    if (response.status === 429) {
      throw new ChatLimitError(
        response.headers.get("X-Story-Chat-Limit") === "daily"
      )
    }
    return response
  },
  prepareSendMessagesRequest: ({ messages }) => ({
    body: chatRequest(
      completeMessages(messages),
      import.meta.env.DEV ? 1024 * 1024 : hostedChatBodyBytes
    ),
  }),
})
const prompts = [
  "Give the story a sharper opening.",
  "Focus the table on the Canal.",
  "Add a chart for cooling sites.",
]
const Markdown = lazy(() => import("markdown-to-jsx/react"))
const markdownOptions = {
  disableParsingRawHTML: true,
  forceWrapper: true,
  overrides: { img: () => null },
}

function isStoryError(value: unknown): value is StoryError {
  if (!value || typeof value !== "object") {
    return false
  }
  const error = value as Partial<StoryError>
  return (
    typeof error.code === "string" &&
    typeof error.message === "string" &&
    (error.line === null || typeof error.line === "number") &&
    (error.column === null || typeof error.column === "number")
  )
}

function toolFailure(output: unknown) {
  if (output && typeof output === "object" && "error" in output) {
    return isStoryError(output.error)
      ? errorText(output.error)
      : typeof output.error === "string"
        ? output.error
        : null
  }
  return null
}

function currentTurn(messages: UIMessage[]) {
  return messages.slice(
    messages.findLastIndex(({ role }) => role === "user") + 1
  )
}

// Keep diagnostics in the model's history while it repairs the proposal.
function hiddenWriteFailures(messages: UIMessage[], working: boolean) {
  const hidden = new Set<string>()
  let failures: string[] = []
  for (const { role, parts } of messages) {
    if (role === "user") {
      failures = []
    }
    for (const part of parts) {
      if (
        !isToolUIPart(part) ||
        part.state !== "output-available" ||
        !isWriteTool(getToolName(part))
      ) {
        continue
      }
      const { output } = part
      if (!output || typeof output !== "object") {
        continue
      }
      if (
        ("ok" in output && output.ok === true) ||
        ("declined" in output && output.declined === true)
      ) {
        failures.forEach((id) => hidden.add(id))
        failures = []
      } else if (
        "error" in output &&
        isStoryError(output.error) &&
        (output.error.code === "INVALID_CLASS" ||
          output.error.code === "STALE_SOURCE")
      ) {
        failures.push(part.toolCallId)
      }
    }
  }
  if (working) {
    failures.forEach((id) => hidden.add(id))
  }
  return hidden
}

function completeMessages(messages: UIMessage[]) {
  const complete = messages.filter((message) =>
    message.parts.every(
      (part) =>
        !isToolUIPart(part) ||
        part.state === "output-available" ||
        part.state === "output-error"
    )
  )
  const latestImage = complete.findLastIndex(({ parts }) =>
    parts.some(({ type }) => type === "file")
  )
  return latestCaptures(complete).map((message, index) =>
    index < latestImage
      ? {
          ...message,
          parts: message.parts.filter(({ type }) => type !== "file"),
        }
      : message
  )
}

function Sources({ parts }: { parts: UIMessage["parts"] }) {
  const sources = parts.flatMap((part) => {
    if (part.type !== "source-url") {
      return []
    }
    const url = URL.parse(part.url)
    return url && (url.protocol === "https:" || url.protocol === "http:")
      ? [{ url: url.href, label: part.title || url.hostname }]
      : []
  })
  const unique = [
    ...new Map(sources.map((source) => [source.url, source])).values(),
  ]
  if (!unique.length) {
    return null
  }
  return (
    <ul className="chat-sources" aria-label="Web sources">
      {unique.slice(0, 6).map(({ label, url }) => (
        <li key={url}>
          <a href={url} target="_blank" rel="noopener noreferrer">
            {label}
          </a>
        </li>
      ))}
    </ul>
  )
}

function ToolCall({
  name,
  input,
  error,
  finished,
  reviewing,
}: {
  name: string
  input: unknown
  error: string | null
  finished: boolean
  reviewing: boolean
}) {
  const failed = error !== null
  const [disclosure, setDisclosure] = useState({ failed, open: failed })
  const hasParameters =
    input !== undefined &&
    !(
      input !== null &&
      typeof input === "object" &&
      !Array.isArray(input) &&
      Object.keys(input).length === 0
    )
  if (disclosure.failed !== failed) {
    setDisclosure({ failed, open: failed })
  }
  const summary = (
    <>
      <code>{name}</code>
      <span>
        {failed
          ? "Rejected"
          : finished
            ? "Done"
            : reviewing
              ? "Ready"
              : "Running"}
      </span>
    </>
  )
  if (finished && !failed && !hasParameters) {
    return (
      <div className="tool-call">
        <div className="tool-call-row">
          {summary}
          <Check className="tool-call-check" aria-hidden="true" />
        </div>
      </div>
    )
  }
  return (
    <Collapsible
      className="tool-call"
      open={disclosure.open}
      onOpenChange={(open) => setDisclosure({ failed, open })}
    >
      <CollapsibleTrigger className="tool-call-row">
        {summary}
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <p>
          {error ??
            (finished
              ? "Tool finished."
              : reviewing
                ? "The proposed change passed validation."
                : "Waiting for tool input.")}
        </p>
        {disclosure.open && hasParameters && (
          <figure className="tool-parameters">
            <figcaption>Parameters</figcaption>
            <pre tabIndex={0}>
              <code>{JSON.stringify(input, null, 2)}</code>
            </pre>
          </figure>
        )}
      </CollapsiblePanel>
    </Collapsible>
  )
}

function Version({
  revision,
  history,
  onRestore,
}: {
  revision: number | undefined
  history: StorySnapshot["history"]
  onRestore: (index: number) => void
}) {
  if (revision === undefined) {
    return null
  }
  return revision === history.at ? (
    <p className="message-version">Current version</p>
  ) : (
    <Button className="message-version" onClick={() => onRestore(revision)}>
      Restore this version
    </Button>
  )
}

function Messages({
  messages,
  streaming,
  working,
  reviewId,
  history,
  onRestore,
}: {
  messages: UIMessage[]
  streaming: boolean
  working: boolean
  reviewId?: string
  history: StorySnapshot["history"]
  onRestore: (index: number) => void
}) {
  // A later revision of the same message replaces an earlier one.
  const revisions = new Map(
    history.revisions.flatMap(({ message }, index) =>
      message === undefined ? [] : [[message, index] as const]
    )
  )
  const hidden = hiddenWriteFailures(messages, working)
  return messages.map((message) => (
    <div key={message.id} className={`message message-${message.role}`}>
      <p className="message-author">
        {message.role === "user" ? "You" : "Story assistant"}
      </p>
      {message.parts.map((part, index) => {
        if (part.type === "file") {
          return (
            <img
              key={index}
              className="chat-image"
              src={part.url}
              alt={part.filename || "Attached image"}
            />
          )
        }
        if (part.type === "text") {
          if (
            message.role === "user" &&
            message.parts.findIndex(({ type }) => type === "text") < index
          ) {
            return (
              <p className="message-context" key={index}>
                {part.text.split("\n", 1)[0]}
              </p>
            )
          }
          if (message.role === "assistant") {
            return (
              <Suspense
                key={index}
                fallback={<p className="message-text">{part.text}</p>}
              >
                <Markdown
                  className="message-markdown"
                  options={{
                    ...markdownOptions,
                    optimizeForStreaming:
                      streaming &&
                      message === messages.at(-1) &&
                      part.state === "streaming",
                  }}
                >
                  {part.text}
                </Markdown>
              </Suspense>
            )
          }
          return (
            <p className="message-text" key={index}>
              {part.text}
            </p>
          )
        }
        if (!isToolUIPart(part) || hidden.has(part.toolCallId)) {
          return null
        }
        const error =
          part.state === "output-error"
            ? part.errorText
            : part.state === "output-available"
              ? toolFailure(part.output)
              : null
        const name = getToolName(part)
        const finished =
          part.state === "output-available" || part.state === "output-error"
        return (
          <ToolCall
            key={part.toolCallId}
            name={name === "web_search" ? "Browse the web" : name}
            input={
              part.input === undefined && "rawInput" in part
                ? part.rawInput
                : part.input
            }
            error={error}
            finished={finished}
            reviewing={part.toolCallId === reviewId}
          />
        )
      })}
      <Sources parts={message.parts} />
      <Version
        revision={revisions.get(message.id)}
        history={history}
        onRestore={onRestore}
      />
    </div>
  ))
}

function Chat({
  story,
  preview,
  initial,
  storage,
  selection,
  composerRef,
  editingText,
  onSelectionClear,
  onRestore,
  onViewPreview,
}: {
  story: Story
  preview: StoryPreview
  initial: UIMessage[]
  storage?: Storage
  selection?: StorySelection
  composerRef?: React.Ref<HTMLTextAreaElement>
  editingText: boolean
  onSelectionClear: () => void
  onRestore: (index: number) => void
  onViewPreview?: () => void
}) {
  const { history } = useSyncExternalStore(story.subscribe, story.read)
  const [text, setText] = useState("")
  const [files, setFiles] = useState<File[]>([])
  const [image, setImage] = useState<{ file: File; part: FileUIPart | null }>()
  const [attachmentError, setAttachmentError] = useState("")
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [unreachable, setUnreachable] = useState(false)
  const [review, setReview] = useState<WriteReview>()
  const scroll = useRef<HTMLDivElement>(null)
  const persisted = useRef(initial)
  const { messages, sendMessage, addToolOutput, status, stop, error } = useChat(
    {
      transport,
      messages: initial,
      sendAutomaticallyWhen({ messages }) {
        const steps = currentTurn(messages)
          .flatMap(({ parts }) => parts)
          .filter((part) => isToolUIPart(part) && !part.providerExecuted)
        return (
          steps.length < 16 &&
          lastAssistantMessageIsCompleteWithToolCalls({ messages })
        )
      },
      async onToolCall({ toolCall }) {
        if (
          !toolCall.dynamic &&
          !toolCall.providerExecuted &&
          !isChangeTool(toolCall.toolName)
        ) {
          void addToolOutput({
            tool: toolCall.toolName,
            toolCallId: toolCall.toolCallId,
            output: await executeTool(story, toolCall.toolName, toolCall.input),
          })
        }
      },
    }
  )

  const busy = status === "submitted" || status === "streaming"
  const lastMessage = messages.at(-1)
  const pendingWrite = lastMessage?.parts
    .filter(isToolUIPart)
    .find(
      (part) =>
        !part.providerExecuted &&
        part.state === "input-available" &&
        isChangeTool(getToolName(part))
    )
  const hasWebContext =
    !!pendingWrite &&
    currentTurn(messages).some(({ parts }) =>
      parts.some(
        (part) => part.type === "source-url" || part.type === "tool-web_search"
      )
    )
  const startedWrites = useRef(new Set<string>())
  const decidedReview = useRef<string>(undefined)
  const pendingReview =
    pendingWrite?.toolCallId === review?.id ? review : undefined
  const staleReview =
    pendingReview !== undefined && !pendingReview.proposal.current()
  const readyReview =
    status === "ready" && !staleReview ? pendingReview : undefined
  const settleReview = useCallback(
    async (
      resolve: (proposal: StoryProposal) => StoryResult | Promise<StoryResult>
    ) => {
      if (!pendingReview || decidedReview.current === pendingReview.id) {
        return
      }
      const { id, proposal, settle } = pendingReview
      decidedReview.current = id
      settle(await resolve(proposal))
      setReview((current) => (current?.id === id ? undefined : current))
    },
    [pendingReview]
  )

  useEffect(() => {
    if (
      status !== "ready" ||
      !pendingWrite ||
      !lastMessage ||
      (editingText && !hasWebContext)
    ) {
      return
    }
    const { toolCallId, input } = pendingWrite
    const tool = getToolName(pendingWrite)
    if (!isChangeTool(tool) || startedWrites.current.has(toolCallId)) {
      return
    }
    startedWrites.current.add(toolCallId)
    // With web sources, the user applies or declines each change.
    const review = hasWebContext
      ? (proposal: StoryProposal) =>
          new Promise<StoryResult>((settle) =>
            setReview({ id: toolCallId, proposal, settle })
          )
      : undefined
    async function settleWrite(name: ChangeTool, message: string) {
      let output: unknown
      if (name === "run_view_script") {
        output = await runViewScript(
          story,
          input,
          message,
          layoutPreview,
          review
        )
      } else if (review) {
        const proposal = await proposeToolWrite(story, name, input, message)
        output = await withLayout(
          story,
          proposal.ok ? reportReview(await review(proposal)) : proposal,
          layoutPreview
        )
      } else {
        output = await withLayout(
          story,
          await executeTool(story, name, input, message),
          layoutPreview
        )
      }
      await addToolOutput({ tool: name, toolCallId, output })
    }
    void settleWrite(tool, lastMessage.id)
  }, [
    status,
    lastMessage,
    pendingWrite,
    hasWebContext,
    editingText,
    story,
    addToolOutput,
  ])

  useEffect(() => {
    if (staleReview) {
      void settleReview(() => staleStorySource())
    }
  }, [staleReview, settleReview])

  const write = streamedWrite(messages.at(-1), busy)
  useEffect(() => {
    if (readyReview) {
      preview.review(readyReview.proposal.frame)
    } else if (!pendingReview && write && status !== "error") {
      preview.show(write.id, write.source, write.complete)
    } else {
      preview.clear()
    }
  }, [
    preview,
    status,
    pendingReview,
    readyReview,
    write?.id,
    write?.source,
    write?.complete,
  ])

  const file = files[0]
  const attachment = file && image?.file === file ? image.part : null
  const processingImage = !!(file && image?.file !== file)
  const canSend = !!(
    enabled &&
    !busy &&
    (!pendingWrite || status === "error") &&
    !processingImage &&
    (!file || attachment) &&
    (text.trim() || attachment)
  )

  useEffect(() => {
    if (!file) {
      return
    }
    let active = true
    void prepareChatImage(file).then(
      (part) => {
        if (active) {
          setImage({ file, part })
        }
      },
      () => {
        if (active) {
          setImage({ file, part: null })
          setAttachmentError(
            "This image could not be opened. Try another image."
          )
        }
      }
    )
    return () => {
      active = false
    }
  }, [file])

  useEffect(() => {
    const request = new AbortController()
    void fetch(api, { signal: request.signal })
      .then(async (response) => {
        const config = await response.json()
        if (!response.ok || typeof config.enabled !== "boolean") {
          throw new Error("Missing chat configuration.")
        }
        setEnabled(config.enabled)
      })
      .catch(() => {
        if (!request.signal.aborted) {
          setUnreachable(true)
        }
      })
    return () => request.abort()
  }, [])

  const turnRunning = useRef(false)
  useEffect(
    () =>
      story.subscribe(() =>
        persist(
          storage,
          story,
          persisted.current,
          turnRunning.current || story.stale(true)
        )
      ),
    [story, storage]
  )
  useEffect(() => {
    turnRunning.current = busy
    if (!busy) {
      persisted.current = completeMessages(messages)
      persist(storage, story, persisted.current)
    }
    if (scroll.current && busy) {
      scroll.current.scrollTop = scroll.current.scrollHeight
    }
  }, [busy, messages, story, storage])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (canSend) {
      if (selection) {
        story.markSelectionSeen(selection.revision)
      }
      void sendMessage({
        parts: userParts(
          text.trim() || "Describe this image.",
          attachment,
          selection
        ),
      })
      onSelectionClear()
      setText("")
      setFiles([])
      setImage(undefined)
      setAttachmentError("")
    }
  }

  const availability =
    unreachable || enabled === false
      ? import.meta.env.DEV && !unreachable
        ? "Add OPENAI_API_KEY to examples/story/.env.local, then restart Vite."
        : "Chat is unavailable right now. The report still works."
      : null

  return (
    <aside className="assistant" aria-label="Story assistant">
      <header className="assistant-header">
        <h2>Story assistant</h2>
        <p>Ask for an edit to the story, charts, or data.</p>
        <p>
          <a href={storySourceUrl}>View the source on GitHub</a>
        </p>
      </header>
      <div className="assistant-content" ref={scroll} aria-live="polite">
        {messages.length > 0 ? (
          <Messages
            messages={messages}
            streaming={status === "streaming"}
            working={busy || (pendingWrite !== undefined && status === "ready")}
            reviewId={readyReview?.id}
            history={history}
            onRestore={onRestore}
          />
        ) : (
          <div className="prompt-list">
            {prompts.map((prompt) => (
              <Button
                key={prompt}
                disabled={!enabled}
                onClick={() => setText(prompt)}
              >
                {prompt}
              </Button>
            ))}
          </div>
        )}
        {error && (
          <div className="inline-error" role="alert">
            <p>{error.message}</p>
            {error instanceof ChatLimitError && !error.daily && (
              <Button className="chat-retry" onClick={() => sendMessage()}>
                Retry
              </Button>
            )}
          </div>
        )}
      </div>
      {status === "ready" && pendingWrite && editingText && (
        <p className="story-review" role="status">
          Finish editing the report text to continue the assistant's change.
        </p>
      )}
      {readyReview && !editingText && (
        <section className="story-review" aria-labelledby="story-review-title">
          <div className="story-review-header">
            <h3 id="story-review-title">Review changes</h3>
            {onViewPreview && (
              <Button className="story-review-preview" onClick={onViewPreview}>
                View preview
              </Button>
            )}
          </div>
          <p role="status">
            This edit uses web sources. Check the preview before applying.
          </p>
          <div className="composer-actions">
            <Button
              aria-label="Decline change"
              onClick={() => void settleReview(() => declinedChange)}
            >
              Decline
            </Button>
            <Button
              aria-label="Apply change"
              className="story-review-apply"
              onClick={() => void settleReview((proposal) => proposal.apply())}
            >
              Apply
            </Button>
          </div>
        </section>
      )}
      <form className="composer" onSubmit={submit}>
        {availability && <p className="availability">{availability}</p>}
        {attachmentError && (
          <p className="inline-error" role="alert">
            {attachmentError}
          </p>
        )}
        {file && (
          <div className="chat-attachment">
            {attachment && (
              <img className="chat-image" src={attachment.url} alt="" />
            )}
            <span>{processingImage ? "Preparing image…" : file.name}</span>
            <Button
              type="button"
              aria-label="Remove image"
              onClick={() => {
                setFiles([])
                setImage(undefined)
                setAttachmentError("")
              }}
            >
              Remove
            </Button>
          </div>
        )}
        {selection && (
          <div className="chat-selection">
            <span>{selectionLabel(selection)}</span>
            <code>{selection.text}</code>
            <Button
              type="button"
              aria-label="Remove selected element"
              onClick={onSelectionClear}
            >
              Remove
            </Button>
          </div>
        )}
        <Textarea
          ref={composerRef}
          aria-label="Ask for a story edit"
          value={text}
          onValueChange={setText}
          submitShortcut="enter"
          disabled={!enabled}
          placeholder="Ask for an edit…"
          rows={2}
        />
        <div className="composer-actions">
          <FileInput
            accept={imageTypes}
            maxSize={maxImageFileBytes}
            value={files}
            disabled={!enabled || busy}
            onValueChange={(next) => {
              setAttachmentError("")
              setFiles(next)
            }}
            onReject={() =>
              setAttachmentError("Choose a PNG, JPEG, or WebP under 10 MB.")
            }
          >
            <FileInputTrigger>
              {file ? "Replace image" : "Attach image"}
            </FileInputTrigger>
          </FileInput>
          {busy ? (
            <Button onClick={stop}>Stop</Button>
          ) : (
            <Button type="submit" aria-keyshortcuts="Enter" disabled={!canSend}>
              Send
            </Button>
          )}
        </div>
      </form>
    </aside>
  )
}

export { Chat }
