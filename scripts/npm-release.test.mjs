import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { publishRelease, releaseMatchesMain } from "./npm-release.mjs"

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "ts0-npm-release-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return ["core", "react"].map((name) => {
    const tarball = join(dir, `ts0-${name}.tgz`)
    writeFileSync(tarball, "")
    return {
      spec: `@ts0/${name}@0.3.0-beta.1`,
      tarball,
      published: false,
      latest: false,
    }
  })
}

test("a failed upload leaves latest in place and the retry skips uploaded versions", (t) => {
  const release = fixture(t)
  const calls = []
  const npm = (args) => calls.push(args)

  assert.throws(() => {
    publishRelease(release, (args) => {
      npm(args)
      if (args[1] === release[1].tarball) {
        throw new Error("upload failed")
      }
    })
  }, /upload failed/)
  assert.deepEqual(
    calls.map(([command]) => command),
    ["publish", "publish"]
  )

  calls.length = 0
  release[0].published = true
  publishRelease(release, npm)
  assert.deepEqual(calls, [
    ["publish", release[1].tarball, "--access", "public", "--tag", "beta"],
    ["dist-tag", "add", release[0].spec, "latest"],
    ["dist-tag", "add", release[1].spec, "latest"],
  ])
})

test("the retry promotes only the tags still missing after an interrupted promotion", (t) => {
  const release = fixture(t)
  release[0].published = release[0].latest = release[1].published = true
  const calls = []
  publishRelease(release, (args) => calls.push(args))
  assert.deepEqual(calls, [["dist-tag", "add", release[1].spec, "latest"]])
})

test("a missing tarball prevents every upload", (t) => {
  const release = fixture(t)
  rmSync(release[1].tarball)
  assert.throws(() => publishRelease(release, () => assert.fail()), {
    code: "ENOENT",
  })
})

test("a tested release can be retried after more changes land on main", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ts0-npm-release-git-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "user.name=Release Test",
        "-c",
        "user.email=release@example.test",
        ...args,
      ],
      { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    ).trim()
  const version = "0.3.0-beta.1"
  const path = "package.json"
  const commitVersion = (manifest, message) => {
    writeFileSync(join(cwd, path), JSON.stringify(manifest))
    git("add", path)
    git("commit", "-qm", message)
    return git("rev-parse", "HEAD")
  }

  git("init", "-q", "-b", "main")
  const previous = commitVersion(
    { version: "0.3.0-beta.0" },
    "Previous release"
  )
  const release = commitVersion({ version }, "Version packages")
  const nextChange = commitVersion({ version, exports: "." }, "Change exports")
  const nextRelease = commitVersion(
    { version: "0.3.0-beta.2" },
    "Version again"
  )
  git("checkout", "-q", "--detach", release)

  git("fetch", "-q", ".", nextChange)
  assert.equal(releaseMatchesMain([{ path, version }], cwd), true)
  git("fetch", "-q", ".", nextRelease)
  assert.equal(releaseMatchesMain([{ path, version }], cwd), false)
  git("fetch", "-q", ".", previous)
  assert.equal(releaseMatchesMain([{ path, version }], cwd), false)
})
