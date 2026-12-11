import assert from "node:assert/strict"
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import { preparePreview } from "./prepare-preview.mjs"

test("Pages headers and robots policy match both preview projects", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "ts0-preview-"))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const root = pathToFileURL(temp + "/")
  function stage(configPath, outputPath) {
    const config = readFileSync(new URL("../" + configPath, import.meta.url))
    mkdirSync(new URL(outputPath, root), { recursive: true })
    writeFileSync(new URL(configPath, root), config)
    return Object.fromEntries(
      JSON.parse(config).headers.map(({ source, headers }) => [source, headers])
    )
  }
  const site = stage("vercel.json", "site/dist/")
  const app = stage("examples/url-app/vercel.json", "examples/url-app/dist/")
  writeFileSync(new URL("site/dist/404.html", root), "Site 404")

  preparePreview(root)

  function headers(path) {
    return Object.fromEntries(
      readFileSync(new URL(path + "_headers", root), "utf8")
        .trimEnd()
        .split("\n\n")
        .map((block) => {
          const [route, ...lines] = block.split("\n")
          return [route, lines.map((line) => line.trim())]
        })
    )
  }
  function lines(entries, replace = false) {
    return entries.flatMap(({ key, value }) =>
      replace ? [`! ${key}`, `${key}: ${value}`] : [`${key}: ${value}`]
    )
  }
  const noindex = "X-Robots-Tag: noindex, nofollow"
  assert.deepEqual(headers("site/dist/"), {
    "/*": [
      ...lines(site["/(.*)"]),
      ...lines(site["/((?!story(?:/|$)).*)"]),
      noindex,
    ],
    "/story": lines(site["/story(/.*)?"], true),
    "/story/*": lines(site["/story(/.*)?"], true),
  })
  const sharedStoryCsp = app["/story.html"].find(
    ({ key }) => key === "Content-Security-Policy"
  )?.value
  assert.match(
    sharedStoryCsp,
    /style-src 'self' https:\/\/fonts\.googleapis\.com\/css2/
  )
  assert.match(
    sharedStoryCsp,
    /font-src 'self' https:\/\/fonts\.gstatic\.com\/s\//
  )
  assert.deepEqual(headers("examples/url-app/dist/"), {
    "/*": [...lines(app[String.raw`/((?!(?:page|story)\.html$).*)`]), noindex],
    "/page": lines(app["/page.html"], true),
    "/page.html": lines(app["/page.html"], true),
    "/story": lines(app["/story.html"], true),
    "/story.html": lines(app["/story.html"], true),
    "/assets/*": lines(app["/assets/(.*)"]),
  })
  for (const path of ["site/dist/", "examples/url-app/dist/"]) {
    assert.equal(
      readFileSync(new URL(path + "robots.txt", root), "utf8"),
      "User-agent: *\nDisallow: /\n"
    )
  }
  assert.equal(
    readFileSync(new URL("site/dist/404.html", root), "utf8"),
    "Site 404"
  )
  assert.match(
    readFileSync(new URL("examples/url-app/dist/404.html", root), "utf8"),
    /<title>Not found<\/title>/
  )
  assert.equal(
    readFileSync(new URL("examples/url-app/dist/_redirects", root), "utf8"),
    "/$ / 200\n"
  )
})
