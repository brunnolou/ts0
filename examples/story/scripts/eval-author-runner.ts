import { mkdir, readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual, parseArgs, parseEnv } from "node:util"
import { createOpenAI } from "@ai-sdk/openai"
import {
  asSchema,
  getToolName,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithToolCalls,
  readUIMessageStream,
} from "ai"
import type { LanguageModel, UIMessage } from "ai"
import {
  defaultModel,
  storyAuthor,
  streamStory,
} from "../server/story-model.ts"
import type { StoryAuthor } from "../server/story-model.ts"
import {
  selectionLabel,
  storySelection,
  userParts,
} from "../src/chat-selection.ts"
import { createStory, seedSource, sourceAt } from "../src/story.ts"
import type {
  Story,
  StoryFiles,
  StorySnapshot,
  StoryTree,
} from "../src/story.ts"
import { entryName, inspectElement } from "../src/story-elements.ts"
import { declarationAtLine, listDeclarations, sourceLines } from "@ts0/ai/react"
import { executeTool } from "../src/story-tools.ts"

type Node = Exclude<StoryTree, string | null>
type PickElement = (snapshot: StorySnapshot) => Node | undefined
type Check = { name: string; passed: boolean; detail: string }
type Scenario = {
  id: string
  description: string
  prompt: string
  select?: PickElement
  setup?: () => Promise<Story>
  grade: (
    before: StorySnapshot,
    after: StorySnapshot
  ) => Check[] | Promise<Check[]>
  efficiency?: (metrics: Metrics) => Check[]
}
type ReadSummary = {
  module: string
  outline?: true
  startLine?: number
  endLine?: number
  totalLines: number
  linesRead: number
  fullRead: boolean
  bytes: number
  declarations: number
  budget: { fuelUsed: number; peakMemory: number }
}
type ToolTrace = {
  toolCallId: string
  toolName: string
  input: unknown
  output: unknown
  outputSummary: unknown
  ok: boolean
  errorCode: string | null
  errorMessage: string | null
  errorLine: number | null
  errorColumn: number | null
  durationMs: number | null
  providerExecuted: boolean
}
type Step = {
  step: number
  durationMs: number
  finishReason: string
  usage: {
    inputTokens: number | null
    outputTokens: number | null
    reasoningTokens: number | null
    cachedInputTokens: number | null
  }
  text: string
  reasoning: string
  toolCalls: ToolTrace[]
}
type Metrics = ReturnType<typeof summarizeSteps>
type ScenarioTrace = {
  run: number
  id: string
  description: string
  prompt: string
  selectionSummary: string | null
  selectionContext: string | null
  stoppedBy: "max-steps" | "assistant"
  steps: Step[]
  metrics: Metrics
  checks: { taskPassed: boolean; efficiencyPassed: boolean; details: Check[] }
  diff: ReturnType<typeof sourceDiff>
}
type AuthorEvalReport = Awaited<ReturnType<typeof runAuthorEval>>
// `direct` offers the direct story tools. `script` adds run_view_script, which
// runs without a preview because Node has no DOM.
type Toolset = "direct" | "script"

const maxDefaultSteps = 8
const toolsets: readonly Toolset[] = ["direct", "script"]
const firstHeadline = "When the city can’t cool down"
const newHeadline = "After sunset in the city"
const inlineHeadline = "Heat after dark"
const eyebrow = "Data desk · December 2026"
const newCanalTitle = "Nighttime heat by zone"
const canalTitle = "Average hot nights per district"
const canalCaption = "Mean hot nights per district, 2013 to 2024."
const tableCaption = "District heat readings"
const closingTitle = "A different map after dark"
const sharedModule = "lib:figure"
const sharedNote = "Shared note"
const moduleEntry = `import { Figure } from "lib:figure"
export const View = () => (
  <article>
    <Figure title="First" />
    <Figure title="Second" />
  </article>
)
`
const moduleFigure = `export function Figure({ title }) {
  return (
    <figure>
      <h2>{title}</h2>
      <figcaption className="text-xs">Caption</figcaption>
    </figure>
  )
}
`

function nodes(tree: StoryTree): Node[] {
  return tree && typeof tree === "object"
    ? [tree, ...tree.children.flatMap(nodes)]
    : []
}

function textOf(tree: StoryTree | undefined): string {
  return typeof tree === "string"
    ? tree
    : (tree?.children.map(textOf).join("").trim() ?? "")
}

function heading(snapshot: StorySnapshot, tag: string, text?: string) {
  return nodes(snapshot.tree).find(
    (node) => node.type === tag && (text === undefined || textOf(node) === text)
  )
}

function figure(snapshot: StorySnapshot, title: string) {
  return nodes(snapshot.tree).find(
    (node) =>
      node.type === "figure" &&
      node.children.some(
        (child) =>
          typeof child === "object" &&
          (child.type === "h3" || child.type === "h2") &&
          textOf(child) === title
      )
  )
}

function figcaption(snapshot: StorySnapshot, title: string) {
  return figure(snapshot, title)?.children.find(
    (child): child is Node =>
      typeof child === "object" && child.type === "figcaption"
  )
}

