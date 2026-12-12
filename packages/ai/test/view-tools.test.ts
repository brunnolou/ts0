import { Ts0Error } from "@ts0/core"
import { CatalogError, compileTsxView, defineCatalog, prop } from "@ts0/react"
import { describe, expect, it, vi } from "vitest"
import {
  applySourceEdits,
  createTs0ViewTools,
  editErrorMessage,
  formatSelectionContext,
  viewToolSchemas,
} from "../src/react.js"
import type {
  Ts0ViewToolsOptions,
  ViewDocument,
  ViewSnapshot,
} from "../src/react.js"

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

function setup({
  initial = source,
  server = true,
  limits,
}: Pick<Ts0ViewToolsOptions, "limits"> & {
  initial?: string
  server?: boolean
} = {}) {
  let snapshot: ViewSnapshot = { revision: 1, source: initial, modules }
  const commit = vi.fn<ViewDocument["commit"]>((revision, next) => {
    if (revision !== snapshot.revision) {
      return false
    }
    snapshot = { ...next, revision: Number(revision) + 1 }
    return true
  })
  const document: ViewDocument = { read: () => snapshot, commit }
  const adapter = createTs0ViewTools({
    catalog,
    limits,
    ...(server && { document }),
  })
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
    expect(instructions).toContain(
      "read_story({ full: true }) before write_story"
    )
    expect(instructions).toContain(
      `import catalog names from ${JSON.stringify(catalog.module)}`
    )
    const scoped = createTs0ViewTools({
      catalog,
      guestReference: "Catalog components are already in scope.",
    })
    expect(scoped.instructions).toContain("already in scope")
    expect(scoped.instructions).not.toContain(JSON.stringify(catalog.module))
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
    expect(await execute("list_components", { prefix: "Te" })).toEqual({
      ok: true,
      module: catalog.module,
      components: { Text: expect.any(Object) },
      notes: ["Pick a child of Card."],
    })
    expect(await execute("list_components", { prefix: "te" })).toMatchObject({
      components: {},
    })
    expect(await execute("list_components", { prefix: "" })).toMatchObject({
      error: { code: "INVALID_TOOL_INPUT" },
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

  it("points an unknown name an edit introduced at the same edit", async () => {
    const { execute, commit } = setup()
    const hint =
      " Declare it in the same call's edits as its first use, or declare it first."
    expect(
      await execute("edit_view", {
        edits: [
          {
            old_string: "Hello",
            new_string: "{greeting}",
          },
        ],
      })
    ).toMatchObject({
      error: {
        code: "UNKNOWN_IDENTIFIER",
        message: `Unknown identifier "greeting".${hint}`,
        line: 3,
      },
    })
    expect(
      await execute("edit_element", {
        line: 3,
        expected_tag: "Text",
        action: "replace",
        jsx: "<Badge />",
      })
    ).toMatchObject({
      error: {
        code: "UNKNOWN_IDENTIFIER",
        message: expect.stringMatching(
          /^Unknown component <Badge>\..* Declare it in the same call's edits as its first use, or declare it first\.$/
        ),
      },
    })
    // An inserted use of an undeclared component, as a host's own write
    // path reports it through editErrorMessage.
    const inserted = source.replace("  </Card>", "    <Zone />\n  </Card>")
    expect(
      await execute("edit_view", {
        edits: [
          {
            old_string: "  </Card>",
            new_string: "    <Zone />\n  </Card>",
          },
        ],
      })
    ).toMatchObject({
      error: {
        message: `Unknown component <Zone>. Declare it as a component or import it.${hint}`,
        line: 4,
      },
    })
    const unknown = {
      code: "UNKNOWN_IDENTIFIER",
      message: "Unknown component <Zone>.",
      line: 4,
    }
    expect(editErrorMessage(unknown, { before: source, after: inserted })).toBe(
      `Unknown component <Zone>.${hint}`
    )
    expect(
      editErrorMessage(
        { ...unknown, module: "lib:copy" },
        { before: source, after: inserted }
      )
    ).toBe("Unknown component <Zone>.")
    // A name outside the changed text keeps the core message.
    const declared = setup({
      initial: source
        .replace("{", '{\n  const label = "old"')
        .replace('title="old"', "title={label}"),
    })
    expect(
      await declared.execute("edit_view", {
        edits: [
          {
            old_string: 'const label = "old"',
            new_string: 'const title = "old"',
          },
        ],
      })
    ).toMatchObject({
      error: {
        code: "UNKNOWN_IDENTIFIER",
        message: 'Unknown identifier "label". Did you mean "Label"?',
      },
    })
    expect(commit).not.toHaveBeenCalled()
  })

  it("applies a list of edits in order as one write", async () => {
    const { execute, commit, read } = setup({
      initial: source.replace(
        "  </Card>",
        '    <Text title="b">Hello</Text>\n  </Card>'
      ),
    })
    // replace_all in a list, then an edit that matches the text it wrote.
    expect(
      await execute("edit_view", {
        edits: [
          { old_string: "Hello", new_string: "Hey", replace_all: true },
          { old_string: 'title="b">Hey', new_string: 'title="b">Bye' },
        ],
      })
    ).toMatchObject({ ok: true, budget: { fuelUsed: expect.any(Number) } })
    expect(commit).toHaveBeenCalledOnce()
    expect((await read()).source).toContain(
      '<Text title="old">Hey</Text>\n    <Text title="b">Bye</Text>'
    )
    // A component declared and used in one call.
    expect(
      await execute("edit_view", {
        edits: [
          {
            old_string: "export function View() {",
            new_string:
              "function Note() {\n  return <Label>Note</Label>\n}\n\nexport function View() {",
          },
          { old_string: "  </Card>", new_string: "    <Note />\n  </Card>" },
        ],
      })
    ).toMatchObject({ ok: true })
    expect(commit).toHaveBeenCalledTimes(2)
    expect((await read()).source).toContain("<Note />")
  })

  it("saves nothing when any edit in a list fails", async () => {
    const { execute, commit, read } = setup()
    expect(
      await execute("edit_view", {
        edits: [
          { old_string: "Hello", new_string: "Hi" },
          { old_string: "Card", new_string: "Card" },
          { old_string: "Hi", new_string: "Hey" },
          { old_string: "Text", new_string: "Text" },
        ],
      })
    ).toMatchObject({
      error: {
        code: "EDIT_MATCH",
        message: expect.stringContaining(
          "edits[1], edits[3]: old_string is identical"
        ),
      },
    })
    expect(
      await execute("edit_view", {
        edits: [
          { old_string: "Hello", new_string: "Hi" },
          { old_string: "Missing", new_string: "x" },
          { old_string: "Hi", new_string: "Hey" },
        ],
      })
    ).toMatchObject({
      error: {
        code: "EDIT_MATCH",
        message: expect.stringMatching(/^edits\[1\]: old_string was not found/),
      },
    })
    // Each edit applies but the result fails its checks.
    expect(
      await execute("edit_view", {
        edits: [
          { old_string: "Hello", new_string: "Hi" },
          { old_string: 'title="old"', new_string: "title={1}" },
        ],
      })
    ).toMatchObject({ error: { code: "INVALID_PROP" } })
    expect(
      await execute("edit_view", {
        edits: [
          { old_string: "Hello", new_string: "Hi" },
          { old_string: "Hi", new_string: "Hello" },
        ],
      })
    ).toMatchObject({ error: { code: "EDIT_NOOP" } })
    expect(commit).not.toHaveBeenCalled()
    expect((await read()).source).toBe(source)
  })

  it("bounds the edits list and names a nested input issue by index", async () => {
    const { execute } = setup()
    const edit = { old_string: "Hello", new_string: "Hi" }
    expect(await execute("edit_view", { edits: [] })).toMatchObject({
      error: { code: "INVALID_TOOL_INPUT" },
    })
    expect(
      await execute("edit_view", { edits: Array(21).fill(edit) })
    ).toMatchObject({ error: { code: "INVALID_TOOL_INPUT" } })
    expect(
      await execute("edit_view", {
        edits: [edit, { old_string: "", new_string: "x" }],
      })
    ).toMatchObject({
      error: {
        message: expect.stringContaining("edits[1].old_string: "),
      },
    })
  })

  it("names the nearest element start lines for a missing element", async () => {
    const { execute } = setup()
    const missing = (line: number) =>
      execute("edit_element", { line, expected_tag: "Text", action: "remove" })
    expect(await missing(99)).toMatchObject({
      error: {
        code: "ELEMENT_NOT_FOUND",
        message: "No JSX element starts at line 99. Elements start at line 3.",
      },
    })
    expect(await missing(1)).toMatchObject({
      error: {
        message: "No JSX element starts at line 1. Elements start at line 2.",
      },
    })
    expect(await missing(4)).toMatchObject({
      error: {
        message: "No JSX element starts at line 4. Elements start at line 3.",
      },
    })
  })

  it("names the expected and unknown keys of an invalid input in one line", async () => {
    const { execute } = setup()
    expect(
      await execute("edit_view", { oldString: "Hello", newString: "Hi" })
    ).toMatchObject({
      error: {
        code: "INVALID_TOOL_INPUT",
        message:
          "Expected { edits, module? }; unknown keys oldString, newString.",
      },
    })
    expect(
      await execute("edit_element", {
        line: "3",
        expected_tag: "Text",
        action: "remove",
      })
    ).toMatchObject({
      error: {
        message: expect.stringMatching(
          /^Expected \{ line, expected_tag, column\?, .*\}; line: [^\n]*\.$/
        ),
      },
    })
  })

  it("preserves line endings, supports module edits, and distinguishes span errors", async () => {
    const { execute, read } = setup({
      initial: source.replaceAll("\n", "\r\n"),
    })
    expect(
      await execute("edit_view", {
        edits: [
          {
            old_string: "Hello</Text>\n",
            new_string: "World</Text>\n",
          },
        ],
      })
    ).toMatchObject({ ok: true })
    expect((await read()).source).toContain("World</Text>\r\n")
    expect(
      await execute("edit_view", {
        edits: [
          {
            old_string: "Hello",
            new_string: "Ready",
          },
        ],
        module: "lib:copy",
      })
    ).toMatchObject({ ok: true })
    expect((await read()).modules?.["lib:copy"]).toContain("Ready")
    expect(
      applySourceEdits("a\na\n", [
        { old_string: "a\r\n", new_string: "b\r\n", replace_all: true },
      ])
    ).toEqual({
      ok: true,
      source: "b\nb\n",
    })
    expect(
      applySourceEdits("foo foo", [{ old_string: "foo", new_string: "bar" }])
    ).toMatchObject({
      code: "EDIT_MATCH",
      message: expect.stringContaining("multiple"),
    })
    expect(
      applySourceEdits("foo", [{ old_string: "absent", new_string: "bar" }])
    ).toMatchObject({
      code: "EDIT_MATCH",
      message: expect.stringContaining("not found"),
    })
  })

  it.each(["\n", "\r\n"])(
    "bounds replace_all output with line ending %j",
    async (eol) => {
      const old_string = "// old\n"
      const new_string = "// line one\n// line two\n"
      const initial = `${source}\n${old_string.repeat(2)}`.replaceAll("\n", eol)
      const expected = `${source}\n${new_string.repeat(2)}`.replaceAll(
        "\n",
        eol
      )
      const edit = { old_string, new_string, replace_all: true }
      const maxSourceLength = expected.length - 1
      const rejected = setup({ initial, limits: { maxSourceLength } })
      expect(applySourceEdits(initial, [edit], maxSourceLength)).toMatchObject({
        ok: false,
        code: "SOURCE_LIMIT",
      })
      expect(
        await rejected.execute("edit_view", { edits: [edit] })
      ).toMatchObject({
        ok: false,
        error: { code: "SOURCE_LIMIT" },
      })
      expect(rejected.commit).not.toHaveBeenCalled()

      const accepted = setup({
        initial,
        limits: { maxSourceLength: expected.length },
      })
      expect(
        await accepted.execute("edit_view", { edits: [edit] })
      ).toMatchObject({
        ok: true,
      })
      expect((await accepted.read()).source).toBe(expected)
    }
  )

  it("rejects a limit outside the core source bounds", () => {
    const ab = { old_string: "a", new_string: "b" }
    expect(applySourceEdits("a", [ab], 0)).toMatchObject({
      ok: false,
      code: "INVALID_LIMIT",
    })
    expect(applySourceEdits("a", [ab], Number.MAX_SAFE_INTEGER)).toMatchObject({
      ok: false,
      code: "INVALID_LIMIT",
    })
  })

  it("counts each preserved line ending in a mixed source", () => {
    const edit = { old_string: "x\n", new_string: "y\n\n", replace_all: true }
    expect(applySourceEdits("x\nx\r\n", [edit], 8)).toEqual({
      ok: true,
      source: "y\n\ny\r\n\r\n",
    })
    expect(applySourceEdits("x\nx\r\n", [edit], 7)).toMatchObject({
      ok: false,
      code: "SOURCE_LIMIT",
    })
  })

  it("bounds an unused library edit before commit", async () => {
    const module = "lib:copy"
    const old_string = "Hello"
    const new_string = "x".repeat(source.length)
    const expected = modules[module].replace(old_string, new_string)
    const { execute, commit, read } = setup({
      limits: { maxSourceLength: expected.length },
    })
    const edit = { old_string, new_string }
    expect(
      await execute("edit_view", {
        edits: [{ ...edit, new_string: `${new_string}x` }],
        module,
      })
    ).toMatchObject({ ok: false, error: { code: "SOURCE_LIMIT" } })
    expect(commit).not.toHaveBeenCalled()
    expect(await execute("edit_view", { edits: [edit], module })).toMatchObject(
      { ok: true }
    )
    expect((await read()).modules?.[module]).toBe(expected)
  })

  it("shows the closest saved text when old_string is not found", () => {
    const view = `export function View() {
  return <Card>
    <Text title="old">Hello</Text>
    <Label>Done</Label>
  </Card>
}`
    const closest =
      "edits[0]: old_string was not found. Copy it exactly from the closest saved text, "
    const reread =
      "edits[0]: old_string was not found. Reread the code you are editing and copy old_string exactly."
    const miss = (oldString: string, text = view) =>
      applySourceEdits(text, [{ old_string: oldString, new_string: "x" }])
    expect(
      miss('  <Text title="new">Hello</Text>\n    <Label>Done</Label>')
    ).toEqual({
      ok: false,
      code: "EDIT_MATCH",
      message: `${closest}lines 3-4:\n    <Text title="old">Hello</Text>\n    <Label>Done</Label>`,
    })
    // A trailing line break does not widen the excerpt to the next line.
    expect(miss("    <Label>Done</Label>\n  </Cards>\n")).toMatchObject({
      message: `${closest}lines 4-5:\n    <Label>Done</Label>\n  </Card>`,
    })
    expect(
      miss("<Label>Done</Label>\r\n  </Cards>", view.replaceAll("\n", "\r\n"))
    ).toMatchObject({
      message: `${closest}lines 4-5:\n    <Label>Done</Label>\n  </Card>`,
    })
    expect(miss("  </Card>\n}\nextra")).toMatchObject({
      message: `${closest}lines 5-6:\n  </Card>\n}`,
    })
    expect(
      miss('  <Card>\n3|     <Text title="old">Hello</Text>')
    ).toMatchObject({
      message:
        'edits[0]: old_string was not found. Remove line-number prefixes such as "12| ".',
    })
    // Unique lines that place old_string at different offsets.
    expect(
      miss('    <Label>Done</Label>\n    <Text title="old">Hello</Text>')
    ).toMatchObject({
      message: reread,
    })
    expect(miss("  <Missing />\n  <Gone />")).toMatchObject({ message: reread })
    const long = `const a = 1\nconst b = "${"x".repeat(5000)}"`
    expect(miss("const a = 1\nconst b = 2", long)).toMatchObject({
      message: reread,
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
      "Nothing was saved. Fix the error, then retry the intended change."
    const insert = {
      old_string: "  </Card>",
      new_string: "    <Extra />\n  </Card>",
    }
    expect(await execute("edit_view", { edits: [insert] })).toMatchObject({
      ok: false,
      error: { code: "INVALID_PROP" },
      retry,
    })
    expect(
      await execute("edit_view", {
        edits: [{ old_string: "Missing", new_string: "x" }],
      })
    ).toMatchObject({ error: { code: "EDIT_MATCH" }, retry })
    expect(commit).not.toHaveBeenCalled()
    expect(
      await execute("read_view", { module: "missing" })
    ).not.toHaveProperty("retry")
    expect(await execute("unknown_tool", {})).not.toHaveProperty("retry")
    expect(
      await execute("edit_view", {
        edits: [
          {
            old_string: "title={1}",
            new_string: 'title="one"',
          },
        ],
      })
    ).toMatchObject({ ok: true })
    expect(await execute("edit_view", { edits: [insert] })).toMatchObject({
      ok: true,
    })
  })

  it("passes a host's commit refusal through and fixes a malformed one", async () => {
    const { execute, commit, read } = setup()
    const edit = () =>
      execute("edit_view", {
        edits: [{ old_string: "Hello", new_string: "Hi" }],
      })
    commit.mockReturnValueOnce({
      code: "USER_DECLINED",
      message: "The user declined the change.",
    })
    expect(await edit()).toEqual({
      ok: false,
      error: {
        code: "USER_DECLINED",
        message: "The user declined the change.",
      },
    })
    commit.mockResolvedValueOnce({ code: "INVALID_CLASS", message: "No." })
    expect(
      await execute("edit_element", {
        line: 3,
        expected_tag: "Text",
        action: "set_prop",
        prop: "title",
        value: "new",
      })
    ).toMatchObject({ error: { code: "INVALID_CLASS", message: "No." } })
    commit.mockReturnValueOnce({
      code: "INVALID_CLASS",
      message: "x".repeat(4097),
    })
    expect(await edit()).toMatchObject({
      error: {
        code: "COMMIT_REFUSED",
        message: "The host refused the change.",
      },
    })
    commit.mockReturnValueOnce(false)
    expect(await edit()).toMatchObject({
      error: { code: "STALE_VIEW" },
      retry: expect.any(String),
    })
    expect((await read()).source).toBe(source)
    expect(await edit()).toMatchObject({ ok: true })
  })

  it("refuses a write whose initial render the styles hook refuses", async () => {
    let snapshot: ViewSnapshot = { revision: 1, source }
    const commit = vi.fn<ViewDocument["commit"]>((revision, next) => {
      snapshot = { ...next, revision: Number(revision) + 1 }
      return true
    })
    const styles = vi.fn(async (tree: unknown) =>
      JSON.stringify(tree).includes("bad")
        ? { code: "INVALID_CLASS", message: "Unknown class bad." }
        : ".ok {}"
    )
    const { execute } = createTs0ViewTools({
      catalog,
      document: { read: () => snapshot, commit },
      compileView: ({ source, modules }) => ({
        view: compileTsxView(source, { catalog, modules }),
        styles,
      }),
    })
    expect(
      await execute("edit_view", {
        edits: [{ old_string: "Hello", new_string: "bad" }],
      })
    ).toEqual({
      ok: false,
      error: { code: "INVALID_CLASS", message: "Unknown class bad." },
    })
    expect(commit).not.toHaveBeenCalled()
    styles.mockRejectedValueOnce(new Error("host detail"))
    expect(
      await execute("edit_view", {
        edits: [{ old_string: "Hello", new_string: "Hi" }],
      })
    ).toMatchObject({ error: { code: "STYLES_FAILED" } })
    expect(
      await execute("edit_view", {
        edits: [{ old_string: "Hello", new_string: "Hi" }],
      })
    ).toMatchObject({ ok: true })
    expect(snapshot.source).toContain("Hi")
  })

  it("aborts a direct write while its styles hook stalls", async () => {
    const commit = vi.fn<ViewDocument["commit"]>(() => true)
    const styles = vi.fn(() => new Promise<string>(() => {}))
    const { execute } = createTs0ViewTools({
      catalog,
      document: { read: () => ({ revision: 1, source }), commit },
      compileView: ({ source, modules }) => ({
        view: compileTsxView(source, { catalog, modules }),
        styles,
      }),
    })
    const controller = new AbortController()
    const pending = execute(
      "edit_view",
      { edits: [{ old_string: "Hello", new_string: "Hi" }] },
      undefined,
      undefined,
      controller.signal
    )
    await vi.waitFor(() => expect(styles).toHaveBeenCalledOnce())
    controller.abort()
    expect(await pending).toMatchObject({
      ok: false,
      error: { code: "TASK_ABORTED" },
    })
    expect(commit).not.toHaveBeenCalled()
  })

  it("compiles with compileTsxView, the catalog, limits and modules by default", async () => {
    const initial = `import { copy } from "lib:copy"\n${source.replace("Hello", "{copy()}")}`
    const document: ViewDocument = {
      read: () => ({ revision: 1, source: initial, modules }),
      commit: () => true,
    }
    const limits = { maxFuel: 54321 }
    const { execute } = createTs0ViewTools({ catalog, limits, document })
    expect(await execute("read_view", {})).toMatchObject({
      budget: { maxFuel: 54321 },
    })
    expect(
      await execute("edit_view", {
        edits: [{ old_string: '"old"', new_string: "{1}" }],
      })
    ).toMatchObject({ error: { code: "INVALID_PROP" } })
  })

  it("measures a stateful compileView result from its initial state", async () => {
    const compiled = compileTsxView(
      `export const initialState = (data: { n: number }) => ({ n: data.n + 1 })
export const reducer = (state: { n: number }) => state
export const View = (data: { n: number }, state: { n: number }) => <Label>{state.n}</Label>`,
      { catalog }
    )
    if (compiled.initialState === undefined) {
      throw new Error("Expected a stateful view.")
    }
    const renderWithMetrics = vi.fn(compiled.renderWithMetrics)
    const { execute } = createTs0ViewTools({
      catalog,
      data: { n: 7 },
      document: { read: () => ({ revision: 1, source }), commit: () => true },
      compileView: () => ({ view: { ...compiled, renderWithMetrics } }),
    })
    expect(await execute("read_view", {})).toMatchObject({ ok: true })
    expect(renderWithMetrics).toHaveBeenCalledWith({ n: 7 }, { n: 8 })
  })

  it.each([
    [new Ts0Error("UNKNOWN_IDENTIFIER", "Unknown x.", { line: 2, column: 3 })],
    [new CatalogError("INVALID_PROP", "Bad prop.", { line: 2, column: 3 })],
  ])("rejects a write when compileView throws %s", async (thrown) => {
    const commit = vi.fn<ViewDocument["commit"]>(() => true)
    const { execute } = createTs0ViewTools({
      catalog,
      document: { read: () => ({ revision: 1, source }), commit },
      compileView: () => {
        throw thrown
      },
    })
    expect(
      await execute("edit_view", {
        edits: [{ old_string: "Hello", new_string: "Hi" }],
      })
    ).toEqual({
      ok: false,
      error: { code: thrown.code, message: thrown.message, line: 2, column: 3 },
      retry: expect.any(String),
    })
    expect(commit).not.toHaveBeenCalled()
  })

  it("hides a host error that compileView throws", async () => {
    const { execute } = createTs0ViewTools({
      catalog,
      document: { read: () => ({ revision: 1, source }), commit: () => true },
      compileView: () => {
        throw new Error("secret host detail")
      },
    })
    const result = await execute("edit_view", {
      edits: [
        {
          old_string: "Hello",
          new_string: "Hi",
        },
      ],
    })
    expect(result).toMatchObject({
      error: {
        code: "RENDER_ERROR",
        message: "Could not render the TSX view.",
      },
    })
    expect(JSON.stringify(result)).not.toContain("secret")
  })

  it("uses compare-and-swap for overlapping edits", async () => {
    const { execute } = setup()
    const edit = (new_string: string) =>
      execute("edit_view", { edits: [{ old_string: "Hello", new_string }] })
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
