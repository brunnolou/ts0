import { Fragment, type ReactNode } from "react"

const colors = {
  keyword: "text-[color:var(--sh-keyword,var(--brand))]",
  string: "text-[color:var(--sh-string,#e7d99a)]",
  entity: "text-[color:var(--sh-entity,#b9c5ff)]",
  class: "text-[color:var(--sh-class,#ffbeab)]",
  comment: "text-[color:var(--sh-comment,#b1b8c5)]",
}

const hostColors = {
  ...colors,
  property: "text-[color:var(--sh-property)]",
  sign: "text-[color:var(--sh-sign)]",
  jsxliterals: "text-[color:var(--sh-jsxliterals)]",
}

type ColorRange = [start: number, end: number, color: keyof typeof hostColors]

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
      <span key={start} className={hostColors[color]}>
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

export { colors, hostColors, Highlight, HighlightLine }
export type { ColorRange }
