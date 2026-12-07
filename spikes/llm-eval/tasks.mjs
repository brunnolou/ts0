import { deepStrictEqual as equal } from "node:assert/strict"
import { elements, only, textOf } from "./evaluate.mjs"
import { defineCatalog, prop } from "./built-ts0.mjs"

const { action, enum: oneOf, number, string, boolean } = prop
const container = { children: true }
const gainCard = {
  props: { label: string(), value: number(), delta: number() },
}
const alert = { props: { tone: oneOf(["warning"]), message: string() } }
const meter = { props: { label: string(), value: number(), max: number() } }

function catalog(components) {
  return defineCatalog({ components })
}

function mistake(code, hint, source, phase, paperCut) {
  return { code, hint, source, phase, paperCut }
}

function propsIn(tree, type) {
  return elements(tree, type).map((node) => ({ ...node.props }))
}

function field(tree, type, key) {
  return only(tree, type).props[key]
}

const rankingSource = `export function solve(data) {
  return data.rows.toSorted((a, b) =>
    b.points - a.points || a.minutes - b.minutes || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  ).map(row => row.id)
}`
const ranking = {
  id: "league-table-order",
  category: "logic",
  prompt:
    "Export solve(data) for an operations leaderboard. data.rows contains { id: string, points: number, minutes: number }. Return an array of IDs ordered by points descending, then minutes ascending, then ID ascending (ASCII, case-sensitive).",
  imports: {},
  data: [
    {
      rows: [
        { id: "B", points: 18, minutes: 90 },
        { id: "A", points: 18, minutes: 90 },
        { id: "C", points: 20, minutes: 120 },
      ],
    },
    {
      rows: [
        { id: "Y", points: 2, minutes: 80 },
        { id: "Z", points: 2, minutes: 10 },
        { id: "X", points: 1, minutes: 5 },
      ],
    },
    { rows: [] },
  ],
  goldenSource: rankingSource,
  assertions({ cases }) {
    equal(
      cases,
      [["C", "A", "B"], ["Z", "Y", "X"], []],
      "Apply all three sort keys."
    )
  },
  commonMistakes: [
    mistake(
      "DISALLOWED_METHOD",
      /Use toSorted\(\)/,
      rankingSource.replace(".toSorted(", ".sort("),
      "execute",
      "sort"
    ),
  ],
}

const kpisSource = `export function solve(data) {
  const relevant = data.orders.filter(o => o.status === "open" && (data.region === "all" || data.region === o.region))
  let total = 0
  for (const order of relevant) {
    total = total + order.amount
  }
  const count = relevant.length
  return { count, total, average: count === 0 ? null : total / count }
}`
const kpis = {
  id: "open-orders-kpis",
  category: "logic",
  prompt:
    'Export solve(data). data has region (a region name or "all") and orders, an array of { region: string, status: string, amount: number }. Filter to open orders in the selected region. Return { count, total, average } where average is total / count or null for a zero count.',
  imports: {},
  data: [
    {
      region: "West",
      orders: [
        { region: "East", status: "open", amount: 25 },
        { region: "West", status: "paid", amount: 50 },
        { region: "West", status: "open", amount: 12 },
        { region: "West", status: "open", amount: 9 },
      ],
    },
    {
      region: "all",
      orders: [
        { region: "A", status: "open", amount: 5 },
        { region: "B", status: "open", amount: 3 },
        { region: "B", status: "paid", amount: 11 },
      ],
    },
    { region: "West", orders: [{ region: "East", status: "open", amount: 5 }] },
  ],
  goldenSource: kpisSource,
  assertions({ cases }) {
    equal(
      cases,
      [
        { count: 2, total: 21, average: 10.5 },
        { count: 2, total: 8, average: 4 },
        { count: 0, total: 0, average: null },
      ],
      "Filter before calculating KPIs and handle no matching orders."
    )
  },
  commonMistakes: [
    mistake(
      "DISALLOWED_SYNTAX",
      /n = n \+ \(a \+ b\)/,
      kpisSource.replace(
        "total = total + order.amount",
        "total += order.amount"
      ),
      "compile",
      "+="
    ),
    mistake(
      "CLOSURE_MUTATION",
      /assign|captur/i,
      kpisSource.replace(
        "for (const order of relevant) {\n    total = total + order.amount\n  }",
        "relevant.map(order => { total = total + order.amount })"
      ),
      "compile"
    ),
  ],
}

