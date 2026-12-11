import type { ComponentProps, ReactNode } from "react"
import { generate, parse } from "sugar-high/core"
import type { ParseOptions, TokenType } from "sugar-high/core"
import { lang, languages } from "sugar-high/lang"
import { cn } from "@/lib/utils"
import { Icon } from "./icon"
import { parseUnifiedDiff } from "./parse-unified-diff"
import type { DiffLine, DiffLineKind } from "./parse-unified-diff"

type DiffViewProps = Omit<ComponentProps<"div">, "children"> & {
  /** File path shown in the header. */
  readonly path: string
  /** Unified diff text with `@@ -a,b +c,d @@` hunks. */
  readonly patch: string
  /** Language name, alias or extension, used for syntax colors. */
  readonly language?: string
  /** Show at most this many lines, then a hidden-lines footer. */
  readonly maxLines?: number
  /** Tighter rows and no file header. */
  readonly compact?: boolean
}

// Primer Dark "prettylights" syntax colors.
const tokenColors: Partial<Record<TokenType, string>> = {
  keyword: "text-[#ff7b72]",
  string: "text-[#a5d6ff]",
  comment: "text-[#8b949e] italic",
  class: "text-[#d2a8ff]",
  entity: "text-[#d2a8ff]",
  property: "text-[#79c0ff]",
  jsxliterals: "text-[#e6edf3]",
}

const rowStyles: Record<DiffLineKind, string> = {
  hunk: "bg-gh-diff-hunk text-gh-diff-hunk-fg",
  context: "",
  add: "bg-gh-diff-add",
  del: "bg-gh-diff-del",
  note: "text-gh-fg-muted",
}

const gutterStyles: Record<DiffLineKind, string> = {
  hunk: "bg-gh-diff-hunk",
  context: "",
  add: "bg-gh-diff-add-gutter text-gh-fg",
  del: "bg-gh-diff-del-gutter text-gh-fg",
  note: "",
}

const markers: Record<DiffLineKind, string> = {
  hunk: "",
  context: " ",
  add: "+",
  del: "-",
  note: "",
}

function syntaxFor(language: string | undefined): ParseOptions | null {
  if (!language) {
    return null
  }
  const id = lang(language)
  if (!id || id === "plaintext") {
    return null
  }
  return languages.find((entry) => entry.id === id)?.config ?? {}
}

/** Renders one line as React text nodes; it never injects markup. */
function highlightLine(text: string, syntax: ParseOptions | null): ReactNode {
  if (!syntax || text.length === 0) {
    return text
  }
  const [line] = generate(parse(text, syntax))
  if (!line) {
    return text
  }
  return line.children.map((token, index) => {
    const value = token.children.map((child) => child.value).join("")
    const color = tokenColors[token.tokenType]
    return color ? (
      <span key={index} className={color}>
        {value}
      </span>
    ) : (
      value
    )
  })
}

function DiffStat({ added, removed }: { added: number; removed: number }) {
  const total = added + removed
  const blocks = 5
  const green = total === 0 ? 0 : Math.round((added / total) * blocks)
  const red =
    total === 0
      ? 0
      : Math.min(blocks - green, Math.ceil((removed / total) * blocks))
  return (
    <span className="flex items-center gap-2 font-mono text-xs">
      <span className="text-gh-success-fg">+{added}</span>
      <span className="text-gh-danger-fg">−{removed}</span>
      <span className="flex gap-px" aria-hidden="true">
        {Array.from({ length: blocks }, (_, index) => (
          <span
            key={index}
            className={cn(
              "size-2 rounded-[1px]",
              index < green
                ? "bg-gh-success-fg"
                : index < green + red
                  ? "bg-gh-danger-fg"
                  : "bg-gh-control-hover"
            )}
          />
        ))}
      </span>
    </span>
  )
}

