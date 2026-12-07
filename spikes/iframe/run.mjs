import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFile, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { once } from "node:events"
import { cpus, platform, release } from "node:os"
import { createRequire } from "node:module"
import { chromium } from "playwright"
import { compileAssets } from "./assets.mjs"
import {
  browserProbes,
  cardContents,
  ssrProbe,
  validateCard,
} from "./probes.mjs"
import { makeData, tallValue, value } from "./workload.mjs"

const implementations = ["ts0", "iframe"]
const labels = { ts0: "ts0", iframe: "iframe" }
const timedSamples = 36
const memorySamples = 10
const warmup = 4
const require = createRequire(import.meta.url)
const frameAssets = {
  "/frame-runtime.js": "frameRuntime",
  "/frame.css": "frameCss",
}

function instrumentPage() {
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (
        entry.identifier === "widget-row" &&
        entry.element?.textContent === "Reconciliation complete"
      ) {
        window.widgetPaint = entry.renderTime
      }
    }
  }).observe({ type: "element", buffered: true })
  document.addEventListener(
    "click",
    (event) => {
      if (event.target.closest("button.approve")) {
        performance.mark("approval-click")
      }
    },
    { capture: true }
  )
}

function serve(routes, requestCounts) {
  return createServer((request, response) => {
    const path = request.url
    const asset = routes.get(path)
    if (!asset) {
      response.writeHead(404).end()
      return
    }
    if (frameAssets[path]) {
      requestCounts[path]++
    }
    const type = path.endsWith(".js")
      ? "text/javascript"
      : path.endsWith(".css")
        ? "text/css"
        : "text/html"
    response.writeHead(200, {
      "Content-Type": type,
      "Access-Control-Allow-Origin": "*",
      "Referrer-Policy": "no-referrer",
      "Cache-Control":
        type === "text/html" ? "no-cache" : "public, max-age=3600",
    })
    response.end(asset)
  })
}

async function trial(browser, url, kind, count, measure) {
  const context = await browser.newContext({
    viewport: { width: 1100, height: 850 },
  })
  try {
    const page = await context.newPage()
    const errors = []
    page.on("pageerror", (error) => errors.push(error))
    await page.addInitScript(instrumentPage)
    await page.goto(`${url}/${kind}`)
    const mount = await page
      .evaluate(
        (count) =>
          Promise.race([
            window.benchmark.mount(count),
            new Promise((_, reject) => {
              window.setTimeout(
                () => reject(new Error("Widget mount timed out")),
                10000
              )
            }),
          ]),
        count
      )
      .catch((error) => {
        throw errors[0] ?? error
      })
    const result = await measure({ context, page, mount })
    assert.deepEqual(errors, [])
    return result
  } finally {
    await context.close()
  }
}

function widgetDocument(page, kind) {
  if (kind === "ts0") {
    return page
  }
  const frame = page.frames().find((frame) => frame.url() === "about:srcdoc")
  assert.ok(frame)
  return frame
}

async function timedTrial(browser, url, kind, count) {
  return trial(browser, url, kind, count, async ({ page, mount }) => {
    const result = { mount: mount.elapsed }
    if (count === 1) {
      const widget = widgetDocument(page, kind)
      await widget.waitForFunction(() => window.widgetPaint > 0)
      const hostOrigin = await page.evaluate(() => performance.timeOrigin)
      const paint = await widget.evaluate(() => ({
        time: window.widgetPaint,
        origin: performance.timeOrigin,
      }))
      result.paint = paint.time + (paint.origin - hostOrigin) - mount.mountedAt
      assert.ok(result.paint >= 0)
      validateCard(await cardContents(widget), makeData(1)[0])
    }
    return result
  })
}

