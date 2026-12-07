import {
  evaluateSlot,
  formatRenderError,
  renderFailure,
} from "./compile-view.js"
import {
  CatalogError,
  validateSlotIds,
  withAbort,
  type AcceptedSlot,
  type CatalogConfig,
  type DashboardResolveOptions,
  type DashboardResolveResult,
  type RenderErrorInfo,
} from "./types.js"

const aborted: RenderErrorInfo = Object.freeze({
  code: "ABORTED",
  category: "stream",
  message: "Widget generation was aborted.",
})

async function resolveDashboardSlots<C extends CatalogConfig>(
  options: DashboardResolveOptions<C>
): Promise<DashboardResolveResult<C>> {
  const slots = Object.freeze([...validateSlotIds(options.slots)])
  const maxAttempts = options.maxAttempts ?? 2
  const { signal } = options
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
    throw new CatalogError(
      "INVALID_CATALOG_INPUT",
      "maxAttempts must be a positive integer."
    )
  }
  options.onEvent?.({ type: "layout", slots })
  const results = await Promise.all(
    slots.map(async (id) => {
      function fail(attempt: number, error: RenderErrorInfo) {
        options.onEvent?.({ type: "widget-error", id, attempt, error })
        return { id, error }
      }

      let feedback: RenderErrorInfo | undefined
      for (let attempt = 1; ; attempt++) {
        if (signal?.aborted) {
          return fail(attempt, aborted)
        }
        let source: string
        try {
          source = await withAbort(signal, () =>
            options.generate({ id, attempt, feedback, signal })
          )
        } catch {
          return fail(attempt, signal?.aborted ? aborted : renderFailure)
        }
        if (signal?.aborted) {
          return fail(attempt, aborted)
        }

        let output: AcceptedSlot<C>
        try {
          output = await evaluateSlot(id, source, options, options.data, signal)
        } catch (error) {
          if (signal?.aborted) {
            return fail(attempt, aborted)
          }
          feedback = Object.freeze(formatRenderError(error))
          if (attempt === maxAttempts) {
            return fail(attempt, feedback)
          }
          options.onEvent?.({
            type: "widget-retry",
            id,
            attempt,
            error: feedback,
          })
          continue
        }
        if (signal?.aborted) {
          return fail(attempt, aborted)
        }
        options.onEvent?.({ type: "widget", id, attempt, ...output })
        return { id, output }
      }
    })
  )

  const resolved: DashboardResolveResult<C>["resolved"] = new Map()
  const errors: DashboardResolveResult["errors"] = new Map()
  for (const result of results) {
    if ("output" in result) {
      resolved.set(result.id, result.output)
    } else {
      errors.set(result.id, result.error)
    }
  }
  return { slots, resolved, errors }
}

export { resolveDashboardSlots }
