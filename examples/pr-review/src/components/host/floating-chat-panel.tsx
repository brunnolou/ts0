"use client"

import { useChat } from "@ai-sdk/react"
import {
  DefaultChatTransport,
  getToolName,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithToolCalls,
} from "ai"
import type { DynamicToolUIPart, ToolUIPart, UIMessage } from "ai"
import {
  ArrowUpIcon,
  BookOpenIcon,
  CrosshairIcon,
  CopyIcon,
  FilePenIcon,
  LayoutGridIcon,
  PencilIcon,
  Redo2Icon,
  RotateCcwIcon,
  SquareIcon,
  SquarePenIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import type { KeyboardEvent, ReactNode } from "react"
import { Ts0Logo } from "@/components/github/ts0-logo"
import { Alert, AlertDescription } from "@/components/ui/alert"
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
} from "@/components/ui/attachment"
import { Badge } from "@/components/ui/badge"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { Message, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import { ViewPicker } from "./view-picker"
import { createPrViewTools } from "@/runtime/prompt"
import type { PrViewSnapshot, SelectionChip } from "@/runtime/view-store"
import type { HostRuntime } from "./host-runtime"
import { RuntimePanel } from "./runtime-panel"
import { ResetViewDialog } from "./reset-view-dialog"

type ChatMessage = UIMessage<{ readonly selection?: SelectionChip }>
type ToolPart = ToolUIPart | DynamicToolUIPart
type PanelTab = "chat" | "runtime"

type FloatingChatPanelProps = {
  readonly host: HostRuntime
  readonly snapshot: PrViewSnapshot
  readonly open: boolean
  readonly onClose: () => void
  readonly inspectMode: boolean
  readonly onInspectModeChange: (next: boolean) => void
}

const transport = new DefaultChatTransport<ChatMessage>({ api: "/api/chat" })

const suggestions = [
  "Group tests separately, hide package-lock.json, and summarize product & design impact at the top",
  "Show only billing and SQL schema changes with a risk summary",
  "Build a compact review checklist grouped by frontend, backend, and tests",
]

const toolLabels: Record<string, { label: string; icon: ReactNode }> = {
  read_view: { label: "Read view", icon: <BookOpenIcon /> },
  edit_element: { label: "Edit element", icon: <PencilIcon /> },
  edit_view: { label: "Edit source", icon: <SquarePenIcon /> },
  write_view: { label: "Write view", icon: <FilePenIcon /> },
  list_components: { label: "List components", icon: <LayoutGridIcon /> },
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined
}

function number(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined
}

/** A tool result's failure, if it has one. */
function failureOf(output: unknown) {
  const result = record(output)
  const error = record(result?.error)
  if (result?.ok !== false || !error) {
    return undefined
  }
  return {
    code: typeof error.code === "string" ? error.code : "UNKNOWN",
    message: typeof error.message === "string" ? error.message : "",
    line: number(error.line),
    column: number(error.column),
  }
}

/** A readable error from a failed chat request, such as the 503 JSON body. */
function chatErrorText(error: Error): string {
  try {
    const body = record(JSON.parse(error.message))
    if (typeof body?.error === "string") {
      return body.error
    }
  } catch {
    // Not JSON: show the message as it is.
  }
  return error.message || "The chat request failed."
}

function lineCount(text: string): number {
  return text.split("\n").length
}

/** What a tool call did, in plain words. Never shows view source. */
function toolDetails(part: ToolPart): {
  description: string
  lines: readonly string[]
} {
  const name = getToolName(part)
  const input = record(part.input)
  if (part.state === "input-streaming" || part.state === "input-available") {
    const source = input?.source
    return name === "write_view" && typeof source === "string"
      ? {
          description: `${lineCount(source)} lines`,
          lines: ["Streaming into the live preview."],
        }
      : { description: "running", lines: [] }
  }
  if (part.state === "output-error") {
    return { description: "error", lines: [part.errorText] }
  }
  if (part.state !== "output-available") {
    return { description: "", lines: [] }
  }
  const failure = failureOf(part.output)
  if (failure) {
    const where =
      failure.line !== undefined
        ? ` at ${failure.line}:${failure.column ?? 1}`
        : ""
    return {
      description: failure.code,
      lines: [
        `${failure.code}${where}: ${failure.message}`,
        "Nothing was saved. The model can repair and retry.",
      ],
    }
  }
  const output = record(part.output)
  const lines: string[] = []
  if (name === "read_view") {
    if (output?.outline === true) {
      const declarations = Array.isArray(output.declarations)
        ? output.declarations.length
        : 0
      lines.push(`Outline of ${declarations} declarations.`)
    } else if (output?.startLine !== undefined) {
      lines.push(
        `Lines ${String(output.startLine)}–${String(output.endLine)} of ${String(output.totalLines)}.`
      )
    }
  }
  if (name === "list_components" && record(output?.components)) {
    lines.push(
      `${Object.keys(record(output?.components) ?? {}).length} catalog components.`
    )
  }
  if (
    name === "write_view" ||
    name === "edit_view" ||
    name === "edit_element"
  ) {
    lines.push("Compiled, rendered and committed to the live view.")
  }
  const budget = record(output?.budget)
  if (budget) {
    lines.push(
      `fuel ${String(budget.fuelUsed)} / ${String(budget.maxFuel)} · memory ${String(budget.peakMemory)} / ${String(budget.maxMemory)} B`
    )
  }
  return { description: "done", lines }
}

function ToolTrace({ part }: { readonly part: ToolPart }) {
  const name = getToolName(part)
  const known = toolLabels[name] ?? { label: name, icon: <LayoutGridIcon /> }
  const running =
    part.state === "input-streaming" || part.state === "input-available"
  const failed =
    part.state === "output-error" ||
    (part.state === "output-available" && failureOf(part.output) !== undefined)
  const { description, lines } = toolDetails(part)
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={running ? "running" : failed ? "error" : undefined}>
          <TraceIcon>{known.icon}</TraceIcon>
          <TraceTitle>{known.label}</TraceTitle>
          {description ? (
            <TraceDescription className="font-mono text-xs">
              {failed ? `repair · ${description}` : description}
            </TraceDescription>
          ) : null}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="flex flex-col gap-1 text-xs">
        {lines.length === 0 ? <span>No details.</span> : null}
        {lines.map((line) => (
          <span key={line} className="break-words">
            {line}
          </span>
        ))}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

/** Copy only the same human-readable details admitted to the chat UI. */
function ToolTraceGroup({ parts }: { readonly parts: readonly ToolPart[] }) {
  const [feedback, setFeedback] = useState({ text: "", message: "" })
  const [copying, setCopying] = useState(false)
  const text = parts
    .map((part, index) => {
      const name = getToolName(part)
      const { description, lines } = toolDetails(part)
      return [
        `${index + 1}. ${toolLabels[name]?.label ?? name} (${name})`,
        `Status: ${part.state}${description ? ` · ${description}` : ""}`,
        ...lines,
      ].join("\n")
    })
    .join("\n\n")

  async function copy() {
    setCopying(true)
    setFeedback({ text, message: "" })
    try {
      await navigator.clipboard.writeText(text)
      setFeedback({ text, message: "Trace copied." })
    } catch {
      setFeedback({ text, message: "Could not copy trace. Try again." })
    } finally {
      setCopying(false)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={copying}
          onClick={copy}
        >
          <CopyIcon />
          Copy trace
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {feedback.text === text ? feedback.message : ""}
        </span>
      </div>
      <Trace>
        {parts.map((part) => (
          <ToolTrace key={part.toolCallId} part={part} />
        ))}
      </Trace>
    </div>
  )
}

function SelectionLabel({ chip }: { readonly chip: SelectionChip }) {
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
      <CrosshairIcon className="size-3" />
      Inspecting: {chip.label}
    </span>
  )
}

function UserMessage({ message }: { readonly message: ChatMessage }) {
  // The first text part is what the user typed. A selection's source
  // context follows it for the model only.
  const text = message.parts.find((part) => part.type === "text")
  const chip = message.metadata?.selection
  return (
    <Message align="end">
      <MessageContent>
        {chip ? <SelectionLabel chip={chip} /> : null}
        <Bubble align="end" variant="secondary">
          <BubbleContent className="whitespace-pre-wrap">
            {text?.text ?? ""}
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  )
}

function AssistantMessage({ message }: { readonly message: ChatMessage }) {
  const blocks: ReactNode[] = []
  let tools: ToolPart[] = []
  function flush() {
    if (tools.length > 0) {
      const group = tools
      blocks.push(
        <ToolTraceGroup key={`trace-${group[0]!.toolCallId}`} parts={group} />
      )
      tools = []
    }
  }
  message.parts.forEach((part, index) => {
    if (isToolUIPart(part)) {
      tools.push(part)
      return
    }
    flush()
    if (part.type === "text" && part.text.trim() !== "") {
      blocks.push(
        <Bubble key={`text-${index}`} variant="ghost">
          <BubbleContent className="whitespace-pre-wrap">
            {part.text}
          </BubbleContent>
        </Bubble>
      )
    }
  })
  flush()
  return (
    <Message align="start">
      <MessageContent>{blocks}</MessageContent>
    </Message>
  )
}

function Conversation({
  messages,
  busy,
  onSuggest,
}: {
  readonly messages: readonly ChatMessage[]
  readonly busy: boolean
  readonly onSuggest: (text: string) => void
}) {
  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller className="flex-1">
        <MessageScrollerViewport aria-label="Conversation">
          <MessageScrollerContent className="gap-4 p-3">
            {messages.length === 0 ? (
              <div className="flex flex-col gap-3 pt-2">
                <p className="text-sm text-muted-foreground">
                  Ask for a different review page. The model writes a ts0 view;
                  it streams into the PR as it is written.
                </p>
                <div className="flex flex-col gap-1.5">
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => onSuggest(suggestion)}
                      className="rounded-lg border bg-card px-3 py-2.5 text-left text-xs leading-relaxed text-foreground/85 transition-colors hover:border-primary/50 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {messages.map((message) => (
              <MessageScrollerItem key={message.id} messageId={message.id}>
                {message.role === "user" ? (
                  <UserMessage message={message} />
                ) : (
                  <AssistantMessage message={message} />
                )}
              </MessageScrollerItem>
            ))}
            {busy && messages.at(-1)?.role === "user" ? (
              <TraceLine status="running">
                <TraceTitle>Thinking…</TraceTitle>
              </TraceLine>
            ) : null}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}