async function interactions(browser, url, kind) {
  const cdp = await browser.newBrowserCDPSession()
  const clicks = []
  const deliveries = []
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const mark of value) {
      if (mark.name === "approval-click") {
        clicks.push(mark.ts)
      }
      if (mark.name === "approval-received") {
        deliveries.push(mark.ts)
      }
    }
  })
  const update = []
  await cdp.send("Tracing.start", { categories: "blink.user_timing" })
  try {
    await trial(browser, url, kind, 1, async ({ page }) => {
      const widget = widgetDocument(page, kind)
      const button = widget.getByRole("button", {
        name: "Approve",
        exact: true,
      })
      for (let i = 0; i < timedSamples + warmup; i++) {
        const next = i % 2 === 0 ? tallValue : value
        const elapsed = await page.evaluate(
          (next) => window.benchmark.update(next),
          next
        )
        assert.equal(await widget.locator(".value").textContent(), next)
        await page.evaluate(() => window.benchmark.clearCommand())
        await button.click()
        await page.waitForFunction(
          () => window.benchmark.command() !== undefined
        )
        const command = await page.evaluate(() => window.benchmark.command())
        assert.deepEqual(command, {
          type: "approve",
          payload: { id: "review-1" },
        })
        if (i >= warmup) {
          update.push(elapsed)
        }
      }
    })
  } finally {
    const finished = once(cdp, "Tracing.tracingComplete")
    await cdp.send("Tracing.end")
    await finished
    await cdp.detach()
  }
  assert.equal(clicks.length, timedSamples + warmup)
  assert.equal(deliveries.length, clicks.length)
  const event = deliveries.map((delivered, i) => {
    assert.ok(delivered >= clicks[i])
    return delivered - clicks[i]
  })
  return { update, event: event.slice(warmup) }
}

async function memoryTrial(browser, cdp, url, kind, count) {
  return trial(browser, url, kind, count, async ({ context, page }) => {
    const isolates = new Map()
    try {
      for (const target of [page, ...page.mainFrame().childFrames()]) {
        let session
        try {
          session = await context.newCDPSession(target)
        } catch (error) {
          if (error.message.includes("does not have a separate CDP session")) {
            continue
          }
          throw error
        }
        const { id } = await session.send("Runtime.getIsolateId")
        if (isolates.has(id)) {
          await session.detach()
        } else {
          isolates.set(id, session)
        }
      }
      const heaps = await Promise.all(
        [...isolates.values()].map(async (session) => {
          await session.send("HeapProfiler.collectGarbage")
          await session.send("Performance.enable")
          const { metrics } = await session.send("Performance.getMetrics")
          const heap = metrics.find(({ name }) => name === "JSHeapUsedSize")
          assert.ok(heap)
          return heap.value
        })
      )
      const { processInfo } = await cdp.send("SystemInfo.getProcessInfo")
      return {
        bytes: heaps.reduce((total, heap) => total + heap, 0),
        renderers: processInfo.filter(({ type }) => type === "renderer").length,
      }
    } finally {
      await Promise.all(
        [...isolates.values()].map((session) => session.detach())
      )
    }
  })
}

function summarize(samples) {
  const sorted = samples.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const median =
    sorted.length % 2 === 0
      ? (sorted[middle - 1] + sorted[middle]) / 2
      : sorted[middle]
  return {
    value: Number(median.toFixed(3)),
    p95: Number(sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(3)),
    samples: samples.length,
  }
}

function metric(id, label, unit, method, values) {
  const timed = ["ms", "us", "per-second"].includes(unit)
  return {
    id,
    label,
    unit,
    better: "lower",
    method,
    values: implementations.map((kind) => {
      const observed = values[kind]
      const stats = Array.isArray(observed)
        ? summarize(observed)
        : { value: observed }
      return {
        subject: kind === "ts0" ? "ts0" : "alternative",
        label: labels[kind],
        ...(timed ? stats : { value: Math.round(stats.value) }),
      }
    }),
  }
}

async function fileLines(files) {
  let total = 0
  for (const file of files) {
    const contents = await readFile(new URL(file, import.meta.url), "utf8")
    total += contents
      .trimEnd()
      .split("\n")
      .filter((line) => {
        const trimmed = line.trim()
        return trimmed && !trimmed.startsWith("//")
      }).length
  }
  return total
}

function byteMetrics(breakdown) {
  const { ts0, iframe } = breakdown
  const metrics = []
  for (const compression of ["gzip", "raw"]) {
    const encoding = compression === "raw" ? "uncompressed" : "gzip"
    metrics.push(
      metric(
        `bundle-${compression}`,
        `Bytes to show the first widget (${encoding})`,
        "bytes",
        "Production minified browser ESM, ES2022, gzip level 9 where applicable. Includes the shared TSX, each runtime and iframe CSS. The iframe host bundle includes Sucrase. Excludes the common React host and locally constructed srcdoc.",
        {
          ts0: ts0.widget[compression] + ts0.runtime[compression],
          iframe:
            iframe.widget[compression] +
            iframe.frameRuntime[compression] +
            iframe.hostBridge[compression] +
            iframe.frameCss[compression],
        }
      ),
      metric(
        `additional-${compression}`,
        `Widget source only (${encoding})`,
        "bytes",
        "Both hosts receive the same TSX source. Measures the source independently of the runtime and CSS.",
        {
          ts0: ts0.widget[compression],
          iframe: iframe.widget[compression],
        }
      )
    )
  }
  return metrics
}

