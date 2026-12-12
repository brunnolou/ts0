import { describe, expect, it } from "vitest"
import {
  selectionLabel,
  storySelection,
  userParts,
} from "../src/chat-selection"
import { persist, restore } from "../src/storage"
import { createStory } from "../src/story"
import {
  fileElements,
  inspectElement,
  rebaseInspection,
} from "../src/story-elements"
import { applyElementEdit, listDeclarations } from "@ts0/ai/react"
import { executeTool, isWriteTool, proposeToolWrite } from "../src/story-tools"

const source = [
  'const suffix = "world"',
  "",
  "export function View() {",
  "  return <section>",
  '    <p className="p-4">Hello</p>',
  "    <p>Hello</p><p>{suffix}</p>",
  "  </section>",
  "}",
].join("\n")

const entry = [
  'import { Figure } from "lib:figure"',
  "export const View = () => <article>",
  '  <Figure title="First" />',
  '  <Figure title="Second" />',
  "</article>",
].join("\n")
const figure = [
  "export function Figure({ title }) {",
  "  return <figure>",
  "    <h2>{title}</h2>",
  '    <figcaption className="p-4">Caption</figcaption>',
  "  </figure>",
  "}",
].join("\n")
const module = "lib:figure"

function modularStory() {
  return createStory(entry, undefined, undefined, { [module]: figure })
}

function figureTargets(story: Awaited<ReturnType<typeof modularStory>>) {
  const snapshot = story.read()
  if (!snapshot.tree || typeof snapshot.tree === "string") {
    throw new Error("Missing article")
  }
  const pickedFigure = snapshot.tree.children[0]
  if (!pickedFigure || typeof pickedFigure === "string") {
    throw new Error("Missing figure")
  }
  const caption = pickedFigure.children[1]
  if (!caption || typeof caption === "string") {
    throw new Error("Missing caption")
  }
  return inspectElement(snapshot, snapshot.sourceOf(caption)!)!.targets
}

function failure(code: string) {
  return { ok: false, error: { code } }
}

