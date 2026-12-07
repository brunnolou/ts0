import { normalizeDomEvent } from "@ts0/dom"
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react"
import {
  createBrowserTriage,
  makeTurn,
  replayTriage,
  type RecordedTurn,
  type ReplayRow,
  type TriageInput,
  type TriageState,
} from "./dom/triage-scope"
import type { ViewData } from "./guests/programs"
import type { CatalogCommand } from "@ts0/react"
import type { catalog } from "./catalog/workbench-catalog"

function triageData(data: ViewData): TriageInput {
  return {
    event: null,
    rows: data.rows.map(({ id, risk, slaRemainingMin }) => ({
      id,
      risk,
      slaRemainingMin,
    })),
    selectedId: data.selectedId,
  }
}

function useTriage(
  pane: RefObject<HTMLElement | null>,
  data: ViewData,
  renderedQueue: React.ReactNode,
  source: string,
  onCommand: (command: CatalogCommand<typeof catalog>) => void,
  inspect: () => void
) {
  const [announcement, setAnnouncement] = useState("")
  const [layout, setLayout] = useState<TriageState>()
  const [turnCount, setTurnCount] = useState(0)
  const [replay, setReplay] = useState<ReplayRow[]>()
  const [error, setError] = useState<unknown>()
  const records = useRef<RecordedTurn[]>([])
  const turn =
    useRef<
      (
        input: TriageInput,
        kind?: "init" | "resize" | "async-result",
        preventDefault?: () => void
      ) => void
    >(null)
  const latest = useRef(triageData(data))

  useEffect(() => {
    const node = pane.current
    if (!node) {
      return
    }
    const runtime = createBrowserTriage(node, setAnnouncement)
    records.current = []
    setTurnCount(0)
    setReplay(undefined)
    setError(undefined)
    const program = runtime.compileController(source)
    turn.current = (input, kind, preventDefault) => {
      try {
        const visibleIds = new Set(input.rows.map(({ id }) => id))
        const buttons = new Map<string, HTMLButtonElement>()
        for (const element of node.querySelectorAll<HTMLButtonElement>(
          "[data-incident-id]"
        )) {
          const id = element.dataset.incidentId
          if (id && visibleIds.has(id)) {
            buttons.set(id, element)
          }
        }
        runtime.syncRows(buttons)
        const record = runtime.run(
          program,
          makeTurn(input.event, kind, preventDefault),
          {
            ...input,
            rows: input.rows.filter(({ id }) => buttons.has(id)),
          }
        )
        records.current = [...records.current.slice(-59), record]
        setTurnCount(records.current.length)
        setLayout(record.snapshot.state)
        for (const { type, id } of record.snapshot.effects) {
          if (type !== "clearFilters" && !buttons.has(id)) {
            continue
          }
          if (type === "clearFilters") {
            onCommand({ type })
          } else {
            onCommand({
              type: type === "inspectIncident" ? "selectIncident" : type,
              payload: { id },
            })
          }
          if (type === "inspectIncident") {
            inspect()
          }
        }
        setError(undefined)
      } catch (failure) {
        setError(failure)
      }
    }
    const cleanup = runtime.observeResize("triage", () =>
      turn.current?.(latest.current, "resize")
    )
    turn.current(latest.current, "init")
    return () => {
      cleanup()
      runtime.dispose()
      turn.current = null
    }
  }, [pane, source, onCommand, inspect])

  useEffect(() => {
    latest.current = triageData(data)
    turn.current?.(latest.current, "async-result")
  }, [data, renderedQueue])

  function handleKey(event: KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented) {
      return
    }
    const target =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-incident-id]")
        : null
    if (!target && event.target !== event.currentTarget) {
      return
    }
    const input = {
      ...latest.current,
      selectedId: target?.dataset.incidentId ?? latest.current.selectedId,
      event: normalizeDomEvent(event.nativeEvent, { boundNode: pane.current }),
    }
    turn.current?.(input, undefined, () => event.preventDefault())
  }

  function runReplay() {
    try {
      setReplay(replayTriage(source, records.current))
    } catch (failure) {
      setError(failure)
    }
  }

  return {
    announcement,
    error,
    handleKey,
    layout,
    replay,
    runReplay,
    turnCount,
  }
}

export { triageData, useTriage }
