import { afterAll, describe, expect, it } from "vitest"
import { bind } from "../src/bind.js"
import { resolveLimits, Ts0Error } from "../src/errors.js"
import type { Ts0ErrorCode } from "../src/errors.js"
import { compile } from "../src/index.js"
import { parse } from "../src/parse.js"
import { scan } from "../src/scan.js"

// Gate-0 corpus: realistic LLM-authored TypeScript modules run through the
// front end (scan -> parse -> bind) and executable runtime smoke checks. Each
// entry records whether the module is accepted or which diagnostic it is
// refused with, and the suite prints a refusal histogram so acceptance drift
// is visible at a glance.

type Outcome = "OK" | Ts0ErrorCode

type CorpusEntry = {
  readonly name: string
  readonly expect: Outcome
  readonly granted?: Readonly<Record<string, readonly string[]>>
  readonly source: string
}

const HOST = {
  ui: ["format", "formatCurrency", "t"],
  data: ["fetchItems", "now"],
} as const

const CORPUS: readonly CorpusEntry[] = [
  {
    name: "star rating",
    expect: "OK",
    source: `
      type Rating = 0 | 1 | 2 | 3 | 4 | 5

      interface StarProps {
        value: number
        max?: number
        allowHalf?: boolean
      }

      const SLOTS: readonly Rating[] = [1, 2, 3, 4, 5]

      export function stars({ value, max = 5, allowHalf = false }: StarProps): string[] {
        const clamped = Math.min(Math.max(value, 0), max)
        const rounded = allowHalf ? Math.round(clamped * 2) / 2 : Math.round(clamped)
        return SLOTS.filter((i) => i <= max).map((i) =>
          rounded >= i ? "full" : rounded > i - 1 ? "half" : "empty"
        )
      }
    `,
  },
  {
    name: "LLM slip: .push into a local array (front accepts; runtime refuses the method)",
    expect: "OK",
    source: `
      export function evens(xs: number[]): number[] {
        const out: number[] = []
        for (const x of xs) {
          if (x % 2 === 0) {
            out.push(x)
          }
        }
        return out
      }
    `,
  },
  {
    name: "LLM slip: Array.from range",
    expect: "UNKNOWN_IDENTIFIER",
    source: `
      export function range(n: number): number[] {
        return Array.from({ length: n }, (_, i) => i)
      }
    `,
  },
  {
    name: "sidebar nav model",
    expect: "OK",
    source: `
      type NavItem = { id: string; label: string; href: string; children?: NavItem[] }

      const SECTIONS: readonly NavItem[] = [
        { id: "home", label: "Home", href: "/" },
        { id: "reports", label: "Reports", href: "/reports", children: [
          { id: "sales", label: "Sales", href: "/reports/sales" },
        ] },
      ]

      export function sidebar(activeId: string, collapsed: boolean) {
        return SECTIONS.map((item) => ({
          ...item,
          active: item.id === activeId || (item.children ?? []).some((c) => c.id === activeId),
          label: collapsed ? item.label.slice(0, 1) : item.label,
        }))
      }
    `,
  },
  {
    name: "table filter + sort",
    expect: "OK",
    source: `
      type Row = { name: string; region: string; revenue: number }
      type SortKey = keyof Row

      export function filterRows(rows: Row[], query: string, region: string | null, sortKey: SortKey, desc: boolean): Row[] {
        const q = query.trim().toLowerCase()
        const filtered = rows.filter((r) => {
          if (region !== null && r.region !== region) {
            return false
          }
          return q === "" || r.name.toLowerCase().includes(q)
        })
        return [...filtered].toSorted((a, b) => {
          const av = a[sortKey]
          const bv = b[sortKey]
          const cmp = av < bv ? -1 : av > bv ? 1 : 0
          return desc ? -cmp : cmp
        })
      }
    `,
  },
  {
    name: "todo reducer",
    expect: "OK",
    source: `
      type Todo = { id: number; text: string; done: boolean }
      type State = { todos: Todo[]; filter: "all" | "open" | "done" }
      type Action =
        | { type: "add"; id: number; text: string }
        | { type: "toggle"; id: number }
        | { type: "remove"; id: number }
        | { type: "filter"; filter: State["filter"] }

      export function reducer(state: State, action: Action): State {
        switch (action.type) {
          case "add":
            return { ...state, todos: [...state.todos, { id: action.id, text: action.text, done: false }] }
          case "toggle":
            return {
              ...state,
              todos: state.todos.map((t) => (t.id === action.id ? { ...t, done: !t.done } : t)),
            }
          case "remove":
            return { ...state, todos: state.todos.filter((t) => t.id !== action.id) }
          case "filter":
            return { ...state, filter: action.filter }
          default:
            return state
        }
      }
    `,
  },
  {
    name: "optional props with defaults",
    expect: "OK",
    source: `
      interface CardProps {
        title?: string
        subtitle?: string | null
        tags?: readonly string[]
        meta?: { author?: { name?: string } }
      }

      export function card(props: CardProps) {
        const title = props.title ?? "Untitled"
        const author = props.meta?.author?.name ?? "Anonymous"
        const tagLine = props.tags?.length ? props.tags.join(", ") : ""
        return { title, author, tagLine, hasSubtitle: Boolean(props.subtitle) }
      }
    `,
  },
  {
    name: "formatting helpers with host imports",
    expect: "OK",
    granted: HOST,
    source: `
      import { formatCurrency, t } from "ui"

      const UNITS = ["B", "KB", "MB", "GB"] as const

      function fileSize(bytes: number): string {
        let size = bytes
        let unit = 0
        for (const _ of UNITS) {
          if (size < 1024 || unit === UNITS.length - 1) {
            break
          }
          size = size / 1024
          unit = unit + 1
        }
        return \`\${Math.round(size * 10) / 10} \${UNITS[unit]}\`
      }

      export function summary(total: number, bytes: number): string {
        return t("summary", { total: formatCurrency(total, "USD"), size: fileSize(bytes) })
      }

      export { fileSize }
    `,
  },
  {
    name: "LLM slip: grouping via index assignment",
    expect: "DISALLOWED_SYNTAX",
    source: `
      type Sale = { category: string; amount: number }

      export function groupTotals(sales: Sale[]): Array<{ category: string; total: number }> {
        const totals: Record<string, number> = {}
        for (const s of sales) {
          const prev = totals[s.category] ?? 0
          totals[s.category] = prev + s.amount
        }
        return Object.entries(totals).map(([category, total]) => ({ category, total }))
      }
    `,
  },
  {
    name: "LLM slip: new Set for distinct values",
    expect: "DISALLOWED_SYNTAX",
    source: `
      type Sale = { category: string; amount: number }

      export function groupTotals(sales: Sale[]) {
        const categories = [...new Set(sales.map((s) => s.category))]
        return categories
      }
    `,
  },
  {
    name: "pure grouping with reduce",
    expect: "OK",
    source: `
      type Sale = { category: string; amount: number }

      export function groupTotals(sales: Sale[]): Record<string, number> {
        return sales.reduce((acc: Record<string, number>, s: Sale) => ({
          ...acc,
          [s.category]: (acc[s.category] ?? 0) + s.amount,
        }), {})
      }
    `,
  },
  {
    name: "pagination math",
    expect: "OK",
    source: `
      export function paginate(total: number, page: number, perPage: number = 20) {
        const pages = Math.max(1, Math.ceil(total / perPage))
        const current = Math.min(Math.max(1, Math.trunc(page)), pages)
        const start = (current - 1) * perPage
        return {
          pages,
          current,
          start,
          end: Math.min(start + perPage, total),
          hasPrev: current > 1,
          hasNext: current < pages,
        }
      }
    `,
  },
  {
    name: "type guards and predicates",
    expect: "OK",
    source: `
      type Shape = { kind: "circle"; r: number } | { kind: "rect"; w: number; h: number }

      function isCircle(s: Shape): s is Extract<Shape, { kind: "circle" }> {
        return s.kind === "circle"
      }

      export function area(shapes: Shape[]): number {
        let total = 0
        for (const s of shapes) {
          total = total + (isCircle(s) ? 3.14159 * s.r * s.r : s.w * s.h)
        }
        return Math.round(total * 100) / 100
      }
    `,
  },
  {
    name: "status badge lookup",
    expect: "OK",
    source: `
      const COLORS = { ok: "green", warn: "amber", error: "red" } satisfies Record<string, string>
      type Status = keyof typeof COLORS

      export function badge(status: Status | undefined, count: number) {
        const color = status ? COLORS[status] : "gray"
        const label = count > 99 ? "99+" : String(count)
        return { color, label, visible: count > 0 }
      }
    `,
  },
  {
    name: "non-null assertions",
    expect: "OK",
    source: `
      type Cfg = { theme?: { primary?: string } }

      export function primary(cfg: Cfg): string {
        const theme = cfg.theme!
        return theme.primary!.toUpperCase()
      }
    `,
  },
  {
    name: "date-free relative time",
    expect: "OK",
    granted: HOST,
    source: `
      import { now } from "data"

      const MINUTE = 60
      const HOUR = MINUTE * 60
      const DAY = HOUR * 24

      export function ago(ts: number): string {
        const diff = Math.max(0, Math.floor((now() - ts) / 1000))
        if (diff < MINUTE) {
          return "just now"
        }
        if (diff < HOUR) {
          return \`\${Math.floor(diff / MINUTE)}m ago\`
        }
        if (diff < DAY) {
          return \`\${Math.floor(diff / HOUR)}h ago\`
        }
        return \`\${Math.floor(diff / DAY)}d ago\`
      }
    `,
  },
  {
    name: "export const arrow component",
    expect: "OK",
    source: `
      export const formatPrice = (cents: number) => {
        const whole = Math.floor(Math.abs(cents) / 100)
        const rem = String(Math.abs(cents) % 100).padStart(2, "0")
        return \`\${cents < 0 ? "-" : ""}$\${whole}.\${rem}\`
      }
    `,
  },
  {
    name: "LLM slip: export const non-function",
    expect: "MISSING_EXPORT",
    source: `
      export const VERSION = 1
    `,
  },
  {
    name: "LLM slip: generic reduce",
    expect: "UNSUPPORTED_TYPE",
    source: `
      export function sum(xs: number[]): number {
        return xs.reduce<number>((acc, x) => acc + x, 0)
      }
    `,
  },
  {
    name: "LLM slip: throw on invalid input",
    expect: "DISALLOWED_SYNTAX",
    source: `
      export function parseAge(input: string): number {
        const n = Number(input)
        if (!Number.isFinite(n)) {
          throw new Error("invalid age")
        }
        return n
      }
    `,
  },
  {
    name: "LLM slip: classic for loop",
    expect: "DISALLOWED_SYNTAX",
    source: `
      export function range(n: number): number[] {
        const out: number[] = []
        for (let i = 0; i < n; i++) {
          out.push(i)
        }
        return out
      }
    `,
  },
  {
    name: "LLM slip: arrow return type",
    expect: "UNSUPPORTED_TYPE",
    source: `
      export function view(items: string[]) {
        const render = (s: string): string => s.toUpperCase()
        return items.map(render)
      }
    `,
  },
  {
    name: "LLM slip: Math.max spread",
    expect: "DISALLOWED_SYNTAX",
    source: `
      export function peak(values: number[]): number {
        return values.length === 0 ? 0 : Math.max(...values)
      }
    `,
  },
  {
    name: "LLM slip: counter with ++",
    expect: "DISALLOWED_SYNTAX",
    source: `
      export function countDone(items: { done: boolean }[]): number {
        let count = 0
        for (const item of items) {
          if (item.done) count++
        }
        return count
      }
    `,
  },
  {
    name: "LLM slip: storing an import",
    expect: "IMPORT_NOT_VALUE",
    granted: HOST,
    source: `
      import { format } from "ui"

      export function labels(xs: number[]): string[] {
        return xs.map(format)
      }
    `,
  },
  {
    name: "LLM slip: unknown host import",
    expect: "UNKNOWN_IMPORT",
    granted: HOST,
    source: `
      import { sendEmail } from "ui"

      export function notify(to: string) {
        return sendEmail(to)
      }
    `,
  },
  {
    name: "LLM slip: closure mutating outer let",
    expect: "CLOSURE_MUTATION",
    source: `
      export function total(xs: number[]): number {
        let sum = 0
        xs.forEach((x) => {
          sum = sum + x
        })
        return sum
      }
    `,
  },
  {
    name: "LLM slip: computed top-level constant",
    expect: "NON_CONSTANT_INIT",
    source: `
      const DEFAULTS = { pageSize: Math.max(10, 20) }

      export function pageSize(): number {
        return DEFAULTS.pageSize
      }
    `,
  },
  {
    name: "LLM slip: try/catch",
    expect: "DISALLOWED_SYNTAX",
    source: `
      export function safeParse(s: string) {
        try {
          return JSON.parse(s)
        } catch {
          return null
        }
      }
    `,
  },
  {
    name: "LLM slip: ambient console",
    expect: "UNKNOWN_IDENTIFIER",
    source: `
      export function debug(x: unknown) {
        console.log(x)
        return x
      }
    `,
  },
  {
    name: "LLM slip: class component",
    expect: "DISALLOWED_SYNTAX",
    source: `
      class Counter {
        count = 0
      }

      export function make() {
        return 1
      }
    `,
  },
  {
    name: "LLM slip: default export",
    expect: "DISALLOWED_SYNTAX",
    source: `
      export default function App() {
        return { title: "Hello" }
      }
    `,
  },
  {
    name: "LLM slip: ASI hazard with leading bracket",
    expect: "ASI_HAZARD",
    source: `
      export function swap(pair: [number, number]) {
        const copy = pair.slice()
        [copy[0], copy[1]] = [copy[1], copy[0]]
        return copy
      }
    `,
  },
]

