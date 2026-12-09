import { parse } from "sugar-high/core"
import * as typescript from "sugar-high/lang/typescript"
import { colors, hostColors, type ColorRange } from "./highlight"

function syntaxLines(code: string, host = false): ColorRange[][] {
  const palette = host ? hostColors : colors
  return parse(code, typescript).lines.map(({ tokens }) => {
    const ranges: ColorRange[] = []
    let start = 0
    for (const { type, value } of tokens) {
      const end = start + value.length
      if (Object.hasOwn(palette, type)) {
        ranges.push([start, end, type as keyof typeof hostColors])
      }
      start = end
    }
    return ranges
  })
}

function guestSyntaxLines(code: string, markdown = false) {
  return syntaxLines(markdown ? code.replace(/^```[^\n]*/gm, "") : code)
}

export { guestSyntaxLines, syntaxLines }
