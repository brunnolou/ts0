import { renderTree } from "@ts0/react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { components } from "../src/catalog"
import { persist, restore, storageKey } from "../src/storage"
import { createStory, seedSource } from "../src/story"

const counter = `
  export const initialState = ({ datasets }) => ({
    count: datasets.milestones.length,
    seen: [],
  })
  export const reducer = (state, action) => ({
    count: state.count + 1,
    seen: [...state.seen, action.value ?? action.type],
  })
  export const View = (_data, state) => <p>{String(state.seen.length)}</p>
`

describe("guest state admission", () => {
  it.each([
    [
      "export const initialState = () => ({})",
      "<p />",
      "MISSING_EXPORT",
      'must export "reducer"',
    ],
    [
      "export const reducer = (state) => state",
      "<p />",
      "MISSING_EXPORT",
      'must export "initialState"',
    ],
    [
      "",
      '<div><Button onClick={{type: "advance"}}>Advance</Button></div>',
      "INVALID_STATE_EXPORTS",
      "Views with action handlers",
    ],
  ])(
    "requires the reducer pair for %s and %s",
    async (exports, view, code, message) => {
      const story = await createStory("export const View = () => <p />")
      const accepted = story.read()
      await expect(
        story.write(`${exports}\nexport const View = () => ${view}`)
      ).resolves.toMatchObject({
        ok: false,
        error: {
          code,
          message: expect.stringMatching(
            new RegExp(`${message}.*initialState and reducer`)
          ),
        },
      })
      expect(story.read()).toBe(accepted)
      expect(accepted.state).toEqual({})
    }
  )

  it.each([
    ["return null.x", "TYPE_ERROR"],
    ["return []", "INVALID_STATE"],
    ["return { text: 'é'.repeat(8192) }", "INVALID_STATE"],
    ["return { text: 'a'.repeat(65537) }", "MEMORY_LIMIT"],
    [
      `const items = "x".repeat(512).split("")
       let count = 0
       for (const outer of items) {
         for (const inner of items) {
           count = count + 1
         }
       }
       return { count }`,
      "FUEL_EXCEEDED",
    ],
  ])(
    "keeps the previous story after reducer failure %s",
    async (body, code) => {
      const story = await createStory(`
      export const initialState = () => ({ count: 0 })
      export function reducer(state, action) {
        if (action.type === "fail") {
          ${body}
        }
        return { count: state.count + 1 }
      }
      export const View = (_data, state) => <p>{state.count}</p>
    `)
      const accepted = story.read()
      const publish = vi.fn()
      story.subscribe(publish)
      await expect(
        story.dispatch(accepted.revision, { type: "fail" })
      ).resolves.toMatchObject({ ok: false, error: { code } })
      expect(story.read()).toBe(accepted)
      expect(publish).not.toHaveBeenCalled()
      await expect(
        story.dispatch(accepted.revision, { type: "advance" })
      ).resolves.toEqual({ ok: true })
      expect(story.read().state).toEqual({ count: 1 })
      expect(publish).toHaveBeenCalledTimes(1)
    }
  )

  it("uses JSON semantics on initial and reduced state and after restore", async () => {
    const source = `
      function shared() {
        const array = [1]
        return { a: array, b: array, zero: -0, omitted: undefined }
      }
      export const initialState = () => shared()
      export const reducer = (state) => ({ ...shared(), stepped: true })
      export const View = (_data, state) => String(state.a === state.b)
    `
    const story = await createStory(source)
    expect(story.read().tree).toBe("false")
    expect(Object.is(story.read().state.zero, 0)).toBe(true)
    await story.dispatch(story.read().revision, { type: "advance" })
    const accepted = story.read()
    expect(accepted.tree).toBe("false")
    expect(accepted.state.a).not.toBe(accepted.state.b)
    expect(accepted.state).toEqual({ a: [1], b: [1], zero: 0, stepped: true })
    expect(Object.isFrozen(accepted.state)).toBe(true)
    expect(Object.isFrozen(accepted.state.a)).toBe(true)
    const restored = await createStory(
      source,
      JSON.parse(JSON.stringify(accepted.state))
    )
    expect(restored.read()).toMatchObject({
      state: accepted.state,
      tree: accepted.tree,
    })
  })

  it("admits saved state through core before applying Story's storage checks", async () => {
    const getter = vi.fn(() => 1)
    const unsafe = Object.defineProperty({}, "count", {
      get: getter,
      enumerable: true,
    })
    await expect(createStory(counter, unsafe)).rejects.toMatchObject({
      code: "UNSAFE_DATA",
    })
    expect(getter).not.toHaveBeenCalled()
    await expect(createStory(counter, [])).rejects.toMatchObject({
      code: "INVALID_STATE",
      message: expect.stringContaining("plain JSON object"),
    })
    await expect(
      createStory(counter, { text: "é".repeat(8_192) })
    ).rejects.toMatchObject({
      code: "INVALID_STATE",
      message: expect.stringContaining("16 KiB"),
    })
  })

  it("serializes rapid actions, preserves state on rejected edits and drops stale callbacks", async () => {
    const story = await createStory(counter)
    const initial = story.read()
    const { revision } = initial
    await Promise.all([
      story.dispatch(revision, { type: "first" }),
      story.dispatch(revision, { type: "second" }),
      story.dispatch(revision, { type: "third" }),
    ])
    const accepted = story.read()
    expect(accepted.state).toEqual({
      count: 7,
      seen: ["first", "second", "third"],
    })
    await expect(
      story.edit({
        edits: [{ old_string: "<p>", new_string: "<p className={42}>" }],
      })
    ).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_PROP" },
    })
    expect(story.read()).toBe(accepted)
    await story.dispatch(revision, { type: "still current" })
    expect(story.read().state.count).toBe(8)

    const edit = story.edit({
      edits: [
        {
          old_string: "datasets.milestones.length",
          new_string: "2",
        },
      ],
    })
    const stale = story.dispatch(revision, { type: "stale" })
    await expect(edit).resolves.toEqual({ ok: true, kept: true })
    await expect(stale).resolves.toBeUndefined()
    const next = story.read()
    expect(next.state).toEqual({
      count: 8,
      seen: ["first", "second", "third", "still current"],
    })
    expect(next.revision).not.toBe(revision)

    await story.dispatch(next.revision, { type: "advance" })
    expect(story.read().state.count).toBe(9)
    await expect(story.write(next.source)).resolves.toEqual({ ok: true })
    expect(story.read().state).toEqual({ count: 2, seen: [] })
    await expect(
      story.dispatch(next.revision, { type: "also stale" })
    ).resolves.toBeUndefined()
  })

  it("reports invalid callback input before dispatch and accepts the next valid value", async () => {
    const story = await createStory(
      counter.replace(
        "<p>{String(state.seen.length)}</p>",
        `<Select value="2017" open={false} query=""
          onValueChange={{ type: "select" }}
          onOpenChange={{ type: "open" }}
          onQueryChange={{ type: "query" }}
        />`
      )
    )
    const accepted = story.read()
    const dispatch = vi.fn((action: Parameters<typeof story.dispatch>[1]) => {
      void story.dispatch(accepted.revision, action)
    })
    const report = vi.fn()
    let invoke!: (value: string) => void
    const capture = ({
      onValueChange,
    }: {
      onValueChange: (value: string) => void
    }) => {
      invoke = onValueChange
      return null
    }
    renderToStaticMarkup(
      renderTree(
        accepted.tree,
        { ...components, Select: capture },
        { onAction: dispatch, onError: report }
      )
    )
    invoke("x".repeat(4097))
    expect(report).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "INVALID_ACTION_INPUT" })
    )
    expect(dispatch).not.toHaveBeenCalled()
    expect(story.read()).toBe(accepted)
    invoke("2024")
    expect(dispatch).toHaveBeenCalledExactlyOnceWith(
      { type: "select", value: "2024" },
      { node: accepted.tree, prop: "onValueChange" }
    )
    await vi.waitFor(() =>
      expect(story.read().state).toEqual({ count: 5, seen: ["2024"] })
    )
  })
})