describe("read_story", () => {
  it("reads the full source with line numbers, declaration ranges, and budget", async () => {
    const story = await createStory(source)
    expect(executeTool(story, "read_story", { full: true })).toEqual({
      content: source
        .split("\n")
        .map((line, i) => i + 1 + "| " + line)
        .join("\n"),
      startLine: 1,
      endLine: 8,
      totalLines: 8,
      declarations: ["suffix:1-1", "View:3-8"],
      budget: story.read().metrics,
    })
  })

  it("reads just the requested line range or declaration", async () => {
    const story = await createStory(source)
    const read = (input: unknown) => executeTool(story, "read_story", input)
    expect(read({ offset: 4, limit: 2 })).toMatchObject({
      startLine: 4,
      endLine: 5,
      totalLines: 8,
      content: '4|   return <section>\n5|     <p className="p-4">Hello</p>',
      declarations: ["suffix:1-1", "View:3-8"],
    })
    expect(read({ offset: 7 })).toMatchObject({
      content: "7|   </section>\n8| }",
    })
    expect(read({ limit: 1 })).toMatchObject({
      content: '1| const suffix = "world"',
    })
    expect(read({ declaration: "suffix" })).toMatchObject({
      startLine: 1,
      endLine: 1,
      content: '1| const suffix = "world"',
    })
  })

  it("uses the compiler's line breaks and recognizes column-one declarations", () => {
    const source =
      "type Props = {}\r\n" +
      "export async function*scan() {}\r" +
      "let v = 1\u2028" +
      "var w = 2\u2029" +
      "  const nested = 3"
    expect(listDeclarations(source)).toEqual([
      { name: "Props", startLine: 1, endLine: 1 },
      { name: "scan", startLine: 2, endLine: 2 },
      { name: "v", startLine: 3, endLine: 3 },
      { name: "w", startLine: 4, endLine: 5 },
    ])
  })

  it("returns numbered modules for a full read and selects a module on demand", async () => {
    const story = await modularStory()
    expect(executeTool(story, "read_story", {})).toEqual({
      outline: true,
      totalLines: 5,
      declarations: ["View:2-5"],
      availableModules: [module],
      budget: story.read().metrics,
    })
    expect(story.stale(true)).toBe(true)
    for (const input of [{ module }, { module, full: true }]) {
      const read = executeTool(story, "read_story", input)
      expect(read).toMatchObject({ startLine: 1, endLine: 6 })
      expect(read).not.toHaveProperty("modules")
      expect(story.stale(true)).toBe(true)
    }
    expect(
      executeTool(story, "read_story", { module, declaration: "Figure" })
    ).toMatchObject({
      content: expect.stringContaining(
        '4|     <figcaption className="p-4">Caption</figcaption>'
      ),
      startLine: 1,
      endLine: 6,
      declarations: ["Figure:1-6"],
      availableModules: [module],
    })
    expect(story.stale(true)).toBe(true)
    expect(
      executeTool(story, "read_story", { module, offset: 3, limit: 1 })
    ).toMatchObject({
      content: "3|     <h2>{title}</h2>",
      availableModules: [module],
    })
    expect(
      executeTool(story, "read_story", { module: "missing" })
    ).toMatchObject({
      error: {
        code: "MODULE_NOT_FOUND",
        message: expect.stringContaining(module),
      },
    })
    expect(executeTool(story, "read_story", { full: true })).toMatchObject({
      content: expect.stringContaining(
        '1| import { Figure } from "lib:figure"'
      ),
      modules: {
        [module]: expect.stringContaining("1| export function Figure"),
      },
      availableModules: [module],
    })
    executeTool(story, "read_story", {})
    expect(story.stale(true)).toBe(false)
  })

  it("rejects unknown declarations and invalid ranges without refreshing freshness", async () => {
    const story = await createStory(source)
    await story.write(source.replaceAll("Hello", "Hi"))
    const read = (input: unknown) => executeTool(story, "read_story", input)
    expect(read({ declaration: "Missing" })).toMatchObject({
      error: {
        code: "DECLARATION_NOT_FOUND",
        message: expect.stringContaining("View:3-8"),
      },
    })
    for (const input of [
      { full: true, offset: 1 },
      { full: true, offset: 1, module: "missing" },
      { full: true, limit: 1 },
      { full: true, declaration: "View" },
      { declaration: "View", offset: 1 },
      { declaration: "View", limit: 1 },
      { offset: 0 },
      { offset: 9 },
      { limit: -1 },
      { limit: 1.5 },
    ]) {
      expect(read(input)).toMatchObject(failure("INVALID_TOOL_INPUT"))
    }
    expect(story.stale()).toBe(true)
  })
})

