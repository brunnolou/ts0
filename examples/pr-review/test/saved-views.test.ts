import { expect, it } from "vitest"
import { createPrViewStore } from "../src/runtime/view-store"
import { mockPr } from "../src/data/mock-pr"
import { PRESETS } from "../src/runtime/presets"

const create = () =>
  createPrViewStore({ source: PRESETS[0]!.source, presetId: PRESETS[0]!.id })
const edit = (store: ReturnType<typeof create>, suffix: string) => {
  const { revision, source } = store.getSnapshot()
  expect(
    store.document.commit(revision, { source: source + `\n// ${suffix}` })
  ).toBe(true)
}
function memory() {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value)
    },
  }
}

it("preserves independent drafts, saved baselines, undo and reload without changing presets", () => {
  const storage = memory()
  const store = create()
  store.restore(storage)
  edit(store, "classic draft")
  const classic = store.getSnapshot().source
  store.selectView("product-design")
  expect(store.getSnapshot().canUndo).toBe(false)
  edit(store, "product draft")
  const product = store.getSnapshot().source
  store.selectView("default")
  expect(store.getSnapshot().source).toBe(classic)
  store.undo()
  expect(store.getSnapshot().source).toBe(PRESETS[0]!.source)
  store.redo()
  store.saveAs("My review")
  const id = store.getSnapshot().activeViewId
  expect(store.getSnapshot().dirty).toBe(false)
  expect(store.getSnapshot().canUndo).toBe(false)
  edit(store, "saved draft")
  expect(store.getSnapshot().dirty).toBe(true)
  store.updateView()
  expect(store.getSnapshot().dirty).toBe(false)
  const saved = store.getSnapshot().source
  const restored = create()
  restored.restore(storage)
  expect(restored.getSnapshot().activeViewId).toBe(id)
  expect(restored.getSnapshot().source).toBe(saved)
  restored.selectView("product-design")
  expect(restored.getSnapshot().source).toBe(product)
  restored.selectView("default")
  expect(restored.getSnapshot().source).toBe(classic)
  restored.resetView()
  expect(restored.getSnapshot().source).toBe(PRESETS[0]!.source)
  restored.selectView(id)
  expect(restored.getSnapshot().source).toBe(saved)
  expect(PRESETS[0]!.source).not.toContain("classic draft")
})

it("rejects stale commits after switching, including switching back", () => {
  const store = create()
  const before = store.getSnapshot()
  store.selectView("product-design")
  store.selectView("default")
  expect(store.document.commit(before.revision, { source: "late" })).toBe(false)
})

it("ignores malformed storage and isolates repository/PR identities", () => {
  for (const raw of [
    "{",
    "null",
    JSON.stringify({ savedViews: [{ id: "default" }], drafts: {} }),
  ]) {
    const store = create()
    store.restore({ getItem: () => raw, setItem() {} })
    expect(store.getSnapshot().source).toBe(PRESETS[0]!.source)
    expect(store.getSnapshot().views).toHaveLength(3)
  }
  const storage = memory()
  const store = create()
  store.restore(storage)
  edit(store, "draft")
  for (const pr of [
    { ...mockPr, number: mockPr.number + 1 },
    { ...mockPr, repo: "other/repo" },
  ]) {
    const other = createPrViewStore({
      source: PRESETS[0]!.source,
      presetId: "default",
      pr,
    })
    other.restore(storage)
    expect(other.getSnapshot().source).toBe(PRESETS[0]!.source)
  }
  expect([...storage.values.keys()][0]).toMatch(/ts0:pr-views:1:.+:\d+$/)
})

it("discards an aborted stream on selection", async () => {
  const store = create()
  store.streamSource(PRESETS[0]!.source)
  store.selectView("product-design")
  await Promise.resolve()
  expect(store.getSnapshot().stream).toBeUndefined()
  expect(store.getSnapshot().source).toBe(PRESETS[1]!.source)
})

it("keeps invalid source drafts and tolerates unavailable storage", () => {
  const storage = memory()
  const store = create()
  store.restore(storage)
  store.setSource("export const View = () => <")
  const restored = create()
  restored.restore(storage)
  expect(restored.getSnapshot().source).toBe("export const View = () => <")
  expect(restored.getSnapshot().error).toBeDefined()
  const blocked = create()
  blocked.restore({
    getItem() {
      throw Error("blocked")
    },
    setItem() {
      throw Error("full")
    },
  })
  edit(blocked, "still editable")
  expect(blocked.getSnapshot().dirty).toBe(true)
})