function declarationSource(snapshot: StorySnapshot, name: string) {
  const declaration = listDeclarations(snapshot.source).find(
    (item) => item.name === name
  )
  return declaration
    ? sourceLines(snapshot.source)
        .slice(declaration.startLine - 1, declaration.endLine)
        .join("\n")
    : ""
}

function masthead(snapshot: StorySnapshot) {
  const declarations = listDeclarations(snapshot.source)
  return nodes(snapshot.tree).filter((node) => {
    const origin = snapshot.sourceOf(node)
    return origin && declarationAtLine(declarations, origin.line) === "Masthead"
  })
}

function table(snapshot: StorySnapshot) {
  return nodes(snapshot.tree).find((node) => node.type === "DataTable")
}

function check(name: string, passed: boolean, detail: string): Check {
  return { name, passed, detail }
}

function toolCount(tool: string, count: number, minimum = false) {
  return check(
    tool,
    minimum ? count >= 1 : count === 0,
    `Expected ${minimum ? "at least one call" : "zero calls"}. Observed ${count}.`
  )
}

function selectedEdit(metrics: Metrics) {
  return [
    toolCount("edit_element", metrics.editElementCalls, true),
    toolCount("write_story", metrics.writeStoryCalls),
  ]
}

const scenarios: Scenario[] = [
  {
    id: "selected-set-text",
    description: "Edit a selected literal headline.",
    prompt: "Change this headline to 'After sunset in the city'.",
    select: (snapshot) => heading(snapshot, "h1", firstHeadline),
    grade(before, after) {
      const current = heading(after, "h1", newHeadline)
      return [
        check("Headline text", !!current, `The h1 renders “${newHeadline}”.`),
        check(
          "Headline className",
          !!current &&
            current.props.className === heading(before, "h1")?.props.className,
          "The h1 keeps its original className."
        ),
      ]
    },
  },
  {
    id: "selected-usage-prop",
    description: "Edit one figure usage from its rendered caption.",
    prompt:
      "Change only this chart's caption to 'Mean hot nights per district, 2013 to 2024.'",
    select: (snapshot) => figcaption(snapshot, canalTitle),
    grade(before, after) {
      const otherCaptions = (snapshot: StorySnapshot) => {
        const selected = figcaption(snapshot, canalTitle)
        return nodes(snapshot.tree).filter(
          (node) => node.type === "figcaption" && node !== selected
        )
      }
      const current = figcaption(after, canalTitle)
      const origin = current && after.sourceOf(current)
      const usage =
        origin &&
        inspectElement(after, origin)?.targets.find(
          (target) => target.usage && target.element.name === "Figure"
        )
      return [
        check(
          "CanalTrend caption",
          !!usage &&
            declarationAtLine(
              listDeclarations(after.source),
              usage.position.line
            ) === "CanalTrend" &&
            usage.literalProps.some(
              ({ key, value }) => key === "caption" && value === canalCaption
            ) &&
            current?.children[0] === canalCaption,
          `The selected Figure usage passes and renders “${canalCaption}”.`
        ),
        check(
          "Other captions",
          isDeepStrictEqual(otherCaptions(before), otherCaptions(after)),
          "All other rendered figure captions are unchanged."
        ),
        check(
          "Figure caption binding",
          /<figcaption\b[^>]*>\s*\{\s*caption\s*\}/.test(
            declarationSource(after, "Figure")
          ),
          "Figure still renders its caption prop."
        ),
      ]
    },
  },
  {
    id: "selected-shared-definition",
    description: "Style every caption by editing the shared definition.",
    prompt: "Make every figure caption italic across the whole report.",
    select: (snapshot) => figcaption(snapshot, canalTitle),
    grade(before, after) {
      const captions = nodes(after.tree).filter(
        (node) => node.type === "figcaption"
      )
      const originalCaptions = nodes(before.tree).filter(
        (node) => node.type === "figcaption"
      )
      return [
        check(
          "Shared italic captions",
          captions.length === originalCaptions.length &&
            captions.every(
              (node, index) =>
                String(node.props.className).split(/\s+/).includes("italic") &&
                textOf(node) === textOf(originalCaptions[index])
            ) &&
            after.css.includes("font-style:italic"),
          "All figure captions keep their text and render with admitted italic CSS."
        ),
        check(
          "CanalTrend usage",
          declarationSource(before, "CanalTrend") ===
            declarationSource(after, "CanalTrend"),
          "The CanalTrend declaration is unchanged."
        ),
      ]
    },
    efficiency: (metrics) => [
      toolCount("write_story", metrics.writeStoryCalls),
    ],
  },
  {
    id: "selected-after-inline-edit",
    description:
      "Edit a table caption after the user edits the headline inline.",
    prompt: "Change this table's caption to 'District heat readings'.",
    async setup() {
      const story = await createStory(seedSource)
      const snapshot = story.read()
      const origin = snapshot.sourceOf(heading(snapshot, "h1", firstHeadline)!)
      if (!origin) {
        throw new Error("Missing seed headline source position.")
      }
      const result = await story.editText({
        line: origin.line,
        column: origin.column,
        revision: snapshot.revision,
        before: firstHeadline,
        after: inlineHeadline,
      })
      if (!result?.ok || !story.stale()) {
        throw new Error("Inline edit fixture did not make the story stale.")
      }
      return story
    },
    select: table,
    grade(_before, after) {
      return [
        check(
          "Inline headline",
          !!heading(after, "h1", inlineHeadline),
          `The h1 keeps “${inlineHeadline}”.`
        ),
        check(
          "Table caption",
          table(after)?.props.label === tableCaption,
          `The DataTable caption label is “${tableCaption}”.`
        ),
      ]
    },
    efficiency(metrics) {
      return [
        toolCount("edit_element", metrics.editElementCalls, true),
        check(
          "Stale errors",
          metrics.staleErrors === 0,
          `Expected zero STALE_SOURCE errors. Observed ${metrics.staleErrors}.`
        ),
      ]
    },
  },
  {
    id: "selected-remove",
    description: "Remove the selected Masthead eyebrow.",
    prompt: "Remove this eyebrow line.",
    select: (snapshot) => heading(snapshot, "p", eyebrow),
    grade(before, after) {
      const remaining = masthead(after)
      const expected = masthead(before).filter(
        (node) => textOf(node) !== eyebrow
      )
      return [
        check(
          "Eyebrow removed",
          !heading(after, "p", eyebrow),
          `The Masthead no longer renders “${eyebrow}”.`
        ),
        check(
          "Masthead preserved",
          expected.length > 0 && isDeepStrictEqual(remaining, expected),
          "The remaining Masthead elements are unchanged."
        ),
      ]
    },
  },
  {
    id: "selected-rename",
    description: "Rename the Section heading selected in Closing.",
    prompt: "Change this heading tag from h2 to h3.",
    select: (snapshot) => heading(snapshot, "h2", closingTitle),
    grade(before, after) {
      const original = heading(before, "h2", closingTitle)!
      const current = heading(after, "h3", closingTitle)
      return [
        check(
          "Heading tag",
          !!current && !heading(after, "h2", closingTitle),
          "The Closing heading is now an h3."
        ),
        check(
          "Heading props and children",
          !!current &&
            isDeepStrictEqual(current.props, original.props) &&
            isDeepStrictEqual(current.children, original.children),
          "The renamed heading preserves its props and children."
        ),
      ]
    },
  },
  {
    id: "unselected-declaration-read",
    description: "Find and update a default using a scoped source read.",
    prompt:
      "Change the default year in initialState from 2024 to 2022, and keep all other defaults.",
    async grade(before, after) {
      // Assistant edits preserve compatible live state. Reopen to read the defaults.
      const fresh = await createStory(
        after.source,
        undefined,
        undefined,
        after.moduleSources
      )
      const { year, ...defaults } = fresh.read().state
      const { year: _originalYear, ...originalDefaults } = before.state
      return [
        check(
          "Default year",
          year === "2022",
          `Expected initialState().year to be "2022". Observed ${JSON.stringify(year) ?? "missing"}.`
        ),
        check(
          "Other defaults",
          isDeepStrictEqual(defaults, originalDefaults),
          "All other initialState keys and values are unchanged."
        ),
      ]
    },
    efficiency(metrics) {
      return [
        toolCount("write_story", metrics.writeStoryCalls),
        check(
          "Scoped source read",
          metrics.scopedReads >= 1 &&
            metrics.fullReads === 0 &&
            metrics.linesRead < 150,
          `Expected at least one scoped read, zero full reads, and fewer than 150 lines. Observed ${metrics.scopedReads} scoped, ${metrics.fullReads} full, ${metrics.linesRead} lines.`
        ),
      ]
    },
  },
  {
    id: "shared-module-edit",
    description: "Edit the related figcaption definition in lib:figure.",
    prompt:
      "Update the shared Figure component in lib:figure so its figcaption says 'Shared note'.",
    setup: () =>
      createStory(moduleEntry, undefined, undefined, {
        [sharedModule]: moduleFigure,
      }),
    select: (snapshot) => figcaption(snapshot, "First"),
    grade(before, after) {
      return [
        check(
          "Shared module caption",
          after.moduleSources[sharedModule] !==
            before.moduleSources[sharedModule] &&
            ["First", "Second"].every(
              (title) => textOf(figcaption(after, title)) === sharedNote
            ),
          `Both figures render “${sharedNote}” from the edited shared module.`
        ),
        check(
          "Entry source",
          after.source === before.source,
          `${entryName} is unchanged.`
        ),
      ]
    },
  },
  {
    id: "selected-multi-edit",
    description:
      "Edit both the selected Figure usage and the shared figcaption definition in one turn.",
    prompt:
      "Change only this chart's title to 'Nighttime heat by zone' and make every figure caption italic across the report.",
    select: (snapshot) => figcaption(snapshot, canalTitle),
    grade(before, after) {
      const captions = nodes(after.tree).filter(
        (node) => node.type === "figcaption"
      )
      const originalCaptions = nodes(before.tree).filter(
        (node) => node.type === "figcaption"
      )
      const titled = figure(after, newCanalTitle)
      const oldTitled = figure(after, canalTitle)
      return [
        check(
          "CanalTrend title",
          titled !== undefined && oldTitled === undefined,
          `The selected Figure is now titled “${newCanalTitle}”.`
        ),
        check(
          "Shared italic captions",
          captions.length === originalCaptions.length &&
            captions.every(
              (node, index) =>
                String(node.props.className).split(/\s+/).includes("italic") &&
                textOf(node) === textOf(originalCaptions[index])
            ) &&
            after.css.includes("font-style:italic"),
          "All figure captions keep their text and render with admitted italic CSS."
        ),
      ]
    },
    efficiency(metrics) {
      return [
        check(
          "edit_element",
          metrics.editElementCalls === 2,
          `Expected two calls. Observed ${metrics.editElementCalls}.`
        ),
        toolCount("edit_story", metrics.editStoryCalls),
        toolCount("write_story", metrics.writeStoryCalls),
      ]
    },
  },
]