const bucketsSource = `export function solve(data) {
  let healthy = 0
  let warning = 0
  let breached = 0
  let missing = 0
  for (const value of data.readings) {
    if (value === null) {
      missing = missing + 1
    } else if (value >= data.breach) {
      breached = breached + 1
    } else if (value >= data.warn) {
      warning = warning + 1
    } else {
      healthy = healthy + 1
    }
  }
  return { healthy, warning, breached, missing }
}`
const buckets = {
  id: "sla-health-buckets",
  category: "logic",
  prompt:
    "Export solve(data). data has readings (array of numbers or null), warn (number), and breach (number greater than warn). Count readings in { healthy, warning, breached, missing }. Null is missing. A reading at or above breach is breached, and a remaining reading at or above warn is warning.",
  imports: {},
  data: [
    { readings: [1, null, 3, 5, 6, 12], warn: 3, breach: 6 },
    { readings: [0, -2, 1, null, null], warn: -1, breach: 0 },
    { readings: [], warn: 10, breach: 20 },
  ],
  goldenSource: bucketsSource,
  assertions({ cases }) {
    equal(
      cases,
      [
        { healthy: 1, warning: 2, breached: 2, missing: 1 },
        { healthy: 1, warning: 0, breached: 2, missing: 2 },
        { healthy: 0, warning: 0, breached: 0, missing: 0 },
      ],
      "Handle missing readings and inclusive thresholds."
    )
  },
  commonMistakes: [
    mistake(
      "DISALLOWED_SYNTAX",
      /use "x = x \+ 1"/,
      bucketsSource.replace("healthy = healthy + 1", "healthy++"),
      "compile",
      "++"
    ),
    mistake(
      "DISALLOWED_SYNTAX",
      /use for\.\.\.of/,
      bucketsSource.replace(
        "for (const value of data.readings) {",
        "let i = 0\n  while (i < data.readings.length) {\n    const value = data.readings[i]\n    i = i + 1"
      ),
      "compile",
      "while"
    ),
  ],
}

const normalizationSource = `export function solve(data) {
  return data.labels.map(label =>
    label.toLowerCase().split("_").join(" ").split(" ").filter(part => part.length > 0).join("-") || "unassigned"
  )
}`
const normalization = {
  id: "region-label-slugs",
  category: "logic",
  prompt:
    'Export solve(data). data.labels is an array of strings containing ASCII letters, digits, spaces, and underscores. Return one slug per input label, in order. Lowercase the letters, join nonempty runs of letters or digits with one hyphen, and use "unassigned" for a label with no letters or digits.',
  imports: {},
  data: [
    { labels: ["  North__West  ", "EMEA 2", "___"] },
    { labels: [" _A_ _B _ ", "7", "", "Us __  East__4"] },
  ],
  goldenSource: normalizationSource,
  assertions({ cases }) {
    equal(
      cases,
      [
        ["north-west", "emea-2", "unassigned"],
        ["a-b", "7", "unassigned", "us-east-4"],
      ],
      "Normalize runs and handle empty labels."
    )
  },
  commonMistakes: [
    mistake(
      "DISALLOWED_METHOD",
      /Method "replace" is not allowed on string/,
      normalizationSource.replace(
        '.split("_").join(" ")',
        '.replace("_", " ")'
      ),
      "execute",
      "replace"
    ),
    mistake(
      "DISALLOWED_SYNTAX",
      /Regular expression literals/i,
      'export const solve = d => d.labels.map(label => label.toLowerCase().replace(/ +/g, "-"))',
      "compile",
      "regex literal"
    ),
  ],
}