describe("edit_element", () => {
  it.each([
    [
      { action: "set_prop", prop: "className", value: "p-6" },
      '<p className="p-6">Hello</p>',
    ],
    [{ action: "remove_prop", prop: "className" }, "<p>Hello</p>"],
    [{ action: "set_text", text: "Welcome" }, '<p className="p-4">Welcome</p>'],
    [{ action: "rename", tag: "h2" }, '<h2 className="p-4">Hello</h2>'],
    [
      { action: "replace", jsx: "<strong>Welcome</strong>" },
      "<strong>Welcome</strong>",
    ],
    [{ action: "remove" }, ""],
  ])("applies %j at a unique line", async (input, expected) => {
    const story = await createStory(source)
    expect(
      await executeTool(story, "edit_element", {
        line: 5,
        expected_tag: "p",
        ...input,
      })
    ).toMatchObject({ ok: true })
    expect(story.read().source).toBe(
      source.replace('<p className="p-4">Hello</p>', expected)
    )
  })

  it("rejects a missing or mismatched tag without changing the story", async () => {
    const story = await createStory(source)
    const before = story.read()
    const input = { line: 5, action: "set_text", text: "Welcome" }
    for (const edit of [input, { ...input, expected_tag: "" }]) {
      expect(await executeTool(story, "edit_element", edit)).toMatchObject(
        failure("INVALID_TOOL_INPUT")
      )
    }
    expect(
      await executeTool(story, "edit_element", { ...input, expected_tag: "h2" })
    ).toMatchObject({
      ok: false,
      error: {
        code: "ELEMENT_MISMATCH",
        message: "Expected <h2> at line 5, column 5, found <p>.",
      },
    })
    expect(
      await executeTool(story, "edit_element", {
        line: 5,
        column: 1,
        expected_tag: "section",
        action: "set_prop",
        prop: "className",
        value: "p-2",
      })
    ).toMatchObject({
      ok: false,
      error: {
        code: "ELEMENT_NOT_FOUND",
        message:
          "No JSX element starts at line 5, column 1. Elements start at lines 5 and 6. Enclosing <section> starts at line 4, column 10.",
      },
    })
    expect(story.read()).toBe(before)
  })

  it("reports lines removed without returning an element range", async () => {
    const story = await createStory(
      source.replace(">Hello</p>", ">\n      Hello\n    </p>")
    )
    const result = await executeTool(story, "edit_element", {
      line: 5,
      expected_tag: "p",
      action: "remove",
    })
    expect(result).toMatchObject({ ok: true, lineDelta: -2 })
    expect(result).not.toHaveProperty("line")
    expect(result).not.toHaveProperty("endLine")
  })

  it("edits a text child immediately before its parent's closing tag", async () => {
    const story = await createStory(
      "export const View = () => <div><p>Hello</p></div>"
    )
    expect(
      await executeTool(story, "edit_element", {
        line: 1,
        column: 32,
        expected_tag: "p",
        action: "set_text",
        text: "Welcome",
      })
    ).toMatchObject({ ok: true })
    expect(story.read().source).toContain("<div><p>Welcome</p></div>")
  })

  it("requires a matching column when multiple elements start on the same line", async () => {
    const story = await createStory(source)
    const edit = (input: unknown) => executeTool(story, "edit_element", input)
    expect(
      await edit({ line: 6, expected_tag: "p", action: "rename", tag: "em" })
    ).toMatchObject(failure("ELEMENT_AMBIGUOUS"))
    expect(
      await edit({
        line: 6,
        column: 7,
        expected_tag: "p",
        action: "rename",
        tag: "em",
      })
    ).toMatchObject(failure("ELEMENT_NOT_FOUND"))
    expect(
      await edit({
        line: 6,
        column: 17,
        expected_tag: "p",
        action: "rename",
        tag: "em",
      })
    ).toMatchObject({ ok: true })
    expect(story.read().source).toContain("<p>Hello</p><em>{suffix}</em>")
  })

  it("rejects missing and extraneous action fields", async () => {
    const story = await createStory(source)
    for (const input of [
      { action: "set_prop", prop: "className" },
      { action: "remove_prop" },
      { action: "set_text" },
      { action: "rename" },
      { action: "replace" },
      { action: "remove", tag: "p" },
      { action: "set_prop", prop: "className", value: {} },
    ]) {
      expect(
        await executeTool(story, "edit_element", {
          line: 5,
          expected_tag: "p",
          ...input,
        })
      ).toMatchObject(failure("INVALID_TOOL_INPUT"))
    }
    expect(story.read().source).toBe(source)
  })

  it("rejects edits to dynamic props and mixed literal and expression children", async () => {
    const original = source.replace(
      '<p className="p-4">Hello</p>',
      '<p className={suffix ? "p-4" : "p-6"}>Hello {suffix}</p>'
    )
    const story = await createStory(original)
    const before = story.read()
    for (const input of [
      { action: "set_prop", prop: "className", value: "p-2" },
      { action: "remove_prop", prop: "className" },
    ]) {
      expect(
        await executeTool(story, "edit_element", {
          line: 5,
          expected_tag: "p",
          ...input,
        })
      ).toMatchObject(failure("INVALID_INPUT"))
    }
    expect(
      await executeTool(story, "edit_element", {
        line: 5,
        expected_tag: "p",
        action: "set_text",
        text: "Welcome",
      })
    ).toMatchObject(failure("TEXT_NOT_LITERAL"))
    expect(story.read()).toBe(before)
  })

  it.each([
    "Hello{suffix}",
    "{suffix}Hello",
    "{/* comment */}Hello",
    "Hello{/* comment */}",
    "<></>Hello",
    "Hello<em />",
    "{42}",
  ])(
    "rejects set_text for mixed or non-string children %s",
    async (children) => {
      const story = await createStory(
        source.replace(">Hello</p>", `>${children}</p>`)
      )
      const result = await executeTool(story, "edit_element", {
        line: 5,
        column: 5,
        expected_tag: "p",
        action: "set_text",
        text: "Welcome",
      })
      expect(result).toMatchObject(failure("TEXT_NOT_LITERAL"))
    }
  )

  it("reports blocked, absent, and unchanged prop edits without creating revisions", async () => {
    const story = await createStory(source)
    const spread = await createStory(
      source.replace('className="p-4"', '{...{ className: "p-4" }}')
    )
    const before = story.read()
    const spreadBefore = spread.read()
    const remove = {
      line: 5,
      expected_tag: "p",
      action: "remove_prop",
      prop: "className",
    }
    expect(await executeTool(spread, "edit_element", remove)).toMatchObject(
      failure("INVALID_INPUT")
    )
    expect(
      await executeTool(story, "edit_element", { ...remove, prop: "missing" })
    ).toMatchObject(failure("PROP_NOT_FOUND"))
    expect(
      await executeTool(story, "edit_element", {
        ...remove,
        action: "set_prop",
        value: "p-4",
      })
    ).toMatchObject(failure("EDIT_NOOP"))
    expect(story.read()).toBe(before)
    expect(spread.read()).toBe(spreadBefore)
  })

  it("edits a shared definition and carries the inspection to new positions", async () => {
    const story = await modularStory()
    const before = story.read()
    const targets = figureTargets(story)
    const [usage, definition] = targets
    const action = {
      line: 4,
      expected_tag: "figcaption",
      action: "replace",
      jsx: "<figcaption>\n      New caption\n    </figcaption>",
    } as const
    const result = applyElementEdit(
      figure,
      action,
      fileElements(before, module)
    )
    if (!result.ok) {
      throw new Error(result.message)
    }
    const position = rebaseInspection(targets, module, result.edit)
    expect(position).toMatchObject({
      module,
      line: 4,
      callSites: [{ line: 3, column: 3 }],
    })
    expect(
      await executeTool(story, "edit_element", { ...action, module: "missing" })
    ).toMatchObject(failure("MODULE_NOT_FOUND"))
    expect(
      await executeTool(story, "edit_element", { ...action, module }, "caption")
    ).toMatchObject({ ok: true, lineDelta: 2, line: 4, endLine: 6 })
    const after = story.read()
    expect(after.source).toBe(entry)
    expect(after.moduleSources[module]).toBe(result.edit.source)
    const [nextUsage, nextDefinition] = inspectElement(
      after,
      position!
    )!.targets
    expect(nextUsage.element).toBe(usage.element)
    expect(nextDefinition.element.start).toBe(definition.element.start)
    expect(nextDefinition.element.endLine).toBe(6)
    expect(after.history.revisions.at(-1)).toEqual({
      source: entry,
      modules: { [module]: result.edit.source },
      state: {},
      message: "caption",
    })
  })

  it("shares class validation, reviewed proposals, history, and state preservation", async () => {
    const story = await createStory(
      "export const initialState = () => ({ n: 1 })\n" +
        "export const reducer = (state, action) => ({ n: action.value })\n" +
        'export const View = (_data, state) => <p className="p-4">{state.n}</p>'
    )
    await story.dispatch(story.read().revision, { type: "set", value: 7 })
    const before = story.read()
    const edit = {
      line: 3,
      expected_tag: "p",
      action: "set_prop",
      prop: "className",
    }
    expect(isWriteTool("edit_element")).toBe(true)
    expect(
      await proposeToolWrite(
        story,
        "edit_element",
        { ...edit, value: "space-y-5" },
        "rejected"
      )
    ).toMatchObject(failure("INVALID_CLASS"))
    expect(story.read()).toBe(before)
    const proposal = await proposeToolWrite(
      story,
      "edit_element",
      { ...edit, value: "p-6" },
      "reviewed"
    )
    expect(proposal.ok).toBe(true)
    if (!proposal.ok) {
      throw new Error(proposal.error.message)
    }
    expect(story.read()).toBe(before)
    expect(await proposal.apply()).toEqual({
      ok: true,
      kept: true,
      elementFeedback: { lineDelta: 0, line: 3, endLine: 3 },
    })
    expect(story.read().state).toEqual({ n: 7 })
    expect(story.read().history.revisions.at(-1)?.message).toBe("reviewed")
  })
})