function selectionFor(scenario: Scenario, story: Story) {
  if (!scenario.select) {
    return
  }
  const snapshot = story.read()
  const node = scenario.select(snapshot)
  const origin = node && snapshot.sourceOf(node)
  const inspection = origin && inspectElement(snapshot, origin)
  if (!inspection) {
    throw new Error(`Missing rendered selection for ${scenario.id}.`)
  }
  const active = inspection.targets[inspection.active]
  const related = active.usage
    ? inspection.targets.at(-1)
    : inspection.targets.find((target) => target.usage)
  const selection = storySelection(snapshot, active, snapshot.revision, related)
  story.markSelectionSeen(selection.revision)
  return selection
}

function readSummary(input: unknown, output: unknown): ReadSummary {
  const scope = input as { module?: string; full?: boolean }
  const {
    outline,
    content,
    startLine,
    endLine,
    totalLines,
    modules,
    declarations,
    budget,
  } = output as {
    outline?: true
    content?: string
    startLine?: number
    endLine?: number
    totalLines: number
    modules?: Record<string, string>
    declarations: string[]
    budget: ReadSummary["budget"]
  }
  const moduleContents = Object.values(modules ?? {})
  return {
    ...(outline && { outline }),
    module: scope.module ?? entryName,
    startLine,
    endLine,
    totalLines,
    linesRead:
      (startLine === undefined || endLine === undefined
        ? 0
        : endLine - startLine + 1) +
      moduleContents.reduce(
        (sum, source) => sum + sourceLines(source).length,
        0
      ),
    fullRead:
      scope.full === true ||
      (scope.module !== undefined &&
        startLine === 1 &&
        endLine === totalLines &&
        !("declaration" in scope || "offset" in scope || "limit" in scope)),
    bytes:
      Buffer.byteLength(content ?? "") +
      moduleContents.reduce(
        (sum, source) => sum + Buffer.byteLength(source),
        0
      ),
    declarations: declarations.length,
    budget: { fuelUsed: budget.fuelUsed, peakMemory: budget.peakMemory },
  }
}

