import { useEffect, useRef, useState } from "react"
import type { ImportRef } from "@ts0/core"
import {
  describeError,
  presets,
  runPreset,
  type Preset,
} from "./guests/presets"
import { slotLabels, slots, type Slot } from "./guests/sources"
import type { TriageInput } from "./dom/triage-scope"

type EditorTarget = Slot | "rank" | "dom"
type Accepted = {
  imports: readonly ImportRef[]
  compileMs?: number
  executionMs?: number
}
type EditorResult =
  | { accepted: Accepted }
  | { error: unknown; compileMs?: number; executionMs?: number }
type PresetResult = { preset: Preset; error?: unknown }

function duration(ms: number) {
  return ms < 1 ? `${Math.round(ms * 1_000)} µs` : `${ms.toFixed(2)} ms`
}

function Diagnostic({ error }: { error: unknown }) {
  const info = describeError(error)
  return (
    <div className="diagnostic">
      <strong>{info.code}</strong>
      <span>
        {info.family} / {info.category}
        {info.span
          ? ` · ${info.span.line}:${info.span.column}`
          : " · Source location unavailable"}
      </span>
      <p>{info.message}</p>
    </div>
  )
}

function ImportPills({ imports }: { imports: readonly ImportRef[] }) {
  return imports.length ? (
    <ul className="imports" aria-label="Program imports">
      {imports.map(({ module, name }) => (
        <li key={JSON.stringify([module, name])}>
          {module} / {name}
        </li>
      ))}
    </ul>
  ) : (
    <p className="muted">No host imports</p>
  )
}

function Lab({
  open,
  onClose,
  sources,
  apply,
  reset,
  triage,
}: {
  open: boolean
  onClose: () => void
  sources: Record<EditorTarget, string>
  apply: (target: EditorTarget, source: string) => EditorResult
  reset: (target: EditorTarget) => string
  triage: TriageInput
}) {
  const panel = useRef<HTMLDialogElement>(null)
  const [target, setTarget] = useState<EditorTarget>("queue")
  const [drafts, setDrafts] = useState<Partial<Record<EditorTarget, string>>>(
    {}
  )
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<EditorResult>()
  const [presetResult, setPresetResult] = useState<PresetResult>()
  const latestApply = useRef(apply)
  const draft = drafts[target]

  useEffect(() => {
    latestApply.current = apply
  }, [apply])
  useEffect(() => {
    const dialog = panel.current
    if (!dialog) {
      return
    }
    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])
  useEffect(() => {
    if (!open || !pending || draft === undefined) {
      return
    }
    const timer = setTimeout(() => {
      setPending(false)
      setResult(latestApply.current(target, draft))
    }, 220)
    return () => clearTimeout(timer)
  }, [draft, open, pending, target])

  function checkPreset(preset: Preset) {
    try {
      runPreset(preset, triage)
      setPresetResult({ preset })
    } catch (error) {
      setPresetResult({ preset, error })
    }
  }

  return (
    <dialog
      ref={panel}
      className="lab"
      aria-labelledby="lab-title"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <header className="lab-header">
        <div>
          <h2 id="lab-title">Code &amp; sandbox</h2>
          <p>Edit the TypeScript behind the workbench.</p>
        </div>
        <button
          className="button button--secondary"
          type="button"
          onClick={onClose}
        >
          Close
        </button>
      </header>
      <div className="lab-content">
        <section aria-label="Guest editor">
          <div className="lab-controls">
            <label>
              Guest program
              <select
                value={target}
                onChange={(event) => {
                  const next = event.target.value as EditorTarget
                  setTarget(next)
                  setPending(false)
                  setResult(
                    latestApply.current(next, drafts[next] ?? sources[next])
                  )
                }}
              >
                {slots.map((id) => (
                  <option value={id} key={id}>
                    {slotLabels[id]} (TSX)
                  </option>
                ))}
                <option value="rank">Risk formula (TS)</option>
                <option value="dom">DOM controller (TS)</option>
              </select>
            </label>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => {
                const source = reset(target)
                setDrafts((value) => ({ ...value, [target]: source }))
                setPending(false)
                setResult(latestApply.current(target, source))
              }}
            >
              Restore source
            </button>
          </div>
          <textarea
            spellCheck={false}
            aria-label="Guest source"
            value={draft ?? sources[target]}
            onChange={(event) => {
              const value = event.target.value
              setDrafts((current) => ({ ...current, [target]: value }))
              setPending(true)
              setResult(undefined)
            }}
          />
          <div className="editor-status" aria-live="polite">
            {result && "error" in result ? (
              <>
                <Diagnostic error={result.error} />
                <p className="muted">
                  Last accepted program stays live.{" "}
                  {result.compileMs !== undefined &&
                    `Compile ${duration(result.compileMs)}.`}{" "}
                  {result.executionMs !== undefined &&
                    `Run ${duration(result.executionMs)}.`}
                </p>
              </>
            ) : result && "accepted" in result ? (
              <>
                <p className="code-line">
                  {result.accepted.compileMs !== undefined &&
                  result.accepted.executionMs !== undefined
                    ? `Compile ${duration(result.accepted.compileMs)} · Run ${duration(result.accepted.executionMs)}`
                    : "Using the current evaluation"}
                </p>
                <ImportPills imports={result.accepted.imports} />
              </>
            ) : pending ? (
              <p className="muted">Validating draft…</p>
            ) : (
              <button
                type="button"
                className="button button--secondary"
                onClick={() =>
                  setResult(latestApply.current(target, sources[target]))
                }
              >
                Validate &amp; inspect imports
              </button>
            )}
          </div>
        </section>
        <section className="sandbox" aria-labelledby="sandbox-title">
          <h3 id="sandbox-title">Break the Sandbox</h3>
          <p>
            Run a rejection fixture against the same interpreter and policies.
          </p>
          <div className="preset-list">
            {(["core", "react", "dom"] as const).map((packageName) => (
              <div key={packageName}>
                <p className="code-line">@ts0/{packageName}</p>
                <div className="stack stack--wrap">
                  {presets
                    .filter(({ target }) => target === packageName)
                    .map((preset) => (
                      <button
                        type="button"
                        key={preset.label}
                        className="button button--secondary"
                        onClick={() => checkPreset(preset)}
                      >
                        {preset.label}
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </div>
          {presetResult && (
            <div className="preset-result" aria-live="polite">
              <p className="code-line">
                {presetResult.preset.label} ·{" "}
                {presetResult.error !== undefined &&
                describeError(presetResult.error).code ===
                  presetResult.preset.code
                  ? "Rejected as expected"
                  : "Unexpected result"}
              </p>
              {presetResult.error !== undefined && (
                <Diagnostic error={presetResult.error} />
              )}
              <details>
                <summary>Fixture source</summary>
                <pre>{presetResult.preset.source}</pre>
              </details>
            </div>
          )}
        </section>
      </div>
    </dialog>
  )
}

export { Diagnostic, duration, ImportPills, Lab }
export type { EditorResult, EditorTarget }
