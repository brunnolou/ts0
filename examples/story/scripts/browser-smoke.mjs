import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { chromium, firefox, webkit } from "playwright"
import { createServer, preview } from "vite"
import { readStoryFragment } from "../src/story-share.ts"

const root = fileURLToPath(new URL("../", import.meta.url))
const seedSource = await readFile(
  new URL("../src/seed-story.tsx", import.meta.url),
  "utf8"
)
const { headers } = JSON.parse(
  await readFile(new URL("../../../vercel.json", import.meta.url), "utf8")
)
const storyHeaders = headers.find(({ source }) => source === "/story(/.*)?")
const output = new URL("../output/", import.meta.url)
execFileSync("pnpm", ["build", "--mode", "story-smoke"], {
  cwd: root,
  stdio: "inherit",
})
const server = await createServer({
  root,
  cacheDir: fileURLToPath(new URL("vite-cache/", output)),
  mode: "story-smoke",
  envDir: false,
  optimizeDeps: { include: ["@ui-sdk/react/agent"] },
  server: { host: "127.0.0.1", port: 0 },
})
await server.listen()
const url = server.resolvedUrls.local[0]
await mkdir(output, { recursive: true })
const production = await preview({
  root,
  mode: "story-smoke",
  envDir: false,
  preview: {
    host: "127.0.0.1",
    port: 0,
    headers: Object.fromEntries(
      storyHeaders.headers.map(({ key, value }) => [key, value])
    ),
  },
})
const productionUrl = production.resolvedUrls.local[0]

async function open(page) {
  await page.goto(url)
  await page
    .getByRole("heading", { name: "When the city can’t cool down" })
    .waitFor()
  await page.getByText("Add OPENAI_API_KEY", { exact: false }).waitFor({
    state: "attached",
  })
  await page.getByText(/^\d[\d,]*\/65,536 memory$/).waitFor()
  assert.equal(await page.locator(".recharts-surface").count(), 3)
  assert.equal(await page.locator("head link[data-story-font]").count(), 0)
}

function optionValues(select) {
  return select.evaluate((element) =>
    Array.from(element.options, (option) => option.value)
  )
}

async function exercise(page) {
  const table = page.getByRole("table", { name: "District observations" })
  assert.equal(await table.locator("tbody tr").count(), 24)
  const zone = (name, checked) => page.getByRole("switch", { name, checked })
  const undo = page.getByRole("button", { name: "Undo last filter change" })
  assert.equal(await undo.isDisabled(), true)
  await page.locator('[data-slot="field-label"]').getByText("Harbor").click()
  await page.getByText("8 rows", { exact: true }).waitFor()
  await zone("Canal").click()
  await page.getByText("16 rows", { exact: true }).waitFor()
  await zone("Harbor", true).waitFor()
  await zone("Canal", true).waitFor()
  assert.deepEqual(
    (await table.locator("tbody td:nth-child(2)").allTextContents()).sort(),
    [...Array(8).fill("Canal"), ...Array(8).fill("Harbor")]
  )

  const finalStep = page.locator('[data-step="2024"]')
  await finalStep.evaluate((node) => node.scrollIntoView({ block: "center" }))
  await page
    .getByRole("heading", { name: "Hot nights in 2024", exact: true })
    .waitFor()
  await page.locator('[data-step="2024"][aria-current="step"]').waitFor()
  await undo.click()
  await page.getByText("8 rows", { exact: true }).waitFor()
  await zone("Harbor", true).waitFor()
  await zone("Canal", false).waitFor()
  assert.deepEqual(
    await table.locator("tbody td:nth-child(2)").allTextContents(),
    Array(8).fill("Harbor")
  )

  const sort = table.getByRole("button", { name: "Hot nights" })
  for (const [direction, key] of [
    ["ascending", "Enter"],
    ["descending", "Space"],
  ]) {
    await sort.press(key)
    await table
      .getByRole("columnheader", { name: "Hot nights" })
      .and(table.locator(`[aria-sort="${direction}"]`))
      .waitFor()
  }

  const year = page.getByRole("combobox", { name: "Year" })
  const yearList = page.getByRole("listbox")
  const waitForYearOpen = (open) =>
    page.waitForFunction(
      (expected) =>
        ((saved) => saved?.history[saved.at].state.yearOpen)(
          JSON.parse(localStorage.getItem("ts0-story"))
        ) === expected,
      open
    )
  await year.press("Enter")
  await yearList.waitFor()
  await waitForYearOpen(true)
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("role") === "option"
  )
  await page.keyboard.press("Home")
  for (let index = 0; index < 4; index++) {
    await page.keyboard.press("ArrowDown")
  }
  await page.keyboard.press("Enter")
  await yearList.waitFor({ state: "hidden" })
  await waitForYearOpen(false)
  assert.match(await year.innerText(), /2017/)

  const slider = page.getByRole("slider", { name: "Minimum canopy (%)" })
  await slider.press("End")
  await page.getByText("0 rows", { exact: true }).waitFor()
  await slider.press("Home")
  await page.getByText("8 rows", { exact: true }).waitFor()
  await slider.press("ArrowRight")
  await page.waitForFunction(
    () =>
      ((saved) => saved.history[saved.at].state.coverage)(
        JSON.parse(localStorage.getItem("ts0-story"))
      ) === 5
  )
  assert.equal(await slider.inputValue(), "5")
  const coolingSites = page.getByRole("switch", { name: "Has a cooling site" })
  await coolingSites.click()
  await page
    .getByRole("switch", { name: "Has a cooling site", checked: true })
    .waitFor()

  await year.click()
  await yearList.waitFor()
  await waitForYearOpen(true)
  await page.reload()
  await yearList.waitFor()
  const selectedYear = page.getByRole("option", {
    name: "2017",
    selected: true,
  })
  await waitForYearOpen(true)
  await selectedYear.press("Escape")
  await yearList.waitFor({ state: "hidden" })
  await waitForYearOpen(false)
  assert.equal(
    await year.evaluate((node) => node === document.activeElement),
    true
  )
  await zone("Harbor", true).waitFor()
  await zone("Canal", false).waitFor()
  await page
    .getByRole("switch", { name: "Has a cooling site", checked: true })
    .waitFor()
  assert.equal(await slider.inputValue(), "5")
  assert.match(await year.innerText(), /2017/)
  assert.equal(await undo.isEnabled(), true)

  const sparkline = page.getByRole("img", {
    name: "Canal hot nights per district, one point per year",
  })
  const drawn = await sparkline.evaluate((svg) => {
    const line = svg.querySelector("polyline")
    const title = svg.querySelector("circle > title")
    return {
      namespace: line.namespaceURI,
      titleNamespace: title?.namespaceURI,
      headTitles: document.head.querySelectorAll("title").length,
      width: line.getBoundingClientRect().width,
      stroke: getComputedStyle(line).stroke,
    }
  })
  assert.deepEqual(
    {
      ...drawn,
      width: drawn.width > 100,
      stroke: /^rgb\((150, 59, 40|255, 154, 121)\)$/.test(drawn.stroke),
    },
    {
      namespace: "http://www.w3.org/2000/svg",
      titleNamespace: "http://www.w3.org/2000/svg",
      headTitles: 1,
      width: true,
      stroke: true,
    }
  )

  await page.getByRole("tab", { name: "Source" }).click()
  const sourceView = page.getByRole("region", { name: "Story source" })
  const sourceInput = sourceView.getByRole("textbox", {
    name: "Edit View.ts0.tsx",
  })
  await sourceInput.waitFor()
  const initialSource = await sourceInput.inputValue()
  assert.ok(initialSource.includes("function Figure("))
  const editorBeforeError = await sourceInput.boundingBox()
  await sourceInput.fill(`${initialSource}\nexport const invalid = (\n`)
  await sourceInput.press("ControlOrMeta+Enter")
  const sourceError = sourceView.getByRole("alert")
  await sourceError.waitFor()
  const errorBox = await sourceError.boundingBox()
  assert.deepEqual(await sourceInput.boundingBox(), editorBeforeError)
  assert.equal(
    errorBox.y + errorBox.height,
    editorBeforeError.y + editorBeforeError.height
  )
  assert.equal(
    await sourceError.evaluate((node) => getComputedStyle(node).color),
    "rgb(255, 190, 171)"
  )
  await sourceError.getByRole("button", { name: "Revert" }).click()
  await sourceError.waitFor({ state: "hidden" })
  assert.equal(await sourceInput.inputValue(), initialSource)
  await sourceInput.fill(
    initialSource.replace("The hours after sunset", "After sunset, edited")
  )
  await sourceInput.blur()
  await page.getByRole("tab", { name: "Preview" }).click()
  await page
    .getByRole("heading", { name: "After sunset, edited", exact: true })
    .waitFor()
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await page
    .getByRole("heading", { name: "The hours after sunset", exact: true })
    .waitFor()

  const inspect = page.getByRole("button", { name: "Inspect" })
  await inspect.click()
  const inspector = page.getByRole("complementary", { name: "Inspector" })
  const pane = inspector.getByRole("region", { name: "Story source" })
  const active = pane.locator(".source-line[data-active]")
  await pane.waitFor()
  await slider.focus()
  const sunset = page.getByRole("heading", { name: "The hours after sunset" })
  const chip = page.locator(".chat-selection")
  await sunset.click()
  await chip
    .locator("code")
    .filter({ hasText: /^<AfterSunset\b/ })
    .waitFor()
  await sunset.click()
  await chip
    .locator("code")
    .filter({ hasText: /^<Section\b/ })
    .waitFor()
  assert.equal(
    await slider.evaluate((node) => node === document.activeElement),
    true
  )
  const element = inspector.getByRole("region", { name: "Selected element" })
  const usage = element.getByRole("button", {
    name: /^Page usage\s*<Section>$/,
  })
  assert.equal(await usage.getAttribute("aria-pressed"), "true")
  assert.ok((await active.count()) > 1)
  assert.match(
    await active.first().textContent(),
    /<Section title="The hours after sunset"/
  )
  assert.equal(await page.locator("[data-story-inspected]").count(), 1)
  assert.ok((await page.locator("[data-story-instance]").count()) >= 1)
  const headingDef = element.getByRole("button", {
    name: /^Element definition\s*<h2>$/,
  })
  await sunset.click()
  assert.equal(await headingDef.getAttribute("aria-pressed"), "true")
  assert.equal(await page.locator("[data-story-inspected]").count(), 1)
  assert.ok((await page.locator("[data-story-instance]").count()) >= 2)
  await usage.click()
  assert.equal(
    await element.getByRole("textbox", { name: "title" }).inputValue(),
    "The hours after sunset"
  )
  await page.screenshot({
    path: fileURLToPath(new URL("seed-inspector.png", output)),
  })
  assert.equal(
    await inspector.evaluate((node) => node.closest(".workspace-canvas")),
    null
  )
  assert.equal(
    await inspector.evaluate((node) => getComputedStyle(node).backgroundColor),
    await page
      .locator(".workspace-toolbar")
      .evaluate((node) => getComputedStyle(node).backgroundColor)
  )
  const heading = page.locator(".story-preview h1")
  const original = await heading.textContent()
  const title = "The city after dark"
  const charts = await page.locator(".chart .recharts-surface").elementHandles()
  assert.equal(charts.length, 3)
  await heading.dblclick()
  assert.equal(await heading.getAttribute("contenteditable"), "plaintext-only")
  assert.equal(
    await element
      .getByRole("button", { name: /^Element definition\s*<h1>$/ })
      .getAttribute("aria-pressed"),
    "true"
  )
  await page.keyboard.insertText(title)
  await page.keyboard.press("Enter")
  await page.getByRole("heading", { name: title, exact: true }).waitFor()
  for (const chart of charts) {
    assert.equal(await chart.evaluate((node) => node.isConnected), true)
  }
  assert.equal(await heading.getAttribute("contenteditable"), null)
  assert.ok((await savedSource(page)).includes(title))
  await heading.dblclick()
  assert.equal(await heading.getAttribute("contenteditable"), "plaintext-only")
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await page.getByRole("heading", { name: original, exact: true }).waitFor()
  await heading.dblclick()
  await page.keyboard.insertText(title)
  await page.keyboard.press("Escape")
  assert.equal(await heading.textContent(), original)
  assert.equal(await heading.getAttribute("contenteditable"), null)
  assert.ok(!(await savedSource(page)).includes(title))
  await page.locator("figure figcaption").first().hover()
  assert.match(await active.first().textContent(), /<figcaption /)
  await sparkline.locator("circle").hover()
  assert.match(await active.first().textContent(), /<circle/)
  await zone("Harbor", true).click({ position: { x: 2, y: 8 } })
  await element
    .getByRole("button", { name: /^Element definition\s*<Switch>$/ })
    .click()
  assert.match(await active.first().textContent(), /<Switch/)
  await zone("Harbor", true).waitFor()
  await undo.hover()
  assert.match(await active.first().textContent(), /<Button/)
  const canopy = await slider.inputValue()
  await slider.focus()
  await slider.press("End")
  assert.equal(await slider.inputValue(), canopy)
  await table.locator("tbody td").first().click()
  await element
    .getByRole("button", { name: /^Element definition\s*<DataTable>$/ })
    .click()
  assert.match(await active.first().textContent(), /<DataTable/)
  assert.ok(
    await pane.locator(".source-input").evaluate((node) => {
      const lines = node.parentElement?.querySelector(".source-lines")
      return node.scrollTop > 0 && lines?.scrollTop === node.scrollTop
    })
  )
  // Caret navigation scrolls the native textarea and keeps the highlight synced.
  await pane.locator(".source-input").evaluate((node) => {
    node.scrollTop = 0
    node.focus()
    node.setSelectionRange(node.value.length, node.value.length)
  })
  await page.keyboard.press("ArrowDown")
  await page.waitForFunction(() => {
    const input = document.querySelector("#story-inspector .source-input")
    const lines = document.querySelector("#story-inspector .source-lines")
    return (
      input instanceof HTMLTextAreaElement &&
      lines instanceof HTMLElement &&
      input.scrollTop > 0 &&
      Math.abs(lines.scrollTop - input.scrollTop) <= 1
    )
  })
  assert.deepEqual(
    await page.evaluate(() =>
      ((saved) => saved.history[saved.at].state.zones)(
        JSON.parse(localStorage.getItem("ts0-story"))
      )
    ),
    ["Harbor"]
  )
  await inspect.click()
  await pane.waitFor({ state: "hidden" })
  assert.equal(await page.locator("[data-story-inspected]").count(), 0)
  await inspect.click()
  await pane.waitFor()
  const viewport = page.viewportSize()
  await page.setViewportSize({ width: 820, height: viewport.height })
  await pane.waitFor()
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    820
  )
  await page.setViewportSize({ width: 700, height: viewport.height })
  await page
    .locator(".story-preview[data-inspecting]")
    .waitFor({ state: "detached" })
  await page.setViewportSize(viewport)
  assert.equal(await inspect.getAttribute("aria-pressed"), "false")

  const reset = page.getByRole("button", { name: "Reset", exact: true })
  const confirmation = page.getByRole("alertdialog", {
    name: "Reset this story?",
  })
  await reset.press("Enter")
  const cancel = confirmation.getByRole("button", { name: "Cancel" })
  await cancel.and(page.locator(":focus")).waitFor()
  await cancel.click()
  await confirmation.waitFor({ state: "hidden" })
  await zone("Harbor", true).waitFor()
  await reset.and(page.locator(":focus")).waitFor()
  await reset.press("Enter")
  await confirmation.getByRole("button", { name: "Reset story" }).click()
  await confirmation.waitFor({ state: "hidden" })
  await zone("Harbor", false).waitFor()
  await page.getByText("24 rows", { exact: true }).waitFor()
  assert.equal(await undo.isDisabled(), true)
  assert.match(await year.innerText(), /2024/)

  await inspect.click()
  const chartIn = (heading) =>
    page.locator("figure").filter({ has: heading }).locator(".chart-meta")
  await chartIn(
    page.getByRole("heading", { name: /^Hot nights in \d{4}$/ })
  ).click()
  await element
    .getByRole("button", { name: /^Element definition\s*<BarChart>$/ })
    .click()
  const fields = (name) => element.getByRole("combobox", { name, exact: true })
  assert.deepEqual(await optionValues(fields("x")), ["zone", "nights"])
  assert.deepEqual(await optionValues(fields("y")), ["nights"])
  await fields("x").selectOption("nights")
  await chip
    .locator("code")
    .filter({ hasText: /<BarChart\b[\s\S]*x="nights"/ })
    .waitFor()
  assert.match(
    await savedSource(page),
    /<BarChart\s+rows=\{bars\}\s+x="nights"/
  )
  assert.equal(await fields("x").inputValue(), "nights")

  await chartIn(
    page.getByRole("heading", { name: "Canopy and hot nights in 2024" })
  ).click()
  await element
    .getByRole("button", { name: /^Element definition\s*<ScatterChart>$/ })
    .click()
  assert.deepEqual(await optionValues(fields("x")), [
    "district",
    "canopy",
    "Harbor",
    "Canal",
    "Ridge",
  ])
  assert.deepEqual(await optionValues(fields("y")), [
    "canopy",
    "Harbor",
    "Canal",
    "Ridge",
  ])
  assert.deepEqual(await optionValues(fields("pointLabel")), ["district"])
}

