import { mkdir, writeFile } from "node:fs/promises"
import { openai } from "@ai-sdk/openai"
import {
  applySourceEdits,
  formatSelectionContext,
  viewToolSchemas,
} from "@ts0/ai/react"
import type { Data } from "@ts0/core"
import type { ValidatedElementNode, ValidatedTreeNode } from "@ts0/react"
import { generateText, isStepCount, Output } from "ai"
import type { ModelMessage, ToolSet } from "ai"
import { collectTreeClasses } from "@/runtime/guest-tailwind"
import {
  buildSelfAssessmentPrompt,
  selfAssessmentSchema,
} from "@/runtime/friction"
import type { FrictionEvent } from "@/runtime/friction"
import { getPresetById } from "@/runtime/presets"
import { buildSystemPrompt, createPrViewTools } from "@/runtime/prompt"
import { READS_MODULE_NAME, readsModuleSource } from "@/runtime/reads-module"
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
  readonly source: string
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
  if (!view) {
    return { source: snapshot.source, tree: undefined, error }
  }
  const tree =
    view.initialState === undefined
      ? view.render(data)
      : view.render(data, view.initialState(data))
  return { source: snapshot.source, tree, error }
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

const usesSummary = (final: Final) =>
  byType(final.tree, "SummaryRequest").length

const scenarios: readonly Scenario[] = [
  {
    id: "1-group-tests-product",
    prompt:
      "Group tests separately, hide package-lock.json, and summarize product & design impact at the top",
    checks: (final) => [
      { name: "requests an AI summary", passed: usesSummary(final) > 0 },
      {
        name: "package-lock.json diff hidden",
        passed: !byType(final.tree, "DiffView").some(
          (node) => node.props.path === "package-lock.json"
        ),
      },
    ],
  },
  {
    id: "2-billing-sql-risk",
    prompt: "Show only billing and SQL schema changes with a risk summary",
    checks: (final) => {
      const paths = byType(final.tree, "DiffView").map((node) =>
        String(node.props.path)
      )
      return [
        { name: "requests an AI summary", passed: usesSummary(final) > 0 },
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
        name: "stateful view (initialState + reducer)",
        passed: /export function initialState/.test(final.source),
      },
      {
        name: "renders Progress",
        passed: byType(final.tree, "Progress").length > 0,
      },
      {
        name: "renders Checkbox items",
        passed: byType(final.tree, "Checkbox").length >= 3,
      },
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
          name: `targeted edits only (${calls.map((call) => call.tool).join(", ")})`,
          passed:
            calls.some((call) => call.ok) &&
            calls.every((call) =>
              ["edit_element", "edit_view"].includes(call.tool)
            ),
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
        name: "imports @ts0/ui-sdk/guest",
        passed: final.source.includes("@ts0/ui-sdk/guest"),
      },
      {
        name: "uses definePrimitive + createParts",
        passed:
          final.source.includes("definePrimitive(") &&
          final.source.includes("createParts("),
      },
      {
        name: "stateful view (initialState + reducer)",
        passed: /export function reducer/.test(final.source),
      },
    ],
  },
]

async function runScenario(scenario: Scenario, instructions: string) {
  const preset = getPresetById("default")
  const store = createPrViewStore({
    source: preset.source,
    presetId: preset.id,
  })
  const viewTools = createPrViewTools({ document: store.document })
  const calls: ToolCallRecord[] = []
  const frictionEvents: FrictionEvent[] = []
  let step = 0
  let rejected = 0

  const tools: ToolSet = Object.fromEntries(
    Object.entries(viewTools.tools).map(([name, tool]) => [
      name,
      {
        ...tool,
        execute: async (input: unknown) => {
          const started = performance.now()
          const before = store.getSnapshot().source
          const output = await viewTools.execute(name, input, store.document)
          const result = record(output)
          const error = result.ok === false ? record(result.error) : undefined
          const fields = record(input)
          // Summaries only: never the whole source in the report.
          const shown = Object.fromEntries(
            Object.entries(fields).map(([key, value]) => [
              key,
              typeof value === "string" && value.length > 160
                ? `${value.slice(0, 160)}… (${value.length} chars)`
                : value,
            ])
          )
          const line = typeof error?.line === "number" ? error.line : undefined
          const column =
            typeof error?.column === "number" ? error.column : undefined
          const entry: ToolCallRecord = {
            step,
            tool: name,
            ok: error === undefined,
            ms: Math.round(performance.now() - started),
            input: shown,
            ...(error && {
              error: {
                code: String(error.code),
                message: String(error.message),
                ...(line !== undefined && { line }),
                ...(column !== undefined && { column }),
                snippet: lineAt(candidateSource(name, fields, before), line),
              },
            }),
          }
          calls.push(entry)
          if (entry.error) {
            rejected = rejected + 1
            frictionEvents.push({
              id: `${scenario.id}-${calls.length}`,
              timestamp: Date.now(),
              kind: "tool_rejected",
              toolName: name,
              errorCode: entry.error.code,
              message: entry.error.message,
              line: entry.error.line ?? null,
              column: entry.error.column ?? null,
              attempt: rejected,
              prompt: scenario.prompt,
            })
          }
          return output
        },
      },
    ])
  )

  const content = scenario.message?.(store) ?? scenario.prompt
  const started = performance.now()
  let failure: string | undefined
  let usage: unknown
  let finishReason: string | undefined
  let steps = 0
  let text = ""
  try {
    const result = await generateText({
      model: openai(modelId),
      providerOptions: { openai: { reasoningEffort: "medium" } },
      instructions,
      messages: [{ role: "user", content } as ModelMessage],
      tools,
      stopWhen: isStepCount(MAX_STEPS),
      // The browser runs one tool call at a time (`useChat` awaits each
      // `onToolCall`). In parallel, edits in one step race on the revision.
      toolCallConcurrency: 1,
      abortSignal: AbortSignal.timeout(PROMPT_TIMEOUT_MS),
      onStepFinish() {
        step = step + 1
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
  const committed = calls.filter(
    (call) =>
      call.ok && call.tool !== "read_view" && call.tool !== "list_components"
  ).length
  const checks = failure === undefined ? scenario.checks(final, calls) : []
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
      rejected: calls.filter((call) => !call.ok),
      final: {
        revision: snapshot.revision,
        lines: final.source.split("\n").length,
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
      model: openai(process.env.OPENAI_MODEL || "gpt-5.4"),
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
  print(
    `\n${passed}/${reports.length} prompts passed · report ${file.pathname}`
  )
  return passed === reports.length ? 0 : 1
}

export { runPromptEval }
