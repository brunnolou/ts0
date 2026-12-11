import { describe, expect, it } from "vitest"
import { parseUnifiedDiff } from "../src/components/github/parse-unified-diff.ts"
import { mockPr } from "../src/data/mock-pr.ts"

describe("parseUnifiedDiff", () => {
  it("numbers old and new lines across hunks", () => {
    const lines = parseUnifiedDiff(
      [
        "diff --git a/x.ts b/x.ts",
        "--- a/x.ts",
        "+++ b/x.ts",
        "@@ -3,3 +3,3 @@ function x() {",
        " keep",
        "-old",
        "+new",
        "@@ -20,1 +20,2 @@",
        " tail",
        "+added",
        "\\ No newline at end of file",
        "",
      ].join("\n")
    )
    expect(lines).toEqual([
      {
        kind: "hunk",
        oldLine: null,
        newLine: null,
        text: "@@ -3,3 +3,3 @@ function x() {",
      },
      { kind: "context", oldLine: 3, newLine: 3, text: "keep" },
      { kind: "del", oldLine: 4, newLine: null, text: "old" },
      { kind: "add", oldLine: null, newLine: 4, text: "new" },
      { kind: "hunk", oldLine: null, newLine: null, text: "@@ -20,1 +20,2 @@" },
      { kind: "context", oldLine: 20, newLine: 20, text: "tail" },
      { kind: "add", oldLine: null, newLine: 21, text: "added" },
      {
        kind: "note",
        oldLine: null,
        newLine: null,
        text: "\\ No newline at end of file",
      },
    ])
  })

  it("keeps a malformed hunk header as a note", () => {
    expect(parseUnifiedDiff("@@ nope @@\n+x")).toEqual([
      { kind: "note", oldLine: null, newLine: null, text: "@@ nope @@" },
    ])
  })

  it("matches the counts of every mock file", () => {
    for (const file of mockPr.files) {
      const lines = parseUnifiedDiff(file.patch)
      expect(lines.filter((line) => line.kind === "add")).toHaveLength(
        file.additions
      )
      expect(lines.filter((line) => line.kind === "del")).toHaveLength(
        file.deletions
      )
    }
  })
})
