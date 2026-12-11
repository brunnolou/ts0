import { describe, expect, it, vi } from "vitest"
import { mockPr } from "../src/data/mock-pr.ts"
import { generateMockSummary } from "../src/data/mock-summaries.ts"
import {
  createSummarizeBoundary,
  CreditLimitError,
  normalizeFocus,
  simpleHash,
  summaryCacheKey,
} from "../src/runtime/summarize-boundary.ts"

const response = { summary: "Checkout uses credits.", bullets: ["Cap added."] }

function makeFetcher() {
  return vi.fn(async (_input: string, _focus: string) => response)
}

function makeStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  }
}

function deferredSummary() {
  let resolve!: (value: typeof response) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<typeof response>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

describe("mock PR", () => {
  it("has the expected categories and matching unified diff counts", () => {
    expect(mockPr.number).toBe(418)
    expect(mockPr.files).toHaveLength(14)
    expect(mockPr.changedFiles).toBe(mockPr.files.length)
    expect(new Set(mockPr.files.map((file) => file.path)).size).toBe(14)
    for (const [category, count] of Object.entries({
      ui: 4,
      logic: 2,
      tests: 5,
      noise: 3,
    })) {
      expect(
        mockPr.files.filter((file) => file.category === category)
      ).toHaveLength(count)
    }

    let totalAdditions = 0
    let totalDeletions = 0
    for (const file of mockPr.files) {
      const hunks = file.patch.split(/\n(?=@@ )/)
      let additions = 0
      let deletions = 0
      for (const hunk of hunks) {
        const [header, ...lines] = hunk.split("\n")
        const ranges = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@$/.exec(header)
        expect(ranges, file.path).not.toBeNull()
        const added = lines.filter((line) => line.startsWith("+")).length
        const removed = lines.filter((line) => line.startsWith("-")).length
        const context = lines.filter((line) => line.startsWith(" ")).length
        expect(added + removed + context).toBe(lines.length)
        expect(removed + context).toBe(Number(ranges?.[1] ?? 1))
        expect(added + context).toBe(Number(ranges?.[2] ?? 1))
        additions += added
        deletions += removed
      }

      expect(file.additions, file.path).toBe(additions)
      expect(file.deletions, file.path).toBe(deletions)
      totalAdditions += additions
      totalDeletions += deletions
    }

    expect(mockPr.additions).toBe(totalAdditions)
    expect(mockPr.deletions).toBe(totalDeletions)
    const lockfile = mockPr.files.find(
      (file) => file.path === "package-lock.json"
    )
    expect(lockfile?.patch.split("\n").length).toBeGreaterThanOrEqual(100)
  })

  it("round-trips through JSON without losing data", () => {
    expect(JSON.parse(JSON.stringify(mockPr))).toStrictEqual(mockPr)
  })
})

describe("offline summaries", () => {
  const input = JSON.stringify(mockPr)

  it("describes the CTA and credit states for product/design", () => {
    const { summary, bullets } = generateMockSummary(input, "Product design")
    expect(summary).toContain("Activate usage plan")
    expect(bullets.join(" ")).toMatch(/PricingBanner\.tsx.*CreditBadge\.tsx/)
    expect(bullets.join(" ")).toContain("hard cap")
  })

  it("highlights billing consistency and database permissions for security", () => {
    const { summary, bullets } = generateMockSummary(
      input,
      "Security / billing"
    )
    expect(summary).toContain("hard cap")
    expect(bullets.join(" ")).toMatch(/billing\.ts.*idempotency.*WITH CHECK/)
  })

  it("distinguishes test coverage from gaps", () => {
    const { bullets } = generateMockSummary(input, "Test checklist")
    expect(bullets.join(" ")).toMatch(
      /billing\.test\.ts.*concurrent.*checkout\.spec\.ts/
    )
  })

  it("uses only the recognized parts of general input", () => {
    const style = generateMockSummary("src/styles/checkout.css", "general")
    const billing = generateMockSummary("src/server/billing.ts", "general")
    expect(style.summary).toContain("Checkout")
    expect(billing.summary).toContain("Billing")
    expect(generateMockSummary(input, "general").bullets).toHaveLength(3)
    expect(generateMockSummary(input, "general")).toEqual(
      generateMockSummary(input, "general")
    )
  })
})

describe("summarize boundary", () => {
  it("normalizes focus and hashes the focus/input pair", () => {
    expect(normalizeFocus("  Product\t Design ")).toBe("product design")
    expect(simpleHash("input")).toBe(simpleHash("input"))
    expect(summaryCacheKey("  Product ", "input")).toBe(
      summaryCacheKey("product", "input")
    )
    expect(summaryCacheKey("product", "other")).not.toBe(
      summaryCacheKey("product", "input")
    )
    expect(summaryCacheKey("billing", "input")).not.toBe(
      summaryCacheKey("product", "input")
    )
  })

  it("charges once on a miss, then serves hits before checking limits", async () => {
    const fetcher = makeFetcher()
    const onAiEvent = vi.fn()
    const boundary = createSummarizeBoundary({
      initialCredits: 1,
      maxCallsPerView: 1,
      fetcher,
      onAiEvent,
    })

    expect(await boundary.summarize("diff", " Product ", 1)).toMatchObject({
      cached: false,
      creditsCharged: 1,
      focus: "product",
    })
    expect(await boundary.summarize("diff", "product", 1)).toMatchObject({
      cached: true,
      creditsCharged: 0,
    })
    expect(boundary.getCached("PRODUCT", "diff")).toMatchObject({
      cached: true,
      cacheKey: summaryCacheKey("product", "diff"),
    })
    expect(boundary.getState()).toMatchObject({
      creditsRemaining: 0,
      callsInCurrentView: 1,
      cacheSize: 1,
    })
    expect(fetcher).toHaveBeenCalledExactlyOnceWith("diff", "product")
    expect(
      onAiEvent.mock.calls.map(([event]) => [
        event.cached,
        event.creditsCharged,
      ])
    ).toEqual([
      [false, 1],
      [true, 0],
    ])
  })

  it("restores cached content from session storage", async () => {
    const storage = makeStorage()
    const fetcher = makeFetcher()
    const first = createSummarizeBoundary({ storage, fetcher })
    await first.summarize("diff", "test", 1)

    const restored = createSummarizeBoundary({ storage, fetcher })
    expect(await restored.summarize("diff", "test", 1)).toMatchObject({
      ...response,
      cached: true,
      creditsCharged: 0,
    })
    expect(restored.getState()).toMatchObject({
      creditsRemaining: 10,
      callsInCurrentView: 0,
      cacheSize: 1,
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it("posts to the default route and refunds invalid responses", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ summary: "Missing bullets" }))
      .mockResolvedValueOnce(Response.json(response))
    try {
      const boundary = createSummarizeBoundary({ storage: makeStorage() })
      await expect(boundary.summarize("route diff", " UX ", 1)).rejects.toThrow(
        "Invalid summary response."
      )
      expect(boundary.getState()).toMatchObject({
        creditsRemaining: 10,
        callsInCurrentView: 0,
        cacheSize: 0,
      })
      await expect(
        boundary.summarize("route diff", " UX ", 1)
      ).resolves.toMatchObject(response)
      expect(fetch).toHaveBeenLastCalledWith("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: "route diff", focus: "ux" }),
      })
    } finally {
      fetch.mockRestore()
    }
  })

  it("keeps the in-memory cache when storage throws", async () => {
    const unavailable = () => {
      throw new Error("storage unavailable")
    }
    const boundary = createSummarizeBoundary({
      fetcher: makeFetcher(),
      storage: {
        getItem: unavailable,
        setItem: unavailable,
        removeItem: unavailable,
      },
    })
    await boundary.summarize("diff", "", 1)
    expect(boundary.getCached("", "diff")?.cached).toBe(true)
    boundary.resetAll()
    expect(boundary.getState().cacheSize).toBe(0)
  })

  it("limits uncached calls per view and resets on a new revision", async () => {
    const boundary = createSummarizeBoundary({ fetcher: makeFetcher() })

    for (const input of ["a", "b", "c"]) {
      await boundary.summarize(input, "", "first")
    }
    boundary.resetViewCalls("first")
    const rejected = boundary.summarize("d", "", "first")
    await expect(rejected).rejects.toBeInstanceOf(CreditLimitError)
    await expect(rejected).rejects.toMatchObject({ code: "VIEW_CALL_LIMIT" })

    await boundary.summarize("d", "", "second")
    expect(boundary.getState().callsInCurrentView).toBe(1)
    boundary.resetViewCalls("third")
    expect(boundary.getState().callsInCurrentView).toBe(0)
  })

  it("rejects misses when no credits remain", async () => {
    const fetcher = makeFetcher()
    const onAiEvent = vi.fn()
    const boundary = createSummarizeBoundary({
      initialCredits: 0,
      fetcher,
      onAiEvent,
    })

    await expect(boundary.summarize("diff", "", 1)).rejects.toMatchObject({
      code: "CREDIT_LIMIT",
    })
    expect(fetcher).not.toHaveBeenCalled()
    expect(onAiEvent).toHaveBeenCalledWith(
      expect.objectContaining({ errorCode: "CREDIT_LIMIT", creditsCharged: 0 })
    )
  })

  it("deduplicates concurrent requests even after reserving the last credit", async () => {
    const pending = deferredSummary()
    const fetcher = vi.fn(() => pending.promise)
    const boundary = createSummarizeBoundary({ initialCredits: 1, fetcher })
    const first = boundary.summarize("diff", "security", 1)
    const second = boundary.summarize("diff", " Security ", 1)
    expect(boundary.getState()).toMatchObject({
      creditsRemaining: 0,
      callsInCurrentView: 1,
    })

    pending.resolve(response)
    await expect(first).resolves.toMatchObject({
      cached: false,
      creditsCharged: 1,
    })
    await expect(second).resolves.toMatchObject({
      cached: true,
      creditsCharged: 0,
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it("refunds credit and the view slot after a failure, allowing a retry", async () => {
    const fetcher = makeFetcher().mockRejectedValueOnce(new Error("offline"))
    const boundary = createSummarizeBoundary({
      initialCredits: 1,
      maxCallsPerView: 1,
      fetcher,
    })

    await expect(boundary.summarize("diff", "", 1)).rejects.toThrow("offline")
    expect(boundary.getState()).toMatchObject({
      creditsRemaining: 1,
      callsInCurrentView: 0,
      cacheSize: 0,
    })
    await expect(boundary.summarize("diff", "", 1)).resolves.toMatchObject({
      creditsCharged: 1,
    })
  })

  it("clears persisted and in-memory state when reset", async () => {
    const storage = makeStorage()
    const fetcher = makeFetcher()
    const boundary = createSummarizeBoundary({ storage, fetcher })
    await boundary.summarize("diff", "", 1)

    boundary.resetAll()
    expect(boundary.getState()).toEqual({
      creditsRemaining: 10,
      initialCredits: 10,
      maxCallsPerView: 3,
      callsInCurrentView: 0,
      cacheSize: 0,
    })
    expect(boundary.getCached("", "diff")).toBeUndefined()
    expect(
      createSummarizeBoundary({ storage, fetcher }).getCached("", "diff")
    ).toBeUndefined()
  })

  it("keeps an old request from overwriting state after reset", async () => {
    const stale = deferredSummary()
    const fresh = deferredSummary()
    const fetcher = makeFetcher()
      .mockReturnValueOnce(stale.promise)
      .mockReturnValueOnce(fresh.promise)
    const boundary = createSummarizeBoundary({ fetcher })
    const oldRequest = boundary.summarize("diff", "", 1)
    boundary.resetAll()
    const newRequest = boundary.summarize("diff", "", 1)

    stale.resolve(response)
    await oldRequest
    expect(boundary.getCached("", "diff")).toBeUndefined()
    const duplicate = boundary.summarize("diff", "", 1)
    fresh.resolve({ ...response, summary: "Fresh summary." })
    await expect(newRequest).resolves.toMatchObject({ creditsCharged: 1 })
    await expect(duplicate).resolves.toMatchObject({ creditsCharged: 0 })
    expect(boundary.getCached("", "diff")?.summary).toBe("Fresh summary.")
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it("refunds a failed request without freeing a newer view's slot", async () => {
    const old = deferredSummary()
    const fetcher = makeFetcher().mockReturnValueOnce(old.promise)
    const boundary = createSummarizeBoundary({ fetcher })
    const request = boundary.summarize("old", "", 1)
    await boundary.summarize("new", "", 2)

    old.reject(new Error("offline"))
    await expect(request).rejects.toThrow("offline")
    expect(boundary.getState()).toMatchObject({
      creditsRemaining: 9,
      callsInCurrentView: 1,
    })
  })
})
