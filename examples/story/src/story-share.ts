import { z } from "zod"
import {
  decodeGzipLink,
  encodeGzipLink,
  storyFragmentPrefix,
} from "../../gzip-link.ts"

const storyLink = {
  prefix: storyFragmentPrefix,
  name: "story",
  maxBytes: 256 * 1024,
  sizeError: "This story exceeds the 256 KiB share limit.",
}

const snapshotSchema = z.strictObject({
  source: z.string().min(1),
  modules: z.record(z.string(), z.string()).optional(),
  state: z.record(z.string(), z.unknown()),
})

function makeStoryFragment(snapshot: {
  source: string
  moduleSources?: Readonly<Record<string, string>>
  state: Readonly<Record<string, unknown>>
}) {
  const { source, state, moduleSources } = snapshot
  const modules =
    moduleSources && Object.keys(moduleSources).length
      ? moduleSources
      : undefined
  return encodeGzipLink(JSON.stringify({ source, state, modules }), storyLink)
}

async function readStoryFragment(fragment: string) {
  const text = await decodeGzipLink(fragment, storyLink)
  try {
    return snapshotSchema.parse(JSON.parse(text))
  } catch {
    throw new Error("This link does not contain a valid Story Studio snapshot.")
  }
}

export { makeStoryFragment, readStoryFragment }