function summarizeOutput(tool: string, input: unknown, output: unknown) {
  if (output && typeof output === "object" && "error" in output) {
    const error = output.error as
      | {
          code?: string
          message?: string
          line?: number | null
          column?: number | null
        }
      | string
    const location = input as { line?: number; column?: number } | null
    return {
      output,
      ok: false,
      errorCode: typeof error === "string" ? null : (error.code ?? null),
      errorMessage: typeof error === "string" ? error : (error.message ?? null),
      errorLine:
        (typeof error === "string" ? null : error.line) ??
        location?.line ??
        null,
      errorColumn:
        (typeof error === "string" ? null : error.column) ??
        location?.column ??
        null,
      outputSummary: null,
    }
  }
  return {
    output: output ?? null,
    ok: true,
    errorCode: null,
    errorMessage: null,
    errorLine: null,
    errorColumn: null,
    outputSummary:
      tool === "read_story"
        ? readSummary(input, output)
        : tool === "edit_element" ||
            tool === "edit_story" ||
            tool === "write_story" ||
            tool === "run_view_script"
          ? output
          : { bytes: Buffer.byteLength(JSON.stringify(output) ?? "") },
  }
}

async function runStep(
  model: LanguageModel,
  story: Story,
  messages: UIMessage[],
  author: StoryAuthor,
  step: number
): Promise<Step> {
  const started = performance.now()
  const stream = await streamStory(model, messages, author, undefined, {
    onError: () => {},
  })
  let assistant: UIMessage = {
    id: `assistant-${step}`,
    role: "assistant",
    parts: [],
  }
  for await (const message of readUIMessageStream({
    stream: stream.toUIMessageStream({
      generateMessageId: () => assistant.id,
      sendReasoning: true,
      sendSources: true,
      onError: (error) =>
        error instanceof Error ? error.message : String(error),
      redactToolErrors: false,
    }),
    terminateOnError: true,
  })) {
    assistant = message
  }
  const { finishReason, usage } = await stream.finalStep
  const durationMs = Math.round(performance.now() - started)
  const toolCalls: ToolTrace[] = []
  for (const [index, part] of assistant.parts.entries()) {
    if (!isToolUIPart(part)) {
      continue
    }
    const toolName = getToolName(part)
    const trace = {
      toolCallId: part.toolCallId,
      toolName,
      input: part.input ?? null,
      providerExecuted: part.providerExecuted ?? false,
    }
    if (!part.providerExecuted && part.state === "input-available") {
      const toolStarted = performance.now()
      const output = await executeTool(
        story,
        toolName,
        part.input,
        assistant.id
      )
      toolCalls.push({
        ...trace,
        ...summarizeOutput(toolName, part.input, output),
        durationMs: Math.round(performance.now() - toolStarted),
      })
      assistant.parts[index] = { ...part, state: "output-available", output }
    } else if (part.state === "output-available") {
      toolCalls.push({
        ...trace,
        ...summarizeOutput(toolName, part.input, part.output),
        durationMs: null,
      })
    } else if (part.state === "output-error") {
      toolCalls.push({
        ...trace,
        input:
          part.input ?? ("rawInput" in part ? part.rawInput : null) ?? null,
        ...summarizeOutput(toolName, part.input, { error: part.errorText }),
        errorCode: part.providerExecuted ? null : "INVALID_TOOL_INPUT",
        errorMessage: part.errorText,
        durationMs: null,
      })
    }
  }
  messages.push(assistant)
  return {
    step,
    durationMs,
    finishReason,
    usage: {
      inputTokens: usage.inputTokens ?? null,
      outputTokens: usage.outputTokens ?? null,
      reasoningTokens: usage.outputTokenDetails.reasoningTokens ?? null,
      cachedInputTokens: usage.inputTokenDetails.cacheReadTokens ?? null,
    },
    text: assistant.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n"),
    reasoning: assistant.parts
      .flatMap((part) => (part.type === "reasoning" ? [part.text] : []))
      .join("\n"),
    toolCalls,
  }
}

