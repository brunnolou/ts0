// Audits saved story files in Chromium through Story Studio's own preview.
// Each file loads into the app, and a mocked chat turn runs run_view_script,
// which mounts the story, runs auditLayout and captures it at each viewport.
//
//   node scripts/eval-audit.mjs [--seed <file>] <dir or story.json>...
//
// A directory holds session runs: run-<n>/turn-<k>.json. Each story file
// gets <name>.audit.json and one capture per viewport beside it.
import { readFile, readdir, stat, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { chromium } from "playwright"
import { createServer } from "vite"

const root = fileURLToPath(new URL("../", import.meta.url))
const viewports = [
  { name: "phone", width: 375, height: 800 },
  { name: "desktop", width: 1280, height: 800 },
]
// Captures share the app's 96 KiB script budget; each aims for this many pixels.
const capturePixels = 1_500_000
// Only an exported task may be async, so each viewport's steps are inlined.
const auditStep = ({ name, width, height }) => `
  const ${name}Mount = await mount({ viewport: { width: ${width}, height: ${height} } })
  if (!${name}Mount.ok) {
    return { ${name}: { error: ${name}Mount.error } }
  }
  const ${name}Audit = await auditLayout({ maxIssues: 40 })
  if (!${name}Audit.ok) {
    return { ${name}: { error: ${name}Audit.error } }
  }
  const ${name}Article = await query("article", { limit: 1 })
  const ${name}Page = ${name}Article.ok && ${name}Article.count > 0 ? ${name}Article.matches[0].rect : { width: ${width}, height: ${height} }
  const ${name}Area = Math.max(${width}, ${name}Page.width) * Math.max(${height}, ${name}Page.height)
  let ${name}Dpr = 0
  for (const scale of [1, 0.75, 0.5, 0.4, 0.3, 0.25, 0.2, 0.15, 0.1]) {
    if (${name}Dpr === 0 && ${name}Area * scale * scale <= ${capturePixels}) {
      ${name}Dpr = scale
    }
  }
  if (${name}Dpr === 0) {
    ${name}Dpr = 0.08
  }
  let ${name}Shot = await capture({ label: "${width}", dpr: ${name}Dpr, format: "jpeg", quality: 0.6 })
  for (const _retry of [1, 2, 3]) {
    if (!${name}Shot.ok && ${name}Shot.error.code === "CAPTURE_TOO_LARGE") {
      ${name}Dpr = ${name}Dpr / 2
      ${name}Shot = await capture({ label: "${width}", dpr: ${name}Dpr, format: "jpeg", quality: 0.5 })
    }
  }
  const ${name} = {
    renderErrors: ${name}Mount.errors.length,
    height: ${name}Page.height,
    issues: ${name}Audit.issues,
    truncated: ${name}Audit.truncated === true,
    capture: ${name}Shot.ok ? { dpr: ${name}Dpr } : { error: ${name}Shot.error },
  }`
// A session's first mount reports Recharts wrappers at the full preview width
// as overflow-x, and a second mount of the same source does not. The audit
// mounts once first and keeps that mount's issues apart as `firstMount`.
const auditScript = `import { auditLayout, capture, mount, query } from "ts0:preview"
export async function run() {
  const firstMount = await mount({ viewport: { width: 1280, height: 800 } })
  if (!firstMount.ok) {
    return { firstMount: { error: firstMount.error } }
  }
  const firstAudit = await auditLayout({ maxIssues: 40 })
${viewports.map(auditStep).join("\n")}
  return {
    firstMount: { issues: firstAudit.ok ? firstAudit.issues : [] },
    ${viewports.map(({ name }) => name).join(", ")},
  }
}`

async function storyFiles(path) {
  const info = await stat(path)
  if (info.isFile()) {
    return [path]
  }
  const found = []
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = join(path, entry.name)
    if (entry.isDirectory()) {
      found.push(...(await storyFiles(child)))
    } else if (/^(turn-\d+|seed)\.json$/.test(entry.name)) {
      found.push(child)
    }
  }
  return found.sort()
}

function countByKind(issues) {
  const counts = {}
  for (const { kind } of issues) {
    counts[kind] = (counts[kind] ?? 0) + 1
  }
  return counts
}

