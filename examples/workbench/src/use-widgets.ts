import { useEffect, useRef, useState } from "react"
import {
  healWidgets,
  isSlot,
  streamWidgets,
  type HealTrace,
  type SlotViews,
  type ViewData,
} from "./guests/programs"
import type { Slot } from "./guests/sources"

type Mode = "operate" | "stream" | "heal"

function useWidgets(
  mode: Mode,
  runId: number,
  sources: Record<Slot, string>,
  data: ViewData,
  speed: number
) {
  const snapshot = useRef({ sources, data, speed })
  const [delivery, setDelivery] = useState<{
    runId: number
    views: SlotViews
    errors: Partial<Record<Slot, unknown>>
    trace: HealTrace[]
  }>()
  useEffect(() => {
    snapshot.current = { sources, data, speed }
  }, [sources, data, speed])
  useEffect(() => {
    if (mode === "operate") {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const { sources, data, speed } = snapshot.current
    const update = (
      apply: (
        session: NonNullable<typeof delivery>
      ) => NonNullable<typeof delivery>
    ) => {
      if (!signal.aborted) {
        setDelivery((current) =>
          apply(
            current?.runId === runId
              ? current
              : { runId, views: {}, errors: {}, trace: [] }
          )
        )
      }
    }
    async function run() {
      if (mode === "stream") {
        for await (const event of streamWidgets(sources, data, speed, signal)) {
          if (event.type === "layout") {
            continue
          }
          const { id } = event
          if (!isSlot(id)) {
            continue
          }
          if (event.type === "section") {
            update((state) => ({
              ...state,
              views: {
                ...state.views,
                [id]: {
                  source: sources[id],
                  view: event.view,
                  accepted: { data, tree: event.tree },
                },
              },
            }))
          } else {
            update((state) => ({
              ...state,
              errors: { ...state.errors, [id]: event.error },
            }))
          }
        }
      } else {
        const result = await healWidgets(sources, data, {
          onTrace: (trace) =>
            update((state) => ({ ...state, trace: [...state.trace, trace] })),
          onWidget: (id, widget) =>
            update((state) => ({
              ...state,
              views: { ...state.views, [id]: widget },
            })),
          delay: Math.floor(speed / 2),
          signal,
        })
        update((state) => ({
          ...state,
          errors: Object.fromEntries(result.errors),
        }))
      }
    }
    void run().catch((error: unknown) =>
      update((state) => ({
        ...state,
        errors: { ...state.errors, kpis: error },
      }))
    )
    return () => controller.abort()
  }, [mode, runId])
  return delivery?.runId === runId && mode !== "operate" ? delivery : undefined
}

export { useWidgets }
export type { Mode }