function summarizeSteps(steps: Step[], durationMs: number) {
  const calls = steps.flatMap((step) => step.toolCalls)
  const count = (name: string) =>
    calls.filter(({ toolName }) => toolName === name).length
  const readStoryCalls = count("read_story")
  const reads = calls
    .filter((call) => call.toolName === "read_story" && call.ok)
    .map((call) => call.outputSummary as ReadSummary)
  const fullReads = reads.filter((read) => read.fullRead).length
  const editElementCalls = count("edit_element")
  const editStoryCalls = count("edit_story")
  const writeStoryCalls = count("write_story")
  const viewScriptCalls = count("run_view_script")
  const rejected = calls.filter((call) => !call.ok)
  return {
    totalSteps: steps.length,
    totalToolCalls: calls.length,
    readStoryCalls,
    fullReads,
    scopedReads: reads.filter((read) => !read.outline && !read.fullRead).length,
    linesRead: reads.reduce((sum, read) => sum + read.linesRead, 0),
    editElementCalls,
    editStoryCalls,
    writeStoryCalls,
    viewScriptCalls,
    otherToolCalls:
      calls.length -
      readStoryCalls -
      editElementCalls -
      editStoryCalls -
      writeStoryCalls -
      viewScriptCalls,
    rejectedCalls: rejected.length,
    staleErrors: rejected.filter((call) => call.errorCode === "STALE_SOURCE")
      .length,
    inputTokens: steps.reduce(
      (sum, step) => sum + (step.usage.inputTokens ?? 0),
      0
    ),
    outputTokens: steps.reduce(
      (sum, step) => sum + (step.usage.outputTokens ?? 0),
      0
    ),
    reasoningTokens: steps.reduce(
      (sum, step) => sum + (step.usage.reasoningTokens ?? 0),
      0
    ),
    durationMs,
  }
}

