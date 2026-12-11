import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import ts from "typescript"
import {
  metricRatio,
  metricValue,
  ts0First,
} from "../site/app/compare/metric-format.ts"

const root = new URL("../site/dist/", import.meta.url)
const deployment = JSON.parse(
  await readFile(new URL("../vercel.json", import.meta.url), "utf8")
)
const headers = Object.fromEntries(
  deployment.headers[0].headers.map(({ key, value }) => [key, value])
)
const sitePolicy = deployment.headers
  .flatMap(({ headers }) => headers)
  .find(({ key }) => key === "Content-Security-Policy")

async function serveAsset(route) {
  const { pathname } = new URL(route.request().url())
  // Vercel serves these scripts at deployment time, outside the static export.
  if (
    pathname === "/_vercel/insights/script.js" ||
    pathname === "/_vercel/speed-insights/script.js"
  ) {
    await route.fulfill({ contentType: "application/javascript", body: "" })
    return
  }
  if (pathname === "/api/chat/") {
    assert.equal(route.request().method(), "GET")
    await route.fulfill({ json: { enabled: true }, headers })
    return
  }
  const file = new URL(
    "." + pathname + (pathname.endsWith("/") ? "index.html" : ""),
    root
  )
  await route.fulfill({
    path: fileURLToPath(file),
    headers:
      pathname === "/ui-sdk/"
        ? { ...headers, [sitePolicy.key]: sitePolicy.value }
        : headers,
  })
}

async function verifyHostCode(block) {
  const { background, panel, keyword } = await block.evaluate((el) => {
    const styles = getComputedStyle(el)
    let panel = "rgba(0, 0, 0, 0)"
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      panel = getComputedStyle(parent).backgroundColor
      if (panel !== "rgba(0, 0, 0, 0)") {
        break
      }
    }
    return {
      background: styles.backgroundColor,
      panel,
      keyword: styles.getPropertyValue("--sh-keyword").trim(),
    }
  })
  assert.equal(background, "rgba(0, 0, 0, 0)")
  assert.equal(panel, "rgb(29, 32, 39)")
  assert.equal(keyword, "#81a1c1")
}

async function verifyLiveHostCode(page) {
  const block = page.locator("#view pre.host-code")
  await page.locator("#view summary", { hasText: "Host code" }).click()
  assert(await block.isVisible())
  await verifyHostCode(block)
}

async function verifyBrandFont(page) {
  const violations = await page.evaluate(() => {
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT
    )
    const range = document.createRange()
    const violations = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const match = /\bts0\b/.exec(node.data)
      const parent = node.parentElement
      if (
        !match ||
        !parent ||
        parent.closest("code, pre, script, style, title, desc, .sr-only")
      ) {
        continue
      }
      const { fontFamily, visibility } = getComputedStyle(parent)
      if (
        /^["']?Geist\s*Pixel\s*Square\b/.test(fontFamily) ||
        visibility !== "visible"
      ) {
        continue
      }
      range.setStart(node, match.index)
      range.setEnd(node, match.index + match[0].length)
      const { width, height } = range.getBoundingClientRect()
      if (width === 0 || height === 0) {
        continue
      }
      let ancestor = parent
      while (ancestor && getComputedStyle(ancestor).opacity !== "0") {
        ancestor = ancestor.parentElement
      }
      if (!ancestor) {
        const excerpt = node.data.slice(
          Math.max(0, match.index - 50),
          match.index + 53
        )
        violations.push(`${excerpt.trim()} (font: ${fontFamily})`)
      }
    }
    return violations
  })
  assert.equal(
    violations.length,
    0,
    `${new URL(page.url()).pathname} has visible ts0 outside Geist Pixel Square:\n${violations.join("\n")}`
  )
}

async function verifyHybridEdit(page) {
  const demo = page.locator("#hybrid-edit")
  const guest = demo.getByRole("region", { name: "Guest output" })
  const inspector = demo.getByRole("complementary", { name: "Host inspector" })
  const inspect = inspector.getByRole("button", {
    name: "Inspect",
    exact: true,
  })
  const pinned = inspector.getByRole("switch", { name: "Pinned", exact: true })
  const stack = inspector.getByRole("navigation", { name: "Call stack" })
  const usage = stack.getByRole("button", { name: /Page usage <Section>/ })
  const shared = (tag) =>
    stack.getByRole("button", { name: new RegExp(`Shared module <${tag}>`) })
  const source = demo.getByRole("region", { name: "Live TSX source" })
  const pageFile = source.getByRole("tab", { name: /article\.ts0\.tsx/ })
  const moduleFile = source.getByRole("tab", { name: /lib:section/ })
  const code = source.getByRole("tabpanel")
  const activeLines = code.locator('[data-active-line="true"] code')
  const readSource = async () =>
    (await code.locator("li code").allTextContents()).join("\n")
  const sections = guest.locator("article section")
  const first = sections.nth(0)
  const second = sections.nth(1)
  const primary = guest.locator("[data-edit-inspected]")
  const instances = guest.locator("[data-edit-instance]")
  const status = demo.getByRole("status")

  await primary.waitFor()
  const [sourceBox, guestBox, inspectorBox] = await Promise.all([
    source.boundingBox(),
    guest.boundingBox(),
    inspector.boundingBox(),
  ])
  assert(
    sourceBox &&
      guestBox &&
      inspectorBox &&
      sourceBox.x < guestBox.x &&
      guestBox.x < inspectorBox.x,
    "Direct editing demo should place source left, guest center, inspector right"
  )
  assert.equal(
    await guest.getByRole("article", { name: "Field notes" }).count(),
    1
  )
  assert.equal(await sections.count(), 2)
  assert.equal(await guest.locator("input, button").count(), 0)
  assert.equal(await inspect.getAttribute("aria-pressed"), "true")
  assert.equal(await usage.getAttribute("aria-pressed"), "true")
  assert.match(await usage.innerText(), /article\.ts0\.tsx:5/)
  assert.match(await shared("SectionBox").innerText(), /lib:section:9/)
  assert.equal(await pageFile.getAttribute("aria-selected"), "true")
  assert.equal(await primary.count(), 1)
  assert.equal(await first.getAttribute("data-edit-inspected"), "")
  assert.equal(await instances.count(), 0)
  assert.equal(await activeLines.count(), 5)
  assert.equal(await status.innerText(), "0 LLM calls")

  await first.click({ position: { x: 4, y: 4 } })
  assert.equal(await usage.getAttribute("aria-pressed"), "true")
  assert.equal(await instances.count(), 0)
  await first.click({ position: { x: 4, y: 4 } })
  assert.equal(await shared("SectionBox").getAttribute("aria-pressed"), "true")
  assert.equal(await moduleFile.getAttribute("aria-selected"), "true")
  assert.equal(await instances.count(), 1)
  await usage.click()

  const originalPage = await readSource()
  await moduleFile.click()
  const originalModule = await readSource()
  assert.equal(await activeLines.count(), 0)

  await inspector
    .getByRole("textbox", { name: "Title", exact: true })
    .fill("Stream each declaration")
  assert.equal(await pageFile.getAttribute("aria-selected"), "true")
  const editedPage = originalPage.replace(
    "Stream declarations",
    "Stream each declaration"
  )
  assert.equal(await readSource(), editedPage)
  assert.equal(
    await first.getByRole("heading").innerText(),
    "Stream each declaration"
  )
  assert.equal(
    await second.getByRole("heading").innerText(),
    "Edit literals directly"
  )
  assert.match(
    await status.innerText(),
    /Updated <Section> in article\.ts0\.tsx \(line 5\).*0 LLM calls.*lib:section untouched/
  )
  await verifyBrandFont(page)

  await shared("SectionBox").click()
  assert.equal(await moduleFile.getAttribute("aria-selected"), "true")
  assert.equal(await readSource(), originalModule)
  assert.equal(await activeLines.count(), 5)
  assert.match(
    await activeLines.first().innerText(),
    /<SectionBox tone="subtle">/
  )
  assert.equal(await primary.count(), 1)
  assert.equal(await instances.count(), 1)
  assert.equal(await first.getAttribute("data-edit-inspected"), "")
  assert.equal(await second.getAttribute("data-edit-instance"), "")
  assert.equal(
    await primary.evaluate((node) => getComputedStyle(node).outlineStyle),
    "solid"
  )
  assert.equal(
    await instances.evaluate((node) => getComputedStyle(node).outlineStyle),
    "dashed"
  )
  assert.match(
    await inspector.innerText(),
    /2 components highlighted.*all instances/
  )
  await inspector.getByRole("button", { name: "accent", exact: true }).click()
  assert.equal(await guest.locator('section[data-tone="accent"]').count(), 2)
  const editedModule = originalModule.replace(
    'SectionBox tone="subtle"',
    'SectionBox tone="accent"'
  )
  assert.equal(await readSource(), editedModule)
  assert.match(
    await status.innerText(),
    /Updated <SectionBox> in lib:section \(line 9\).*0 LLM calls.*2 instances updated/
  )
  await pageFile.click()
  assert.equal(await readSource(), editedPage)

  const secondHeading = second.getByRole("heading")
  await secondHeading.hover()
  assert.equal(await secondHeading.getAttribute("data-edit-hovered"), "")
  await secondHeading.click()
  assert.match(await usage.innerText(), /article\.ts0\.tsx:10/)
  assert.equal(await pageFile.getAttribute("aria-selected"), "true")
  assert.equal(await second.getAttribute("data-edit-inspected"), "")
  await secondHeading.click()
  assert.equal(await shared("Heading").getAttribute("aria-pressed"), "true")
  assert.equal(await moduleFile.getAttribute("aria-selected"), "true")
  assert.equal(await primary.innerText(), "Edit literals directly")
  assert.equal(await instances.innerText(), "Stream each declaration")
  await secondHeading.click()
  assert.equal(await shared("Heading").getAttribute("aria-pressed"), "true")
  assert.match(
    await inspector.innerText(),
    /Copy comes from title on <Section>/
  )
  await inspector.getByRole("button", { name: "lg", exact: true }).click()
  assert.equal(await guest.locator('h6[data-size="lg"]').count(), 2)

  const badge = first.getByText("Pinned", { exact: true })
  await badge.click()
  assert.equal(await usage.getAttribute("aria-pressed"), "true")
  assert.equal(await pageFile.getAttribute("aria-selected"), "true")
  await badge.click()
  assert.equal(await shared("Badge").getAttribute("aria-pressed"), "true")
  assert.equal(await moduleFile.getAttribute("aria-selected"), "true")
  assert.equal(await primary.innerText(), "Pinned")
  assert.equal(await instances.count(), 0)
  await inspector
    .getByRole("textbox", { name: "Text", exact: true })
    .fill("Featured")
  assert.match(await readSource(), /<Badge tone="accent">Featured<\/Badge>/)
  assert.equal(await primary.innerText(), "Featured")
  assert.match(await status.innerText(), /1 instance updated/)

  await secondHeading.press("Enter")
  assert.equal(await second.getAttribute("data-edit-inspected"), "")
  await secondHeading.press("Enter")
  assert.equal(await shared("Heading").getAttribute("aria-pressed"), "true")
  await usage.click()
  assert.equal(await pinned.getAttribute("aria-checked"), "false")
  await pinned.press("Space")
  assert.equal(await pinned.getAttribute("aria-checked"), "true")
  assert.match(await readSource(), /pinned=\{true\}/)
  await second.getByText("Featured", { exact: true }).waitFor()
  await first.getByText("Featured", { exact: true }).click()
  await first.getByText("Featured", { exact: true }).click()
  assert.equal(await primary.innerText(), "Featured")
  assert.equal(await instances.innerText(), "Featured")
  await usage.click()
  await pinned.click()
  assert.equal(await first.getByText("Featured").count(), 0)
  assert.equal(await second.getByText("Featured").count(), 1)
  assert.equal(await first.getAttribute("data-edit-inspected"), "")
  await shared("SectionBox").click()
  assert.equal(await instances.count(), 1)

  await inspect.click()
  assert.equal(await inspect.getAttribute("aria-pressed"), "false")
  await secondHeading.hover()
  await secondHeading.click()
  assert.equal(
    await guest
      .locator(
        "[data-edit-inspected], [data-edit-instance], [data-edit-hovered]"
      )
      .count(),
    0
  )
  assert.equal(await moduleFile.getAttribute("aria-selected"), "true")
  await pageFile.click()
  assert.match(await activeLines.first().innerText(), /<Section/)
  await inspect.click()
  await guest.getByRole("heading", { name: "Field notes" }).click()
  const article = stack.getByRole("button", { name: /Page <Article>/ })
  assert.equal(await article.getAttribute("aria-pressed"), "true")
  assert.equal(await primary.evaluate((node) => node.tagName), "ARTICLE")
  assert.equal(await instances.count(), 0)
  await inspector
    .getByRole("textbox", { name: "Subtitle", exact: true })
    .fill("Notes on ts0")
  assert.match(await readSource(), /subtitle="Notes on ts0"/)
  assert.equal(
    await guest.getByText("Notes on ts0", { exact: true }).count(),
    1
  )
  await verifyBrandFont(page)
  await inspector.getByRole("button", { name: "Reset", exact: true }).click()
  assert.equal(await readSource(), originalPage)
  assert.equal(await primary.count(), 1)
  assert.equal(await status.innerText(), "0 LLM calls")
  await moduleFile.click()
  assert.equal(await readSource(), originalModule)
  await pageFile.click()
}

