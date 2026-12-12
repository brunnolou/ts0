import type { Arg } from "@ts0/core"
import type { CompiledTsxView, ReactRegistry } from "@ts0/react"
import { untilAborted } from "./source-tools.js"
import type { ViewStyles } from "./view-refusal.js"
import type {
  LayoutAudit,
  LayoutIssue,
  PreviewAdapter,
  ViewportSize,
} from "./view-script.js"

type ViewLayoutInput = {
  readonly view: CompiledTsxView
  readonly data?: Arg
  /** Replaces the adapter's components. */
  readonly components?: ReactRegistry
  readonly styles?: ViewStyles
  /** Defaults to one 1280×800 viewport. */
  readonly viewports?: readonly ViewportSize[]
  readonly signal?: AbortSignal
}

// Issues per viewport. A saved write's result stays small.
const MAX_ISSUES = 20
const defaultViewports: readonly ViewportSize[] = [{ width: 1280, height: 800 }]

/** The host's viewports, checked, or the default one. */
function viewportList(viewports = defaultViewports) {
  if (
    viewports.length === 0 ||
    !viewports.every(({ width, height }) =>
      [width, height].every(
        (side) => Number.isInteger(side) && 0 < side && side <= 10_000
      )
    )
  ) {
    throw new TypeError(
      "View viewports must be one or more integer sizes from 1 to 10000."
    )
  }
  return viewports
}

// Names viewports as "375×800 and 1280×800".
function viewportNames(viewports: readonly ViewportSize[]) {
  return viewports
    .map(({ width, height }) => `${width}×${height}`)
    .join(" and ")
}

function errorOf(error: unknown) {
  return {
    code: "AUDIT_FAILED",
    message: error instanceof Error ? error.message : String(error),
  }
}

// An instanceId names an element only inside the session that is disposed.
function saved({ instanceId: _instanceId, ...issue }: LayoutIssue) {
  return issue
}

type Session = Awaited<ReturnType<PreviewAdapter["createSession"]>>

// Disposes a session without waiting, ignoring any failure.
function dispose(session: Session) {
  try {
    void Promise.resolve(session.dispose()).catch(() => {})
  } catch {
    // A synchronous disposal failure is ignored too.
  }
}

/**
 * Mounts a view in its initial state in one new preview session and audits
 * its layout at each viewport. A failure or an abort is reported in each
 * viewport's entry, never thrown. The session is disposed without waiting,
 * also when it arrives after an abort.
 */
async function auditViewLayout(
  preview: PreviewAdapter,
  { view, data, components, styles, viewports, signal }: ViewLayoutInput
): Promise<LayoutAudit[]> {
  const sizes = viewportList(viewports)
  let created: Promise<Session> | undefined
  let session: Session
  try {
    session = await untilAborted(
      () => (created = Promise.resolve(preview.createSession())),
      signal
    )
  } catch (error) {
    void created?.then(dispose, () => {})
    return sizes.map((viewport) => ({ viewport, error: errorOf(error) }))
  }
  const layout: LayoutAudit[] = []
  try {
    for (const viewport of sizes) {
      try {
        const mounted = await session.mount({
          view,
          viewport,
          ...(data !== undefined && { data }),
          ...(components && { components }),
          ...(styles && { styles }),
          ...(signal && { signal }),
        })
        const failed = mounted.ok ? mounted.errors[0] : mounted.error
        if (failed) {
          const { code, message } = failed
          layout.push({ viewport, error: { code, message } })
          continue
        }
        const audit = await session.auditLayout({
          maxIssues: MAX_ISSUES,
          ...(signal && { signal }),
        })
        layout.push({
          viewport,
          issues: audit.issues.map(saved),
          ...(audit.truncated && { truncated: true as const }),
        })
      } catch (error) {
        layout.push({ viewport, error: errorOf(error) })
      }
    }
  } finally {
    dispose(session)
  }
  return layout
}

export { auditViewLayout, viewportList, viewportNames }
export type { ViewLayoutInput }