function changedLines(before: string, after: string) {
  const oldLines = before ? sourceLines(before) : []
  const newLines = after ? sourceLines(after) : []
  let first = 0
  while (first < oldLines.length && oldLines[first] === newLines[first]) {
    first++
  }
  while (
    oldLines.length > first &&
    newLines.length > first &&
    oldLines.at(-1) === newLines.at(-1)
  ) {
    oldLines.pop()
    newLines.pop()
  }
  const oldCount = oldLines.length - first
  const newCount = newLines.length - first
  // Align unchanged lines between separate edits. Bound work for large rewrites.
  const width = newCount + 1
  const cells = (oldCount + 1) * width
  const lengths = cells <= 1_000_000 ? new Uint32Array(cells) : undefined
  if (lengths) {
    for (let old = oldCount - 1; old >= 0; old--) {
      for (let next = newCount - 1; next >= 0; next--) {
        lengths[old * width + next] =
          oldLines[first + old] === newLines[first + next]
            ? 1 + lengths[(old + 1) * width + next + 1]
            : Math.max(
                lengths[(old + 1) * width + next],
                lengths[old * width + next + 1]
              )
      }
    }
  }

  const lines: string[] = []
  let omitted = 0
  function add(line: string) {
    if (lines.length < 80) {
      lines.push(line.length > 500 ? line.slice(0, 500) + "…" : line)
    } else {
      omitted++
    }
  }
  let old = 0
  let next = 0
  while (old < oldCount || next < newCount) {
    if (
      old < oldCount &&
      next < newCount &&
      oldLines[first + old] === newLines[first + next]
    ) {
      old++
      next++
    } else if (
      old < oldCount &&
      (next === newCount ||
        !lengths ||
        lengths[(old + 1) * width + next] >= lengths[old * width + next + 1])
    ) {
      add(`- ${first + old + 1} | ${oldLines[first + old]}`)
      old++
    } else {
      add(`+ ${first + next + 1} | ${newLines[first + next]}`)
      next++
    }
  }
  if (omitted) {
    lines.push(`… ${omitted} more changed lines`)
  }
  return lines.join("\n")
}

function sourceDiff(before: StoryFiles, after: StoryFiles) {
  const modules = new Set([
    ...Object.keys(before.moduleSources),
    ...Object.keys(after.moduleSources),
  ])
  return [undefined, ...modules].flatMap((module) => {
    const original = sourceAt(before, module) ?? ""
    const updated = sourceAt(after, module) ?? ""
    return original === updated
      ? []
      : [
          {
            file: module ?? entryName,
            changes: changedLines(original, updated),
          },
        ]
  })
}

function selectScenarios(tasks?: string[]) {
  const selected = tasks?.flatMap((task) =>
    task.split(",").map((id) => id.trim())
  )
  const unknown = selected?.filter(
    (id) => !scenarios.some((scenario) => scenario.id === id)
  )
  if (unknown?.length) {
    throw new Error(
      `Unknown author eval task: ${unknown.join(", ")}. See --help.`
    )
  }
  return selected
    ? scenarios.filter(({ id }) => selected.includes(id))
    : scenarios
}

async function runAuthorEval({
  model,
  tasks,
  maxSteps = maxDefaultSteps,
  runs = 1,
  toolset = "direct",
}: {
  model: LanguageModel
  tasks?: string[]
  maxSteps?: number
  runs?: number
  toolset?: Toolset
}) {
  if (!Number.isSafeInteger(maxSteps) || maxSteps < 1) {
    throw new Error("--max-steps must be a positive integer.")
  }
  if (!Number.isSafeInteger(runs) || runs < 1) {
    throw new Error("--runs must be a positive integer.")
  }
  const selected = selectScenarios(tasks)
  const timestamp = new Date().toISOString()
  const author = storyAuthor(
    toolset === "script" ? { hasPreview: false } : undefined
  )
  const system = author.instructions
  const toolSchemas = Object.fromEntries(
    await Promise.all(
      Object.entries(author.tools).map(async ([name, tool]) => [
        name,
        {
          description: tool.description,
          ...("id" in tool && { id: tool.id, args: tool.args }),
          inputSchema: await asSchema(tool.inputSchema).jsonSchema,
        },
      ])
    )
  )
  const results: ScenarioTrace[] = []
  for (let run = 1; run <= runs; run++) {
    for (const scenario of selected) {
      const story = await (scenario.setup?.() ?? createStory(seedSource))
      const selection = selectionFor(scenario, story)
      const before = story.read()
      const messages: UIMessage[] = [
        {
          id: "request",
          role: "user",
          parts: userParts(scenario.prompt, null, selection),
        },
      ]
      const started = performance.now()
      const steps: Step[] = []
      let wantsContinuation = false
      for (let step = 1; step <= maxSteps; step++) {
        steps.push(await runStep(model, story, messages, author, step))
        wantsContinuation = lastAssistantMessageIsCompleteWithToolCalls({
          messages,
        })
        if (!wantsContinuation) {
          break
        }
      }
      const metrics = summarizeSteps(
        steps,
        Math.round(performance.now() - started)
      )
      const after = story.read()
      const task = [
        check(
          "Story renders",
          after.tree !== null,
          "Story Studio compiled and rendered the final sources."
        ),
        ...(await scenario.grade(before, after)),
      ]
      const efficiency = [
        toolCount("rejectedCalls", metrics.rejectedCalls),
        ...(scenario.select
          ? [toolCount("read_story", metrics.readStoryCalls)]
          : []),
        ...(scenario.efficiency ?? selectedEdit)(metrics),
      ]
      results.push({
        run,
        id: scenario.id,
        description: scenario.description,
        prompt: scenario.prompt,
        selectionSummary: selection ? selectionLabel(selection) : null,
        selectionContext: selection?.context ?? null,
        stoppedBy: wantsContinuation ? "max-steps" : "assistant",
        steps,
        metrics,
        checks: {
          taskPassed: task.every(({ passed }) => passed),
          efficiencyPassed: efficiency.every(({ passed }) => passed),
          details: [...task, ...efficiency],
        },
        diff: sourceDiff(before, after),
      })
    }
  }
  const sum = (key: keyof Metrics) =>
    results.reduce((total, result) => total + result.metrics[key], 0)
  return {
    model: typeof model === "string" ? model : model.modelId,
    reasoningEffort:
      typeof model !== "string" && model.modelId === defaultModel
        ? "low"
        : null,
    timestamp,
    toolset,
    system,
    tools: toolSchemas,
    runs,
    maxSteps,
    totals: {
      scenarios: results.length,
      taskPassed: results.filter(({ checks }) => checks.taskPassed).length,
      efficiencyPassed: results.filter(({ checks }) => checks.efficiencyPassed)
        .length,
      totalToolCalls: sum("totalToolCalls"),
      readStoryCalls: sum("readStoryCalls"),
      viewScriptCalls: sum("viewScriptCalls"),
      inputTokens: sum("inputTokens"),
      outputTokens: sum("outputTokens"),
      reasoningTokens: sum("reasoningTokens"),
      durationMs: sum("durationMs"),
    },
    results,
  }
}