async function verifyUiSdk(page) {
  await page.setViewportSize({ width: 1280, height: 900 })
  const response = await page.goto("https://ts0.test/ui-sdk/")
  assert.equal(response?.status(), 200)
  assert.match(
    response.headers()["content-security-policy"],
    /style-src 'self'/
  )
  assert.equal(
    await page.getByRole("heading", { level: 1 }).textContent(),
    "UI SDK with ts0."
  )
  assert.equal(
    await page.locator('link[rel="canonical"]').getAttribute("href"),
    "https://ts0.dev/ui-sdk/"
  )
  const sitemap = await readFile(new URL("sitemap.xml", root), "utf8")
  assert(sitemap.includes("<loc>https://ts0.dev/ui-sdk/</loc>"))

  const diagram = page.getByRole("img", {
    name: /^UI SDK boundary plan/,
  })
  assert(await diagram.isVisible())
  for (const label of [
    "ts0 guest",
    "@ts0/ui-sdk gate",
    "Host UI SDK",
    "Raw DOM & Globals",
    "Active tags & CSS",
  ]) {
    assert(await diagram.getByText(label, { exact: true }).isVisible(), label)
  }

  for (const name of [
    "Learn more: allowlists, shadcn/ui styling & CI parity",
    "Learn more: 0 VM calls on focus, staged rollback & behaviors",
    "Host code",
    "Testing under __UI_SDK_STRICT__",
    "Automated CI parity",
  ]) {
    const summary = page.locator("summary").filter({ hasText: name })
    const details = summary.locator("..")
    assert.equal(await details.getAttribute("open"), null, name)
    await summary.click()
    assert.equal(await details.getAttribute("open"), "", name)
    await verifyBrandFont(page)
    await summary.click()
    assert.equal(await details.getAttribute("open"), null, name)
  }

  const preview = page.locator("[data-ui-sdk-preview]")
  const tabs = page.getByRole("tablist", { name: "Live examples" })
  const verifyTabLabels = async () => {
    const clipped = await tabs.getByRole("tab").evaluateAll((buttons) =>
      buttons.flatMap((button) => {
        const bounds = button.getBoundingClientRect()
        return Array.from(button.children)
          .filter((label) => {
            const text = label.getBoundingClientRect()
            return text.top < bounds.top || text.bottom > bounds.bottom
          })
          .map((label) => label.textContent)
      })
    )
    assert.deepEqual(clipped, [], "Live example labels overflow their tabs")
  }
  await verifyTabLabels()
  const metric = (label) =>
    page
      .locator("dl[aria-label='Runtime metrics'] dt", { hasText: label })
      .locator("../dd")
  const reset = page
    .getByRole("tabpanel", { name: /Priority Queue/ })
    .getByRole("button", { name: "Reset", exact: true })
  const agentResult = page.locator("output[aria-label='Agent action result']")
  const act = async (label, ok) => {
    await page.getByRole("button", { name: label, exact: true }).click()
    await agentResult.getByText(`ok: ${ok}`, { exact: true }).waitFor()
  }
  const choose = async (name, id) => {
    const tab = tabs.getByRole("tab", { name })
    assert.equal(await tab.getAttribute("aria-selected"), "true")
    await page.locator(`[data-ui-sdk-preview="${id}"]`).waitFor()
    assert.equal(await preview.count(), 1)
    assert.equal(
      await preview.getByRole("button", { name: "Reset" }).count(),
      0
    )
  }

  await choose(/Star Rating/, "rating")
  const star = (name) => preview.getByRole("radio", { name, exact: true })
  const firstStar = star("1 star")
  await firstStar.waitFor()
  assert.equal(await firstStar.getAttribute("type"), "button")
  assert.equal(
    await preview
      .getByRole("radiogroup")
      .evaluate((root) => root.style.getPropertyValue("--star-size")),
    "20px"
  )
  await star("3 stars").click()
  assert.equal(await star("3 stars").getAttribute("aria-checked"), "true")
  assert.equal(await metric("Rating").textContent(), "3 stars")
  await preview.getByRole("tab", { name: "Notes" }).click()
  await preview.getByRole("tabpanel", { name: "Notes" }).waitFor()
  await preview.getByRole("tab", { name: "Review" }).click()
  assert.equal(await star("3 stars").getAttribute("aria-checked"), "true")
  await preview.getByRole("button", { name: "Save review" }).click()
  await preview
    .getByRole("button", { name: "Review saved", disabled: true })
    .waitFor()
  await act("rate(4)", true)
  assert.equal(await star("4 stars").getAttribute("aria-checked"), "true")
  await act("rate(6)", false)
  assert.equal(await star("4 stars").getAttribute("aria-checked"), "true")

  const inspector = page.getByText("Inspect snapshot", { exact: true })
  await inspector.click()
  const snapshot = page.locator('pre[aria-label="Agent snapshot"]')
  await snapshot.getByText(/"value": 4/).waitFor()
  const [rating] = JSON.parse(await snapshot.textContent())
  assert.equal(rating.label, "Rating")
  assert.deepEqual(rating.actions, ["rate"])
  await inspector.click()

  await tabs.getByRole("tab", { name: /Star Rating/ }).press("ArrowRight")
  await choose(/Seat Picker/, "seats")
  const seat = (name) => preview.getByRole("gridcell", { name, exact: true })
  await seat("A1").focus()
  assert.equal(await seat("A2").getAttribute("aria-disabled"), "true")
  await seat("A1").press("ArrowRight")
  await seat("A3").and(page.locator(":focus")).waitFor()
  await seat("A3").press("ArrowLeft")
  await seat("A1").and(page.locator(":focus")).waitFor()
  await metric("Host focus moves").getByText("2", { exact: true }).waitFor()
  const warmCalls = await metric("Guest VM calls").textContent()
  assert(Number(warmCalls) > 0)

  await seat("A1").press("ArrowRight")
  await seat("A3").and(page.locator(":focus")).waitFor()
  await seat("A3").press("ArrowLeft")
  await seat("A1").and(page.locator(":focus")).waitFor()
  await metric("Host focus moves").getByText("4", { exact: true }).waitFor()
  assert.equal(await metric("Guest VM calls").textContent(), warmCalls)

  await seat("A1").press("Space")
  assert.equal(await seat("A1").getAttribute("aria-selected"), "true")
  await act('toggle("B1")', true)
  assert.equal(await seat("B1").getAttribute("aria-selected"), "true")
  await seat("B2").click()
  assert.equal(await seat("B2").getAttribute("aria-selected"), "false")
  await act('toggle("A2")', false)
  assert.deepEqual(
    await preview.locator('[aria-selected="true"]').allTextContents(),
    ["A1", "B1"]
  )

  await tabs.getByRole("tab", { name: /Priority Queue/ }).click()
  await choose(/Priority Queue/, "priorities")
  const priority = (name) => preview.getByRole("option", { name, exact: true })
  const order = () => preview.getByRole("option").allTextContents()
  const pickedUp = (name) => priority(name).getAttribute("aria-selected")
  await priority("P0").press("Space")
  assert.equal(await pickedUp("P0"), "false")
  await priority("P0").press("ArrowDown")
  await priority("P1").and(page.locator(":focus")).waitFor()
  await priority("P1").press("Space")
  assert.equal(await pickedUp("P1"), "true")
  await priority("P1").press("ArrowDown")
  await priority("P1").press("Escape")
  assert.equal(await pickedUp("P1"), "false")
  assert.deepEqual(await order(), ["P0", "P1", "P2"])
  await priority("P1").press("Space")
  await priority("P1").press("ArrowDown")
  await priority("P1").press("Space")
  assert.deepEqual(await order(), ["P0", "P2", "P1"])

  await reset.click()
  const queue = preview.getByRole("listbox", { name: "Priority" })
  const dragPreview = page.locator("[data-drag-preview]")
  const position = (el) =>
    el.getBoundingClientRect().top -
    el.closest('[role="listbox"]').getBoundingClientRect().top
  for (const [offset, expected] of [
    [2, ["P0", "P2", "P1"]],
    [-2, ["P0", "P1", "P2"]],
  ]) {
    const moving = priority("P1")
    await queue.scrollIntoViewIfNeeded()
    const from = await moving.boundingBox()
    const neighbor = priority("P2")
    const target = await neighbor.boundingBox()
    assert(from && target)
    const destination = await neighbor.evaluate(position)
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(
      target.x + target.width / 2,
      target.y + target.height / 2 + offset,
      { steps: 10 }
    )
    await dragPreview.waitFor()
    await page.waitForFunction(
      ({ row, destination }) => {
        const list = row.closest('[role="listbox"]')
        return (
          row.getBoundingClientRect().top - list.getBoundingClientRect().top ===
          destination
        )
      },
      { row: await moving.elementHandle(), destination }
    )
    await page.mouse.up()
    await dragPreview.waitFor({ state: "detached" })
    assert.deepEqual(await order(), expected)
    assert.equal(
      await moving.evaluate(position),
      destination,
      `Drop position at ${offset}`
    )
  }

  await reset.click()
  await act('move("P1", 2)', true)
  assert.deepEqual(await order(), ["P0", "P2", "P1"])
  await act('move("P0", 1)', false)
  assert.deepEqual(await order(), ["P0", "P2", "P1"])
  await verifyBrandFont(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await verifyTabLabels()
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    ),
    "/ui-sdk/ overflows at 375 px"
  )
  await verifyBrandFont(page)
}

