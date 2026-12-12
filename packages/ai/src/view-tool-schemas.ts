import type { ToolSet } from "ai"
import { z } from "zod"

const sourceText = z.string().max(100_000)
const sourceLine = z.number().int().positive()
const moduleSpecifier = z.string().optional()
// Enough for a declaration, its uses and a few text spans in one call; a
// larger change is a rewrite.
const maxEdits = 20
const viewToolSchemas = {
  read_view: {
    description:
      "Read the declaration outline and render budget with {}. Prefer declaration (e.g. initialState, reducer, View) or offset/limit for focused edits, or module to read a shared guest module. Only pass full: true when you need every file, such as before write_view.",
    inputSchema: z
      .strictObject({
        declaration: z
          .string()
          .min(1)
          .describe("Top-level declaration name to read.")
          .optional(),
        offset: sourceLine.optional(),
        limit: sourceLine.optional(),
        module: moduleSpecifier,
        full: z
          .boolean()
          .describe(
            "Only set true when rewriting the whole view with write_view; omit for focused edits."
          )
          .optional(),
      })
      .refine(
        ({ full, declaration, offset, limit }) =>
          full !== true ||
          (declaration === undefined &&
            offset === undefined &&
            limit === undefined),
        "Pass full: true or declaration/offset/limit."
      ),
  },
  write_view: {
    description:
      "Replace the entry view source after a read_view({ full: true }). Stream the source into the preview if the host supports it.",
    inputSchema: z.strictObject({ source: sourceText }),
  },
  edit_view: {
    description:
      "Replace exact spans in the entry view source or a shared guest module. Edits apply in order, each to the text the earlier ones left, and save together or not at all, so declare a component and use it in one call. Pass the exact module specifier for a shared module. Use a unique old_string or set replace_all to replace every occurrence. Omit line-number prefixes.",
    inputSchema: z.strictObject({
      edits: z
        .array(
          z.strictObject({
            old_string: sourceText.min(1),
            new_string: sourceText,
            replace_all: z.boolean().optional(),
          })
        )
        .min(1)
        .max(maxEdits),
      module: moduleSpecifier,
    }),
  },
  edit_element: {
    description:
      "Edit an element at its opening tag's line and column. Pass its current name as expected_tag. Column is required when the line has multiple opening tags. Pass the module specifier for a shared module. Use set_prop with prop and value, remove_prop with prop, set_text with text, rename with tag, replace with jsx, or remove with no additional fields.",
    inputSchema: z.strictObject({
      line: sourceLine,
      expected_tag: sourceText.min(1),
      column: sourceLine.optional(),
      module: moduleSpecifier,
      action: z.enum([
        "set_prop",
        "remove_prop",
        "set_text",
        "rename",
        "replace",
        "remove",
      ]),
      prop: sourceText.optional(),
      value: z
        .union([sourceText, z.number(), z.boolean(), z.null()])
        .optional(),
      text: sourceText.optional(),
      tag: sourceText.optional(),
      jsx: sourceText.optional(),
    }),
  },
  list_components: {
    description:
      "Read the host primitives with their props and required ancestors, how guest components compose them, and the guest state and action contract. Pass a case-sensitive prefix such as Tabs to read only the components whose names start with it. The view's own components are in its source.",
    inputSchema: z.strictObject({
      prefix: z.string().min(1).max(64).optional(),
    }),
  },
} satisfies ToolSet

type ViewToolNames = Partial<Record<keyof typeof viewToolSchemas, string>>

/** One line: an object's expected keys, its unknown keys, then other issues. */
function inputIssues(schema: z.ZodType, input: unknown, error: z.ZodError) {
  const shape = schema instanceof z.ZodObject ? schema.shape : undefined
  const given = typeof input === "object" && input !== null ? input : {}
  const parts = error.issues.flatMap((issue) => {
    const path = issue.path
      .map((key, index) =>
        typeof key === "number"
          ? `[${key}]`
          : `${index ? "." : ""}${String(key)}`
      )
      .join("")
    if (issue.code === "unrecognized_keys") {
      return [`unknown keys${path && ` at ${path}`} ${issue.keys.join(", ")}`]
    }
    // The expected keys already name a missing one.
    if (
      shape !== undefined &&
      issue.path.length === 1 &&
      !Object.hasOwn(given, issue.path[0]!)
    ) {
      return []
    }
    return [`${path || "input"}: ${issue.message}`]
  })
  if (shape !== undefined) {
    const keys = Object.entries(shape).map(([key, field]) =>
      (field as z.ZodType).safeParse(undefined).success ? `${key}?` : key
    )
    parts.unshift(`Expected { ${keys.join(", ")} }`)
  }
  return `${parts.join("; ")}.`
}

export { inputIssues, viewToolSchemas }
export type { ViewToolNames }
