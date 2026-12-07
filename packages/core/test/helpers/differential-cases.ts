import type { Arg } from "../../src/index.js"

const differentialCases = {
  compute: {
    source: `
      export function compute(a: number, b: number, flag: boolean) {
        const arith = (a + b) * 3 - (a % 4) + (-b) / 2
        const u = +flag + Number(!flag)
        return {
          arith,
          u,
          types: [typeof a, typeof flag, typeof "x", typeof null, typeof undefined],
        }
      }
    `,
    exportName: "compute",
    inputs: [
      [10, 4, true],
      [-7, 3, false],
      [0, 2, true],
    ],
  },
  strOps: {
    source: `
      export function strOps(s: string) {
        return {
          len: s.length,
          ch0: s[0],
          chAt: s.charAt(1),
          atNeg: s.at(-1),
          slice: s.slice(1, -1),
          sub: s.substring(2, 5),
          idx: s.indexOf("ab"),
          lastIdx: s.lastIndexOf("ab"),
          inc: s.includes("cd"),
          sw: s.startsWith("  ab"),
          ew: s.endsWith("  "),
          trimmed: s.trim(),
          trimStart: s.trimStart(),
          trimEnd: s.trimEnd(),
          lower: s.toLowerCase(),
          upper: s.toUpperCase(),
          split: s.trim().split("-"),
          padS: "7".padStart(3, "0"),
          padE: "7".padEnd(3, "_"),
          repeat: "ha".repeat(3),
        }
      }
    `,
    exportName: "strOps",
    inputs: [["  ab-cd-ab  "], ["abc"], ["xyz"]],
  },
  arrHofs: {
    source: `
      export function arrHofs(nums: number[]) {
        const mapped = nums.map((x, idx) => x * 2 + idx)
        const filtered = mapped.filter((x) => x > 5)
        const sum = filtered.reduce((acc, x) => acc + x, 0)
        const found = nums.find((x) => x % 2 === 0)
        const foundIdx = nums.findIndex((x) => x % 2 === 0)
        const hasBig = nums.some((x) => x > 10)
        const allPos = nums.every((x) => x > 0)
        const nested = [[1, [2, 3]], [4]].flat(2)
        const expanded = nums.map((x) => [x, -x]).flat()
        return {
          mapped,
          filtered,
          sum,
          found,
          foundIdx,
          hasBig,
          allPos,
          nested,
          expanded,
        }
      }
    `,
    exportName: "arrHofs",
    inputs: [[[1, 2, 3, 4, 5]], [[3, 5, 11]], [[]]],
  },
  sortOps: {
    source: `
      export function sortOps(nums: number[], words: string[]) {
        const defaultNumSort = nums.toSorted()
        const numericAsc = nums.toSorted((a, b) => a - b)
        const numericDesc = nums.toSorted((a, b) => b - a)
        const byWordLen = words.toSorted((a, b) => a.length - b.length)
        const wordsSorted = words.toSorted()
        const reversed = nums.toReversed()
        return {
          defaultNumSort,
          numericAsc,
          numericDesc,
          byWordLen,
          wordsSorted,
          reversed,
          originalUnchanged: nums,
        }
      }
    `,
    exportName: "sortOps",
    inputs: [
      [
        [3, 1, 4, 1, 5, 9, 2, 6],
        ["delta", "alpha", "charlie", "bravo", "hi"],
      ],
      [
        [10, 2, 1, 20],
        ["bb", "a", "ccc"],
      ],
      [[], []],
    ],
  },
  check: {
    source: `
      function isEven(n: number): boolean {
        if (n === 0) {
          return true
        }
        return isOdd(n - 1)
      }
      function isOdd(n: number): boolean {
        if (n === 0) {
          return false
        }
        return isEven(n - 1)
      }
      function fib(n: number): number {
        if (n <= 1) {
          return n
        }
        return fib(n - 1) + fib(n - 2)
      }
      export function check(n: number) {
        return { even: isEven(n), odd: isOdd(n), fib: fib(n) }
      }
    `,
    exportName: "check",
    inputs: [[0], [1], [6], [9]],
  },
  queryReport: {
    source: `
      export function queryReport(
        rows: { id: string; dept: string; score: number; active: boolean }[],
        minScore: number,
        pageSize: number
      ) {
        const eligible = rows
          .filter((r) => r.active && r.score >= minScore)
          .toSorted((a, b) =>
            b.score !== a.score
              ? b.score - a.score
              : a.id < b.id
                ? -1
                : a.id > b.id
                  ? 1
                  : 0
          )

        let seenDepts: string[] = []
        for (const row of eligible) {
          if (!seenDepts.includes(row.dept)) {
            seenDepts = [...seenDepts, row.dept]
          }
        }
        const deptCounts = Object.fromEntries(
          seenDepts.map((d) => [
            d,
            eligible.filter((r) => r.dept === d).length,
          ])
        )

        return {
          total: eligible.length,
          top: eligible.slice(0, pageSize).map((r) => ({ id: r.id, score: r.score })),
          deptCounts,
        }
      }
    `,
    exportName: "queryReport",
    inputs: [
      [
        [
          { id: "u3", dept: "eng", score: 88, active: true },
          { id: "u1", dept: "eng", score: 95, active: true },
          { id: "u2", dept: "design", score: 95, active: true },
          { id: "u4", dept: "sales", score: 99, active: false },
          { id: "u5", dept: "design", score: 60, active: true },
        ],
        70,
        2,
      ],
    ],
  },
  unicodeSpread: {
    source: `
      export function unicodeSpread(s: string) {
        const chars = [...s]
        const [first, second, ...rest] = s
        return { chars, first: first ?? null, second: second ?? null, rest }
      }
    `,
    exportName: "unicodeSpread",
    inputs: [["😀a🚀"], ["🇺🇸x"], [""], ["\uD800x"]],
  },
  lastIdxChecks: {
    source: `
      export function lastIdxChecks() {
        const xs = [1, 2, 1]
        return {
          omitted: xs.lastIndexOf(1),
          undef: xs.lastIndexOf(1, undefined),
          nullFrom: xs.lastIndexOf(1, null as unknown as number),
          strFrom: xs.lastIndexOf(1, "1" as unknown as number),
          negFrom: xs.lastIndexOf(1, -2),
          strUndef: "aba".lastIndexOf("a", undefined),
        }
      }
    `,
    exportName: "lastIdxChecks",
    inputs: [[]],
  },
} satisfies Record<
  string,
  { source: string; exportName: string; inputs: readonly (readonly Arg[])[] }
>

export { differentialCases }
