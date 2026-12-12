import { renderTree } from "@ts0/react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { components } from "../src/catalog"
import { createGuestCss } from "../src/guest-css"
import { createStory } from "../src/story"
import type { StoryTree } from "../src/story"
import { storyMarks } from "../src/story-changes"
import { executeTool } from "../src/story-tools"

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

function view(body: string) {
  return `export const View = () => ${body}`
}

async function rejected(body: string) {
  const story = await createStory(view("<p />"))
  const result = await story.write(view(body))
  expect(result).toMatchObject({ ok: false })
  expect(story.read().source).toBe(view("<p />"))
  return result.ok ? undefined : result.error
}

const slopeChart = `function SlopeChart({ rows, from, to }) {
  const top = rows.reduce((max, row) => Math.max(max, row[from], row[to]), 1)
  const y = (value) => Math.round(110 - (value / top) * 90)
  return (
    <svg viewBox="0 0 320 130" role="img" aria-label="Change by zone" className="w-full">
      <line x1={80} y1={10} x2={80} y2={115} className="stroke-[#cdc5b5]" />
      <line x1={240} y1={10} x2={240} y2={115} className="stroke-[#cdc5b5]" />
      {rows.map((row) => (
        <g key={row.zone} fill="#963b28" stroke="#963b28">
          <line x1={80} y1={y(row[from])} x2={240} y2={y(row[to])} strokeWidth={2} />
          <circle cx={80} cy={y(row[from])} r={3}>
            <title>{row.zone + ": " + row[from]}</title>
          </circle>
          <circle cx={240} cy={y(row[to])} r={3} />
          <text x={248} y={y(row[to])} dominantBaseline="middle" fontSize={11} stroke="none">
            {row.zone}
          </text>
        </g>
      ))}
    </svg>
  )
}

// Sections, in reading order.`

