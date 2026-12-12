import type { Data } from "@ts0/core"
import { describe, expect, it } from "vitest"
import { persist, restore } from "../src/storage"
import { createStory, maxHistoryBytes, maxRevisions } from "../src/story"
import { makeStoryFragment, readStoryFragment } from "../src/story-share"
import { executeTool } from "../src/story-tools"

function stateful(initial: string, view = "<p>{String(state.a)}</p>") {
  return `export const initialState = () => (${initial})
export const reducer = (state, action) => ({ ...state, ...action.payload })
export const View = (_data, state) => ${view}`
}

async function set(
  story: Awaited<ReturnType<typeof createStory>>,
  payload: Data
) {
  await story.dispatch(story.read().revision, { type: "set", payload })
}

function memoryStorage() {
  let stored: string | null = null
  return {
    getItem: () => stored,
    setItem: (_key: string, value: string) => {
      stored = value
    },
  }
}

describe("state across accepted edits", () => {
  it("reports a class error in the active state before proposing a reset", async () => {
    const story = await createStory(stateful("{ a: 1 }"))
    story.readForModel()
    await set(story, { a: 7 })
    const original = story.read()
    const source = stateful(
      "{ a: 1 }",
      '<p className={state.a === 7 ? "space-y-5" : "p-4"}>{String(state.a)}</p>'
    )
    expect(await story.propose({ source }, "reviewed")).toMatchObject({
      ok: false,
      error: { code: "INVALID_CLASS" },
    })
    expect(story.read()).toBe(original)
  })

  it("commits the exact admitted proposal with the active interaction state", async () => {
    const story = await createStory(stateful("{ a: 1 }"))
    story.readForModel()
    await set(story, { a: 7 })
    const original = story.read()
    const proposal = await story.propose(
      {
        source: stateful(
          "{ a: 2 }",
          '<p className="p-4">{String(state.a)}</p>'
        ),
      },
      "reviewed"
    )
    if (!proposal.ok) {
      throw new Error(proposal.error.message)
    }
    expect(story.read()).toBe(original)
    expect(proposal.frame.tree).toMatchObject({ children: ["7"] })
    expect(await proposal.apply()).toEqual({ ok: true, kept: true })
    expect(story.read().tree).toBe(proposal.frame.tree)
    expect(story.read().css).toBe(proposal.frame.css)
    expect(story.read().history.revisions.at(-1)?.message).toBe("reviewed")
  })

  it("rejects a proposal when a later source change wins the commit queue", async () => {
    const story = await createStory(stateful("{ a: 1 }"))
    story.readForModel()
    const proposal = await story.propose(
      { source: stateful("{ a: 2 }") },
      "reviewed"
    )
    if (!proposal.ok) {
      throw new Error(proposal.error.message)
    }
    const newerSource = stateful("{ a: 3 }")
    const newer = story.write(newerSource)
    expect(await proposal.apply()).toMatchObject({
      ok: false,
      error: { code: "STALE_SOURCE" },
    })
    expect(await newer).toEqual({ ok: true })
    expect(story.read().source).toBe(newerSource)
    expect(proposal.current()).toBe(false)
  })

  it("keeps the seed's filters across a copy edit", async () => {
    const story = await createStory()
    await story.dispatch(story.read().revision, {
      type: "toggleZone",
      payload: { zone: "Canal" },
      value: true,
    })
    await story.dispatch(story.read().revision, {
      type: "setYear",
      value: "2017",
    })
    const before = story.read().state
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: "When the city can’t cool down",
            new_string: "A report after dusk",
          },
        ],
      })
    ).toEqual({
      ok: true,
      message:
        "Accepted. Interaction state keys that kept their type kept their values.",
    })
    expect(story.read().state).toEqual(before)
    expect(story.read().changes?.size).toBe(1)
  })

  it("keeps reader state, highlights the heading, and leaves the model stale", async () => {
    const story = await createStory()
    await story.dispatch(story.read().revision, {
      type: "setYear",
      value: "2017",
    })
    const { source, state } = story.read()
    const heading = "When the city can’t cool down"
    const lines = source.split("\n")
    const row = lines.findIndex((line) => line.includes("<h1 "))
    expect(
      await story.editText({
        revision: story.read().revision,
        line: row + 1,
        column: lines[row].indexOf("<h1") + 1,
        before: heading,
        after: "After dusk",
      })
    ).toMatchObject({ ok: true, kept: true })
    expect(story.read().source).toBe(source.replace(heading, "After dusk"))
    expect(story.read().state).toEqual(state)
    expect(story.read().changes?.size).toBe(1)
    expect(story.read().history.revisions[1].message).toBeUndefined()
    expect(story.stale()).toBe(true)
    expect(await story.writeFromAssistant(source)).toMatchObject({
      ok: false,
      error: { code: "STALE_SOURCE" },
    })
    await story.undo()
    expect(story.read()).toMatchObject({ source, state, history: { at: 0 } })
  })

  it("reports an edit that makes the source too long", async () => {
    const story = await createStory("export const View = () => <p>one</p>")
    const snapshot = story.read()
    expect(
      await story.editText({
        revision: snapshot.revision,
        line: 1,
        column: 27,
        before: "one",
        after: "x".repeat(3e5),
      })
    ).toMatchObject({ ok: false, error: { code: "SOURCE_LIMIT" } })
    expect(story.read()).toBe(snapshot)
  })

  it("leaves the report intact when its text is computed", async () => {
    const story = await createStory(
      'export const View = () => <p>{"one" + "two"}</p>'
    )
    const snapshot = story.read()
    const edit = { line: 1, column: 27, before: "onetwo", after: "three" }
    expect(
      await story.editText({ revision: snapshot.revision, ...edit })
    ).toMatchObject({
      ok: false,
      error: { code: "TEXT_NOT_LITERAL" },
    })
    expect(story.read()).toBe(snapshot)
    expect(story.stale()).toBe(false)
    // An edit started on an older revision is discarded.
    const literal = { line: 1, column: 27, before: "one", after: "three" }
    expect(
      await story.editText({ revision: snapshot.revision - 1, ...literal })
    ).toBeUndefined()
    expect(story.read()).toBe(snapshot)
  })

  it("adds new keys, drops removed keys and resets a key whose type changed", async () => {
    const story = await createStory(stateful('{ a: 1, b: "x", c: [1] }'))
    story.readForModel()
    await set(story, { a: 5, b: "y", c: [2, 3] })
    await story.writeFromAssistant(stateful('{ a: 0, c: "list", d: true }'))
    expect(story.read().state).toEqual({ a: 5, c: "list", d: true })
  })

  it("falls back to the new initial state when the merged state fails to render", async () => {
    const story = await createStory(stateful("{ items: [1, 2] }"))
    story.readForModel()
    await set(story, { items: [3] })
    const next = stateful(
      '{ items: [{ name: "a" }] }',
      "<p>{state.items.map((item) => item.name.toUpperCase()).join()}</p>"
    )
    expect(await story.writeFromAssistant(next)).toEqual({ ok: true })
    expect(story.read()).toMatchObject({
      source: next,
      state: { items: [{ name: "a" }] },
      tree: { type: "p", children: ["A"] },
    })
  })

  it("starts fresh for a write that is not the assistant's", async () => {
    const story = await createStory(stateful("{ a: 1 }"))
    await set(story, { a: 5 })
    await story.write(stateful("{ a: 2 }"))
    expect(story.read().state).toEqual({ a: 2 })
  })
})

