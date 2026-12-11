import type { Arg, CallMetrics, Limits } from "@ts0/core"
import { compileTsxView, formatRenderError } from "@ts0/react"
import type { Catalog } from "@ts0/react"
import type { ToolSet } from "ai"
import {
  applyElementEdit,
  numberLines,
  ownModule,
  parseElementEdit,
  readSourceSlice,
  rejectedWrite,
  replaceSourceSpan,
  sourceLines,
} from "./source-tools.js"
import { viewToolSchemas } from "./view-tool-schemas.js"
import type { ViewToolNames } from "./view-tool-schemas.js"

type ViewSnapshot = {
  readonly revision: string | number
  readonly source: string
  readonly modules?: Readonly<Record<string, string>>
}

type ViewDocument = {
  read(): ViewSnapshot | Promise<ViewSnapshot>
  /** Atomically commit if the revision still matches. Every change must advance it. */
  commit(
    expectedRevision: ViewSnapshot["revision"],
    next: Omit<ViewSnapshot, "revision">
  ): boolean | Promise<boolean>
}

type Ts0ViewToolsOptions = {
  readonly catalog: Catalog
  readonly data?: Arg
  readonly limits?: Limits
  readonly document?: ViewDocument
  readonly toolNames?: ViewToolNames
  readonly componentNotes?: readonly string[]
  readonly guestReference?: string
}

type ViewToolKey = keyof typeof viewToolSchemas

const writeKeys: ReadonlySet<ViewToolKey> = new Set([
  "write_view",
  "edit_view",
  "edit_element",
])

function viewFailure(code: string, message: string) {
  return { ok: false as const, error: { code, message } }
}

