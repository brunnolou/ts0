import { mkdir, writeFile } from "node:fs/promises"
import { openai } from "@ai-sdk/openai"
import {
  applySourceEdits,
  formatSelectionContext,
  viewToolSchemas,
} from "@ts0/ai/react"
import type { Data } from "@ts0/core"
import { actionFor, formatRenderError } from "@ts0/react"
import type { ValidatedElementNode, ValidatedTreeNode } from "@ts0/react"
import { generateText, isStepCount, Output } from "ai"
import type { LanguageModel, LanguageModelUsage, ModelMessage } from "ai"
import type { SummaryRequestInput } from "@/components/github/summary-request"
import { mockPr } from "@/data/mock-pr"
import { collectTreeClasses } from "@/runtime/guest-tailwind"
import {
  buildSelfAssessmentPrompt,
  selfAssessmentSchema,
} from "@/runtime/friction"
import type { FrictionEvent } from "@/runtime/friction"
import { getPresetById } from "@/runtime/presets"
import { buildSystemPrompt, createPrViewTools } from "@/runtime/prompt"
import { READS_MODULE_NAME, readsModuleSource } from "@/runtime/reads-module"
import { summaryKey } from "@/runtime/summary-key"
import type { SummaryEntry } from "@/runtime/types"
import { createPrViewStore } from "@/runtime/view-store"
import type { PrViewStore } from "@/runtime/view-store"

const MAX_STEPS = 10
const PROMPT_TIMEOUT_MS = 600_000
const modelId = process.env.OPENAI_MODEL || "gpt-6-luna"

type Store = PrViewStore
type Element = ValidatedElementNode

type ToolCallRecord = {
  readonly step: number
  readonly tool: string
  readonly ok: boolean
  readonly ms: number
  readonly input: Record<string, unknown>
  readonly error?: {
    readonly code: string
    readonly message: string
    readonly line?: number
    readonly column?: number
    readonly snippet?: string
  }
}

type Check = { readonly name: string; readonly passed: boolean }

type Scenario = {
  readonly id: string
  readonly prompt: string
  /** Builds the user message, such as with a selection's source context. */
  readonly message?: (store: Store) => ModelMessage["content"]
  readonly checks: (result: Final, calls: readonly ToolCallRecord[]) => Check[]
}

type Final = {
  readonly snapshot: ReturnType<Store["getSnapshot"]>
  readonly state?: Data
  readonly tree: ValidatedTreeNode | undefined
  readonly error: string | undefined
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {}
}

function elements(tree: ValidatedTreeNode | undefined): Element[] {
  if (tree === undefined || tree === null || typeof tree === "string") {
    return []
  }
  return [tree, ...tree.children.flatMap(elements)]
}

function textOf(tree: ValidatedTreeNode): string {
  if (tree === null) {
    return ""
  }
  return typeof tree === "string" ? tree : tree.children.map(textOf).join("")
}

function countNodes(tree: ValidatedTreeNode | undefined): number {
  if (tree === undefined || tree === null) {
    return 0
  }
  return typeof tree === "string"
    ? 1
    : 1 + tree.children.reduce((total, child) => total + countNodes(child), 0)
}

function byType(tree: ValidatedTreeNode | undefined, type: string) {
  return elements(tree).filter((node) => node.type === type)
}

function renderLive(store: Store): Final {
  const snapshot = store.getSnapshot()
  const view = snapshot.view?.view
  const data = snapshot.data as Data
  const error = snapshot.error
    ? `${snapshot.error.code}: ${snapshot.error.message}`
    : undefined
  const state = view?.initialState?.(data)
  const tree = view?.initialState
    ? view.render(data, state!)
    : view?.render(data)
  return { snapshot, state, tree, error }
}

// Exercise the same admitted action and reducer as the React adapter.
function interact(
  final: Final,
  node: Element,
  event: string,
  value?: unknown
): Final {
  const view = final.snapshot.view?.view
  if (!view?.reducer || final.state === undefined) {
    throw new Error("Missing interactive view state")
  }
  const state = view.reducer(final.state, actionFor(node, event, value))
  const tree = view.render(final.snapshot.data as Data, state)
  collectTreeClasses(tree)
  return { ...final, state, tree }
}

