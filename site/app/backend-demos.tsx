"use client"

import { useLayoutEffect, useRef, useState } from "react"
import type { Append } from "@ts0/core/durable"
import type { LabExample } from "./examples"
import {
  control,
  delay,
  panel,
  panelHeading,
  Stage,
  type Run,
} from "./lab-stage"

const accounts = [
  { name: "Relay Systems", alerts: 5, blockers: 0 },
  { name: "Fieldwork", alerts: 7, blockers: 1 },
  { name: "Orbit Studio", alerts: 4, blockers: 3 },
]
function SortDemo({ example }: { example: LabExample }) {
  const [ordered, setOrdered] = useState(accounts)
  const table = useRef<HTMLTableElement>(null)
  const old = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    for (const row of table.current?.tBodies[0]?.rows ?? []) {
      const previous = old.current.get(row.dataset.name!)
      if (
        previous !== undefined &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        row.animate(
          [
            {
              transform: `translateY(${previous - row.getBoundingClientRect().top}px)`,
            },
            { transform: "translateY(0)" },
          ],
          { duration: 500, easing: "cubic-bezier(.16,1,.3,1)" }
        )
      }
    }
    old.current.clear()
  }, [ordered])
  async function run({ source, signal, ts0 }: Run) {
    const { compile } = await import("@ts0/core")
    signal.throwIfAborted()
    const rule = ts0("Compile", () => compile(source))
    const result = ts0("Call", () => rule.call("prioritize", [accounts]))
    if (!Array.isArray(result)) {
      throw new Error("Expected an account list")
    }
    const seen = new Set<string>()
    const next = result.map((value) => {
      const name =
        value && typeof value === "object" && "name" in value
          ? value.name
          : undefined
      const account = accounts.find((a) => a.name === name)
      if (!account || seen.has(account.name)) {
        throw new Error("Expected unique accounts from the input list")
      }
      seen.add(account.name)
      return account
    })
    for (const row of table.current?.tBodies[0]?.rows ?? []) {
      old.current.set(row.dataset.name!, row.getBoundingClientRect().top)
    }
    setOrdered(next)
  }
  return (
    <Stage
      example={example}
      run={run}
      reset={(fromEditor) => {
        if (!fromEditor) {
          setOrdered(accounts)
        }
      }}
    >
      <div className={panel}>
        <h5 className={panelHeading}>Account queue</h5>
        <table
          ref={table}
          aria-label="Account queue"
          className="w-full border-collapse text-left text-xs sm:text-sm"
        >
          <thead className="bg-face text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-normal">Account</th>
              <th className="px-2 py-2 text-right font-normal">Alerts</th>
              <th className="px-3 py-2 text-right font-normal">Blockers</th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((a) => (
              <tr
                data-name={a.name}
                key={a.name}
                className="border-t border-rule bg-paper"
              >
                <th scope="row" className="px-3 py-3.5 text-left font-medium">
                  {a.name}
                </th>
                <td className="px-2 text-right font-mono">{a.alerts}</td>
                <td className="px-3 text-right font-mono text-accent">
                  {a.blockers}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Stage>
  )
}

function AwaitDemo({ example }: { example: LabExample }) {
  const [price, setPrice] = useState<number | null>(null)
  const [waiting, setWaiting] = useState(false)
  const [weightKg, setWeightKg] = useState(4)
  const [locked, setLocked] = useState(false)
  const order = { id: "1042", weightKg }
  async function run({ source, signal, line, ts0, host }: Run) {
    try {
      const [{ currentCallSpan }, { compileAsync }] = await Promise.all([
        import("@ts0/core"),
        import("@ts0/core/async"),
      ])
      signal.throwIfAborted()
      const task = ts0("Compile", () =>
        compileAsync(source, {
          effects: {
            "app:shipping": {
              getQuote: (_ctx, order) =>
                host(async () => {
                  line(currentCallSpan()?.line ?? 0)
                  setWaiting(true)
                  await delay(1200, signal)
                  if (
                    !order ||
                    typeof order !== "object" ||
                    !("weightKg" in order) ||
                    typeof order.weightKg !== "number"
                  ) {
                    throw new Error("Invalid order weight")
                  }
                  return { priceCents: order.weightKg * 310 }
                }),
            },
          },
        })
      )
      const result = await ts0("Call", () =>
        task.call("quote", [order], { signal })
      )
      signal.throwIfAborted()
      if (typeof result !== "number") {
        throw new Error("Expected a shipping price")
      }
      setWaiting(false)
      line(0)
      await delay(450, signal)
      setPrice(result)
    } finally {
      if (!signal.aborted) {
        setLocked(false)
        setWaiting(false)
      }
    }
  }
  return (
    <Stage
      example={example}
      run={run}
      footer={
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
          <span className="text-sm font-semibold">Host call</span>
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
            <div className="flex gap-1.5">
              <dt className="text-muted">Guest</dt>
              <dd data-guest-state>
                {waiting
                  ? "Paused at await"
                  : price !== null
                    ? "Returned"
                    : locked
                      ? "Running"
                      : "Ready"}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-muted">Host reply</dt>
              <dd className="font-mono tabular-nums">
                {waiting
                  ? "Pending"
                  : price !== null
                    ? JSON.stringify({ priceCents: price })
                    : "None"}
              </dd>
            </div>
          </dl>
        </div>
      }
      reset={(fromEditor) => {
        if (!fromEditor) {
          setPrice(null)
        }
        setLocked(true)
        setWaiting(false)
      }}
    >
      <div className={panel}>
        <h5 className={panelHeading}>Shipment #1042</h5>
        <div className="space-y-3 px-4 py-4">
          <div className="flex items-center justify-between gap-3 text-sm">
            <label htmlFor="parcel-weight">Parcel weight</label>
            <select
              id="parcel-weight"
              className="border border-rule bg-face px-2 py-1 font-mono text-sm text-ink"
              disabled={locked}
              value={weightKg}
              onChange={(event) => {
                setPrice(null)
                setWeightKg(Number(event.target.value))
              }}
            >
              {[1, 4, 8].map((kg) => (
                <option key={kg} value={kg}>
                  {kg} kg
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-h-7 items-center justify-between gap-3 border-t border-rule pt-3 text-sm">
            <span>Shipping</span>
            <span aria-live="polite" className="flex items-center gap-2.5">
              {price !== null ? (
                <strong className="font-mono text-sm font-medium text-accent">
                  {`€${(price / 100).toFixed(2)}`}
                </strong>
              ) : waiting ? (
                <span className="text-xs text-muted">Requesting quote</span>
              ) : (
                <span className="text-xs text-muted">Ready to quote</span>
              )}
              {waiting && (
                <span
                  aria-hidden="true"
                  data-pending
                  className="h-5 w-16 bg-rule motion-safe:animate-pulse"
                />
              )}
            </span>
          </div>
        </div>
      </div>
    </Stage>
  )
}

type Journal = {
  manifest: unknown
  receipts: Parameters<Append>[0]["record"][]
}
type Vote = { approved: boolean; comment: string }

function ExecutionJournal({
  journal,
  payload,
}: {
  journal: Journal | null
  payload: Vote | null
}) {
  return (
    <div aria-label="Execution journal" role="group">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <span className="text-sm font-semibold">Execution journal</span>
        {journal ? (
          <ol className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
            {[
              <>
                Manifest <code>deploy("R42")</code>
              </>,
              ...journal.receipts.map((receipt) =>
                receipt[0] === "effect" ? (
                  <>
                    Reply <code>{receipt[2]}()</code>
                  </>
                ) : (
                  <>
                    Terminal <code>{receipt[0]}</code>
                  </>
                )
              ),
            ].map((record, index) => (
              <li key={index} className="flex gap-1.5">
                <span className="font-mono tabular-nums text-muted">
                  {index + 1}
                </span>
                <span>{record}</span>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
      {payload ? (
        <div className="mt-2 flex flex-wrap gap-x-1.5 text-xs">
          <p className="text-muted">Incoming approval payload</p>
          <pre className="whitespace-pre-wrap break-all bg-transparent p-0 font-mono text-xs text-ink">
            <code>{JSON.stringify(payload)}</code>
          </pre>
        </div>
      ) : null}
      <p className="mt-2 text-xs leading-relaxed text-muted">
        The manifest pins the code, inputs and grants. Each completed host call
        adds its reply. This page stores the journal in memory. In production,
        the backend persists it between activations.
      </p>
      {journal ? (
        <details className="mt-2 text-xs">
          <summary className="w-fit cursor-pointer font-medium">
            View journal JSON
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all border border-rule bg-paper p-3">
            <code>
              {JSON.stringify([journal.manifest, ...journal.receipts], null, 2)}
            </code>
          </pre>
        </details>
      ) : null}
    </div>
  )
}

function DurableDemo({ example }: { example: LabExample }) {
  const [status, setStatus] = useState("Ready for review")
  const [comment, setComment] = useState("")
  const [payload, setPayload] = useState<Vote | null>(null)
  const [journal, setJournal] = useState<Journal | null>(null)
  const [awaiting, setAwaiting] = useState(false)
  const deliver = useRef<((value: Vote) => void) | null>(null)
  async function run({ source, signal, line, ts0, host }: Run) {
    const [{ currentCallSpan }, { compileAsync }, { createRun, runDurable }] =
      await Promise.all([
        import("@ts0/core"),
        import("@ts0/core/async"),
        import("@ts0/core/durable"),
      ])
    signal.throwIfAborted()
    let vote: Vote | null = null
    const step = (status: string) =>
      host(async () => {
        signal.throwIfAborted()
        line(currentCallSpan()?.line ?? 0)
        setStatus(status)
        await delay(850, signal)
      })
    const task = ts0("Compile", () =>
      compileAsync(source, {
        effects: {
          "app:release": {
            request: async () => {
              await step("Requesting review")
            },
            approval: async (ctx) => {
              if (vote) {
                await step("Receiving decision")
                return vote
              }
              if (!("pending" in ctx)) {
                throw new Error("Approval requires a durable run")
              }
              host(() => line(currentCallSpan()?.line ?? 0))
              return ctx.pending
            },
            record: async () => {
              await step("Recording comment")
            },
            publish: async () => {
              await step("Publishing release")
              return "Release published"
            },
            hold: async () => {
              await step("Holding release")
              return "Release held"
            },
          },
        },
      })
    )
    const identity = { runId: "release-42", scope: "studio:v1" }
    const [manifest] = JSON.parse(
      ts0("Create run", () => createRun(task, "deploy", ["R42"], identity))
    )
    const receipts: Journal["receipts"] = []
    setPayload(null)
    setComment("")
    setJournal({ manifest, receipts: [] })
    // Persisting a record is the host's work, like a database write.
    const append: Append = ({ runId, expectedPosition, record }) =>
      host(async () => {
        if (
          signal.aborted ||
          runId !== identity.runId ||
          expectedPosition !== receipts.length
        ) {
          return false
        }
        receipts.push(record)
        setJournal({ manifest, receipts: [...receipts] })
        return true
      })
    const activate = (label: string) => {
      const snapshot = JSON.stringify([manifest, ...receipts])
      return ts0(label, () =>
        runDurable(task, {
          ...identity,
          journal: snapshot,
          append,
          signal,
        })
      )
    }
    const first = await activate("First activation")
    signal.throwIfAborted()
    if (first.status === "failed") {
      throw first.error
    }
    if (first.status === "done" && typeof first.value === "string") {
      setStatus(first.value)
      return
    }
    if (first.status !== "suspended") {
      throw new Error("Release did not suspend")
    }
    setStatus("Awaiting approval")
    setAwaiting(true)
    vote = await new Promise<Vote>((resolve, reject) => {
      const cancel = () => {
        deliver.current = null
        reject(signal.reason)
      }
      signal.addEventListener("abort", cancel, { once: true })
      deliver.current = (value) => {
        signal.removeEventListener("abort", cancel)
        deliver.current = null
        resolve(value)
      }
    })
    signal.throwIfAborted()
    setAwaiting(false)
    setPayload(vote)
    const final = await activate("Resume")
    signal.throwIfAborted()
    if (final.status === "failed") {
      throw final.error
    }
    if (final.status !== "done" || typeof final.value !== "string") {
      throw new Error("Release did not complete")
    }
    setStatus(final.value)
  }
  return (
    <Stage
      example={example}
      run={run}
      footer={<ExecutionJournal journal={journal} payload={payload} />}
      reset={(fromEditor) => {
        setAwaiting(false)
        if (!fromEditor) {
          setStatus("Starting workflow")
          setPayload(null)
          setJournal(null)
          setComment("")
        }
      }}
    >
      <div className={panel}>
        <h5 className={panelHeading}>Release R42</h5>
        <div className="space-y-4 p-4">
          <p aria-live="polite" className="text-xl font-medium tracking-tight">
            {status}
          </p>
          {awaiting ? (
            <div className="space-y-3 border-t border-rule pt-3">
              <label className="grid gap-1.5 text-xs text-muted">
                Review comment
                <input
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Optional"
                  className="w-full border border-rule bg-paper px-2.5 py-2 text-sm text-ink"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={control}
                  onClick={() => deliver.current?.({ approved: true, comment })}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className={control}
                  onClick={() =>
                    deliver.current?.({ approved: false, comment })
                  }
                >
                  Reject
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </Stage>
  )
}
export { SortDemo, AwaitDemo, DurableDemo }
