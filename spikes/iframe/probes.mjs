import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createElement as h } from "react"
import { renderToString } from "react-dom/server"
import { frameDocument } from "./frame-host.mjs"
import { registerTs0Modules } from "./register-ts0-modules.mjs"
import { makeData, rows } from "./workload.mjs"

function validateCard(card, record) {
  assert.equal(card.title, record.title)
  assert.equal(card.value, record.value)
  assert.equal(card.button, "Approve")
  assert.deepEqual(card.rows, record.rows)
}

async function cardContents(widget) {
  return widget.locator("article.card").evaluate((card) => ({
    title: card.querySelector("h2").textContent,
    value: card.querySelector(".value").textContent,
    button: card.querySelector("button.approve").textContent,
    rows: [...card.querySelectorAll("li")].map((row) => row.textContent),
  }))
}

async function ssrProbe(source) {
  const host = "./ts0-host.tsx"
  const hooks = registerTs0Modules({
    [host]: await readFile(new URL(host, import.meta.url), "utf8"),
  })
  try {
    const { createWidget } = await import(host)
    const Widget = createWidget(source)
    const ts0 = renderToString(h(Widget, { data: makeData(1)[0] }))
    const iframe = renderToString(
      h("iframe", {
        sandbox: "allow-scripts",
        srcDoc: frameDocument("http://127.0.0.1:4173"),
      })
    )
    assert.match(ts0, /<article class="card">/)
    assert.ok(ts0.includes(rows.at(-1)))
    assert.match(iframe, /<iframe/)
    assert.ok(!iframe.includes(rows.at(-1)))
    return {
      ts0: "renderToString emitted the widget in the host HTML, including all 20 rows.",
      alternative:
        "Host HTML emitted the iframe and its srcdoc shell. The widget rendered in the child document after startup.",
    }
  } finally {
    hooks.deregister()
  }
}

async function accessibilityTree(context, page, widget) {
  const main = await context.newCDPSession(page)
  try {
    if (widget === page) {
      return (await main.send("Accessibility.getFullAXTree")).nodes
    }
    // CDP uses its own target for an out-of-process frame.
    const { root } = await main.send("DOM.getDocument")
    const { nodeId } = await main.send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: "iframe",
    })
    const { node } = await main.send("DOM.describeNode", { nodeId })
    if (node.contentDocument) {
      return (
        await main.send("Accessibility.getFullAXTree", {
          frameId: node.frameId,
        })
      ).nodes
    }
    const child = await context.newCDPSession(widget)
    try {
      return (await child.send("Accessibility.getFullAXTree")).nodes
    } finally {
      await child.detach()
    }
  } finally {
    await main.detach()
  }
}

async function findInPage(context, page, widget, text) {
  const cdp = await context.newCDPSession(page)
  try {
    // The last row is below the fold. A real match scrolls it into view.
    await page.setViewportSize({ width: 1100, height: 300 })
    await page.evaluate(() => window.scrollTo(0, 0))
    await cdp.send("FindInPage.findFirst", { query: "No such review row" })
    assert.equal(await page.evaluate(() => window.scrollY), 0)
    await cdp.send("FindInPage.findFirst", { query: text })
    await page.waitForFunction(() => window.scrollY > 0)
    const row = await widget.getByText(text, { exact: true }).boundingBox()
    assert.ok(row && row.y >= 0 && row.y < 300)
  } finally {
    await cdp.send("FindInPage.stop")
    await cdp.detach()
  }
}

async function browserProbes(context, page, widget) {
  const data = makeData(1)[0]
  validateCard(await cardContents(widget), data)
  const button = widget.getByRole("button", { name: "Approve", exact: true })
  const color = () =>
    button.evaluate((element) => getComputedStyle(element).backgroundColor)
  const light = await color()
  await page.evaluate(() => window.benchmark.setTheme("dark"))
  await widget.waitForFunction(
    () => document.documentElement.dataset.theme === "dark"
  )
  const dark = await color()
  assert.notEqual(light, dark)

  const before = page.getByRole("button", { name: "Before widget" })
  const after = page.getByRole("button", { name: "After widget" })
  const focused = (locator) =>
    locator.evaluate((element) => element.matches(":focus"))
  await before.focus()
  await page.keyboard.press("Tab")
  assert.ok(await focused(button))
  await page.keyboard.press("Tab")
  assert.ok(await focused(after))
  await page.keyboard.press("Shift+Tab")
  assert.ok(await focused(button))
  await page.keyboard.press("Shift+Tab")
  assert.ok(await focused(before))

  await page.evaluate(() => window.benchmark.enableDialog())
  await button.click()
  const dialog = page.getByRole("dialog", { name: "Approve review" })
  await dialog.waitFor()
  assert.ok(await focused(dialog.getByRole("button")))
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "hidden" })
  await widget.waitForFunction(() =>
    document.activeElement?.matches("button.approve")
  )

  const leaf = rows.at(-1)
  const ax = await accessibilityTree(context, page, widget)
  const hasAX = (role, name) =>
    ax.some((node) => node.role?.value === role && node.name?.value === name)
  assert.ok(hasAX("heading", data.title))
  assert.ok(hasAX("StaticText", leaf))
  assert.ok(hasAX("button", "Approve"))
  await findInPage(context, page, widget, leaf)
  return { light, dark }
}

export { browserProbes, cardContents, ssrProbe, validateCard }
