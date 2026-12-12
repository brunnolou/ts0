import type {
  AiTelemetryEvent,
  SummarizeBoundaryState,
  SummaryResult,
} from "./types.ts"

type SummaryContent = Pick<SummaryResult, "summary" | "bullets">
type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">
type ViewRevision = string | number
type SummarizeOptions = {
  readonly initialCredits?: number
  readonly maxCallsPerView?: number
  readonly storage?: StorageLike
  readonly fetcher?: (input: string, focus: string) => Promise<SummaryContent>
  readonly onAiEvent?: (event: AiTelemetryEvent) => void
}

const storageKey = "ts0:pr-review:summaries:v1"

class CreditLimitError extends Error {
  constructor(
    readonly code: "CREDIT_LIMIT" | "VIEW_CALL_LIMIT",
    message: string
  ) {
    super(message)
    this.name = "CreditLimitError"
  }
}

function normalizeFocus(focus: string): string {
  return focus.trim().replace(/\s+/g, " ").toLowerCase()
}

function simpleHash(text: string): string {
  let hash = 0xcbf29ce484222325n
  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index))
    hash = BigInt.asUintN(64, hash * 0x100000001b3n)
  }
  return hash.toString(16).padStart(16, "0")
}

function summaryCacheKey(focus: string, input: string): string {
  return simpleHash(JSON.stringify([normalizeFocus(focus), input]))
}

function readSummary(value: unknown): SummaryContent {
  if (
    typeof value !== "object" ||
    value === null ||
    !("summary" in value) ||
    typeof value.summary !== "string" ||
    !("bullets" in value) ||
    !Array.isArray(value.bullets) ||
    !Array.from(value.bullets).every((bullet) => typeof bullet === "string")
  ) {
    throw new Error("Invalid summary response.")
  }

  return { summary: value.summary, bullets: Object.freeze([...value.bullets]) }
}

async function fetchSummary(input: string, focus: string): Promise<unknown> {
  const response = await fetch("/api/summarize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input, focus }),
  })
  if (!response.ok) {
    throw new Error(`Summary request failed (HTTP ${response.status}).`)
  }
  return response.json()
}

function defaultStorage(): StorageLike | undefined {
  try {
    return globalThis.sessionStorage
  } catch {
    return undefined
  }
}

function readCache(
  storage: StorageLike | undefined
): Map<string, SummaryContent> {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(storageKey) ?? "[]")
    if (Array.isArray(saved)) {
      return new Map(
        saved.map((entry: unknown) => {
          if (
            !Array.isArray(entry) ||
            entry.length !== 2 ||
            typeof entry[0] !== "string"
          ) {
            throw new Error("Invalid summary cache entry.")
          }
          return [entry[0], readSummary(entry[1])]
        })
      )
    }
  } catch {
    // Storage may be unavailable or contain invalid data.
  }
  return new Map()
}

function createSummarizeBoundary({
  initialCredits = 10,
  maxCallsPerView = 3,
  storage = defaultStorage(),
  fetcher,
  onAiEvent,
}: SummarizeOptions = {}) {
  const requestSummary = fetcher ?? fetchSummary
  const cache = readCache(storage)
  const inFlight = new Map<string, Promise<SummaryContent>>()
  let creditsRemaining = initialCredits
  let view: { revision?: ViewRevision; calls: number } = { calls: 0 }
  let generation = 0

  function resetViewCalls(viewRevision: ViewRevision) {
    if (view.revision !== viewRevision) {
      view = { revision: viewRevision, calls: 0 }
    }
  }

  function result(
    content: SummaryContent,
    focus: string,
    cacheKey: string,
    cached: boolean
  ): SummaryResult {
    return {
      ...content,
      cached,
      creditsCharged: cached ? 0 : 1,
      focus,
      cacheKey,
    }
  }

  function getCached(focus: string, input: string): SummaryResult | undefined {
    const normalized = normalizeFocus(focus)
    const cacheKey = summaryCacheKey(normalized, input)
    const content = cache.get(cacheKey)
    if (content) {
      return result(content, normalized, cacheKey, true)
    }
  }

  async function summarize(
    input: string,
    focus: string,
    viewRevision: ViewRevision
  ): Promise<SummaryResult> {
    const timestamp = Date.now()
    const normalized = normalizeFocus(focus)
    const cacheKey = summaryCacheKey(normalized, input)
    resetViewCalls(viewRevision)

    function emit(cached: boolean, creditsCharged: number, errorCode?: string) {
      try {
        onAiEvent?.({
          timestamp,
          cacheKey,
          focus: normalized,
          cached,
          creditsCharged,
          durationMs: Date.now() - timestamp,
          ...(errorCode === undefined ? {} : { errorCode }),
        })
      } catch {
        // Telemetry does not affect the request or credit accounting.
      }
    }

    let shared = false
    try {
      const existing = cache.get(cacheKey)
      if (existing) {
        emit(true, 0)
        return result(existing, normalized, cacheKey, true)
      }

      const pending = inFlight.get(cacheKey)
      if (pending) {
        shared = true
        const content = await pending
        emit(true, 0)
        return result(content, normalized, cacheKey, true)
      }

      if (view.calls >= maxCallsPerView) {
        throw new CreditLimitError(
          "VIEW_CALL_LIMIT",
          "This view has reached its summary request limit."
        )
      }
      if (creditsRemaining <= 0) {
        throw new CreditLimitError(
          "CREDIT_LIMIT",
          "No summary credits remaining."
        )
      }

      const requestView = view
      const requestGeneration = generation
      creditsRemaining -= 1
      requestView.calls += 1

      const request = Promise.resolve()
        .then(() => requestSummary(input, normalized))
        .then(readSummary)
        .then((content) => {
          if (generation === requestGeneration) {
            cache.set(cacheKey, content)
            try {
              storage?.setItem(storageKey, JSON.stringify([...cache]))
            } catch {
              // The in-memory cache works without storage.
            }
          }
          return content
        })
        .catch((error: unknown) => {
          if (generation === requestGeneration) {
            creditsRemaining += 1
            requestView.calls -= 1
          }
          throw error
        })
        .finally(() => {
          if (inFlight.get(cacheKey) === request) {
            inFlight.delete(cacheKey)
          }
        })
      inFlight.set(cacheKey, request)

      const content = await request
      const summary = result(content, normalized, cacheKey, false)
      if (generation !== requestGeneration) {
        emit(false, 0)
        return { ...summary, creditsCharged: 0 }
      }
      emit(false, 1)
      return summary
    } catch (error) {
      const code =
        error instanceof CreditLimitError ? error.code : "REQUEST_FAILED"
      emit(shared, 0, code)
      throw error
    }
  }

  function resetAll() {
    generation += 1
    creditsRemaining = initialCredits
    view = { calls: 0 }
    cache.clear()
    inFlight.clear()
    try {
      storage?.removeItem(storageKey)
    } catch {
      // The in-memory state has already been reset.
    }
  }

  function getState(): SummarizeBoundaryState {
    return {
      creditsRemaining,
      initialCredits,
      maxCallsPerView,
      callsInCurrentView: view.calls,
      cacheSize: cache.size,
    }
  }

  return { summarize, resetViewCalls, resetAll, getState, getCached }
}

export {
  createSummarizeBoundary,
  CreditLimitError,
  normalizeFocus,
  simpleHash,
  summaryCacheKey,
}