const amounts = {
  id: "invoice-amount-labels",
  category: "logic",
  prompt:
    'Export solve(data). data.cents is an array of nonnegative integer invoice amounts in cents. Return labels as USD strings such as "$2.05". Use exactly two cent digits and no thousands separator.',
  imports: {},
  data: [{ cents: [0, 5, 105, 1560] }, { cents: [999, 100000, 91201] }],
  goldenSource: `export function solve(data) {
  return data.cents.map(cents => "$" + String(Math.floor(cents / 100)) + "." + String(cents % 100).padStart(2, "0"))
}`,
  assertions({ cases }) {
    equal(
      cases,
      [
        ["$0.00", "$0.05", "$1.05", "$15.60"],
        ["$9.99", "$1000.00", "$912.01"],
      ],
      "Render two cent digits for every amount."
    )
  },
  commonMistakes: [
    mistake(
      "DISALLOWED_METHOD",
      /Method "toFixed" is not allowed/,
      'export const solve = d => d.cents.map(n => "$" + (n / 100).toFixed(2))',
      "execute",
      "toFixed"
    ),
  ],
}

const forecast = {
  id: "cohort-retention-forecast",
  category: "logic",
  prompt:
    "Export solve(data). Start with data.members and retain data.percentage percent of the remaining cohort each month. data.months is an array of chronological labels. Return { label, members } for each month, where the first entry has one month of retention applied. Round only the displayed member count to the nearest integer.",
  imports: {},
  data: [
    { members: 101, percentage: 80, months: ["Jan", "Feb", "Mar", "Apr"] },
    { members: 3, percentage: 50, months: ["one", "two", "three"] },
    { members: 5, percentage: 90, months: [] },
  ],
  goldenSource: `export function solve(data) {
  let remaining = data.members
  let rows = []
  for (const label of data.months) {
    remaining = remaining * (data.percentage / 100)
    rows = [...rows, { label, members: Math.round(remaining) }]
  }
  return rows
}`,
  assertions({ cases }) {
    equal(
      cases,
      [
        [
          { label: "Jan", members: 81 },
          { label: "Feb", members: 65 },
          { label: "Mar", members: 52 },
          { label: "Apr", members: 41 },
        ],
        [
          { label: "one", members: 2 },
          { label: "two", members: 1 },
          { label: "three", members: 0 },
        ],
        [],
      ],
      "Compound retention without rounding the running balance."
    )
  },
  commonMistakes: [
    mistake(
      "UNKNOWN_IDENTIFIER",
      /"Math\.pow" is not an available builtin/,
      "export const solve = d => d.months.map((label, i) => ({ label, members: Math.round(d.members * Math.pow(d.percentage / 100, i + 1)) }))",
      "compile",
      "Math.pow"
    ),
  ],
}

const executiveSource = `function DeltaCard({ label, current, previous }) {
  return <GainCard label={label} value={current} delta={current - previous} />
}
export function View(data) {
  return <Report>
    <DeltaCard label="Revenue" current={data.revenue} previous={data.priorRevenue} />
    <DeltaCard label="Pipeline" current={data.pipeline} previous={data.priorPipeline} />
    {data.revenue < data.target ? <Alert tone="warning" message="Revenue below target" /> : null}
    {data.regions.map(region => <Meter key={region.name} label={region.name} value={region.revenue} max={data.target} />)}
  </Report>
}`
const executive = {
  id: "executive-revenue-brief",
  category: "stateless-view",
  prompt:
    'Export a stateless View(data) for an executive revenue and pipeline report. data has revenue, priorRevenue, pipeline, priorPipeline, target, and regions (array of { name, revenue }). In Report show two GainCards labeled "Revenue" and "Pipeline" using one reusable local guest component. Each card has its current value and its signed delta (current minus prior). Include a warning reading "Revenue below target" only when revenue is strictly below target. Show each region as a Meter in input order with value set to its revenue and max set to target.',
  catalog: catalog({
    Report: container,
    GainCard: gainCard,
    Alert: alert,
    Meter: meter,
  }),
  catalogDoc:
    "Report accepts children. GainCard takes label (string), value (number), delta (number). Alert takes tone (the string warning), message (string). Meter takes label (string), value and max (numbers).",
  data: [
    {
      revenue: 80,
      priorRevenue: 75,
      pipeline: 140,
      priorPipeline: 155,
      target: 100,
      regions: [
        { name: "West", revenue: 45 },
        { name: "East", revenue: 35 },
      ],
    },
    {
      revenue: 120,
      priorRevenue: 150,
      pipeline: 100,
      priorPipeline: 90,
      target: 120,
      regions: [{ name: "EMEA", revenue: 120 }],
    },
  ],
  goldenSource: executiveSource,
  assertions({ cases, view }) {
    const [below, met] = cases.map(({ tree }) => only(tree, "Report"))
    const cardSites = elements(below, "GainCard").map((card) =>
      view.sourceOf(card)
    )
    equal(cardSites.length, 2, "Show one card per metric.")
    equal(
      Boolean(cardSites[0]),
      true,
      "Keep the reusable card traceable to JSX."
    )
    equal(
      cardSites[0],
      cardSites[1],
      "Share the card markup between both metrics."
    )
    equal(
      propsIn(below, "GainCard"),
      [
        { label: "Revenue", value: 80, delta: 5 },
        { label: "Pipeline", value: 140, delta: -15 },
      ],
      "Compute both signed deltas."
    )
    equal(
      propsIn(met, "GainCard"),
      [
        { label: "Revenue", value: 120, delta: -30 },
        { label: "Pipeline", value: 100, delta: 10 },
      ],
      "Use the supplied values for both cards."
    )
    equal(
      propsIn(below, "Alert"),
      [{ tone: "warning", message: "Revenue below target" }],
      "Warn below target."
    )
    equal(propsIn(met, "Alert"), [], "Hide the warning at target.")
    equal(
      propsIn(below, "Meter").map(({ label, value, max }) => [
        label,
        value,
        max,
      ]),
      [
        ["West", 45, 100],
        ["East", 35, 100],
      ],
      "Render region meters in source order."
    )
    equal(
      propsIn(met, "Meter").map(({ label, value, max }) => [label, value, max]),
      [["EMEA", 120, 120]],
      "Use the supplied region and target."
    )
  },
  commonMistakes: [
    mistake(
      "INVALID_PROP",
      /delta.*Expected a finite number/i,
      executiveSource.replace(
        "delta={current - previous}",
        "delta={String(current - previous)}"
      ),
      "execute"
    ),
    mistake(
      "UNKNOWN_IMPORT",
      /Ask the host for "BarChart" from "@ui"/,
      'import { BarChart } from "@ui"\nexport const View = () => <BarChart />',
      "compile"
    ),
  ],
}

