// @vitest-environment jsdom
import type { Data } from "@ts0/core"
import { createSnapshotStream, renderTree, streamTsxView } from "@ts0/react"
import type {
  ValidatedElementNode,
  ValidatedTreeNode,
  ViewStreamEvent,
} from "@ts0/react"
import type { ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterAll, describe, expect, it } from "vitest"
import { mockPr } from "../src/data/mock-pr.ts"
import {
  compilePrView,
  PR_CORE_LIMITS,
  PR_TREE_LIMITS,
  prCatalog,
  prComponents,
} from "../src/runtime/catalog.ts"
import { collectTreeClasses } from "../src/runtime/guest-tailwind.ts"
import {
  DEFAULT_PRESET_ID,
  getPresetById,
  PRESETS,
} from "../src/runtime/presets/index.ts"
import type { PresetId } from "../src/runtime/presets/index.ts"
import {
  READS_MODULE_NAME,
  readsModuleSource,
} from "../src/runtime/reads-module.ts"
import { summaryKey } from "../src/runtime/summary-key.ts"
import type { SummaryEntry } from "../src/runtime/types.ts"

type State = Record<string, any>

const summaryKeys: Record<PresetId, string> = {
  default: "",
  "product-design": summaryKey(
    "product-design",
    "product and design impact",
    mockPr.files
      .filter((file) => file.category === "ui")
      .map((file) => file.path)
  ),
  "security-audit": summaryKey(
    "security-audit",
    "security, permissions and billing risks",
    mockPr.files
      .filter((file) => file.category === "logic")
      .map((file) => file.path)
  ),
}

function ready(cached: boolean): SummaryEntry {
  return {
    status: "ready",
    data: {
      summary: "Checkout copy and caps changed.",
      bullets: ["First finding.", "Second finding."],
      cached,
      creditsCharged: cached ? 0 : 1,
      focus: "focus",
      cacheKey: "key",
    },
  }
}

function failure(code: "CREDIT_LIMIT" | "VIEW_CALL_LIMIT"): SummaryEntry {
  return { status: "error", code, message: "No summary credits remaining." }
}

function data(summaries: Record<string, SummaryEntry> = {}) {
  return { pr: mockPr, summaries } as unknown as Data
}

function elements(tree: ValidatedTreeNode): ValidatedElementNode[] {
  if (tree === null || typeof tree === "string") {
    return []
  }
  return [tree, ...tree.children.flatMap(elements)]
}

function byType(tree: ValidatedTreeNode, type: string) {
  return elements(tree).filter((node) => node.type === type)
}

function textOf(tree: ValidatedTreeNode): string {
  if (tree === null) {
    return ""
  }
  return typeof tree === "string" ? tree : tree.children.map(textOf).join("")
}

function compiled(id: PresetId) {
  const { source } = getPresetById(id)
  const start = performance.now()
  const { view } = compilePrView(source)
  const compileMs = performance.now() - start
  const { initialState, reducer } = view
  if (initialState === undefined || reducer === undefined) {
    throw new Error(`Preset ${id} must be stateful.`)
  }
  return {
    view,
    source,
    compileMs,
    initialState: initialState as unknown as (input: Data) => State,
    reducer: reducer as unknown as (
      state: State,
      action: Record<string, unknown>
    ) => State,
  }
}

const measured: Record<string, string | number>[] = []

/** Render, check budgets and classes, and record the numbers. */
function measure(
  id: PresetId,
  scenario: string,
  input: Data,
  state: State
): ValidatedTreeNode {
  const { view, source, compileMs } = compiled(id)
  const start = performance.now()
  const { tree, metrics } = view.renderWithMetrics(input, state)
  const renderMs = performance.now() - start
  const nodes = elements(tree).length
  const classes = collectTreeClasses(tree)

  expect(metrics.maxFuel).toBe(PR_CORE_LIMITS.maxFuel)
  expect(metrics.maxMemory).toBe(PR_CORE_LIMITS.maxMemory)
  expect(metrics.fuelUsed).toBeLessThan(PR_CORE_LIMITS.maxFuel / 4)
  expect(metrics.peakMemory).toBeLessThan(PR_CORE_LIMITS.maxMemory / 2)
  expect(nodes).toBeLessThan(PR_TREE_LIMITS.maxNodes / 2)

  measured.push({
    preset: id,
    scenario,
    loc: source.split("\n").length,
    fuelUsed: metrics.fuelUsed ?? 0,
    peakMemory: metrics.peakMemory ?? 0,
    nodes,
    classes: classes.size,
    compileMs: Math.round(compileMs * 10) / 10,
    renderMs: Math.round(renderMs * 10) / 10,
  })
  return tree
}