function checkProgress(final: Final): Check {
  const progress = (result: Final) =>
    byType(result.tree, "Progress")[0]?.props.value
  const initial = progress(final)
  const box = byType(final.tree, "Checkbox").find(
    (node) => node.actions?.onCheckedChange && !node.props.checked
  )
  const name = "checking an item advances progress"
  if (!box || typeof initial !== "number") {
    return { name, passed: false }
  }
  const updated = interact(final, box, "onCheckedChange", true)
  const after = progress(updated)
  const checked = (result: Final) =>
    byType(result.tree, "Checkbox").filter((node) => node.props.checked).length
  return {
    name,
    passed:
      typeof after === "number" &&
      after > initial &&
      checked(updated) === checked(final) + 1,
  }
}

// Exercise both branches without issuing a summary request or spending credits.
function checkSummaries(final: Final): Check[] {
  const requests = byType(final.tree, "SummaryRequest")
  const view = final.snapshot.view?.view
  if (!view || requests.length === 0) {
    return [{ name: "requests an AI summary", passed: false }]
  }
  const sample = "Summary from the evaluation"
  return (["ready", "error"] as const).map((status) => {
    const summaries: Record<string, SummaryEntry> = {}
    for (const request of requests) {
      const { id, focus, files, input } = request.props as SummaryRequestInput
      const key = summaryKey(id, focus, files, input)
      summaries[key] =
        status === "ready"
          ? {
              status,
              data: {
                summary: sample,
                bullets: [sample],
                focus,
                cached: false,
                creditsCharged: 1,
                cacheKey: key,
              },
            }
          : { status, code: "REQUEST_FAILED", message: "Summary unavailable" }
    }
    const data = { ...final.snapshot.data, summaries } as Data
    const tree = view.initialState
      ? view.render(data, final.state!)
      : view.render(data)
    collectTreeClasses(tree)
    return {
      name: `renders the ${status} summary state`,
      passed:
        byType(tree, "SummaryRequest").length === 0 &&
        (status === "error" || textOf(tree).includes(sample)),
    }
  })
}

function checkFilters(final: Final): Check[] {
  function shows(result: Final, attentionOnly: boolean) {
    const text = textOf(result.tree ?? null)
    return mockPr.checks.every(
      (check) =>
        text.includes(check.name) ===
        (!attentionOnly || check.status !== "passed")
    )
  }
  function press(result: Final, label: RegExp) {
    const button = byType(result.tree, "Button").find((node) =>
      label.test(textOf(node))
    )
    if (!button) {
      throw new Error(`Missing filter button ${label}`)
    }
    return interact(result, button, "onClick")
  }
  const filtered = press(final, /needs attention/i)
  const restored = press(filtered, /\ball\b/i)
  return [
    {
      name: "starts with all checks and no diffs",
      passed: shows(final, false) && !byType(final.tree, "DiffView").length,
    },
    {
      name: "filters to failed and running checks",
      passed: shows(filtered, true),
    },
    { name: "restores all checks", passed: shows(restored, false) },
  ]
}

function checkDesignReview(final: Final): Check[] {
  const cards = byType(final.tree, "Card").filter(
    (card) => byType(card, "Checkbox").length === 1
  )
  const uiFiles = mockPr.files.filter((file) => file.category === "ui")
  return [
    {
      name: "one card with a checkbox per UI file",
      passed:
        cards.length === uiFiles.length &&
        byType(final.tree, "Checkbox").length === uiFiles.length &&
        uiFiles.every((file) =>
          cards.some((card) =>
            textOf(card).includes(file.path.split("/").at(-1)!)
          )
        ),
    },
    {
      name: "no tabs or diffs",
      passed:
        !byType(final.tree, "Tabs").length &&
        !byType(final.tree, "DiffView").length,
    },
    checkProgress(final),
  ]
}

