import { Fragment, type ReactNode } from "react"

const colors = {
  keyword: "text-brand",
  string: "text-[#e7d99a]",
  entity: "text-[#b9c5ff]",
  class: "text-[#ffbeab]",
  comment: "text-[#b1b8c5]",
}

type ColorRange = [start: number, end: number, color: keyof typeof colors]

function HighlightLine({
  text,
  ranges,
}: {
  text: string
  ranges: ColorRange[]
}) {
  const parts: ReactNode[] = []
  let at = 0
  for (const [start, end, color] of ranges) {
    if (start >= text.length) {
      break
    }
    parts.push(text.slice(at, start))
    parts.push(
      <span key={start} className={colors[color]}>
        {text.slice(start, end)}
      </span>
    )
    at = end
  }
  parts.push(text.slice(at))
  return parts
}

function Highlight({ code, lines }: { code: string; lines: ColorRange[][] }) {
  return code.split("\n").map((text, i) => (
    <Fragment key={i}>
      {i > 0 && "\n"}
      <HighlightLine text={text} ranges={lines[i]} />
    </Fragment>
  ))
}

export { colors, Highlight, HighlightLine }
export type { ColorRange }