async function measureSlider(page) {
  const { elapsed, coverage, result } = await page.evaluate(async () => {
    const { createStory } = await import("/src/story.ts")
    const story = await createStory()
    const start = performance.now()
    const result = await story.dispatch(story.read().revision, {
      type: "setCoverage",
      value: 5,
    })
    const elapsed = performance.now() - start
    return { elapsed, coverage: story.read().state.coverage, result }
  })
  assert.deepEqual(result, { ok: true })
  assert.equal(coverage, 5)
  console.log(
    `Seed slider reducer, view, metrics and CSS admission: ${elapsed.toFixed(2)} ms`
  )
}

async function exerciseHybridInspector(page) {
  const source = [
    'import { Card } from "lib:card"',
    'export const View = () => <article><Card title="First" count={1} visible /><Card title="Second" count={2} visible /><p>Remove me</p>{["Mapped"].map(label => <div className={label ? "italic" : ""}>{label}</div>)}<svg width={120} height={30}><text x={60} y={20} textAnchor="middle">Enum control</text></svg>{series.map(rows => <LineChart rows={rows} x="zone" y="nights" yLabel="Nights" />)}</article>',
    'const series = [[{ zone: "First", nights: 1 }], [{ zone: "Second", nights: 2, days: 3 }]]',
  ].join("\n")
  const modules = {
    "lib:card":
      'import { Heading } from "lib:heading"\n' +
      'export const Card = ({ title, count, visible }) => <section><Heading title={title} /><p>{"Count " + count}</p>{visible && <p>{"Visible " + title}</p>}</section>',
    "lib:heading":
      'export const Heading = ({ title }) => <h2 className="font-serif">{title}</h2>',
  }
  await mockChat(page)
  await page.addInitScript(
    ({ source, modules }) =>
      localStorage.setItem(
        "ts0-story",
        JSON.stringify({
          version: 6,
          history: [{ source, modules, state: {} }],
          at: 0,
          stale: false,
          messages: [],
        })
      ),
    { source, modules }
  )
  await page.goto(url)
  const inspect = page.getByRole("button", { name: "Inspect", exact: true })
  await inspect.click()
  const firstHeading = page.getByRole("heading", { name: "First", exact: true })
  await firstHeading.click()
  const panel = page.getByRole("region", { name: "Selected element" })
  const chip = page.locator(".chat-selection")
  const clearChip = chip.getByRole("button", {
    name: "Remove selected element",
  })
  const trail = panel.getByRole("navigation", { name: "Element provenance" })
  const definition = trail.getByRole("button", {
    name: /^Shared component\s*<h2>$/,
  })
  const headingUsage = trail.getByRole("button", {
    name: /^Shared component\s*<Heading>$/,
  })
  const cardUsage = trail.getByRole("button", { name: /^Page usage\s*<Card>$/ })
  const sourcePane = page.getByRole("region", { name: "Story source" })
  const activeFile = sourcePane.locator('[role="tab"][aria-selected="true"]')
  assert.equal(await cardUsage.getAttribute("aria-pressed"), "true")
  assert.equal(await activeFile.textContent(), "View.ts0.tsx")
  await firstHeading.click()
  assert.equal(await headingUsage.getAttribute("aria-pressed"), "true")
  assert.equal(await activeFile.textContent(), "lib:card")
  await firstHeading.click()
  assert.equal(await definition.getAttribute("aria-pressed"), "true")
  assert.equal(await activeFile.textContent(), "lib:heading")
  await firstHeading.click()
  assert.equal(await definition.getAttribute("aria-pressed"), "true")
  await page.getByRole("heading", { name: "Second", exact: true }).click()
  assert.equal(await cardUsage.getAttribute("aria-pressed"), "true")
  assert.equal(await activeFile.textContent(), "View.ts0.tsx")
  await firstHeading.click()
  await definition.click()
  assert.equal(await definition.getAttribute("aria-pressed"), "true")
  assert.equal(await page.locator("[data-story-inspected]").count(), 1)
  assert.equal(await page.locator("[data-story-instance]").count(), 1)
  assert.equal(await activeFile.textContent(), "lib:heading")
  await chip.getByText("lib:heading:1 in Heading", { exact: true }).waitFor()
  assert.equal(
    await chip.locator("code").textContent(),
    '<h2 className="font-serif">{title}</h2>'
  )
  await clearChip.click()
  await chip.waitFor({ state: "detached" })
  await definition.click()
  assert.equal(await chip.count(), 0)
  await headingUsage.click()
  await chip.getByText("lib:card:2 in Card", { exact: true }).waitFor()
  assert.equal(
    await chip.locator("code").textContent(),
    "<Heading title={title} />"
  )
  assert.equal(
    await headingUsage.evaluate((node) => node === document.activeElement),
    true
  )
  assert.equal(await activeFile.textContent(), "lib:card")
  await panel.getByText("title={…}", { exact: true }).waitFor()
  await cardUsage.click()
  await chip.getByText("Line 2 in View", { exact: true }).waitFor()
  assert.equal(
    await chip.locator("code").textContent(),
    '<Card title="First" count={1} visible />'
  )
  assert.equal(await activeFile.textContent(), "View.ts0.tsx")
  assert.equal(
    await sourcePane.locator("[data-active]").first().getAttribute("data-line"),
    "2"
  )

  const title = panel.getByRole("textbox", { name: "title" })
  await title.fill("Edited")
  await title.press("Enter")
  await page.getByRole("heading", { name: "Edited", exact: true }).waitFor()
  await page.getByText(/^Updated line 2 in \d+\.\d ms · 0 LLM calls$/).waitFor()
  await panel.getByRole("button", { name: "Increase count" }).click()
  await page.getByText("Count 2", { exact: true }).nth(1).waitFor()
  await panel.getByRole("switch", { name: "visible", checked: true }).click()
  await page
    .getByText("Visible Edited", { exact: true })
    .waitFor({ state: "detached" })
  await page.getByText("Visible Second", { exact: true }).waitFor()
  await title.fill("Edited on blur")
  await definition.click()
  await page
    .getByRole("heading", { name: "Edited on blur", level: 2 })
    .waitFor()
  assert.equal(await definition.getAttribute("aria-pressed"), "true")
  await panel.getByRole("button", { name: "H3", exact: true }).click()
  await page
    .getByRole("heading", { name: "Edited on blur", level: 3 })
    .waitFor()
  await page.getByRole("heading", { name: "Second", level: 3 }).waitFor()
  await page.keyboard.press("ControlOrMeta+KeyZ")
  await page
    .getByRole("heading", { name: "Edited on blur", level: 2 })
    .waitFor()
  await page.keyboard.press("ControlOrMeta+Shift+KeyZ")
  await page
    .getByRole("heading", { name: "Edited on blur", level: 3 })
    .waitFor()

  await page.getByText("Mapped", { exact: true }).click()
  assert.equal(
    await panel.getByRole("button", { name: "Remove block" }).isDisabled(),
    true
  )
  await panel.getByText("className={…}", { exact: true }).waitFor()
  const ask = panel.getByRole("button", { name: /Ask AI to edit <div>/ })
  await chip
    .locator("code")
    .filter({ hasText: /^<div\b/ })
    .waitFor()
  await clearChip.click()
  await chip.waitFor({ state: "detached" })
  await page.getByText("Mapped", { exact: true }).click()
  assert.equal(await chip.count(), 0)
  await ask.click()
  await chip
    .locator("code")
    .filter({ hasText: /^<div\b/ })
    .waitFor()
  const prompt = page.getByRole("textbox", { name: "Ask for a story edit" })
  assert.equal(
    await prompt.evaluate((node) => node === document.activeElement),
    true
  )
  const chat = page.getByRole("complementary", { name: "Story assistant" })
  await page.getByRole("separator", { name: "Resize chat" }).press("Enter")
  await chat.waitFor({ state: "hidden" })
  await ask.click()
  await chat.waitFor()
  await prompt.and(page.locator(":focus")).waitFor()
  await inspect.click()
  await chip.waitFor({ state: "detached" })
  await inspect.click()
  await chip.waitFor()
  await clearChip.click()
  await chip.waitFor({ state: "detached" })
  await page.getByText("Remove me", { exact: true }).click()
  await chip
    .locator("code")
    .getByText("<p>Remove me</p>", { exact: true })
    .waitFor()
  await panel.getByRole("button", { name: "Remove block" }).click()
  await page
    .getByText("Remove me", { exact: true })
    .waitFor({ state: "detached" })
  await chip.waitFor({ state: "detached" })
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await page.getByText("Remove me", { exact: true }).waitFor()

  const enumText = page.getByText("Enum control", { exact: true })
  await enumText.click()
  const anchor = panel.getByRole("combobox", { name: "textAnchor" })
  assert.equal(await anchor.inputValue(), "middle")
  assert.deepEqual(await anchor.getByRole("option").allTextContents(), [
    "start",
    "middle",
    "end",
  ])
  const number = panel.getByRole("spinbutton", { name: "x", exact: true })
  const appearance = (control) =>
    control.evaluate((node) => {
      const { backgroundColor, color, height } = getComputedStyle(node)
      return { backgroundColor, color, height }
    })
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme })
    assert.deepEqual(await appearance(anchor), await appearance(number))
  }
  await panel
    .locator("label")
    .filter({ hasText: /^textAnchor$/ })
    .click()
  assert.equal(
    await anchor.evaluate((node) => node === document.activeElement),
    true
  )
  await anchor.selectOption("end")
  await enumText.and(page.locator('[text-anchor="end"]')).waitFor()
  await chip
    .locator("code")
    .filter({ hasText: /textAnchor="end"/ })
    .waitFor()

  await sourcePane.getByRole("tab", { name: "lib:heading" }).click()
  assert.equal(await activeFile.textContent(), "lib:heading")
  const headingInput = sourcePane.getByRole("textbox", {
    name: "Edit lib:heading",
  })
  assert.match(await headingInput.inputValue(), /export const Heading/)
  // An invalid draft and its diagnostic survive switching module tabs and preview hovers.
  await headingInput.fill("export const Heading = (")
  await headingInput.blur()
  await sourcePane.getByRole("alert").waitFor()
  await sourcePane.getByRole("tab", { name: "View.ts0.tsx" }).click()
  assert.equal(await activeFile.textContent(), "View.ts0.tsx")
  await sourcePane.getByRole("tab", { name: "lib:heading" }).click()
  assert.equal(await headingInput.inputValue(), "export const Heading = (")
  await sourcePane.getByRole("alert").waitFor()
  await sourcePane.getByRole("button", { name: "Revert", exact: true }).click()
  assert.match(
    await headingInput.inputValue(),
    /export const Heading = \(\{ title \}\)/
  )
  await sourcePane.getByRole("alert").waitFor({ state: "detached" })

  const charts = page.locator(".story-preview .chart")
  const y = panel.getByRole("combobox", { name: "y", exact: true })
  await charts.first().locator(".chart-meta").click()
  assert.deepEqual(await optionValues(y), ["nights"])
  await charts.last().locator(".chart-meta").click()
  assert.deepEqual(await optionValues(y), ["nights", "days"])
  await y.selectOption("days")
  await chip
    .locator("code")
    .filter({ hasText: /<LineChart\b[^>]*y="days"/ })
    .waitFor()
  assert.deepEqual(await optionValues(y), ["nights", "days"])
  assert.equal(await charts.last().getAttribute("data-story-inspected"), "")
}