describe("edit_story", () => {
  it("keeps a rejected insertion pending until the model retries it", async () => {
    const story = await createStory(source)
    const retry =
      "Nothing was saved. Fix the error, then retry the intended change."
    const insert = {
      old_string: "  return <section>\n",
      new_string: "  return <section>\n    <HeroLetters />\n",
    }
    expect(
      await executeTool(story, "edit_story", { edits: [insert] })
    ).toMatchObject({
      ok: false,
      error: {
        code: "UNKNOWN_IDENTIFIER",
        message:
          "Unknown component <HeroLetters>. Declare it as a component or import it. Declare it in the same call's edits as its first use, or declare it first.",
      },
      retry,
    })
    // Nothing renders the new component yet, so its props are not validated.
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: "export function View() {",
            new_string: [
              "function HeroLetters() {",
              '  return <svg viewBox="0 0 10 10" role="img" aria-label="Hero">',
              "    <text x={0} y={9} fontWeight={900}>H</text>",
              "  </svg>",
              "}",
              "",
              "export function View() {",
            ].join("\n"),
          },
        ],
      })
    ).toMatchObject({ ok: true })
    expect(
      await executeTool(story, "edit_story", { edits: [insert] })
    ).toMatchObject({
      ok: false,
      error: {
        code: "INVALID_PROP",
        message: expect.stringContaining(
          'invalid value for prop "fontWeight": Expected one of "normal", "bold", "100",'
        ),
      },
      retry,
    })
    expect(story.read().source).not.toContain("<HeroLetters />")
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: "fontWeight={900}",
            new_string: 'fontWeight="900"',
          },
        ],
      })
    ).toMatchObject({ ok: true })
    expect(
      await executeTool(story, "edit_story", { edits: [insert] })
    ).toMatchObject({
      ok: true,
    })
    expect(story.read().source).toContain("<HeroLetters />")
    expect(
      await executeTool(story, "read_story", { declaration: "Missing" })
    ).not.toHaveProperty("retry")
  })
  it("declares a component and uses it in one call, or saves nothing", async () => {
    const story = await createStory(source)
    const declare = {
      old_string: "export function View() {",
      new_string:
        "function Note() {\n  return <p>Note</p>\n}\n\nexport function View() {",
    }
    const use = {
      old_string: "  return <section>\n",
      new_string: "  return <section>\n    <Note />\n",
    }
    expect(
      await executeTool(story, "edit_story", {
        edits: [declare, { old_string: "Missing", new_string: "x" }, use],
      })
    ).toMatchObject({
      ok: false,
      error: {
        code: "EDIT_MATCH",
        message: expect.stringMatching(/^edits\[1\]: old_string was not found/),
      },
    })
    expect(story.read().source).toBe(source)
    expect(
      await executeTool(story, "edit_story", { edits: [declare, use] })
    ).toMatchObject({ ok: true })
    expect(story.read().source).toContain("<Note />")
    expect(story.read().history.revisions).toHaveLength(2)
  })
  it("replaces every exact occurrence only when requested", async () => {
    const story = await createStory(source)
    const edit = { old_string: "Hello", new_string: "$& goodbye" }
    expect(
      await executeTool(story, "edit_story", { edits: [edit] })
    ).toMatchObject({
      error: {
        code: "EDIT_MATCH",
        message: expect.stringContaining(
          "matched multiple times. Add surrounding context or set replace_all: true."
        ),
      },
    })
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            ...edit,
            new_string: edit.old_string,
            replace_all: true,
          },
        ],
      })
    ).toMatchObject({
      error: {
        code: "EDIT_MATCH",
        message: expect.stringContaining(
          "edits[0]: old_string is identical to new_string. Remove the unchanged edits"
        ),
      },
    })
    expect(story.read().source).toBe(source)
    expect(
      await executeTool(story, "edit_story", {
        edits: [{ ...edit, replace_all: true }],
      })
    ).toMatchObject({ ok: true })
    expect(story.read().source).toBe(source.split("Hello").join("$& goodbye"))
  })
  it("replaces exact text in the named shared module", async () => {
    const story = await modularStory()
    const edit = { old_string: "Caption", new_string: "Shared copy" }
    expect(
      await executeTool(story, "edit_story", {
        edits: [edit],
        module: "missing",
      })
    ).toMatchObject(failure("MODULE_NOT_FOUND"))
    expect(
      await executeTool(story, "edit_story", { edits: [edit] })
    ).toMatchObject({
      error: {
        code: "EDIT_MATCH",
        message:
          "edits[0]: old_string was not found. Reread the code you are editing and copy old_string exactly.",
      },
    })
    expect(
      await executeTool(story, "edit_story", { edits: [edit], module })
    ).toMatchObject({ ok: true })
    expect(story.read().source).toBe(entry)
    expect(story.read().moduleSources[module]).toContain(
      ">Shared copy</figcaption>"
    )
  })

  it.each([
    ["CRLF", "\r\n"],
    ["CR", "\r"],
    ["LS", "\u2028"],
    ["PS", "\u2029"],
  ])(
    "matches multi-line spans copied from numbered reads on %s sources and preserves line breaks",
    async (_label, eol) => {
      const original = [
        "export function View() {",
        "  return (",
        "    <article>",
        '      <p className="p-4">First</p>',
        '      <p className="p-4">Second</p>',
        "    </article>",
        "  )",
        "}",
      ].join(eol)
      const story = await createStory(original)
      const read = executeTool(story, "read_story", { full: true }) as {
        content: string
      }
      const snippet = read.content
        .split("\n")
        .slice(3, 5)
        .map((line) => line.replace(/^\d+\| /, ""))
        .join("\n")
      expect(
        await executeTool(story, "edit_story", {
          edits: [
            {
              old_string: snippet,
              new_string:
                '      <p className="p-4">Updated</p>\n      <p className="p-4">Second</p>',
            },
          ],
        })
      ).toMatchObject({ ok: true })
      expect(story.read().source).toBe(
        original.replace(">First</p>", ">Updated</p>")
      )
      expect(story.read().source.includes(eol)).toBe(true)
    }
  )

  it("enforces uniqueness and supports replace_all on CRLF sources", async () => {
    const original = [
      "export function View() {",
      "  return (",
      "    <article>",
      "      <p>",
      "        Hello",
      "      </p>",
      "      <p>",
      "        Hello",
      "      </p>",
      "    </article>",
      "  )",
      "}",
    ].join("\r\n")
    const story = await createStory(original)
    const edit = {
      old_string: "      <p>\n        Hello\n      </p>",
      new_string: "      <p>\n        Hi\n      </p>",
    }
    expect(
      await executeTool(story, "edit_story", { edits: [edit] })
    ).toMatchObject(failure("EDIT_MATCH"))
    expect(
      await executeTool(story, "edit_story", {
        edits: [{ ...edit, replace_all: true }],
      })
    ).toMatchObject({ ok: true })
    expect(story.read().source).toBe(original.replaceAll("Hello", "Hi"))
  })

  it("enforces uniqueness and replaces both LF and CRLF blocks on mixed line-ending sources", async () => {
    const lfBlock = "      <p>\n        Hello\n      </p>"
    const crlfBlock = "      <p>\r\n        Hello\r\n      </p>"
    const original = `export function View() {\n  return (\n    <article>\n${lfBlock}\n${crlfBlock}\r\n    </article>\n  )\n}`
    const story = await createStory(original)
    const edit = {
      old_string: lfBlock,
      new_string: "      <p>\n        Hi\n      </p>",
    }
    expect(
      await executeTool(story, "edit_story", { edits: [edit] })
    ).toMatchObject({
      ok: false,
      error: { code: "EDIT_MATCH", message: /matched multiple times/ },
    })
    expect(
      await executeTool(story, "edit_story", {
        edits: [{ ...edit, replace_all: true }],
      })
    ).toMatchObject({ ok: true })
    expect(story.read().source).toBe(original.replaceAll("Hello", "Hi"))
  })
})

