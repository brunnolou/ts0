import { deepStrictEqual, ok } from "node:assert/strict"
import { evaluate, taskPrompt } from "./evaluate.mjs"
import { connect } from "./providers.mjs"
import {
  comparisonScorecard,
  resolveTargets,
  runTask,
  scorecard,
  summarize,
} from "./run.mjs"
import { tasks } from "./tasks.mjs"

let goldens = 0
let diagnostics = 0

deepStrictEqual(new Set(tasks.map(({ id }) => id)).size, tasks.length)
for (const task of tasks) {
  const prompt = taskPrompt(task)
  ok(prompt.includes(task.prompt), task.id)
  if (task.edit) {
    ok(
      /line \d+, column \d+ \(1-based, from view\.sourceOf\)/.test(prompt),
      task.id
    )
  }

  const golden = evaluate(task, task.goldenSource)
  const detail = `${task.id}: ${JSON.stringify(golden)}`
  deepStrictEqual(golden.compiledFirstTry, true, detail)
  deepStrictEqual(golden.passedAssertions, true, detail)
  deepStrictEqual(golden.errorCode, null, detail)
  ok(
    golden.compileMs >= 0 && golden.fuelUsed > 0 && golden.peakMemory > 0,
    detail
  )
  goldens += 1

  ok(task.commonMistakes.length > 0, task.id)
  for (const fixture of task.commonMistakes) {
    const grade = evaluate(task, fixture.source)
    const detail = `${task.id} / ${fixture.code}: ${JSON.stringify(grade)}`
    deepStrictEqual(grade.passedAssertions, false, detail)
    deepStrictEqual(grade.compiledFirstTry, fixture.phase !== "compile", detail)
    deepStrictEqual(grade.phase, fixture.phase, detail)
    deepStrictEqual(grade.errorCode, fixture.code, detail)
    ok(fixture.hint.test(grade.diagnosticMessage), detail)
    if (fixture.code === "MISSING_EXPORT") {
      deepStrictEqual(grade.span, null, detail)
    } else {
      ok(grade.span?.line > 0 && grade.span?.column > 0, detail)
    }
    if (fixture.paperCut) {
      deepStrictEqual(grade.paperCut, fixture.paperCut, detail)
    }
    diagnostics += 1
  }
}

const heading = tasks.find(({ id }) => id === "rename-fulfillment-heading")
for (const [source, expected] of [
  [
    heading.goldenSource.replace("Updated weekly", "Updated monthly"),
    /footer/i,
  ],
  [
    heading.goldenSource.replace("  return", "    return"),
    /outside the selected line/i,
  ],
  [
    heading.goldenSource.replace(
      '<Heading>{"Fulfillment & Returns"}</Heading>',
      '<Heading>{"Fulfillment" + " & Returns"}</Heading>'
    ),
    /directly editable JSX literal/i,
  ],
]) {
  const grade = evaluate(heading, source)
  deepStrictEqual(grade.compiledFirstTry, true)
  deepStrictEqual(grade.errorCode, "ASSERTION_FAILED")
  ok(expected.test(grade.diagnosticMessage), grade.diagnosticMessage)
}

console.log(
  `Verified ${goldens}/${tasks.length} golden tasks and ${diagnostics} diagnostic fixtures (100%).`
)

const ranking = tasks.find(({ id }) => id === "league-table-order")
const invalid = ranking.commonMistakes[0].source
const valid = "```ts\n" + ranking.goldenSource + "\n```"
const system = "Test system instructions."

const providerFixtures = {
  anthropic: {
    origin: "https://api.anthropic.com",
    header: "x-api-key",
    authorization: "mock-key",
    system: (body) => body.system,
    messages: (body) => body.messages,
    respond: (text) => ({
      content: [
        { type: "thinking", thinking: "skip" },
        { type: "text", text },
      ],
      model: "test-version",
      stop_reason: "end_turn",
    }),
  },
  openai: {
    origin: "https://api.openai.com",
    header: "Authorization",
    authorization: "Bearer mock-key",
    system: (body) => body.instructions,
    messages: (body) => body.input,
    respond: (text) => ({
      output: [
        { type: "reasoning" },
        { type: "message", content: [{ type: "output_text", text }] },
      ],
      model: "test-version",
      status: "completed",
    }),
  },
  gemini: {
    origin: "https://generativelanguage.googleapis.com",
    header: "x-goog-api-key",
    authorization: "mock-key",
    system: (body) => body.systemInstruction.parts[0].text,
    messages: (body) =>
      body.contents.map(({ role, parts }) => ({
        role: role === "model" ? "assistant" : role,
        content: parts[0].text,
      })),
    respond: (text) => ({
      candidates: [
        {
          content: { parts: [{ thought: true, text: "skip" }, { text }] },
          finishReason: "STOP",
        },
      ],
      modelVersion: "test-version",
    }),
  },
}