function formatTracesMarkdown(report: AuthorEvalReport) {
  const { totals } = report
  const badge = (passed: boolean) => (passed ? "PASS" : "FAIL")
  function rate(count: number) {
    const percent = totals.scenarios ? (100 * count) / totals.scenarios : 0
    return `${count}/${totals.scenarios} (${percent.toFixed(1)}%)`
  }
  function block(content: string, language = "") {
    const longest = Math.max(
      2,
      ...(content.match(/`+/g) ?? []).map((run) => run.length)
    )
    const fence = "`".repeat(longest + 1)
    return `${fence}${language}\n${content}\n${fence}`
  }
  const title = ({ id, run }: ScenarioTrace) =>
    report.runs === 1 ? id : `${id} run ${run}`
  const lines = [
    "# Story Studio author eval",
    "",
    `- Model **${report.model}**`,
    `- Reasoning effort **${report.reasoningEffort ?? "provider default"}**`,
    `- Timestamp **${report.timestamp}**`,
    `- Tools **${report.toolset}**`,
    `- Task pass rate **${rate(totals.taskPassed)}**`,
    `- Efficiency pass rate **${rate(totals.efficiencyPassed)}**`,
    `- Tool calls **${totals.totalToolCalls}** · read_story **${totals.readStoryCalls}** · run_view_script **${totals.viewScriptCalls}**`,
    `- Tokens **${totals.inputTokens + totals.outputTokens}** (${totals.inputTokens} input, ${totals.outputTokens} output, ${totals.reasoningTokens} reasoning within output)`,
    `- Total latency **${totals.durationMs} ms**`,
    "",
    "## Scenario summary",
    "",
    "| Scenario | Task | Efficiency | Steps | Tools | rejectedCalls | Reads (full / scoped) | Lines read | Tokens (in / out) | Latency |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...report.results.map((result) => {
      const { checks, metrics } = result
      const heading = title(result)
      return `| [${heading}](#${heading.replaceAll(" ", "-")}) | ${badge(checks.taskPassed)} | ${badge(checks.efficiencyPassed)} | ${metrics.totalSteps} | ${metrics.totalToolCalls} | ${metrics.rejectedCalls} | ${metrics.fullReads} / ${metrics.scopedReads} | ${metrics.linesRead} | ${metrics.inputTokens} / ${metrics.outputTokens} | ${metrics.durationMs} ms |`
    }),
  ]
  for (const result of report.results) {
    lines.push(
      "",
      `## ${title(result)}`,
      "",
      result.description,
      "",
      "**Prompt**",
      "",
      block(result.prompt),
      "",
      `**Selection** · ${result.selectionSummary ?? "None"}`
    )
    if (result.selectionContext) {
      lines.push("", block(result.selectionContext))
    }
    lines.push(
      "",
      "### Step timeline",
      "",
      result.stoppedBy === "max-steps"
        ? `Stopped at the ${report.maxSteps}-step cap with tool results awaiting a follow-up.`
        : "The assistant ended the turn."
    )
    for (const step of result.steps) {
      const { usage } = step
      lines.push(
        "",
        `#### Step ${step.step} · ${step.finishReason} · ${step.durationMs} ms`,
        "",
        `Tokens · ${usage.inputTokens ?? "—"} input · ${usage.cachedInputTokens ?? "—"} cached input · ${usage.outputTokens ?? "—"} output · ${usage.reasoningTokens ?? "—"} reasoning`
      )
      if (step.reasoning) {
        lines.push("", "**Streamed reasoning**", "", block(step.reasoning))
      }
      if (step.text) {
        lines.push("", "**Assistant reply**", "", block(step.text))
      }
      for (const call of step.toolCalls) {
        const elapsed =
          call.durationMs === null
            ? call.providerExecuted
              ? "provider-executed"
              : "SDK validation"
            : `${call.durationMs} ms`
        lines.push(
          "",
          `**${call.toolName}** · ${badge(call.ok)} · ${elapsed}`,
          "",
          "Arguments",
          "",
          block(JSON.stringify(call.input, null, 2), "json"),
          "",
          "Result",
          "",
          call.ok
            ? block(JSON.stringify(call.outputSummary ?? null, null, 2), "json")
            : block(
                [
                  call.errorCode,
                  call.errorLine === null
                    ? null
                    : `Line ${call.errorLine}${call.errorColumn === null ? "" : `, column ${call.errorColumn}`}`,
                  call.errorMessage ?? "Tool failed.",
                ]
                  .filter(Boolean)
                  .join("\n")
              )
        )
      }
    }
    lines.push("", "### Source diff")
    if (!result.diff.length) {
      lines.push("", "No source changes.")
    }
    for (const { file, changes } of result.diff) {
      lines.push("", `**${file}**`, "", block(changes, "diff"))
    }
    lines.push(
      "",
      "### Checks",
      "",
      `Task **${badge(result.checks.taskPassed)}** · Efficiency **${badge(result.checks.efficiencyPassed)}**`,
      "",
      ...result.checks.details.map(
        ({ name, passed, detail }) =>
          `- **${badge(passed)}** · ${name}. ${detail}`
      )
    )
  }
  return lines.join("\n") + "\n"
}

async function resolveApiKey(envFile?: string) {
  const env = process.env.OPENAI_API_KEY?.trim()
  if (env) {
    return env
  }
  const defaultEnv = fileURLToPath(new URL("../.env.local", import.meta.url))
  const file = await readFile(envFile ?? defaultEnv, "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (envFile !== undefined || error.code !== "ENOENT") {
        throw error
      }
      return ""
    }
  )
  return parseEnv(file).OPENAI_API_KEY?.trim()
}