/** The host side panel: chat that reshapes the PR, and the runtime tab. */
function FloatingChatPanel({
  host,
  snapshot,
  open,
  onClose,
  inspectMode,
  onInspectModeChange,
}: FloatingChatPanelProps) {
  const { store, friction } = host
  const ai = useSyncExternalStore(
    host.ai.subscribe,
    host.ai.getSnapshot,
    host.ai.getSnapshot
  )
  const frictionEvents = useSyncExternalStore(
    friction.subscribe,
    friction.getEvents,
    friction.getEvents
  )
  const [tab, setTab] = useState<PanelTab>("chat")
  const [input, setInput] = useState("")
  const [llmTurnMs, setLlmTurnMs] = useState<number | null>(null)
  const [viewTools] = useState(() =>
    createPrViewTools({ document: store.document })
  )
  // Tool calls the browser has taken over; their preview must not restart.
  const settled = useRef(new Set<string>())
  const streamed = useRef("")
  const turnEpoch = useRef(-1)
  const turn = useRef({ startedAt: 0, prompt: "", rejected: 0 })

  const {
    messages,
    sendMessage,
    addToolOutput,
    setMessages,
    status,
    stop,
    error,
  } = useChat<ChatMessage>({
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    async onToolCall({ toolCall }) {
      if (
        toolCall.dynamic ||
        turnEpoch.current !== store.getSnapshot().viewEpoch
      ) {
        return
      }
      const { toolName, toolCallId, input: toolInput } = toolCall
      settled.current.add(toolCallId)
      const revision = store.getSnapshot().revision
      const epoch = store.getSnapshot().viewEpoch
      if (toolName === "write_view") {
        const source = record(toolInput)?.source
        if (typeof source === "string") {
          const preview = store.endStream(source)
          if (preview) {
            await preview
          }
        }
      }
      const result =
        revision === store.getSnapshot().revision
          ? await viewTools.execute(toolName, toolInput, store.document)
          : {
              ok: false,
              error: {
                code: "STALE_VIEW",
                message: "The view changed. Read the current source and retry.",
              },
            }
      if (
        toolName === "write_view" &&
        epoch === store.getSnapshot().viewEpoch
      ) {
        streamed.current = ""
        store.clearStream()
      }
      const failure = failureOf(result)
      if (failure) {
        turn.current.rejected = turn.current.rejected + 1
        friction.record({
          kind: "tool_rejected",
          toolName,
          errorCode: failure.code,
          message: failure.message,
          line: failure.line ?? null,
          column: failure.column ?? null,
          attempt: turn.current.rejected,
          prompt: turn.current.prompt,
        })
      }
      void addToolOutput({ tool: toolName, toolCallId, output: result })
    },
  })
  const busy = status === "submitted" || status === "streaming"

  // Stream a growing write_view source into the live preview.
  useEffect(() => {
    if (turnEpoch.current !== store.getSnapshot().viewEpoch) {
      return
    }
    const last = messages.at(-1)
    if (last?.role !== "assistant") {
      return
    }
    for (const part of last.parts) {
      if (
        isToolUIPart(part) &&
        part.state === "input-streaming" &&
        getToolName(part) === "write_view" &&
        !settled.current.has(part.toolCallId)
      ) {
        const source = record(part.input)?.source
        if (
          typeof source === "string" &&
          source !== "" &&
          source !== streamed.current
        ) {
          streamed.current = source
          store.streamSource(source)
        }
      }
    }
  }, [messages, store])

  // A turn ends when the chat is idle again; drop any unfinished preview.
  useEffect(() => {
    if (status !== "ready" && status !== "error") {
      return
    }
    streamed.current = ""
    if (store.getSnapshot().stream !== undefined) {
      store.clearStream()
    }
    if (turn.current.startedAt > 0) {
      setLlmTurnMs(performance.now() - turn.current.startedAt)
    }
  }, [status, store])

  function send(text: string) {
    const trimmed = text.trim()
    if (trimmed === "" || busy) {
      return
    }
    turnEpoch.current = store.getSnapshot().viewEpoch
    const selection = store.getSnapshot().selection
    turn.current = {
      startedAt: performance.now(),
      prompt: trimmed,
      rejected: 0,
    }
    setLlmTurnMs(null)
    void sendMessage({
      parts: [
        { type: "text", text: trimmed },
        ...(selection
          ? [{ type: "text" as const, text: selection.context }]
          : []),
      ],
      ...(selection && { metadata: { selection: selection.chip } }),
    })
    store.clearSelection()
    onInspectModeChange(false)
    setInput("")
  }

  function halt() {
    void stop()
    store.clearStream()
  }

  function reset() {
    if (busy) {
      halt()
    }
    turnEpoch.current = -1
    store.resetView()
    store.clearSelection()
    setMessages([])
    setLlmTurnMs(null)
    settled.current.clear()
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      send(input)
    }
  }

  const selection = snapshot.selection
  const { boundary } = ai
  const frictionCount = frictionEvents.filter(
    (event) => event.kind !== "self_assessment"
  ).length

  return (
    <aside
      hidden={!open}
      aria-label="ts0 host panel"
      className="ts0-host-surface fixed inset-y-0 right-0 z-40 flex h-dvh w-full max-w-[420px] shrink-0 flex-col border-l md:sticky md:top-0 md:w-[420px]"
    >
      <header className="flex shrink-0 items-center gap-1 border-b px-3 py-2">
        <Ts0Logo size={20} />
        <Badge variant="outline" className="font-mono text-[11px]">
          ts0 Host
        </Badge>
        <div className="flex items-center gap-0.5 shrink-0 rounded-full border bg-card py-0.5 pr-0.5 pl-2 font-mono text-[11px] tabular-nums">
          <span title={`${boundary.cacheSize} cached summaries`}>
            {boundary.creditsRemaining} / {boundary.initialCredits} cr
          </span>
          <Button
            size="icon-xs"
            variant="ghost"
            className="size-7 rounded-full"
            aria-label="Reset credits and summary cache"
            title="Reset credits and summary cache"
            onClick={() => host.ai.reset()}
          >
            <RotateCcwIcon />
          </Button>
        </div>
        <div className="ml-auto flex shrink-0 items-center">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Undo view change"
            disabled={!snapshot.canUndo}
            onClick={() => store.undo()}
          >
            <Undo2Icon />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Redo view change"
            disabled={!snapshot.canRedo}
            onClick={() => store.redo()}
          >
            <Redo2Icon />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Close host panel"
            onClick={onClose}
          >
            <XIcon />
          </Button>
        </div>
      </header>

      <Tabs
        value={tab}
        onValueChange={(next) => {
          if (next === "chat" || next === "runtime") {
            setTab(next)
          }
        }}
        className="min-h-0 flex-1 gap-0"
      >
        <div className="border-b px-3 py-2">
          <TabsList aria-label="Host panel" className="h-9 w-full">
            <TabsTrigger value="chat">Chat</TabsTrigger>
            <TabsTrigger value="runtime">
              Runtime
              {frictionCount > 0 ? (
                <Badge variant="destructive" className="h-4 px-1.5 font-mono">
                  {frictionCount}
                </Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="chat" className="flex min-h-0 flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-3">
            <ViewPicker
              store={store}
              snapshot={snapshot}
              onSelect={() => {
                turnEpoch.current = -1
                halt()
              }}
            />
            <ResetViewDialog onReset={reset} />
          </div>

          <Conversation messages={messages} busy={busy} onSuggest={send} />

          <div className="flex shrink-0 flex-col gap-2 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{chatErrorText(error)}</AlertDescription>
              </Alert>
            ) : null}
            <InputGroup>
              {selection ? (
                <InputGroupAddon align="block-start">
                  <Attachment size="xs" className="min-w-0">
                    <AttachmentContent>
                      <nav
                        aria-label="Selected element"
                        className="flex flex-wrap items-center gap-1 font-mono text-[11px]"
                      >
                        {selection.layers.map((layer, index) => (
                          <span
                            key={index}
                            className="inline-flex items-center gap-1"
                          >
                            {index > 0 ? (
                              <span aria-hidden="true">&gt;</span>
                            ) : null}
                            <button
                              type="button"
                              aria-pressed={selection.active === index}
                              title={`Line ${layer.position.line}, column ${layer.position.column}`}
                              className="rounded px-1 py-0.5 aria-pressed:bg-primary/15 aria-pressed:font-bold aria-pressed:text-primary focus-visible:outline-2"
                              onClick={() => store.selectLayer(index)}
                            >
                              {layer.name}
                            </button>
                          </span>
                        ))}
                      </nav>
                    </AttachmentContent>
                    <AttachmentActions>
                      <AttachmentAction
                        aria-label="Remove selection"
                        onClick={() => store.clearSelection()}
                      >
                        <XIcon />
                      </AttachmentAction>
                    </AttachmentActions>
                  </Attachment>
                </InputGroupAddon>
              ) : null}
              <InputGroupTextarea
                aria-label="Describe a change to the PR view"
                value={input}
                placeholder={
                  selection
                    ? "Describe the change to this element…"
                    : "Reshape this pull request page…"
                }
                rows={2}
                className="max-h-40 min-h-12"
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={onKeyDown}
              />
              <InputGroupAddon align="block-end">
                <InputGroupButton
                  size="xs"
                  variant={inspectMode ? "secondary" : "ghost"}
                  aria-pressed={inspectMode}
                  title="Click an element on the PR page to inspect it"
                  onClick={() => onInspectModeChange(!inspectMode)}
                >
                  <CrosshairIcon />
                  {inspectMode ? "Pick an element" : "Inspect"}
                </InputGroupButton>
                {busy ? (
                  <InputGroupButton
                    size="icon-xs"
                    variant="secondary"
                    className="ml-auto"
                    aria-label="Stop"
                    onClick={halt}
                  >
                    <SquareIcon />
                  </InputGroupButton>
                ) : (
                  <InputGroupButton
                    size="icon-xs"
                    variant="default"
                    className="ml-auto"
                    aria-label="Send"
                    disabled={input.trim() === ""}
                    onClick={() => send(input)}
                  >
                    <ArrowUpIcon />
                  </InputGroupButton>
                )}
              </InputGroupAddon>
            </InputGroup>
          </div>
        </TabsContent>

        <TabsContent
          value="runtime"
          className="min-h-0 overflow-y-auto overscroll-contain"
        >
          <RuntimePanel host={host} snapshot={snapshot} llmTurnMs={llmTurnMs} />
        </TabsContent>
      </Tabs>
    </aside>
  )
}

export { AssistantMessage, FloatingChatPanel }
export type { FloatingChatPanelProps }
