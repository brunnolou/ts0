type StyleErrorCode =
  "INVALID_STYLE" | "DISALLOWED_PROPERTY" | "UNSAFE_VALUE" | "STYLE_LIMIT"

class StyleError extends Error {
  constructor(
    readonly code: StyleErrorCode,
    message: string
  ) {
    super(message)
    this.name = "StyleError"
  }
}

const brackets = { "(": ")", "[": "]" } as const

// Braces, angle brackets and `!` can leave a declaration in a sheet or markup.
function verifyValue(value: string) {
  if (
    /[;\\{}<>!\u0000-\u0008\u000a-\u001f\u007f]|\/\*|\*\/|url\s*\(/i.test(value)
  ) {
    throw new StyleError("UNSAFE_VALUE", "Use self-contained CSS values.")
  }

  const pending: string[] = []
  let quote = ""
  let afterComma = false
  let hasItem = false
  for (const character of value) {
    if (quote) {
      if (character === quote) {
        quote = ""
      }
    } else if (character === '"' || character === "'") {
      quote = character
    } else if (Object.hasOwn(brackets, character)) {
      pending.push(brackets[character as keyof typeof brackets])
    } else if (")]".includes(character)) {
      if (pending.pop() !== character) {
        throw new StyleError("UNSAFE_VALUE", "CSS brackets must balance.")
      }
    } else if (character === "," && !pending.length) {
      if (!hasItem || afterComma) {
        throw new StyleError(
          "UNSAFE_VALUE",
          "CSS lists require a value before each comma."
        )
      }
      afterComma = true
      continue
    }
    if (character !== " " && character !== "\t") {
      hasItem = true
      afterComma = false
    }
  }
  if (quote || pending.length || afterComma) {
    throw new StyleError(
      "UNSAFE_VALUE",
      "CSS quotes, brackets and lists must be complete."
    )
  }
}

export { StyleError, verifyValue }
export type { StyleErrorCode }
