import { createHash, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { setTimeout as delay } from "node:timers/promises"
import { compileAsync } from "../../packages/core/dist/async.js"
import { createRun, runDurable } from "../../packages/core/dist/durable.js"
import { fileStore } from "./store.mjs"

const source = readFileSync(new URL("./task.ts0", import.meta.url), "utf8")
const [action, directory, argument] = process.argv.slice(2)
if (!directory) {
  throw new Error(
    "Use init, wake, approve, deny, edit, or status followed by a store directory."
  )
}
const store = fileStore(directory)
const fixedTime = process.env.DURABLE_APPROVAL_NOW
const now = () => (fixedTime === undefined ? Date.now() : Number(fixedTime))
const reviewer = "demo-reviewer"
const build = createHash("sha256")
for (const path of [
  import.meta.url,
  import.meta.resolve("./store.mjs"),
  import.meta.resolve("../../packages/core/dist/async.js"),
  import.meta.resolve("../../packages/core/dist/durable.js"),
]) {
  const bytes = readFileSync(new URL(path))
  build.update(`${bytes.length}:`).update(bytes)
}
const runtime = [
  process.version,
  process.versions.v8,
  process.versions.icu,
  process.versions.unicode,
  process.platform,
  process.arch,
].join("/")
const scope = `document-demo:${reviewer}:policy-v1:${runtime}:${build.digest("hex")}`
const leaseDuration = 30_000
const approvalDuration = 60_000
const input = ["intro"]
const token = randomUUID()

function owns(state) {
  return state.lease?.token === token && state.lease.until > now()
}

function assertOwner(state, context) {
  if (!owns(state) || state.runId !== context.runId) {
    throw new Error("Active run ownership is required.")
  }
}

function assertEdit(state) {
  if (!state.canEdit) {
    throw new Error("Active document edit authority is required.")
  }
}

function authorized(state, context) {
  assertOwner(state, context)
  assertEdit(state)
}

const task = compileAsync(source, {
  effects: {
    documents: {
      readDoc(ctx, id) {
        const { state } = store.read()
        authorized(state, ctx)
        if (id !== state.document.id) {
          throw new Error("Unknown document.")
        }
        return state.document
      },
      async draftChange(ctx, document) {
        store.update((state) => {
          authorized(state, ctx)
          state.modelCalls++
        })
        await delay(15)
        return {
          id: document.id,
          version: document.version,
          text: document.text + "\nApproved addition.",
        }
      },
      approve(ctx, proposal) {
        const approval = store.update((state) => {
          authorized(state, ctx)
          const current = state.inbox[ctx.key]
          if (current) {
            if (JSON.stringify(current.proposal) !== JSON.stringify(proposal)) {
              throw new Error(
                "Approval key was reused for a different proposal."
              )
            }
            return current
          }
          const entry = {
            runId: ctx.runId,
            reviewer,
            proposal,
            expiresAt: now() + approvalDuration,
            decision: null,
          }
          state.inbox[ctx.key] = entry
          return entry
        })
        if (approval.decision !== null) {
          return { status: approval.decision.status, key: ctx.key }
        }
        if (now() >= approval.expiresAt) {
          return { status: "expired" }
        }
        return ctx.pending
      },
      writeDoc(ctx, proposal, approvalKey) {
        if (argument === "exit-before-write") {
          process.exit(0)
        }
        const result = store.update((state) => {
          assertOwner(state, ctx)
          const request = JSON.stringify([proposal, approvalKey])
          const previous = state.receipts[ctx.key]
          if (previous) {
            if (previous.request !== request) {
              throw new Error("Write key was reused for a different request.")
            }
            return previous.result
          }
          assertEdit(state)
          const approval =
            Object.hasOwn(state.inbox, approvalKey) && state.inbox[approvalKey]
          if (
            !approval ||
            approval.runId !== ctx.runId ||
            approval.decision?.status !== "approved" ||
            approval.decision.by !== reviewer ||
            JSON.stringify(approval.proposal) !== JSON.stringify(proposal)
          ) {
            throw new Error("This proposal has no matching approval.")
          }
          let result = { status: "stale", version: state.document.version }
          if (
            state.document.id === proposal.id &&
            state.document.version === proposal.version
          ) {
            const version = state.document.version + 1
            state.document = { id: proposal.id, version, text: proposal.text }
            state.writes++
            result = { status: "saved", version }
          }
          state.receipts[ctx.key] = { request, result }
          return result
        })
        if (argument === "exit-after-write") {
          // The destination committed but this occurrence has no journal reply yet.
          process.exit(0)
        }
        return result
      },
    },
  },
})

async function wake() {
  const claimed = store.update((state) => {
    if (state.lease?.until > now()) {
      return null
    }
    state.lease = { token, until: now() + leaseDuration }
    return { runId: state.runId, journal: JSON.stringify(state.journal) }
  })
  if (claimed === null) {
    return { status: "busy" }
  }
  try {
    return await runDurable(task, {
      ...claimed,
      scope,
      append: async ({ runId, expectedPosition, record }) =>
        store.update((state) => {
          if (
            !owns(state) ||
            runId !== state.runId ||
            expectedPosition !== state.journal.length - 1
          ) {
            return false
          }
          state.journal.push(record)
          return true
        }),
    })
  } finally {
    store.update((state) => {
      if (state.lease?.token === token) {
        state.lease = null
      }
    })
  }
}

let result
switch (action) {
  case "init": {
    const runId = randomUUID()
    const journal = JSON.parse(createRun(task, "edit", input, { runId, scope }))
    if (
      !store.initialize({
        runId,
        journal,
        lease: null,
        canEdit: true,
        document: { id: "intro", version: 1, text: "Introduction." },
        inbox: {},
        receipts: {},
        modelCalls: 0,
        writes: 0,
      })
    ) {
      throw new Error("Demo already initialized.")
    }
    result = { runId }
    break
  }
  case "wake":
    result = await wake()
    break
  case "approve":
  case "deny":
    result = store.update((state) => {
      const approval =
        Object.hasOwn(state.inbox, argument) && state.inbox[argument]
      if (
        !approval ||
        approval.reviewer !== reviewer ||
        !state.canEdit ||
        now() >= approval.expiresAt
      ) {
        return { status: "unavailable" }
      }
      approval.decision ??= {
        status: action === "approve" ? "approved" : "denied",
        by: reviewer,
        at: now(),
      }
      return { status: approval.decision.status }
    })
    break
  case "edit":
    result = store.update((state) => {
      state.document.version++
      state.document.text = "A concurrent edit."
      return state.document
    })
    break
  case "status":
    result = store.read()?.state
    break
  default:
    throw new Error("Unknown demo command.")
}
console.log(JSON.stringify(result))