function checkFileGroups(final: Final): Check[] {
  function diffPaths(tree: Final["tree"]) {
    return byType(tree, "DiffView").map((diff) => diff.props.path)
  }
  function matches(paths: readonly unknown[], files: typeof mockPr.files) {
    return (
      paths.length === files.length &&
      files.every((file) => paths.includes(file.path))
    )
  }

  const hidden = "package-lock.json"
  const files = mockPr.files.filter((file) => file.path !== hidden)
  const tests = files.filter((file) => file.category === "tests")
  const paths = diffPaths(final.tree)
  const visible = paths.filter((path) => path !== hidden)
  return [
    {
      name: "test files form a separate group",
      passed:
        matches(visible, files) &&
        elements(final.tree).some((node) => matches(diffPaths(node), tests)),
    },
    {
      name: "package-lock.json hidden from diffs and file rows",
      passed:
        !paths.includes(hidden) && !textOf(final.tree ?? null).includes(hidden),
    },
  ]
}

function checkRankedFiles(final: Final): Check[] {
  const size = (file: (typeof mockPr.files)[number]) =>
    file.additions + file.deletions
  const ranked = mockPr.files.toSorted((a, b) => size(b) - size(a))
  const rows = elements(final.tree).filter(
    (node) => node.type === "TableRow" || node.type === "tr"
  )
  const files = rows.flatMap((row) => {
    const text = textOf(row)
    const file = mockPr.files.find((file) => text.includes(file.path))
    if (!file) {
      return []
    }
    const counts = row.children.flatMap(
      (cell) => textOf(cell).match(/\d+/g) ?? []
    )
    return counts.includes(String(file.additions)) &&
      counts.includes(String(file.deletions))
      ? [file]
      : []
  })
  const targets = byType(final.tree, "SummaryRequest")[0]?.props.files
  return [
    {
      name: "all files and line counts in descending change size without diffs",
      passed:
        files.length === ranked.length &&
        new Set(files).size === ranked.length &&
        files.every((file, i) => size(file) === size(ranked[i])) &&
        !byType(final.tree, "DiffView").length,
    },
    {
      name: "summary covers the three largest files",
      passed:
        Array.isArray(targets) &&
        targets.length === 3 &&
        ranked.slice(0, 3).every((file) => targets.includes(file.path)),
    },
    ...checkSummaries(final),
  ]
}

function lineAt(source: string, line: number | undefined): string | undefined {
  if (line === undefined) {
    return undefined
  }
  const lines = source.split("\n")
  return lines
    .slice(Math.max(0, line - 2), line + 1)
    .map((text, index) => `${Math.max(1, line - 1) + index}| ${text}`)
    .join("\n")
    .slice(0, 600)
}

/** The source the rejected call would have produced, for its snippet. */
function candidateSource(
  tool: string,
  input: Record<string, unknown>,
  current: string
): string {
  if (tool === "write_view" && typeof input.source === "string") {
    return input.source
  }
  if (tool === "edit_view") {
    const parsed = viewToolSchemas.edit_view.inputSchema.safeParse(input)
    if (parsed.success && parsed.data.module === undefined) {
      const result = applySourceEdits(current, parsed.data.edits)
      return result.ok ? result.source : current
    }
  }
  return current
}

function openBadge(store: Store) {
  const final = renderLive(store)
  const badge = byType(final.tree, "Badge").find((node) =>
    node.children.some(
      (child) => typeof child === "string" && child.trim() === "Open"
    )
  )
  const view = store.getSnapshot().view?.view
  const span = badge && view?.sourceOf(badge)
  if (!span) {
    throw new Error('The default preset has no "Open" Badge.')
  }
  const described = formatSelectionContext({
    source: store.getSnapshot().source,
    modules: { [READS_MODULE_NAME]: readsModuleSource },
    target: { position: span },
  })
  if (!described) {
    throw new Error('No selection context for the "Open" Badge.')
  }
  return described
}