const sourcesSource = `export function View(data) {
  const ordered = data.channels.toSorted((a, b) => b.actual - a.actual)
  return <Chart>{ordered.map(c => <Bar label={c.name} value={c.actual} percent={c.plan === 0 ? 0 : Math.round(100 * c.actual / c.plan)} atRisk={c.actual < c.plan} />)}</Chart>
}`
const sources = {
  id: "sales-channel-bars",
  category: "stateless-view",
  prompt:
    "Export a stateless View(data) in Chart, with one Bar per channel in data.channels, an array of { name, actual, plan }. Order bars by actual descending with tied channels kept in input order. For each Bar set label to name, value to actual, percent to the nearest integer of 100 times actual / plan (0 if plan is zero), and atRisk to true only when actual is less than plan.",
  catalog: catalog({
    Chart: container,
    Bar: {
      props: {
        label: string(),
        value: number(),
        percent: number(),
        atRisk: boolean(),
      },
    },
  }),
  catalogDoc:
    "Chart accepts children. Bar takes label (string), value and percent (numbers), atRisk (boolean).",
  data: [
    {
      channels: [
        { name: "Store", actual: 15, plan: 20 },
        { name: "Web", actual: 45, plan: 35 },
        { name: "Partners", actual: 15, plan: 0 },
      ],
    },
    {
      channels: [
        { name: "Direct", actual: 2, plan: 3 },
        { name: "Export", actual: 3, plan: 3 },
      ],
    },
    { channels: [] },
  ],
  goldenSource: sourcesSource,
  assertions({ cases }) {
    equal(
      cases.map(({ tree }) => propsIn(only(tree, "Chart"), "Bar")),
      [
        [
          { label: "Web", value: 45, percent: 129, atRisk: false },
          { label: "Store", value: 15, percent: 75, atRisk: true },
          { label: "Partners", value: 15, percent: 0, atRisk: false },
        ],
        [
          { label: "Export", value: 3, percent: 100, atRisk: false },
          { label: "Direct", value: 2, percent: 67, atRisk: true },
        ],
        [],
      ],
      "Check sort order, zero-plan handling, percent rounding, and risk."
    )
  },
  commonMistakes: [
    mistake(
      "NON_FINITE_NUMBER",
      /finite|Infinity/i,
      sourcesSource.replace("c.plan === 0 ? 0 : ", ""),
      "execute"
    ),
  ],
}