describe("revision history", () => {
  it("undoes and redoes source and state, and drops redo after a new edit", async () => {
    const first = stateful("{ a: 1 }")
    const second = stateful("{ a: 1, b: 2 }")
    const story = await createStory(first)
    story.readForModel()
    await set(story, { a: 7 })
    await story.writeFromAssistant(second, "message-1")
    await set(story, { b: 9 })
    expect(story.read().history.at).toBe(1)

    expect(await story.undo()).toEqual({ ok: true })
    expect(story.read()).toMatchObject({ source: first, state: { a: 7 } })
    expect(await story.redo()).toEqual({ ok: true })
    expect(story.read()).toMatchObject({
      source: second,
      state: { a: 7, b: 9 },
    })
    expect(story.read().history.revisions[1].message).toBe("message-1")

    await story.undo()
    story.readForModel()
    await story.writeFromAssistant(stateful("{ a: 1, c: 3 }"), "message-2")
    const { revisions, at } = story.read().history
    expect(revisions.map(({ message }) => message)).toEqual([
      undefined,
      "message-2",
    ])
    expect(at).toBe(1)
    expect(await story.redo()).toMatchObject({
      ok: false,
      error: { code: "NO_REVISION" },
    })
  })

  it("skips a revision that no longer admits and refuses to restore it", async () => {
    const good = stateful("{ a: 1 }")
    const story = await createStory(good, undefined, {
      revisions: [
        { source: good, state: { a: 4 } },
        { source: "export const View = () => <blink />", state: {} },
        { source: good, state: { a: 1 } },
      ],
      at: 2,
      stale: false,
    })
    expect(await story.undo()).toEqual({ ok: true, skipped: 1 })
    expect(story.read()).toMatchObject({ state: { a: 4 } })
    expect(story.read().history.at).toBe(0)
    expect(await story.restore(1)).toMatchObject({ ok: false })
    expect(story.read().history.at).toBe(0)
  })

  it("applies a revision with fresh state when its saved state no longer admits", async () => {
    const good = stateful("{ a: 1 }")
    const story = await createStory(good, undefined, {
      revisions: [
        { source: good, state: [] },
        { source: good, state: { a: 1 } },
      ],
      at: 1,
      stale: false,
    })
    expect(await story.undo()).toEqual({ ok: true })
    expect(story.read()).toMatchObject({ state: { a: 1 } })
  })

  it("rejects an assistant edit made against an older source", async () => {
    const story = await createStory()
    executeTool(story, "read_story", {})
    await executeTool(story, "edit_story", {
      edits: [
        {
          old_string: "When the city can’t cool down",
          new_string: "A report after dusk",
        },
      ],
    })
    await story.undo()
    const stale = {
      ok: false,
      error: { code: "STALE_SOURCE" },
    }
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: "Data desk",
            new_string: "News desk",
          },
        ],
      })
    ).toMatchObject(stale)
    expect(
      await executeTool(story, "write_story", { source: stateful("{}") })
    ).toMatchObject(stale)
    expect(story.read().source).toContain("When the city can’t cool down")
    expect(story.stale()).toBe(true)

    executeTool(story, "read_story", {})
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: "Data desk",
            new_string: "News desk",
          },
        ],
      })
    ).toMatchObject({ ok: true })
    await story.reset()
    expect(story.stale()).toBe(true)
  })

  it("caps the history by count and by bytes, dropping the oldest first", async () => {
    const story = await createStory(stateful("{ n: 0 }"))
    story.readForModel()
    for (let n = 1; n <= maxRevisions + 5; n++) {
      await story.writeFromAssistant(stateful(`{ n: ${n} }`), `message-${n}`)
    }
    let { revisions, at } = story.read().history
    expect(revisions).toHaveLength(maxRevisions)
    expect(at).toBe(maxRevisions - 1)
    expect(revisions[0].message).toBe("message-6")

    const padding = "x".repeat(60_000)
    for (let n = 0; n < 10; n++) {
      await story.writeFromAssistant(
        `// ${padding}\n${stateful(`{ n: ${n} }`)}`
      )
    }
    ;({ revisions, at } = story.read().history)
    const bytes = revisions.reduce(
      (sum, { source, state }) =>
        sum + source.length + JSON.stringify(state).length,
      0
    )
    expect(bytes).toBeLessThanOrEqual(maxHistoryBytes)
    expect(revisions.length).toBeLessThan(10)
    expect(at).toBe(revisions.length - 1)
    expect(revisions.at(-1)!.source).toContain("{ n: 9 }")
  })

  it("keeps the byte cap when a reader interaction grows the state", async () => {
    // The view leaves the grown text out, so only the history limits it.
    const source = stateful("{ a: 1 }", "<p>Ready</p>")
    const story = await createStory(source)
    story.readForModel()
    // Eight revisions of 65,000 bytes leave less room than one grown state.
    const padding = "x".repeat(65_000 - source.length - 4)
    for (let n = 0; n < 8; n++) {
      await story.writeFromAssistant(`// ${padding}\n${source}`)
    }
    const grown = "y".repeat(15_000)
    await set(story, { a: grown })
    const { revisions, at } = story.read().history
    expect(
      revisions.reduce(
        (sum, { source, state }) =>
          sum + source.length + JSON.stringify(state).length,
        0
      )
    ).toBeLessThanOrEqual(maxHistoryBytes)
    expect(at).toBe(revisions.length - 1)
    expect(revisions[at].state).toEqual({ a: grown })
  })
})