describe("guest SVG", () => {
  it("renders the seed's guest sparkline inside the SVG namespace and inspects its shapes", async () => {
    const { source, tree, css, changes, sourceOf } = (
      await createStory()
    ).read()
    const svg = find(tree, "svg")!
    expect(svg.props).toMatchObject({
      viewBox: "0 0 120 32",
      role: "img",
      "aria-label": "Canal hot nights per district, one point per year",
    })
    const polyline = find(svg, "polyline")!
    expect(polyline.props.points).toMatch(/^0,\d+( \d+,\d+){11}$/)
    expect(sourceOf(polyline)?.line).toBe(lineOf(source, "<polyline"))
    expect(sourceOf(find(svg, "circle")!)?.line).toBe(lineOf(source, "<circle"))
    const markup = renderToStaticMarkup(
      renderTree(tree, components, {
        nodeAttributes: storyMarks(tree, changes, sourceOf),
      })
    )
    const opening = /<svg [^>]*>/.exec(markup)?.[0]
    expect(opening).toContain('viewBox="0 0 120 32" role="img"')
    expect(opening).toMatch(
      /class="[^"]*guest:fill-none guest:stroke-\[#963b28\]/
    )
    expect(opening).toMatch(/data-story-line="\d+"/)
    expect(markup).toContain(
      `stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"`
    )
    expect(markup).toMatch(
      new RegExp(
        `<polyline [^>]*data-story-line="${lineOf(source, "<polyline")}"`
      )
    )
    expect(css).toContain(".story-preview .guest\\:fill-none{fill:none;}")
    expect(css).toContain("stroke:rgb(150 59 40")
  })

  it("accepts a model edit that adds a chart type the host does not ship", async () => {
    const story = await createStory()
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: "// Sections, in reading order.",
            new_string: slopeChart,
          },
        ],
      })
    ).toMatchObject({ ok: true })
    expect(
      await executeTool(story, "edit_story", {
        edits: [
          {
            old_string: "        </Stat>\n      </div>",
            new_string:
              '        </Stat>\n      </div>\n      <SlopeChart rows={zones.map((zone) => ({ zone, first: first[zone], last: last[zone] }))} from="first" to="last" />',
          },
        ],
      })
    ).toMatchObject({ ok: true })
    const { tree, metrics, source, sourceOf } = story.read()
    const slope = findAll(tree, "svg").find(
      (node) => node.props["aria-label"] === "Change by zone"
    )!
    const groups = findAll(slope, "g")
    expect(groups).toHaveLength(3)
    expect(sourceOf(groups[0])?.line).toBe(lineOf(source, "<g key={row.zone}"))
    const markup = renderToStaticMarkup(renderTree(slope, components))
    expect(markup).toContain('<circle cx="80"')
    expect(markup).toMatch(
      /<circle [^>]*><title>Harbor: [\d.]+<\/title><\/circle>/
    )
    expect(markup).toContain('dominant-baseline="middle" font-size="11"')
    expect(metrics.fuelUsed).toBeLessThan(metrics.maxFuel)
    expect(metrics.peakMemory).toBeLessThan(metrics.maxMemory)
  })

  it.each([
    ["fill", '<svg><rect fill="url(https://example.com/a.svg#p)" /></svg>'],
    ["stroke", '<svg><line stroke="url(#paint)" /></svg>'],
    ["fill", '<svg fill="red;background:url(x)" />'],
    ["fill", '<svg fill="red" />'],
    ["transform", '<svg><g transform="url(#m)" /></svg>'],
    ["d", '<svg><path d="url(#m)" /></svg>'],
    ["style", '<svg style={{ fill: "red" }} />'],
    ["href", '<svg><path d="M0 0" href="#x" /></svg>'],
    ["xlinkHref", '<svg><path d="M0 0" xlinkHref="#x" /></svg>'],
    ["id", '<svg><circle id="dot" r={2} /></svg>'],
    ["onClick", '<svg><circle r={2} onClick={{ type: "x" }} /></svg>'],
    ["r", '<svg><circle r="50%" /></svg>'],
  ])("rejects %s in %s", async (name, body) => {
    expect(await rejected(body)).toMatchObject({
      code: "INVALID_PROP",
      message: expect.stringContaining(name),
    })
  })

  it.each([
    ["an HTML child", "<svg><div /></svg>", "INVALID_PROP"],
    ["text directly in svg", "<svg>Hello</svg>", "INVALID_PROP"],
    [
      "a shape outside svg",
      "<div><circle r={2} /></div>",
      "MISPLACED_COMPONENT",
    ],
    [
      "a title outside svg",
      "<div><title>Hoisted</title></div>",
      "MISPLACED_COMPONENT",
    ],
  ])("rejects %s", async (_, body, code) => {
    expect(await rejected(body)).toMatchObject({ code })
  })

  it.each([
    "script",
    "foreignObject",
    "use",
    "image",
    "a",
    "animate",
    "set",
    "animateTransform",
    "animateMotion",
    "style",
    "iframe",
    "filter",
    "feImage",
    "linearGradient",
    "clipPath",
    "defs",
  ])("keeps <%s> outside the catalog", async (tag) => {
    expect(await rejected(`<svg><${tag} /></svg>`)).toMatchObject({
      code: "UNKNOWN_COMPONENT",
    })
  })

  it("accepts colour classes and rejects url() in fill and stroke classes", async () => {
    const validate = await createGuestCss()
    const svg = (className: string): StoryTree => ({
      type: "svg",
      props: { className },
      commands: {},
      children: [],
    })
    const css = await validate(
      svg(
        "fill-none fill-current stroke-[#963b28] dark:fill-[#ff9a79] stroke-2"
      )
    )
    expect(css).toContain("fill:currentColor")
    expect(css).toContain("stroke-width:2px")
    for (const token of ["fill-[url(x)]", "stroke-[url(#paint)]"]) {
      await expect(validate(svg(token))).rejects.toThrow("Forbidden function")
    }
  })
})