const scenarios: readonly Scenario[] = [
  {
    id: "1-group-tests-product",
    prompt:
      "Group tests separately, hide package-lock.json, and summarize product & design impact at the top",
    checks: (final) => [...checkSummaries(final), ...checkFileGroups(final)],
  },
  {
    id: "2-billing-sql-risk",
    prompt: "Show only billing and SQL schema changes with a risk summary",
    checks: (final) => {
      const paths = byType(final.tree, "DiffView").map((node) =>
        String(node.props.path)
      )
      return [
        ...checkSummaries(final),
        {
          name: "only billing/SQL diffs rendered",
          passed:
            paths.length > 0 &&
            paths.every((path) => /billing|\.sql$/.test(path)),
        },
      ]
    },
  },
  {
    id: "3-interactive-checklist",
    prompt:
      "Build a compact interactive review checklist grouped by frontend, backend, and tests with a progress bar",
    checks: (final) => [
      {
        name: "renders checklist items",
        passed: byType(final.tree, "Checkbox").length >= 3,
      },
      checkProgress(final),
    ],
  },
  {
    id: "4-inspect-open-badge",
    prompt:
      "Change this badge to say 'Ready for review' and make it accent variant",
    message: (store) => [
      {
        type: "text",
        text: "Change this badge to say 'Ready for review' and make it accent variant",
      },
      { type: "text", text: openBadge(store).context },
    ],
    checks: (final, calls) => {
      const badge = byType(final.tree, "Badge").find((node) =>
        textOf(node).includes("Ready for review")
      )
      return [
        // The context marks this Badge canSetText: false (it holds an Icon),
        // so one exact edit_view is as targeted as edit_element.
        {
          name: "edits the selection without a rewrite",
          passed:
            calls.some(
              (call) =>
                call.ok && ["edit_element", "edit_view"].includes(call.tool)
            ) && !calls.some((call) => call.ok && call.tool === "write_view"),
        },
        { name: "badge says Ready for review", passed: badge !== undefined },
        {
          name: "badge variant accent",
          passed: badge?.props.variant === "accent",
        },
        {
          name: "no Open badge left",
          passed: !byType(final.tree, "Badge").some(
            (node) => textOf(node).trim() === "Open"
          ),
        },
      ]
    },
  },
  {
    id: "5-guest-primitive-filter",
    prompt:
      "Add a custom interactive risk-level filter widget built with definePrimitive and createParts from @ts0/ui-sdk/guest at the top of the Files tab",
    checks: (final) => [
      {
        name: "renders a registered guest primitive",
        passed: Object.keys(final.snapshot.view?.primitives ?? {}).some(
          (alias) =>
            elements(final.tree).some((node) => node.type === alias + "$Root")
        ),
      },
      { name: "stateful view", passed: !!final.snapshot.view?.view.reducer },
    ],
  },
  {
    id: "6-merge-readiness",
    prompt:
      "Replace the entire page with a new compact merge readiness view. Show all the checks with their names and statuses. Add a button labeled “Needs attention” to show only failed or running checks, and another to show all again. No file diffs.",
    checks: checkFilters,
  },
  {
    id: "7-design-review",
    prompt:
      "Create a fresh PR view from scratch for a designer. Show only UI files as cards, a checkbox for each file to mark it reviewed, and a progress bar. No code, tabs or diffs.",
    checks: checkDesignReview,
  },
  {
    id: "8-largest-files",
    prompt:
      "Create a new view from scratch for reviewing changes by size. Show a table of all 14 files sorted by changed lines, largest first, with additions and deletions. No diffs. Show an AI summary of the three largest files at the top.",
    checks: checkRankedFiles,
  },
]

