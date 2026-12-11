import type { ValidatedTreeNode } from "@ts0/react"

/**
 * A host's reason for refusing a view. `code` is upper snake case of at most
 * 64 characters; `message` is a nonempty string of at most 4 KiB of UTF-8. A
 * value of any other shape becomes the caller's fixed refusal.
 */
type ViewRefusal = { readonly code: string; readonly message: string }

/**
 * CSS for a rendered tree, the one `view.render()` returns, or why the host
 * refuses it. It runs after every render.
 */
type ViewStyles = (
  tree: ValidatedTreeNode
) => string | ViewRefusal | Promise<string | ViewRefusal>

const refusalCode = /^[A-Z][A-Z0-9_]{0,63}$/
const maxRefusalBytes = 4096
const stylesFailed: ViewRefusal = {
  code: "STYLES_FAILED",
  message: "The host could not compute styles for this view.",
}

// UTF-8 length of text without encoding it. Lone surrogates count 3.
function utf8Length(text: string) {
  let bytes = 0
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    if (code < 0x80) {
      bytes += 1
    } else if (code < 0x800) {
      bytes += 2
    } else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      (text.charCodeAt(index + 1) & 0xfc00) === 0xdc00
    ) {
      bytes += 4
      index++
    } else {
      bytes += 3
    }
  }
  return bytes
}

/** A well-formed host refusal, or `fallback` for any other value. */
function admitRefusal(value: unknown, fallback: ViewRefusal): ViewRefusal {
  try {
    if (typeof value !== "object" || value === null) {
      return fallback
    }
    const { code, message } = value as Record<string, unknown>
    return typeof code === "string" &&
      refusalCode.test(code) &&
      typeof message === "string" &&
      message !== "" &&
      message.length <= maxRefusalBytes &&
      utf8Length(message) <= maxRefusalBytes
      ? { code, message }
      : fallback
  } catch {
    // A throwing getter is malformed too.
    return fallback
  }
}

/**
 * A styles hook's CSS, or its refusal. A throw or any other value refuses
 * with a fixed reason, so no host error text reaches the model.
 */
async function computeStyles(
  styles: ViewStyles,
  tree: ValidatedTreeNode
): Promise<string | ViewRefusal> {
  try {
    const result = await styles(tree)
    return typeof result === "string"
      ? result
      : admitRefusal(result, stylesFailed)
  } catch {
    return stylesFailed
  }
}

export { admitRefusal, computeStyles, utf8Length }
export type { ViewRefusal, ViewStyles }
