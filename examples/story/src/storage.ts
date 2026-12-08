import type { UIMessage } from "ai"
import { z } from "zod"
import { createStory, emptyStorySource, maxRevisions } from "./story"
import type { Story } from "./story"
import { validateConversation } from "./tool-definitions"

const storageKey = "ts0-story"
const version = 6
type StoragePort = Pick<Storage, "getItem" | "setItem">

// Revision states stay unchecked here. A story admits one when it applies it.
const savedSchema = z
  .object({
    version: z.literal(version),
    history: z
      .array(
        z.strictObject({
          source: z.string(),
          modules: z.record(z.string(), z.string()).optional(),
          state: z.unknown(),
          message: z.string().optional(),
        })
      )
      .min(1)
      .max(maxRevisions),
    at: z.number().int().nonnegative(),
    stale: z.boolean(),
    messages: z.unknown(),
  })
  .refine(({ history, at }) => at < history.length)

async function restore(storage?: StoragePort) {
  try {
    const raw = JSON.parse(storage?.getItem(storageKey) ?? "null")
    const saved = savedSchema.safeParse(raw)
    if (saved.success) {
      const { history, at, stale } = saved.data
      const messages = (await validateConversation(saved.data.messages)) ?? []
      const { source, state, modules } = history[at]
      const savedHistory = { revisions: history, at, stale }
      const story = await createStory(
        source,
        state,
        savedHistory,
        modules
      ).catch(() => createStory(source, undefined, savedHistory, modules))
      return { story, messages }
    }
  } catch {
    // Storage can be disabled or a saved story can fail validation.
  }
  const story = await createStory().catch(() => createStory(emptyStorySource))
  return { story, messages: [] }
}

// Pass stale as true while a turn runs: the saved messages lack that turn,
// so they never saw what the model read or wrote during it.
function persist(
  storage: StoragePort | undefined,
  story: Story,
  messages: UIMessage[],
  stale = story.stale(true)
) {
  const { revisions, at } = story.read().history
  try {
    storage?.setItem(
      storageKey,
      JSON.stringify({
        version,
        history: revisions,
        at,
        stale,
        messages,
      })
    )
  } catch {
    // Keep the session usable when storage is disabled or full.
  }
}

export { persist, restore, storageKey }
