import { parse } from "sugar-high/core"
import * as typescript from "sugar-high/lang/typescript"
import { colors, type ColorRange } from "./highlight"

function syntaxLines(code: string): ColorRange[][] {
  return parse(code, typescript).lines.map(({ tokens }) => {
    const ranges: ColorRange[] = []
    let start = 0
    for (const { type, value } of tokens) {
      const end = start + value.length
      if (Object.hasOwn(colors, type)) {
        ranges.push([start, end, type as keyof typeof colors])
      }
      start = end
    }
    return ranges
  })
}

export { syntaxLines }
