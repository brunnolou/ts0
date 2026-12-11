import { mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { simulateReadableStream } from "ai"
import { MockLanguageModelV4 } from "ai/test"
import { describe, expect, it } from "vitest"
import {
  formatTracesMarkdown,
  runAuthorEval,
  runAuthorEvalCli,
  runSessionEval,
  writeSessionReport,
} from "../scripts/eval-author-runner.ts"
import { defaultModel } from "../server/story-model.ts"
import { seedSource } from "../src/story.ts"

type MockStream = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>
type Chunk = MockStream["stream"] extends ReadableStream<infer T> ? T : never

const usage = {
  inputTokens: { total: 32, noCache: 24, cacheRead: 8, cacheWrite: 0 },
  outputTokens: { total: 12, text: 10, reasoning: 2 },
}

function streamed(finish: "stop" | "tool-calls", chunks: Chunk[]): MockStream {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: "stream-start", warnings: [] },
        ...chunks,
        {
          type: "finish",
          finishReason: { unified: finish, raw: finish },
          usage,
        },
      ],
    }),
  }
}

function call(toolName: string, input: object, toolCallId = toolName) {
  return streamed("tool-calls", [
    { type: "tool-call", toolName, toolCallId, input: JSON.stringify(input) },
  ])
}

function reply(text = "Done.") {
  return streamed("stop", [
    { type: "reasoning-start", id: "thought" },
    {
      type: "reasoning-delta",
      id: "thought",
      delta: "The story tool accepted the edit.",
    },
    { type: "reasoning-end", id: "thought" },
    { type: "text-start", id: "reply" },
    { type: "text-delta", id: "reply", delta: text },
    { type: "text-end", id: "reply" },
  ])
}

function seedPosition(tag: string) {
  const lines = seedSource.split("\n")
  const index = lines.findIndex((line) => line.includes(tag))
  expect(index).toBeGreaterThan(-1)
  return { line: index + 1, column: lines[index].indexOf(tag) + 1 }
}

const headline = { ...seedPosition("<h1 "), expected_tag: "h1" }
const canalFigure = {
  line: seedPosition('title="Average hot nights per district"').line - 1,
  column: 7,
  expected_tag: "Figure",
}
const caption = seedPosition("<figcaption ")
const yearEdit = {
  old_string: 'year: "2024",',
  new_string: 'year: "2022",',
}

// The view-edits session's six edits, written by hand. Each source builds on
// the last, so every turn's checks pass.
function sessionSources() {
  const swap = (source: string, before: string, after: string) => {
    expect(source).toContain(before)
    return source.replace(before, after)
  }
  const statRow = swap(
    seedSource,
    `        Illustrative data
      </p>
    </>`,
    `        Illustrative data
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <Stat value="24" label="Districts" />
        <Stat value="12" label="Summers" />
        <Stat value="3" label="Zones" />
      </div>
    </>`
  )
  const sideBySide = swap(
    statRow,
    `      <CanalTrend trend={trend} />
      <ShadePattern latest={latest} />`,
    `      <div className="grid gap-x-8 md:grid-cols-2">
        <CanalTrend trend={trend} />
        <ShadePattern latest={latest} />
      </div>`
  )
  const zoneTable = swap(
    swap(
      sideBySide,
      `      </div>
      <GapSteps`,
      `      </div>
      <ZoneTable rows={rows} />
      <GapSteps`
    ),
    `function Closing() {`,
    `function ZoneTable({ rows }) {
  const average = (list, field) =>
    mean(
      list.reduce((sum, row) => sum + row[field], 0),
      list.length
    )
  const table = zones.map((zone) => {
    const early = rows.filter((row) => row.zone === zone && row.year === 2013)
    const late = rows.filter((row) => row.zone === zone && row.year === 2024)
    const first = average(early, "hotNights")
    const last = average(late, "hotNights")
    return {
      zone,
      first,
      last,
      change: Math.round((last - first) * 10) / 10,
      canopy: average(late, "canopy"),
      sites: average(late, "coolingSites"),
      density: average(late, "residentsPerHectare"),
    }
  })
  return (
    <DataTable
      label="Zone comparison"
      rows={table}
      columns={[
        { field: "zone", label: "Zone" },
        { field: "first", label: "Hot nights 2013" },
        { field: "last", label: "Hot nights 2024" },
        { field: "change", label: "Change" },
        { field: "canopy", label: "Canopy %" },
        { field: "sites", label: "Cooling sites" },
        { field: "density", label: "Residents / ha" },
      ]}
      rowKey="zone"
      sort="zone:asc"
      onSort={{ type: "sort" }}
    />
  )
}

function Closing() {`
  )
  const captions = swap(
    zoneTable,
    `<figcaption className="text-xs leading-[1.55]`,
    `<figcaption className="border-l border-solid border-[#cdc5b5] pl-3 text-[13px] italic leading-[1.55]`
  )
  const callout = swap(
    captions,
    `      </div>
    </Section>
  )
}

function CanalTrend`,
    `      </div>
      <p className="rounded-md bg-[#f3ede1] p-4 text-sm dark:bg-[#2c2a25]">
        Every number in this story comes from simulated data.
      </p>
    </Section>
  )
}

function CanalTrend`
  )
  const spacing = swap(callout, "mt-[62px]", "mt-[41px]")
  return [statRow, sideBySide, zoneTable, captions, callout, spacing]
}

