const pricing = {
  name: "price",
  source: `
export function price(unitCents: number, quantity: number): number {
  const subtotal = unitCents * quantity
  const discount = quantity >= 10 ? 10 : 0
  return subtotal - Math.floor(subtotal * discount / 100)
}
`,
  args: [1250, 12],
  expected: 13500,
}

const rows = Array.from({ length: 1_000 }, (_, id) => ({
  id,
  active: id % 4 === 0,
  cents: (id * 17) % 1000,
}))

const report = {
  name: "report",
  source: `
type Row = { id: number; active: boolean; cents: number }

export function report(rows: Row[]) {
  const ranked = rows
    .filter(row => row.active)
    .toSorted((a, b) => b.cents - a.cents)
  return {
    count: ranked.length,
    totalCents: ranked.reduce((total, row) => total + row.cents, 0),
    topIds: ranked.slice(0, 5).map(row => row.id),
  }
}
`,
  args: [rows],
  expected: {
    count: 250,
    totalCents: 124500,
    topIds: [588, 176, 764, 352, 940],
  },
}

const reducer = {
  name: "update",
  source: `
type State = { quantity: number; note: string }
type Action = { type: string; quantity: number; note: string }

export function update(state: State, action: Action): State {
  if (action.type === "quantity") {
    return { ...state, quantity: Math.max(0, action.quantity) }
  }
  if (action.type === "note") {
    return { ...state, note: action.note.trim() }
  }
  return state
}
`,
  args: [
    { quantity: 3, note: "" },
    { type: "note", quantity: 0, note: " Gift " },
  ],
  expected: { quantity: 3, note: "Gift" },
}

const corpus = [pricing, report, reducer]
const loopWidth = 100
const loopIterations = loopWidth ** 2
const loop = {
  name: "checksum",
  source: `
const indices = [${Array.from({ length: loopWidth }, (_, i) => i).join(", ")}]

export function checksum(seed: number): number {
  let total = seed
  for (const left of indices) {
    for (const right of indices) {
      total = total + (left * 17 + right * 31) % 97
    }
  }
  return total
}
`,
  args: [43],
  expected: 480043,
}

const runaway = `
export function run(values: number[]) {
  let total = 0
  for (const left of values) {
    for (const right of values) {
      total = total + left + right
    }
  }
  return total
}
`

function assertResult(fixture, actual) {
  if (JSON.stringify(actual) !== JSON.stringify(fixture.expected)) {
    throw new Error(
      `${fixture.name} returned ${JSON.stringify(actual)}. Expected ${JSON.stringify(fixture.expected)}.`
    )
  }
}

export { assertResult, corpus, loop, loopIterations, pricing, report, runaway }
