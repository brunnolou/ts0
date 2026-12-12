import { actionFor, renderTree } from "@ts0/react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { storyPrompt } from "../server/chat"
import { catalog, components, listComponents } from "../src/catalog"
import { datasets } from "../src/datasets"
import { htmlTags, svgTags, voidTags } from "../src/intrinsic-tags"
import { createStory, seedSource } from "../src/story"
import type { StoryTree } from "../src/story"
import { changedLines, storyMarks } from "../src/story-changes"
import { executeTool } from "../src/story-tools"
import { svgGuidance } from "../src/tool-definitions"

function find(
  node: StoryTree,
  type: string
): Exclude<StoryTree, string | null> | undefined {
  if (!node || typeof node === "string") {
    return undefined
  }
  if (node.type === type) {
    return node
  }
  for (const child of node.children) {
    const result = find(child, type)
    if (result) {
      return result
    }
  }
}

function findAll(
  node: StoryTree,
  type: string
): Exclude<StoryTree, string | null>[] {
  if (!node || typeof node === "string") {
    return []
  }
  return [
    ...(node.type === type ? [node] : []),
    ...node.children.flatMap((child) => findAll(child, type)),
  ]
}

function lineOf(source: string, text: string) {
  return source.split("\n").findIndex((line) => line.includes(text)) + 1
}