const coverageSource = `export function View(data) {
  const active = data.rows.filter(row => row.dailyDemand > 0)
  return <Report>
    {active.length === 0 ? <Alert tone="warning" message="No active demand" /> : null}
    {active.map(row => <Coverage sku={row.sku} days={Math.floor(row.units / row.dailyDemand)} />)}
  </Report>
}`
const coverage = {
  id: "inventory-coverage-report",
  category: "stateless-view",
  prompt:
    'Export a stateless View(data) for inventory coverage. data.rows contains { sku: string, units: number, dailyDemand: number }. In Report show a Coverage for each SKU with positive demand, in input order. Set days to whole days of coverage (round down). Show the warning "No active demand" when there are no Coverage elements.',
  catalog: catalog({
    Report: container,
    Coverage: { props: { sku: string(), days: number() } },
    Alert: alert,
  }),
  catalogDoc:
    "Report accepts children. Coverage takes sku (string) and days (number). Alert takes tone (the string warning), message (string).",
  data: [
    {
      rows: [
        { sku: "B", units: 10, dailyDemand: 3 },
        { sku: "A", units: 8, dailyDemand: 0 },
        { sku: "C", units: 1, dailyDemand: 10 },
      ],
    },
    { rows: [{ sku: "X", units: 100, dailyDemand: 0 }] },
    { rows: [{ sku: "D", units: 9, dailyDemand: 1 }] },
  ],
  goldenSource: coverageSource,
  assertions({ cases }) {
    equal(
      cases.map(({ tree }) => propsIn(only(tree, "Report"), "Coverage")),
      [
        [
          { sku: "B", days: 3 },
          { sku: "C", days: 0 },
        ],
        [],
        [{ sku: "D", days: 9 }],
      ],
      "Show coverage only for active demand."
    )
    equal(
      cases.map(({ tree }) => propsIn(tree, "Alert")),
      [[], [{ tone: "warning", message: "No active demand" }], []],
      "Show the warning only when there is no active demand."
    )
  },
  commonMistakes: [
    mistake(
      "UNKNOWN_COMPONENT",
      /unknown|registered|catalog/i,
      coverageSource
        .replace("<Report>", "<section>")
        .replace("</Report>", "</section>"),
      "execute"
    ),
  ],
}

const regionsSource = `export const initialState = () => ({ region: "all" })
export const reducer = (state, action) => action.type === "select" ? { region: action.value } : state
export function View(data, state) {
  const rows = data.sales.filter(row => state.region === "all" || row.region === state.region)
  return <Report>
    <Filter value={state.region} onChange={{ type: "select" }} />
    <Total value={rows.reduce((sum, row) => sum + row.amount, 0)} />
    {rows.map(row => <Row region={row.region} />)}
  </Report>
}`
const regions = {
  id: "regional-sales-selector",
  category: "stateful-view",
  prompt:
    'A regional sales report receives data.sales, an array of { region: string, amount: number }. Export initialState(data), reducer(state, action), and View(data, state). The Filter initially selects "all". It sends the new string as action.value on change. Display the selection in Filter.value, the selected total in Total.value, and matching regions in Row (one per matching sale, in input order). An unknown selection is allowed and displays no rows and total 0.',
  catalog: catalog({
    Report: container,
    Filter: { props: { value: string(), onChange: action(string()) } },
    Total: { props: { value: number() } },
    Row: { props: { region: string() } },
  }),
  catalogDoc:
    "Report accepts children. Filter takes value (string), onChange (an action descriptor { type, payload? } whose input is string). Total takes value (number). Row takes region (string).",
  data: [
    {
      sales: [
        { region: "West", amount: 10 },
        { region: "East", amount: 7 },
        { region: "West", amount: 6 },
      ],
    },
    { sales: [{ region: "North", amount: 3 }] },
  ],
  goldenSource: regionsSource,
  assertions({ cases }) {
    function snapshot(tree) {
      return [
        field(tree, "Filter", "value"),
        field(tree, "Total", "value"),
        propsIn(tree, "Row").map(({ region }) => region),
      ]
    }
    const [normal, smaller] = cases
    equal(
      snapshot(normal.tree),
      ["all", 23, ["West", "East", "West"]],
      "Select all regions initially."
    )
    equal(
      snapshot(normal.dispatch("Filter", "onChange", "West")),
      ["West", 16, ["West", "West"]],
      "Update the rows and total on selection."
    )
    equal(
      snapshot(normal.dispatch("Filter", "onChange", "North")),
      ["North", 0, []],
      "Show an empty report when the selected region has no sales."
    )
    equal(
      snapshot(normal.dispatch("Filter", "onChange", "all")),
      ["all", 23, ["West", "East", "West"]],
      "Restore all sales after switching back."
    )
    equal(
      snapshot(smaller.dispatch("Filter", "onChange", "North")),
      ["North", 3, ["North"]],
      "Derive the new report from its own data."
    )
  },
  commonMistakes: [
    mistake(
      "UNSAFE_DATA",
      /function|onChange/i,
      regionsSource.replace(
        'onChange={{ type: "select" }}',
        'onChange={value => ({ type: "select", value })}'
      ),
      "execute"
    ),
    mistake(
      "MISSING_EXPORT",
      /stateful view must export "reducer"/,
      regionsSource.replace(/^export const reducer.*\n/m, ""),
      "compile"
    ),
  ],
}

