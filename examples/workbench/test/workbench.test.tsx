import { isValidElement } from "react"
import {
  CatalogError,
  renderTree,
  type CatalogCommand,
  type SectionEvent,
} from "@ts0/react"
import { Ts0Error } from "@ts0/core"
import { DomError } from "@ts0/dom"
import { describe, expect, it, vi } from "vitest"
import { catalog } from "../src/catalog/workbench-catalog"
import { components } from "../src/catalog/components"
import {
  controllerSource,
  createHeadlessTriage,
  makeTurn,
} from "../src/dom/triage-scope"
import {
  compileInitialViews,
  compileRank,
  compileSlot,
  healWidgets,
  rankIncidents,
  streamWidgets,
  type HealTrace,
} from "../src/guests/programs"
import { describeError, presets, runPreset } from "../src/guests/presets"
import { rankSource, slots, widgetSources } from "../src/guests/sources"
import {
  createWorkbenchState,
  reduceWorkbench,
} from "../src/state/workbench-store"
import { triageData } from "../src/use-triage"

const base = createWorkbenchState()
const program = compileRank(rankSource)
const { data } = rankIncidents(program, base)

describe("guest formulas and catalog-backed dashboard", () => {
  it.each(slots)("compiles and validates the %s slot", (slot) => {
    const view = compileSlot(widgetSources[slot])
    expect(view.imports.some((entry) => entry.module === catalog.module)).toBe(
      true
    )
    const tree = view.render(data)
    if (tree === null || typeof tree === "string") {
      throw new Error("Expected an element tree.")
    }
    expect(tree.type).toBe("Panel")
    expect(tree.children.length).toBeGreaterThan(0)
    expect(isValidElement(renderTree(tree, components))).toBe(true)
  })

  it("uses formula weights and distinguishes filters from ranking", () => {
    const { data: exposure } = rankIncidents(program, {
      ...base,
      weights: { arrWeight: 100, slaWeight: 0, errorWeight: 0 },
    })
    const { data: degradation } = rankIncidents(program, {
      ...base,
      weights: { arrWeight: 0, slaWeight: 0, errorWeight: 100 },
    })
    expect(exposure.rows[0]).toMatchObject({
      account: "Northstar Bank",
      risk: 92,
    })
    expect(degradation.rows[0]).toMatchObject({
      account: "Northstar Bank",
      risk: 99,
    })
    expect(exposure.rows.map(({ id }) => id)).not.toEqual(
      degradation.rows.map(({ id }) => id)
    )
    const { data: result } = rankIncidents(program, {
      ...base,
      filters: {
        region: "us-east",
        tier: "enterprise",
        search: "  WEBHOOKS  ",
        status: "open",
        minRiskScore: 15,
      },
    })
    expect(result.rows.map(({ account }) => account)).toEqual(["Atlas Freight"])
    expect(
      rankIncidents(program, {
        ...base,
        filters: { ...base.filters, minRiskScore: 100 },
      }).data.rows
    ).toEqual([])
  })

  it("rounds fractional risk scores before DOM severity projection and rejects out-of-range scores", () => {
    const fractionalProgram = compileRank(`
      export function rank(input: {
        incidents: { id: string }[]
      }): { id: string; risk: number }[] {
        return input.incidents.map((incident) => ({
          id: incident.id,
          risk: 42.5,
        }))
      }
    `)
    const { data: ranked } = rankIncidents(fractionalProgram, base)
    expect(ranked.rows[0].risk).toBe(43)

    const runtime = createHeadlessTriage({ width: 700 })
    try {
      const controller = runtime.compileController(controllerSource)
      runtime.run(controller, makeTurn(null, "resize"), triageData(ranked))
      expect(
        runtime.driver.readSnapshot(runtime.pane).vars["--severity-pct"]
      ).toBe("43%")
    } finally {
      runtime.dispose()
    }

    const outOfRange = compileRank(`
      export function rank(input) {
        return [{ id: input.incidents[0].id, risk: 101 }]
      }
    `)
    expect(() => rankIncidents(outOfRange, base)).toThrow(
      "Each score needs a unique incident ID and a risk value of 0–100."
    )
  })

  it("reuses the same programs across telemetry ticks and reports per-call engine metrics", () => {
    const views = compileInitialViews()
    const active = reduceWorkbench(base, { type: "tick" })
    const later = reduceWorkbench(active, { type: "tick" })
    const instrumented = { ...program }
    const score = vi.spyOn(instrumented, "rank")
    const { data: before } = rankIncidents(instrumented, base)
    const { data: after, metrics } = rankIncidents(instrumented, later)
    expect(score).toHaveBeenCalledTimes(2)
    expect(after.rows[0].latencyMs).not.toBe(before.rows[0].latencyMs)
    expect(after.rows[0].slaRemainingMin).toBeLessThan(
      before.rows[0].slaRemainingMin
    )
    expect(after.rows[0].history).not.toEqual(before.rows[0].history)
    expect(after.rows.find(({ status }) => status === "resolved")).toEqual(
      before.rows.find(({ status }) => status === "resolved")
    )
    expect(views.inspector.view.render(after)).not.toEqual(
      views.inspector.view.render(before)
    )
    expect(views.kpis.view.render(after)).not.toEqual(
      views.kpis.view.render(before)
    )
    expect(metrics.fuelUsed).toBeGreaterThan(0)
    expect(metrics.fuelUsed).toBeLessThanOrEqual(metrics.maxFuel)
    expect(metrics.peakMemory).toBeGreaterThan(0)
    expect(metrics.peakMemory).toBeLessThanOrEqual(metrics.maxMemory)
    expect(program.imports).toEqual([])
  })

  it.each([
    ["<Heading title={42} />", "INVALID_PROP"],
    ["<Heading />", "INVALID_PROP"],
    ["<MetricGrid><Text>Unexpected</Text></MetricGrid>", "INVALID_PROP"],
    [
      '<ActionButton label="Go" variant="primary" onCommand={{ type: "unknown" }} />',
      "UNKNOWN_COMMAND",
    ],
    [
      '<ActionButton label="Go" variant="primary" onCommand={{ type: "assignOwner", payload: { id: "INC-1428", owner: "unknown" } }} />',
      "INVALID_PROP",
    ],
    ['<Link label="Untrusted" href="/\\\\example.test" />', "INVALID_PROP"],
  ])("rejects %s with %s", (source, code) => {
    expect(() =>
      compileSlot(`export function View() { return ${source} }`).render(data)
    ).toThrow(expect.objectContaining({ code }))
  })

  it("bridges callbacks to the host reducer and preserves telemetry on undo", () => {
    let state = base
    const view = compileSlot(`
      export function View(data) {
        return <ActionButton label="Mitigate" variant="primary"
          onCommand={{ type: "mitigateIncident", payload: { id: data.selectedId } }} />
      }
    `)
    const onCommand = vi.fn((command: CatalogCommand<typeof catalog>) => {
      state = reduceWorkbench(state, { type: "command", command })
    })
    const tree = view.render(data)
    const button = renderTree(tree, components, { onCommand })
    expect(onCommand).not.toHaveBeenCalled()
    if (!isValidElement<{ onCommand: () => void }>(button)) {
      throw new Error("Expected an action button.")
    }
    button.props.onCommand()
    expect(onCommand).toHaveBeenCalledExactlyOnceWith(
      { type: "mitigateIncident", payload: { id: base.selectedId } },
      { node: tree, prop: "onCommand" }
    )
    expect(state.incidents[0].status).toBe("mitigating")
    expect(state.audit[0].label).toContain("mitigation")
    state = reduceWorkbench(state, { type: "tick" })
    const { errorRate } = state.incidents[0]
    state = reduceWorkbench(state, { type: "undo" })
    expect(state.incidents[0]).toMatchObject({ status: "open", errorRate })
    expect(state.tick).toBe(1)
  })

  it("supports scenario, assignment, escalation, pin, clear, reset, and reset undo", () => {
    let state = reduceWorkbench(base, { type: "scenario", scenario: "outage" })
    expect(state.filters.region).toBe("us-east")
    const commands: CatalogCommand<typeof catalog>[] = [
      { type: "selectIncident", payload: { id: "INC-1426" } },
      {
        type: "assignOwner",
        payload: { id: "INC-1426", owner: "Nadia Patel" },
      },
      { type: "escalateIncident", payload: { id: "INC-1426" } },
      { type: "togglePin", payload: { id: "INC-1426" } },
      { type: "applyFilter", payload: { region: "eu-west" } },
      { type: "clearFilters" },
    ]
    for (const command of commands) {
      state = reduceWorkbench(state, { type: "command", command })
    }
    expect(state.selectedId).toBe("INC-1426")
    expect(state.incidents[2]).toMatchObject({
      owner: "Nadia Patel",
      severity: "critical",
      pinned: true,
    })
    expect(state.filters.region).toBe("all")
    const reset = reduceWorkbench(state, { type: "reset" })
    expect(reset.incidents[2]).toEqual(base.incidents[2])
    expect(reset.filters.region).toBe("us-east")
    expect(reduceWorkbench(reset, { type: "undo" }).incidents[2]).toEqual(
      state.incidents[2]
    )
    expect(
      reduceWorkbench(state, {
        type: "command",
        command: { type: "focusCritical" },
      }).selectedId
    ).toBe("INC-1428")
  })
})

