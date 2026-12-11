import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { chromium, firefox, webkit } from "playwright"
import { expect } from "playwright/test"
import { preview } from "vite"
import { makeStoryFragment } from "../../story/src/story-share.ts"
import { readProgramFragment } from "../src/program-url.ts"

const root = new URL("../", import.meta.url)
const server = process.env.URL_APP_TEST_ORIGIN
  ? undefined
  : await preview({
      root: fileURLToPath(root),
      preview: { host: "127.0.0.1", port: 0 },
    })
const origin = process.env.URL_APP_TEST_ORIGIN ?? server.resolvedUrls.local[0]
const programUrl = new URL("/$", origin).href

const program = `
export function initialState() { return { draft: "", saved: "" } }
export function reducer(state, action) {
  if (action.type === "edit") { return { ...state, draft: action.value } }
  if (action.type === "save") { return { ...state, saved: state.draft } }
  return state
}
export function View(data, state) {
  return <form className="grid gap-3 md:gap-6" onSubmit={{type:"save"}}>
    <label>Name <input className="focus:underline" type="text" value={state.draft} onChange={{type:"edit"}} /></label>
    <button type="submit">Save</button>
    <p className={"w-" + (17 + state.saved.length)}>{state.saved}</p>
  </form>
}`

const storyProgram = `
export const initialState = () => ({ filtered: false })
export function reducer(state, action) {
  return action.type === "filter" ? { filtered: action.value } : state
}
function Notes({ children }) {
  return <aside className="border-l pl-3">{children}</aside>
}
function Toggle({ label, checked, onCheckedChange }) {
  return <Field>
    <Switch checked={checked} onCheckedChange={onCheckedChange}><SwitchThumb /></Switch>
    <FieldLabel>{label}</FieldLabel>
  </Field>
}
export function View({ datasets }, state) {
  const rows = state.filtered ? datasets.nights.filter((row) => row.zone === "Harbor") : datasets.nights
  return <article className="p-6">
    <h1>Shared report</h1>
    <Notes><p>Saved guest component</p></Notes>
    <Toggle label="Filter for Harbor" checked={state.filtered} onCheckedChange={{type:"filter"}} />
    <p>{rows.length} observations</p>
  </article>
}`

async function check(engine) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    })
    const requests = []
    page.on("request", (request) => requests.push(request))
    await page.goto(origin)
    const guest = page.frameLocator("#page")
    const empty = page.getByRole("heading", { name: "No program in this link" })
    await empty.waitFor()
    assert.equal(await page.locator("iframe").count(), 0)
    assert.ok(
      !requests.some(
        (request) => new URL(request.url()).pathname === "/page.html"
      )
    )
    const brand = page.getByRole("link", {
      name: "Visit ts0.dev (opens in a new tab)",
    })
    assert.equal(await brand.getAttribute("href"), "https://ts0.dev/")
    assert.equal(await brand.getAttribute("target"), "_blank")
    assert.equal(await brand.innerText(), "")
    await expect(brand).toHaveCSS("position", "fixed")
    const examples = ["Uncompressed", "Gzip"].map((name) =>
      page.getByRole("link", { name, exact: true })
    )
    const links = await Promise.all(
      examples.map(
        async (link) => new URL(await link.getAttribute("href"), origin)
      )
    )
    for (const link of links) {
      assert.equal(link.pathname, "/$")
    }
    const [plain, gzip] = links.map((link) => link.hash)
    assert.ok(plain.startsWith("#=") && !plain.startsWith("#=g."))
    assert.ok(gzip.startsWith("#=g."))
    assert.equal(
      await readProgramFragment(plain),
      await readProgramFragment(gzip)
    )
    assert.deepEqual(
      await page.locator("#empty small").allTextContents(),
      links.map(
        (link) =>
          `${new URL(link.pathname + link.hash, "https://ts0.app").href.length} characters`
      )
    )
    await page.goto(new URL(plain, origin).href)
    await empty.waitFor()
    assert.equal(await page.locator("iframe").count(), 0)
    for (const example of examples) {
      await example.click()
      const greeting = guest.getByRole("heading", { name: "Hello, world!" })
      await expect(greeting).toHaveCSS("font-size", "48px")
      assert.equal(new URL(page.url()).pathname, "/$")
      await guest.getByRole("button", { name: "Say hello" }).click()
      await guest.getByText("Greetings: 1", { exact: true }).waitFor()
      await page.goBack()
      await empty.waitFor()
    }
    const link = programUrl + "#=" + encodeURIComponent(program)
    await page.goto(link)
    const input = guest.getByRole("textbox", { name: "Name" })
    const form = guest.locator("form")
    const saved = guest.locator("p")
    await expect(form).toHaveCSS("row-gap", "12px")
    await expect(saved).toHaveCSS("width", "68px")
    await input.pressSequentially("sample", { delay: 10 })
    await expect(input).toHaveCSS("text-decoration-line", "underline")
    await input.press("Enter")
    await guest.getByText("sample", { exact: true }).waitFor()
    await expect(saved).toHaveCSS("width", "92px")
    await page.setViewportSize({ width: 900, height: 844 })
    await expect(form).toHaveCSS("row-gap", "24px")
    assert.equal(page.url(), link)
    await brand.waitFor()
    // Count only browser network requests. Same-document fragment changes do not fetch.
    assert.ok(
      requests.every(
        (req) => req.method() === "GET" && !req.url().includes("initialState")
      )
    )
    await page.goto(programUrl + "#=g.invalid")
    await guest
      .getByRole("heading", { name: "This page couldn’t run" })
      .waitFor()
    const story = await makeStoryFragment({
      source: storyProgram,
      state: { filtered: true },
    })
    await page.goto(programUrl + story)
    const report = guest.getByRole("heading", { name: "Shared report" })
    await report.waitFor()
    await expect(guest.locator("article")).toHaveCSS("padding-top", "24px")
    await guest.getByText("Saved guest component").waitFor()
    await guest.getByText("96 observations", { exact: true }).waitFor()
    await guest.getByRole("switch", { name: "Filter for Harbor" }).click()
    await guest.getByText("288 observations", { exact: true }).waitFor()
    await page.reload()
    await guest.getByText("96 observations", { exact: true }).waitFor()
    assert.equal(
      await page.locator("#page").getAttribute("sandbox"),
      "allow-scripts"
    )
    assert(!requests.some((request) => request.url().includes("#=s1.")))
    await page.goto(programUrl + "#=s1.invalid")
    await guest
      .getByRole("heading", { name: "This story couldn’t open" })
      .waitFor()
    console.log(engine.name(), "passed")
  } finally {
    await browser.close()
  }
}
try {
  for (const browser of [chromium, firefox, webkit]) {
    await check(browser)
  }
} finally {
  await server?.close()
}