function scaledPayload(timings, breakdown, compression) {
  const { ts0, iframe } = breakdown
  const sum = (requests) =>
    Object.entries(frameAssets).reduce(
      (total, [route, asset]) =>
        total + requests[route] * iframe[asset][compression],
      iframe.hostBridge[compression] + iframe.widget[compression]
    )
  return {
    ts0: timings.ts0.map(
      () => ts0.runtime[compression] + ts0.widget[compression]
    ),
    iframe: timings.iframe.map(({ requests }) => sum(requests)),
  }
}

function describeProbes(ssr, results) {
  const { ts0, iframe } = results
  assert.equal(iframe.light, ts0.light)
  assert.equal(iframe.dark, ts0.dark)
  return [
    { id: "ssr", label: "Widget content in server HTML", ...ssr },
    {
      id: "theme",
      label: "Light and dark modes",
      ts0: "The button inherited the host theme through shared CSS variables.",
      alternative:
        "The host sent the theme over postMessage. The child applied the same variables from its own stylesheet.",
    },
    {
      id: "tab-order",
      label: "Tab between the app and widget",
      ts0: "Tab and Shift+Tab moved between the host and the widget button in document order.",
      alternative:
        "Chromium moved focus into and out of the sandboxed iframe with Tab and Shift+Tab.",
    },
    {
      id: "modal",
      label: "Open a dialog and return focus",
      ts0: "The validated approve command opened a host dialog. Closing it restored focus to the widget button in the host DOM.",
      alternative:
        "The checked approve message opened the same host dialog. Closing it sent a focus message back to the iframe.",
    },
    {
      id: "find",
      label: "Find widget text in the browser",
      ts0: "Chromium’s Find in Page scrolled to the matching row in the host document.",
      alternative:
        "Chromium’s Find in Page scrolled to the matching row inside the sandboxed iframe.",
    },
    {
      id: "accessibility",
      label: "Widget text in the accessibility tree",
      ts0: "CDP found the heading, row text and Approve button in the host accessibility tree.",
      alternative:
        "CDP found the same heading, row text and Approve button in the iframe accessibility tree.",
    },
  ]
}

const { routes, byteBreakdown } = await compileAssets()
const source = await readFile(new URL("view.tsx", import.meta.url), "utf8")
const ssr = await ssrProbe(source)
const requestCounts = Object.fromEntries(
  Object.keys(frameAssets).map((route) => [route, 0])
)
const server = serve(routes, requestCounts).listen(0, "127.0.0.1")
await once(server, "listening")
const url = `http://127.0.0.1:${server.address().port}`
const browser = await chromium
  .launch({
    channel: "chromium",
    chromiumSandbox: true,
  })
  .catch((error) => {
    server.close()
    throw error
  })