for (const [provider, fixture] of Object.entries(providerFixtures)) {
  const turns = []
  const generate = connect(
    provider,
    "test-model",
    "mock-key",
    async (url, init) => {
      deepStrictEqual(new URL(url).origin, fixture.origin)
      deepStrictEqual(init.headers[fixture.header], fixture.authorization)
      const body = JSON.parse(init.body)
      deepStrictEqual(fixture.system(body), system)
      turns.push(fixture.messages(body))
      return Response.json(
        fixture.respond(turns.length === 1 ? invalid : valid)
      )
    }
  )
  const result = await runTask(ranking, {
    generate,
    system,
    maxRepairs: 1,
    evaluate,
    taskPrompt,
  })
  deepStrictEqual(turns, [
    [{ role: "user", content: result.prompt }],
    [
      { role: "user", content: result.prompt },
      { role: "assistant", content: invalid },
      { role: "user", content: result.feedback },
    ],
  ])
  const { span, errorCode, diagnosticMessage } = result.first.grade
  ok(
    result.feedback.includes(
      `${errorCode} at line ${span.line}, column ${span.column}`
    )
  )
  ok(result.feedback.includes(diagnosticMessage))
  deepStrictEqual(result.repair.source, ranking.goldenSource)
  deepStrictEqual(result.repair.model, "test-version")
  deepStrictEqual(result.repair.grade.passedAssertions, true)
  const summary = summarize([result], 1)
  deepStrictEqual(summary.compiledFirstTry, 1)
  deepStrictEqual(summary.passedFirstTry, 0)
  deepStrictEqual(summary.passedWithRepair, 1)
  deepStrictEqual(summary.firstTryPaperCuts, [{ label: "sort", count: 1 }])
  ok(
    scorecard({
      provider,
      model: "test-model",
      referenceIncluded: false,
      summary,
      results: [result],
    }).includes("Pass@1-repair **1/1 (100.0%)**")
  )
}

for (const [text, maxRepairs, errorCode] of [
  ["export const solve = () => []", 1, "ASSERTION_FAILED"],
  [invalid, 0, "DISALLOWED_METHOD"],
  ["", 1, "NO_SOURCE"],
]) {
  const result = await runTask(ranking, {
    generate: async (_system, messages) => {
      deepStrictEqual(messages.length, 1)
      return { text }
    },
    system,
    maxRepairs,
    evaluate,
    taskPrompt,
  })
  deepStrictEqual(result.first.grade.errorCode, errorCode)
  deepStrictEqual(result.repair, null)
  deepStrictEqual(
    summarize([result], maxRepairs).passedWithRepair,
    maxRepairs === 0 ? null : 0
  )
}

// Verify Luna + Codex preset resolution and OpenAI reasoning effort forwarding.
deepStrictEqual(resolveTargets({}, {}), [
  {
    name: "luna",
    provider: "openai",
    model: "gpt-6-luna",
    reasoningEffort: "low",
  },
  {
    name: "codex",
    provider: "openai",
    model: "gpt-6.2-sol",
    reasoningEffort: "high",
  },
])
let capturedReasoning = null
await connect(
  "openai",
  "gpt-6-luna",
  "mock-key",
  async (_url, init) => {
    capturedReasoning = JSON.parse(init.body).reasoning
    return Response.json(providerFixtures.openai.respond(valid))
  },
  { reasoningEffort: "low" }
)(system, [{ role: "user", content: "hi" }])
deepStrictEqual(capturedReasoning, { effort: "low" })
ok(
  comparisonScorecard([
    {
      label: "luna",
      model: "gpt-6-luna",
      reasoningEffort: "low",
      summary: {
        tasks: 14,
        compiledFirstTry: 13,
        passedFirstTry: 12,
        passedWithRepair: 14,
      },
    },
  ]).includes("| luna | gpt-6-luna | low |")
)

console.log(
  "Verified diagnostic repair, Luna/Codex presets, and scorecard accounting with 3 mocked providers."
)
