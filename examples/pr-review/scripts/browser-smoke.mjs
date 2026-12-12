// Builds the example, serves it with `next start` on a free port and drives
// it in headless Chromium. Step h sends one live chat turn, so it needs
// OPENAI_API_KEY in `.env.local`; without it the step is skipped.
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { createServer } from "node:net"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const root = fileURLToPath(new URL("../", import.meta.url))
const envFile = fileURLToPath(new URL("../.env.local", import.meta.url))
const chatPrompt = "Add a compact 'Review Tips' alert at the top of the PR"
const liveTurnMs = 240_000

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once("error", reject)
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

function hasLiveKey() {
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile)
  }
  const key = process.env.OPENAI_API_KEY
  return typeof key === "string" && key.trim() !== ""
}

async function startServer(port) {
  const child = spawn(
    "pnpm",
    ["exec", "next", "start", "-H", "127.0.0.1", "-p", String(port)],
    { cwd: root, stdio: ["ignore", "pipe", "pipe"], detached: true }
  )
  let log = ""
  child.stdout.on("data", (chunk) => (log += chunk))
  child.stderr.on("data", (chunk) => (log += chunk))
  const url = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`next start exited early:\n${log}`)
    }
    try {
      const response = await fetch(url)
      if (response.ok) {
        return { child, url, log: () => log }
      }
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`next start did not answer within 30 s:\n${log}`)
}

function stopServer(child) {
  if (child.exitCode === null) {
    try {
      process.kill(-child.pid, "SIGTERM")
    } catch {
      child.kill("SIGTERM")
    }
  }
}

const results = []

async function step(name, run) {
  const started = performance.now()
  try {
    const detail = await run()
    const ms = Math.round(performance.now() - started)
    results.push({ name, ok: true, ms, detail })
    console.log(`ok   ${name} (${ms} ms)${detail ? ` · ${detail}` : ""}`)
  } catch (error) {
    const ms = Math.round(performance.now() - started)
    results.push({ name, ok: false, ms, detail: String(error?.message) })
    console.log(`FAIL ${name} (${ms} ms)\n     ${error?.message}`)
    throw error
  }
}

async function widthOf(locator) {
  const box = await locator.boundingBox()
  assert.ok(box, "element has no box")
  return box
}

async function openDiagnostics(panel) {
  await panel.getByRole("tab", { name: /Runtime/ }).click()
  const summary = panel
    .locator("summary")
    .filter({ hasText: "Runtime diagnostics" })
  await summary.waitFor()
  if (!(await summary.evaluate((node) => node.parentElement.open))) {
    await summary.click()
  }
}

async function runtimeMetric(page, label) {
  const metric = page
    .getByRole("complementary", { name: "ts0 host panel" })
    .locator("div")
    .filter({ has: page.getByText(label, { exact: true }) })
    .last()
  return (await metric.locator("span").last().innerText()).trim()
}