// Answers POST /api/chat with the UI message stream parts that the page's
// window.respondToChat(send, finish, request) sends. Requests count from 1.
async function mockChat(page) {
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window)
    window.chatRequests = []
    window.fetch = (input, init) => {
      if (input !== "/api/chat" && input !== "/api/chat/") {
        return fetch(input, init)
      }
      if (init?.method !== "POST") {
        return Promise.resolve(Response.json({ enabled: true }))
      }
      const request = window.chatRequests.push(JSON.parse(init.body))
      const encoder = new TextEncoder()
      const body = new ReadableStream({
        start(controller) {
          const send = (part) =>
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(part)}\n\n`)
            )
          const finish = () => {
            send({ type: "finish" })
            controller.enqueue(encoder.encode("data: [DONE]\n\n"))
            controller.close()
          }
          window.respondToChat(send, finish, request)
        },
      })
      return Promise.resolve(
        new Response(body, {
          headers: {
            "content-type": "text/event-stream",
            "x-vercel-ai-ui-message-stream": "v1",
          },
        })
      )
    }
  })
}

async function exerciseChat(page) {
  await mockChat(page)
  const figureLine = seedSource
    .split("\n")
    .findIndex((line) =>
      line.includes('title="Average hot nights per district"')
    )
  await page.addInitScript((figureLine) => {
    window.respondToChat = (send, finish, request) => {
      if (request === 2 || request === 5) {
        send({ type: "start-step" })
        if (request === 2) {
          send({
            type: "tool-input-available",
            toolCallId: "edit",
            toolName: "edit_element",
            input: {
              line: figureLine,
              expected_tag: "Figure",
              action: "set_prop",
              prop: "title",
              value: "Hot nights by district",
            },
          })
        } else {
          const saved = JSON.parse(localStorage.getItem("ts0-story"))
          const source = saved.history[saved.at].source.replace(
            "When the city can’t cool down",
            "Cooling the city"
          )
          send({
            type: "tool-input-available",
            toolCallId: "rewrite",
            toolName: "write_story",
            input: { source },
          })
        }
        send({ type: "finish-step" })
        finish()
        return
      }
      if (request === 4) {
        send({ type: "start-step" })
        send({
          type: "tool-input-available",
          toolCallId: "read-before-rewrite",
          toolName: "read_story",
          input: { full: true },
        })
        send({ type: "finish-step" })
        finish()
        return
      }
      if (request > 1) {
        const id = "confirmation"
        send({ type: "start-step" })
        send({ type: "text-start", id })
        send({ type: "text-delta", id, delta: "Done." })
        send({ type: "text-end", id })
        send({ type: "finish-step" })
        finish()
        return
      }
      const id = "reply"
      send({ type: "start" })
      send({
        type: "tool-input-available",
        toolCallId: "search",
        toolName: "web_search",
        providerExecuted: true,
        input: {},
      })
      send({
        type: "tool-output-available",
        toolCallId: "search",
        providerExecuted: true,
        output: {
          action: { type: "openPage", url: "https://example.com/" },
        },
      })
      send({
        type: "source-url",
        sourceId: "source",
        url: "https://example.com/",
        title: "Example source",
      })
      send({ type: "text-start", id })
      send({
        type: "text-delta",
        id,
        delta: "**Report updated**\n\n1. First",
      })
      window.editStory = () =>
        send({
          type: "tool-input-available",
          toolCallId: "invalid-edit",
          toolName: "edit_story",
          input: {
            edits: [
              {
                old_string: 'className="max-w-[740px]',
                new_string: 'className="space-y-5 max-w-[740px]',
              },
            ],
          },
        })
      window.finishChat = () => {
        send({
          type: "text-delta",
          id,
          delta:
            "\n2. Second\n\n```ts\nconst total = 24\n```\n\n![Map](/map.png)",
        })
        send({ type: "text-end", id })
        finish()
      }
    }
  }, figureLine)
  await page.goto(url)
  const prompt = page.getByRole("textbox", { name: "Ask for a story edit" })
  await page
    .getByRole("button", { name: "Focus the table on the Canal." })
    .click()
  assert.equal(await prompt.inputValue(), "Focus the table on the Canal.")
  const promptChanged = await page.evaluate(async () => {
    const { createAgent } = await import("/@id/@ui-sdk/react/agent")
    return createAgent().act({
      steps: [
        {
          ref: "Ask for a story edit",
          action: "setValue",
          args: ["Keep **this**"],
        },
      ],
    })
  })
  assert.equal(promptChanged.ok, true, promptChanged.error?.message)
  await prompt.press("End")
  await prompt.press("Shift+Enter")
  await prompt.pressSequentially("on a new line")
  const draft = "Keep **this**\non a new line"
  assert.equal(await prompt.inputValue(), draft)
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 24
    const context = canvas.getContext("2d")
    context.fillStyle = "#00f"
    context.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL("image/png").split(",")[1]
  })
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Attach image" }).click()
  await (
    await chooser
  ).setFiles({
    name: "reference.png",
    mimeType: "image/png",
    buffer: Buffer.from(image, "base64"),
  })
  await page.locator(".chat-attachment img").waitFor()
  await prompt.dispatchEvent("keydown", { key: "Enter", isComposing: true })
  assert.equal(await page.evaluate(() => window.chatRequests.length), 0)
  await prompt.press("Enter")
  assert.equal(await prompt.inputValue(), "")
  assert.equal(
    await page.locator(".message-user .message-text").textContent(),
    draft
  )
  await page
    .locator(".message-assistant strong")
    .getByText("Report updated")
    .waitFor()
  await page.getByRole("button", { name: "Stop" }).waitFor()
  await page.getByRole("link", { name: "Example source" }).waitFor()
  await page.getByRole("img", { name: "reference.png", exact: true }).waitFor()
  await prompt.fill("Draft while streaming")
  await prompt.press("Enter")
  assert.equal(await prompt.inputValue(), "Draft while streaming")
  assert.deepEqual(
    await page.evaluate(() =>
      window.chatRequests.map(
        ({ messages }) =>
          messages.at(-1).parts.find(({ type }) => type === "text").text
      )
    ),
    [draft]
  )
  const attachment = await page.evaluate(() =>
    window.chatRequests[0].messages
      .at(-1)
      .parts.find(({ type }) => type === "file")
  )
  assert.equal(attachment.mediaType, "image/jpeg")
  assert.match(attachment.url, /^data:image\/jpeg;base64,/)
  const chart = await page
    .locator("figure")
    .filter({ hasText: "Average hot nights per district" })
    .locator(".recharts-surface")
    .elementHandle()
  await page.evaluate(() => window.editStory())
  const changedFigure = page.locator("figure h3[data-story-change]")
  await page.evaluate(() => window.finishChat())
  const review = page.getByRole("region", { name: "Review changes" })
  const apply = review.getByRole("button", { name: "Apply change" })
  await apply.waitFor()
  await review
    .getByText("This edit uses web sources.", { exact: false })
    .waitFor()
  const failure = await page.evaluate(
    () =>
      window.chatRequests[1].messages
        .at(-1)
        .parts.find(({ toolCallId }) => toolCallId === "invalid-edit").output
  )
  assert.equal(failure.error.code, "INVALID_CLASS")
  assert.match(failure.error.message, /space-y-5/)
  const preview = page.locator(".story-preview[data-draft]")
  await preview
    .locator("figure h3")
    .getByText("Hot nights by district")
    .waitFor()
  assert.equal(await chart.evaluate((node) => node.isConnected), true)
  assert.equal(await savedSource(page), seedSource)
  assert.equal(
    await page.getByRole("button", { name: "edit_story Rejected" }).count(),
    0
  )
  assert.equal(await changedFigure.count(), 0)
  await apply.click()
  await changedFigure.getByText("Hot nights by district").waitFor()
  assert.equal(await chart.evaluate((node) => node.isConnected), true)
  const tool = page.getByRole("button", { name: "edit_element Done" })
  const parameters = page
    .locator(".tool-call")
    .filter({ has: tool })
    .locator("pre")
  assert.equal(await parameters.count(), 0)
  await tool.press("Enter")
  await page.getByText("Tool finished.", { exact: true }).waitFor()
  assert.equal(await tool.getAttribute("aria-expanded"), "true")
  assert.deepEqual(JSON.parse(await parameters.textContent()), {
    line: figureLine,
    expected_tag: "Figure",
    action: "set_prop",
    prop: "title",
    value: "Hot nights by district",
  })
  assert.ok(
    await parameters.evaluate(
      (node) =>
        parseFloat(getComputedStyle(node).fontSize) <
        parseFloat(getComputedStyle(node.closest("figure")).fontSize)
    )
  )
  await tool.press("Space")
  await page.getByText("Tool finished.", { exact: true }).waitFor({
    state: "hidden",
  })
  assert.equal(await parameters.count(), 0)
  const searchDetails = page
    .locator(".tool-call")
    .filter({ hasText: "Browse the web" })
  await searchDetails.getByText("Done", { exact: true }).waitFor()
  await searchDetails.locator("svg.tool-call-check").waitFor()
  assert.equal(await searchDetails.getByRole("button").count(), 0)
  assert.equal(await searchDetails.getByText("Parameters").count(), 0)
  assert.equal(
    (await searchDetails.locator(".tool-call-row").boundingBox()).height,
    (await tool.boundingBox()).height
  )
  assert.equal(await page.locator("[data-story-change]").count(), 1)
  assert.equal(
    await changedFigure.getAttribute("data-story-change-active"),
    null
  )
  await changedFigure.scrollIntoViewIfNeeded()
  await changedFigure.and(page.locator("[data-story-change-active]")).waitFor()
  assert.equal(
    await changedFigure.evaluate((el) => getComputedStyle(el).animationName),
    "story-change"
  )
  await page.waitForFunction(
    (node) => node.getAnimations().length === 0,
    await changedFigure.elementHandle()
  )
  await page.getByRole("button", { name: "Send" }).waitFor()
  const reply = page
    .locator(".message-assistant")
    .filter({ hasText: "Report updated" })
  assert.deepEqual(await reply.locator("ol li").allTextContents(), [
    "First",
    "Second",
  ])
  assert.match(
    await reply.locator("pre code").textContent(),
    /const total = 24/
  )
  assert.equal(await reply.locator("img").count(), 0)
  await page.getByRole("switch", { name: "Harbor" }).click()
  await page.getByText("8 rows", { exact: true }).waitFor()
  await page.getByRole("tab", { name: "Source" }).click()
  const changedLines = page.locator(".source-line[data-changed]")
  assert.equal(await changedLines.count(), 1)
  assert.match(await changedLines.textContent(), /<h3 /)

  // Web sources from the previous request do not gate a later rewrite.
  await prompt.fill("Rewrite the headline.")
  await prompt.press("Enter")
  await page.getByRole("button", { name: "write_story Done" }).waitFor()
  assert.equal(await apply.count(), 0)
  assert.match(await savedSource(page), /Cooling the city/)
}

// A saved write's layout audit covers phone and desktop widths. The seed
// story sets no text below the audit's minimum font size.
function checkLayout(layout, label) {
  assert.deepEqual(
    layout.map(({ viewport }) => [viewport.width, viewport.height]),
    [
      [375, 800],
      [1280, 800],
    ],
    JSON.stringify(layout)
  )
  for (const entry of layout) {
    assert.ok(Array.isArray(entry.issues), JSON.stringify(entry))
    assert.deepEqual(
      entry.issues.filter(({ kind }) => kind === "small-text"),
      []
    )
  }
  console.log(
    `${label} layout issues: ${layout.map(({ viewport, issues }) => `${issues.length} at ${viewport.width}px`).join(", ")}`
  )
}

async function exerciseStaleReview(page) {
  await mockChat(page)
  await page.addInitScript(() => {
    window.respondToChat = (send, finish, request) => {
      const tool = (id, name, input) =>
        send({
          type: "tool-input-available",
          toolCallId: id,
          toolName: name,
          input,
        })
      send({ type: "start-step" })
      switch (request) {
        case 1:
          tool("retitle", "edit_story", {
            edits: [
              {
                old_string: "When the city can’t cool down",
                new_string: "Cooling the city",
              },
            ],
          })
          break
        case 3:
          window.proposeChange = () => {
            send({
              type: "source-url",
              sourceId: "source",
              url: "https://example.com/",
              title: "Example source",
            })
            tool("old-proposal", "edit_story", {
              edits: [
                {
                  old_string: "Average hot nights per district",
                  new_string: "Outdated proposal",
                },
              ],
            })
            send({ type: "finish-step" })
            finish()
          }
          return
        case 4:
          tool("reread", "read_story", { full: true })
          break
        case 5: {
          const { content } = window.chatRequests[4].messages
            .at(-1)
            .parts.find(({ toolCallId }) => toolCallId === "reread").output
          tool("updated-proposal", "write_story", {
            source: content
              .replace(/^\d+\| /gm, "")
              .replace(
                "Average hot nights per district",
                "District night temperatures"
              ),
          })
          break
        }
        default:
          send({ type: "text-start", id: "confirmed" })
          send({ type: "text-delta", id: "confirmed", delta: "Done." })
          send({ type: "text-end", id: "confirmed" })
      }
      send({ type: "finish-step" })
      finish()
    }
  })
  await page.goto(url)
  const prompt = page.getByRole("textbox", { name: "Ask for a story edit" })
  await prompt.fill("Retitle the story.")
  await prompt.press("Enter")
  await page.getByText("Done.", { exact: true }).waitFor()
  const retitled = await page.evaluate(
    () =>
      window.chatRequests[1].messages
        .at(-1)
        .parts.find(({ toolCallId }) => toolCallId === "retitle").output
  )
  assert.equal(retitled.ok, true, JSON.stringify(retitled))
  checkLayout(retitled.layout, "Direct write")

  await page.getByRole("button", { name: "Inspect" }).click()
  await prompt.fill("Retitle the chart with web research.")
  await prompt.press("Enter")
  await page.waitForFunction(() => typeof window.proposeChange === "function")
  const heading = page.locator("h1[data-story-line]")
  await heading.dblclick()
  await page.keyboard.insertText("My new headline")
  await page.evaluate(() => window.proposeChange())
  await page
    .getByText("Finish editing the report text", { exact: false })
    .waitFor()
  await page
    .locator("h1[contenteditable]")
    .getByText("My new headline")
    .waitFor()
  const apply = page.getByRole("button", { name: "Apply change" })
  assert.equal(await apply.count(), 0)
  await page.keyboard.press("Enter")
  const preview = page.locator(".story-preview[data-draft]")
  await preview
    .getByText("District night temperatures", { exact: true })
    .waitFor()
  const manualSource = seedSource.replace(
    "When the city can’t cool down",
    "My new headline"
  )
  assert.equal(await savedSource(page), manualSource)
  const stale = await page.evaluate(
    () =>
      window.chatRequests[3].messages
        .at(-1)
        .parts.find(({ toolCallId }) => toolCallId === "old-proposal").output
  )
  assert.equal(stale.error.code, "STALE_SOURCE")
  await apply.click()
  await page.getByText("Done.", { exact: true }).nth(1).waitFor()
  assert.equal(
    await savedSource(page),
    manualSource.replace(
      "Average hot nights per district",
      "District night temperatures"
    )
  )
}

// A view script mounts, audits, queries, edits and captures the draft in the
// preview under the production CSP, then waits for review because the turn
// used web sources. The capture fetches the guest fonts to embed them.
async function exerciseViewScript(page) {
  await mockChat(page)
  const script = `import { commit, editElement, listElements } from "ts0:view"
import { auditLayout, capture, mount, query } from "ts0:preview"
export async function run() {
  const mounted = await mount({ viewport: { width: 1280, height: 800 } })
  if (!mounted.ok) {
    return mounted
  }
  const audit = await auditLayout({ maxIssues: 5 })
  if (!audit.ok) {
    return audit
  }
  const headings = await listElements({ tag: "h1" })
  if (!headings.ok) {
    return headings
  }
  const edit = await editElement({ elementId: headings.elements[0].elementId, action: "set_text", text: "Scripted headline" })
  if (!edit.ok) {
    return edit
  }
  const heading = await query("h1", { limit: 1 })
  if (!heading.ok) {
    return heading
  }
  const shot = await capture({ label: "after", dpr: 0.25, quality: 0.5 })
  if (!shot.ok) {
    return shot
  }
  const saved = await commit()
  if (!saved.ok) {
    return saved
  }
  return { issues: audit.issues.length, heading: heading.matches[0], capture: shot }
}`
  await page.addInitScript((source) => {
    window.cspViolations = []
    document.addEventListener("securitypolicyviolation", (event) => {
      window.cspViolations.push(event.effectiveDirective)
    })
    window.respondToChat = (send, finish, request) => {
      send({ type: "start-step" })
      if (request === 1) {
        send({
          type: "source-url",
          sourceId: "source",
          url: "https://example.com/",
          title: "Example source",
        })
        send({
          type: "tool-input-available",
          toolCallId: "script",
          toolName: "run_view_script",
          input: { source },
        })
      } else {
        send({ type: "text-start", id: "done" })
        send({ type: "text-delta", id: "done", delta: "Done." })
        send({ type: "text-end", id: "done" })
      }
      send({ type: "finish-step" })
      finish()
    }
  }, script)
  const fonts = []
  await page.route("https://fonts.googleapis.com/**", (route) => {
    fonts.push(route.request().resourceType())
    return route.fulfill({ contentType: "text/css", body: "" })
  })
  await page.goto(productionUrl)
  const prompt = page.getByRole("textbox", { name: "Ask for a story edit" })
  await prompt.fill("Check the layout and retitle the story.")
  await prompt.press("Enter")
  const apply = page.getByRole("button", { name: "Apply change" })
  await apply.waitFor()
  // The commit waits for review, so the preview frame is still mounted.
  const frame = await page.evaluate(() => {
    const doc = document.querySelector("iframe[aria-hidden]").contentDocument
    const heading = doc.querySelector("h1")
    return {
      bodyClass: doc.body.className,
      fonts: doc.head.querySelectorAll('link[href^="https://fonts.googleapis"]')
        .length,
      sheets: doc.styleSheets.length,
      text: heading.textContent,
      width: heading.getBoundingClientRect().width,
      family: getComputedStyle(heading).fontFamily,
    }
  })
  assert.equal(frame.bodyClass, "story-preview")
  assert.ok(frame.fonts > 0 && fonts.length > 0)
  assert.ok(frame.sheets > frame.fonts)
  assert.equal(frame.text, "Scripted headline")
  // Guest CSS applies: max-w-[740px] bounds the headline.
  assert.ok(frame.width > 0 && frame.width <= 740, String(frame.width))
  await page
    .locator(".story-preview[data-draft]")
    .getByText("Scripted headline")
    .waitFor()
  assert.equal(await savedSource(page), seedSource)
  await apply.click()
  await page.getByText("Done.", { exact: true }).waitFor()
  await page.getByRole("button", { name: "run_view_script Done" }).waitFor()
  assert.equal(
    await savedSource(page),
    seedSource.replace("When the city can’t cool down", "Scripted headline")
  )
  const result = await page.evaluate(
    () =>
      window.chatRequests[1].messages
        .at(-1)
        .parts.find(({ toolCallId }) => toolCallId === "script").output
  )
  assert.equal(result.ok, true, JSON.stringify(result.error ?? result.value))
  assert.equal(result.committed, true)
  assert.equal(typeof result.value.issues, "number")
  assert.equal(result.value.heading.tag, "h1")
  assert.equal(result.captures.length, 1)
  checkLayout(result.layout, "View script commit")
  const [image] = result.captures
  assert.match(image.mediaType, /^image\/(webp|jpeg)$/)
  assert.ok(image.width > 0 && image.height > 0)
  assert.deepEqual(await page.evaluate(() => window.cspViolations), [])
  assert.ok(fonts.includes("fetch"), fonts.join())
  await writeFile(
    fileURLToPath(new URL("view-script-capture.webp", output)),
    Buffer.from(image.data, "base64")
  )
  console.log(
    `View script: ${result.value.issues} layout issues, capture ${image.width} x ${image.height}, ${image.data.length} base64 bytes`
  )
}

async function savedSource(page) {
  const saved = JSON.parse(
    await page.evaluate(() => localStorage.getItem("ts0-story"))
  )
  return saved ? saved.history[saved.at].source : seedSource
}

async function exerciseStreaming(page) {
  const retitled = seedSource.replace(
    "When the city can’t cool down",
    "A report after dusk"
  )
  await mockChat(page)
  await page.addInitScript((source) => {
    window.respondToChat = (send, finish, request) => {
      if (request === 1) {
        send({ type: "start-step" })
        send({
          type: "tool-input-available",
          toolCallId: "outline-before-stream",
          toolName: "read_story",
          input: {},
        })
        send({
          type: "tool-input-available",
          toolCallId: "read-before-stream",
          toolName: "read_story",
          input: { full: true },
        })
        send({ type: "finish-step" })
        finish()
        return
      }
      if (request % 2 === 1) {
        send({ type: "start-step" })
        send({ type: "text-start", id: "done" })
        send({ type: "text-delta", id: "done", delta: "Done." })
        send({ type: "text-end", id: "done" })
        send({ type: "finish-step" })
        finish()
        return
      }
      // The first write streams on demand. The second one is rejected.
      const toolCallId = `write-${request}`
      const write =
        request === 2
          ? source
          : source.replace("<h1 ", '<h1 data-rejected="1" ') +
            `\n/* ${"界".repeat(82_000)} */`
      const json = JSON.stringify({ source: write })
      const deltas = json.match(/[^]{1,256}/g)
      send({ type: "start" })
      send({
        type: "tool-input-start",
        toolCallId,
        toolName: "write_story",
      })
      window.sendDeltas = (end) => {
        for (const inputTextDelta of deltas.splice(0, end)) {
          send({ type: "tool-input-delta", toolCallId, inputTextDelta })
        }
      }
      window.finishWrite = () => {
        window.sendDeltas(request === 2 ? deltas.length : 1)
        send({
          type: "tool-input-available",
          toolCallId,
          toolName: "write_story",
          input: { source: write },
        })
        finish()
      }
      if (request > 2) {
        window.finishWrite()
      }
    }
  }, retitled)
  await page.goto(productionUrl)
  const heading = (name) => page.getByRole("heading", { name, level: 1 })
  await heading("When the city can’t cool down").waitFor()
  const rows = (count) => page.getByText(`${count} rows`, { exact: true })
  await page.getByRole("switch", { name: "Harbor" }).click()
  await rows(8).waitFor()
  const prompt = page.getByRole("textbox", { name: "Ask for a story edit" })
  await prompt.fill("Retitle the story.")
  await prompt.press("Enter")
  await page.waitForFunction(() => typeof window.sendDeltas === "function")

  const reads = await page.evaluate(() =>
    window.chatRequests[1].messages
      .at(-1)
      .parts.filter(({ type }) => type === "tool-read_story")
      .map(({ output }) => output)
  )
  assert.equal(reads[0].outline, true)
  assert.equal(reads[0].content, undefined)
  assert.match(reads[1].content, /^1\| /)

  // The view and two sections have arrived. The rest are placeholders.
  const draft = page.locator(".story-preview[data-draft]")
  await page.evaluate(
    (end) => window.sendDeltas(end),
    Math.ceil(retitled.indexOf("function CanalTrend(") / 256) + 6
  )
  await draft.locator(".story-pending").first().waitFor()
  await page.getByRole("status").getByText("Writing the report…").waitFor()
  await draft.getByRole("heading", { name: "A report after dusk" }).waitFor()
  assert.equal(await draft.getAttribute("inert"), "")
  assert.ok((await draft.locator(".story-pending").count()) >= 3)
  await page.screenshot({
    path: fileURLToPath(new URL("chromium-streaming.png", output)),
  })
  assert.equal(await savedSource(page), seedSource)

  await page.evaluate(() => window.finishWrite())
  await page.locator(".story-preview:not([data-draft])").waitFor()
  await heading("A report after dusk").waitFor()
  // The accepted report replaces the draft, and its changes still light up.
  await heading("A report after dusk").scrollIntoViewIfNeeded()
  await heading("A report after dusk")
    .and(page.locator("[data-story-change-active]"))
    .waitFor()
  await page.getByText("Done.", { exact: true }).waitFor()
  assert.equal(await page.locator(".story-pending").count(), 0)
  assert.equal(await page.locator(".recharts-surface").count(), 3)
  await page.getByText(/^\d[\d,]*\/65,536 memory$/).waitFor()
  // The accepted write kept the zone filter.
  await rows(8).waitFor()

  // Undo, redo and restore the write from its turn.
  const turn = page.locator(".message-assistant").first()
  const restoreTurn = turn.getByRole("button", { name: "Restore this version" })
  await turn.getByText("Current version").waitFor()
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await heading("When the city can’t cool down").waitFor()
  await rows(8).waitFor()
  await restoreTurn.waitFor()
  await page.evaluate(() => document.activeElement?.blur())
  await page.keyboard.press("ControlOrMeta+Shift+KeyZ")
  await heading("A report after dusk").waitFor()
  await page.keyboard.press("ControlOrMeta+KeyZ")
  await heading("When the city can’t cool down").waitFor()
  assert.equal(await savedSource(page), seedSource)
  await restoreTurn.click()
  await heading("A report after dusk").waitFor()
  await turn.getByText("Current version").waitFor()
  assert.equal(
    await page.getByRole("button", { name: "Redo", exact: true }).isDisabled(),
    true
  )
  // At the end of the history the shortcut does nothing, like the button.
  await page.evaluate(() => document.activeElement?.blur())
  await page.keyboard.press("ControlOrMeta+Shift+KeyZ")
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
  )
  assert.equal(await page.locator(".inline-error").count(), 0)

  // Picking an element attaches its exact source to Chat.
  const inspect = page.getByRole("button", { name: "Inspect" })
  await inspect.click()
  const table = page.getByRole("table", { name: "District observations" })
  await table.locator("tbody td").first().click()
  await page
    .getByRole("navigation", { name: "Element provenance" })
    .getByRole("button", { name: /^Element definition\s*<DataTable>$/ })
    .click()
  const chip = page.locator(".chat-selection")
  await chip.getByText(/^Line \d+ in DistrictLookup$/).waitFor()
  assert.equal(
    await page
      .getByRole("button", { name: /Ask AI to edit <DataTable>/ })
      .count(),
    0
  )
  const snippet = await chip.locator("code").textContent()
  assert.match(snippet, /^<DataTable\b[\s\S]+\/>$/)
  assert.ok(retitled.includes(snippet))
  await prompt.fill("Sort by canopy.")
  await prompt.press("Enter")
  await chip.waitFor({ state: "detached" })
  const parts = await page.evaluate(() =>
    window.chatRequests[3].messages.at(-1).parts.map(({ text }) => text)
  )
  assert.equal(parts[0], "Sort by canopy.")
  assert.match(
    parts[1],
    /^Selected <DataTable> at line \d+, column \d+ in DistrictLookup\./
  )
  const [selected, related] = parts[1].split("\nEnclosing ", 2)
  const numbered = selected.split("\n").filter((line) => /^\d+\| /.test(line))
  assert.equal(numbered.join("\n").replace(/^\d+\| /gm, ""), snippet)
  assert.match(related, /^usage <DistrictLookup> at line \d+, column \d+/)
  const context = page.locator(".message-user .message-context")
  await context.waitFor()
  assert.equal(await context.textContent(), parts[1].split("\n")[0])

  // A rejected write brings back the last accepted report.
  await page.getByRole("button", { name: "write_story Rejected" }).waitFor()
  await page.locator(".story-preview:not([data-draft])").waitFor()
  await heading("A report after dusk").waitFor()
  assert.equal(await page.locator("h1[data-rejected]").count(), 0)
  await page.getByText("Done.", { exact: true }).nth(1).waitFor()
  assert.equal(await savedSource(page), retitled)
  const rejected = await page.evaluate(() =>
    window.chatRequests[4].messages
      .at(-1)
      .parts.find(({ toolCallId }) => toolCallId === "write-4")
  )
  assert.ok(rejected.input.source === "[Rejected source omitted]")
  assert.equal(typeof rejected.output.error.code, "string")
}

async function exerciseChatLimit(page) {
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window)
    window.chatRequests = []
    window.fetch = (input, init) => {
      if (input !== "/api/chat/") {
        return fetch(input, init)
      }
      if (init?.method !== "POST") {
        return Promise.resolve(Response.json({ enabled: true }))
      }
      window.chatRequests.push(JSON.parse(init.body))
      const daily = window.chatRequests.length > 1
      return Promise.resolve(
        new Response(null, {
          status: 429,
          headers: daily ? { "X-Story-Chat-Limit": "daily" } : {},
        })
      )
    }
  })
  await page.goto(productionUrl)
  const prompt = page.getByRole("textbox", { name: "Ask for a story edit" })
  await prompt.fill("Make the title shorter")
  await prompt.press("Enter")
  const notice = page.getByRole("alert")
  await notice
    .getByText("You've reached the chat limit", { exact: false })
    .waitFor()
  await notice.getByRole("button", { name: "Retry" }).click()
  await notice
    .getByText("The demo has reached its daily chat limit", { exact: false })
    .waitFor()
  assert.equal(await notice.getByRole("button", { name: "Retry" }).count(), 0)
  const requests = await page.evaluate(() => window.chatRequests)
  assert.deepEqual(requests[0], requests[1])
  assert.equal(
    await page
      .getByRole("link", { name: "View the source on GitHub" })
      .getAttribute("href"),
    "https://github.com/brunnolou/ts0/tree/main/examples/story"
  )
}

async function exerciseShare(page) {
  await page.goto(productionUrl)
  await page.getByRole("button", { name: "Share", exact: true }).click()
  const share = page.getByRole("dialog", { name: "Share on ts0.app" })
  const link = share.getByRole("textbox", { name: "Share link" })
  await link.waitFor()
  const href = new URL(await link.inputValue())
  assert.equal(href.origin, "https://ts0.app")
  assert.equal(href.pathname, "/$")
  assert.match(href.hash, /^#=s1\.[\w-]+$/)
  assert.equal(
    await share
      .getByRole("link", { name: "Open on ts0.app" })
      .getAttribute("href"),
    href.href
  )
  const decoded = await readStoryFragment(href.hash)
  assert.equal(decoded.source, seedSource)
  assert.deepEqual(Object.keys(decoded), ["source", "state"])
}

async function exerciseSourceReveal(page) {
  await page.goto(productionUrl)
  await page.getByRole("tab", { name: "Source", exact: true }).click()
  const editor = page.getByRole("textbox", { name: "Edit View.ts0.tsx" })
  const lines = seedSource.split("\n")
  const usage = lines.findIndex((line) => line.includes("<AfterSunset ")) + 1
  await editor.evaluate((input, line) => {
    input.scrollTop =
      (line - 5) * parseFloat(getComputedStyle(input).lineHeight)
    input.dispatchEvent(new Event("scroll"))
  }, usage)
  await page
    .getByRole("button", { name: `Show line ${usage} in preview` })
    .click()
  assert.equal(
    await page
      .getByRole("tab", { name: "Preview", exact: true })
      .getAttribute("aria-selected"),
    "true"
  )

  const inspected = page.locator(".story-preview [data-story-inspected]")
  await inspected
    .getByRole("heading", { name: "The hours after sunset", exact: true })
    .waitFor()
  const definition = seedSource.indexOf(
    '<Section title="Shade marks a different pattern">'
  )
  assert.ok(definition >= 0)
  await editor.evaluate((input, offset) => {
    input.focus()
    input.setSelectionRange(offset, offset)
  }, definition)
  await editor.press("Alt+Enter")
  await inspected
    .getByRole("heading", {
      name: "Shade marks a different pattern",
      exact: true,
    })
    .waitFor()

  const bounds = await inspected.boundingBox()
  const toolbar = await page.locator(".workspace-toolbar").boundingBox()
  assert.ok(bounds && toolbar)
  assert.ok(bounds.y >= toolbar.y + toolbar.height - 1 && bounds.y < 450)
}

async function exercisePanelSizing(page) {
  await page.goto(productionUrl)
  await page
    .getByRole("heading", { name: "When the city can’t cool down" })
    .waitFor()

  const chat = page.getByRole("complementary", { name: "Story assistant" })
  const chatHandle = page.getByRole("separator", { name: "Resize chat" })
  const openChat = page.getByRole("button", { name: "Open chat", exact: true })
  const inspect = page.getByRole("button", { name: "Inspect", exact: true })
  const inspector = page.getByRole("complementary", { name: "Inspector" })
  const inspectorHandle = page.getByRole("separator", {
    name: "Resize inspector",
  })
  const width = (panel) => panel.evaluate((node) => node.clientWidth)

  const initialChat = await width(chat)
  await chatHandle.press("ArrowRight")
  const widerChat = await width(chat)
  assert.ok(widerChat > initialChat)

  await inspect.click()
  const initialInspector = await width(inspector)
  const handle = await inspectorHandle.boundingBox()
  assert.ok(handle)
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 80)
  await page.mouse.down()
  await page.mouse.move(handle.x - 56, handle.y + 80, { steps: 4 })
  await page.mouse.up()
  const widerInspector = await width(inspector)
  assert.ok(widerInspector > initialInspector)

  await inspect.click()
  await inspectorHandle.waitFor({ state: "hidden" })
  await inspect.click()
  assert.equal(await width(inspector), widerInspector)

  await page.reload()
  await inspect.click()
  assert.equal(await width(chat), widerChat)
  assert.equal(await width(inspector), widerInspector)

  await page.evaluate(() => window.scrollTo(0, 800))
  const [toolbar, chatBox, inspectorBox] = await Promise.all([
    page.locator(".workspace-toolbar").boundingBox(),
    chat.boundingBox(),
    inspector.boundingBox(),
  ])
  assert.equal(chatBox.y, toolbar.y)
  assert.equal(inspectorBox.y, toolbar.y + toolbar.height)

  await chatHandle.press("Enter")
  await chat.waitFor({ state: "hidden" })
  assert.equal(await width(page.locator("#story-chat-panel")), 0)
  await chatHandle.dblclick({ position: { x: 0, y: 80 } })
  assert.equal(await width(chat), widerChat)
  await openChat.waitFor({ state: "hidden" })
  await chatHandle.press("Enter")
  await openChat.press("Enter")
  assert.equal(await width(chat), widerChat)
  await openChat.waitFor({ state: "hidden" })
  await chatHandle.and(page.locator(":focus")).waitFor()
  await chatHandle.press("Enter")
  await chat.waitFor({ state: "hidden" })

  await page.setViewportSize({ width: 320, height: 844 })
  await page.getByRole("button", { name: "Chat", exact: true }).click()
  assert.equal(await width(chat), 320)
  assert.equal(await openChat.count(), 0)
  assert.equal(await chatHandle.count(), 0)
  assert.equal(await inspectorHandle.count(), 0)
}

async function exerciseObserver(page) {
  await page.addInitScript(() => {
    const source = `
      export const initialState = () => ({ step: "one", seen: [], allowThird: false })
      export function reducer(state, action) {
        if (action.type === "resetStep") {
          return { ...state, step: "one" }
        }
        if (action.type === "allowThird") {
          return { ...state, allowThird: true }
        }
        if (action.value === "three" && !state.allowThird) {
          return []
        }
        return { ...state, step: action.value, seen: [...state.seen, action.type] }
      }
      export const View = (_data, state) => (
        <div>
          <Button onClick={{ type: "resetStep" }}>Reset step</Button>
          <Button onClick={{ type: "allowThird" }} disabled={state.allowThird}>Enable third step</Button>
          <Scrolly value={state.step} onStep={{ type: state.seen.length ? "later" : "first" }}>
            <figure>
              <h3>{state.seen.join(",")}</h3>
              <BarChart rows={[{ step: "Current", visits: 1 + state.seen.length }]} x="step" y="visits" yMax={5} />
            </figure>
            <Step id="one" title="One" label="One" />
            <Step id="two" title="Two" label="Two" />
            <Step id="three" title="Three" label="Three" />
          </Scrolly>
        </div>
      )
    `
    localStorage.setItem(
      "ts0-story",
      JSON.stringify({
        version: 6,
        history: [{ source, state: null }],
        at: 0,
        stale: false,
        messages: [],
      })
    )
    const NativeObserver = window.IntersectionObserver
    window.stepSubscriptions = 0
    window.IntersectionObserver = class extends NativeObserver {
      constructor(callback, options) {
        const scrolly = options?.rootMargin === "-48% 0px -49% 0px"
        super(scrolly ? () => {} : callback, options)
        if (scrolly) {
          window.stepSubscriptions++
          window.observeSteps = (...ids) =>
            callback(
              ids.map((step) => ({
                isIntersecting: true,
                target: { dataset: { step } },
              })),
              this
            )
        }
      }
    }
  })
  await page.goto(url)
  await page.waitForFunction(() => window.stepSubscriptions === 1)
  const alert = page.getByRole("alert")
  const activeStep = (id) =>
    page.locator(`[data-step="${id}"][aria-current="step"]`)
  const barSelector = ".recharts-bar-rectangle rect"
  const bar = page.locator(barSelector)
  const initialHeight = await bar.getAttribute("height")
  await page.evaluate(() => window.observeSteps("two"))
  await activeStep("two").waitFor()
  await page.getByRole("heading", { name: "first", exact: true }).waitFor()
  await page.waitForFunction(
    ({ selector, height }) =>
      Number(document.querySelector(selector)?.getAttribute("height")) > height,
    { selector: barSelector, height: Number(initialHeight) }
  )

  await page.evaluate(() => window.observeSteps("two"))
  await page.getByRole("button", { name: "Reset step" }).click()
  await activeStep("one").waitFor()
  await page.getByRole("heading", { name: "first", exact: true }).waitFor()
  await page.evaluate(() => window.observeSteps("two"))
  await page
    .getByRole("heading", { name: "first,later", exact: true })
    .waitFor()
  await activeStep("two").waitFor()

  await page.evaluate(() => window.observeSteps("three"))
  await alert.filter({ hasText: "INVALID_STATE" }).waitFor()
  await activeStep("two").waitFor()
  await page.getByRole("button", { name: "Enable third step" }).click()
  await page
    .getByRole("button", { name: "Enable third step", disabled: true })
    .waitFor()
  await page.evaluate(() => window.observeSteps("three"))
  await activeStep("three").waitFor()

  // Both observations run before the first dispatch promise can settle.
  await page.evaluate(() => window.observeSteps("two", "x".repeat(4097)))
  await activeStep("two").waitFor()
  await alert.filter({ hasText: "INVALID_ACTION_INPUT" }).waitFor()
  await page.evaluate(() => window.observeSteps("one"))
  await activeStep("one").waitFor()
  await alert.waitFor({ state: "hidden" })
  assert.equal(await page.evaluate(() => window.stepSubscriptions), 1)
}

async function exerciseUiSdk(page) {
  const source = `
    import { createChange, createParts, definePrimitive } from "@ts0/ui-sdk/guest"

    export const counter = () => definePrimitive({
      name: "story-counter",
      options: { value: "number", onValueChange: "callback" },
      controlled: ["value"],
      state: options => ({ value: options.value ?? 0 }),
      api: context => {
        const change = createChange(context)
        return { increment: () => change("value", context.store.get().value + 1) }
      },
      slots: slot => ({
        root: slot({}),
        trigger: slot({ press: ({ api }) => api.increment() }),
      }),
    })

    export const initialState = () => ({ tab: "overview", count: 0 })
    export const reducer = (state, action) => action.type === "tab"
      ? { ...state, tab: action.value }
      : { ...state, count: action.value }
    export function View(_data, state) {
      const Counter = createParts(counter, { root: "div", trigger: "button" })
      return <Tabs value={state.tab} onValueChange={{ type: "tab" }}>
        <TabsList aria-label="Report tabs">
          <TabsTab value="overview">Overview</TabsTab>
          <TabsTab value="details">Details</TabsTab>
        </TabsList>
        <TabsPanel value="overview">Overview panel</TabsPanel>
        <TabsPanel value="details">
          <Counter.Root value={state.count} onValueChange={{ type: "count" }}>
            <Counter.Trigger>Increment</Counter.Trigger>
            <p>Count {state.count}</p>
          </Counter.Root>
        </TabsPanel>
      </Tabs>
    }
  `
  await page.addInitScript((source) => {
    localStorage.setItem(
      "ts0-story",
      JSON.stringify({
        version: 6,
        history: [{ source, state: { tab: "overview", count: 0 } }],
        at: 0,
        stale: false,
        messages: [],
      })
    )
  }, source)
  await page.goto(url)
  await page
    .getByRole("tab", { name: "Overview", selected: true })
    .press("ArrowRight")
  await page.getByRole("tab", { name: "Details", selected: true }).waitFor()
  await page.getByRole("button", { name: "Increment" }).click()
  await page.getByText("Count 1", { exact: true }).waitFor()
}

async function exerciseGuestCss(page) {
  const find = 'className="max-w-[740px]'
  const close = 'tracking-[-0.04em]">'
  const added = "p-[13px] md:p-[29px] md:font-editorial"
  assert.ok(seedSource.includes(find))
  assert.equal(seedSource.split(close).length, 2)
  assert.ok(!seedSource.includes("p-[29px]"))
  // The first zone change renders classes that the host rejects.
  const edited = seedSource
    .replace(
      find,
      `className={(state.history.length > 0 ? "studio-header p-[env(safe-area-inset-top)] font-handwritten" : "${added}") + " max-w-[740px]`
    )
    .replace(close, 'tracking-[-0.04em]"}>')
    .replace("When the city can’t cool down", "A new headline after dark")
    .replace("<Masthead />", "<Masthead state={state} />")
    .replace("function Masthead() {", "function Masthead({ state }) {")
    .replace(
      "<h1 ",
      '<div className="fixed inset-0 z-50 pointer-events-none" />\n      <h1 '
    )
  await page.addInitScript((source) => {
    window.cspViolations = []
    document.addEventListener("securitypolicyviolation", (event) => {
      window.cspViolations.push(event.effectiveDirective)
    })
    localStorage.setItem(
      "ts0-story",
      JSON.stringify({
        version: 6,
        history: [{ source, state: null }],
        at: 0,
        stale: false,
        messages: [],
      })
    )
  }, edited)
  const fontRequest = page.waitForRequest(
    (request) => new URL(request.url()).hostname === "fonts.googleapis.com"
  )
  await page.route("https://fonts.googleapis.com/**", (route) =>
    route.fulfill({ contentType: "text/css", body: "" })
  )
  await page.goto(productionUrl)
  const shell = page.locator(".studio-header")
  const shellStyle = (node) => {
    const style = getComputedStyle(node)
    return [style.paddingTop, style.position, style.zIndex]
  }
  const hostAtDesktop = await shell.evaluate(shellStyle)
  const changed = page.getByRole("heading", {
    name: "A new headline after dark",
  })
  await changed.waitFor()
  const fonts = page.locator("head link[data-story-font]")
  assert.equal(
    (await fontRequest).url(),
    "https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400..700;1,6..72,400..700&display=swap"
  )
  assert.equal(await fonts.count(), 1)
  assert.equal(await fonts.getAttribute("data-story-font"), "editorial")
  assert.match(
    await changed.evaluate((node) => getComputedStyle(node).fontFamily),
    /^Newsreader,/
  )
  // The assistant and toolbar wear the site shell; the report keeps its own palette.
  const toolbar = page.locator(".workspace-toolbar")
  const rail = page.getByRole("complementary", { name: "Story assistant" })
  const background = (node) => getComputedStyle(node).backgroundColor
  const shellBackground = await shell.evaluate(background)
  assert.equal(await toolbar.evaluate(background), shellBackground)
  assert.equal(await rail.evaluate(background), shellBackground)
  assert.notEqual(
    await page.locator(".story-preview").evaluate(background),
    shellBackground
  )
  const divider = page.getByRole("separator", { name: "Resize chat" })
  const [shellBox, toolbarBox, railBox, dividerBox] = await Promise.all([
    shell.boundingBox(),
    toolbar.boundingBox(),
    rail.boundingBox(),
    divider.boundingBox(),
  ])
  assert.equal(toolbarBox.y, shellBox.y + shellBox.height)
  assert.equal(dividerBox.x, railBox.x + railBox.width)
  assert.equal(toolbarBox.x, dividerBox.x + dividerBox.width)
  assert.equal(
    await changed.evaluate((node) => getComputedStyle(node).paddingTop),
    "29px"
  )
  await shell.evaluate((node) =>
    node.classList.add("guest:p-[13px]", "md:guest:p-[29px]")
  )
  assert.deepEqual(await shell.evaluate(shellStyle), hostAtDesktop)

  const fixed = page.locator('[class~="guest:fixed"]')
  const previewBox = await page.locator(".story-preview").boundingBox()
  const fixedBox = await fixed.boundingBox()
  assert.deepEqual(fixedBox, previewBox)

  const sheet = await page.evaluateHandle(() =>
    document.adoptedStyleSheets.find((item) =>
      Array.from(item.cssRules).some((rule) =>
        rule.cssText.includes(".story-preview")
      )
    )
  )
  const readSheet = (active) =>
    Array.from(active.cssRules, (rule) => rule.cssText)
  const acceptedCss = await sheet.evaluate(readSheet)
  await page.getByRole("switch", { name: "Canal" }).click()
  const error = page.locator(".story-preview").locator("..").getByRole("alert")
  await error.waitFor()
  const diagnostic = await error.textContent()
  assert.match(diagnostic, /INVALID_CLASS/)
  assert.match(diagnostic, /studio-header/)
  assert.match(diagnostic, /p-\[env\(safe-area-inset-top\)\]/)
  await page.getByRole("switch", { name: "Canal", checked: false }).waitFor()
  await changed.waitFor()
  assert.equal(await fonts.count(), 1)
  assert.deepEqual(await sheet.evaluate(readSheet), acceptedCss)
  assert.equal(
    await sheet.evaluate((active) =>
      document.adoptedStyleSheets.includes(active)
    ),
    true
  )
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(
    await changed.evaluate((node) => getComputedStyle(node).paddingTop),
    "13px"
  )
  assert.equal(
    await shell.evaluate((node) => getComputedStyle(node).paddingTop),
    hostAtDesktop[0]
  )
  assert.deepEqual(await page.evaluate(() => window.cspViolations), [])

  await page.evaluate(() => {
    const inline = document.createElement("style")
    inline.textContent = ".studio-header { padding-top: 40px }"
    document.head.append(inline)
  })
  await page.waitForFunction(() =>
    window.cspViolations.includes("style-src-elem")
  )
  await sheet.dispose()
}

async function phoneScreenshot(browser, name, colorScheme) {
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    colorScheme,
    reducedMotion: "reduce",
  })
  mobile.setDefaultTimeout(7_500)
  try {
    await open(mobile)
    assert.equal(
      await mobile.evaluate(() => document.documentElement.scrollWidth),
      390
    )
    await mobile.screenshot({
      path: fileURLToPath(new URL(`${name}-mobile-${colorScheme}.png`, output)),
      fullPage: true,
    })
    if (colorScheme === "light") {
      await mobile.setViewportSize({ width: 320, height: 844 })
      assert.equal(
        await mobile.evaluate(() => document.documentElement.scrollWidth),
        320
      )
      await mobile.getByRole("button", { name: "Chat", exact: true }).click()
      await mobile.getByRole("heading", { name: "Story assistant" }).waitFor()
      await mobile.getByRole("button", { name: "Story", exact: true }).click()
      await mobile
        .getByRole("heading", { name: "When the city can’t cool down" })
        .waitFor()
    }
  } finally {
    await mobile.close()
  }
}