async function verifyReleaseConfigurator(page) {
  const release = page.getByRole("article", { name: /Release configurator/ })
  const review = release.getByRole("tab", { name: "Review" })
  const configure = release.getByRole("tab", { name: "Configure" })
  const approval = release.getByRole("switch", { name: "Approval signed" })
  const environment = release.getByRole("combobox", {
    name: "Target environment",
  })
  const slider = release.getByRole("slider", { name: "Canary rollout" })
  const metric = (demo, label) =>
    demo
      .locator("dl > div")
      .filter({
        has: page.getByText(label, { exact: true }),
      })
      .locator("dd")

  await review.click()
  assert.equal(await configure.getAttribute("aria-selected"), "true")
  await metric(release, "Refused transitions")
    .getByText("1", { exact: true })
    .waitFor()
  await environment.click()
  await release.getByRole("option", { name: "staging" }).click()
  assert.equal(await environment.innerText(), "staging")
  await release.getByRole("button", { name: "Undo", exact: true }).click()
  assert.equal(await environment.innerText(), "production")
  await slider.press("ArrowRight")
  assert.equal(await slider.inputValue(), "80")
  await approval.click()
  await review.click()
  await release.getByText("Deploy to production at 80% canary.").waitFor()
  await release.getByRole("button", { name: "Reset to defaults" }).click()
  assert.equal(await configure.getAttribute("aria-selected"), "true")
  assert.equal(await slider.inputValue(), "75")
  assert.equal(await approval.getAttribute("aria-checked"), "false")

  const bridge = page.locator("#create-agent")
  const mirror = bridge.getByRole("status", { name: "Live release state" })
  const waitForControl = (label, field, value) =>
    page.waitForFunction(
      ({ label, field, value }) =>
        JSON.parse(
          document.querySelector('[aria-label="Live agent.snapshot()"] code')
            .textContent
        ).some(
          (control) => control.label === label && control[field] === value
        ),
      { label, field, value }
    )
  await waitForControl("Approval signed", "checked", false)
  await approval.click()
  await mirror.getByText("Approval: on", { exact: true }).waitFor()
  await waitForControl("Approval signed", "checked", true)
  await approval.click()
  await bridge
    .getByRole("button", { name: "1. Try blocked transition" })
    .click()
  await bridge.getByText("Blocked by guest reducer", { exact: true }).waitFor()
  assert.equal(await configure.getAttribute("aria-selected"), "true")
  await bridge
    .getByRole("button", { name: "2. Approve & enter Review" })
    .click()
  await bridge.getByText("Accepted by guest reducer", { exact: true }).waitFor()
  await mirror.getByText("Tab: Review", { exact: true }).waitFor()
  assert.equal(await review.getAttribute("aria-selected"), "true")
  await waitForControl("Release configurator", "value", "review")
  await bridge
    .getByRole("button", { name: "1. Try blocked transition" })
    .click()
  await bridge.getByText("No state change", { exact: true }).waitFor()
  await bridge.getByRole("button", { name: "3. Reset via Undo" }).click()
  await mirror.getByText("Tab: Configure", { exact: true }).waitFor()
  assert.equal(await configure.getAttribute("aria-selected"), "true")
  await waitForControl("Release configurator", "value", "configure")

  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 812 })
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      ),
      `/ui-sdk/ overflows at ${width} px`
    )
    await verifyBrandFont(page)
  }
}