describe("Story Studio", () => {
  it("renders the seed with intrinsic layout and catalog controls below the default budget", async () => {
    const { tree, css, metrics } = (await createStory()).read()
    const markup = renderToStaticMarkup(renderTree(tree, components))
    expect(datasets.nights).toHaveLength(288)
    expect(find(tree, "article")).toBeDefined()
    expect(find(tree, "h1")).toBeDefined()
    expect(markup).toContain('class="guest:mx-auto')
    expect(css).toContain(".story-preview .guest\\:mx-auto")
    expect(markup).toContain("When the city can’t cool down")
    expect(markup).toContain("Illustrative data")
    expect(markup).toContain("District observations")
    expect(markup).toContain('<div class="step-stack"><section')
    expect(
      find(tree, "Scrolly")?.children.filter(
        (child) => typeof child !== "string" && child.type === "Step"
      )
    ).toHaveLength(4)
    for (const type of ["BarChart", "LineChart", "ScatterChart"]) {
      expect(find(tree, type)?.props.rows).toBeInstanceOf(Array)
    }
    expect(metrics.fuelUsed).toBeGreaterThan(0)
    expect(metrics.fuelUsed).toBeLessThan(metrics.maxFuel)
    expect(metrics.peakMemory).toBeGreaterThan(0)
    expect(metrics.maxMemory).toBe(98_304)
    // The full returned tree is part of the call's peak memory.
    expect(
      Math.round((100 * metrics.peakMemory) / metrics.maxMemory)
    ).toBeLessThanOrEqual(53)
  })

  it("renders additional UI SDK families alongside the seed report", async () => {
    const source = seedSource.replace(
      "<Masthead />",
      `
      <Masthead />
      <Tabs defaultValue="overview" className="mb-4">
        <TabsList aria-label="Report tabs">
          <TabsTab value="overview">Overview</TabsTab>
          <TabsTab value="details">Details</TabsTab>
        </TabsList>
        <TabsPanel value="overview">
          <Accordion defaultValue={["methods"]}>
            <AccordionItem value="methods">
              <AccordionHeader>
                <AccordionTrigger>Methods</AccordionTrigger>
              </AccordionHeader>
              <AccordionPanel>About the observations</AccordionPanel>
            </AccordionItem>
          </Accordion>
          <Dialog>
            <DialogTrigger>Read notes</DialogTrigger>
            <DialogContent><DialogTitle>Notes</DialogTitle></DialogContent>
          </Dialog>
        </TabsPanel>
        <TabsPanel value="details">Details panel</TabsPanel>
      </Tabs>
    `
    )
    const { tree, components, css } = (await createStory(source)).read()
    const html = renderToStaticMarkup(renderTree(tree, components))
    for (const slot of [
      "tabs-tab",
      "accordion-trigger",
      "dialog-trigger",
      "switch",
    ]) {
      expect(html).toContain(`data-slot="${slot}"`)
    }
    for (const name of ["BarChart", "DataTable", "Scrolly"]) {
      expect(find(tree, name)).toBeDefined()
    }
    expect(html).toContain("About the observations")
    expect(html).toContain('class="guest:mb-4"')
    expect(css).toContain(".story-preview .guest\\:mb-4")
    expect(Object.keys(catalog.imports)).toHaveLength(
      listComponents().length + 361
    )
  })

  it("defines the report's components as guest code in streaming order", async () => {
    const { source, tree, changes, sourceOf } = (await createStory()).read()
    expect(source).not.toContain("import ")
    expect(source).not.toContain("export {")
    const order = [
      "export function initialState(",
      "export function reducer(",
      "function trendPoints(",
      "export function View(",
      "function Section(",
      "function Masthead(",
      "function DistrictLookup(",
    ].map((text) => lineOf(source, text))
    expect(order).toEqual(order.toSorted((a, b) => a - b))
    const figureLine = lineOf(source, "<figure ")
    expect(figureLine).toBeGreaterThan(lineOf(source, "function View("))
    for (const name of ["Section", "Stat", "Figure", "Toggle", "Picker"]) {
      expect(source).toContain(`function ${name}(`)
      expect(find(tree, name)).toBeUndefined()
    }
    const figures = findAll(tree, "figure")
    expect(figures).toHaveLength(3)
    for (const figure of figures) {
      expect(sourceOf(figure)?.line).toBe(figureLine)
    }
    const markup = renderToStaticMarkup(
      renderTree(tree, components, {
        nodeAttributes: storyMarks(tree, changes, sourceOf),
      })
    )
    expect(markup.match(/<figure [^>]*data-story-line="(\d+)"/g)).toHaveLength(
      3
    )
    expect(markup).toContain(`data-story-line="${figureLine}"`)
    expect(find(tree, "Field")?.children).toHaveLength(2)
  })

  it("applies a model edit to a guest component everywhere it is used", async () => {
    const story = await createStory()
    const heading = '<h3 className="text-[17px] [font-weight:650]">'
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: heading,
            new_string: '<h3 className="text-[19px] [font-weight:650]">',
          },
        ],
      })
    ).toMatchObject({ ok: true })
    const { source, tree, changes, sourceOf } = story.read()
    const headings = findAll(tree, "figure").map((figure) =>
      figure.children.find(
        (child) => typeof child !== "string" && child.type === "h3"
      )!
    )
    expect(headings).toHaveLength(3)
    expect(changedLines(tree, changes, sourceOf)).toEqual(
      new Set([lineOf(source, '<h3 className="text-[19px]')])
    )
    const markup = renderToStaticMarkup(
      renderTree(tree, components, {
        nodeAttributes: storyMarks(tree, changes, sourceOf),
      })
    )
    expect(markup.match(/data-story-change/g)).toHaveLength(3)
  })

  it("lets a local declaration replace a host primitive by name", async () => {
    const story = await createStory()
    expect(find(story.read().tree, "Button")).toBeDefined()
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: "function Toggle(",
            new_string:
              'function Button({ children }) {\n  return <strong className="text-xs">{children}</strong>\n}\n\nfunction Toggle(',
          },
        ],
      })
    ).toMatchObject({ ok: true })
    const { source, tree, sourceOf } = story.read()
    expect(find(tree, "Button")).toBeUndefined()
    const replaced = findAll(tree, "strong").find(
      (node) => node.children[0] === "Undo last filter change"
    )
    expect(sourceOf(replaced!)?.line).toBe(
      lineOf(source, '<strong className="text-xs">')
    )
  })

  it("accepts valid replacements and rejects invalid ones without changing the story", async () => {
    const story = await createStory()
    story.readForModel()
    const next =
      "export const View = ({ datasets }) => <h1>An evening in the city · {datasets.milestones.length}</h1>"
    expect(await executeTool(story, "write_story", { source: next })).toEqual({
      ok: true,
      message: "Accepted. Interaction state was reset.",
    })
    expect(await executeTool(story, "read_story", { full: true })).toEqual({
      content: `1| ${next}`,
      startLine: 1,
      endLine: 1,
      totalLines: 1,
      declarations: ["View:1-1"],
      budget: story.read().metrics,
    })
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: "An evening",
            new_string: "A summer",
          },
        ],
      })
    ).toEqual({ ok: true, message: "Accepted. Interaction state was reset." })
    const accepted = story.read()
    expect(accepted.source).toContain("A summer")
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: "h1>An",
            new_string: "",
          },
        ],
      })
    ).toMatchObject({ ok: false, error: { code: "EDIT_MATCH" } })
    expect(
      await executeTool(story, "write_story", {
        source: next.replaceAll("h1", "Missing"),
      })
    ).toMatchObject({
      ok: false,
      error: {
        code: expect.any(String),
        message: expect.any(String),
        line: 1,
        column: expect.any(Number),
      },
    })
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: "<h1>",
            new_string: "<h1 className={42}>",
          },
        ],
      })
    ).toMatchObject({ ok: false })
    expect(
      await executeTool(story, "write_story", {
        source: "export const View = () => <div className={42} />",
      })
    ).toMatchObject({
      ok: false,
      error: {
        code: "INVALID_PROP",
        message: expect.stringContaining("string"),
      },
    })
    expect(story.read()).toBe(accepted)
  })

  it("marks changed report blocks after an assistant edit and keeps restored filters", async () => {
    const seed = (await createStory()).read()
    const story = await createStory(seed.source, {
      ...seed.state,
      zones: ["Harbor"],
    })
    story.readForModel()
    const source = seed.source
      .replace("When the city can’t cool down", "A report after dusk")
      .replace("</h1>", "</h1><p>New introduction.</p>")
      .replace("Average hot nights per district", "Hot nights by district")
    expect(await executeTool(story, "write_story", { source })).toMatchObject({
      ok: true,
    })
    const { tree, changes, sourceOf } = story.read()
    const preview = renderToStaticMarkup(
      renderTree(tree, components, {
        nodeAttributes: storyMarks(tree, changes, sourceOf),
      })
    )
    expect(preview.match(/data-story-change/g)).toHaveLength(3)
    expect(preview).toMatch(/<h1[^>]*data-story-change="">A report after dusk/)
    expect(preview).toMatch(
      /<p data-story-line="\d+" data-story-column="\d+" data-story-change="">New introduction.<\/p>/
    )
    expect(preview).toMatch(
      /<h3 class="[^"]*" data-story-line="\d+" data-story-column="\d+" data-story-change="">Hot nights by district/
    )
    expect(preview).toContain("8 rows")
    expect(await story.write(seed.source)).toEqual({ ok: true })
    expect(story.read().changes).toBeUndefined()
  })

  it.each(["with keys", "without keys"])(
    "marks report sections that swap positions %s",
    async (variant) => {
      const story = await createStory()
      const section = (name: string) => {
        const key = variant === "with keys" ? ` key="${name}"` : ""
        return `<section${key}><h2>${name}</h2></section>`
      }
      const line = section("Line chart")
      const scatter = section("Scatter chart")
      const source = `export const View = () => <article><header><h1>Hero</h1></header>${scatter}${line}${section("Summary")}</article>`
      story.readForModel()
      expect(await story.writeFromAssistant(source)).toEqual({ ok: true })
      expect(
        await executeTool(story, "edit_story", {
          edits: [
            {
              old_string: scatter + line,
              new_string: line + scatter,
            },
          ],
        })
      ).toMatchObject({ ok: true })
      const { tree, changes } = story.read()
      const preview = renderToStaticMarkup(
        renderTree(tree, components, {
          nodeAttributes: storyMarks(tree, changes, () => undefined),
        })
      )
      expect(preview).toContain(
        '<section data-story-change=""><h2>Line chart</h2></section>' +
          '<section data-story-change=""><h2>Scatter chart</h2></section>' +
          "<section><h2>Summary</h2></section>"
      )
    }
  )

  it("only marks the moved section when other sections shift together", async () => {
    const story = await createStory()
    const stable =
      "<section>First</section><section>Second</section><section>Third</section>"
    const moved = "<section>Moved</section>"
    story.readForModel()
    expect(
      await story.writeFromAssistant(
        `export const View = () => <article>${stable}${moved}</article>`
      )
    ).toEqual({ ok: true })
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: stable + moved,
            new_string: moved + stable,
          },
        ],
      })
    ).toMatchObject({ ok: true })
    const { tree, changes } = story.read()
    expect(
      renderToStaticMarkup(
        renderTree(tree, components, {
          nodeAttributes: storyMarks(tree, changes, () => undefined),
        })
      )
    ).toBe(
      '<article><section data-story-change="">Moved</section>' +
        stable +
        "</article>"
    )
  })

  it("keeps highlights on swapped keyed sections after a reducer action", async () => {
    const story = await createStory()
    const first = '<section key="first"><h2>First</h2></section>'
    const second = '<section key="second"><h2>Second</h2></section>'
    story.readForModel()
    expect(
      await story.writeFromAssistant(
        [
          "export function initialState() { return { count: 0 } }",
          "export function reducer(state, action) {",
          '  return action.type === "add" ? { count: state.count + 1 } : state',
          "}",
          `export function View(data, state) { return <article><p>{state.count}</p>${first}${second}</article> }`,
        ].join("\n")
      )
    ).toEqual({ ok: true })
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: first + second,
            new_string: second + first,
          },
        ],
      })
    ).toMatchObject({ ok: true })
    const expected =
      '<section data-story-change=""><h2>Second</h2></section>' +
      '<section data-story-change=""><h2>First</h2></section>'
    function preview() {
      const { tree, changes } = story.read()
      return renderToStaticMarkup(
        renderTree(tree, components, {
          nodeAttributes: storyMarks(tree, changes, () => undefined),
        })
      )
    }
    expect(preview()).toBe(`<article><p>0</p>${expected}</article>`)
    const before = story.read()
    expect(await story.dispatch(before.revision, { type: "add" })).toEqual({
      ok: true,
    })
    expect(story.read().tree).not.toBe(before.tree)
    expect(preview()).toBe(`<article><p>1</p>${expected}</article>`)
  })

  it("admits a fourth chart showing the average cooling sites by zone in 2024 under the default limits", async () => {
    const story = await createStory()
    const end = "      <Method />\n    </article>\n  )\n}\n"
    const result = await executeTool(story, "edit_story", {
      edits: [
        {
          old_string: end,
          new_string: `      <CoolingSites latest={latest} />
${end}
function CoolingSites({ latest }) {
  return (
    <Section title="Cooling sites in 2024">
      <Figure title="Average cooling sites per zone" caption="Mean across the eight districts in each zone." source={source}>
        <BarChart x="zone" y="sites" rows={zones.map((zone) => {
          const group = latest.filter((row) => row.zone === zone)
          const total = group.reduce((sum, row) => sum + row.coolingSites, 0)
          return { zone, sites: mean(total, group.length) }
        })} />
      </Figure>
    </Section>
  )
}
`,
        },
      ],
    })
    expect(result).toEqual({
      ok: true,
      message: "Accepted. Interaction state was reset.",
    })
    const { metrics, tree: editedTree } = story.read()
    expect(metrics.maxMemory).toBe(98_304)
    expect(metrics.peakMemory).toBeLessThan(metrics.maxMemory)
    const tree = find(editedTree, "article")
    const cooling = tree?.children.at(-2)
    expect(find(cooling ?? null, "BarChart")?.props.rows).toEqual(
      ["Harbor", "Canal", "Ridge"].map((zone) => {
        const districts = datasets.nights.filter(
          (row) => row.year === 2024 && row.zone === zone
        )
        const sites =
          districts.reduce((sum, row) => sum + row.coolingSites, 0) /
          districts.length
        return { zone, sites: Math.round(sites * 10) / 10 }
      })
    )
    expect(find(tree ?? null, "Scrolly")).toBeDefined()
  })

  it.each([
    ["MEMORY_LIMIT", 'export const View = () => "x".repeat(98_305)'],
    [
      "FUEL_EXCEEDED",
      `export function View({ datasets }) {
      let total = 0
      for (const outer of datasets.nights) {
        for (const inner of datasets.nights) {
          total = total + inner.hotNights
        }
      }
      return String(total)
    }`,
    ],
  ])(
    "returns the accepted budget and advice after %s",
    async (code, source) => {
      const story = await createStory()
      const accepted = story.read()
      story.readForModel()
      const { peakMemory, maxMemory, fuelUsed, maxFuel } = accepted.metrics
      const memory = [peakMemory, maxMemory]
        .map((n) => n.toLocaleString("en-US"))
        .join("/")
      const fuel = [fuelUsed, maxFuel]
        .map((n) => n.toLocaleString("en-US"))
        .join("/")
      expect(await executeTool(story, "write_story", { source })).toMatchObject(
        {
          ok: false,
          error: {
            code,
            message: expect.stringContaining(
              `The last accepted view used ${memory} memory units and ${fuel} fuel.\nAggregate before passing data to components`
            ),
          },
        }
      )
      expect(story.read()).toBe(accepted)
    }
  )

  it("lets the guest filter and sort rows, change steps and undo zone selections", async () => {
    const story = await createStory()
    const revision = story.read().revision
    async function send(action: Parameters<typeof story.dispatch>[1]) {
      expect(await story.dispatch(revision, action)).toEqual({
        ok: true,
      })
    }
    expect(find(story.read().tree, "DataTable")?.props.rows).toHaveLength(24)
    await send({ type: "setYear", value: "2017" })
    expect(find(story.read().tree, "DataTable")?.props.rows).toHaveLength(24)
    await send({ type: "toggleZone", payload: { zone: "Canal" }, value: true })
    await send({ type: "toggleZone", payload: { zone: "Ridge" }, value: true })
    expect(find(story.read().tree, "DataTable")?.props.rows).toHaveLength(16)
    await send({ type: "sort", value: "hotNights" })
    await send({ type: "setStep", value: "2024" })
    await send({ type: "undo" })
    const expected = datasets.nights
      .filter((row) => row.zone === "Canal" && row.year === 2017)
      .sort((a, b) => a.hotNights - b.hotNights)
    expect(find(story.read().tree, "DataTable")?.props.rows).toEqual(expected)
    expect(find(story.read().tree, "Scrolly")?.props.value).toBe("2024")
    expect(find(story.read().tree, "BarChart")?.props.rows).toContainEqual({
      zone: "Canal",
      nights: 35.4,
    })
    await send({ type: "sort", value: "hotNights" })
    expect(find(story.read().tree, "DataTable")?.props.sort).toBe(
      "hotNights:desc"
    )
    await send({ type: "undo" })
    expect(find(story.read().tree, "DataTable")?.props.rows).toHaveLength(24)
    for (let change = 0; change < 21; change++) {
      await send({
        type: "toggleZone",
        payload: { zone: "Ridge" },
        value: change % 2 === 0,
      })
    }
    expect(story.read().state.history).toHaveLength(20)
  })

  it("reduces Year Select callbacks independently of zone Undo", async () => {
    const story = await createStory()
    const { revision } = story.read()
    await story.dispatch(revision, {
      type: "toggleZone",
      payload: { zone: "Canal" },
      value: true,
    })
    for (const [handler, input] of [
      ["onOpenChange", true],
      ["onQueryChange", "2017"],
      ["onValueChange", null],
    ] as const) {
      const select = find(story.read().tree, "Select")!
      await expect(
        story.dispatch(revision, actionFor(select, handler, input))
      ).resolves.toEqual({ ok: true })
    }
    expect(story.read().state).toMatchObject({
      year: null,
      yearOpen: true,
      yearQuery: "2017",
      history: [[]],
    })
    expect(find(story.read().tree, "Select")?.props).toMatchObject({
      value: null,
      open: true,
      query: "2017",
    })
    await story.dispatch(revision, { type: "undo" })
    expect(story.read().state).toMatchObject({
      zones: [],
      history: [],
      year: null,
      yearOpen: true,
      yearQuery: "2017",
    })
  })

  it.each(htmlTags)("renders <%s> with a scoped class", async (tag) => {
    const story = await createStory(
      `export const View = () => <${tag} className="p-4" />`
    )
    const { tree, css } = story.read()
    expect(renderToStaticMarkup(renderTree(tree, components))).toContain(
      `<${tag} class="guest:p-4"`
    )
    expect(css).toContain(".story-preview .guest\\:p-4")
  })

  it.each(voidTags)("<%s> rejects children", async (tag) => {
    const story = await createStory("export const View = () => <p />")
    await expect(
      story.write(`export const View = () => <${tag}>Text</${tag}>`)
    ).resolves.toMatchObject({
      ok: false,
      error: {
        code: "INVALID_PROP",
        message: expect.stringContaining("does not accept children"),
      },
    })
  })

  it.each(["a", "img", "iframe", "button", "dialog", "video", "object"])(
    "<%s> remains outside the catalog",
    async (tag) => {
      const story = await createStory("export const View = () => <p />")
      await expect(
        story.write(`export const View = () => <${tag} />`)
      ).resolves.toMatchObject({
        ok: false,
        error: { code: "UNKNOWN_COMPONENT" },
      })
    }
  )

  it("rejects HTML attributes beyond className", async () => {
    const story = await createStory("export const View = () => <p />")
    await expect(
      story.write("export const View = () => <details open />")
    ).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_PROP" },
    })
  })

  it("derives the tool and prompt descriptions from the allowed tags", async () => {
    const lines = listComponents()
    expect(lines.map((line) => /^<(\w+)/.exec(line)?.[1]).sort()).toEqual(
      [
        ...htmlTags,
        ...svgTags,
        "BarChart",
        "LineChart",
        "ScatterChart",
        "DataTable",
        "Scrolly",
        "Step",
      ].sort()
    )
    expect(lines.find((line) => line.startsWith("<DataTable "))).toContain(
      "rowKey={field}"
    )
    expect(lines.find((line) => line.startsWith("<Scrolly "))).toContain(
      "figure and Step"
    )
    expect(lines.find((line) => line.startsWith("<path "))).toMatch(
      /fill=\{colour\?\}.* d=\{path data such as M0 10 L20 4 Z\}>title and desc<\/path> Use inside svg\.$/
    )
    expect(lines.find((line) => line.startsWith("<svg "))).toContain(
      ">g and path and circle"
    )
    const prompt = storyPrompt("")
    for (const note of svgGuidance) {
      expect(prompt).toContain(note)
    }
    expect(prompt).toContain("Draw a chart the host does not ship")
    expect(prompt).toContain("fill and stroke take a colour value")
    const interactive = "View({ datasets }, state)"
    const displayOnly = "View({ datasets })"
    expect(prompt).toContain(interactive)
    expect(prompt).toContain(displayOnly)
    expect(prompt).toContain(
      "initialState({ datasets }) and reducer(state, action)"
    )
    expect(prompt).toContain("action.value comes from the control")
    expect(prompt).toContain("54 UI SDK families (360 parts)")
    expect(prompt).toContain("@ts0/ui-sdk/guest")
    expect(prompt).toContain("createParts(factory")
    expect(prompt).toContain(
      "Bind Select value, open and query to guest state through onValueChange, onOpenChange and onQueryChange"
    )
    const story = await createStory("export const View = () => <p />")
    expect(executeTool(story, "list_components", {})).toMatchObject({
      notes: expect.arrayContaining([
        expect.stringContaining(interactive),
        expect.stringContaining(displayOnly),
        ...svgGuidance,
      ]),
    })
    expect(executeTool(story, "list_components", { prefix: "Tabs" })).toEqual({
      components: {
        Tabs: catalog.componentOf("Tabs"),
        TabsIndicator: catalog.componentOf("TabsIndicator"),
        TabsList: catalog.componentOf("TabsList"),
        TabsPanel: catalog.componentOf("TabsPanel"),
        TabsTab: expect.objectContaining({
          within: ["TabsList"],
          props: expect.objectContaining({ value: expect.any(Object) }),
        }),
        TabsTabIcon: catalog.componentOf("TabsTabIcon"),
      },
    })
    for (const tag of [...htmlTags, ...svgTags]) {
      expect(prompt).toContain(`<${tag}>`)
    }
    for (const tag of voidTags) {
      expect(prompt).toContain(`<${tag} />`)
      expect(lines.find((line) => line.startsWith(`<${tag} `))).toMatch(/\/>$/)
    }
  })
})
