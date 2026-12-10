import { compileTsxView, defineCatalog, prop } from "@ts0/react"
import { describe, expect, it, vi } from "vitest"
import {
  createTs0ViewTools,
  formatSelectionContext,
  replaceSourceSpan,
  viewToolSchemas,
} from "../src/react.js"
import type { ViewDocument, ViewSnapshot } from "../src/react.js"

const catalog = defineCatalog({
  components: {
    Card: { children: { allowed: ["Text", "Label"], max: 3 } },
    Text: {
      children: true,
      props: {
        title: prop.optional(prop.string()),
        onPress: prop.optional(prop.action()),
      },
      within: ["Card"],
    },
    Label: { children: true },
  },
})

const source = `export function View() {
  return <Card>
    <Text title="old">Hello</Text>
  </Card>
}`
const modules = { "lib:copy": 'export const copy = () => "Hello"' }

function setup({ initial = source, server = true } = {}) {
  let snapshot: ViewSnapshot = { revision: 1, source: initial, modules }
  const commit = vi.fn<ViewDocument["commit"]>((revision, next) => {
    if (revision !== snapshot.revision) {
      return false
    }
    snapshot = { ...next, revision: Number(revision) + 1 }
    return true
  })
  const document: ViewDocument = { read: () => snapshot, commit }
  const adapter = createTs0ViewTools({ catalog, ...(server && { document }) })
  return { ...adapter, document, commit, read: document.read }
}

