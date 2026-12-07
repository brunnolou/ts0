import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { fileStore } from "./store.mjs"

const cli = fileURLToPath(new URL("./cli.mjs", import.meta.url))

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), "ts0-approval."))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const run = (action, argument, time = 1_000) => {
    const args = [cli, action, directory]
    if (argument !== undefined) {
      args.push(argument)
    }
    const output = execFileSync(process.execPath, args, {
      encoding: "utf8",
      env: { ...process.env, DURABLE_APPROVAL_NOW: String(time) },
    })
    return output ? JSON.parse(output) : undefined
  }
  run("init")
  const pending = run("wake")
  assert.equal(pending.status, "suspended")
  const state = run("status")
  assert.equal(state.modelCalls, 1)
  assert.equal(state.journal.length, 3)
  assert.equal(state.journal[0][1], 4)
  assert.ok(
    state.journal[0][9].includes(
      [
        process.version,
        process.versions.v8,
        process.versions.icu,
        process.versions.unicode,
      ].join("/")
    )
  )
  assert.equal(state.inbox[pending.key].proposal.version, 1)
  return { run, key: pending.key, directory }
}

test("a decision after restart wakes the task, reuses the draft, and survives duplicate delivery", async (t) => {
  const { run, key } = await setup(t)
  assert.deepEqual(run("approve", key), { status: "approved" })
  const finished = run("wake")
  assert.deepEqual(finished.value, { status: "saved", version: 2 })
  assert.deepEqual(run("wake"), finished)
  const state = run("status")
  assert.equal(state.modelCalls, 1)
  assert.equal(state.writes, 1)
  assert.equal(Object.keys(state.receipts).length, 1)
})

test("an intervening edit makes the approved proposal stale", async (t) => {
  const { run, key } = await setup(t)
  run("edit")
  run("approve", key)
  const finished = run("wake")
  assert.equal(finished.status, "done")
  assert.deepEqual(finished.value, { status: "stale", version: 2 })
  const state = run("status")
  assert.equal(state.document.text, "A concurrent edit.")
  assert.equal(state.writes, 0)
})

test("an expired approval is returned as data", async (t) => {
  const { run, key } = await setup(t)
  assert.deepEqual(run("approve", key, 61_000), { status: "unavailable" })
  const finished = run("wake", undefined, 61_000)
  assert.equal(finished.status, "done")
  assert.deepEqual(finished.value, { status: "expired" })
  assert.equal(run("status").writes, 0)
})

test("a destination receipt recovers the first write outcome after process exit", async (t) => {
  const { run, key } = await setup(t)
  run("approve", key)
  assert.equal(run("wake", "exit-after-write"), undefined)
  const committed = run("status")
  assert.equal(committed.writes, 1)
  assert.equal(committed.journal.length, 4)
  assert.deepEqual(run("wake"), { status: "busy" })
  const recovered = run("wake", undefined, 31_001)
  assert.equal(recovered.status, "done")
  assert.deepEqual(recovered.value, { status: "saved", version: 2 })
  const state = run("status")
  assert.equal(state.writes, 1)
  assert.equal(state.modelCalls, 1)
  assert.deepEqual(state.receipts, committed.receipts)
})

test("the run owner recovers the exact write receipt after edit authority is revoked", async (t) => {
  const { run, key, directory } = await setup(t)
  run("approve", key)
  assert.equal(run("wake", "exit-after-write"), undefined)
  const committed = run("status")
  fileStore(directory).update((state) => {
    state.canEdit = false
  })
  const recovered = run("wake", undefined, 31_001)
  assert.equal(recovered.status, "done")
  assert.deepEqual(recovered.value, { status: "saved", version: 2 })
  assert.deepEqual(run("wake", undefined, 31_001), recovered)
  const state = run("status")
  assert.equal(state.writes, 1)
  assert.deepEqual(state.receipts, committed.receipts)
})

test("revoked edit authority prevents a new write", async (t) => {
  const { run, key, directory } = await setup(t)
  run("approve", key)
  assert.equal(run("wake", "exit-before-write"), undefined)
  assert.equal(run("status").journal.length, 4)
  fileStore(directory).update((state) => {
    state.canEdit = false
  })
  const result = run("wake", undefined, 31_001)
  assert.equal(result.status, "failed")
  assert.equal(result.terminal, false)
  assert.equal(result.error.code, "TASK_EFFECT_FAILED")
  assert.equal(run("status").writes, 0)
})
