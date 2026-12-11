import assert from "node:assert/strict"
import { test } from "node:test"
import { compareSizes, measurements } from "./check-size.mjs"

const baseline = {
  maxGrowthPercent: 5,
  entries: { pkg: { incremental: 100, assembled: 200 } },
}

test("checks exact gzip budgets independently and allows decreases", () => {
  const sizes = (gzBytes, assembled) =>
    measurements([{ name: "pkg", gzBytes, assembled: { gzBytes: assembled } }])
  assert.equal(compareSizes(sizes(105, 210), baseline).passed, true)
  assert.equal(compareSizes(sizes(75, 120), baseline).passed, true)
  for (const [current, expected] of [
    [sizes(106, 200), "| incremental | 100 | 106 | 105 | — | Over budget |"],
    [sizes(100, 211), "| assembled | 200 | 211 | 210 | — | Over budget |"],
  ]) {
    const { passed, table } = compareSizes(current, baseline)
    assert.equal(passed, false)
    assert.ok(table.includes(expected))
  }
})

test("reports added and removed measurements and rejects invalid byte counts", () => {
  const { passed, table } = compareSizes(
    { other: baseline.entries.pkg },
    baseline
  )
  assert.equal(passed, false)
  assert.match(table, /New entry/)
  assert.match(table, /Missing entry/)
  assert.throws(
    () => measurements([{ name: "pkg", gzBytes: 4, assembled: {} }]),
    /Invalid/
  )
})

test("fails an assembled size over its ceiling even within the growth budget", () => {
  const capped = { ...baseline, ceilings: { pkg: 205 } }
  const sizes = (assembled) =>
    measurements([
      { name: "pkg", gzBytes: 100, assembled: { gzBytes: assembled } },
    ])
  assert.equal(compareSizes(sizes(205), capped).passed, true)
  const { passed, table } = compareSizes(sizes(206), capped)
  assert.equal(passed, false)
  assert.ok(
    table.includes("| assembled | 200 | 206 | 210 | 205 | Over ceiling |")
  )
  assert.throws(
    () => compareSizes(sizes(200), { ...baseline, ceilings: { other: 1 } }),
    /Invalid size ceiling for other/
  )
})
