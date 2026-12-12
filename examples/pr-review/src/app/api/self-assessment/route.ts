import { openai } from "@ai-sdk/openai"
import { generateText, Output } from "ai"
import { z } from "zod"
import {
  buildSelfAssessmentPrompt,
  selfAssessmentSchema,
} from "@/runtime/friction"
import type { FrictionEvent } from "@/runtime/friction"

const MAX_BODY_BYTES = 64 * 1024
const LIVE_TIMEOUT_MS = 20_000

const text = (max: number) => z.string().max(max)

// Only the fields the prompt reads. Each event is bounded.
const eventSchema = z.object({
  id: text(64),
  timestamp: z.number(),
  kind: z.enum([
    "tool_rejected",
    "stream_frame_error",
    "render_error",
    "compile_error",
    "budget_warning",
    "self_assessment",
  ]),
  toolName: text(64).optional(),
  errorCode: text(64).optional(),
  errorCategory: text(64).optional(),
  message: text(2000),
  line: z.number().int().nullable().optional(),
  column: z.number().int().nullable().optional(),
  attempt: z.number().int().optional(),
})

const requestSchema = z.object({
  events: z.array(eventSchema).max(50),
})

function json(body: unknown, status: number): Response {
  return Response.json(body, { status })
}

async function POST(request: Request): Promise<Response> {
  const key = process.env.OPENAI_API_KEY
  if (typeof key !== "string" || key.trim() === "") {
    return json(
      {
        error:
          "OPENAI_API_KEY is not configured. Self-assessment needs a live model.",
      },
      503
    )
  }
  const body = await request.text()
  if (body.length > MAX_BODY_BYTES) {
    return json({ error: "Payload exceeds 64 KiB limit." }, 413)
  }

  let raw: unknown
  try {
    raw = JSON.parse(body)
  } catch {
    return json({ error: "Request body is not valid JSON." }, 400)
  }
  const parsed = requestSchema.safeParse(raw)
  if (!parsed.success) {
    return json({ error: "Invalid friction events." }, 400)
  }

  try {
    const { output } = await generateText({
      model: openai(process.env.OPENAI_MODEL || "gpt-5.4"),
      prompt: buildSelfAssessmentPrompt(
        parsed.data.events satisfies readonly FrictionEvent[]
      ),
      output: Output.object({
        schema: selfAssessmentSchema,
        name: "ts0_self_assessment",
      }),
      maxRetries: 0,
      timeout: LIVE_TIMEOUT_MS,
    })
    return json(output, 200)
  } catch {
    return json({ error: "The self-assessment request failed." }, 502)
  }
}

export { POST }
