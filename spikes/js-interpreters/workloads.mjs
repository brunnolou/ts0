const records = Array.from({ length: 1_000 }, (_, i) => ({
  cents: ((i * 3_571) % 10_007) + 99,
  active: i % 10 === 0,
}))

const pricing = {
  id: "pricing",
  label: "a pricing rule",
  name: "price",
  source: `type Order = { unitCents: number; quantity: number }

function price(order: Order): number {
  if (order.quantity >= 10) {
    return Math.round(order.unitCents * order.quantity * 0.9);
  }
  return order.unitCents * order.quantity;
}`,
  input: { unitCents: 1_299, quantity: 12 },
  expected: 14_029,
}

const aggregate = {
  id: "aggregate",
  label: "a ranking rule",
  name: "topTotal",
  source: `type Row = { cents: number; active: boolean }

function isActive(row: Row): boolean {
  return row.active;
}

function highestFirst(a: Row, b: Row): number {
  return b.cents - a.cents;
}

function addPrice(total: number, row: Row): number {
  return total + row.cents;
}

function topTotal(rows: Row[]): number {
  return rows.filter(isActive).sort(highestFirst).slice(0, 20).reduce(addPrice, 0);
}`,
  input: records,
  expected: records
    .filter((row) => row.active)
    .sort((a, b) => b.cents - a.cents)
    .slice(0, 20)
    .reduce((total, row) => total + row.cents, 0),
}

const reducer = {
  id: "reducer",
  label: "a reducer",
  name: "reduceCounter",
  source: `type State = { count: number }
type Action = { type: "increment" | "reset"; amount: number }
type Update = { state: State; action: Action }

function reduceCounter(update: Update): State {
  if (update.action.type === "reset") {
    return { count: 0 };
  }
  return { count: update.state.count + update.action.amount };
}`,
  input: { state: { count: 4 }, action: { type: "increment", amount: 3 } },
  expected: { count: 7 },
}

const view = {
  id: "tsx",
  label: "a TSX view",
  name: "counterView",
  source: `function counterView(count: number) {
  return <output aria-live="polite">{count}</output>;
}`,
  jsx: true,
  input: 7,
  expected: { type: "output", props: { "aria-live": "polite" }, children: [7] },
}

const workloads = [pricing, aggregate, reducer, view]

function ts0Source({ source, name }) {
  return `${source.replace(".sort(highestFirst)", ".toSorted(highestFirst)")}\nexport { ${name} };`
}

export { aggregate, ts0Source, workloads }
