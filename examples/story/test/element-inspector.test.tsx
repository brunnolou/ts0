import type { JsxEdit } from "@ts0/core/source"
import { renderToStaticMarkup } from "react-dom/server"
import { renderTree } from "@ts0/react"
import {
  removeElement,
  renameElement,
  replaceLiteral,
  setLiteralProp,
} from "@ts0/core/source"
import { describe, expect, it } from "vitest"
import { storySelection, userParts } from "../src/chat-selection"
import { components } from "../src/catalog"
import { ElementInspector } from "../src/element-inspector"
import { resolveDraft, shouldAutoCommit, SourceView } from "../src/source-view"
import { persist, restore } from "../src/storage"
import { createStory, sourceAt } from "../src/story"
import type { Story, StoryTree } from "../src/story"
import { changedSourceLines, storyMarks } from "../src/story-changes"
import type { StorySites } from "../src/story-changes"
import {
  inspectElement,
  inspectionRole,
  rebaseInspection,
} from "../src/story-elements"
import type { InspectionTarget } from "../src/story-elements"
import { makeStoryFragment, readStoryFragment } from "../src/story-share"
import { executeTool } from "../src/story-tools"

type Node = Exclude<StoryTree, string | null>

function findAll(tree: StoryTree, tag: string): Node[] {
  return typeof tree === "object" && tree !== null
    ? [
        ...(tree.type === tag ? [tree] : []),
        ...tree.children.flatMap((child) => findAll(child, tag)),
      ]
    : []
}

function trace(story: Story, tag: string, index = 0) {
  const snapshot = story.read()
  return inspectElement(
    snapshot,
    snapshot.sourceOf(findAll(snapshot.tree, tag)[index])!
  )!
}

function apply(story: Story, target: InspectionTarget, update: () => JsxEdit) {
  return story.editSource(story.read().revision, target.position.module, update)
}

const entry = [
  'import { Card } from "lib:card"',
  'export const View = () => <article><Card title="First" count={1} visible /><Card title="Second" count={2} visible /></article>',
].join("\n")
const modules = {
  "lib:card": [
    'import { Heading } from "lib:heading"',
    "export const Card = ({ title, count, visible }) => <section><Heading title={title} /><p>Shared note</p><p>{count}</p>{visible && <p>Visible</p>}</section>",
  ].join("\n"),
  "lib:heading":
    'export const Heading = ({ title }) => <h2 className="font-serif">{title}</h2>',
}
const createModularStory = () =>
  createStory(entry, undefined, undefined, modules)
const noop = () => undefined

function renderInspector(target: InspectionTarget, node: Node) {
  return renderToStaticMarkup(
    <ElementInspector
      targets={[target]}
      active={target}
      node={node}
      onSelect={noop}
      onEdit={noop}
      onAsk={noop}
    />
  )
}

function fieldOptions(html: string, field: string) {
  const options = new RegExp(
    `<select[^>]*aria-label="${field}"[^>]*>(.*?)</select>`
  ).exec(html)?.[1]
  return (
    options &&
    [...options.matchAll(/<option value="([^"]*)"/g)].map((match) => match[1])
  )
}

