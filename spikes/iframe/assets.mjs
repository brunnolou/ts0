import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"
import { build } from "esbuild"
import { frameDocument } from "./frame-host.mjs"

const directory = fileURLToPath(new URL(".", import.meta.url))
const widgetSource = new URL("view.tsx", import.meta.url)
const built = (path) =>
  fileURLToPath(new URL(`../../packages/${path}`, import.meta.url))
const ts0Dist = {
  "@ts0/core": built("core/dist/index.js"),
  "@ts0/core/source": built("core/dist/source.js"),
  "@ts0/react": built("react/dist/index.js"),
}

async function bundle(entry, options = {}) {
  const { outputFiles } = await build({
    absWorkingDir: directory,
    entryPoints: [entry],
    alias: ts0Dist,
    jsx: "automatic",
    plugins: [
      {
        name: "generated-view-source",
        setup(build) {
          build.onLoad({ filter: /[/\\]view\.tsx$/ }, async () => ({
            contents: await readFile(widgetSource),
            loader: "text",
          }))
        },
      },
    ],
    minify: true,
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    write: false,
    ...options,
  })
  return outputFiles[0].contents
}

function documentFor(script) {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Widget benchmark</title>
<link rel="stylesheet" href="/widget.css">
<link rel="stylesheet" href="/host.css">
<div id="app"></div>
<script type="module" src="${script}"></script>
</html>`
}

async function compileAssets() {
  const [
    ts0Browser,
    frameBrowser,
    frameRuntime,
    widgetCss,
    hostCss,
    ts0Runtime,
    frameBridge,
    source,
  ] = await Promise.all([
    bundle("ts0-browser.mjs"),
    bundle("frame-browser.mjs"),
    bundle("frame-runtime.mjs"),
    bundle("widget.css"),
    bundle("host.css"),
    bundle("ts0-host.tsx", {
      // These catalog components and their stylesheet belong to the React host.
      external: ["react", "react/jsx-runtime", "./components.mjs"],
    }),
    bundle("frame-host.mjs"),
    readFile(widgetSource),
  ])
  const frameHtml = Buffer.from(frameDocument("http://127.0.0.1:4173"))
  return {
    routes: new Map([
      ["/ts0", documentFor("/ts0.js")],
      ["/iframe", documentFor("/iframe.js")],
      ["/ts0.js", ts0Browser],
      ["/iframe.js", frameBrowser],
      ["/frame-runtime.js", frameRuntime],
      ["/frame.css", widgetCss],
      ["/widget.css", widgetCss],
      ["/host.css", hostCss],
    ]),
    byteBreakdown: {
      ts0: { runtime: size(ts0Runtime), widget: size(source) },
      iframe: {
        hostBridge: size(frameBridge),
        frameRuntime: size(frameRuntime),
        frameCss: size(widgetCss),
        frameDocument: size(frameHtml),
        widget: size(source),
      },
    },
  }
}

function size(contents) {
  return {
    raw: contents.byteLength,
    gzip: gzipSync(contents, { level: 9 }).byteLength,
  }
}

export { compileAssets, ts0Dist }