it("restores saved state, then fresh state from saved source, then the seed", async () => {
  let stored: string | null = null
  let refuseWrite = false
  const storage = {
    getItem: () => stored,
    setItem(key: string, value: string) {
      expect(key).toBe(storageKey)
      if (refuseWrite) {
        throw new DOMException("Full", "QuotaExceededError")
      }
      stored = value
    },
  }
  const story = await createStory(counter)
  const revision = story.read().revision
  const messages = [
    {
      id: "request",
      role: "user" as const,
      parts: [{ type: "text" as const, text: "Save this." }],
    },
  ]
  story.subscribe(() => persist(storage, story, messages))
  await story.dispatch(revision, { type: "saved" })
  const saved = JSON.parse(stored!)
  expect(saved).toMatchObject({
    version: 6,
    history: [{ source: counter, state: { count: 5, seen: ["saved"] } }],
    at: 0,
    stale: true,
  })
  const restored = await restore(storage)
  expect(restored.story.read()).toMatchObject({
    source: counter,
    state: { count: 5, seen: ["saved"] },
  })
  expect(restored.messages).toEqual(messages)

  refuseWrite = true
  await expect(story.dispatch(revision, { type: "live" })).resolves.toEqual({
    ok: true,
  })
  expect(story.read().state.seen).toEqual(["saved", "live"])
  expect((await restore(storage)).story.read().state.seen).toEqual(["saved"])

  for (const state of [
    null,
    { count: 1 },
    { text: "x".repeat(16384) },
    JSON.parse('{"count":5,"seen":[{"__proto__":{}}]}'),
  ]) {
    stored = JSON.stringify({ ...saved, history: [{ source: counter, state }] })
    const fresh = await restore(storage)
    expect(fresh.story.read()).toMatchObject({
      source: counter,
      state: { count: 4, seen: [] },
    })
    expect(fresh.messages).toEqual(messages)
  }
  for (const invalid of [
    "{",
    JSON.stringify({ version: 5, source: counter, state: {}, messages }),
    JSON.stringify({ ...saved, at: 1 }),
    JSON.stringify({ ...saved, history: [{ source: "invalid", state: {} }] }),
  ]) {
    stored = invalid
    const fallback = await restore(storage)
    expect(fallback.story.read().source).toBe(seedSource)
    expect(fallback.messages).toEqual([])
  }
})