async function verifyComparisons(page) {
  assert.equal(metricValue(1755.9276, "per-second"), "1,756/s")
  assert.equal(metricValue(0.6025, "ms"), "603 µs")
  assert.equal(metricValue(0.00785, "ms"), "7.85 µs")
  assert.equal(metricValue(58.5, "us"), "58.5 µs")
  assert.equal(metricValue(3.3057, "ms"), "3.31 ms")
  assert.equal(metricValue(9_999, "bytes"), "9,999 B")
  assert.equal(metricValue(10_000, "bytes"), "10 kB")
  assert.equal(metricValue(42_535, "bytes"), "42.5 kB")
  assert.equal(metricValue(4_172_444, "bytes"), "4.17 MB")
  assert.equal(metricValue(2027, "lines"), "2,027 lines")
  assert.equal(metricValue(1283, "count"), "1,283")

  const hub = "/compare/"
  await page.setViewportSize({ width: 375, height: 812 })
  const visit = async (path) => {
    const response = await page.goto(`https://ts0.test${path}`)
    assert(response?.ok(), path)
    assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1, path)
    assert((await page.getByRole("table").count()) > 0, path)
    assert.equal(
      await page.locator('link[rel="canonical"]').getAttribute("href"),
      `https://ts0.dev${path}`
    )
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      ),
      `${path} overflows at 375 px`
    )
    await verifyBrandFont(page)
  }

  await visit(hub)
  const paths = await page
    .getByRole("heading", { name: "Comparisons", exact: true })
    .locator("..")
    .getByRole("link")
    .evaluateAll((links) => links.map((link) => new URL(link.href).pathname))
  assert(paths.length > 0)
  const criteria = await page
    .getByRole("heading", { name: "Compare the trade-offs", exact: true })
    .locator("..")
    .getByRole("table")
    .all()
  assert(criteria.length > 0)
  for (const criterion of criteria) {
    const options = await criterion.getByRole("rowheader").allTextContents()
    assert.equal(options.length, paths.length + 1, "Every criterion lists all")
    assert.equal(options[0], "ts0", "Every criterion lists ts0 first")
  }
  const sitemap = await readFile(new URL("sitemap.xml", root), "utf8")
  for (const path of ["/", "/docs/", "/workbench/", "/story/", hub, ...paths]) {
    assert(sitemap.includes(`<loc>https://ts0.dev${path}</loc>`), path)
  }
  for (const path of paths) {
    await visit(path)
    const howTo = await page.locator("#how-to-use pre code").allTextContents()
    assert(howTo.length >= 2, `${path} is missing a how-to snippet`)
    for (const source of howTo) {
      for (const { fileName } of ts.preProcessFile(source, true, true)
        .importedFiles) {
        assert(
          /^@ts0\/[\w-]+(?:\/[\w.-]+)*$/.test(fileName) ||
            fileName === "react" ||
            fileName === "react-dom",
          `${path} how-to imports "${fileName}"`
        )
      }
    }
    const useCases = page
      .getByRole("heading", { name: "Use cases", exact: true })
      .locator("..")
    const ids = await useCases
      .locator("[data-use-case]")
      .evaluateAll((cards) => cards.map((card) => card.dataset.useCase))
    assert(
      ids.length >= 3 && ids.length <= 4,
      `${path} must pick 3 or 4 use cases`
    )
    assert.equal(new Set(ids).size, ids.length, `${path} repeats a use case`)
    const faq = JSON.parse(
      await page.locator('script[type="application/ld+json"]').textContent()
    )
    assert.equal(faq["@type"], "FAQPage")
    assert(faq.mainEntity.length > 0)
    for (const { name, acceptedAnswer } of faq.mainEntity) {
      assert(await page.getByText(name, { exact: true }).isVisible())
      assert(
        await page.getByText(acceptedAnswer.text, { exact: true }).isVisible()
      )
    }

    const slug = path.split("/")[2]
    const results = JSON.parse(
      await readFile(
        new URL(`../spikes/${slug}/results.json`, import.meta.url),
        "utf8"
      )
    )
    if (slug === "json-render") {
      const keyCharts = page.locator("main > header [data-key-stat-chart]")
      assert.equal(await keyCharts.count(), 2)
      const bundle = keyCharts.filter({
        hasText: "Browser bundle with React renderer, gzip",
      })
      const bundleSizes = results.metrics.find(({ id }) => id === "bundle-gzip")
      const [ts0, ...alternatives] = ts0First(bundleSizes.values)
      const ratios = alternatives.map(
        ({ value, label }) =>
          `${metricRatio(value, ts0.value)} smaller than ${label}`
      )
      for (const ratio of ratios) {
        assert(
          (await page.locator("main > header > p").textContent()).includes(
            ratio
          )
        )
        assert(
          (
            await page
              .locator('meta[name="description"]')
              .getAttribute("content")
          ).includes(ratio)
        )
      }
      assert.deepEqual(
        await bundle.locator("[data-metric-ratio]").allTextContents(),
        ratios.map((ratio) => ratio.replace("smaller than", "smaller vs"))
      )
      const instructions = keyCharts.filter({ hasText: "Instruction tokens" })
      const instructionRatios = await instructions
        .locator("[data-metric-ratio]")
        .allTextContents()
      assert.deepEqual(
        instructionRatios.map((text) => text.replace(/^[\d.]+× /, "")),
        ["fewer vs json-render", "fewer vs A2UI"]
      )
      assert.match(
        await page.locator("main > header > p").textContent(),
        /prompt instructions use [\d.]+× fewer tokens than either catalog’s/
      )
    }
    assert.equal(
      await page.locator("[data-metric-chart]").count(),
      results.metrics.length,
      `${path} must chart every measured metric`
    )
    const charts = page.locator("[data-metric-chart], [data-key-stat-chart]")
    for (const chart of await charts.all()) {
      const keyStat = await chart.getAttribute("data-key-stat-chart")
      const id = keyStat ?? (await chart.getAttribute("data-metric-chart"))
      const metric = results.metrics.find((metric) => metric.id === id)
      assert(metric, id)
      const primary = await chart.getAttribute("data-key-stat-label")
      const values = ts0First(metric.values).filter(
        ({ subject, label }) =>
          !keyStat || subject === "alternative" || label === primary
      )
      if (metric.unit === "bytes") {
        assert.deepEqual(
          await chart
            .getByRole("img")
            .evaluateAll((bars) =>
              bars.map((bar) => bar.getAttribute("aria-label"))
            ),
          values.map(
            ({ label, value }) => `${label}, ${value.toLocaleString("en-US")} B`
          )
        )
      }
      const labels = await chart
        .locator("[data-metric-value]")
        .allTextContents()
      assert.deepEqual(
        labels,
        values.map(({ value }) => metricValue(value, metric.unit))
      )
      assert.deepEqual(
        await chart.locator("small").allTextContents(),
        (keyStat ? [] : values)
          .filter(({ p95 }) => p95 !== undefined)
          .map(
            ({ p95, samples }) =>
              `p95 ${metricValue(p95, metric.unit)} · n = ${samples.toLocaleString("en-US")}`
          )
      )
      const widths = await chart
        .locator("svg rect")
        .evaluateAll((bars) => bars.map((bar) => bar.width.baseVal.value))
      assert.equal(widths.length, values.length)
      for (const [index, { value }] of values.entries()) {
        assert(value === 0 ? widths[index] === 0 : widths[index] >= 2, id)
      }
      for (const { label } of values) {
        assert(
          (await chart.getByText(label, { exact: true }).count()) > 0,
          label
        )
      }
    }
  }
}

