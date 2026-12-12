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
      // The length check bounds the encoding to 12 KiB.
      new TextEncoder().encode(message).byteLength <= maxRefusalBytes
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

export { admitRefusal, computeStyles }
export type { ViewRefusal, ViewStyles }
