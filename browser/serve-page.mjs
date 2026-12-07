import { once } from "node:events"
import { readdir, readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, firefox, webkit } from "playwright"

const policy = "default-src 'none'; script-src 'self'"
const root = fileURLToPath(new URL("../", import.meta.url))
const coreDist = new URL("../packages/core/dist/", import.meta.url)
const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>ts0 browser checks</title>
    <script src="/csp-events.js"></script>
  </head>
  <body>
    <main id="root"></main>
    <script src="/entry.js" type="module"></script>
  </body>
</html>`
const watchCsp = `
window.cspViolations = []
document.addEventListener("securitypolicyviolation", (event) => {
  window.cspViolations.push({
    directive: event.effectiveDirective,
    blockedURI: event.blockedURI,
    targetId: event.target.id ?? null,
  })
})
`

async function runInBrowsers(entry, run) {
  const { outputFiles } = await build({
    absWorkingDir: root,
    entryPoints: [entry],
    alias: {
      "@ts0/core": "/core/index.js",
      "@ts0/core/async": "/core/async.js",
      "@ts0/core/durable": "/core/durable.js",
      "@ts0/core/source": "/core/source.js",
      "@ts0/react": "./packages/react/dist/index.js",
    },
    external: ["/core/*"],
    nodePaths: [
      fileURLToPath(new URL("../packages/react/node_modules", import.meta.url)),
    ],
    define: { "process.env.NODE_ENV": '"production"' },
    bundle: true,
    format: "esm",
    target: "es2022",
    write: false,
  })

  // Serve the built entries and their shared chunks as native ESM.
  const scripts = new Map([
    ["/entry.js", outputFiles[0].contents],
    ["/csp-events.js", watchCsp],
  ])
  for (const file of await readdir(coreDist)) {
    if (file.endsWith(".js")) {
      scripts.set(`/core/${file}`, await readFile(new URL(file, coreDist)))
    }
  }

  const server = createServer((request, response) => {
    response.setHeader("Content-Security-Policy", policy)
    if (request.url === "/") {
      response.setHeader("Content-Type", "text/html; charset=utf-8")
      response.end(html)
    } else if (scripts.has(request.url)) {
      response.setHeader("Content-Type", "text/javascript; charset=utf-8")
      response.end(scripts.get(request.url))
    } else {
      response.writeHead(404).end()
    }
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const url = `http://127.0.0.1:${server.address().port}/`

  const results = []
  const failures = []
  try {
    for (const engine of [chromium, firefox, webkit]) {
      const name = engine.name()
      try {
        const browser = await engine.launch()
        try {
          const page = await browser.newPage()
          const version = browser.version()
          const result = await run(page, url, name, version)
          results.push({ name, version, result })
        } finally {
          await browser.close()
        }
      } catch (cause) {
        failures.push(new Error(`${name} browser run failed`, { cause }))
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, "Browser runs failed")
  }
  return results
}

export { runInBrowsers }