function html(tree: ValidatedTreeNode): string {
  return renderToStaticMarkup(renderTree(tree, prComponents) as ReactElement)
}

function countSelectActions(tree: ValidatedTreeNode): number {
  return byType(tree, "Button").filter(
    (button) => button.actions?.onClick?.type === "selectFile"
  ).length
}

const sortedPaths = mockPr.files.map((file) => file.path).toSorted()

afterAll(() => {
  // Run with --silent=false to see these numbers.
  console.info(
    measured
      .map((row) =>
        Object.entries(row)
          .map(([key, value]) => `${key}=${value}`)
          .join(" ")
      )
      .join("\n")
  )
})

describe("preset registry", () => {
  it("lists three presets with the default first", () => {
    expect(PRESETS.map((preset) => preset.id)).toEqual([
      "default",
      "product-design",
      "security-audit",
    ])
    expect(DEFAULT_PRESET_ID).toBe("default")
    expect(getPresetById("security-audit").label).toBe("Logic & schema audit")
    for (const preset of PRESETS) {
      expect(preset.source).toContain("export function View(data, state)")
      expect(preset.source.length).toBeLessThan(PR_CORE_LIMITS.maxSourceLength)
    }
  })
})

describe.each(PRESETS.map((preset) => preset.id))("preset %s", (id) => {
  it("compiles as a stateful view", () => {
    const { view, initialState, reducer } = compiled(id)
    expect(typeof initialState).toBe("function")
    expect(typeof reducer).toBe("function")
    expect(view.render).toBeTypeOf("function")
  })

  it("renders the pull request content within budget for each summary state", () => {
    const { initialState } = compiled(id)
    const summaryId = summaryKeys[id]
    const scenarios: [string, Record<string, SummaryEntry>][] = [
      ["no summaries", {}],
      ["ready summary", summaryId ? { [summaryId]: ready(true) } : {}],
      [
        "CREDIT_LIMIT",
        summaryId ? { [summaryId]: failure("CREDIT_LIMIT") } : {},
      ],
    ]
    for (const [scenario, summaries] of scenarios) {
      const input = data(summaries)
      const tree = measure(id, scenario, input, initialState(input))
      // The PR heading is editable; repository chrome is host-only.
      expect(byType(tree, "Ts0Logo")).toHaveLength(0)
      expect(textOf(tree)).not.toContain("ts0-dev")
      expect(textOf(tree)).toContain(mockPr.title)
      expect(textOf(tree)).toContain(`#${mockPr.number}`)
      const open = byType(tree, "Badge").find((badge) =>
        textOf(badge).includes("Open")
      )
      expect(open?.props.variant).toBe("success")
      expect(byType(open!, "Icon")[0]?.props.name).toBe("git-pull-request")
      const markup = html(tree)
      expect(markup).toContain('data-slot="badge"')
    }
  })

  it("streams without MISSING_EXPORT frames and ends with a view", async () => {
    const { source } = getPresetById(id)
    const stream = createSnapshotStream()
    const events: ViewStreamEvent[] = []
    const reading = (async () => {
      for await (const event of streamTsxView(stream.chunks, {
        catalog: prCatalog,
        data: data(),
        limits: PR_CORE_LIMITS,
        modules: { [READS_MODULE_NAME]: readsModuleSource },
        pending: "Pending",
      })) {
        events.push(event)
      }
    })()
    for (let end = 160; end < source.length; end += 160) {
      expect(stream.push(source.slice(0, end))).toBe(true)
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    stream.push(source)
    stream.end()
    await reading

    const errors = events.filter((event) => event.type === "frame-error")
    expect(
      errors.filter(
        (event) =>
          event.type === "frame-error" && event.error.code === "MISSING_EXPORT"
      )
    ).toEqual([])
    expect(errors).toEqual([])
    const frames = events.filter((event) => event.type === "frame")
    expect(frames.length).toBeGreaterThan(0)
    expect(
      frames.some(
        (event) =>
          event.type === "frame" && byType(event.tree, "Pending").length > 0
      )
    ).toBe(true)
    expect(events.at(-1)?.type).toBe("view")
  })
})

describe("default preset", () => {
  const { initialState, reducer } = compiled("default")
  const input = data()
  const start = initialState(input) as State

  it("opens on Files changed with every file in path order", () => {
    expect(start.tab).toBe("files")
    const tree = measure("default", "files tab", input, start)
    expect(byType(tree, "TabsList")[0]?.props.variant).toBe("line")
    const diffs = byType(tree, "DiffView")
    expect(diffs.map((diff) => diff.props.path)).toEqual(sortedPaths)
    expect(diffs.every((diff) => diff.props.compact)).toBe(true)
    const lock = diffs.find((diff) => diff.props.path === "package-lock.json")
    expect(lock?.props.maxLines).toBe(90)
    expect(diffs.filter((diff) => diff.props.maxLines === 50)).toHaveLength(
      mockPr.files.length - 1
    )
    // The file tree lists the same 14 files beside the diffs.
    expect(countSelectActions(tree)).toBe(mockPr.files.length)
    expect(textOf(tree)).toContain(`${mockPr.files.length} of 14 files`)
    expect(byType(tree, "Collapsible").every((node) => node.props.open)).toBe(
      true
    )
  })

  it("renders each tab within budget", () => {
    for (const tab of ["conversation", "commits", "checks", "files"]) {
      const state = reducer(start, { type: "setTab", value: tab }) as State
      expect(state.tab).toBe(tab)
      const tree = measure("default", `${tab} tab`, input, state)
      const text = textOf(tree)
      if (tab === "conversation") {
        const lines = mockPr.description.split("\n").filter(Boolean)
        for (const line of lines) {
          expect(text).toContain(line.replace(/^(## |- )/, ""))
        }
        expect(byType(tree, "h2").map(textOf)).toEqual(
          expect.arrayContaining(["Why", "What changed", "Verification"])
        )
        for (const comment of mockPr.comments) {
          expect(text).toContain(comment.body)
        }
        expect(byType(tree, "DiffView")).toHaveLength(0)
      }
      if (tab === "commits") {
        const dates = [
          ...new Set(mockPr.commits.map((commit) => commit.date.slice(0, 10))),
        ]
        expect(byType(tree, "h2").map(textOf)).toEqual(
          dates.map((date) => `Commits on ${date}`)
        )
        const copies = byType(tree, "Button").filter((button) =>
          String(button.props["aria-label"] ?? "").startsWith("Copy commit ")
        )
        expect(
          copies.map((button) => button.commands.onCommand?.payload)
        ).toEqual(mockPr.commits.map((commit) => ({ text: commit.sha })))
        expect(text).toContain(mockPr.commits[0]!.sha.slice(0, 7))
      }
      if (tab === "checks") {
        expect(text).toContain("1 failing, 1 in progress, 3 successful checks")
      }
    }
  })

  it("filters, collapses, marks viewed and selects files", () => {
    const filtered = reducer(start, {
      type: "setQuery",
      value: "Lock",
    }) as State
    expect(
      byType(measure("default", "filtered", input, filtered), "DiffView").map(
        (diff) => diff.props.path
      )
    ).toEqual(["package-lock.json"])

    const none = reducer(start, { type: "setQuery", value: "zzz" }) as State
    const empty = measure("default", "no matches", input, none)
    expect(byType(empty, "Empty")).toHaveLength(1)
    expect(textOf(empty)).toContain("No changed files match")
    expect(reducer(none, { type: "clearQuery" })).toMatchObject({ query: "" })

    const path = "src/server/billing.ts"
    const closed = reducer(start, {
      type: "setFileOpen",
      payload: { path },
      value: false,
    }) as State
    expect(closed.collapsed).toEqual([path])
    const viewed = reducer(closed, {
      type: "setViewed",
      payload: { path: "package-lock.json" },
      value: true,
    }) as State
    expect(viewed.viewed).toEqual(["package-lock.json"])
    expect(viewed.collapsed).toEqual([path, "package-lock.json"])
    const tree = measure("default", "viewed", input, viewed)
    const shut = byType(tree, "Collapsible").filter((node) => !node.props.open)
    expect(shut).toHaveLength(2)
    expect(
      byType(tree, "Checkbox").filter((box) => box.props.checked)
    ).toHaveLength(1)
    expect(textOf(tree)).toContain("1 viewed")

    const selected = reducer(
      { ...viewed, tab: "checks" },
      { type: "selectFile", payload: { path } }
    ) as State
    expect(selected).toMatchObject({ tab: "files", selected: path })
    expect(selected.collapsed).toEqual(["package-lock.json"])

    const all = reducer(start, {
      type: "collapseAll",
      payload: { paths: sortedPaths },
    }) as State
    expect(all.collapsed).toEqual(sortedPaths)
    expect(reducer(all, { type: "expandAll" })).toMatchObject({ collapsed: [] })

    const hidden = reducer(start, { type: "toggleTree" }) as State
    expect(hidden.treeOpen).toBe(false)
    const noTree = measure("default", "tree hidden", input, hidden)
    expect(countSelectActions(noTree)).toBe(0)
    expect(reducer(start, { type: "unknown" })).toEqual(start)
  })

  it("binds copy commands to the head branch", () => {
    const tree = measure("default", "files tab", input, start)
    const commands = byType(tree, "Button").map(
      (button) => button.commands.onCommand
    )
    expect(commands).toContainEqual({
      type: "copyText",
      payload: { text: mockPr.headBranch },
    })
  })
})

describe("product-design preset", () => {
  const { initialState, reducer } = compiled("product-design")
  const ui = mockPr.files.filter((file) => file.category === "ui")

  it("requests one summary of the UI files while it has none", () => {
    const input = data()
    const tree = measure(
      "product-design",
      "requesting",
      input,
      initialState(input)
    )
    const [request] = byType(tree, "SummaryRequest")
    expect(request?.props).toEqual({
      id: "product-design",
      focus: "product and design impact",
      files: ui.map((file) => file.path),
    })
    expect(byType(request!, "Skeleton").length).toBeGreaterThan(0)
  })

  it("shows the summary with its credit badge", () => {
    for (const [cached, label] of [
      [true, "cached · 0 credits"],
      [false, "1 credit charged"],
    ] as const) {
      const input = data({ [summaryKeys["product-design"]]: ready(cached) })
      const tree = measure(
        "product-design",
        `ready cached=${cached}`,
        input,
        initialState(input)
      )
      expect(byType(tree, "SummaryRequest")).toHaveLength(0)
      const text = textOf(tree)
      expect(text).toContain("Checkout copy and caps changed.")
      expect(text).toContain("First finding.")
      expect(text).toContain(label)
    }
  })

  it("explains credit and call limits in a warning", () => {
    for (const [code, title] of [
      ["CREDIT_LIMIT", "No summary credits left"],
      ["VIEW_CALL_LIMIT", "Summary limit for this view reached"],
    ] as const) {
      const input = data({ [summaryKeys["product-design"]]: failure(code) })
      const tree = measure("product-design", code, input, initialState(input))
      const [alert] = byType(tree, "Alert").filter((node) =>
        textOf(node).includes(title)
      )
      expect(alert?.props.variant).toBe("warning")
    }
  })

  it("leads with UI files and folds tests, backend and noise", () => {
    const input = data()
    const start = initialState(input) as State
    const tree = measure("product-design", "initial", input, start)
    expect(byType(tree, "DiffView").map((diff) => diff.props.path)).toEqual(
      ui.map((file) => file.path)
    )
    const text = textOf(tree)
    expect(text).toContain("Start free trial")
    expect(text).toContain("Activate usage plan")
    expect(text).toContain("5 test & snapshot files")
    expect(text).toContain("Backend & schema reference")
    expect(text).toContain(
      "3 noise files hidden (package-lock.json, package.json, tsconfig.json)"
    )

    const expanded = [
      { type: "setTestsOpen", value: true },
      { type: "setLogicOpen", value: true },
      { type: "toggleNoise" },
    ].reduce((state, action) => reducer(state, action) as State, start)
    expect(expanded).toMatchObject({
      testsOpen: true,
      logicOpen: true,
      noiseOpen: true,
    })
    const all = measure("product-design", "all expanded", input, expanded)
    expect(byType(all, "DiffView")).toHaveLength(mockPr.files.length)
    expect(textOf(all)).toContain("3 noise files shown")
    expect(reducer(expanded, { type: "toggleNoise" })).toMatchObject({
      noiseOpen: false,
    })
  })

  it("tracks reviewed UI files in the progress card", () => {
    const input = data()
    const path = ui[0]!.path
    const reviewed = reducer(initialState(input), {
      type: "setReviewed",
      payload: { path },
      value: true,
    }) as State
    expect(reviewed.reviewed).toEqual([path])
    const tree = measure("product-design", "reviewed", input, reviewed)
    expect(byType(tree, "Progress")[0]?.props.value).toBe(25)
    expect(textOf(tree)).toContain("1 of 4 UI files reviewed")

    const closed = reducer(reviewed, {
      type: "setUiOpen",
      payload: { path },
      value: false,
    }) as State
    expect(closed.closed).toEqual([path])
    const unreviewed = reducer(closed, {
      type: "setReviewed",
      payload: { path },
      value: false,
    }) as State
    expect(unreviewed.reviewed).toEqual([])
  })
})

describe("security-audit preset", () => {
  const { initialState, reducer } = compiled("security-audit")
  const logic = mockPr.files.filter((file) => file.category === "logic")

  it("requests one risk summary of the logic files", () => {
    const input = data()
    const tree = measure(
      "security-audit",
      "requesting",
      input,
      initialState(input)
    )
    const [request] = byType(tree, "SummaryRequest")
    expect(request?.props).toEqual({
      id: "security-audit",
      focus: "security, permissions and billing risks",
      files: logic.map((file) => file.path),
    })
  })

  it("shows risk bullets with the credit badge, or a warning", () => {
    const input = data({ [summaryKeys["security-audit"]]: ready(true) })
    const tree = measure("security-audit", "ready", input, initialState(input))
    expect(textOf(tree)).toContain("Second finding.")
    expect(textOf(tree)).toContain("cached · 0 credits")

    const failed = data({
      [summaryKeys["security-audit"]]: failure("CREDIT_LIMIT"),
    })
    const warned = measure(
      "security-audit",
      "CREDIT_LIMIT",
      failed,
      initialState(failed)
    )
    const [alert] = byType(warned, "Alert").filter((node) =>
      textOf(node).includes("No summary credits left")
    )
    expect(alert?.props.variant).toBe("warning")
  })

  it("isolates billing logic and the migration and hides the rest", () => {
    const input = data()
    const start = initialState(input) as State
    const tree = measure("security-audit", "initial", input, start)
    const diffs = byType(tree, "DiffView")
    expect(diffs.map((diff) => diff.props.path)).toEqual([
      "src/server/billing.ts",
      "supabase/migrations/20261201_credit_limits.sql",
    ])
    const text = textOf(tree)
    expect(text).toContain(
      "12 non-security files hidden (4 UI, 5 tests, 3 config/lock)"
    )
    // The billing reviewer's line comment sits under its file.
    expect(text).toContain(mockPr.comments[1]!.body)

    const shown = reducer(start, { type: "toggleOther" }) as State
    const opened = reducer(shown, {
      type: "setOtherFileOpen",
      payload: { path: "package-lock.json" },
      value: true,
    }) as State
    const all = measure("security-audit", "other files", input, opened)
    expect(textOf(all)).toContain("12 non-security files shown")
    expect(byType(all, "DiffView").map((diff) => diff.props.path)).toEqual([
      ...logic.map((file) => file.path),
      "package-lock.json",
    ])
    expect(
      reducer(opened, {
        type: "setOtherFileOpen",
        payload: { path: "package-lock.json" },
        value: false,
      })
    ).toMatchObject({ otherFiles: [] })
    expect(
      reducer(shown, { type: "setOtherOpen", value: false })
    ).toMatchObject({ otherOpen: false })

    const folded = reducer(start, {
      type: "setFileOpen",
      payload: { path: logic[0]!.path },
      value: false,
    }) as State
    expect(folded.closed).toEqual([logic[0]!.path])
  })

  it("tracks the checklist and signs off only when it is complete", () => {
    const input = data()
    const ids = ["rls", "race", "cap", "admin"]
    let state = initialState(input) as State
    const progress: number[] = []
    for (const checkId of ids) {
      const tree = measure(
        "security-audit",
        `checked ${progress.length}`,
        input,
        state
      )
      const signOff = byType(tree, "Button").find((button) =>
        textOf(button).includes("Sign off audit")
      )
      expect(signOff?.props.disabled).toBe(true)
      expect(
        reducer(state, { type: "signOff", payload: { total: 4 } })
      ).toMatchObject({
        signedOff: false,
      })
      progress.push(byType(tree, "Progress")[0]?.props.value as number)
      state = reducer(state, {
        type: "setCheck",
        payload: { id: checkId },
        value: true,
      }) as State
    }
    expect(progress).toEqual([0, 25, 50, 75])
    expect(state.checked).toEqual(ids)

    const complete = measure(
      "security-audit",
      "checklist complete",
      input,
      state
    )
    expect(byType(complete, "Progress")[0]?.props.value).toBe(100)
    expect(textOf(complete)).toContain("4 of 4 verified")
    const signedOff = reducer(state, {
      type: "signOff",
      payload: { total: 4 },
    }) as State
    expect(signedOff.signedOff).toBe(true)
    const done = measure("security-audit", "signed off", input, signedOff)
    const [success] = byType(done, "Alert").filter(
      (node) => node.props.variant === "success"
    )
    expect(textOf(success!)).toContain("Audit signed off")

    const unchecked = reducer(signedOff, {
      type: "setCheck",
      payload: { id: "cap" },
      value: false,
    }) as State
    expect(unchecked).toMatchObject({
      checked: ["rls", "race", "admin"],
      signedOff: false,
    })
  })
})
