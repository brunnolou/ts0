import { expect, it } from "vitest"
import { encodeGzipLink, storyFragmentPrefix } from "../../gzip-link.ts"
import { makeStoryFragment, readStoryFragment } from "../src/story-share"

const source = "export function View() { return <p>Relatório 🐡</p> }"
const state = { year: 2024, zones: ["Harbor"] }

it("round trips the source and state in a gzip fragment", async () => {
  const payload = { source, state, messages: ["private chat"] }
  const fragment = await makeStoryFragment(payload)
  expect(fragment).toMatch(/^#=s1\.[\w-]+$/)
  expect(await readStoryFragment(fragment)).toEqual({ source, state })
})

it("rejects invalid snapshots and oversized gzip output", async () => {
  const largeLink = {
    prefix: storyFragmentPrefix,
    name: "test",
    maxBytes: 512 * 1024,
    sizeError: "Too large",
  }
  const oversized = await encodeGzipLink("x".repeat(256 * 1024 + 1), largeLink)
  await expect(readStoryFragment(oversized)).rejects.toThrow(/256 KiB/)
  const invalid = await encodeGzipLink(
    JSON.stringify({ source, state, recipes: [] }),
    largeLink
  )
  await expect(readStoryFragment(invalid)).rejects.toThrow(
    /valid Story Studio snapshot/
  )
  await expect(readStoryFragment("#=s1.invalid")).rejects.toThrow()
})