function DiffRow({
  line,
  syntax,
  compact,
}: {
  line: DiffLine
  syntax: ParseOptions | null
  compact: boolean
}) {
  const cell = compact ? "leading-4" : "leading-5"
  if (line.kind === "hunk" || line.kind === "note") {
    return (
      <tr className={rowStyles[line.kind]} data-diff-line={line.kind}>
        <td
          colSpan={2}
          className={cn("select-none", gutterStyles[line.kind], cell)}
        />
        <td className={cn("px-2.5 whitespace-pre", cell)}>{line.text}</td>
      </tr>
    )
  }
  const number = cn(
    "w-[1%] min-w-10 px-2 text-right align-top text-gh-fg-muted select-none tabular-nums",
    gutterStyles[line.kind],
    cell
  )
  return (
    <tr className={rowStyles[line.kind]} data-diff-line={line.kind}>
      <td className={number}>{line.oldLine ?? ""}</td>
      <td className={number}>{line.newLine ?? ""}</td>
      <td className={cn("pr-4 whitespace-pre", cell)}>
        <span
          aria-hidden="true"
          className={cn(
            "inline-block w-5 pl-2 select-none",
            line.kind === "add" && "text-gh-diff-add-fg",
            line.kind === "del" && "text-gh-diff-del-fg"
          )}
        >
          {markers[line.kind]}
        </span>
        {highlightLine(line.text, syntax)}
      </td>
    </tr>
  )
}

/** A GitHub Dark unified diff for one file. Parsing happens in host code. */
function DiffView({
  path,
  patch,
  language,
  maxLines,
  compact = false,
  className,
  ...props
}: DiffViewProps) {
  const lines = parseUnifiedDiff(patch)
  const syntax = syntaxFor(language)
  const added = lines.filter((line) => line.kind === "add").length
  const removed = lines.filter((line) => line.kind === "del").length
  const limit =
    maxLines !== undefined && Number.isFinite(maxLines) && maxLines >= 0
      ? Math.floor(maxLines)
      : lines.length
  const shown = lines.slice(0, limit)
  const hidden = lines
    .slice(limit)
    .filter((line) => line.kind !== "hunk").length

  return (
    <div
      data-slot="diff-view"
      data-path={path}
      data-compact={compact || undefined}
      className={cn(
        "overflow-hidden rounded-md border border-gh-border bg-gh-canvas text-gh-fg",
        className
      )}
      {...props}
    >
      {compact ? null : (
        <div className="flex min-w-0 items-center gap-2 border-b border-gh-border bg-gh-subtle px-3 py-2">
          <Icon name="file-diff" size={14} className="text-gh-fg-muted" />
          <span className="min-w-0 truncate font-mono text-xs font-semibold">
            {path}
          </span>
          {language ? (
            <span className="shrink-0 rounded-full border border-gh-border px-1.5 text-[11px] leading-4 text-gh-fg-muted">
              {language}
            </span>
          ) : null}
          <span className="ml-auto shrink-0">
            <DiffStat added={added} removed={removed} />
          </span>
        </div>
      )}
      <div className="overflow-x-auto">
        <table
          className={cn(
            "w-full border-collapse font-mono",
            compact ? "text-[11px]" : "text-xs"
          )}
        >
          <tbody>
            {shown.map((line, index) => (
              <DiffRow
                key={index}
                line={line}
                syntax={syntax}
                compact={compact}
              />
            ))}
          </tbody>
        </table>
      </div>
      {lines.length === 0 ? (
        <div className="px-3 py-2 text-xs text-gh-fg-muted">
          No changes to show.
        </div>
      ) : null}
      {hidden > 0 ? (
        <div className="border-t border-gh-border bg-gh-subtle px-3 py-1.5 text-xs text-gh-fg-muted">
          {hidden} more {hidden === 1 ? "line" : "lines"} hidden
        </div>
      ) : null}
    </div>
  )
}

export { DiffView }
export type { DiffViewProps }
