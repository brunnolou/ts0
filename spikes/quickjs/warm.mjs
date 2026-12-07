import {
  callJson,
  callNumbers,
  callRowHandles,
  moduleFunction,
} from "./quickjs-api.mjs"
import {
  assertResult,
  corpus,
  loop,
  loopIterations,
  report,
  runaway,
} from "./workloads.mjs"

const warmups = 20
const samples = 100
const corpusRepeats = 10
const loopRepeats = 5
const loopMaxFuel = 1_000_000
const stopWarmups = 5
const stopSamples = 35
const maxFuel = 100_000
const deadlineMs = 10

function measureOperations(operations, warmups, samples) {
  const measurements = Object.fromEntries(
    operations.map(([name]) => [name, []])
  )
  for (let trial = -warmups; trial < samples; trial++) {
    // Alternate order so the variants share any drift over the run.
    const order =
      Math.abs(trial % 2) === 0 ? operations : operations.toReversed()
    for (const [name, run] of order) {
      const sample = run()
      if (trial >= 0) {
        measurements[name].push(sample)
      }
    }
  }
  return measurements
}

function runTimed(run, repeats = 1) {
  const start = performance.now()
  for (let i = 0; i < repeats; i++) {
    run()
  }
  return (performance.now() - start) / repeats
}

function compileQuickJS(wasm, sources, transform, repeats) {
  const vm = wasm.newContext()
  const modules = []
  try {
    return runTimed(() => {
      for (const source of sources) {
        const handle = vm.unwrapResult(
          vm.evalCode(transform(source), `program-${modules.length}.js`, {
            type: "module",
          })
        )
        modules.push(handle)
      }
    }, repeats)
  } finally {
    for (const module of modules) {
      module.dispose()
    }
    vm.dispose()
  }
}

function stoppedBy(run, predicate) {
  const start = performance.now()
  try {
    run()
  } catch (error) {
    const elapsed = performance.now() - start
    if (!predicate(error)) {
      throw error
    }
    return { elapsed, message: error.message }
  }
  throw new Error("Runaway code finished without hitting its limit")
}

function measureRunaway(compile, vm) {
  const program = compile(runaway, { limits: { maxFuel } })
  const inputs = [Array.from({ length: 1_000 }, (_, i) => i)]
  let ts0Message
  let quickjsMessage

  const timings = measureOperations(
    [
      [
        "ts0",
        () => {
          const { elapsed, message } = stoppedBy(
            () => program.call("run", inputs),
            (error) => error.code === "FUEL_EXCEEDED"
          )
          ts0Message = `FUEL_EXCEEDED: ${message}`
          return elapsed
        },
      ],
      [
        "minimal",
        () => {
          const deadline = performance.now() + deadlineMs
          vm.runtime.setInterruptHandler(() => performance.now() >= deadline)
          const { elapsed, message } = stoppedBy(
            () => vm.unwrapResult(vm.evalCode("for (;;) {}")).dispose(),
            (error) =>
              error.name === "InternalError" && error.message === "interrupted"
          )
          quickjsMessage = `InternalError: ${message}`
          return elapsed
        },
      ],
    ],
    stopWarmups,
    stopSamples
  )
  return {
    timings,
    probe: {
      id: "runaway",
      label: "Runaway code",
      ts0: `Nested for...of stopped at ${maxFuel.toLocaleString("en-US")} fuel. ${ts0Message}`,
      alternative: `for (;;) {} stopped by the runtime interrupt handler at a ${deadlineMs} ms deadline. ${quickjsMessage}`,
    },
  }
}

async function measureWarm(compile, loadQuickJS, stripTypes) {
  const wasm = await loadQuickJS()
  const vm = wasm.newContext()
  const handles = []
  const typed = corpus.map(({ source }) => source)
  const stripped = typed.map(stripTypes)
  const load = (source, name) => {
    const fn = moduleFunction(vm, source, name)
    handles.push(fn)
    return fn
  }

  try {
    for (const [index, fixture] of corpus.entries()) {
      const { name, args, source } = fixture
      assertResult(fixture, compile(source).call(name, args))
      const fn = load(
        `${stripped[index]}\nexport function call${name}(json) {
          return ${name}(...JSON.parse(json))
        }`,
        `call${name}`
      )
      assertResult(fixture, callJson(vm, fn, args))
    }

    const reportJs = stripTypes(report.source)
    const reportJson = load(
      `${reportJs}\nexport function reportJson(json) { return report(...JSON.parse(json)) }`,
      "reportJson"
    )
    const reportHandles = load(reportJs, report.name)
    const callReportTs0 = () => reportProgram.call(report.name, report.args)
    const callReportJson = () => callJson(vm, reportJson, report.args)
    const callReportHandles = () =>
      callRowHandles(vm, reportHandles, report.args[0])
    const reportProgram = compile(report.source)
    for (const call of [callReportTs0, callReportJson, callReportHandles]) {
      assertResult(report, call())
    }

    const loopProgram = compile(loop.source, {
      limits: { maxFuel: loopMaxFuel },
    })
    const loopFn = load(stripTypes(loop.source), loop.name)
    const callLoopTs0 = () => loopProgram.call(loop.name, loop.args)
    const callLoopQuickJS = () => callNumbers(vm, loopFn, loop.args)
    assertResult(loop, callLoopTs0())
    assertResult(loop, callLoopQuickJS())

    const compileTimes = measureOperations(
      [
        [
          "ts0",
          () =>
            runTimed(
              () => typed.forEach((source) => compile(source)),
              corpusRepeats
            ),
        ],
        [
          "minimal",
          () =>
            compileQuickJS(wasm, stripped, (source) => source, corpusRepeats),
        ],
        [
          "minimal-ts",
          () => compileQuickJS(wasm, typed, stripTypes, corpusRepeats),
        ],
        [
          "strip",
          () => runTimed(() => typed.forEach(stripTypes), corpusRepeats),
        ],
      ],
      warmups,
      samples
    )

    const reportTimes = measureOperations(
      [
        ["ts0", () => runTimed(callReportTs0)],
        ["minimal", () => runTimed(callReportJson)],
        ["handles", () => runTimed(callReportHandles)],
      ],
      warmups,
      samples
    )

    const loopRates = measureOperations(
      [
        [
          "ts0",
          () => (1_000 * loopIterations) / runTimed(callLoopTs0, loopRepeats),
        ],
        [
          "minimal",
          () =>
            (1_000 * loopIterations) / runTimed(callLoopQuickJS, loopRepeats),
        ],
      ],
      warmups,
      samples
    )

    return {
      compileTimes,
      reportTimes,
      loopRates,
      runaway: measureRunaway(compile, vm),
    }
  } finally {
    for (const handle of handles) {
      handle.dispose()
    }
    vm.dispose()
  }
}

export {
  corpusRepeats,
  deadlineMs,
  loopMaxFuel,
  loopRepeats,
  measureWarm,
  stopWarmups,
  warmups,
}