// Mocks /api/chat: the first request gets the audit script, the next a reply.
function mockChat(script) {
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
    const send = (controller, part) =>
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(part)}\n\n`))
    const body = new ReadableStream({
      start(controller) {
        send(controller, { type: "start-step" })
        if (request === 1) {
          send(controller, {
            type: "tool-input-available",
            toolCallId: "audit",
            toolName: "run_view_script",
            input: { source: script },
          })
        } else {
          send(controller, { type: "text-start", id: "done" })
          send(controller, { type: "text-delta", id: "done", delta: "Done." })
          send(controller, { type: "text-end", id: "done" })
        }
        send(controller, { type: "finish-step" })
        send(controller, { type: "finish" })
        controller.enqueue(encoder.encode("data: [DONE]\n\n"))
        controller.close()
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
}

async function audit(browser, url, file) {
  const files = JSON.parse(await readFile(file, "utf8"))
  const page = await browser.newPage({ reducedMotion: "reduce" })
  page.setDefaultTimeout(60_000)
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  try {
    await page.addInitScript(
      ({ source, modules }) => {
        if (!sessionStorage.getItem("audit-loaded")) {
          sessionStorage.setItem("audit-loaded", "1")
          localStorage.setItem(
            "ts0-story",
            JSON.stringify({
              version: 6,
              history: [{ source, modules, state: null }],
              at: 0,
              stale: false,
              messages: [],
            })
          )
        }
      },
      { source: files.source, modules: files.modules ?? {} }
    )
    await page.addInitScript(mockChat, auditScript)
    await page.goto(url)
    const prompt = page.getByRole("textbox", { name: "Ask for a story edit" })
    await prompt.fill("Audit the layout.")
    await prompt.press("Enter")
    await page.getByText("Done.", { exact: true }).waitFor()
    const { output, saved } = await page.evaluate(() => ({
      output: window.chatRequests[1].messages
        .at(-1)
        .parts.find(({ toolCallId }) => toolCallId === "audit").output,
      saved: JSON.parse(localStorage.getItem("ts0-story")),
    }))
    const current = saved.history[saved.at]
    if (current.source !== files.source) {
      throw new Error(`Story Studio did not restore ${file}.`)
    }
    if (!output.ok) {
      throw new Error(`Audit script failed: ${JSON.stringify(output.error)}`)
    }
    const base = file.replace(/\.json$/, "")
    if (output.value.firstMount?.error) {
      throw new Error(
        `First mount failed: ${JSON.stringify(output.value.firstMount.error)}`
      )
    }
    const firstMount = output.value.firstMount?.issues ?? []
    const result = {
      file,
      pageErrors: errors,
      firstMount: { counts: countByKind(firstMount), issues: firstMount },
      viewports: {},
    }
    for (const { name, width, height } of viewports) {
      const viewport = output.value[name]
      if (!viewport || viewport.error) {
        throw new Error(
          `${name} audit failed: ${JSON.stringify(viewport?.error ?? output.value)}`
        )
      }
      const image = output.captures?.find(
        ({ label }) => label === String(width)
      )
      let capture = null
      if (image) {
        capture = `${base}-${width}.${image.mediaType.split("/")[1]}`
        await writeFile(capture, Buffer.from(image.data, "base64"))
      }
      result.viewports[name] = {
        width,
        height,
        pageHeight: viewport.height,
        renderErrors: viewport.renderErrors,
        truncated: viewport.truncated,
        counts: countByKind(viewport.issues),
        issues: viewport.issues,
        capture,
        captureError: viewport.capture.error ?? null,
      }
    }
    // The adapter captures the first screen. A page screenshot shows it all.
    for (const { name, width, height } of viewports) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(1_000)
      const screenshot = `${base}-${width}-page.png`
      await page.screenshot({ path: screenshot, fullPage: true })
      result.viewports[name].screenshot = screenshot
    }
    await writeFile(
      `${base}.audit.json`,
      JSON.stringify(result, null, 2) + "\n"
    )
    return result
  } finally {
    await page.close()
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { seed: { type: "string" } },
  })
  const targets = []
  if (values.seed) {
    const seed = resolve(values.seed)
    const source = await readFile(
      new URL("../src/seed-story.tsx", import.meta.url),
      "utf8"
    )
    await writeFile(
      seed,
      JSON.stringify({ source, modules: {} }, null, 2) + "\n"
    )
    targets.push(seed)
  }
  for (const path of positionals) {
    targets.push(...(await storyFiles(resolve(path))))
  }
  if (!targets.length) {
    throw new Error("Pass --seed <file> or story directories to audit.")
  }
  const server = await createServer({
    root,
    cacheDir: fileURLToPath(new URL("../output/vite-cache/", import.meta.url)),
    mode: "story-smoke",
    envDir: false,
    logLevel: "error",
    optimizeDeps: { include: ["@ui-sdk/react/agent"] },
    server: { host: "127.0.0.1", port: 0 },
  })
  await server.listen()
  const url = server.resolvedUrls.local[0]
  const browser = await chromium.launch()
  try {
    for (const file of targets) {
      const result = await audit(browser, url, file)
      const summary = Object.entries(result.viewports)
        .map(([name, { counts }]) => `${name} ${JSON.stringify(counts)}`)
        .join(" · ")
      console.log(
        `${file.replace(dirname(dirname(file)) + "/", "")}: ${summary}`
      )
    }
  } finally {
    await browser.close()
    await server.close()
  }
}

await main()
