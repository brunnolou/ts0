import assert from "node:assert/strict"
import { compileAsync } from "../packages/core/dist/async.js"
import { compile, Ts0Error } from "../packages/core/dist/index.js"
import { caseInput, runAsyncCorpus, runCorpus } from "./corpus.mjs"
import { runInBrowsers } from "./serve-page.mjs"

const node = runCorpus(compile)
assert.equal(node.casing.value, node.nativeUpper)
const count = node.cases.reduce((sum, { calls }) => sum + calls.length, 0)

const tasks = await runAsyncCorpus(
  compileAsync,
  Ts0Error,
  () => import("../packages/core/dist/durable.js")
)

function assertTaskResults({ smoke, cases }, label) {
  assert.equal(smoke.value, 42, label)
  assert.equal(smoke.suspended.status, "suspended", label)
  assert.equal(smoke.suspended.key, "browser-probe:1", label)
  assert.equal(smoke.suspended.metrics.committedEffects, 1, label)
  assert.equal(smoke.completed.status, "done", label)
  assert.equal(smoke.completed.value, 42, label)
  assert.equal(smoke.completed.metrics.committedEffects, 2, label)
  assert.deepEqual(
    smoke.trace,
    [
      ["browser-probe:0", 40],
      ["browser-probe:1", 41],
      ["browser-probe:1", 41],
    ],
    label
  )
  const [success, runtimeError, effectCap] = cases
  assert.deepEqual(success.memory.value, { total: 6 }, label)
  assert.equal(success.durable.status, "done", label)
  assert.deepEqual(
    success.memory,
    {
      value: success.durable.value,
      metrics: success.durable.metrics,
    },
    label
  )
  for (const [failure, code] of [
    [runtimeError, "TYPE_ERROR"],
    [effectCap, "EFFECT_LIMIT"],
  ]) {
    assert.equal(failure.memory.code, code, label)
    assert.equal(failure.durable.status, "failed", label)
    assert.equal(failure.durable.terminal, true, label)
    assert.equal(failure.durable.error.code, code, label)
  }
  assert.deepEqual(effectCap.memoryTrace, [["read", 0]], label)
  for (const { name, memoryTrace, durableTrace, durable } of cases) {
    assert.deepEqual(memoryTrace, durableTrace, `${label}: ${name}`)
    assert.equal(
      durable.metrics.committedEffects,
      durableTrace.length,
      `${label}: ${name}`
    )
  }
}

assertTaskResults(tasks, `Node ${process.version}`)

await runInBrowsers(
  "browser/verify-page.mjs",
  async (page, url, name, version) => {
    const label = `${name} ${version}`
    const pageErrors = []
    page.on("pageerror", (error) => pageErrors.push(error))
    // Keep the tab on about:blank so automatic tab icons are outside the test.
    await page.setContent(
      '<iframe name="strict-csp" title="ts0 strict CSP"></iframe>'
    )
    const frame = page.frame({ name: "strict-csp" })
    const response = await frame.goto(url)
    assert.equal(
      response.headers()["content-security-policy"],
      "default-src 'none'; script-src 'self'",
      label
    )
    assert.equal(
      await frame.locator("main > strong").textContent(),
      "ts0 under CSP",
      label
    )
    const result = await frame.evaluate(() => window.ts0Verification)

    // Wait for the marked violation queued after the fixture's work.
    const controlId = "csp-inline-control"
    await frame.evaluate((id) => {
      const script = document.createElement("script")
      script.id = id
      script.textContent = "window.cspControlExecuted = true"
      document.body.append(script)
    }, controlId)
    await frame.waitForFunction(
      (id) => window.cspViolations?.some((event) => event.targetId === id),
      controlId,
      { timeout: 5_000 }
    )
    const { violations, controlExecuted } = await frame.evaluate(() => ({
      violations: window.cspViolations,
      controlExecuted: window.cspControlExecuted === true,
    }))
    assert.deepEqual(pageErrors, [], label)
    assert.deepEqual(
      violations,
      [
        {
          directive: "script-src-elem",
          blockedURI: "inline",
          targetId: controlId,
        },
      ],
      label
    )
    assert.equal(controlExecuted, false, label)
    assert.equal(result.value, 42, label)
    assert.equal(result.tree.props.text, "ts0 under CSP", label)
    assert.deepEqual(result.cases, node.cases, label)
    assert.equal(
      JSON.stringify(result.cases),
      JSON.stringify(node.cases),
      label
    )
    assert.deepEqual(result.casing.metrics, node.casing.metrics, label)
    assert.equal(result.casing.value, result.nativeUpper, label)
    assert.deepEqual(
      result.tasks.smoke,
      tasks.smoke,
      `${label}: async/durable CSP`
    )
    assert.equal(result.tasks.cases.length, tasks.cases.length, label)
    for (const [index, expected] of tasks.cases.entries()) {
      assert.deepEqual(
        result.tasks.cases[index],
        expected,
        `${label}: ${expected.name}`
      )
    }
    if (result.casing.value !== node.casing.value) {
      console.log(
        `${label}: uppercase(${caseInput}) = ${result.casing.value}, Node = ${node.casing.value}`
      )
    }
    console.log(
      `${label}: strict CSP passed; ${count + 1} sync calls and ${tasks.cases.length} async/durable cases compared with Node ${process.version}`
    )
  }
)
