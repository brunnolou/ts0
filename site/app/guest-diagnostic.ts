import type { SourceSpan } from "@ts0/core"

type GuestDiagnostic = {
  source: string
  message: string
  span?: SourceSpan
}

function guestDiagnostic(source: string, error: unknown): GuestDiagnostic {
  const details =
    error && typeof error === "object"
      ? (error as { message?: unknown; span?: SourceSpan })
      : undefined
  return {
    source,
    message:
      typeof details?.message === "string" ? details.message : String(error),
    span: details?.span,
  }
}

export { guestDiagnostic }
export type { GuestDiagnostic }
