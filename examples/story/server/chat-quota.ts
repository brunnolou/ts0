import { BlobPreconditionFailedError, get, put } from "@vercel/blob"
import { z } from "zod"

const pathname = "story-chat-quota.json"
const dailyBudgetCents = 9000
// Reserve the full Luna context at long-context cache-write rates, capped output and two searches.
const perRequestBudgetCents = 30
const dailyLimit = Math.floor(dailyBudgetCents / perRequestBudgetCents)
const dayMs = 86_400_000
const quota = z.strictObject({
  day: z.int().nonnegative(),
  used: z.int().nonnegative(),
})

function hasChatQuotaStorage() {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN)
}

async function reserveChatRequest(signal: AbortSignal) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const stored = await get(pathname, {
      access: "private",
      useCache: false,
      abortSignal: signal,
    })
    const now = Date.now()
    const day = Math.floor(now / dayMs)
    if (stored && stored.statusCode !== 200) {
      throw new Error("Chat quota could not be read.")
    }
    let used = 0
    if (stored) {
      const state = quota.parse(await new Response(stored.stream).json())
      if (state.day > day) {
        throw new Error("Chat quota has invalid data.")
      }
      if (state.day === day) {
        used = state.used
      }
    }
    if (used >= dailyLimit) {
      return { retryAfter: Math.ceil(((day + 1) * dayMs - now) / 1000) }
    }
    try {
      await put(pathname, JSON.stringify({ day, used: used + 1 }), {
        access: "private",
        contentType: "application/json",
        abortSignal: signal,
        ...(stored && { allowOverwrite: true, ifMatch: stored.blob.etag }),
      })
      return { retryAfter: 0 }
    } catch (error) {
      if (stored && !(error instanceof BlobPreconditionFailedError)) {
        throw error
      }
    }
  }
  throw new Error("Chat quota could not be reserved.")
}

export { hasChatQuotaStorage, reserveChatRequest }