async function smoke(url, live) {
  const browser = await chromium.launch()
  const page = await browser.newPage({
    viewport: { width: 1600, height: 1000 },
  })
  const consoleErrors = []
  const pageErrors = []
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text())
    }
  })
  page.on("pageerror", (error) => pageErrors.push(error.message))

  const main = page.locator("main").first()
  const repository = page.getByRole("banner", { name: "Repository" })
  const panel = page.getByRole("complementary", { name: "ts0 host panel" })
  const hostError = page.locator("main > [role=alert].ts0-host-surface")

  try {
    await step("a. initial load renders PR #418 in ts0", async () => {
      await page.goto(url)
      await panel.waitFor()
      await panel.getByRole("tab", { name: "Chat", selected: true }).waitFor()
      assert.equal(
        await page.getByRole("button", { name: /Reshape PR/ }).count(),
        0
      )
      await main.getByRole("heading", { level: 1 }).getByText("#418").waitFor()
      await repository
        .getByRole("img", { name: "GitHub", exact: true })
        .waitFor()
      assert.equal(await main.locator('[data-slot="ts0-logo"]').count(), 0)
      assert.equal(await repository.locator("[data-ts0-node]").count(), 0)
      assert.equal(
        await repository
          .getByRole("navigation", { name: "Repository sections" })
          .locator('[aria-current="page"]')
          .innerText(),
        "Pull requests"
      )
      const viewed = main.getByRole("checkbox", { name: /^Mark .+ as viewed$/ })
      await viewed.first().waitFor()
      assert.equal(await viewed.count(), 14, "file cards")
      await page.waitForFunction(() =>
        document.adoptedStyleSheets.some((sheet) => sheet.cssRules.length > 0)
      )
      const sheets = await page.evaluate(() => ({
        count: document.adoptedStyleSheets.length,
        rules: document.adoptedStyleSheets.reduce(
          (total, sheet) => total + sheet.cssRules.length,
          0
        ),
        // A class only the guest uses: the host build never saw it.
        guestRule: document.adoptedStyleSheets.some((sheet) =>
          [...sheet.cssRules].some((rule) =>
            rule.cssText.includes("max-w-\\[1280px\\]")
          )
        ),
      }))
      assert.ok(sheets.guestRule, "guest-only class max-w-[1280px] compiled")
      const maxWidth = await main
        .locator(".max-w-\\[1280px\\]")
        .first()
        .evaluate((node) => getComputedStyle(node).maxWidth)
      assert.equal(maxWidth, "1280px", "guest utility applied")

      const search = repository.getByRole("textbox", {
        name: "Search repository",
      })
      const searchBox = repository.locator('[data-slot="input-group"]')
      const logo = repository.getByRole("img", { name: "GitHub", exact: true })
      assert.equal(
        await search.isDisabled(),
        true,
        "demo search is not interactive"
      )
      const wide = await widthOf(searchBox)
      assert.equal(
        wide.width,
        280,
        "search stays compact after guest CSS loads"
      )
      const logoBox = await widthOf(logo)
      assert.ok(
        Math.abs(wide.y + wide.height / 2 - (logoBox.y + logoBox.height / 2)) <
          1,
        "search stays on the breadcrumb row"
      )

      await page.setViewportSize({ width: 390, height: 900 })
      const narrow = await widthOf(searchBox)
      const narrowLogo = await widthOf(logo)
      assert.ok(
        narrow.y >= narrowLogo.y + narrowLogo.height,
        "search wraps on narrow screens"
      )
      assert.ok(narrow.x + narrow.width <= 390, "search fits the header")
      await page.setViewportSize({ width: 1600, height: 1000 })
      assert.deepEqual(pageErrors, [], "page errors")
      assert.deepEqual(consoleErrors, [], "console errors")
      return `14 files, ${sheets.count} adopted sheet(s), ${sheets.rules} rules`
    })

    const repositoryMarkup = await repository.innerHTML()

    await step("b. local guest interaction, 0 VM round-trips", async () => {
      const tabs = main.getByRole("tablist").first()
      await tabs.getByRole("tab", { name: /Overview/ }).click()
      for (const name of ["Why", "What changed", "Verification"]) {
        await main.getByRole("heading", { name, exact: true }).waitFor()
      }
      await main.getByText(/^Bundle budget failed in 49s/).waitFor()
      await main
        .getByText(/requested changes|approved/i)
        .first()
        .waitFor()
      await tabs.getByRole("tab", { name: /Commits/ }).click()
      await main.getByRole("tab", { name: /Commits/, selected: true }).waitFor()
      await tabs.getByRole("tab", { name: /Checks/ }).click()
      await main.getByText("SQL migration lint").first().waitFor()
      await tabs.getByRole("tab", { name: /Files changed/ }).click()
      const trigger = main
        .locator("button[aria-expanded]")
        .filter({ has: page.locator("code") })
        .first()
      await trigger.waitFor()
      assert.equal(await trigger.getAttribute("aria-expanded"), "true")
      const diffs = await main.locator('[data-slot="diff-view"]').count()
      await trigger.click()
      await main
        .locator('button[aria-expanded="false"]')
        .filter({ has: page.locator("code") })
        .first()
        .waitFor()
      assert.equal(
        await main.locator('[data-slot="diff-view"]').count(),
        diffs - 1,
        "collapsed file hides its diff"
      )
      await panel.getByRole("tab", { name: /Runtime/ }).click()
      const search = panel.getByLabel("Search ingredients")
      await search.fill("copyText")
      await panel.getByText("copyText", { exact: true }).first().waitFor()
      await search.fill("")
      await openDiagnostics(panel)
      const trips = await runtimeMetric(page, "VM round-trips")
      const local = await runtimeMetric(page, "local interactions")
      assert.equal(trips, "0")
      assert.match(local, /^[1-9]\d* \(0 ms network\)$/)
      await panel.getByRole("button", { name: "Close host panel" }).click()
      await panel.waitFor({ state: "hidden" })
      return `VM round-trips ${trips}, local interactions ${local}`
    })

    await step(
      "c. bubble opens the side panel and pushes the canvas",
      async () => {
        const closed = await widthOf(main)
        await page.getByRole("button", { name: /Reshape PR/ }).click()
        await panel.waitFor()
        const opened = await widthOf(main)
        const aside = await widthOf(panel)
        assert.ok(opened.width < closed.width - 300, "canvas narrows")
        assert.ok(
          opened.x + opened.width <= aside.x + 1,
          "panel sits beside the canvas, not over it"
        )
        return `canvas ${closed.width}px → ${opened.width}px, panel ${aside.width}px`
      }
    )

    const credits = panel.getByText(/^\d+ \/ 10 cr$/)
    const preset = (name) => ({
      async click() {
        await panel.getByRole("combobox", { name: "Current view" }).click()
        await page.getByRole("option", { name, exact: true }).click()
      },
    })

    await step(
      "d. product preset charges 1 credit, then stays cached",
      async () => {
        await panel.getByRole("tab", { name: "Chat" }).click()
        assert.equal(await credits.innerText(), "10 / 10 cr")
        await preset("Product & design brief").click()
        const refresh = main.getByRole("button", { name: "Refresh summary" })
        await refresh.waitFor({ timeout: 30_000 })
        assert.equal(await repository.innerHTML(), repositoryMarkup)
        await panel.getByText("9 / 10 cr", { exact: true }).waitFor()
        const first = await main
          .getByText(/^(\d+ credits? charged|cached · 0 credits)$/)
          .first()
          .innerText()
        await preset("Classic GitHub view").click()
        await main
          .getByRole("checkbox", { name: /^Mark .+ as viewed$/ })
          .first()
          .waitFor()
        await preset("Product & design brief").click()
        await refresh.waitFor()
        await page.waitForTimeout(500)
        assert.equal(await credits.innerText(), "9 / 10 cr")
        const badge = await main
          .getByText(/^(\d+ credits? charged|cached · 0 credits)$/)
          .first()
          .innerText()
        assert.match(badge, /cached · 0 credits/, "re-shown summary is cached")
        await openDiagnostics(panel)
        const events = await panel
          .locator("li")
          .filter({ hasText: "product and design impact" })
          .allInnerTexts()
        await panel.getByRole("tab", { name: "Chat" }).click()
        return `first "${first}", again "${badge}", host.ai events ${JSON.stringify(events)}`
      }
    )

    await step(
      "e. security preset isolates billing + SQL, checklist works",
      async () => {
        await preset("Logic & schema audit").click()
        const progress = main.getByText(/of 4 verified/)
        await progress.waitFor()
        assert.equal(await repository.innerHTML(), repositoryMarkup)
        const visible = await main.locator("code").allInnerTexts()
        assert.ok(
          visible.some((text) => text.includes("src/server/billing.ts"))
        )
        assert.ok(
          visible.some((text) => text.includes("20261201_credit_limits.sql"))
        )
        const diffs = await main
          .locator('[data-slot="diff-view"]')
          .evaluateAll((nodes) => nodes.map((node) => node.dataset.path))
        assert.deepEqual(diffs.toSorted(), [
          "src/server/billing.ts",
          "supabase/migrations/20261201_credit_limits.sql",
        ])
        const label = await progress.innerText()
        assert.match(label, /^0 of 4 verified · 0%$/)
        await main
          .getByRole("checkbox", { name: "RLS WITH CHECK policy verified" })
          .click()
        await main.getByText("1 of 4 verified · 25%").waitFor()
        return `files ${visible.filter((text) => /billing\.ts|\.sql/.test(text)).join(", ")}, open diffs ${diffs.join(" + ")}, progress ${label} → 1 of 4 · 25%`
      }
    )

    await step("f. click-to-inspect attaches a readable chip", async () => {
      await preset("Classic GitHub view").click()
      const title = main.getByRole("heading", { level: 1 })
      await title.waitFor()
      await panel.getByRole("button", { name: "Inspect" }).click()
      await main.locator("[data-inspecting]").waitFor()
      await title.hover()
      await main.locator("[aria-hidden=true].outline-host-mint").waitFor()
      await title.click()
      const chip = panel.locator('[data-slot="attachment"]')
      await chip.waitFor()
      const text = (await chip.innerText()).trim()
      for (const banned of ["export function", "<Tabs", "className="]) {
        assert.ok(!text.includes(banned), `chip leaks "${banned}": ${text}`)
      }
      const trail = chip.getByRole("navigation", { name: "Selected element" })
      const levels = trail.getByRole("button")
      assert.ok((await levels.count()) > 1, "authored call-site chain")
      assert.equal(await levels.first().getAttribute("aria-pressed"), "true")
      for (let index = 1; index < (await levels.count()); index++) {
        await title.click()
        assert.equal(
          await levels.nth(index).getAttribute("aria-pressed"),
          "true"
        )
      }
      await levels.first().click()
      assert.equal(await levels.first().getAttribute("aria-pressed"), "true")
      await title.click()
      await main.locator('[data-ts0-tag="DiffView"]').first().click()
      assert.equal(
        await chip
          .getByRole("navigation")
          .getByRole("button")
          .first()
          .getAttribute("aria-pressed"),
        "true"
      )
      await page.keyboard.press("Escape")
      await main.locator("[data-inspecting]").waitFor({ state: "detached" })
      await chip.getByRole("button", { name: "Remove selection" }).click()
      await chip.waitFor({ state: "detached" })
      return `chip "${text}"`
    })

    await step("g. escape test blocks all 4 probes", async () => {
      await openDiagnostics(panel)
      await panel.getByRole("button", { name: "Run escape test" }).click()
      const rows = panel
        .locator("li")
        .filter({ has: page.getByText("BLOCKED") })
      await rows.nth(3).waitFor()
      assert.equal(await panel.getByText("ESCAPED").count(), 0)
      const lines = []
      for (const row of await rows.all()) {
        const code = await row.locator("p > span").first().innerText()
        assert.match(code, /^[A-Z_]+ · $/)
        lines.push(code.replace(" · ", ""))
      }
      assert.equal(lines.length, 4)
      await panel.getByRole("tab", { name: "Chat" }).click()
      return lines.join(", ")
    })

    if (!live) {
      results.push({ name: "h. live chat turn", ok: true, skipped: true })
      console.log("skip h. live chat turn (no OPENAI_API_KEY)")
    } else {
      await step("h. live chat turn updates the PR view", async () => {
        await preset("Classic GitHub view").click()
        const box = panel.getByRole("textbox")
        await box.fill(chatPrompt)
        await box.press("Enter")
        await panel.getByRole("button", { name: "Stop" }).waitFor()
        await panel
          .getByRole("button", { name: "Send" })
          .waitFor({ timeout: liveTurnMs })
        const failure = panel.getByRole("alert")
        if (await failure.count()) {
          throw new Error(`chat error: ${await failure.innerText()}`)
        }
        const traces = await panel
          .locator('[data-slot="trace-line"]')
          .allInnerTexts()
        await main
          .getByText(/Review Tips/i)
          .first()
          .waitFor()
        assert.equal(await hostError.count(), 0, "host compile error bar")
        assert.ok(await main.getByRole("heading", { level: 1 }).isVisible())
        await openDiagnostics(panel)
        const friction = await panel
          .locator("li")
          .filter({
            hasText:
              /^(tool_rejected|stream_frame_error|render_error|compile_error)/,
          })
          .allInnerTexts()
        await panel.getByRole("tab", { name: "Chat" }).click()
        const clean = (text) => text.replace(/\s+/g, " ").trim()
        return [
          `tool traces: ${traces.map(clean).join(" | ")}`,
          `friction: ${friction.length === 0 ? "none" : friction.map(clean).join(" | ")}`,
        ].join("\n     ")
      })
    }

    await step("no console or page errors across the run", async () => {
      assert.deepEqual(pageErrors, [], "page errors")
      assert.deepEqual(consoleErrors, [], "console errors")
    })
  } finally {
    if (results.some((result) => !result.ok)) {
      const shot = fileURLToPath(
        new URL("../output/browser-smoke-failure.png", import.meta.url)
      )
      await page.screenshot({ path: shot, fullPage: false }).catch(() => {})
      console.log(`screenshot: ${shot}`)
      console.log(`console errors: ${JSON.stringify(consoleErrors)}`)
      console.log(`page errors: ${JSON.stringify(pageErrors)}`)
    }
    await browser.close()
  }
}

execFileSync("pnpm", ["build"], { cwd: root, stdio: "inherit" })
const live = hasLiveKey()
const server = await startServer(await freePort())
try {
  await smoke(server.url, live)
  console.log(
    `\n${results.filter((r) => r.ok).length}/${results.length} browser checks passed`
  )
} catch {
  process.exitCode = 1
} finally {
  stopServer(server.child)
}