async function runScenario(
  scenario: Scenario,
  instructions: string,
  model: LanguageModel = openai(modelId)
) {
  const preset = getPresetById("default")
  const store = createPrViewStore({
    source: preset.source,
    presetId: preset.id,
  })
  const viewTools = createPrViewTools({ document: store.document })
  const calls: ToolCallRecord[] = []
  const frictionEvents: FrictionEvent[] = []
  const before = new Map<string, string>()
  const content = scenario.message?.(store) ?? scenario.prompt
  const started = performance.now()
  let failure: string | undefined
  let usage: LanguageModelUsage | undefined
  let finishReason: string | undefined
  let steps = 0
  let text = ""
  try {
    const result = await generateText({
      model,
      providerOptions: { openai: { reasoningEffort: "medium" } },
      instructions,
      messages: [{ role: "user", content } as ModelMessage],
      tools: viewTools.tools,
      stopWhen: isStepCount(MAX_STEPS),
      // The browser runs one tool call at a time (`useChat` awaits each
      // `onToolCall`). In parallel, edits in one step race on the revision.
      toolCallConcurrency: 1,
      abortSignal: AbortSignal.timeout(PROMPT_TIMEOUT_MS),
      onToolExecutionStart({ toolCall }) {
        before.set(toolCall.toolCallId, store.getSnapshot().source)
      },
      // SDK validation failures skip execute. Trace model order, including
      // invalid calls mixed with successful ones in a single step.
      onStepFinish(step) {
        for (const call of step.toolCalls) {
          const { toolName, toolCallId } = call
          const part = step.content.find(
            (item) =>
              (item.type === "tool-error" || item.type === "tool-result") &&
              item.toolCallId === toolCallId
          )
          const result = part?.type === "tool-result" ? record(part.output) : {}
          let error: ToolCallRecord["error"]
          const input = record(call.input)
          if (call.invalid || part?.type !== "tool-result") {
            const cause =
              call.error ??
              (part?.type === "tool-error" ? part.error : "Missing tool result")
            error = {
              code: call.invalid ? "INVALID_TOOL_INPUT" : "TOOL_ERROR",
              message: cause instanceof Error ? cause.message : String(cause),
            }
          } else if (result.ok === false) {
            const issue = record(result.error)
            const line = typeof issue.line === "number" ? issue.line : undefined
            error = {
              code: String(issue.code),
              message: String(issue.message),
              line,
              column:
                typeof issue.column === "number" ? issue.column : undefined,
              snippet: lineAt(
                candidateSource(toolName, input, before.get(toolCallId) ?? ""),
                line
              ),
            }
          }
          calls.push({
            step: step.stepNumber,
            tool: toolName,
            ok: !error,
            ms: Math.round(step.performance.toolExecutionMs[toolCallId] ?? 0),
            input,
            error,
          })
          if (error) {
            frictionEvents.push({
              id: `${scenario.id}-${calls.length}`,
              timestamp: Date.now(),
              kind: "tool_rejected",
              toolName,
              errorCode: error.code,
              message: error.message,
              line: error.line ?? null,
              column: error.column ?? null,
              attempt: frictionEvents.length + 1,
              prompt: scenario.prompt,
            })
          }
        }
        before.clear()
      },
    })
    usage = result.totalUsage
    finishReason = result.finishReason
    steps = result.steps.length
    text = result.text
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error)
  }
  const durationMs = Math.round(performance.now() - started)

  const final = renderLive(store)
  const snapshot = store.getSnapshot()
  let classes: { passed: boolean; distinct?: number; error?: string }
  try {
    classes = {
      passed: final.tree !== undefined,
      distinct: final.tree ? collectTreeClasses(final.tree).size : 0,
    }
  } catch (error) {
    classes = { passed: false, error: String(record(error).message ?? error) }
  }
  const writes = calls.filter((call) =>
    ["write_view", "edit_view", "edit_element"].includes(call.tool)
  )
  const committed = writes.filter((call) => call.ok).length
  let checks: Check[] = []
  if (!failure) {
    try {
      checks = scenario.checks(final, calls)
    } catch (error) {
      const { code, span, message } = formatRenderError(error)
      failure = span
        ? `${code} at ${span.module ?? "view"}:${span.line}:${span.column}: ${message}`
        : error instanceof Error
          ? error.message
          : String(error)
      frictionEvents.push({
        id: `${scenario.id}-check`,
        kind: "render_error",
        timestamp: Date.now(),
        errorCode: span && code,
        line: span?.line,
        column: span?.column,
        message: failure,
        prompt: scenario.prompt,
      })
    }
  }
  const success =
    failure === undefined &&
    committed > 0 &&
    final.error === undefined &&
    final.tree !== undefined &&
    classes.passed &&
    checks.every((check) => check.passed)

  return {
    report: {
      id: scenario.id,
      prompt: scenario.prompt,
      success,
      durationMs,
      failure,
      finishReason,
      steps,
      usage,
      toolSequence: calls.map((call) =>
        call.ok ? call.tool : `${call.tool}✗`
      ),
      toolCounts: calls.reduce<Record<string, number>>(
        (counts, call) => ({
          ...counts,
          [call.tool]: (counts[call.tool] ?? 0) + 1,
        }),
        {}
      ),
      committedWrites: committed,
      firstWriteAccepted: writes[0]?.ok ?? false,
      clean: success && calls.every((call) => call.ok),
      rejected: calls.filter((call) => !call.ok),
      final: {
        source: snapshot.source,
        revision: snapshot.revision,
        lines: snapshot.source.split("\n").length,
        error: final.error,
        fuelUsed: snapshot.metrics.fuelUsed,
        maxFuel: snapshot.metrics.maxFuel,
        peakMemory: snapshot.metrics.peakMemory,
        maxMemory: snapshot.metrics.maxMemory,
        nodes: countNodes(final.tree),
        distinctClasses: classes.distinct,
        collectTreeClasses: classes.passed
          ? "passed"
          : `failed: ${classes.error ?? "no tree"}`,
      },
      checks,
      modelText: text.slice(0, 800),
      calls,
    },
    frictionEvents,
  }
}