const prioritySource = `export const initialState = () => ({ openOnly: true, descending: true })
export function reducer(state, action) {
  if (action.type === "filter") { return { ...state, openOnly: !state.openOnly } }
  if (action.type === "sort") { return { ...state, descending: !state.descending } }
  return state
}
export function View(data, state) {
  const rows = data.incidents.filter(row => !state.openOnly || row.open)
    .toSorted((a, b) => state.descending ? b.severity - a.severity : a.severity - b.severity)
  return <Table>
    <Toggle enabled={state.openOnly} onPress={{ type: "filter" }} />
    <SortButton descending={state.descending} onPress={{ type: "sort" }} />
    {rows.map(row => <Row id={row.id} />)}
  </Table>
}`
const priority = {
  id: "incident-priority-table",
  category: "stateful-view",
  prompt:
    "Export initialState(data), reducer(state, action), and View(data, state). data.incidents is an array of { id: string, severity: number, open: boolean }. The table initially shows open incidents, sorted highest severity first. The Toggle onPress action switches between open-only and all incidents. The SortButton onPress flips severity ordering without resetting the filter. Preserve input order for equal severity. In Table show the controls with enabled = open-only and descending = highest-first, and one Row per visible incident.",
  catalog: catalog({
    Table: container,
    Toggle: { props: { enabled: boolean(), onPress: action() } },
    SortButton: { props: { descending: boolean(), onPress: action() } },
    Row: { props: { id: string() } },
  }),
  catalogDoc:
    "Table accepts children. Toggle takes enabled (boolean) and onPress (an action descriptor { type, payload? }, no input). SortButton takes descending (boolean) and onPress (same action contract). Row takes id (string).",
  data: [
    {
      incidents: [
        { id: "a", severity: 3, open: false },
        { id: "b", severity: 1, open: true },
        { id: "c", severity: 3, open: true },
        { id: "d", severity: 2, open: true },
      ],
    },
    {
      incidents: [
        { id: "x", severity: 4, open: false },
        { id: "y", severity: 4, open: false },
      ],
    },
  ],
  goldenSource: prioritySource,
  assertions({ cases }) {
    function snapshot(tree) {
      return [
        field(tree, "Toggle", "enabled"),
        field(tree, "SortButton", "descending"),
        propsIn(tree, "Row").map(({ id }) => id),
      ]
    }
    const [normal, closed] = cases
    equal(
      snapshot(normal.tree),
      [true, true, ["c", "d", "b"]],
      "Start with open incidents in descending order."
    )
    equal(
      snapshot(normal.dispatch("SortButton", "onPress")),
      [true, false, ["b", "d", "c"]],
      "Reverse order without changing the open filter."
    )
    equal(
      snapshot(normal.dispatch("Toggle", "onPress")),
      [false, false, ["b", "d", "a", "c"]],
      "Show all while preserving sort and tie order."
    )
    equal(
      snapshot(normal.dispatch("SortButton", "onPress")),
      [false, true, ["a", "c", "d", "b"]],
      "Keep tie order and the active filter when sorting again."
    )
    equal(
      snapshot(closed.tree),
      [true, true, []],
      "Initially hide closed incidents."
    )
    equal(
      snapshot(closed.dispatch("Toggle", "onPress")),
      [false, true, ["x", "y"]],
      "Reveal all closed incidents in stable order."
    )
  },
  commonMistakes: [
    mistake(
      "DISALLOWED_SYNTAX",
      /assign|immutable/i,
      prioritySource.replace(
        "return { ...state, openOnly: !state.openOnly }",
        "state.openOnly = !state.openOnly; return state"
      ),
      "compile"
    ),
  ],
}