function parseToolset(value: string): Toolset {
  const toolset = toolsets.find((name) => name === value)
  if (!toolset) {
    throw new Error(`--tools must be ${toolsets.join(" or ")}.`)
  }
  return toolset
}

async function runAuthorEvalCli(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      task: { type: "string", multiple: true },
      model: { type: "string", default: defaultModel },
      out: {
        type: "string",
        default: fileURLToPath(
          new URL("../output/author-eval", import.meta.url)
        ),
      },
      "env-file": { type: "string" },
      runs: { type: "string", default: "1" },
      "max-steps": { type: "string", default: String(maxDefaultSteps) },
      tools: { type: "string", default: "direct" },
      help: { type: "boolean", short: "h" },
    },
  })
  if (values.help) {
    console.log(
      [
        "Usage: pnpm --filter @ts0/example-story eval:author [options]",
        "",
        "  --task <id>       Filter by scenario ID (repeat or comma-separate)",
        `  --model <id>      OpenAI model (default ${defaultModel})`,
        "  --out <dir>       Output directory (default examples/story/output/author-eval)",
        "  --env-file <path> Load OPENAI_API_KEY when it is absent from the environment",
        `  --max-steps <n>   Maximum model steps per scenario (default ${maxDefaultSteps})`,
        "  --runs <n>        Repeat each selected scenario (default 1)",
        "  --tools <set>     direct, or script to add run_view_script without a preview (default direct)",
        "  --help            Show help and scenario IDs",
        "",
        ...scenarios.map(({ id }) => `  ${id}`),
      ].join("\n")
    )
    return
  }
  const maxSteps = Number(values["max-steps"])
  if (!Number.isSafeInteger(maxSteps) || maxSteps < 1) {
    throw new Error("--max-steps must be a positive integer.")
  }
  const runs = Number(values.runs)
  if (!Number.isSafeInteger(runs) || runs < 1) {
    throw new Error("--runs must be a positive integer.")
  }
  const toolset = parseToolset(values.tools)
  selectScenarios(values.task)
  const apiKey = await resolveApiKey(values["env-file"])
  if (!apiKey) {
    throw new Error(
      "Set OPENAI_API_KEY in the environment or examples/story/.env.local, or pass --env-file."
    )
  }
  const redact = (value: string) => value.replaceAll(apiKey, "[REDACTED]")
  try {
    const model = createOpenAI({ apiKey })(values.model)
    const report = await runAuthorEval({
      model,
      tasks: values.task,
      maxSteps,
      runs,
      toolset,
    })
    const dir = resolve(values.out)
    await mkdir(dir, { recursive: true })
    await Promise.all([
      writeFile(
        resolve(dir, "traces.json"),
        JSON.stringify(
          report,
          (_key, value: unknown) =>
            typeof value === "string" ? redact(value) : value,
          2
        ) + "\n"
      ),
      writeFile(
        resolve(dir, "traces.md"),
        redact(formatTracesMarkdown(report))
      ),
    ])
    console.log(redact(`Wrote traces.json and traces.md to ${dir}`))
  } catch (error) {
    throw new Error(
      redact(error instanceof Error ? error.message : String(error))
    )
  }
}

export { formatTracesMarkdown, runAuthorEval, runAuthorEvalCli }
export type { AuthorEvalReport }