function redact(text: string): string {
  const key = process.env.OPENAI_API_KEY?.trim()
  return key ? text.split(key).join("[redacted]") : text
}

function print(line: string) {
  console.log(redact(line))
}

async function runPromptEval(): Promise<number> {
  if (!process.env.OPENAI_API_KEY?.trim()) {
    print("OPENAI_API_KEY is not set in .env.local; nothing to evaluate.")
    return 1
  }
  const instructions = buildSystemPrompt()
  print(`model ${modelId}, ${scenarios.length} prompts, max ${MAX_STEPS} steps`)
  const reports = []
  const frictionEvents: FrictionEvent[] = []
  for (const scenario of scenarios) {
    print(`\n▶ ${scenario.id}: ${scenario.prompt}`)
    const { report, frictionEvents: events } = await runScenario(
      scenario,
      instructions
    )
    reports.push(report)
    frictionEvents.push(...events)
    print(
      `${report.success ? "PASS" : "FAIL"} ${report.durationMs} ms · ${report.steps} steps · ${report.toolSequence.join(" → ")}`
    )
    print(
      `  ${report.toolCounts.read_view ?? 0} reads · ${report.usage?.inputTokens ?? "?"} input / ${report.usage?.outputTokens ?? "?"} output tokens`
    )
    for (const call of report.rejected) {
      print(
        `  ✗ ${call.tool} ${call.error?.code}${call.error?.line ? ` @${call.error.line}:${call.error.column ?? 1}` : ""}: ${call.error?.message}`
      )
    }
    print(
      `  fuel ${report.final.fuelUsed}/${report.final.maxFuel} · memory ${report.final.peakMemory}/${report.final.maxMemory} · nodes ${report.final.nodes} · classes ${report.final.distinctClasses} · collectTreeClasses ${report.final.collectTreeClasses}`
    )
    for (const check of report.checks) {
      print(`  ${check.passed ? "✓" : "✗"} ${check.name}`)
    }
    if (report.failure) {
      print(`  error: ${report.failure}`)
    }
  }

  print("\n▶ self-assessment")
  let assessment: unknown
  try {
    const { output } = await generateText({
      model: openai(modelId),
      prompt: buildSelfAssessmentPrompt(frictionEvents),
      output: Output.object({
        schema: selfAssessmentSchema,
        name: "ts0_self_assessment",
      }),
      abortSignal: AbortSignal.timeout(60_000),
    })
    assessment = output
    print(JSON.stringify(output, null, 2))
  } catch (error) {
    assessment = {
      error: error instanceof Error ? error.message : String(error),
    }
    print(`self-assessment failed: ${record(assessment).error}`)
  }

  const out = new URL("../output/", import.meta.url)
  await mkdir(out, { recursive: true })
  const file = new URL(
    `eval-prompts-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
    out
  )
  await writeFile(
    file,
    redact(
      JSON.stringify(
        {
          model: modelId,
          maxSteps: MAX_STEPS,
          reports,
          frictionEvents,
          assessment,
        },
        null,
        2
      )
    )
  )
  const passed = reports.filter((report) => report.success).length
  const clean = reports.filter((report) => report.clean).length
  const accepted = reports.filter((report) => report.firstWriteAccepted).length
  print(
    `\n${passed}/${reports.length} prompts passed · ${accepted} first writes accepted · ${clean} passed without rejections · report ${file.pathname}`
  )
  return passed === reports.length ? 0 : 1
}

export { runPromptEval, runScenario, scenarios }