const thresholdSource = `function clamp(value) {
  return Math.max(0, Math.min(100, value))
}
export function initialState(data) {
  const initial = clamp(data.defaultCutoff)
  return { initial, cutoff: initial }
}
export function reducer(state, action) {
  if (action.type === "change") { return { ...state, cutoff: clamp(action.value) } }
  if (action.type === "reset") { return { ...state, cutoff: state.initial } }
  return state
}
export function View(data, state) {
  return <Report>
    <Slider value={state.cutoff} onChange={{ type: "change" }} />
    <Reset onPress={{ type: "reset" }} />
    {data.products.filter(p => p.margin >= state.cutoff).map(p => <Product name={p.name} />)}
  </Report>
}`
const threshold = {
  id: "margin-threshold-slider",
  category: "stateful-view",
  prompt:
    "Export initialState(data), reducer(state, action), and View(data, state) for a margin cutoff report. data.defaultCutoff and slider inputs are numbers. data.products contains { name: string, margin: number }. Initially use defaultCutoff clamped to 0–100. The Slider sends a new number as action.value on change. Clamp it to 0–100. The Reset onPress action restores the clamped initial cutoff. Show the cutoff in Slider.value and list the products whose margin is at least the cutoff in source order.",
  catalog: catalog({
    Report: container,
    Slider: { props: { value: number(), onChange: action(number()) } },
    Reset: { props: { onPress: action() } },
    Product: { props: { name: string() } },
  }),
  catalogDoc:
    "Report accepts children. Slider takes value (number) and onChange (an action descriptor { type, payload? }, with numeric input). Reset takes onPress (same descriptor, no input). Product takes name (string).",
  data: [
    {
      defaultCutoff: 30,
      products: [
        { name: "Mugs", margin: 30 },
        { name: "Prints", margin: 40 },
        { name: "Pins", margin: 4 },
        { name: "Gold", margin: 100 },
      ],
    },
    {
      defaultCutoff: 150,
      products: [
        { name: "A", margin: 100 },
        { name: "B", margin: 99 },
      ],
    },
  ],
  goldenSource: thresholdSource,
  assertions({ cases }) {
    function snapshot(tree) {
      return [
        field(tree, "Slider", "value"),
        propsIn(tree, "Product").map(({ name }) => name),
      ]
    }
    const [normal, high] = cases
    equal(
      snapshot(normal.tree),
      [30, ["Mugs", "Prints", "Gold"]],
      "Keep products at the cutoff."
    )
    equal(
      snapshot(normal.dispatch("Slider", "onChange", 35)),
      [35, ["Prints", "Gold"]],
      "Use a supplied numeric value."
    )
    equal(
      snapshot(normal.dispatch("Slider", "onChange", -50)),
      [0, ["Mugs", "Prints", "Pins", "Gold"]],
      "Clamp low inputs."
    )
    equal(
      snapshot(normal.dispatch("Slider", "onChange", 105)),
      [100, ["Gold"]],
      "Clamp high inputs."
    )
    equal(
      snapshot(normal.dispatch("Reset", "onPress")),
      [30, ["Mugs", "Prints", "Gold"]],
      "Restore the original cutoff."
    )
    equal(snapshot(high.tree), [100, ["A"]], "Clamp the initial cutoff.")
    equal(
      snapshot(high.dispatch("Slider", "onChange", 0)),
      [0, ["A", "B"]],
      "Apply the second report's slider input."
    )
    equal(
      snapshot(high.dispatch("Reset", "onPress")),
      [100, ["A"]],
      "Reset to the clamped initial cutoff."
    )
  },
  commonMistakes: [
    mistake(
      "INVALID_PROP",
      /onChange.*An action is an object like/,
      thresholdSource.replace(
        'onChange={{ type: "change" }}',
        'onChange="change"'
      ),
      "execute"
    ),
  ],
}

