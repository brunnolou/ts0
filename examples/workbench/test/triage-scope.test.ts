import { DomError, normalizeDomEvent } from "@ts0/dom"
import { describe, expect, it, vi } from "vitest"
import {
  controllerSource,
  createHeadlessTriage,
  keyboardEvent,
  makeTurn,
  replayTriage,
} from "../src/dom/triage-scope"

const data = {
  event: null,
  rows: [
    { id: "INC-1", risk: 89, slaRemainingMin: 12 },
    { id: "INC-2", risk: 56, slaRemainingMin: 78 },
  ],
  selectedId: "INC-1",
}

describe("scoped triage controller", () => {
  it("rejects guest capability imports from the host entry", () => {
    const runtime = createHeadlessTriage()
    try {
      expect(() =>
        runtime.compileController(
          'import { measure } from "@ts0/dom"\nexport const step = () => measure("triage")'
        )
      ).toThrow(expect.objectContaining({ code: "UNKNOWN_IMPORT" }))
    } finally {
      runtime.dispose()
    }
  })

  it.each([
    [400, "compact", "3"],
    [510, "comfortable", "5"],
    [700, "wide", "6"],
  ] as const)("projects %ipx as %s", (width, density, cols) => {
    const runtime = createHeadlessTriage()
    const program = runtime.compileController(controllerSource)
    runtime.driver.setMetrics(runtime.pane, { width })
    const result = runtime.run(program, makeTurn(null, "resize"), data)
    expect(result.snapshot.state).toMatchObject({ width, density })
    expect(runtime.driver.readSnapshot(runtime.pane)).toMatchObject({
      attrs: { "data-density": density },
      vars: {
        "--pane-cols": cols,
        "--severity-pct": "89%",
        "--sla-pct": "10%",
      },
    })
    runtime.dispose()
  })

  it.each([
    ["j", "INC-2", "selectIncident"],
    ["k", "INC-1", "selectIncident"],
    ["Enter", "INC-1", "inspectIncident"],
    ["e", "INC-1", "escalateIncident"],
    ["c", "", "clearFilters"],
  ])(
    "handles %s with an admitted intent, cancellation and commands",
    (key, id, type) => {
      const runtime = createHeadlessTriage({ width: 650 })
      const program = runtime.compileController(controllerSource)
      const rows = new Map(
        data.rows.map((row) => [row.id, runtime.driver.createNode()])
      )
      runtime.syncRows(rows)
      const preventDefault = vi.fn()
      const event = keyboardEvent(key)
      const result = runtime.run(
        program,
        makeTurn(event, undefined, preventDefault),
        { ...data, event }
      )
      expect(result.snapshot.effects).toEqual([{ type, id }])
      expect(result.snapshot.prevented).toBe(true)
      expect(preventDefault).toHaveBeenCalledOnce()
      expect(runtime.driver.announcements).toHaveLength(1)
      if (key === "c") {
        expect(result.snapshot.commands).toEqual([
          { type: "announce", text: "Queue filters cleared" },
        ])
      } else {
        const expectedText =
          key === "e"
            ? `Escalation requested for ${id}`
            : key === "Enter"
              ? `Inspecting ${id}`
              : `Selected ${id}`
        expect(runtime.driver.focusedNode).toBe(rows.get(id))
        expect(runtime.driver.scrolledNode).toBe(rows.get(id))
        expect(result.snapshot.commands).toEqual([
          { type: "focus", ref: id },
          { type: "scrollIntoView", ref: id },
          { type: "announce", text: expectedText },
        ])
      }
      runtime.dispose()
    }
  )

  it("does not consume modified keys and can clear an empty queue", () => {
    const runtime = createHeadlessTriage()
    const program = runtime.compileController(controllerSource)
    const event = normalizeDomEvent({
      type: "keydown",
      key: "j",
      ctrlKey: true,
      cancelable: true,
    })
    const preventDefault = vi.fn()
    expect(
      runtime.run(program, makeTurn(event, undefined, preventDefault), {
        ...data,
        event,
      }).snapshot.commands
    ).toEqual([])
    expect(preventDefault).not.toHaveBeenCalled()
    const clear = keyboardEvent("c")
    expect(
      runtime.run(program, makeTurn(clear), { ...data, event: clear, rows: [] })
        .snapshot.effects
    ).toEqual([{ type: "clearFilters", id: "" }])
    runtime.dispose()
  })

  it("does not flush rejected projections or consume denied events", () => {
    const runtime = createHeadlessTriage({ width: 700 })
    const program = runtime.compileController(controllerSource)
    runtime.run(program, makeTurn(null), data)
    const before = runtime.driver.readSnapshot(runtime.pane)
    const invalid = runtime.compileController(
      controllerSource.replace(
        '"--pane-cols": state.density === "compact" ? 3 : state.density === "comfortable" ? 5 : 6',
        '"--pane-cols": 999'
      )
    )
    expect(() => runtime.run(invalid, makeTurn(null), data)).toThrowError(
      expect.objectContaining({ code: "INVALID_PATCH" })
    )
    expect(runtime.driver.readSnapshot(runtime.pane)).toEqual(before)
    const preventDefault = vi.fn()
    const event = keyboardEvent("j")
    expect(() =>
      runtime.run(
        program,
        { ...makeTurn(event, undefined, preventDefault), allowedIntents: [] },
        { ...data, event }
      )
    ).toThrow(DomError)
    expect(preventDefault).not.toHaveBeenCalled()
    expect(runtime.driver.announcements).toEqual([])
    runtime.dispose()
  })

  it("reports step envelope failures at the scope's policy path", () => {
    const runtime = createHeadlessTriage()
    try {
      const program = runtime.compileController(
        "export const step = () => ({ effects: [] })"
      )
      expect(() => runtime.run(program, makeTurn(null), data)).toThrow(
        expect.objectContaining({
          code: "INVALID_STATE",
          phase: "step",
          path: ["state"],
        })
      )
    } finally {
      runtime.dispose()
    }
  })

  it("replays measurements, normalized turns, states, views, commands, intents and driver traces", () => {
    const runtime = createHeadlessTriage({ width: 840 })
    const program = runtime.compileController(controllerSource)
    runtime.syncRows(
      new Map(data.rows.map(({ id }) => [id, runtime.driver.createNode()]))
    )
    const init = runtime.run(program, makeTurn(null), data)
    runtime.driver.setMetrics(runtime.pane, { width: 430, clientWidth: 425 })
    const resize = runtime.run(program, makeTurn(null, "resize"), data)
    const key = keyboardEvent("j")
    const select = runtime.run(program, makeTurn(key), { ...data, event: key })
    expect(resize.snapshot.trace).toContainEqual(
      expect.objectContaining({ op: "patch", revisionId: 2, ref: "triage" })
    )
    const replay = replayTriage(controllerSource, [resize, select])
    expect(replay).toHaveLength(5)
    expect(replay.every(({ matches }) => matches)).toBe(true)
    expect(
      replay.find(({ label }) => label === "Driver trace")?.replayed
    ).toContain('"ref": "INC-2"')
    expect(runtime.driver.trace.map(({ op }) => op)).toEqual([
      "measure",
      "patch",
      "measure",
      "patch",
      "measure",
      "patch",
      "focus",
      "scrollIntoView",
      "announce",
    ])
    const changed = replayTriage(
      controllerSource.replace('"Selected "', '"Focused "'),
      [init, resize, select]
    )
    expect(
      changed.filter(({ matches }) => !matches).map(({ label }) => label)
    ).toEqual(["Commands / cancellation", "Driver trace"])
    runtime.dispose()
  })

  it("rounds and clamps fractional risk scores before projecting --severity-pct", () => {
    const runtime = createHeadlessTriage({ width: 700 })
    try {
      const program = runtime.compileController(controllerSource)
      runtime.run(program, makeTurn(null, "resize"), {
        ...data,
        rows: [
          { id: "INC-1", risk: 42.5, slaRemainingMin: 12 },
          { id: "INC-2", risk: 56, slaRemainingMin: 78 },
        ],
      })
      expect(
        runtime.driver.readSnapshot(runtime.pane).vars["--severity-pct"]
      ).toBe("43%")
    } finally {
      runtime.dispose()
    }
  })
})