async function collectSections(source: typeof widgetSources, delay = 0) {
  const events: SectionEvent[] = []
  for await (const event of streamWidgets(source, data, delay)) {
    events.push(event)
  }
  return events
}

describe("widget delivery", () => {
  it("streams the other slots before the suspended overview after a stalled replay", async () => {
    vi.useFakeTimers()
    try {
      const delivery = collectSections(widgetSources, 100)
      await vi.advanceTimersByTimeAsync(100)
      vi.advanceTimersByTime(10_000)
      await vi.runAllTimersAsync()
      const events = await delivery
      expect(events[0]).toEqual({ type: "layout", slots })
      expect(events.slice(1)).toMatchObject([
        { type: "section", id: "queue" },
        { type: "section", id: "breakdown" },
        { type: "section", id: "inspector" },
        { type: "section", id: "kpis" },
      ])
      for (const event of events) {
        if (event.type === "section") {
          expect(event.view.render(data)).toEqual(event.tree)
        }
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it("emits a rejected section and continues streaming the other slots", async () => {
    const source = {
      ...widgetSources,
      kpis: "export function View() { return <Heading title={4} /> }",
    }
    const events = await collectSections(source)
    expect(events[1]).toMatchObject({
      type: "section-error",
      id: "kpis",
      error: { code: "INVALID_PROP", category: "catalog" },
    })
    expect(events.slice(2).every(({ type }) => type === "section")).toBe(true)
  })

  it("passes feedback to attempt two and accepts the healed slot", async () => {
    const trace: HealTrace[] = []
    const result = await healWidgets(widgetSources, data, {
      onTrace: (event) => trace.push(event),
    })
    expect(result.errors.size).toBe(0)
    expect([...result.resolved.keys()]).toEqual(slots)
    expect(
      trace
        .slice(0, 4)
        .map(({ slot, attempt, status }) => [slot, attempt, status])
    ).toEqual(slots.map((slot) => [slot, 1, "generating"]))
    expect(trace.filter(({ slot }) => slot === "kpis")).toEqual([
      { slot: "kpis", attempt: 1, status: "generating" },
      {
        slot: "kpis",
        attempt: 1,
        status: "rejected",
        error: {
          code: "INVALID_PROP",
          category: "catalog",
          message: expect.stringContaining('"value"'),
          span: { line: 1, column: 33 },
        },
      },
      { slot: "kpis", attempt: 2, status: "generating" },
      { slot: "kpis", attempt: 2, status: "accepted" },
    ])
    expect(result.resolved.get("kpis")?.tree).toEqual(
      compileSlot(widgetSources.kpis).render(data)
    )
  })
})

describe("bounded sandbox rejection fixtures", () => {
  it.each(presets)("$target rejects $label with $code", (preset) => {
    const execute = () => runPreset(preset, triageData(data))
    const errorType = { core: Ts0Error, react: CatalogError, dom: DomError }[
      preset.target
    ]
    expect(execute).toThrow(errorType)
    expect(execute).toThrow(expect.objectContaining({ code: preset.code }))
    try {
      execute()
    } catch (error) {
      expect(describeError(error)).toMatchObject({
        code: preset.code,
        family: errorType.name,
      })
    }
    expect(compileInitialViews().kpis.view.render(data)).toMatchObject({
      type: "Panel",
    })
  })

  it("adjusts compiler diagnostics to the editor's original source", () => {
    expect(() =>
      compileSlot("export function View() {\n  return <MissingWidget />\n}")
    ).toThrow(
      expect.objectContaining({
        code: "UNKNOWN_IDENTIFIER",
        span: { line: 2, column: 11 },
      })
    )
  })
})
