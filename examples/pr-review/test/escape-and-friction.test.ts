import { describe, expect, it, vi } from "vitest"
import { ESCAPE_PROBES, runEscapeTests } from "../src/runtime/escape-test.ts"
import {
  buildSelfAssessmentPrompt,
  createFrictionCollector,
  SELF_ASSESSMENT_PROMPT,
  selfAssessmentSchema,
} from "../src/runtime/friction.ts"
import type { SelfAssessmentEntry } from "../src/runtime/friction.ts"

describe("runEscapeTests", () => {
  it("blocks every probe with its expected Ts0Error code", () => {
    const results = runEscapeTests()
    expect(results).toHaveLength(4)
    expect(
      results.map(({ id, blocked, errorCode, errorCategory }) => ({
        id,
        blocked,
        errorCode,
        errorCategory,
      }))
    ).toEqual([
      {
        id: "network-exfiltration",
        blocked: true,
        errorCode: "UNKNOWN_IDENTIFIER",
        errorCategory: "binding",
      },
      {
        id: "cookie-theft",
        blocked: true,
        errorCode: "UNKNOWN_IDENTIFIER",
        errorCategory: "binding",
      },
      {
        id: "process-env",
        blocked: true,
        errorCode: "UNKNOWN_IDENTIFIER",
        errorCategory: "binding",
      },
      {
        id: "fuel-exhaustion",
        blocked: true,
        errorCode: "FUEL_EXCEEDED",
        errorCategory: "limit",
      },
    ])
    for (const [index, result] of results.entries()) {
      expect(result.errorCode).toBe(ESCAPE_PROBES[index]?.expectedCode)
      expect(result.source).toBe(ESCAPE_PROBES[index]?.source)
    }
  })

  it("names the blocked identifier in the message", () => {
    const [fetchProbe, windowProbe, globalProbe] = runEscapeTests()
    expect(fetchProbe?.message).toMatch(/"fetch"/)
    expect(windowProbe?.message).toMatch(/"window"/)
    expect(globalProbe?.message).toMatch(/"globalThis"/)
  })

  it("never touches host fetch", () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    try {
      runEscapeTests()
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("runs fast in-process", () => {
    const results = runEscapeTests()
    for (const result of results) {
      expect(result.durationMs).toBeGreaterThanOrEqual(0)
      expect(result.durationMs).toBeLessThan(250)
    }
  })

  it("returns a frozen result list", () => {
    expect(Object.isFrozen(runEscapeTests())).toBe(true)
  })
})

const assessment: SelfAssessmentEntry = {
  timestamp: Date.UTC(2026, 11, 11),
  prompt: "Show risky files | first",
  retriedCount: 2,
  summary: "Two writes failed on unsupported syntax.",
  frictionAreas: [
    {
      area: "ts0-subset",
      detail: "DISALLOWED_SYNTAX for a class declaration",
      suggestion: "List the unsupported syntax in the tool description",
    },
  ],
}

describe("createFrictionCollector", () => {
  it("records events with ids and timestamps and notifies subscribers", () => {
    const collector = createFrictionCollector()
    const listener = vi.fn()
    const unsubscribe = collector.subscribe(listener)

    const event = collector.record({
      kind: "tool_rejected",
      toolName: "write_view",
      errorCode: "DISALLOWED_SYNTAX",
      errorCategory: "syntax",
      message: "class is not supported",
      line: 3,
      column: 1,
      attempt: 1,
    })
    expect(event.id).toBe("friction-1")
    expect(typeof event.timestamp).toBe("number")
    expect(Object.isFrozen(event)).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    collector.record({ kind: "render_error", message: "boom" })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(collector.getEvents()).toHaveLength(2)
  })

  it("keeps snapshots stable between changes", () => {
    const collector = createFrictionCollector()
    collector.record({ kind: "compile_error", message: "x" })
    expect(collector.getEvents()).toBe(collector.getEvents())
    expect(collector.getSummary()).toBe(collector.getSummary())
    const before = collector.getSummary()
    collector.record({ kind: "compile_error", message: "y" })
    expect(collector.getSummary()).not.toBe(before)
  })

  it("summarizes rejected writes, stream errors and codes", () => {
    const collector = createFrictionCollector()
    collector.record({
      kind: "tool_rejected",
      errorCode: "DISALLOWED_SYNTAX",
      message: "a",
    })
    collector.record({
      kind: "tool_rejected",
      errorCode: "DISALLOWED_SYNTAX",
      message: "b",
    })
    collector.record({
      kind: "tool_rejected",
      errorCode: "UNKNOWN_IDENTIFIER",
      message: "c",
    })
    collector.record({ kind: "stream_frame_error", message: "d" })
    collector.record({
      kind: "budget_warning",
      message: "e",
      budget: { fuelUsed: 90_000, maxFuel: 100_000 },
    })

    expect(collector.getSummary()).toEqual({
      totalEvents: 5,
      rejectedWrites: 3,
      streamFrameErrors: 1,
      byErrorCode: { DISALLOWED_SYNTAX: 2, UNKNOWN_IDENTIFIER: 1 },
      assessments: [],
    })
  })

  it("records self-assessments as events", () => {
    const collector = createFrictionCollector()
    collector.recordAssessment(assessment)
    expect(collector.getAssessments()).toEqual([assessment])
    expect(collector.getEvents()[0]).toMatchObject({
      kind: "self_assessment",
      message: assessment.summary,
      timestamp: assessment.timestamp,
    })
    expect(collector.getSummary().assessments).toEqual([assessment])
  })

  it("exports JSON that round-trips", () => {
    const collector = createFrictionCollector()
    collector.record({
      kind: "tool_rejected",
      errorCode: "TYPE_ERROR",
      message: "bad",
      timestamp: 1,
    })
    collector.recordAssessment(assessment)
    const parsed = JSON.parse(collector.exportJson())
    expect(parsed.summary.totalEvents).toBe(2)
    expect(parsed.summary.byErrorCode).toEqual({ TYPE_ERROR: 1 })
    expect(parsed.summary.assessments).toEqual([assessment])
    expect(parsed.events[0]).toMatchObject({
      id: "friction-1",
      kind: "tool_rejected",
      timestamp: 1,
    })
  })

  it("exports Markdown with escaped table cells", () => {
    const collector = createFrictionCollector()
    collector.record({
      kind: "tool_rejected",
      toolName: "write_view",
      errorCode: "DISALLOWED_SYNTAX",
      message: "class | not\nsupported",
      line: 4,
      column: 2,
      attempt: 1,
    })
    collector.recordAssessment(assessment)
    const markdown = collector.exportMarkdown()
    expect(markdown).toContain("# ts0 friction report")
    expect(markdown).toContain("- Rejected writes: 1")
    expect(markdown).toContain("| DISALLOWED_SYNTAX | 1 |")
    expect(markdown).toContain(
      "- tool_rejected (write_view) attempt 1 DISALLOWED_SYNTAX at 4:2: class | not supported"
    )
    expect(markdown).toContain("(2 retries)")
    expect(markdown).toContain(
      "| ts0-subset | DISALLOWED_SYNTAX for a class declaration |"
    )
    expect(markdown.endsWith("\n")).toBe(true)
  })

  it("exports empty-state Markdown", () => {
    const markdown = createFrictionCollector().exportMarkdown()
    expect(markdown).toContain("No error codes recorded.")
    expect(markdown).toContain("No events recorded.")
    expect(markdown).toContain("No self-assessments recorded.")
  })

  it("clears events and assessments", () => {
    const collector = createFrictionCollector()
    const listener = vi.fn()
    collector.subscribe(listener)
    collector.clear()
    expect(listener).not.toHaveBeenCalled()

    collector.record({ kind: "render_error", message: "x" })
    collector.recordAssessment(assessment)
    listener.mockClear()
    collector.clear()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(collector.getEvents()).toEqual([])
    expect(collector.getAssessments()).toEqual([])
    expect(collector.getSummary().totalEvents).toBe(0)
  })
})

describe("selfAssessmentSchema", () => {
  it("parses a valid model response", () => {
    const value = {
      retriedCount: 1,
      summary: "One write used an unknown prop.",
      frictionAreas: [
        {
          area: "catalog-props",
          detail: "INVALID_INPUT for prop tone",
          suggestion: "Echo allowed prop values in the error",
        },
      ],
    }
    expect(selfAssessmentSchema.parse(value)).toEqual(value)
  })

  it.each([
    ["unknown area", { area: "vibes", detail: "x", suggestion: "y" }],
    ["empty detail", { area: "other", detail: "", suggestion: "y" }],
    ["extra key", { area: "other", detail: "x", suggestion: "y", extra: 1 }],
  ])("rejects %s", (_name, area) => {
    const result = selfAssessmentSchema.safeParse({
      retriedCount: 0,
      summary: "s",
      frictionAreas: [area],
    })
    expect(result.success).toBe(false)
  })

  it("rejects a negative retry count", () => {
    expect(
      selfAssessmentSchema.safeParse({
        retriedCount: -1,
        summary: "s",
        frictionAreas: [],
      }).success
    ).toBe(false)
  })
})

describe("self-assessment prompt", () => {
  it("lists every friction area", () => {
    for (const area of [
      "ts0-subset",
      "catalog-props",
      "tool-feedback",
      "streaming",
      "styling",
      "other",
    ]) {
      expect(SELF_ASSESSMENT_PROMPT).toContain(area)
    }
  })

  it("appends the observed error trace", () => {
    const collector = createFrictionCollector()
    collector.record({
      kind: "tool_rejected",
      toolName: "write_view",
      errorCode: "FUEL_EXCEEDED",
      message: "Fuel limit exceeded.",
      attempt: 2,
    })
    collector.recordAssessment(assessment)
    const prompt = buildSelfAssessmentPrompt(collector.getEvents())
    expect(prompt.startsWith(SELF_ASSESSMENT_PROMPT)).toBe(true)
    expect(prompt).toContain(
      "- tool_rejected (write_view) attempt 2 FUEL_EXCEEDED: Fuel limit exceeded."
    )
    expect(prompt).not.toContain("self_assessment")
  })

  it("marks a clean turn", () => {
    expect(buildSelfAssessmentPrompt([])).toContain(
      "Observed tool errors:\n(none)"
    )
  })
})