describe("Story Studio author eval", () => {
  it("streams selected edits against every fixture and uses the real prompt and selection", async () => {
    const model = new MockLanguageModelV4({
      modelId: defaultModel,
      doStream: [
        call("edit_element", {
          ...headline,
          action: "set_text",
          text: "After sunset in the city",
        }),
        reply("I updated the headline."),
        call("edit_element", {
          ...canalFigure,
          action: "set_prop",
          prop: "caption",
          value: "Mean hot nights per district, 2013 to 2024.",
        }),
        reply(),
        call("edit_element", {
          ...caption,
          expected_tag: "figcaption",
          action: "set_prop",
          prop: "className",
          value:
            "text-xs leading-[1.55] text-[#625e51] dark:text-[#bcb3a0] italic",
        }),
        reply(),
        call("edit_element", {
          ...seedPosition("<DataTable"),
          expected_tag: "DataTable",
          action: "set_prop",
          prop: "label",
          value: "District heat readings",
        }),
        reply(),
        call("edit_element", {
          ...seedPosition('<p className="mt-6 inline-block text-xs'),
          expected_tag: "p",
          action: "remove",
        }),
        reply(),
        call("edit_element", {
          ...seedPosition("<h2 "),
          expected_tag: "h2",
          action: "rename",
          tag: "h3",
        }),
        reply(),
        call("read_story", { declaration: "initialState" }),
        call("edit_story", yearEdit),
        reply(),
        call("edit_element", {
          module: "lib:figure",
          line: 5,
          column: 7,
          expected_tag: "figcaption",
          action: "set_text",
          text: "Shared note",
        }),
        reply(),
        call(
          "edit_element",
          {
            ...canalFigure,
            action: "set_prop",
            prop: "title",
            value: "Nighttime heat by zone",
          },
          "title"
        ),
        call(
          "edit_element",
          {
            ...caption,
            expected_tag: "figcaption",
            action: "set_prop",
            prop: "className",
            value:
              "text-xs leading-[1.55] text-[#625e51] dark:text-[#bcb3a0] italic",
          },
          "caption"
        ),
        reply(),
      ],
    })
    const report = await runAuthorEval({ model })
    expect(report.results).toHaveLength(9)
    expect(report.toolset).toBe("direct")
    expect(Object.keys(report.tools)).not.toContain("run_view_script")
    expect(report.system).not.toContain("run_view_script")
    expect(model.doStreamCalls[0].tools?.map(({ name }) => name)).toEqual(
      expect.not.arrayContaining(["run_view_script"])
    )
    for (const result of report.results) {
      expect(
        result.checks.details.filter(({ passed }) => !passed),
        result.id
      ).toEqual([])
      expect(result.checks).toMatchObject({
        taskPassed: true,
        efficiencyPassed: true,
      })
      expect(result.stoppedBy).toBe("assistant")
    }
    const [setText, usageProp, , inline, , , unselected, shared, multi] =
      report.results
    expect(report.reasoningEffort).toBe("low")
    expect(setText.selectionContext).toContain("canSetText: true")
    expect(usageProp.selectionContext).toMatch(/Usage <Figure>.*CanalTrend/)
    expect(usageProp.selectionContext).toMatch(
      /Clicked element <figcaption>.*Figure/
    )
    expect(inline.selectionContext).toMatch(
      /Selected <DataTable>.*DistrictLookup/
    )
    expect(inline.metrics.staleErrors).toBe(0)
    expect(inline.diff[0].changes).not.toContain("Heat after dark")
    expect(unselected.selectionContext).toBeNull()
    expect(shared.selectionContext).toMatch(/Enclosing usage <Figure>.*View/)
    expect(shared.selectionContext).toMatch(/Selected <figcaption>.*lib:figure/)
    expect(shared.diff).toEqual([
      { file: "lib:figure", changes: expect.stringContaining("+ 5 |") },
    ])

    expect(multi.metrics).toMatchObject({
      editElementCalls: 2,
      readStoryCalls: 0,
      rejectedCalls: 0,
    })
    expect(multi.selectionContext).toMatch(/Usage <Figure>.*CanalTrend/)
    expect(report.system).toContain(
      "Skip read_story when this context covers the change."
    )
    expect(report.tools.edit_element).toMatchObject({
      description: expect.stringContaining("expected_tag"),
      inputSchema: { required: expect.arrayContaining(["expected_tag"]) },
    })
    expect(unselected.steps[0].toolCalls[0].output).toMatchObject({
      content: expect.stringContaining('year: "2024"'),
    })
    expect(model.doStreamCalls[0].prompt).toContainEqual(
      expect.objectContaining({
        role: "system",
        content: expect.stringContaining(
          "Skip read_story when this context covers the change."
        ),
      })
    )
    expect(model.doStreamCalls[0].prompt).toContainEqual({
      role: "user",
      content: [
        { type: "text", text: setText.prompt, providerOptions: undefined },
        {
          type: "text",
          text: setText.selectionContext,
          providerOptions: undefined,
        },
      ],
    })
    expect(model.doStreamCalls[1].prompt).toContainEqual({
      role: "tool",
      content: [
        expect.objectContaining({
          toolCallId: "edit_element",
          output: {
            type: "json",
            value: expect.objectContaining({ ok: true }),
          },
        }),
      ],
    })
    expect(model.doStreamCalls[13].prompt).toContainEqual({
      role: "tool",
      content: [
        expect.objectContaining({
          toolCallId: "read_story",
          output: {
            type: "json",
            value: expect.objectContaining({
              content: expect.stringContaining('year: "2024"'),
            }),
          },
        }),
      ],
    })
    expect(setText.steps[1]).toMatchObject({
      text: "I updated the headline.",
      reasoning: "The story tool accepted the edit.",
      finishReason: "stop",
      usage: {
        inputTokens: 32,
        outputTokens: 12,
        reasoningTokens: 2,
        cachedInputTokens: 8,
      },
    })
    expect(unselected.steps[0].toolCalls[0].outputSummary).toEqual({
      module: "View.ts0.tsx",
      startLine: expect.any(Number),
      endLine: expect.any(Number),
      totalLines: expect.any(Number),
      linesRead: expect.any(Number),
      fullRead: false,
      bytes: expect.any(Number),
      declarations: expect.any(Number),
      budget: { fuelUsed: expect.any(Number), peakMemory: expect.any(Number) },
    })
    expect(unselected.metrics.linesRead).toBeLessThan(150)
    const markdown = formatTracesMarkdown(report)
    expect(markdown).toContain("| Scenario | Task | Efficiency |")
    expect(markdown).toContain(
      "| [selected-set-text](#selected-set-text) | PASS | PASS |"
    )
    expect(markdown).toContain("### Step timeline")
    expect(markdown).toContain("#### Step 2 · stop ·")
    expect(markdown).toContain("**Assistant reply**")
    expect(markdown).toContain('"declaration": "initialState"')
    expect(markdown).toContain('"fullRead": false')
    expect(markdown).not.toContain("export function initialState()")
    expect(markdown).toMatch(
      /- \d+ \|\s*When the city can’t cool down\n\+ \d+ \|\s*After sunset in the city/
    )
    expect(markdown).toContain("### Checks")
  })

  it("keeps the complete tool error and lets the model recover", async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        call(
          "edit_element",
          {
            ...headline,
            action: "set_prop",
            prop: "className",
            value: "space-y-5",
          },
          "reject"
        ),
        call(
          "edit_element",
          { ...headline, action: "set_text", text: "After sunset in the city" },
          "recover"
        ),
        reply(),
      ],
    })
    const report = await runAuthorEval({ model, tasks: ["selected-set-text"] })
    const [result] = report.results
    expect(result.checks).toMatchObject({
      taskPassed: true,
      efficiencyPassed: false,
    })
    expect(result.metrics).toMatchObject({
      rejectedCalls: 1,
      editElementCalls: 2,
      staleErrors: 0,
    })
    const rejection = result.steps[0].toolCalls[0]
    expect(rejection).toMatchObject({
      ok: false,
      errorCode: "INVALID_CLASS",
      errorMessage: expect.stringContaining("space-y-5"),
    })
    expect(rejection.output).toMatchObject({
      error: { code: "INVALID_CLASS", line: null, column: null },
    })
    expect(formatTracesMarkdown(report)).toContain(
      `Line ${headline.line}, column ${headline.column}`
    )
    expect(model.doStreamCalls[1].prompt).toContainEqual({
      role: "tool",
      content: [
        expect.objectContaining({
          toolCallId: "reject",
          output: {
            type: "json",
            value: expect.objectContaining({
              ok: false,
              error: expect.objectContaining({
                code: rejection.errorCode,
                message: rejection.errorMessage,
              }),
            }),
          },
        }),
      ],
    })
  })

  it.each([
    {
      caption: "After sunset in the city",
      read: true,
      taskPassed: true,
      efficiencyPassed: false,
    },
    {
      caption: "Wrong headline",
      read: false,
      taskPassed: false,
      efficiencyPassed: true,
    },
  ])(
    "grades task=$taskPassed and efficiency=$efficiencyPassed independently",
    async ({ caption, read, taskPassed, efficiencyPassed }) => {
      const model = new MockLanguageModelV4({
        doStream: [
          ...(read ? [call("read_story", { declaration: "Masthead" })] : []),
          call("edit_element", {
            ...headline,
            action: "set_text",
            text: caption,
          }),
          reply(),
        ],
      })
      const {
        results: [result],
      } = await runAuthorEval({ model, tasks: ["selected-set-text"] })
      expect(result.checks).toMatchObject({ taskPassed, efficiencyPassed })
    }
  )

  it("bounds a full read in the trace and caps a turn awaiting follow-up", async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        call("read_story", { full: true }),
        call("edit_element", {
          ...headline,
          action: "set_text",
          text: "Wrong headline",
        }),
      ],
    })
    const report = await runAuthorEval({
      model,
      tasks: ["selected-set-text"],
      maxSteps: 2,
    })
    expect(model.doStreamCalls).toHaveLength(2)
    const [result] = report.results
    expect(result).toMatchObject({
      stoppedBy: "max-steps",
      checks: { taskPassed: false, efficiencyPassed: false },
      metrics: {
        totalSteps: 2,
        readStoryCalls: 1,
        fullReads: 1,
        scopedReads: 0,
        editElementCalls: 1,
      },
    })
    const fullRead = result.steps[0].toolCalls[0].outputSummary
    expect(fullRead).toMatchObject({
      fullRead: true,
      linesRead: seedSource.split("\n").length,
    })
    expect(JSON.stringify(fullRead)).not.toContain("Masthead")
    const markdown = formatTracesMarkdown(report)
    expect(markdown).toContain("Stopped at the 2-step cap")
    expect(markdown).toContain(
      "| [selected-set-text](#selected-set-text) | FAIL | FAIL |"
    )
    expect(markdown).not.toContain("export function initialState()")
  })
  it("repeats scenarios independently and summarizes outline reads without source", async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        call("read_story", {}),
        reply(),
        call("read_story", {}),
        reply(),
      ],
    })
    const report = await runAuthorEval({
      model,
      tasks: ["selected-set-text"],
      runs: 2,
    })
    expect(report.results.map(({ run }) => run)).toEqual([1, 2])
    for (const result of report.results) {
      expect(result.metrics).toMatchObject({
        readStoryCalls: 1,
        fullReads: 0,
        scopedReads: 0,
        linesRead: 0,
      })
      const call = result.steps[0].toolCalls[0]
      expect(call.output).toMatchObject({ outline: true })
      expect(call.output).not.toHaveProperty("content")
      expect(call.outputSummary).toMatchObject({
        outline: true,
        declarations: expect.any(Number),
      })
    }
    expect(formatTracesMarkdown(report)).toContain("(#selected-set-text-run-2)")
  })

  it("offers run_view_script without a preview with --tools script", async () => {
    const script = `import { commit, editView } from "ts0:view"
export async function run() {
  const edit = await editView({ old_string: "When the city can’t cool down", new_string: "After sunset in the city" })
  if (!edit.ok) {
    return edit
  }
  const saved = await commit()
  return saved.ok
}`
    const model = new MockLanguageModelV4({
      doStream: [call("run_view_script", { source: script }), reply()],
    })
    const report = await runAuthorEval({
      model,
      tasks: ["selected-set-text"],
      toolset: "script",
    })
    expect(report.toolset).toBe("script")
    expect(report.tools.run_view_script).toMatchObject({
      description: expect.not.stringContaining("ts0:preview"),
      inputSchema: { required: ["source"] },
    })
    expect(report.system).toContain('Import from "ts0:view"')
    expect(report.system).not.toContain('Import from "ts0:preview"')
    expect(model.doStreamCalls[0].tools?.map(({ name }) => name)).toContain(
      "run_view_script"
    )
    const [result] = report.results
    expect(
      result.checks.details.find(({ name }) => name === "Headline text")
    ).toMatchObject({ passed: true })
    expect(result.metrics).toMatchObject({
      viewScriptCalls: 1,
      otherToolCalls: 0,
      rejectedCalls: 0,
    })
    expect(result.steps[0].toolCalls[0].outputSummary).toMatchObject({
      ok: true,
      committed: true,
      value: true,
    })
    expect(model.doStreamCalls[1].prompt).toContainEqual({
      role: "tool",
      content: [
        expect.objectContaining({
          toolCallId: "run_view_script",
          output: {
            type: "json",
            value: expect.objectContaining({ ok: true, committed: true }),
          },
        }),
      ],
    })
    const markdown = formatTracesMarkdown(report)
    expect(markdown).toContain("- Tools **script**")
    expect(markdown).toContain("run_view_script **1**")
  })

  it("keeps the story across session turns and grades each turn and the final story", async () => {
    const sources = sessionSources()
    const model = new MockLanguageModelV4({
      doStream: sources.flatMap((source, index) => [
        call("read_story", { full: true }, `read-${index + 1}`),
        call("write_story", { source }, `write-${index + 1}`),
        reply(),
      ]),
    })
    const report = await runSessionEval({ model, runs: 1 })
    const [result] = report.results
    expect(result.turns).toHaveLength(6)
    for (const turn of result.turns) {
      expect(
        turn.checks.details.filter(({ passed }) => !passed),
        `turn ${turn.turn}`
      ).toEqual([])
      expect(turn.metrics).toMatchObject({ totalSteps: 3, writeStoryCalls: 1 })
      expect(turn.files.source).toBe(sources[turn.turn - 1])
    }
    expect(result.retained.passed).toBe(true)
    expect(result.metrics).toMatchObject({ totalSteps: 18, writeStoryCalls: 6 })
    // Turn 2 sends turn 1's messages, and each turn's assistant message has its own id.
    expect(
      model.doStreamCalls[3].prompt.filter(({ role }) => role === "user")
    ).toHaveLength(2)

    const dir = await mkdtemp(join(tmpdir(), "session-"))
    try {
      await writeSessionReport(dir, report)
      expect((await readdir(join(dir, "run-1"))).sort()).toEqual(
        [1, 2, 3, 4, 5, 6].flatMap((turn) => [
          `turn-${turn}.diff`,
          `turn-${turn}.json`,
        ])
      )
      expect(
        JSON.parse(await readFile(join(dir, "run-1", "turn-6.json"), "utf8"))
      ).toEqual({ source: sources[5], modules: {} })
      expect(
        await readFile(join(dir, "run-1", "turn-6.diff"), "utf8")
      ).toContain("+ ")
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it("fails a session turn that leaves the story unchanged", async () => {
    const model = new MockLanguageModelV4({
      doStream: Array.from({ length: 6 }, () => reply("No change.")),
    })
    const report = await runSessionEval({ model })
    const [result] = report.results
    expect(result.turns.map(({ checks }) => checks.passed)).toEqual(
      Array(6).fill(false)
    )
    expect(result.turns[5].checks.details).toContainEqual(
      expect.objectContaining({ name: "Headline unchanged", passed: true })
    )
    expect(result.retained.passed).toBe(false)
  })

  it("rejects --task with --session before it needs an API key", async () => {
    await expect(
      runAuthorEvalCli([
        "--task",
        "selected-set-text",
        "--session",
        "view-edits",
      ])
    ).rejects.toThrow("Pass --task or --session, not both.")
    await expect(runAuthorEvalCli(["--session", "unknown"])).rejects.toThrow(
      "Unknown author eval session: unknown."
    )
  })

  it("rejects an unknown --tools value before it needs an API key", async () => {
    await expect(runAuthorEvalCli(["--tools", "preview"])).rejects.toThrow(
      "--tools must be direct or script."
    )
  })
})
