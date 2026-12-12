import { MockLanguageModelV4 } from "ai/test"
import { expect, it } from "vitest"
import { runScenario, scenarios } from "../scripts/eval-prompts-runner"

function replay(id: string, source: string, invalidFirst = false) {
  const scenario = scenarios.find((entry) => entry.id === id)!
  const usage = {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  }
  function call(toolCallId: string, toolName: string, input: unknown) {
    return {
      type: "tool-call" as const,
      toolName,
      toolCallId,
      input: JSON.stringify(input),
    }
  }
  const model = new MockLanguageModelV4({
    doGenerate: [
      {
        content: [
          call("read", "read_view", { full: true }),
          ...(invalidFirst
            ? [call("invalid", "write_view", { source: 42 })]
            : []),
          call("write", "write_view", { source }),
        ],
        finishReason: { unified: "tool-calls", raw: "tool-calls" },
        usage,
        warnings: [],
      },
      {
        content: [{ type: "text", text: "Done." }],
        finishReason: { unified: "stop", raw: "stop" },
        usage,
        warnings: [],
      },
    ],
  })
  return runScenario(scenario, "Edit the review.", model)
}

const filters = `
export function initialState() { return { only: false } }
export function reducer(state, action) { return { only: action.payload.only } }
export function View(data, state) {
  return <section aria-label="Checks">
    <Button onClick={{ type: "filter", payload: { only: true } }}>Needs attention</Button>
    <Button onClick={{ type: "filter", payload: { only: false } }}>Show all</Button>
    {data.pr.checks.filter(c => !state.only || c.status !== "passed").map(c =>
      <p key={c.name}>{c.name} {c.status}</p>
    )}
  </section>
}`

it("keeps a schema rejection in order even when the next call works", async () => {
  const { report, frictionEvents } = await replay(
    "6-merge-readiness",
    filters,
    true
  )
  expect(report).toMatchObject({
    success: true,
    clean: false,
    firstWriteAccepted: false,
    committedWrites: 1,
    toolSequence: ["read_view", "write_view✗", "write_view"],
    final: { source: filters },
  })
  expect(frictionEvents).toMatchObject([
    { errorCode: "INVALID_TOOL_INPUT", attempt: 1 },
  ])
})

it("fails an accepted view whose buttons do nothing", async () => {
  const { report } = await replay(
    "6-merge-readiness",
    filters.replace("action.payload.only", "false")
  )
  expect(report).toMatchObject({
    firstWriteAccepted: true,
    success: false,
    clean: false,
  })
  expect(report.checks).toContainEqual({
    name: "filters to failed and running checks",
    passed: false,
  })
})

const summary = `import { createSummarizer } from "reads"
export function View(data) {
  const Summarize = createSummarizer(data.summaries)
  return <div><Summarize id="size" focus="top files" files={["package-lock.json"]} input="review"
    render={(result) => <p>{result.summary}</p>} fallback={<p>Loading</p>} error={({ message }) => <p>{message}</p>} />
    <section>{data.pr.files.filter(f => f.category === "tests").map(f =>
      <DiffView key={f.path} path={f.path} patch={f.patch} />
    )}</section>
  </div>
}`

it("checks summary callbacks after the loading skeleton disappears", async () => {
  const { report } = await replay(
    "1-group-tests-product",
    summary.replace("result.summary", "result.data.summary")
  )
  expect(report).toMatchObject({
    firstWriteAccepted: true,
    success: false,
    clean: false,
  })
  expect(report.failure).toContain("undefined")
  expect(report.failure).toMatch(/TYPE_ERROR.*:5:\d+/)
  const fixed = await replay("1-group-tests-product", summary)
  expect(fixed.report).toMatchObject({ success: true, clean: true })
})

it("detects ungrouped tests and a lockfile left in the file tree", async () => {
  const { report } = await replay(
    "1-group-tests-product",
    summary
      .replace('f.category === "tests"', 'f.category !== "noise"')
      .replace("</section>", "</section><Button>package-lock.json</Button>")
  )
  expect(report.checks.filter((check) => !check.passed)).toHaveLength(2)
})

it("reports the guest module and position when the summary callback is missing", async () => {
  const { report, frictionEvents } = await replay(
    "1-group-tests-product",
    summary.replace("render=", "missing=")
  )
  expect(report.failure).toMatch(/TYPE_ERROR.*reads:\d+:\d+/)
  expect(frictionEvents).toMatchObject([
    { kind: "render_error", errorCode: "TYPE_ERROR", line: expect.any(Number) },
  ])
})

it("requires a real progress update from the rendered UI file checkboxes", async () => {
  const source = `
export function initialState() { return { reviewed: [] } }
export function reducer(state, action) {
  return { reviewed: action.value ? [...state.reviewed, action.payload.path] : [] }
}
export function View(data, state) {
  const files = data.pr.files.filter(file => file.category === "ui")
  return <section>
    <Progress value={state.reviewed.length} max={files.length} />
    {files.map(file => <Card key={file.path}>
      {file.path}
      <Checkbox checked={state.reviewed.includes(file.path)}
        onCheckedChange={{ type: "review", payload: { path: file.path } }} />
    </Card>)}
  </section>
}`
  const working = await replay("7-design-review", source)
  expect(working.report.success).toBe(true)
  const frozen = await replay(
    "7-design-review",
    source.replace("state.reviewed.length", "0")
  )
  expect(frozen.report).toMatchObject({
    firstWriteAccepted: true,
    success: false,
  })
})

it("checks file order and the actual paths sent for summarization", async () => {
  const source = `import { createSummarizer } from "reads"
export function View(data) {
  const Summarize = createSummarizer(data.summaries)
  const files = data.pr.files.toSorted((a, b) => b.additions + b.deletions - a.additions - a.deletions)
  return <section>
    <Summarize id="size" focus="top files" files={files.slice(0, 3).map(file => file.path)}
      render={({ summary }) => <p>{summary}</p>} />
    <table><tbody>{files.map(file => <tr key={file.path}>
      <td>{file.path}</td><td>{file.additions}</td><td>{file.deletions}</td>
    </tr>)}</tbody></table>
  </section>
}`
  const correct = await replay("8-largest-files", source)
  expect(correct.report.success).toBe(true)
  const wrong = await replay(
    "8-largest-files",
    source
      .replace("files.map(file", "files.toReversed().map(file")
      .replace("slice(0, 3)", "slice(1, 4)")
  )
  expect(wrong.report.checks.filter((check) => !check.passed)).toHaveLength(2)
})