async function verifyGuestEditing(page) {
  const editor = (scope) =>
    scope.getByRole("textbox", { name: /^Guest source/ })

  async function run(scope, update) {
    const textbox = editor(scope)
    const source = await textbox.inputValue()
    const next = update(source)
    assert.notEqual(source, next)
    await textbox.fill(next)
  }

  await page.goto("https://ts0.test/")
  const sort = page.locator("#sort")
  const code = editor(sort)
  const painted = sort.locator('[aria-label="Guest source"]')
  const readLayout = () =>
    code.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      const { color, backgroundColor, fontFamily, fontSize, lineHeight } =
        getComputedStyle(el)
      return {
        x: x + scrollX,
        y: y + scrollY,
        width,
        height,
        color,
        backgroundColor,
        fontFamily,
        fontSize,
        lineHeight,
      }
    })
  await code.scrollIntoViewIfNeeded()
  const layout = await readLayout()
  const initialSource = await code.inputValue()
  const keyword = painted.locator("code span").first()
  const keywordColor = await keyword.evaluate(
    (el) => getComputedStyle(el).color
  )
  await code.click()
  assert(await code.evaluate((el) => el === document.activeElement))
  assert.deepEqual(await readLayout(), layout)
  await code.fill(initialSource + "\n".repeat(12) + "// inline draft")
  assert.equal(
    await keyword.evaluate((el) => getComputedStyle(el).color),
    keywordColor
  )
  assert.deepEqual(await readLayout(), layout)
  await painted.getByText("// inline draft", { exact: true }).waitFor()
  await code.press("ControlOrMeta+End")
  await page.waitForFunction(() => {
    const input = document.querySelector("#sort textarea")
    const highlight = document.querySelector(
      '#sort [aria-label="Guest source"]'
    )
    return input.scrollTop > 0 && input.scrollTop === highlight.scrollTop
  })
  await code.press("Escape")
  assert.equal(await code.inputValue(), initialSource)
  const queue = sort.getByRole("table", { name: "Account queue" })
  await queue.getByRole("row").nth(1).getByText("Orbit Studio").waitFor()
  const initialQueue = await queue.getByRole("row").allTextContents()
  await code.fill("export const prioritize =")
  await sort.getByRole("alert").waitFor()
  const sortUnderline = sort.locator(
    '[data-source-line="1"] [data-guest-error]'
  )
  await sortUnderline.waitFor()
  assert.equal(
    await sortUnderline.evaluate(
      (el) => getComputedStyle(el).textDecorationStyle
    ),
    "wavy"
  )
  assert.equal(await code.inputValue(), "export const prioritize =")
  assert.deepEqual(await queue.getByRole("row").allTextContents(), initialQueue)
  assert.deepEqual(await readLayout(), layout)
  await code.fill("export const prioritize = (rows) => rows.slice(0, 1)")
  await sortUnderline.waitFor({ state: "detached" })
  await queue.getByText("Orbit Studio").waitFor({ state: "hidden" })
  assert.equal(await queue.getByRole("row").count(), 2)
  await code.fill("unused draft")
  await code.press("Escape")
  assert((await code.inputValue()).includes("rows.slice"))
  await code.fill(initialSource)
  await code.press("ControlOrMeta+Enter")
  await queue.getByText("Orbit Studio").waitFor()

  const report = page.locator("#view")
  await run(report, (source) =>
    source.replace("title={d.title}", "title={missingTitle}")
  )
  await report
    .locator("[data-guest-error]")
    .filter({ hasText: /^missingTitle$/ })
    .waitFor()
  await run(report, (source) =>
    source.replace("title={missingTitle}", 'title="Edited store report"')
  )
  await report.getByRole("heading", { name: "Edited store report" }).waitFor()

  const dashboard = page.locator("#react")
  await run(dashboard, (source) =>
    source.replace("points={d.trend}", "points={missingTrend}")
  )
  await dashboard
    .locator('[data-source-line="7"]')
    .locator("[data-guest-error]")
    .filter({ hasText: /^missingTrend$/ })
    .waitFor()
  await run(dashboard, (source) =>
    source
      .replace("points={missingTrend}", "points={d.trend}")
      .replace("count={d.orders}", "count={42}")
  )
  await dashboard
    .getByRole("group", { name: "Operations dashboard" })
    .getByText("42", { exact: true })
    .waitFor()

  const priorities = page.locator("#ui-sdk")
  await run(priorities, (source) => source.replace("P0 · pinned", "P0 · first"))
  await priorities.getByRole("option", { name: /P0 · first/ }).waitFor()

  const dom = page.locator("#dom")
  const nextFailure = dom.getByRole("button", { name: "Next failure" })
  const selectedTest = dom.locator('li[aria-current="true"]')
  await nextFailure.scrollIntoViewIfNeeded()
  await nextFailure.click()
  await selectedTest.getByText("Apply store credit").waitFor()
  await run(
    dom,
    () =>
      'export const nextFailure = () => ({ state: "Refund an order", effects: [] })'
  )
  await selectedTest.waitFor({ state: "detached" })
  await nextFailure.click()
  await selectedTest.getByText("Refund an order").waitFor()

  const quote = page.locator("#await")
  await quote.getByRole("textbox").scrollIntoViewIfNeeded()
  await quote.getByText("€12.40", { exact: true }).waitFor()
  await run(quote, (source) =>
    source
      .replace("import { getQuote }", "import { getQuote as getShipping }")
      .replace(
        "  const reply = await getQuote(order)",
        "\n\n  const reply = await getShipping(order)"
      )
  )
  const quoteLine = quote.locator('[data-source-line="6"][data-active-line]')
  await quoteLine
    .getByText("await getShipping(order)", { exact: false })
    .waitFor()
  assert(await quote.locator("[data-pending]").isVisible())
  await quoteLine.waitFor({ state: "detached" })
  await run(quote, () => "export async function quote(order) { return 999 }")
  await quote.getByText("€9.99").waitFor()

  const durable = page.locator("#durable")
  await run(durable, (source) =>
    source
      .replace(
        "  const vote = await approval(id)",
        "\n\n  const vote = await approval(id)\n  const finalVote = await approval(id)"
      )
      .replace("if (vote.approved)", "if (vote.approved && finalVote.approved)")
  )
  const approvalLine = durable.locator(
    '[data-source-line="8"][data-active-line]'
  )
  await approvalLine.getByText("await approval(id)", { exact: false }).waitFor()
  const reviewComment = durable.getByLabel("Review comment")
  await reviewComment.fill("First review")
  await durable.getByRole("button", { name: "Approve", exact: true }).click()
  await durable.locator('[data-source-line="9"][data-active-line]').waitFor()
  await durable.getByText("Awaiting approval", { exact: true }).waitFor()
  assert.equal(await reviewComment.inputValue(), "")
  await reviewComment.fill("Second review")
  await durable.getByRole("button", { name: "Reject", exact: true }).click()
  await durable.getByText("Release held", { exact: true }).waitFor()
  const journal = durable.getByRole("group", { name: "Execution journal" })
  const records = JSON.parse(await journal.locator("details pre").textContent())
  assert.deepEqual(
    records.slice(1).map((r) => (r[0] === "effect" ? r[2] : r[0])),
    ["request", "approval", "approval", "record", "hold", "done"]
  )
  await run(
    durable,
    () => 'export async function deploy(id) { return "Edited release" }'
  )
  await durable
    .locator('p[aria-live="polite"]')
    .filter({ hasText: "Edited release" })
    .waitFor()

  const hybrid = page.locator("#hybrid-edit")
  const preview = hybrid.getByRole("region", { name: "Guest output" })
  await run(hybrid, (source) => source.replace("Field notes", "Edited notes"))
  await preview.getByRole("article", { name: "Edited notes" }).waitFor()
  await hybrid.getByRole("tab", { name: /lib:section/ }).click()
  await run(hybrid, (source) =>
    source.replace("{title}</Heading>", "{missingHeading}</Heading>")
  )
  await hybrid
    .getByRole("tabpanel")
    .locator("[data-guest-error]")
    .filter({ hasText: /^missingHeading$/ })
    .waitFor()
  await run(hybrid, (source) =>
    source
      .replace("{missingHeading}</Heading>", "{title}</Heading>")
      .replace(">Pinned<", ">Featured<")
  )
  await preview.getByText("Featured", { exact: true }).waitFor()

  await page.goto("https://ts0.test/ui-sdk/")
  const tabs = page.getByRole("tablist", { name: "Live examples" })
  const ratingPreview = page.locator('[data-ui-sdk-preview="rating"]')
  const save = ratingPreview.getByRole("button", {
    name: "Save review",
    exact: true,
  })
  await save.waitFor()
  await editor(page.getByRole("tabpanel")).fill("export const View =")
  await page.getByRole("tabpanel").getByRole("alert").waitFor()
  const uiUnderline = page.getByRole("tabpanel").locator("[data-guest-error]")
  await uiUnderline.waitFor()
  assert(await save.isVisible())
  await editor(page.getByRole("tabpanel")).press("Escape")
  await uiUnderline.waitFor({ state: "detached" })
  for (const [tab, file, from, to] of [
    [/Star Rating/, "rating", "Save review", "Submit review"],
    [/2D Seat Picker/, "seats", '"Seats"', '"Guest seats"'],
    [/Priority Queue/, "priorities", '"Priority"', '"Guest priorities"'],
  ]) {
    await tabs.getByRole("tab", { name: tab }).click()
    await run(page.getByRole("tabpanel"), (source) => source.replace(from, to))
    const output = page.locator(`[data-ui-sdk-preview="${file}"]`)
    const edited = to.startsWith('"')
      ? output.getByLabel(to.slice(1, -1), { exact: true })
      : output.getByRole("button", { name: to, exact: true })
    await edited.waitFor()
  }
  await tabs.getByRole("tab", { name: /Star Rating/ }).click()
  await page
    .getByRole("button", { name: "Submit review", exact: true })
    .waitFor()
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ reducedMotion: "no-preference" })
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text())
    }
  })
  await page.route("https://ts0.test/**", serveAsset)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined })
  })
  const start = Date.now()
  await page.clock.install({ time: start })
  await page.clock.pauseAt(start + 1_000)
  await page.goto("https://ts0.test/")
  assert.equal(
    await page
      .getByRole("link", { name: "Read the docs", exact: true })
      .count(),
    0
  )
  await verifyBrandFont(page)
  const metrics = page.getByRole("region", { name: "Runtime measurements" })
  const cards = metrics.getByRole("listitem")
  assert.equal(await cards.count(), 3)
  const animatedNumbers = cards.locator("p:first-child span[aria-hidden=true]")
  await animatedNumbers.nth(2).waitFor()
  assert.deepEqual(await animatedNumbers.allTextContents(), [
    "0.0 KB",
    "0.0 ms",
    "7",
  ])
  const metricSnapshot = await metrics.ariaSnapshot()
  assert.match(metricSnapshot, /\d+\.\d KB\s+gzipped/)
  assert.match(metricSnapshot, /0\.6 ms\s+median/)
  assert.match(metricSnapshot, /0\s+dependencies/)
  assert.doesNotMatch(metricSnapshot, /0\.0 KB|0\.0 ms|7\s+dependencies/)
  await page.clock.runFor(300)
  const [size, time, dependencies] = await animatedNumbers.allTextContents()
  assert(parseFloat(size) > 0)
  assert(parseFloat(time) > 0 && parseFloat(time) < 0.6)
  assert(Number(dependencies) < 7 && Number(dependencies) > 0)
  assert.equal(await metrics.ariaSnapshot(), metricSnapshot)
  await page.clock.runFor(600)
  await animatedNumbers.first().waitFor({ state: "detached" })
  assert.equal(await metrics.ariaSnapshot(), metricSnapshot)
  await page.clock.resume()
  const benchmarkTrigger = metrics.getByRole("button", {
    name: "About the compile and run benchmark",
  })
  const benchmarkPopover = metrics.getByRole("dialog", {
    name: "Compile and run benchmark",
  })
  const benchmarkLink = benchmarkPopover.getByRole("link", {
    name: "See results and methodology",
  })
  await benchmarkTrigger.press("Enter")
  await benchmarkLink.waitFor()
  assert.equal(
    await benchmarkLink.getAttribute("href"),
    "/docs/#compile-run-benchmark"
  )
  assert(
    await benchmarkLink.evaluate((link) => link === document.activeElement)
  )
  await page.keyboard.press("Escape")
  await benchmarkPopover.waitFor({ state: "hidden" })
  assert(
    await benchmarkTrigger.evaluate(
      (button) => button === document.activeElement
    )
  )
  await benchmarkTrigger.hover()
  await benchmarkLink.hover()
  assert(await benchmarkLink.isVisible())

  const touch = await browser.newPage({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  })
  await touch.route("https://ts0.test/**", serveAsset)
  await touch.goto("https://ts0.test/")
  await touch
    .getByRole("button", { name: "About the compile and run benchmark" })
    .tap()
  await touch.getByRole("link", { name: "See results and methodology" }).tap()
  await touch.waitForURL("https://ts0.test/docs/#compile-run-benchmark")
  const benchmark = touch.getByRole("region", {
    name: "Compile and run benchmark",
  })
  await benchmark.getByRole("rowheader", { name: "100,000" }).waitFor()
  await touch.close()

  const claims = page.getByRole("list", { name: "Runtime highlights" })
  assert.equal(await claims.getByRole("listitem").count(), 6)
  assert.doesNotMatch(await claims.innerText(), /\./)
  const escapes = claims.getByRole("link", {
    name: "Why it’s safe: Zero escapes",
  })
  const leakage = claims.getByRole("link", {
    name: "Why it’s safe: Zero leakage",
  })
  for (const note of [escapes, leakage]) {
    assert.equal(await note.innerText(), "*")
    assert.equal(await note.getAttribute("href"), "#safety")
  }
  const tip = page.getByRole("tooltip")
  await escapes.hover()
  await tip.getByText("Zero escapes found so far").waitFor()
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  await leakage.focus()
  await tip
    .getByText("No host objects leaked in testing", { exact: true })
    .waitFor()
  await page.keyboard.press("Escape")
  await leakage.press("Enter")
  assert.equal(new URL(page.url()).hash, "#safety")
  await page.getByRole("heading", { name: "Why it’s safe" }).waitFor()
  const index = page.getByRole("navigation", { name: "Example index" })
  const visit = (id) => index.locator(`a[href="#${id}"]`).click()
  const timings = (id) =>
    page.locator(`#${id} dl[aria-label="Operation timings"]`)
  const restart = (id) =>
    page
      .locator(`#${id}`)
      .getByRole("button", { name: "Restart example", exact: true })
      .click()
  assert.equal(await page.locator("#backend > article").count(), 3)
  assert.equal(await page.locator("#frontend > article").count(), 5)
  const [frontendBox, backendBox] = await Promise.all([
    page.locator("#frontend").boundingBox(),
    page.locator("#backend").boundingBox(),
  ])
  assert(
    frontendBox &&
      backendBox &&
      backendBox.y >= frontendBox.y + frontendBox.height - 1,
    "Frontend and Backend example sections should stack in one column"
  )
  const pageBg = await page
    .locator("body")
    .evaluate((el) => getComputedStyle(el).backgroundColor)
  for (const id of ["frontend", "backend"]) {
    const style = await page.locator(`#${id} > h3`).evaluate((el) => {
      const computed = getComputedStyle(el)
      return {
        position: computed.position,
        top: computed.top,
        backgroundColor: computed.backgroundColor,
      }
    })
    assert.deepEqual(style, {
      position: "sticky",
      top: "0px",
      backgroundColor: pageBg,
    })
  }
  const [sortCodeBox, sortTableBox] = await Promise.all([
    page.locator('#sort [aria-label="Guest source"]').boundingBox(),
    page.getByRole("table", { name: "Account queue" }).boundingBox(),
  ])
  assert(
    sortCodeBox && sortTableBox && sortCodeBox.x < sortTableBox.x,
    "Stage examples should keep guest source on the left"
  )
  const accountRows = page
    .getByRole("table", { name: "Account queue" })
    .locator("tbody tr")
  const diagram = page.locator("main figure").first()
  assert.equal(await diagram.getByRole("button").count(), 0)
  assert.equal(
    await diagram.locator("svg g[stroke-dasharray] > line").count(),
    12
  )
  const logos = page.locator('use[href="/favicon.svg#ts0-mark"]')
  assert.equal(await logos.count(), 4)
  assert(
    (
      await logos.evaluateAll((marks) =>
        marks.map((mark) => mark.getBBox().width)
      )
    ).every((width) => width > 0)
  )
  const trace = page.getByRole("img", { name: "Components of a runtime call" })
  const graph = await trace.elementHandle()
  assert.equal(await trace.count(), 1)
  assert.equal(
    await graph.evaluate((svg) => svg.getAnimations({ subtree: true }).length),
    0
  )
  const stages = page.getByRole("group", { name: "Runtime stage" })
  const compile = stages.getByRole("radio", { name: "Compile" })
  assert(await compile.isChecked())
  await trace.hover()
  await page.locator("#runtime [data-flow-ready]").waitFor()
  const openingPackets = await graph.evaluate((svg) =>
    svg.getAnimations({ subtree: true }).map((animation) => animation.playState)
  )
  assert.equal(openingPackets.length, 2)
  assert(openingPackets.every((state) => state !== "paused"))
  await compile.focus()
  for (const [label, heading] of [
    ["Call", "Run a named export"],
    ["Await", "Wait for a host reply"],
    ["Replay", "Resume a suspended run"],
  ]) {
    await page.keyboard.press("ArrowRight")
    assert(await stages.getByRole("radio", { name: label }).isChecked())
    await page.getByRole("heading", { name: heading }).waitFor()
    assert(await graph.evaluate((svg) => svg.isConnected))
  }
  assert.equal(
    await page
      .getByRole("link", { name: "Inspect the journal" })
      .getAttribute("href"),
    "#durable"
  )

  assert(
    await page
      .locator("#runtime-panel-replay pre code span")
      .first()
      .isVisible()
  )
  await page.locator("#runtime [data-flow-ready]").waitFor()
  const iterations = await trace
    .locator("[data-runtime-packet]")
    .evaluateAll((packets) =>
      packets
        .filter(
          (packet) => getComputedStyle(packet.parentElement).display !== "none"
        )
        .map((packet) => getComputedStyle(packet).animationIterationCount)
    )
  assert.deepEqual(iterations, ["2", "2"])

  await visit("sort")
  await accountRows.first().filter({ hasText: "Orbit Studio" }).waitFor()
  const sortCode = page.locator('#sort [aria-label="Guest source"] code')
  const sortSource = await sortCode.allTextContents()
  await restart("sort")
  await accountRows.first().filter({ hasText: "Relay Systems" }).waitFor()
  const original = await accountRows.allTextContents()
  const typingPrompt = page
    .locator('#sort p > span[aria-hidden="true"]')
    .first()
  await page.waitForFunction(
    (el) => {
      const prefix =
        el.firstChild?.nodeType === Node.TEXT_NODE
          ? el.firstChild.textContent
          : ""
      return prefix.length > 0 && prefix.length < el.textContent.length
    },
    await typingPrompt.elementHandle()
  )
  assert.deepEqual(await sortCode.allTextContents(), sortSource)
  await accountRows.first().filter({ hasText: "Orbit Studio" }).waitFor()
  const sorted = await accountRows.allTextContents()
  assert.match(sorted[0], /Orbit Studio/)
  assert.deepEqual(sorted.toSorted(), original.toSorted())

  await visit("hybrid-edit")
  await verifyHybridEdit(page)

  await page.emulateMedia({ reducedMotion: "reduce" })
  await visit("await")
  await restart("await")
  await page.getByText("Requesting quote", { exact: true }).waitFor()
  // While the host answers, the guest is paused on its await line.
  assert.match(
    await page.locator("#await [data-active-line]").innerText(),
    /await getQuote\(order\)/
  )
  assert(await page.locator("#await [data-pending]").isVisible())
  const guestState = page.locator("#await [data-guest-state]")
  assert.equal(await guestState.innerText(), "Paused at await")
  await page.getByText("€12.40", { exact: true }).waitFor()
  assert.equal(await page.locator("#await [data-pending]").count(), 0)
  assert.equal(await guestState.innerText(), "Returned")

  await page.getByLabel("Parcel weight").selectOption("8")
  await restart("await")
  await page.getByText("€24.80", { exact: true }).waitFor()

  await visit("durable")
  const guestCode = page.locator('#durable [aria-label="Guest source"] code')
  const completeCode = await guestCode.allTextContents()
  for (const [decision, result] of [
    ["Reject", "Release held"],
    ["Approve", "Release published"],
  ]) {
    if (decision === "Approve") {
      await restart("durable")
    }
    await page.getByText("Awaiting approval", { exact: true }).waitFor()
    assert.deepEqual(await guestCode.allTextContents(), completeCode)
    assert.match(
      await page.locator("#durable [data-active-line]").textContent(),
      /await approval/
    )
    const journal = page.getByRole("group", { name: "Execution journal" })
    assert.equal(await journal.getByRole("listitem").count(), 2)
    await page.getByLabel("Review comment").fill("Test decision")
    await page.getByRole("button", { name: decision, exact: true }).click()
    await page.getByText(result, { exact: true }).waitFor()
    const records = JSON.parse(
      await journal.locator("details pre").textContent()
    ).slice(1)
    assert.deepEqual(
      records.map((r) => (r[0] === "effect" ? r[2] : r[0])),
      [
        "request",
        "approval",
        "record",
        decision === "Approve" ? "publish" : "hold",
        "done",
      ]
    )
    const receipt = page
      .getByText("Incoming approval payload")
      .locator("..")
      .locator("pre")
    assert.deepEqual(JSON.parse(await receipt.textContent()), {
      approved: decision === "Approve",
      comment: "Test decision",
    })
  }

  await page.emulateMedia({ reducedMotion: "no-preference" })
  await visit("react")
  const dashboard = page.getByRole("group", { name: "Operations dashboard" })
  const slots = dashboard.locator("[data-dashboard-slot]")
  const loadingSlots = slots.and(page.locator('[aria-busy="true"]'))
  const orderCount = dashboard.getByText("1,284", { exact: true })
  const region = dashboard.getByText("EU West", { exact: true })
  assert.equal(await slots.count(), 4)
  await region.waitFor()
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000)
  await restart("react")
  await loadingSlots.last().waitFor()
  assert.equal(await loadingSlots.count(), 4)
  const pendingHeight = (await dashboard.boundingBox()).height
  await page.clock.runFor(2000)
  await orderCount.waitFor()
  assert.equal(await slots.first().getAttribute("aria-busy"), null)
  assert.equal(await slots.last().getAttribute("aria-busy"), "true")
  await restart("react")
  await orderCount.waitFor({ state: "detached" })
  // Give the old stream time to emit its next widget while the replay types its prompt.
  await page.clock.runFor(1000)
  assert.equal(
    await loadingSlots.count(),
    4,
    "A cancelled stream updated a slot"
  )
  await page.clock.resume()
  await region.waitFor()
  assert.equal(await loadingSlots.count(), 0)
  assert(await orderCount.isVisible())
  assert(
    await dashboard
      .getByRole("img", { name: "Order volume over twelve intervals" })
      .isVisible()
  )
  assert(await dashboard.getByText("76%", { exact: true }).isVisible())
  assert.equal((await dashboard.boundingBox()).height, pendingHeight)

  await visit("view")
  const view = page.locator("#view")
  const preview = view.getByRole("group", { name: "Live preview" })
  const pending = preview.locator("[data-pending]")
  const restock = preview.getByText("Restock Insulated bottle: 9 left")
  assert.equal(
    await view
      .getByRole("button", { name: "200 tokens per second" })
      .getAttribute("aria-pressed"),
    "true"
  )
  await restart("view")
  await pending.first().waitFor()
  // Restarting mid-stream aborts the old stream and clears the preview.
  await restart("view")
  await preview.getByText("The first frame appears").waitFor()
  const previewHeight = (await preview.boundingBox()).height
  const exampleHeight = (await view.boundingBox()).height
  await pending.first().waitFor()
  assert.equal((await preview.boundingBox()).height, previewHeight)
  assert.equal((await view.boundingBox()).height, exampleHeight)
  assert.equal(await restock.count(), 0)
  await view.getByText("Report complete").waitFor()
  await restock.waitFor()
  assert.equal((await preview.boundingBox()).height, previewHeight)
  assert.equal((await view.boundingBox()).height, exampleHeight)
  assert.equal(await pending.count(), 0)
  const streamProgress = view.locator('dl[aria-label="Stream progress"]')
  assert.match(await streamProgress.innerText(), /\b(\d+) \/ \1\b/)
  assert.match(await streamProgress.innerText(), /\b5 \+ final\b/)
  assert.deepEqual(await timings("view").locator("dt").allTextContents(), [
    "Frame 1",
    "Frame 2",
    "Frame 3",
    "Frame 4",
    "Frame 5",
    "Final view",
  ])

  const desktopViewport = page.viewportSize()
  await page.setViewportSize({ width: 320, height: desktopViewport.height })
  const mobileHeight = (await view.boundingBox()).height
  await restart("view")
  await preview.getByText("The first frame appears").waitFor()
  assert.equal((await view.boundingBox()).height, mobileHeight)
  await pending.first().waitFor()
  assert.equal((await view.boundingBox()).height, mobileHeight)
  await restock.waitFor()
  assert.equal((await view.boundingBox()).height, mobileHeight)
  await page.setViewportSize(desktopViewport)

  await page.emulateMedia({ reducedMotion: "reduce" })
  await visit("ui-sdk")
  const queueDemo = page.locator("#ui-sdk")
  const queue = queueDemo.getByRole("listbox", { name: "Priority queue" })
  const urgent = queue.getByRole("option", { name: /Restore checkout/ })
  const tests = queue.getByRole("option", { name: /Stabilize browser/ })
  const docs = queue.getByRole("option", { name: /Publish release/ })
  const order = () =>
    queue
      .getByRole("option")
      .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-value")))
  const initialOrder = ["urgent", "tests", "docs"]
  await urgent.focus()
  await page.keyboard.press("ArrowDown")
  assert(await tests.evaluate((element) => element === document.activeElement))
  await page.keyboard.press("Space")
  assert.equal(await tests.getAttribute("aria-selected"), "true")
  await page.keyboard.press("ArrowDown")
  await queue
    .getByRole("option")
    .nth(2)
    .filter({ hasText: "Stabilize browser" })
    .waitFor()
  await page.keyboard.press("Escape")
  await queue
    .getByRole("option")
    .nth(1)
    .filter({ hasText: "Stabilize browser" })
    .waitFor()
  assert.match(
    await queueDemo.getByRole("status").last().innerText(),
    /0 guest calls/
  )
  await urgent.press("Space")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Space")
  await queueDemo
    .getByText("Guest reducer kept P0 pinned at slot 1.", { exact: true })
    .waitFor()
  assert.deepEqual(await order(), initialOrder)

  await tests.press("Space")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Space")
  await queueDemo
    .getByText("Order updated · Undo available.", { exact: true })
    .waitFor()
  assert.deepEqual(await order(), ["urgent", "docs", "tests"])
  const undoQueue = queueDemo.getByRole("button", { name: "Undo", exact: true })
  await undoQueue.click()
  await queueDemo
    .getByText("Restored previous order.", { exact: true })
    .waitFor()
  assert.deepEqual(await order(), initialOrder)

  await docs.scrollIntoViewIfNeeded()
  const listBounds = await queue.boundingBox()
  const from = await docs.boundingBox()
  const to = await tests.boundingBox()
  assert(listBounds && from && to)
  await page.mouse.move(from.x + 12, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + 12, to.y + 3, { steps: 8 })
  await page.locator("[data-drag-preview]").waitFor()
  const midRects = await queue.getByRole("option").evaluateAll((rows) =>
    rows.map((row) => {
      const rect = row.getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom }
    })
  )
  for (const rect of midRects) {
    assert(
      rect.top >= listBounds.y - 2 &&
        rect.bottom <= listBounds.y + listBounds.height + 2,
      "Dragged row jumped outside the priority queue bounds"
    )
  }
  await page.mouse.up()
  assert.equal(await page.locator("[data-drag-preview]").count(), 0)
  await queueDemo
    .getByText("Order updated · Undo available.", { exact: true })
    .waitFor()
  assert.deepEqual(await order(), ["urgent", "docs", "tests"])
  await restart("ui-sdk")
  await urgent.waitFor()
  assert.deepEqual(await order(), initialOrder)
  assert.equal(
    await queueDemo
      .getByRole("link", { name: "Read the UI SDK deep dive" })
      .getAttribute("href"),
    "/ui-sdk/"
  )

  await visit("dom")
  const results = page.getByRole("list", { name: "Test results" })
  const nextFailure = page.getByRole("button", { name: "Next failure" })
  const offset = () => results.evaluate((list) => list.scrollTop)
  assert.equal(await offset(), 0)
  const offsets = []
  for (const name of [
    "Apply store credit",
    "Refund an order",
    "Apply store credit",
  ]) {
    await nextFailure.click()
    const current = results
      .locator('[aria-current="true"]')
      .filter({ hasText: name })
    await current.waitFor()
    assert(
      await current.evaluate((row) => {
        const item = row.getBoundingClientRect()
        const list = row.parentElement.getBoundingClientRect()
        return item.top >= list.top - 1 && item.bottom <= list.bottom + 1
      })
    )
    offsets.push(await offset())
  }
  assert(offsets[0] > 0 && offsets[1] > offsets[0] && offsets[2] < offsets[1])
  await restart("dom")
  await results.locator("[aria-current]").waitFor({ state: "detached" })
  assert.equal(await offset(), 0)
  assert.equal(await timings("dom").getByText("Last guest call").count(), 0)
  await nextFailure.click()
  await results
    .locator('[aria-current="true"]')
    .getByText("Apply store credit")
    .waitFor()
  for (const [id, labels] of [
    ["sort", ["Compile", "Call"]],
    ["await", ["Compile", "Call"]],
    ["durable", ["Compile", "Create run", "First activation", "Resume"]],
    [
      "react",
      ["Orders today", "Order volume", "Capacity used", "Serving region"],
    ],
    ["ui-sdk", ["Compile"]],
    ["dom", ["Compile", "Last guest call"]],
  ]) {
    assert.deepEqual(await timings(id).locator("dt").allTextContents(), labels)
  }
  for (const time of await page
    .locator('dl[aria-label="Operation timings"] dd')
    .allInnerTexts()) {
    assert.match(time, /^(< 0\.1|\d+(\.\d)?) ms$/)
  }
  await page.getByRole("button", { name: "Copy pnpm add @ts0/core" }).click()
  assert.equal(
    await page.evaluate(() => getSelection()?.toString()),
    "pnpm add @ts0/core"
  )

  const packageRows = page.locator("#packages a[data-package-for]")
  const highlightedTile = page.locator("#packages svg [data-highlighted]")
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme })
    for (const row of await packageRows.all()) {
      const id = await row.getAttribute("data-package-for")
      const roof = page.locator(`#${id} > polygon:last-of-type`)
      const fill = () => roof.evaluate((el) => getComputedStyle(el).fill)
      const inactive = await fill()
      await row.hover()
      assert.equal(await highlightedTile.getAttribute("id"), id)
      assert.notEqual(
        await fill(),
        inactive,
        `Highlight fill in ${colorScheme}`
      )
      await page.locator("#packages h2").hover()
      assert.equal(await highlightedTile.count(), 0)
      assert.equal(await fill(), inactive)
    }
  }
  await packageRows.nth(1).focus()
  await page.keyboard.press("Shift+Tab")
  assert.equal(
    await highlightedTile.getAttribute("id"),
    await packageRows.first().getAttribute("data-package-for")
  )
  await page.emulateMedia({ colorScheme: null })

  const systemDark = await browser.newPage({
    javaScriptEnabled: false,
    colorScheme: "dark",
  })
  await systemDark.route("https://ts0.test/**", serveAsset)
  await systemDark.goto("https://ts0.test/")
  assert.equal(
    await systemDark
      .getByRole("region", { name: "Runtime measurements" })
      .ariaSnapshot(),
    metricSnapshot
  )
  const packagePlan = systemDark.getByRole("img", {
    name: /package bundle sizes/,
  })
  for (const row of await systemDark.locator("#packages a").all()) {
    const name = (await row.locator("code").innerText()).replace("@ts0/", "")
    const size = await row.locator(":scope > span").innerText()
    const block = packagePlan.locator(":scope > g").filter({
      has: systemDark.getByText(name, { exact: true }),
    })
    const sizeLabel = block.locator("text").filter({ hasText: size })
    assert.ok(
      await sizeLabel.isVisible(),
      `Missing visible size on the ${name} block`
    )
    const fits = await block.evaluate((tile) => {
      const frame = tile.querySelector("rect")
      const bounds = frame.getBBox()
      const toFrame = frame.getCTM().inverse()
      return [...tile.querySelectorAll("text")].every((label) => {
        const box = label.getBBox()
        const matrix = toFrame.multiply(label.getCTM())
        return [box.x, box.x + box.width].every((x) =>
          [box.y, box.y + box.height].every((y) => {
            const point = new DOMPoint(x, y).matrixTransform(matrix)
            return (
              point.x > bounds.x &&
              point.x < bounds.x + bounds.width &&
              point.y > bounds.y &&
              point.y < bounds.y + bounds.height
            )
          })
        )
      })
    })
    assert.ok(fits, `Label overflows the ${name} block`)
  }
  assert.equal(
    await systemDark
      .locator("body")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(24, 26, 32)"
  )

  const firstKeyword = '[aria-label="Guest source"] code span'
  const firstPaintColor = await systemDark
    .locator(firstKeyword)
    .first()
    .evaluate((el) => getComputedStyle(el).color)
  const brandColor = await systemDark
    .getByRole("heading", { level: 1 })
    .getByText("TypeScript & TSX", { exact: true })
    .evaluate((el) => getComputedStyle(el).color)
  assert.equal(firstPaintColor, brandColor)
  await verifyLiveHostCode(systemDark)
  await systemDark.goto("https://ts0.test/docs/")
  const lastSnippet = "#react-controls pre code span"
  await verifyHostCode(systemDark.locator("#react-controls pre"))
  assert.equal(
    await systemDark.locator(lastSnippet).first().textContent(),
    "import"
  )
  assert.equal(
    await systemDark
      .locator(lastSnippet)
      .first()
      .evaluate((el) => getComputedStyle(el).color),
    "rgb(129, 161, 193)"
  )

  const savedDark = await browser.newPage({
    colorScheme: "light",
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "https://ts0.test",
          localStorage: [{ name: "ts0-theme", value: "dark" }],
        },
      ],
    },
  })
  await savedDark.route("https://ts0.test/**", serveAsset)
  await savedDark.route("**/_next/**/*.js", (route) => route.abort())
  await savedDark.goto("https://ts0.test/")
  assert.equal(
    await savedDark
      .locator("body")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(24, 26, 32)"
  )
  await verifyLiveHostCode(savedDark)
  await verifyLiveHostCode(page)
  await page.evaluate(() => document.fonts.ready)
  const header = page.getByRole("banner")
  for (const width of [420, 640, 768, 1024]) {
    await page.setViewportSize({ width: width - 1, height: 780 })
    const heightBefore = await header.evaluate((el) => el.offsetHeight)
    await page.setViewportSize({ width, height: 780 })
    const heightAfter = await header.evaluate((el) => el.offsetHeight)
    assert(heightAfter <= heightBefore, `Header grows at ${width} px`)
  }
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 780 })
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      ),
      `Homepage overflows at ${width} px`
    )
    await verifyBrandFont(page)
  }
  await page.getByRole("link", { name: "Browse the example apps." }).click()
  const apps = page.getByRole("region", { name: "Example apps" })
  assert.equal(
    await apps.getByRole("link", { name: /^ts0\.app/ }).getAttribute("href"),
    "https://ts0.app/"
  )
  await apps.getByRole("link", { name: /Story Studio/ }).click()
  assert.equal(new URL(page.url()).pathname, "/story/")
  await page
    .getByRole("heading", { name: "When the city can’t cool down" })
    .waitFor()
  await page.getByRole("switch", { name: "Harbor" }).click()
  await page.getByText("8 rows", { exact: true }).waitFor()
  await page.getByRole("button", { name: "Chat", exact: true }).click()
  await page
    .getByRole("textbox", { name: "Ask for a story edit", disabled: false })
    .waitFor()
  await page.goto("https://ts0.test/docs/")
  assert.equal(await page.locator(lastSnippet).first().textContent(), "import")
  await verifyHostCode(page.locator("#react-controls pre"))
  assert.equal(
    await page
      .locator(lastSnippet)
      .first()
      .evaluate((el) => getComputedStyle(el).color),
    "rgb(129, 161, 193)"
  )
  assert.equal(
    await page
      .getByRole("link", { name: "@ts0/ui-sdk", exact: true })
      .getAttribute("href"),
    "/ui-sdk/"
  )
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  )
  await verifyBrandFont(page)
  await verifyComparisons(page)
  await verifyUiSdk(page)
  await verifyReleaseConfigurator(page)
  const editorPage = await browser.newPage({ reducedMotion: "reduce" })
  editorPage.on("pageerror", (error) => errors.push(error.message))
  await editorPage.route("https://ts0.test/**", serveAsset)
  await verifyGuestEditing(editorPage)
  await editorPage.close()
  await page.goto("https://ts0.test/404.html")
  assert(
    await page.getByRole("heading", { name: "Page not found" }).isVisible()
  )
  await verifyBrandFont(page)
  assert.deepEqual(errors, [])
  console.log(
    "Eight live examples, Story Studio, theme, clipboard, mobile docs, comparisons, UI SDK and CSP passed."
  )
} finally {
  await browser.close()
}