const histogram = new Map<Outcome, number>()

// The package lib is ES2022-only; reach the host console without Node/DOM types.
const { console } = globalThis as unknown as {
  console: { log(message: string): void }
}

function run(entry: CorpusEntry): Outcome {
  const limits = resolveLimits()
  const granted = new Map<string, Set<string>>(
    Object.entries(entry.granted ?? {}).map(([m, names]) => [m, new Set(names)])
  )
  try {
    bind(
      entry.source,
      parse(entry.source, scan(entry.source, limits), limits),
      granted
    )
    return "OK"
  } catch (e) {
    if (e instanceof Ts0Error) {
      return e.code
    }
    throw e
  }
}

function byName(name: string): CorpusEntry {
  const found = CORPUS.find((entry) => entry.name === name)
  if (!found) {
    throw new Error(`Missing corpus entry: ${name}`)
  }
  return found
}

describe("Gate-0 corpus (front end)", () => {
  it.each(CORPUS.map((entry) => [entry.name, entry] as const))(
    "%s",
    (_name, entry) => {
      const outcome = run(entry)
      histogram.set(outcome, (histogram.get(outcome) ?? 0) + 1)
      expect(outcome).toBe(entry.expect)
    }
  )

  it("has a representative mix of accepts and refusals", () => {
    const accepted = CORPUS.filter((e) => e.expect === "OK").length
    expect(CORPUS.length).toBeGreaterThanOrEqual(20)
    expect(accepted).toBeGreaterThanOrEqual(10)
    expect(CORPUS.length - accepted).toBeGreaterThanOrEqual(10)
  })

  afterAll(() => {
    const rows = [...histogram.entries()].sort((a, b) => b[1] - a[1])
    const total = rows.reduce((n, [, c]) => n + c, 0)
    const lines = rows.map(
      ([code, count]) =>
        `  ${code.padEnd(20)} ${String(count).padStart(3)}  ${"#".repeat(count)}`
    )
    console.log(
      `\nGate-0 front-end outcomes (${total} modules):\n${lines.join("\n")}\n`
    )
  })
})