describe("view authoring tools", () => {
  it("supports server execution, outlines, line and declaration slices, and full module reads", async () => {
    const { tools } = setup()
    const execution = { toolCallId: "test", messages: [], context: {} }
    const read = (input: unknown) => tools.read_view!.execute!(input, execution)
    expect(await read({})).toMatchObject({
      ok: true,
      outline: true,
      declarations: ["View:1-5"],
      availableModules: ["lib:copy"],
      budget: { fuelUsed: expect.any(Number) },
    })
    expect(await read({ declaration: "View" })).toMatchObject({
      startLine: 1,
      endLine: 5,
    })
    expect(await read({ offset: 3, limit: 1 })).toMatchObject({
      content: '3|     <Text title="old">Hello</Text>',
    })
    expect(await read({ module: "lib:copy" })).toMatchObject({
      content: '1| export const copy = () => "Hello"',
    })
    expect(await read({ full: true })).toMatchObject({
      modules: { "lib:copy": expect.stringContaining("1| ") },
    })
    expect(await read({ module: "constructor" })).toMatchObject({
      error: { code: "UNKNOWN_MODULE" },
    })
    expect(await read({ offset: 1, full: true })).toMatchObject({
      error: { code: "INVALID_TOOL_INPUT" },
    })
  })

  it("uses schema-only aliased tools with a client document", async () => {
    const { document } = setup({ server: false })
    const { tools, execute, instructions } = createTs0ViewTools({
      catalog,
      toolNames: { read_view: "read_story", write_view: "write_story" },
      componentNotes: ["Pick a child of Card."],
    })
    expect(tools.read_story!.inputSchema).toBe(
      viewToolSchemas.read_view.inputSchema
    )
    expect(tools.read_story!.execute).toBeUndefined()
    expect(tools.write_story!.description).toContain("read_story")
    expect(instructions).toContain("write_story")
    expect(await execute("read_story", {}, document)).toMatchObject({
      outline: true,
    })
    expect(await execute("list_components", {})).toMatchObject({
      ok: true,
      components: {
        Card: { children: { allowed: ["Text", "Label"], max: 3 } },
        Text: { props: { onPress: { kind: "action" } }, within: ["Card"] },
      },
      notes: ["Pick a child of Card."],
    })
  })

  it.each([
    [{ action: "set_prop", prop: "title", value: "new" }, 'title="new"', 0],
    [{ action: "remove_prop", prop: "title" }, "<Text>Hello", 0],
    [{ action: "set_text", text: "Goodbye" }, "Goodbye</Text>", 0],
    [{ action: "rename", tag: "Label" }, "<Label", 0],
    [
      { action: "replace", jsx: "<Label>\n      New\n    </Label>" },
      "<Label>",
      2,
    ],
    [{ action: "remove" }, "return <Card>", 0],
  ] as const)(
    "applies %j at a guarded opening tag",
    async (edit, expected, lineDelta) => {
      const initial =
        edit.action === "rename" ? source.replace(' title="old"', "") : source
      const { execute, read } = setup({ initial })
      const result = await execute("edit_element", {
        line: 3,
        expected_tag: "Text",
        ...edit,
      })
      expect(result).toMatchObject({ ok: true, lineDelta })
      if (edit.action !== "remove") {
        expect(result).toMatchObject({ line: 3, endLine: 3 + lineDelta })
      }
      expect((await read()).source).toContain(expected)
    }
  )

  it("diagnoses the wrong tag, a line inside a tag, and invalid action parameters", async () => {
    const { execute, commit } = setup()
    expect(
      await execute("edit_element", {
        line: 3,
        expected_tag: "Label",
        action: "remove",
      })
    ).toMatchObject({ error: { code: "ELEMENT_MISMATCH" } })
    expect(
      await execute("edit_element", {
        line: 4,
        expected_tag: "Card",
        action: "remove",
      })
    ).toMatchObject({
      error: {
        code: "ELEMENT_NOT_FOUND",
        message: expect.stringContaining(
          "Enclosing <Card> starts at line 2, column 10"
        ),
      },
    })
    expect(
      await execute("edit_element", {
        line: 3,
        expected_tag: "Text",
        action: "set_text",
      })
    ).toMatchObject({ error: { code: "INVALID_TOOL_INPUT" } })
    expect(commit).not.toHaveBeenCalled()
  })

  it("preserves line endings, supports module edits, and distinguishes span errors", async () => {
    const { execute, read } = setup({
      initial: source.replaceAll("\n", "\r\n"),
    })
    expect(
      await execute("edit_view", {
        old_string: "Hello</Text>\n",
        new_string: "World</Text>\n",
      })
    ).toMatchObject({ ok: true })
    expect((await read()).source).toContain("World</Text>\r\n")
    expect(
      await execute("edit_view", {
        module: "lib:copy",
        old_string: "Hello",
        new_string: "Ready",
      })
    ).toMatchObject({ ok: true })
    expect((await read()).modules?.["lib:copy"]).toContain("Ready")
    expect(replaceSourceSpan("a\na\n", "a\r\n", "b\r\n", true)).toEqual({
      ok: true,
      source: "b\nb\n",
    })
    expect(replaceSourceSpan("foo foo", "foo", "bar")).toMatchObject({
      code: "EDIT_MATCH",
      message: expect.stringContaining("multiple"),
    })
    expect(replaceSourceSpan("foo", "absent", "bar")).toMatchObject({
      code: "EDIT_MATCH",
      message: expect.stringContaining("not found"),
    })
  })

  it("shows the closest saved text when old_string is not found", () => {
    const view = `export function View() {
  return <Card>
    <Text title="old">Hello</Text>
    <Label>Done</Label>
  </Card>
}`
    expect(
      replaceSourceSpan(
        view,
        '  <Text title="new">Hello</Text>\n    <Label>Done</Label>',
        "  <Text>Bye</Text>"
      )
    ).toEqual({
      ok: false,
      code: "EDIT_MATCH",
      message:
        'old_string was not found in the source. The closest text is at lines 3-4:\n    <Text title="old">Hello</Text>\n    <Label>Done</Label>\nCopy old_string from it exactly.',
    })
    expect(
      replaceSourceSpan(
        view.replaceAll("\n", "\r\n"),
        "<Label>Done</Label>\r\n  </Cards>",
        ""
      )
    ).toMatchObject({
      message: expect.stringContaining(
        "at lines 4-5:\n    <Label>Done</Label>\n  </Card>\n"
      ),
    })
    expect(
      replaceSourceSpan(view, '3|     <Text title="old">Hello</Text>', "")
    ).toMatchObject({
      message:
        'old_string was not found in the source. Remove the line-number prefixes such as "12| ".',
    })
    expect(replaceSourceSpan(view, "  </Card>\n}\n", "")).toMatchObject({
      message: expect.stringContaining("at lines 5-6:"),
    })
    const long = Array.from({ length: 50 }, (_, index) => `line ${index}`)
    expect(
      replaceSourceSpan(long.join("\n"), [...long, "extra"].join("\n"), "")
    ).toMatchObject({
      message:
        "old_string was not found in the source. The closest text is at lines 1-50. Read those lines again and copy old_string from them exactly.",
    })
    expect(
      replaceSourceSpan(view, "  <Missing />\n  <Gone />", "")
    ).toMatchObject({
      message:
        "old_string was not found in the source. Read the declaration you are editing again and copy old_string from it exactly.",
    })
  })

  it("validates the catalog before commit and requires a full read of the current revision", async () => {
    const { execute, document, commit, read } = setup()
    expect(await execute("write_view", { source })).toMatchObject({
      error: { code: "STALE_VIEW" },
    })
    await execute("read_view", { full: true })
    expect(
      await execute("write_view", {
        source: "export const View = () => <Unknown />",
      })
    ).toMatchObject({ ok: false })
    expect(
      await execute("write_view", {
        source: 'export const View = () => <Card title="bad" />',
      })
    ).toMatchObject({ error: { code: "INVALID_PROP" } })
    expect(commit).not.toHaveBeenCalled()
    await document.commit(1, { source, modules })
    expect(await execute("write_view", { source })).toMatchObject({
      error: { code: "STALE_VIEW" },
    })
    await execute("read_view", { full: true })
    expect(
      await execute("write_view", { source: source.replace("Hello", "New") })
    ).toMatchObject({ ok: true })
    expect((await read()).source).toContain("New")
  })

  it("tells the model that a rejected write changed nothing", async () => {
    const { execute, commit } = setup({
      initial: `${source}\n\nfunction Extra() {\n  return <Text title={1}>Hi</Text>\n}`,
    })
    const retry =
      "Nothing was saved. A line in the error points into the rejected result, not the saved source. Fix the error, then retry the intended change against the saved source."
    const insert = {
      old_string: "  </Card>",
      new_string: "    <Extra />\n  </Card>",
    }
    expect(await execute("edit_view", insert)).toMatchObject({
      ok: false,
      error: { code: "INVALID_PROP" },
      retry,
    })
    expect(
      await execute("edit_view", { old_string: "Missing", new_string: "x" })
    ).toMatchObject({ error: { code: "EDIT_MATCH" }, retry })
    expect(commit).not.toHaveBeenCalled()
    expect(
      await execute("read_view", { module: "missing" })
    ).not.toHaveProperty("retry")
    expect(await execute("unknown_tool", {})).not.toHaveProperty("retry")
    expect(
      await execute("edit_view", {
        old_string: "title={1}",
        new_string: 'title="one"',
      })
    ).toMatchObject({ ok: true })
    expect(await execute("edit_view", insert)).toMatchObject({ ok: true })
  })

  it("uses compare-and-swap for overlapping edits", async () => {
    const { execute } = setup()
    const edit = (new_string: string) =>
      execute("edit_view", { old_string: "Hello", new_string })
    expect(await Promise.all([edit("First"), edit("Second")])).toMatchObject([
      { ok: true },
      { error: { code: "STALE_VIEW" } },
    ])
  })
})

it("formats clicked JSX and caller positions with exact remainder reads", () => {
  const jsx = `export const View = () => <Card><Report /></Card>
function Report() {
  return <Text>${Array.from({ length: 40 }, () => "hi").join("\n")}</Text>
}`
  const view = compileTsxView(jsx, { catalog, jsxCallSites: true })
  if (view.initialState !== undefined) {
    throw new Error("Expected a stateless view.")
  }
  const tree = view.render()
  if (
    !tree ||
    typeof tree === "string" ||
    typeof tree.children[0] !== "object"
  ) {
    throw new Error("Expected a JSX child.")
  }
  const position = view.sourceOf(tree.children[0])!
  expect(
    formatSelectionContext({ source: jsx, target: { position } })
  ).toMatchObject({
    declaration: "Report",
    context: expect.stringContaining(
      'Call read_view({"offset":33,"limit":10})'
    ),
  })
  const selection = formatSelectionContext({
    source: jsx,
    target: { position },
  })
  expect(selection?.context).toContain("Enclosing usage <Report> at line 1")
  expect(selection?.context).toContain("canSetText: true")
})
