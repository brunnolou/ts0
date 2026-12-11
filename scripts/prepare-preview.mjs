import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

const site = [
  { source: "/(.*)", paths: ["/*"] },
  { source: "/((?!story(?:/|$)).*)", paths: ["/*"] },
  { source: "/story(/.*)?", paths: ["/story", "/story/*"], replaces: true },
]
const app = [
  { source: String.raw`/((?!(?:page|story)\.html$).*)`, paths: ["/*"] },
  { source: "/page.html", paths: ["/page", "/page.html"], replaces: true },
  { source: "/story.html", paths: ["/story", "/story.html"], replaces: true },
  { source: "/assets/(.*)", paths: ["/assets/*"] },
]

function previewHeaders(config, routes) {
  const sources = new Set(routes.map(({ source }) => source))
  if (config.headers.some(({ source }) => !sources.has(source))) {
    throw new Error("Update the Cloudflare Pages mapping for the Vercel routes")
  }

  const byPath = new Map()
  for (const { source, paths, replaces = false } of routes) {
    const rule = config.headers.find((rule) => rule.source === source)
    if (!rule) {
      throw new Error(`Missing Vercel header rule for ${source}`)
    }
    const lines = rule.headers.flatMap(({ key, value }) => {
      // Pages joins matching headers. Clear the broader rule on routes that
      // override a header before setting their policy on canonical and raw URLs.
      return [...(replaces ? [`  ! ${key}`] : []), `  ${key}: ${value}`]
    })
    for (const path of paths) {
      const existing = byPath.get(path) ?? []
      existing.push(...lines)
      byPath.set(path, existing)
    }
  }
  const wildcard = byPath.get("/*")
  if (wildcard) {
    wildcard.push("  X-Robots-Tag: noindex, nofollow")
  }
  return (
    Array.from(byPath, ([path, lines]) => [path, ...lines].join("\n")).join(
      "\n\n"
    ) + "\n"
  )
}

function preparePreview(root = new URL("../", import.meta.url)) {
  for (const [configPath, outputPath, routes] of [
    ["vercel.json", "site/dist/", site],
    ["examples/url-app/vercel.json", "examples/url-app/dist/", app],
  ]) {
    const config = JSON.parse(readFileSync(new URL(configPath, root), "utf8"))
    const output = new URL(outputPath, root)
    writeFileSync(new URL("_headers", output), previewHeaders(config, routes))
    writeFileSync(new URL("robots.txt", output), "User-agent: *\nDisallow: /\n")
    // A top-level 404 disables Pages' implicit SPA fallback for missing paths.
    const notFound = new URL("404.html", output)
    if (!existsSync(notFound)) {
      writeFileSync(
        notFound,
        "<!doctype html><title>Not found</title>Not found\n"
      )
    }
  }
  writeFileSync(new URL("examples/url-app/dist/_redirects", root), "/$ / 200\n")
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  preparePreview()
}

export { preparePreview }
