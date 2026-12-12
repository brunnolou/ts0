import assert from "node:assert/strict"
import { getHostFunctionContext } from "run"
import { compile } from "../../packages/core/dist/index.js"
import { compileAsync } from "../../packages/core/dist/async.js"
import { completed } from "./workload.mjs"

const runLoopLimits = { cpuTimeoutMs: 30, timeoutMs: 500 }
const ts0LoopLimits = { maxFuel: 100_000 }

function endlessLoop(runner) {
  const source = "while (true) {}"
  return {
    ts0: () => {
      const program = compile(`export function loop() { ${source} }`)
      assert.throws(() => program.call("loop"), { code: "FUEL_EXCEEDED" })
    },
    alternative: () =>
      assert.rejects(runner.run({ source, limits: runLoopLimits }), {
        code: "RUN_CPU_TIMEOUT",
      }),
  }
}

async function finiteLoop(runner) {
  const body = `
    const items = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
    let total = 0
    for (const a of items) {
      for (const b of items) {
        for (const c of items) {
          for (const d of items) {
            total = total + a * b * c * d
          }
        }
      }
    }
    return total
  `
  const program = compile(`export function sum() { ${body} }`, {
    limits: ts0LoopLimits,
  })
  assert.throws(() => program.call("sum"), { code: "FUEL_EXCEEDED" })
  assert.equal(completed(await runner.run({ source: body })), 65_536)
}

async function check(operation) {
  try {
    await operation()
    return "accepted"
  } catch (error) {
    assert.ok(error.code, { cause: error })
    return String(error.code)
  }
}

async function deterministicReplay(runner) {
  const input = {
    source: "return await tools.approve(Date.now(), Math.random())",
    hostFunctions: {
      tools: {
        approve(now, random) {
          const context = getHostFunctionContext()
          if (context.resume === undefined) {
            context.interrupt([now, random])
          }
          return [now, random]
        },
      },
    },
  }
  const suspended = await runner.run(input)
  assert.equal(suspended.status, "interrupted")
  const [{ id, payload }] = suspended.interruptions
  assert.ok(Number.isFinite(payload[0]))
  assert.ok(payload[1] >= 0 && payload[1] < 1)
  const resumed = await runner.run({
    ...input,
    continuation: suspended.continuation,
    resolutions: [{ interruptionId: id, value: true }],
  })
  assert.deepEqual(completed(resumed), payload)
}

async function probePayload(runner, length, destination) {
  const read = () => "x".repeat(length)
  const size = (_context, value) => value.length
  const tail = {
    length: "return payload.length",
    argument: "return await size(payload)",
    result: "return payload",
  }[destination]
  const ts0 = await check(async () => {
    const program = compileAsync(
      `import { read, size } from "tools"
       export async function probe() {
         const payload = await read()
         ${tail}
       }`,
      { effects: { tools: { read, size } } }
    )
    const value = await program.call("probe")
    assert.equal(destination === "result" ? value.length : value, length)
  })
  const alternative = await check(async () => {
    const value = completed(
      await runner.run({
        source: `const payload = await tools.read(); ${tail.replace("await size", "await tools.size")}`,
        hostFunctions: {
          tools: { read, size: (value) => size(undefined, value) },
        },
      })
    )
    assert.equal(destination === "result" ? value.length : value, length)
  })
  return { ts0, alternative }
}

async function runProbes(runner) {
  const clock = await check(() =>
    compile("export function read() { return Date.now() }")
  )
  const random = await check(() =>
    compile("export function read() { return Math.random() }")
  )
  assert.notEqual(clock, "accepted")
  assert.notEqual(random, "accepted")
  await deterministicReplay(runner)
  await finiteLoop(runner)

  const sourcePadding = `/*${"x".repeat(128 * 1024)}*/`
  const source = await check(() =>
    compile(`export function read() { return 1 }${sourcePadding}`)
  )
  assert.notEqual(source, "accepted")
  const sourceResult = completed(
    await runner.run({ source: `return 1\n${sourcePadding}` })
  )
  assert.equal(sourceResult, 1)

  const small = await probePayload(runner, 16 * 1024, "result")
  assert.deepEqual(small, { ts0: "accepted", alternative: "accepted" })
  const medium = await probePayload(runner, 128 * 1024, "length")
  assert.notEqual(medium.ts0, "accepted")
  assert.equal(medium.alternative, "accepted")
  const large = await probePayload(runner, 5 * 1024 * 1024, "length")
  const argument = await probePayload(runner, 2 * 1024 * 1024, "argument")
  const result = await probePayload(runner, 2 * 1024 * 1024, "result")
  for (const probe of [large, argument, result]) {
    assert.notEqual(probe.ts0, "accepted")
    assert.notEqual(probe.alternative, "accepted")
  }

  return [
    {
      id: "determinism",
      label: "Read the clock and generate a random number",
      ts0: `Compile rejects Date.now() (${clock}) and Math.random() (${random}).`,
      alternative:
        "Both calls are available. The approval replay regenerated the exact clock and random values passed into the interrupted call.",
    },
    {
      id: "runaway-loop",
      label: "Stop an infinite loop",
      ts0: "FUEL_EXCEEDED at the default fuel limit.",
      alternative: `RUN_CPU_TIMEOUT with a ${runLoopLimits.cpuTimeoutMs} ms guest execution limit and a ${runLoopLimits.timeoutMs} ms wall-clock limit.`,
    },
    {
      id: "fuel-budget",
      label: "Run four nested loops",
      ts0: `FUEL_EXCEEDED at the default ${ts0LoopLimits.maxFuel} fuel units.`,
      alternative: "Returns 65,536 with default limits.",
    },
    {
      id: "source-size",
      label: "Run source with a 128 KiB comment",
      ts0: `Refused with ${source}. Default source limit is 65,536 UTF-16 code units.`,
      alternative: "Accepted. Default source limit is 256 KiB.",
    },
    {
      id: "boundary-payloads",
      label: "Send and return large strings",
      ts0: `16 KiB returned successfully. The incoming host reply was refused at 128 KiB (${medium.ts0}), 2 MiB (${argument.ts0}), and 5 MiB (${large.ts0}). The memory meter is in engine units.`,
      alternative: `16 KiB returned successfully. A 128 KiB host reply was accepted, and a 5 MiB host reply was refused (${large.alternative}). A 2 MiB host reply reached the guest, which could neither send it back as a host argument (${argument.alternative}) nor return it as a result (${result.alternative}).`,
    },
  ]
}

export { endlessLoop, runProbes }
