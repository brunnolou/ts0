import { once } from "node:events"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { chromium } from "playwright"

const html =
  '<!doctype html><meta charset="utf-8"><script type="module" src="/browser-runner.mjs"></script>'
const support = ["browser-runner", "cold", "quickjs-api", "warm", "workloads"]
const types = {
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
}
const policy = "script-src 'self'"

async function browserRun(assets, pricingJs, run) {
  const files = new Map(assets)
  files.set("pricing-source.mjs", `export default ${JSON.stringify(pricingJs)}`)
  await Promise.all(
    support.map(async (name) => {
      const file = `${name}.mjs`
      files.set(file, await readFile(new URL(file, import.meta.url)))
    })
  )

  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1")
    response.setHeader("Cache-Control", "no-store")
    response.setHeader("Cross-Origin-Opener-Policy", "same-origin")
    response.setHeader("Cross-Origin-Embedder-Policy", "require-corp")
    if (url.pathname === "/") {
      const csp = url.searchParams.get("csp")
      if (csp) {
        response.setHeader(
          "Content-Security-Policy",
          csp === "wasm" ? `${policy} 'wasm-unsafe-eval'` : policy
        )
      }
      response.setHeader("Content-Type", "text/html; charset=utf-8")
      response.end(html)
    } else {
      const file = files.get(url.pathname.slice(1))
      if (file) {
        response.setHeader("Content-Type", types[extname(url.pathname)])
        response.end(file)
      } else {
        response.writeHead(404).end()
      }
    }
  })

  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  try {
    const browser = await chromium.launch()
    try {
      async function sample(query, csp) {
        const page = await browser.newPage()
        const errors = []
        page.on("console", (message) => {
          if (message.type() === "error") {
            errors.push(message.text())
          }
        })
        page.on("pageerror", (error) => errors.push(String(error)))
        const url = new URL(`http://127.0.0.1:${server.address().port}/`)
        url.search = new URLSearchParams(query)
        if (csp) {
          url.searchParams.set("csp", csp)
        }
        try {
          await page.goto(url.href)
          await page.waitForFunction(
            () => globalThis.spikeResult !== undefined,
            undefined,
            {
              timeout: 15_000,
            }
          )
          return {
            ...(await page.evaluate(() => globalThis.spikeResult)),
            errors,
          }
        } finally {
          await page.close()
        }
      }
      return await run(sample, browser.version())
    } finally {
      await browser.close()
    }
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

export { browserRun, policy }
