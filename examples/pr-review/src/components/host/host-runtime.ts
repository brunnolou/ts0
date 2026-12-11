import { createFrictionCollector } from "@/runtime/friction"
import type { FrictionCollector } from "@/runtime/friction"
import { DEFAULT_PRESET_ID, getPresetById } from "@/runtime/presets"
import { createSummarizeBoundary } from "@/runtime/summarize-boundary"
import type { AiTelemetryEvent, SummarizeBoundaryState } from "@/runtime/types"
import { createPrViewStore } from "@/runtime/view-store"
import type { PrViewStore } from "@/runtime/view-store"

const maxAiEvents = 20

type AiSnapshot = {
  /** Newest first. */
  readonly events: readonly AiTelemetryEvent[]
  readonly boundary: SummarizeBoundaryState
}

type AiTelemetry = {
  subscribe(listener: () => void): () => void
  getSnapshot(): AiSnapshot
  /** Refill credits and drop the summary cache and recent events. */
  reset(): void
}

/** Everything the host shell owns: the view, its summaries and friction. */
type HostRuntime = {
  readonly store: PrViewStore
  readonly friction: FrictionCollector
  readonly ai: AiTelemetry
}

function createHostRuntime(): HostRuntime {
  const listeners = new Set<() => void>()
  let events: readonly AiTelemetryEvent[] = []
  const boundary = createSummarizeBoundary({
    onAiEvent(event) {
      events = [event, ...events].slice(0, maxAiEvents)
      emit()
    },
  })
  let snapshot: AiSnapshot = { events, boundary: boundary.getState() }

  function emit() {
    snapshot = { events, boundary: boundary.getState() }
    for (const listener of listeners) {
      listener()
    }
  }

  const preset = getPresetById(DEFAULT_PRESET_ID)
  const store = createPrViewStore({
    source: preset.source,
    presetId: preset.id,
    boundary,
  })

  return {
    store,
    friction: createFrictionCollector(),
    ai: {
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      getSnapshot: () => snapshot,
      reset() {
        boundary.resetAll()
        events = []
        store.resetSummaries()
        emit()
      },
    },
  }
}

export { createHostRuntime }
export type { AiSnapshot, AiTelemetry, HostRuntime }