describe("freshness after targeted context", () => {
  const change = {
    line: 5,
    expected_tag: "p",
    action: "set_text",
    text: "Welcome",
  }

  it("requires a full read even when the first revision has a selection", async () => {
    const story = await createStory(source)
    story.markSelectionSeen(story.read().revision)
    expect(await executeTool(story, "write_story", { source })).toMatchObject(
      failure("STALE_SOURCE")
    )
  })

  it("allows selected targeted edits after an inline edit and undo, then requires a full read to replace", async () => {
    const story = await createStory(source)
    expect(
      await story.editText({
        revision: story.read().revision,
        line: 5,
        column: 5,
        before: "Hello",
        after: "Hi",
      })
    ).toMatchObject({ ok: true })
    const select = () => {
      const current = story.read()
      const [target] = inspectElement(current, { line: 5, column: 5 })!.targets
      const selection = storySelection(current, target, current.revision)
      story.markSelectionSeen(selection.revision)
    }
    expect(await executeTool(story, "edit_element", change)).toMatchObject(
      failure("STALE_SOURCE")
    )
    select()
    expect(await executeTool(story, "edit_element", change)).toMatchObject({
      ok: true,
    })
    expect(await story.undo()).toMatchObject({ ok: true })
    select()
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: ">Hi</p>",
            new_string: ">Hello again</p>",
          },
        ],
      })
    ).toMatchObject({ ok: true })
    const replacement = {
      source: "export const View = () => <p>New report</p>",
    }
    expect(await executeTool(story, "write_story", replacement)).toMatchObject(
      failure("STALE_SOURCE")
    )
    executeTool(story, "read_story", { offset: 1, limit: 100 })
    expect(await executeTool(story, "write_story", replacement)).toMatchObject(
      failure("STALE_SOURCE")
    )
    executeTool(story, "read_story", {})
    expect(await executeTool(story, "write_story", replacement)).toMatchObject(
      failure("STALE_SOURCE")
    )
    executeTool(story, "read_story", { full: true })
    expect(await executeTool(story, "write_story", replacement)).toMatchObject({
      ok: true,
    })
  })

  it("rejects a selection from before a concurrent module change", async () => {
    const story = await modularStory()
    const { revision } = story.read()
    story.markSelectionSeen(revision)
    await story.writeFile(
      module,
      figure,
      figure.replace("Caption", "New caption")
    )
    story.markSelectionSeen(revision)
    const edit = {
      module,
      line: 4,
      expected_tag: "figcaption",
      action: "set_text",
      text: "Older caption",
    }
    expect(await executeTool(story, "edit_element", edit)).toMatchObject(
      failure("STALE_SOURCE")
    )
    executeTool(story, "read_story", { module })
    expect(await executeTool(story, "edit_element", edit)).toMatchObject({
      ok: true,
    })
    expect(story.stale(true)).toBe(true)
  })

  it("does not restore partial context as full context on reload", async () => {
    const story = await createStory(source)
    await story.write(source.replaceAll("Hello", "Hi"))
    executeTool(story, "read_story", { declaration: "View" })
    let saved: string | null = null
    const storage = {
      getItem: () => saved,
      setItem: (_key: string, value: string) => {
        saved = value
      },
    }
    persist(storage, story, [])
    const restored = await restore(storage)
    expect(
      await executeTool(restored.story, "write_story", { source })
    ).toMatchObject(failure("STALE_SOURCE"))
  })
})

