import { openai } from "@ai-sdk/openai"
import { generateText, Output } from "ai"
import { z } from "zod"
import { generateMockSummary } from "@/data/mock-summaries"

type SummaryMode = "live" | "fallback" | "mock"

const MAX_BODY_BYTES = 16_384
const DEFAULT_MOCK_DELAY_MS = 250
const LIVE_TIMEOUT_MS = 10_000

const requestSchema = z.object({
  input: z.string().min(1).max(15_000),
  focus: z.string().min(1).max(300),
  simulateDelayMs: z.number().int().min(0).max(1000).optional(),
})

const summarySchema = z.object({
  summary: z.string().min(1).max(600),
  bullets: z.array(z.string().min(1).max(400)).max(6),
})

const instructions = [
  "You summarize pull request diffs for a reviewer.",
  "Answer only from the supplied text. Never invent files or behavior.",
  "Return a one or two sentence summary and up to five short bullets.",
  "Each bullet names the file it is about and what the reviewer should verify.",
].join(" ")

function json(body: unknown, status: number): Response {
  return Response.json(body, { status })
}

/** Reads at most `limit + 1` bytes, so an oversized body is never buffered. */
async function readBoundedText(
  request: Request,
  limit: number
): Promise<string | null> {
  if (!request.body) {
    return ""
  }
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    total += value.byteLength
    if (total > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

function isLiveConfigured(): boolean {
  const key = process.env.OPENAI_API_KEY
  return (
    typeof key === "string" &&
    key.trim() !== "" &&
    process.env.PR_REVIEW_OFFLINE !== "1"
  )
}

async function summarizeLive(
  input: string,
  focus: string
): Promise<{ summary: string; bullets: string[] }> {
  const modelId =
    process.env.OPENAI_SUMMARY_MODEL || process.env.OPENAI_MODEL || "gpt-6-luna"
  const { output } = await generateText({
    model: openai(modelId),
    providerOptions: { openai: { reasoningEffort: "low" } },
    instructions,
    prompt: `Review focus: ${focus}\n\nPull request text:\n${input}`,
    output: Output.object({ schema: summarySchema, name: "pr_summary" }),
    maxRetries: 0,
    timeout: LIVE_TIMEOUT_MS,
  })
  return output
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function POST(request: Request): Promise<Response> {
  const text = await readBoundedText(request, MAX_BODY_BYTES)
  if (text === null) {
    return json({ error: "Payload exceeds 16 KiB limit." }, 413)
  }

  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return json({ error: "Request body is not valid JSON." }, 400)
  }

  const parsed = requestSchema.safeParse(raw)
  if (!parsed.success) {
    return json(
      {
        error: "Invalid request body.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      400
    )
  }

  const { input, focus, simulateDelayMs } = parsed.data

  if (isLiveConfigured()) {
    try {
      const result = await summarizeLive(input, focus)
      return json({ ...result, mode: "live" satisfies SummaryMode }, 200)
    } catch (error) {
      console.warn("[api/summarize] live summary failed, using fallback", error)
      return json(
        {
          ...generateMockSummary(input, focus),
          mode: "fallback" satisfies SummaryMode,
        },
        200
      )
    }
  }

  const delay = simulateDelayMs ?? DEFAULT_MOCK_DELAY_MS
  if (delay > 0) {
    await sleep(delay)
  }
  return json(
    {
      ...generateMockSummary(input, focus),
      mode: "mock" satisfies SummaryMode,
    },
    200
  )
}

export { POST }
