import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { POST } from "../src/app/api/summarize/route.ts"
import { generateMockSummary } from "../src/data/mock-summaries.ts"

const input = "src/lib/billing.ts\nsrc/components/CheckoutDrawer.tsx"

function post(body: string): Promise<Response> {
  return POST(
    new Request("http://localhost/api/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    })
  )
}

describe("POST /api/summarize (offline)", () => {
  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "")
    vi.stubEnv("PR_REVIEW_OFFLINE", "1")
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("returns a focus-appropriate mock summary", async () => {
    const response = await post(
      JSON.stringify({ input, focus: "Security risks", simulateDelayMs: 0 })
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toEqual({
      ...generateMockSummary(input, "Security risks"),
      mode: "mock",
    })
    expect(body.summary).toMatch(/hard cap/)
    expect(body.bullets.length).toBeGreaterThan(0)
  })

  it("varies the summary with the focus", async () => {
    const security = await (
      await post(
        JSON.stringify({ input, focus: "security", simulateDelayMs: 0 })
      )
    ).json()
    const tests = await (
      await post(
        JSON.stringify({ input, focus: "test plan", simulateDelayMs: 0 })
      )
    ).json()
    expect(security.summary).not.toBe(tests.summary)
    expect(tests.summary).toMatch(/tests cover/)
  })

  it("applies the default delay when none is passed", async () => {
    vi.useFakeTimers()
    try {
      let settled = false
      const pending = post(JSON.stringify({ input, focus: "ux" })).then(
        (response) => {
          settled = true
          return response
        }
      )
      await vi.advanceTimersByTimeAsync(200)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(60)
      expect((await pending).status).toBe(200)
    } finally {
      vi.useRealTimers()
    }
  })

  it("rejects a body over 16 KiB with 413 before parsing", async () => {
    const response = await post("x".repeat(16_385))
    expect(response.status).toBe(413)
    expect(await response.json()).toEqual({
      error: "Payload exceeds 16 KiB limit.",
    })
  })

  it("counts UTF-8 bytes, not characters", async () => {
    // 6_000 three-byte characters are 18_000 bytes but only 6_000 chars.
    const body = JSON.stringify({ input: "€".repeat(6_000), focus: "ux" })
    expect(body.length).toBeLessThan(16_384)
    const response = await post(body)
    expect(response.status).toBe(413)
  })

  it("accepts a body of exactly 16 KiB", async () => {
    const prefix = '{"focus":"ux","simulateDelayMs":0,"input":"'
    const suffix = '"}'
    const body =
      prefix + "a".repeat(16_384 - prefix.length - suffix.length) + suffix
    expect(new TextEncoder().encode(body).byteLength).toBe(16_384)
    const response = await post(body)
    // Valid size, but input exceeds 15_000 characters.
    expect(response.status).toBe(400)
  })

  it("returns 400 for invalid JSON", async () => {
    const response = await post("{not json")
    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe(
      "Request body is not valid JSON."
    )
  })

  it.each([
    ["missing focus", { input }],
    ["missing input", { focus: "ux" }],
    ["empty input", { input: "", focus: "ux" }],
    ["focus too long", { input, focus: "x".repeat(301) }],
    ["negative delay", { input, focus: "ux", simulateDelayMs: -1 }],
    ["delay too long", { input, focus: "ux", simulateDelayMs: 1001 }],
    ["fractional delay", { input, focus: "ux", simulateDelayMs: 1.5 }],
  ])("returns 400 for %s", async (_name, body) => {
    const response = await post(JSON.stringify(body))
    expect(response.status).toBe(400)
    const json = await response.json()
    expect(json.error).toBe("Invalid request body.")
    expect(json.issues.length).toBeGreaterThan(0)
  })

  it("returns 400 for a non-object body", async () => {
    expect((await post("null")).status).toBe(400)
    expect((await post("[]")).status).toBe(400)
  })
})

describe("POST /api/summarize (live configured)", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it("falls back to the mock summary when the model call fails", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-test")
    vi.stubEnv("PR_REVIEW_OFFLINE", "")
    const fetchMock = vi.fn(async () => new Response("boom", { status: 500 }))
    vi.stubGlobal("fetch", fetchMock)
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      const response = await post(JSON.stringify({ input, focus: "security" }))
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        ...generateMockSummary(input, "security"),
        mode: "fallback",
      })
      expect(fetchMock).toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it.each([
    ["", "", "gpt-6-luna"],
    ["gpt-5.4", "", "gpt-5.4"],
    ["gpt-5.4", "gpt-5-mini", "gpt-5-mini"],
  ])(
    "sends model %s / %s with low reasoning",
    async (model, summary, expected) => {
      vi.stubEnv("OPENAI_API_KEY", "sk-test")
      vi.stubEnv("PR_REVIEW_OFFLINE", "")
      vi.stubEnv("OPENAI_MODEL", model)
      vi.stubEnv("OPENAI_SUMMARY_MODEL", summary)
      const fetchMock = vi.fn(async () => new Response("boom", { status: 400 }))
      vi.stubGlobal("fetch", fetchMock)
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      try {
        await post(JSON.stringify({ input, focus: "security" }))
        const [, init] = fetchMock.mock.calls[0] as unknown as [
          unknown,
          RequestInit,
        ]
        const body = JSON.parse(init.body as string)
        expect(body.model).toBe(expected)
        expect(body.reasoning).toMatchObject({ effort: "low" })
      } finally {
        warn.mockRestore()
      }
    }
  )

  it("stays offline when PR_REVIEW_OFFLINE is 1 even with a key", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-test")
    vi.stubEnv("PR_REVIEW_OFFLINE", "1")
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const response = await post(
      JSON.stringify({ input, focus: "ux", simulateDelayMs: 0 })
    )
    expect((await response.json()).mode).toBe("mock")
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