describe("selection context", () => {
  it("gives a compact label and numbered JSX with capabilities", async () => {
    const story = await createStory(source)
    const snapshot = story.read()
    const [target] = inspectElement(snapshot, { line: 5, column: 5 })!.targets
    const selection = storySelection(snapshot, target, snapshot.revision)
    expect(selectionLabel(selection)).toBe("Line 5 in View")
    const parts = userParts("Change the copy.", null, selection)
    expect(parts[1]).toMatchObject({ type: "text", text: selection.context })
    expect(selection.context.split("\n")[0]).toBe(
      "Selected <p> at line 5, column 5 in View."
    )
    expect(selection.context).toContain(
      "Use edit_element or edit_story directly"
    )
    expect(selection.context).toContain(
      "canRemove: true, canSetText: true, props: className (literal)"
    )
    expect(selection.context).toContain('5| <p className="p-4">Hello</p>')
  })

  it("describes both a usage and a definition in either order", async () => {
    const story = await modularStory()
    const snapshot = story.read()
    const [usage, definition] = figureTargets(story)
    const selected = (active: typeof usage, related: typeof usage) =>
      storySelection(snapshot, active, snapshot.revision, related).context
    const fromUsage = selected(usage, definition)
    expect(fromUsage).toContain(
      'Clicked <figcaption> at line 4, column 5 in Figure (module "lib:figure"), rendered by usage <Figure> at line 3, column 3 in View.'
    )
    expect(fromUsage).toContain(
      'Clicked element <figcaption> at line 4, column 5 in Figure (module "lib:figure") (use this for shared changes to every <Figure>)'
    )
    expect(fromUsage).toContain(
      "Usage <Figure> at line 3, column 3 in View (use this for instance-specific changes)"
    )
    expect(fromUsage).toContain('3| <Figure title="First" />')
    expect(fromUsage).toContain(
      '4| <figcaption className="p-4">Caption</figcaption>'
    )
    expect(fromUsage).toContain("props: title (literal)")
    expect(fromUsage).toContain("props: className (literal)")
    expect(selected(definition, usage)).toContain("Enclosing usage <Figure>")
  })

  it.each(["characters", "multiline-characters", "lines"])(
    "caps a snippet by %s and hints read_story for the unread remainder",
    async (limit) => {
      const children =
        limit === "characters"
          ? "x".repeat(2000)
          : limit === "multiline-characters"
            ? Array.from(
                { length: 20 },
                (_, index) => `Line ${index + 1} ${"x".repeat(90)}`
              ).join("\n")
            : Array.from(
                { length: 40 },
                (_, index) => `Copy ${index + 1}`
              ).join("\n")
      const longFigure = figure.replace("Caption", children)
      const story = await createStory(entry, undefined, undefined, {
        [module]: longFigure,
      })
      const snapshot = story.read()
      const [, definition] = figureTargets(story)
      const { context } = storySelection(
        snapshot,
        definition,
        snapshot.revision
      )
      const numbered = context
        .split("\n")
        .filter((line) => /^\d+\| /.test(line))
      expect(numbered.length).toBeLessThanOrEqual(30)
      expect(numbered.join("\n").length).toBeLessThanOrEqual(1500)
      const hintMatch =
        /Snippet truncated\. Call read_story\((\{[^\n]+\})\) for the rest of the element\./.exec(
          context
        )
      expect(hintMatch).not.toBeNull()
      const args = JSON.parse(hintMatch![1]) as {
        offset: number
        limit: number
        module: string
      }
      expect(args.module).toBe("lib:figure")
      if (limit === "lines") {
        expect(args.offset).toBe(4 + 30)
        expect(args.limit).toBe(definition.element.endLine - args.offset + 1)
      } else if (limit === "multiline-characters") {
        expect(args.offset).toBeGreaterThan(4)
        expect(args.offset).toBeLessThan(definition.element.endLine)
        expect(args.limit).toBe(definition.element.endLine - args.offset + 1)
      } else {
        expect(args.offset).toBe(4)
        expect(args.limit).toBe(1)
      }
      const rest = executeTool(story, "read_story", args) as {
        content: string
        endLine: number
      }
      expect(rest.endLine).toBe(definition.element.endLine)
      expect(rest.content).toContain("</figcaption>")
    }
  )
})