try {
  const metrics = byteMetrics(byteBreakdown)
  const cdp = await browser.newBrowserCDPSession()
  for (const count of [1, 10, 50]) {
    const widgets = count === 1 ? "1 widget" : `${count} widgets`
    console.log(`Measuring ${widgets}`)
    const timings = { ts0: [], iframe: [] }
    const memory = { ts0: [], iframe: [] }
    for (let i = 0; i < timedSamples + warmup; i++) {
      for (const kind of i % 2
        ? implementations.toReversed()
        : implementations) {
        const before = { ...requestCounts }
        const sample = await timedTrial(browser, url, kind, count)
        if (i >= warmup) {
          sample.requests = Object.fromEntries(
            Object.entries(requestCounts).map(([route, total]) => [
              route,
              total - before[route],
            ])
          )
          timings[kind].push(sample)
        }
      }
    }
    for (let i = 0; i < memorySamples; i++) {
      for (const kind of i % 2
        ? implementations.toReversed()
        : implementations) {
        memory[kind].push(await memoryTrial(browser, cdp, url, kind, count))
      }
    }
    const pick = (observations, key) =>
      Object.fromEntries(
        implementations.map((kind) => [
          kind,
          observations[kind].map((row) => row[key]),
        ])
      )
    if (count === 1) {
      metrics.push(
        metric(
          "first-render",
          "First widget appears",
          "ms",
          "Insertion to Chromium Element Timing renderTime of the last row. Includes ts0 compilation, or Sucrase transformation, iframe asset requests and JavaScript module loading. Each trial starts with a loaded host in a fresh browser context.",
          pick(timings, "paint")
        )
      )
    }
    metrics.push(
      metric(
        `mount-${count}`,
        `Show ${widgets}`,
        "ms",
        "Insertion to a paint opportunity after all cards commit and all frame heights are applied. Measured using two requestAnimationFrame callbacks in a fresh context with a loaded host.",
        pick(timings, "mount")
      ),
      metric(
        `memory-${count}`,
        `JavaScript memory with ${widgets}`,
        "bytes",
        `Median of ${memorySamples} trials. Sums CDP JSHeapUsedSize after garbage collection, once per distinct host and child renderer isolate.`,
        pick(memory, "bytes")
      ),
      metric(
        `renderers-${count}`,
        `Rendering processes with ${widgets}`,
        "count",
        `Median of ${memorySamples} trials. CDP SystemInfo.getProcessInfo counts all browser renderers with one benchmark page open, including any spare renderers.`,
        pick(memory, "renderers")
      )
    )
    if (count === 50) {
      for (const compression of ["raw", "gzip"]) {
        metrics.push(
          metric(
            `scale-payload-${compression}`,
            `Bytes to load 50 widgets (${compression === "raw" ? "uncompressed" : "gzip"})`,
            "bytes",
            `Median of ${timedSamples} trials. Chromium fetched the scripts and styles again for each sandboxed frame in this test. An app can fetch the shared files once and embed them in each frame. Gzip is estimated from each file’s compressed size.`,
            scaledPayload(timings, byteBreakdown, compression)
          )
        )
      }
    }
  }
  await cdp.detach()

  console.log("Measuring updates and command delivery")
  const interaction = {
    ts0: await interactions(browser, url, "ts0"),
    iframe: await interactions(browser, url, "iframe"),
  }
  metrics.push(
    metric(
      "update",
      "Update the widget’s value",
      "ms",
      "Host data change to two requestAnimationFrame callbacks after the host sees the new height. New text verified. Includes the iframe resize reply and one paint opportunity.",
      { ts0: interaction.ts0.update, iframe: interaction.iframe.update }
    ),
    metric(
      "event",
      "Click to host handler",
      "us",
      "Chromium trace time from the approval click capture to verified host command delivery. A shared monotonic trace clock covers both documents.",
      {
        ts0: interaction.ts0.event,
        iframe: interaction.iframe.event,
      }
    ),
    metric(
      "glue",
      "Lines to connect the widget to the app",
      "lines",
      "Nonblank source lines, excluding full-line comments, in the host and iframe integration modules. Shared presentation and benchmark instrumentation excluded.",
      {
        ts0: await fileLines(["ts0-host.tsx", "ts0-browser.mjs"]),
        iframe: await fileLines([
          "frame-host.mjs",
          "frame-runtime.mjs",
          "frame-browser.mjs",
        ]),
      }
    )
  )

  console.log("Checking SSR and browser integration")
  const probes = {}
  for (const kind of implementations) {
    probes[kind] = await trial(browser, url, kind, 1, ({ context, page }) =>
      browserProbes(context, page, widgetDocument(page, kind))
    )
  }

  const results = {
    slug: "iframe",
    measuredAt: new Date().toISOString().slice(0, 10),
    environment: {
      os:
        platform() === "darwin"
          ? `macOS ${execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).trim()}`
          : `${platform()} ${release()}`,
      cpu: cpus()[0].model,
      node: process.version.slice(1),
      browser: `Chromium ${browser.version()}`,
    },
    versions: Object.fromEntries(
      [
        "@ts0/core",
        "@ts0/react",
        "react",
        "react-dom",
        "playwright",
        "esbuild",
        "sucrase",
      ].map((name) => {
        const ts0Package = name.startsWith("@ts0/")
        const { version } = require(
          ts0Package
            ? `../../packages/${name.split("/")[1]}/package.json`
            : `${name}/package.json`
        )
        return [name, version]
      })
    ),
    metrics,
    probes: describeProbes(ssr, probes),
    byteBreakdown,
  }
  await writeFile(
    new URL("results.json", import.meta.url),
    JSON.stringify(results, null, 2) + "\n"
  )
  console.log("Wrote results.json")
} finally {
  await browser.close()
  server.close()
}