const failures = []
try {
  for (const engine of [chromium, firefox, webkit]) {
    const name = engine.name()
    try {
      const browser = await engine.launch()
      try {
        for (const colorScheme of ["light", "dark"]) {
          const page = await browser.newPage({
            viewport: { width: 1280, height: 900 },
            colorScheme,
            reducedMotion: "reduce",
          })
          page.setDefaultTimeout(7_500)
          const errors = []
          page.on("pageerror", (error) => errors.push(error.message))
          await open(page)
          await page.screenshot({
            path: fileURLToPath(new URL(`${name}-${colorScheme}.png`, output)),
            fullPage: true,
          })
          if (colorScheme === "light") {
            await exercise(page)
            if (name === "chromium") {
              await measureSlider(page)
            }
          }
          assert.deepEqual(errors, [], `${name} ${colorScheme}`)
          await page.close()
          await phoneScreenshot(browser, name, colorScheme)
        }
        const strict = await browser.newPage({
          viewport: { width: 1280, height: 900 },
        })
        strict.setDefaultTimeout(7_500)
        await exerciseGuestCss(strict)
        await strict.close()
        if (name === "chromium") {
          const shared = await browser.newPage({
            viewport: { width: 390, height: 844 },
            reducedMotion: "reduce",
          })
          shared.setDefaultTimeout(7_500)
          await exerciseShare(shared)
          await shared.close()
          const panels = await browser.newPage({
            viewport: { width: 1280, height: 900 },
          })
          panels.setDefaultTimeout(7_500)
          await exercisePanelSizing(panels)
          await panels.close()
          const reveal = await browser.newPage({
            viewport: { width: 1280, height: 900 },
            reducedMotion: "reduce",
          })
          reveal.setDefaultTimeout(7_500)
          await exerciseSourceReveal(reveal)
          await reveal.close()
          const chat = await browser.newPage()
          chat.setDefaultTimeout(7_500)
          await exerciseChat(chat)
          await chat.close()
          const viewScript = await browser.newPage()
          viewScript.setDefaultTimeout(7_500)
          await exerciseViewScript(viewScript)
          await viewScript.close()
          const staleReview = await browser.newPage()
          staleReview.setDefaultTimeout(7_500)
          await exerciseStaleReview(staleReview)
          await staleReview.close()
          const streaming = await browser.newPage()
          streaming.setDefaultTimeout(7_500)
          await exerciseStreaming(streaming)
          await streaming.close()
          const hybrid = await browser.newPage({
            viewport: { width: 1280, height: 900 },
          })
          hybrid.setDefaultTimeout(7_500)
          await exerciseHybridInspector(hybrid)
          await hybrid.close()
          const limitedChat = await browser.newPage()
          limitedChat.setDefaultTimeout(7_500)
          await exerciseChatLimit(limitedChat)
          await limitedChat.close()
          const observer = await browser.newPage({ reducedMotion: "reduce" })
          observer.setDefaultTimeout(7_500)
          await exerciseObserver(observer)
          await observer.close()
          const uiSdk = await browser.newPage()
          uiSdk.setDefaultTimeout(7_500)
          await exerciseUiSdk(uiSdk)
          await uiSdk.close()
        }
        console.log(`Story Studio passed in ${name} ${browser.version()}`)
      } finally {
        await browser.close()
      }
    } catch (cause) {
      failures.push(new Error(`Story Studio failed in ${name}`, { cause }))
    }
  }
} finally {
  await server.close()
  await new Promise((resolve) => production.httpServer.close(resolve))
}
if (failures.length) {
  throw new AggregateError(failures, "Story Studio browser smoke failed")
}