describe("Gate-0 corpus (executable)", () => {
  const hostImports = {
    ui: {
      formatCurrency: (v: unknown, ccy: unknown) =>
        `${String(ccy)} ${Number(v).toFixed(2)}`,
      t: (key: unknown, vars: unknown) =>
        `${String(key)}:${JSON.stringify(vars)}`,
    },
    data: {
      now: () => 1_700_000_000_000,
    },
  }

  it("executes all valid corpus modules end-to-end with expected outputs", () => {
    expect(
      compile(byName("star rating").source).call("stars", [
        { value: 3.4, max: 5, allowHalf: true },
      ])
    ).toEqual(["full", "full", "full", "half", "empty"])

    expect(
      compile(byName("sidebar nav model").source).call("sidebar", [
        "sales",
        true,
      ])
    ).toEqual([
      { id: "home", label: "H", href: "/", active: false },
      {
        id: "reports",
        label: "R",
        href: "/reports",
        children: [{ id: "sales", label: "Sales", href: "/reports/sales" }],
        active: true,
      },
    ])

    expect(
      compile(byName("table filter + sort").source).call("filterRows", [
        [
          { name: "Beta", region: "EU", revenue: 10 },
          { name: "Alpha", region: "EU", revenue: 50 },
          { name: "Gamma", region: "US", revenue: 99 },
        ],
        "a",
        "EU",
        "revenue",
        true,
      ])
    ).toEqual([
      { name: "Alpha", region: "EU", revenue: 50 },
      { name: "Beta", region: "EU", revenue: 10 },
    ])

    const todoProg = compile(byName("todo reducer").source)
    const s1 = todoProg.call("reducer", [
      { todos: [], filter: "all" },
      { type: "add", id: 1, text: "Ship ts0" },
    ])
    expect(todoProg.call("reducer", [s1, { type: "toggle", id: 1 }])).toEqual({
      todos: [{ id: 1, text: "Ship ts0", done: true }],
      filter: "all",
    })

    expect(
      compile(byName("optional props with defaults").source).call("card", [
        { tags: ["a", "b"], subtitle: "ok" },
      ])
    ).toEqual({
      title: "Untitled",
      author: "Anonymous",
      tagLine: "a, b",
      hasSubtitle: true,
    })

    const fmtProg = compile(
      byName("formatting helpers with host imports").source,
      {
        imports: hostImports,
      }
    )
    expect(fmtProg.call("fileSize", [2048])).toBe("2 KB")
    expect(fmtProg.call("summary", [12.5, 2048])).toBe(
      'summary:{"total":"USD 12.50","size":"2 KB"}'
    )

    expect(
      compile(byName("pure grouping with reduce").source).call("groupTotals", [
        [
          { category: "a", amount: 5 },
          { category: "b", amount: 3 },
          { category: "a", amount: 7 },
        ],
      ])
    ).toEqual({ a: 12, b: 3 })

    expect(
      compile(byName("pagination math").source).call("paginate", [45, 2, 20])
    ).toEqual({
      pages: 3,
      current: 2,
      start: 20,
      end: 40,
      hasPrev: true,
      hasNext: true,
    })

    expect(
      compile(byName("type guards and predicates").source).call("area", [
        [
          { kind: "circle", r: 1 },
          { kind: "rect", w: 2, h: 3 },
        ],
      ])
    ).toBe(9.14)

    expect(
      compile(byName("status badge lookup").source).call("badge", ["warn", 120])
    ).toEqual({ color: "amber", label: "99+", visible: true })

    expect(
      compile(byName("non-null assertions").source).call("primary", [
        { theme: { primary: "teal" } },
      ])
    ).toBe("TEAL")

    expect(
      compile(byName("date-free relative time").source, {
        imports: hostImports,
      }).call("ago", [1_700_000_000_000 - 125_000])
    ).toBe("2m ago")

    expect(
      compile(byName("export const arrow component").source).call(
        "formatPrice",
        [1905]
      )
    ).toBe("$19.05")
  })

  it("refuses runtime-disallowed .push() slip even when front end accepts", () => {
    const pushProg = compile(
      byName(
        "LLM slip: .push into a local array (front accepts; runtime refuses the method)"
      ).source
    )
    expect(() => pushProg.call("evens", [[1, 2, 3, 4]])).toThrow(Ts0Error)
  })
})