describe("Story Studio element inspection", () => {
  it("keeps a short DOM lookup ID and resolves the full seed breadcrumb", async () => {
    const story = await createStory()
    const { tree, sourceOf } = story.read()
    const heading = findAll(tree, "h2").find(
      (node) => node.children[0] === "The hours after sunset"
    )!
    const origin = sourceOf(heading)!
    const sites: StorySites = new Map()
    const html = renderToStaticMarkup(
      renderTree(tree, components, {
        nodeAttributes: storyMarks(tree, undefined, sourceOf, sites),
      })
    )
    const id =
      /<h2 [^>]*data-story-site="([a-z0-9]+)">The hours after sunset/.exec(
        html
      )?.[1]
    expect(id).toBeDefined()
    expect(id!.length).toBeLessThan(4)
    const site = sites.get(id!)!
    expect(site.position).toEqual(origin)
    expect(site.node).toBe(heading)
    expect(origin.callSites).toHaveLength(2)

    const { targets, active } = inspectElement(story.read(), site.position)!
    expect(targets.map(({ element }) => element.name)).toEqual([
      "AfterSunset",
      "Section",
      "h2",
    ])
    expect(targets.map(inspectionRole)).toEqual([
      "Page usage",
      "Page usage",
      "Element definition",
    ])
    expect(active).toBe(1)
    expect(targets[active].literalProps).toEqual([
      { key: "title", kind: "literal", value: "The hours after sunset" },
    ])

    const render = (index: number) =>
      renderToStaticMarkup(
        <ElementInspector
          targets={targets}
          active={targets[index]}
          onSelect={noop}
          onEdit={noop}
          onAsk={noop}
        />
      )
    expect(render(active)).toContain('aria-label="title"')
    expect(render(active)).toContain(
      "<span>Page usage</span><code>&lt;Section&gt;</code>"
    )
    expect(render(active)).not.toContain("<code>View.ts0.tsx:")
    expect(render(2)).toContain("<summary>Style (className)</summary>")
    expect(render(2)).not.toContain('aria-label="Text"')
    expect(render(2)).toMatch(
      /aria-pressed="true"[^>]*><span>Element definition/
    )
  })

  it("edits usage props, literal text and tag names through undoable revisions", async () => {
    const story = await createStory(
      "function Heading({ title }) { return <h2>{title}</h2> }\n" +
        'export const View = () => <article><Heading title="Before"/><p>Copy</p></article>'
    )
    const old = story.read()
    const { targets, active } = trace(story, "h2")
    const usage = targets[active]
    const edit = setLiteralProp(usage.element, "title", "After")
    expect(await apply(story, usage, () => edit)).toMatchObject({ ok: true })
    expect(findAll(story.read().tree, "h2")[0].children).toEqual(["After"])

    const rebased = rebaseInspection(targets, undefined, edit)!
    expect(inspectElement(story.read(), rebased)?.targets[1].element).toBe(
      edit.elementOf(targets[1].element)
    )
    const heading = trace(story, "h2").targets[1]
    await apply(story, heading, () => renameElement(heading.element, "h3"))
    expect(findAll(story.read().tree, "h3")[0].children).toEqual(["After"])

    const text = trace(story, "p").targets[0]
    await apply(story, text, () => replaceLiteral(text.text!, 'a < b & "c"'))
    expect(findAll(story.read().tree, "p")[0].children).toEqual(['a < b & "c"'])
    const removable = trace(story, "p").targets[0]
    expect(removable.element.removeBlocked).toBeUndefined()
    await apply(story, removable, () => removeElement(removable.element))
    expect(findAll(story.read().tree, "p")).toEqual([])

    await story.undo()
    expect(findAll(story.read().tree, "p")[0].children).toEqual(['a < b & "c"'])
    await story.undo()
    expect(findAll(story.read().tree, "p")[0].children).toEqual(["Copy"])
    await story.undo()
    expect(findAll(story.read().tree, "h2")[0].children).toEqual(["After"])
    await story.undo()
    expect(story.read().source).toBe(old.source)
    await story.redo()
    expect(findAll(story.read().tree, "h2")[0].children).toEqual(["After"])
    expect(
      await story.editSource(old.revision, undefined, () => edit)
    ).toBeUndefined()
  })

  it("explains dynamic props and disables removal of a mapped expression", async () => {
    const story = await createStory(
      'export const View = () => <article>{["p-2", "p-4"].map(c => <div className={c}>{c}</div>)}</article>'
    )
    const { targets, active } = trace(story, "div")
    const target = targets[active]
    expect(target.element.attributes).toContainEqual({
      key: "className",
      kind: "dynamic",
    })
    expect(target.element.removeBlocked).toBe("not-direct-child")
    const html = renderToStaticMarkup(
      <ElementInspector
        targets={targets}
        active={target}
        onSelect={noop}
        onEdit={noop}
        onAsk={noop}
      />
    )
    expect(html).toContain("className={…}")
    expect(html).not.toContain('aria-label="className"')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Remove block<\/button>/)
    expect(html).toContain("Only direct JSX children can be removed.")
    expect(html).toContain("Ask AI to edit &lt;div&gt; (line 1)")
    expect(
      await apply(story, target, () => removeElement(target.element))
    ).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    })
    expect(story.read().history.revisions).toHaveLength(1)
  })

  it.each([
    [
      "editable text",
      '{["Dynamic"].map(label => <div>Copy</div>)}',
      "div",
      'aria-label="Text"',
    ],
    [
      "editable style",
      '{["Dynamic"].map(label => <div className="italic">{label}</div>)}',
      "div",
      'aria-label="className"',
    ],
    [
      "removable literal prop",
      '{["Dynamic"].map(label => <Box note={null}>{label}</Box>)}',
      "div",
      'aria-label="Remove note"',
    ],
    [
      "a tag switcher",
      '{["Dynamic"].map(label => <p>{label}</p>)}',
      "p",
      'aria-label="Text tag"',
    ],
    ["a removable block", "<div />", "div", ">Remove block</button>"],
  ])("hides Ask AI when the target has %s", async (_, child, tag, control) => {
    const story = await createStory(
      "function Box({ children }) { return <div>{children}</div> }\n" +
        `export const View = () => <article>${child}</article>`
    )
    const { targets } = trace(story, tag)
    const html = renderToStaticMarkup(
      <ElementInspector
        targets={targets}
        active={targets[0]}
        onSelect={noop}
        onEdit={noop}
        onAsk={noop}
      />
    )
    expect(html).toContain(control)
    expect(html).not.toContain("Ask AI to edit")
  })

  it("shows a known dynamic prop alongside a spread and explains adjacent text", async () => {
    const story = await createStory(
      'export const View = () => <article>before<p {...{}} className={["italic"][0]}>Copy</p>after</article>'
    )
    const { targets, active } = trace(story, "p")
    const target = targets[active]
    expect(target.element.propEditsBlocked).toBe("spread")
    const html = renderToStaticMarkup(
      <ElementInspector
        targets={targets}
        active={target}
        onSelect={noop}
        onEdit={noop}
        onAsk={noop}
      />
    )
    expect(html).toContain("className={…}")
    expect(html).toContain("Removing this block would change adjacent text.")
  })

  it("removes optional literal props and leaves a rejected style edit out of history", async () => {
    const story = await createStory(
      'export const View = () => <article><p className="italic">Copy</p></article>'
    )
    const target = trace(story, "p").targets[0]
    expect(target.element.propEditsBlocked).toBeUndefined()
    expect(
      await apply(story, target, () =>
        setLiteralProp(target.element, "className", "studio-header")
      )
    ).toMatchObject({ ok: false, error: { code: "INVALID_CLASS" } })
    expect(story.read().history.revisions).toHaveLength(1)
    expect(
      await apply(story, target, () =>
        setLiteralProp(target.element, "className", undefined)
      )
    ).toMatchObject({ ok: true })
    expect(story.read().source).toContain("<p>Copy</p>")
    await story.undo()
    expect(story.read().source).toContain('<p className="italic">Copy</p>')
  })

  it("renders catalog enum choices and preserves an out-of-range literal", async () => {
    const story = await createStory(
      'export const View = () => <svg><text x={40} textAnchor="middle">Label</text></svg>'
    )
    const { targets, active } = trace(story, "text")
    const target = targets[active]
    const render = (active: InspectionTarget) =>
      renderToStaticMarkup(
        <ElementInspector
          targets={[active]}
          active={active}
          onSelect={noop}
          onEdit={noop}
          onAsk={noop}
        />
      )
    expect(render(target)).toMatch(
      /<select[^>]*aria-label="textAnchor"[^>]*><option value="start">start<\/option><option value="middle" selected="">middle<\/option><option value="end">end<\/option><\/select>/
    )
    expect(render(target)).toContain('aria-label="Remove textAnchor"')
    const outOfRange = {
      ...target,
      literalProps: target.literalProps.map((prop) =>
        prop.key === "textAnchor" ? { ...prop, value: "legacy" } : prop
      ),
    }
    expect(render(outOfRange)).toContain(
      '<option value="legacy" selected="">legacy</option>'
    )
    expect(render({ ...target, usage: true })).toMatch(
      /<input[^>]*aria-label="textAnchor"/
    )
  })

  it("offers the seed BarChart's evaluated fields and saves the chosen axis", async () => {
    const story = await createStory()
    const [bar] = findAll(story.read().tree, "BarChart")
    const definition = trace(story, "BarChart").targets.at(-1)!
    const html = renderInspector(definition, bar)
    expect(fieldOptions(html, "x")).toEqual(["zone", "nights"])
    expect(fieldOptions(html, "y")).toEqual(["nights"])

    expect(
      await apply(story, definition, () =>
        setLiteralProp(definition.element, "x", "nights")
      )
    ).toMatchObject({ ok: true })
    expect(story.read().source).toMatch(
      /<BarChart\s+rows=\{bars\}\s+x="nights"/
    )
    const [updated] = findAll(story.read().tree, "BarChart")
    expect(updated.props.x).toBe("nights")
    expect(
      renderInspector(trace(story, "BarChart").targets.at(-1)!, updated)
    ).toContain('<option value="nights" selected="">nights</option>')
  })

  it("collects ScatterChart keys across sparse rows and filters them by value type", async () => {
    const story = await createStory(`
      const points = [
        { label: "First", count: 1, mixed: false, shown: true },
        { mixed: "Second", later: 2 },
        { mixed: 3 },
      ]
      export const View = () => <ScatterChart rows={points} x="label" y="count" pointLabel="legacy" />
    `)
    const [scatter] = findAll(story.read().tree, "ScatterChart")
    const [definition] = trace(story, "ScatterChart").targets
    const html = renderInspector(definition, scatter)
    expect(fieldOptions(html, "x")).toEqual([
      "label",
      "count",
      "mixed",
      "shown",
      "later",
    ])
    expect(fieldOptions(html, "y")).toEqual(["count", "mixed", "later"])
    expect(fieldOptions(html, "pointLabel")).toEqual([
      "legacy",
      "label",
      "mixed",
    ])
    expect(html).toContain('<option value="legacy" selected="">legacy</option>')

    const usage = renderInspector({ ...definition, usage: true }, scatter)
    expect(usage).toMatch(/<input[^>]*aria-label="x"/)
    const empty = renderInspector(definition, {
      ...scatter,
      props: { ...scatter.props, rows: [] },
    })
    expect(empty).toMatch(/<input[^>]*aria-label="y"/)
  })

  it.each([
    ['"id:asc"', ["id:asc", "id", "value"]],
    ['["id:asc"][0]', undefined],
  ])(
    "offers DataTable fields for literal rowKey and sort with sort=%s",
    async (sort, sortOptions) => {
      const story = await createStory(`
        export const initialState = () => ({})
        export const reducer = (state) => state
        export const View = () => <DataTable label="Rows" rows={[{ id: "a", value: 1 }]} columns={[{ field: "value", label: "Value" }]} rowKey="id" sort={${sort}} onSort={{ type: "sort" }} />
      `)
      const [table] = findAll(story.read().tree, "DataTable")
      const [definition] = trace(story, "DataTable").targets
      const html = renderInspector(definition, table)
      expect(fieldOptions(html, "rowKey")).toEqual(["id", "value"])
      expect(fieldOptions(html, "sort")).toEqual(sortOptions)
    }
  )

  it("uses the compiler's line breaks in source navigation and Chat context", async () => {
    const story = await createStory(
      "function Blurb() {\r  return <p>Copy</p>\u2028}\nexport const View = () => <Blurb/>"
    )
    const snapshot = story.read()
    const target = trace(story, "p").targets.at(-1)!
    expect(target.position.line).toBe(2)
    const selection = storySelection(snapshot, target, snapshot.revision)
    expect(selection).toMatchObject({ line: 2, declaration: "Blurb" })
    expect(selection.context).toContain("2| <p>Copy</p>")
    const html = renderToStaticMarkup(
      <SourceView
        snapshot={snapshot}
        changed={new Map()}
        follow={target.position}
      />
    )
    const line2 =
      /data-line="2"[^>]*>([\s\S]*?)<\/span>(?=<span class="source-line"|<\/pre>)/.exec(
        html
      )?.[1]
    expect(line2?.replace(/<[^>]+>/g, "")).toContain("return &lt;p&gt;Copy")
  })

  it("edits three source tiers and shares, saves and streams the accepted module files", async () => {
    const story = await createModularStory()
    const { targets, active } = trace(story, "h2")
    expect(
      targets.map(({ element, position }) => [element.name, position.module])
    ).toEqual([
      ["Card", undefined],
      ["Heading", "lib:card"],
      ["h2", "lib:heading"],
    ])
    expect(active).toBe(2)
    expect(targets[1].element.attributes).toContainEqual({
      key: "title",
      kind: "dynamic",
    })
    const [page, , leaf] = targets
    expect(page.literalProps).toEqual([
      { key: "title", kind: "literal", value: "First" },
      { key: "count", kind: "literal", value: 1 },
      { key: "visible", kind: "literal", value: true },
    ])

    const picked = story.read()
    const selection = storySelection(picked, leaf, picked.revision, page)
    expect(selection.text).toBe('<h2 className="font-serif">{title}</h2>')
    expect(userParts("Change this heading.", null, selection)[1]).toMatchObject(
      {
        text: expect.stringContaining(`in Heading (module "lib:heading").`),
      }
    )
    expect(selection.context).toContain("Enclosing usage <Card>")

    await apply(story, page, () =>
      setLiteralProp(page.element, "title", "Page edit")
    )
    expect(
      findAll(story.read().tree, "h2").map((node) => node.children[0])
    ).toEqual(["Page edit", "Second"])
    expect(story.read().moduleSources).toEqual(modules)
    const note = trace(story, "p").targets.at(-1)!
    await apply(story, note, () => replaceLiteral(note.text!, "Shared edit"))
    expect(
      findAll(story.read().tree, "p").filter(
        (node) => node.children[0] === "Shared edit"
      )
    ).toHaveLength(2)
    const currentLeaf = trace(story, "h2").targets[2]
    await apply(story, currentLeaf, () =>
      renameElement(currentLeaf.element, "h3")
    )
    expect(findAll(story.read().tree, "h3")).toHaveLength(2)
    const snapshot = story.read()
    expect(snapshot.modules).toEqual(["lib:card", "lib:heading"])
    const changed = changedSourceLines(
      snapshot.tree,
      snapshot.changes,
      snapshot.sourceOf
    )
    expect(changed.get("lib:heading")).toEqual(new Set([1]))
    const tabs = renderToStaticMarkup(
      <SourceView
        snapshot={snapshot}
        changed={changed}
        follow={leaf.position}
      />
    )
    expect(tabs).toContain("View.ts0.tsx")
    expect(tabs).toContain("lib:card")
    expect(tabs).toContain("lib:heading")
    expect(tabs).toContain('class="tok-keyword"')
    expect(tabs).toContain('class="tok-entity"')

    const memory = new Map<string, string>()
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value)
      },
    }
    persist(storage, story, [])
    const { story: restored } = await restore(storage)
    expect(restored.read().moduleSources).toEqual(snapshot.moduleSources)
    restored.readForModel()
    await restored.undo()
    expect(restored.stale()).toBe(true)
    expect(findAll(restored.read().tree, "h2")).toHaveLength(2)
    await restored.undo()
    expect(
      findAll(restored.read().tree, "h2").map((node) => node.children[0])
    ).toEqual(["Page edit", "Second"])
    await restored.undo()
    expect(restored.read().source).toBe(entry)
    await restored.redo()
    await restored.redo()
    await restored.redo()
    expect(restored.read().moduleSources).toEqual(snapshot.moduleSources)
    expect(restored.stale()).toBe(false)

    const fragment = await readStoryFragment(await makeStoryFragment(snapshot))
    expect(fragment.modules).toEqual(snapshot.moduleSources)
    const frames = restored.preview(
      [restored.read().source],
      new AbortController().signal
    )
    let streamed: StoryTree | undefined
    for await (const frame of frames) {
      streamed = frame.tree
    }
    expect(streamed).toEqual(snapshot.tree)
  })

  it("makes module edits stale for Chat and admits an exact AI edit in the chosen module", async () => {
    const story = await createModularStory()
    const leaf = trace(story, "h2").targets[2]
    await apply(story, leaf, () => renameElement(leaf.element, "h1"))
    const args = {
      module: "lib:heading",
      edits: [{ old_string: "<h1", new_string: "<h1" }],
    }
    expect(await executeTool(story, "edit_story", args)).toMatchObject({
      error: { code: "STALE_SOURCE" },
    })
    expect(executeTool(story, "read_story", { full: true })).toMatchObject({
      modules: { "lib:heading": expect.stringContaining("<h1") },
    })
    const edited = {
      ...args,
      edits: [{ old_string: "{title}</h1>", new_string: "Shared copy</h1>" }],
    }
    expect(await executeTool(story, "edit_story", edited)).toMatchObject({
      ok: true,
    })
    expect(
      findAll(story.read().tree, "h1").map((node) => node.children[0])
    ).toEqual(["Shared copy", "Shared copy"])
  })

  it("writes direct source edits for entry and shared modules with undo and stale-base guard", async () => {
    const story = await createModularStory()
    const baseHeading = sourceAt(story.read(), "lib:heading")!
    const nextHeading = baseHeading
      .replace("<h2", "<h3")
      .replace("</h2>", "</h3>")
    expect(
      await story.writeFile("lib:heading", baseHeading, nextHeading)
    ).toMatchObject({ ok: true })
    expect(findAll(story.read().tree, "h3")).toHaveLength(2)
    // A write against a superseded base snapshot is safely ignored.
    expect(
      await story.writeFile(
        "lib:heading",
        baseHeading,
        baseHeading.replace("<h2", "<h1").replace("</h2>", "</h1>")
      )
    ).toBeUndefined()
    expect(findAll(story.read().tree, "h3")).toHaveLength(2)
    await story.undo()
    expect(findAll(story.read().tree, "h2")).toHaveLength(2)
  })

  it("preserves in-flight source edits when the pending write publishes and drops drafts on external changes", () => {
    const draft = { base: "v1", value: "v2+more" }
    const pending = { base: "v1", sent: "v2" }
    expect(resolveDraft("v2", draft, pending)).toEqual({
      base: "v2",
      value: "v2+more",
    })
    expect(resolveDraft("external", draft, pending)).toBeUndefined()
    expect(resolveDraft("v2", draft, undefined)).toBeUndefined()
    expect(
      shouldAutoCommit({
        editable: true,
        dirty: true,
        activeError: {
          code: "SYNTAX_ERROR",
          message: "Unexpected token",
          line: 1,
          column: 1,
        },
      })
    ).toBe(false)
    expect(
      shouldAutoCommit({ editable: true, dirty: true, pending: undefined })
    ).toBe(true)
  })
})