function createTs0ViewTools({
  catalog,
  data,
  limits,
  document,
  toolNames,
  componentNotes = [],
  guestReference = "Export View(data) and import catalog names from the provided module. For an interactive view, also export initialState(data) and reducer(state, action), then use View(data, state). Describe an action with { type, payload? }.",
}: Ts0ViewToolsOptions) {
  const keys = Object.keys(viewToolSchemas) as ViewToolKey[]
  const names = new Map(keys.map((key) => [key, toolNames?.[key] ?? key]))
  const byName = new Map(keys.map((key) => [names.get(key)!, key]))
  if (byName.size !== keys.length || [...byName.keys()].some((name) => !name)) {
    throw new TypeError("View tool names must be distinct and nonempty.")
  }
  const fullReads = new WeakMap<ViewDocument, ViewSnapshot["revision"]>()

  function renderBudget({
    source,
    modules,
  }: Omit<ViewSnapshot, "revision">): CallMetrics {
    const view = compileTsxView(source, { catalog, limits, modules })
    return view.initialState === undefined
      ? view.renderWithMetrics(data).metrics
      : view.renderWithMetrics(data, view.initialState(data)).metrics
  }

  async function execute(name: string, input: unknown, target = document) {
    const key = byName.get(name)
    const result = await run(key, input, target)
    return result.ok || key === undefined || !writeKeys.has(key)
      ? result
      : rejectedWrite(result)
  }

  async function run(
    key: ViewToolKey | undefined,
    input: unknown,
    target: ViewDocument | undefined
  ) {
    if (key === undefined) {
      return viewFailure("UNKNOWN_TOOL", "This tool is unavailable.")
    }
    if (key === "list_components") {
      const parsed = viewToolSchemas[key].inputSchema.safeParse(input)
      if (!parsed.success) {
        return viewFailure("INVALID_TOOL_INPUT", parsed.error.message)
      }
      return {
        ok: true as const,
        module: catalog.module,
        components: Object.fromEntries(
          Object.keys(catalog.imports).map((name) => [
            name,
            catalog.componentOf(name),
          ])
        ),
        notes: componentNotes,
      }
    }
    if (!target) {
      return viewFailure("NO_DOCUMENT", "Supply the active view document.")
    }
    try {
      const snapshot = await target.read()
      const { source, modules, revision } = snapshot

      function file(module: string | undefined) {
        return module === undefined ? source : ownModule(modules, module)
      }

      async function commit(next: Omit<ViewSnapshot, "revision">) {
        const budget = renderBudget(next)
        return (await target!.commit(revision, next))
          ? { ok: true as const, budget }
          : viewFailure(
              "STALE_VIEW",
              "The view changed. Read the current source and retry."
            )
      }

      switch (key) {
        case "read_view": {
          const parsed = viewToolSchemas[key].inputSchema.safeParse(input)
          if (!parsed.success) {
            return viewFailure("INVALID_TOOL_INPUT", parsed.error.message)
          }
          const { module, full } = parsed.data
          const text = file(module)
          if (text === undefined) {
            return viewFailure(
              "UNKNOWN_MODULE",
              "Read the entry outline for available modules."
            )
          }
          const slice = readSourceSlice(text, parsed.data)
          if (!slice.ok) {
            return viewFailure(slice.code, slice.message)
          }
          const availableModules = Object.keys(modules ?? {})
          // Invalid drafts can still be read and repaired.
          let budget: CallMetrics | undefined
          try {
            budget = renderBudget(snapshot)
          } catch {
            // The read itself requires only source.
          }
          const fullRead = full === true && module === undefined
          if (fullRead) {
            fullReads.set(target, revision)
          }
          return {
            ...slice,
            ...(budget && { budget }),
            ...(availableModules.length > 0 && { availableModules }),
            ...(fullRead &&
              availableModules.length > 0 && {
                modules: Object.fromEntries(
                  availableModules.map((name) => [
                    name,
                    numberLines(sourceLines(modules![name]!)),
                  ])
                ),
              }),
          }
        }
        case "write_view": {
          const parsed = viewToolSchemas[key].inputSchema.safeParse(input)
          if (!parsed.success) {
            return viewFailure("INVALID_TOOL_INPUT", parsed.error.message)
          }
          if (fullReads.get(target) !== revision) {
            return viewFailure(
              "STALE_VIEW",
              `Call ${names.get("read_view")}({ full: true }) before rewriting the view.`
            )
          }
          return await commit({ source: parsed.data.source, modules })
        }
        case "edit_view":
        case "edit_element": {
          const schema = viewToolSchemas[key].inputSchema
          const parsed = schema.safeParse(input)
          if (!parsed.success) {
            return viewFailure("INVALID_TOOL_INPUT", parsed.error.message)
          }
          const { module, ...edit } = parsed.data
          const text = file(module)
          if (text === undefined) {
            return viewFailure(
              "UNKNOWN_MODULE",
              "Read the entry outline for available modules."
            )
          }
          function nextFile(next: string) {
            return module === undefined
              ? { source: next, modules }
              : { source, modules: { ...modules, [module]: next } }
          }
          if ("old_string" in edit) {
            const match = replaceSourceSpan(
              text,
              edit.old_string,
              edit.new_string,
              edit.replace_all,
              limits?.maxSourceLength
            )
            return match.ok
              ? await commit(nextFile(match.source))
              : viewFailure(match.code, match.message)
          }
          const action = parseElementEdit(edit)
          if (!action.ok) {
            return viewFailure(action.code, action.message)
          }
          const applied = applyElementEdit(text, action.edit)
          if (!applied.ok) {
            return viewFailure(applied.code, applied.message)
          }
          const next = applied.edit.source
          if (next === text) {
            return viewFailure(
              "EDIT_NOOP",
              "The JSX edit leaves the source unchanged."
            )
          }
          const committed = await commit(nextFile(next))
          const { updated } = applied
          return committed.ok
            ? {
                ...committed,
                lineDelta: sourceLines(next).length - sourceLines(text).length,
                ...(updated && {
                  line: updated.line,
                  endLine: updated.endLine,
                }),
              }
            : committed
        }
      }
    } catch (error) {
      const { code, message, span } = formatRenderError(error)
      return { ok: false as const, error: { code, message, ...span } }
    }
  }

  const tools: ToolSet = Object.fromEntries(
    keys.map((key) => {
      const name = names.get(key)!
      const schema = viewToolSchemas[key]
      const description = schema.description.replace(
        /\b(read_view|edit_view|write_view)\b/g,
        (reference) => names.get(reference as ViewToolKey)!
      )
      return [
        name,
        {
          description,
          inputSchema: schema.inputSchema,
          ...(document && {
            execute: (input: unknown) => execute(name, input),
          }),
        },
      ]
    })
  )
  const instructions = [
    `Edit a ts0 view with ${names.get("edit_element")} for one JSX element or ${names.get("edit_view")} for exact source spans. Use a selection's line, column, module, and expected_tag.`,
    `Read the outline with ${names.get("read_view")}({}). Prefer declaration or line slices. Read with full: true before using ${names.get("write_view")}.`,
    `Call ${names.get("list_components")} for the catalog. Its guest import module is ${JSON.stringify(catalog.module)}.`,
    guestReference,
  ].join("\n\n")
  return { tools, execute, instructions }
}

export { createTs0ViewTools }
export type { Ts0ViewToolsOptions, ViewDocument, ViewSnapshot }
export {
  applyElementEdit,
  canSetElementText,
  declarationAtLine,
  listDeclarations,
  literalText,
  numberLines,
  parseElementEdit,
  readSourceSlice,
  rejectedWrite,
  replaceSourceSpan,
  sourceLines,
} from "./source-tools.js"
export type { ElementEdit } from "./source-tools.js"
export { formatSelectionContext } from "./selection-context.js"
export type { SelectionOptions } from "./selection-context.js"
export { viewToolSchemas }
export type { ViewToolNames }
