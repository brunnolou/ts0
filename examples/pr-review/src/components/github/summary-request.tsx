"use client"

import { createContext, useContext, useEffect } from "react"
import type { ReactNode } from "react"

type SummaryRequestInput = {
  readonly id: string
  readonly focus: string
  readonly files?: readonly string[]
  readonly input?: string
}

type SummaryRequests = {
  /** False while a view streams as a preview: nothing is fetched then. */
  readonly enabled: boolean
  readonly epoch?: string
  readonly request: (req: SummaryRequestInput) => void
}

type SummaryRequestProps = SummaryRequestInput & {
  /** What to show while the summary loads, such as a skeleton. */
  readonly children?: ReactNode
}

const disabled: SummaryRequests = { enabled: false, request: () => {} }

/** Host-provided summary reads. Without a provider, nothing is requested. */
const SummaryRequestsContext = createContext<SummaryRequests>(disabled)

/**
 * Asks the host for a summary once it mounts in a live view, without
 * blocking its siblings. It renders only its children; the host shows the
 * result where it chooses.
 */
function SummaryRequest({
  id,
  focus,
  files,
  input,
  children,
}: SummaryRequestProps) {
  const { enabled, epoch, request } = useContext(SummaryRequestsContext)
  // A stable key, so a new array with the same files does not refetch.
  const key = JSON.stringify([id, focus, files ?? null, input ?? null])

  useEffect(() => {
    if (!enabled) {
      return
    }
    const [reqId, reqFocus, reqFiles, reqInput] = JSON.parse(key) as [
      string,
      string,
      string[] | null,
      string | null,
    ]
    request({
      id: reqId,
      focus: reqFocus,
      ...(reqFiles ? { files: reqFiles } : {}),
      ...(reqInput !== null ? { input: reqInput } : {}),
    })
  }, [enabled, epoch, request, key])

  return <>{children}</>
}

export { SummaryRequest, SummaryRequestsContext }
export type { SummaryRequestInput, SummaryRequestProps, SummaryRequests }
