type DiffLineKind = "hunk" | "context" | "add" | "del" | "note"

type DiffLine = {
  readonly kind: DiffLineKind
  /** Line number in the old file, or null when the line is not in it. */
  readonly oldLine: number | null
  /** Line number in the new file, or null when the line is not in it. */
  readonly newLine: number | null
  /** The line without its leading `+`, `-` or space marker. */
  readonly text: string
}

const hunkHeader = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/

/**
 * Splits a unified diff into numbered lines. File headers before the first
 * hunk are dropped. A malformed hunk header becomes a note line, and lines
 * after it are numbered from the last good hunk.
 */
function parseUnifiedDiff(patch: string): DiffLine[] {
  const source = patch.endsWith("\n") ? patch.slice(0, -1) : patch
  const lines: DiffLine[] = []
  let inHunk = false
  let oldLine = 0
  let newLine = 0
  for (const raw of source.split("\n")) {
    if (raw.startsWith("@@")) {
      const match = hunkHeader.exec(raw)
      if (!match) {
        lines.push({ kind: "note", oldLine: null, newLine: null, text: raw })
        continue
      }
      inHunk = true
      oldLine = Number(match[1])
      newLine = Number(match[2])
      lines.push({ kind: "hunk", oldLine: null, newLine: null, text: raw })
      continue
    }
    if (!inHunk) {
      continue
    }
    const marker = raw.charAt(0)
    const text = raw.slice(1)
    if (marker === "+") {
      lines.push({ kind: "add", oldLine: null, newLine, text })
      newLine += 1
    } else if (marker === "-") {
      lines.push({ kind: "del", oldLine, newLine: null, text })
      oldLine += 1
    } else if (marker === "\\") {
      lines.push({ kind: "note", oldLine: null, newLine: null, text: raw })
    } else {
      // A space marker, or an empty line whose trailing space was stripped.
      lines.push({ kind: "context", oldLine, newLine, text })
      oldLine += 1
      newLine += 1
    }
  }
  return lines
}

export { parseUnifiedDiff }
export type { DiffLine, DiffLineKind }