describe("saved and shared stories", () => {
  it("round-trips the history, position and staleness through storage", async () => {
    const storage = memoryStorage()
    const story = await createStory(stateful("{ a: 1 }"))
    story.readForModel()
    await story.writeFromAssistant(stateful("{ a: 1, b: 2 }"), "message-1")
    await set(story, { b: 5 })
    await story.undo()
    persist(storage, story, [])

    const restored = (await restore(storage)).story
    expect(restored.read().history).toEqual(story.read().history)
    expect(restored.read().source).toBe(stateful("{ a: 1 }"))
    expect(restored.stale()).toBe(true)
    await restored.redo()
    expect(restored.read()).toMatchObject({
      source: stateful("{ a: 1, b: 2 }"),
      state: { a: 1, b: 5 },
    })
  })

  it("restores a story saved during a turn as stale", async () => {
    const storage = memoryStorage()
    const story = await createStory(stateful("{ a: 1 }"))
    story.readForModel()
    expect(story.stale()).toBe(false)
    // The saved messages lack the running turn, so they never saw its read.
    persist(storage, story, [], true)
    const restored = (await restore(storage)).story
    expect(restored.stale()).toBe(true)
    expect(
      await restored.writeFromAssistant(stateful("{ a: 2 }"))
    ).toMatchObject({ ok: false, error: { code: "STALE_SOURCE" } })
  })

  it("shares only the current revision", async () => {
    const story = await createStory()
    story.readForModel()
    await story.writeFromAssistant(
      story.read().source.replace("Data desk", "News desk"),
      "message-1"
    )
    const decoded = await readStoryFragment(
      await makeStoryFragment(story.read())
    )
    expect(Object.keys(decoded)).toEqual(["source", "state"])
    expect(decoded.source).toBe(story.read().source)
  })
})