const heading = {
  id: "rename-fulfillment-heading",
  category: "surgical-edit",
  prompt:
    'Rename the selected Heading to "Fulfillment & Returns". Keep it as a directly editable JSX text literal. The remainder of the fulfillment report must stay intact.',
  catalog: catalog({
    Report: container,
    Heading: container,
    Total: { props: { value: number() } },
    Footer: container,
  }),
  catalogDoc:
    "Report, Heading and Footer accept children. Total takes value (number).",
  data: [
    { shipped: 27, returned: 3 },
    { shipped: 0, returned: 2 },
  ],
  edit: {
    component: "Heading",
    kind: "child",
    expected: "Fulfillment & Returns",
    probe: 'Ops <North> & "West"',
    source: `export function View(data) {
  return <Report>
    <Heading>Fulfillment summary</Heading>
    <Total value={data.shipped - data.returned} />
    <Footer>Updated weekly</Footer>
  </Report>
}`,
  },
  assertions({ cases }) {
    equal(
      cases.map(({ tree }) => textOf(only(tree, "Heading"))),
      ["Fulfillment & Returns", "Fulfillment & Returns"],
      "Render the requested heading."
    )
    equal(
      cases.map(({ tree }) => field(tree, "Total", "value")),
      [24, -2],
      "Preserve the total calculation."
    )
    equal(
      cases.map(({ tree }) => textOf(only(tree, "Footer"))),
      ["Updated weekly", "Updated weekly"],
      "Preserve the footer."
    )
  },
}
heading.goldenSource = heading.edit.source.replace(
  "Fulfillment summary",
  '{"Fulfillment & Returns"}'
)
heading.commonMistakes = [
  mistake(
    "INVALID_PROP",
    /unknown prop "text". Allowed props: none/,
    heading.edit.source.replace(
      "<Heading>Fulfillment summary</Heading>",
      '<Heading text="Fulfillment & Returns" />'
    ),
    "execute"
  ),
]

const target = {
  id: "raise-activation-meter-target",
  category: "surgical-edit",
  prompt:
    "Set the selected Meter's max to 125 for the new activation target. Keep the max as a directly editable numeric JSX literal. Preserve the existing activation value, delta card, and note.",
  catalog: catalog({
    Report: container,
    GainCard: gainCard,
    Meter: meter,
    Footer: container,
  }),
  catalogDoc:
    "Report and Footer accept children. GainCard takes label (string), value and delta (numbers). Meter takes label (string), value and max (numbers).",
  data: [
    { active: 82, previous: 73 },
    { active: 54, previous: 68 },
  ],
  edit: {
    component: "Meter",
    kind: "prop",
    key: "max",
    expected: 125,
    probe: 160,
    source: `export function View(data) {
  return <Report>
    <GainCard label="Activation" value={data.active} delta={data.active - data.previous} />
    <Meter label="New accounts" value={data.active} max={100} />
    <Footer>Monthly activation</Footer>
  </Report>
}`,
  },
  assertions({ cases }) {
    equal(
      cases.map(({ tree }) => propsIn(tree, "Meter")),
      [
        [{ label: "New accounts", value: 82, max: 125 }],
        [{ label: "New accounts", value: 54, max: 125 }],
      ],
      "Keep the original data binding and show the new cap."
    )
    equal(
      cases.map(({ tree }) => field(tree, "GainCard", "delta")),
      [9, -14],
      "Preserve the signed delta."
    )
    equal(
      cases.map(({ tree }) => textOf(only(tree, "Footer"))),
      ["Monthly activation", "Monthly activation"],
      "Preserve the note."
    )
  },
}
target.goldenSource = target.edit.source.replace("max={100}", "max={125}")
target.commonMistakes = [
  mistake(
    "INVALID_PROP",
    /max.*Expected a finite number/i,
    target.edit.source.replace("max={100}", 'max="125"'),
    "execute"
  ),
]

const tasks = [
  ranking,
  kpis,
  buckets,
  normalization,
  amounts,
  forecast,
  executive,
  sources,
  coverage,
  regions,
  priority,
  threshold,
  heading,
  target,
]

export { tasks }
