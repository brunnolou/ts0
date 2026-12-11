import type { Arg, Limits } from "@ts0/core"
import { compileTsxView, formatRenderError } from "@ts0/react"
import type { Catalog, CompiledTsxView } from "@ts0/react"
import type { ToolSet } from "ai"
import {
  applyElementEdit,
  commitFailure,
  componentList,
  computeStyles,
  ownModule,
  parseElementEdit,
  readFiles,
  readSnapshot,
  rejectedWrite,
  replaceSourceSpan,
  sourceLines,
  toolFailure,
} from "./source-tools.js"
import type {
  ViewCommitResult,
  ViewDocument,
  ViewRefusal,
  ViewSnapshot,
  ViewStyles,
} from "./source-tools.js"
import { viewToolSchemas } from "./view-tool-schemas.js"
import type { ViewToolNames } from "./view-tool-schemas.js"

type Ts0ViewToolsOptions = {
  readonly catalog: Catalog
  readonly data?: Arg
  readonly limits?: Limits
  readonly document?: ViewDocument
  readonly toolNames?: ViewToolNames
  readonly componentNotes?: readonly string[]
  readonly guestReference?: string
  /**
   * Defaults to `compileTsxView` with the catalog, limits and modules. A write
   * fails with the `styles` hook's refusal of the initial render.
   */
  readonly compileView?: (files: Omit<ViewSnapshot, "revision">) => {
    readonly view: CompiledTsxView
    readonly styles?: ViewStyles
  }
}

type ViewToolKey = keyof typeof viewToolSchemas

const writeKeys: ReadonlySet<ViewToolKey> = new Set([
  "write_view",
  "edit_view",
  "edit_element",
])

function aborted() {
  return toolFailure("TASK_ABORTED", "Task activation aborted.")
}

function createTs0ViewTools({
  catalog,
  data,
  limits,
  document,
  toolNames,
  componentNotes = [],
  guestReference = "Export View(data) and import catalog names from the provided module. For an interactive view, also export initialState(data) and reducer(state, action), then use View(data, state). Describe an action with { type, payload? }.",
  compileView = ({ source, modules }) => ({
    view: compileTsxView(source, { catalog, limits, modules }),
  }),
}: Ts0ViewToolsOptions) {
  const keys = Object.keys(viewToolSchemas) as ViewToolKey[]
  const names = new Map(keys.map((key) => [key, toolNames?.[key] ?? key]))
  const byName = new Map(keys.map((key) => [names.get(key)!, key]))
  if (byName.size !== keys.length || [...byName.keys()].some((name) => !name)) {
    throw new TypeError("View tool names must be distinct and nonempty.")
  }
  const fullReads = new WeakMap<ViewDocument, ViewSnapshot["revision"]>()
  // Host refusals carry the host's own guidance, so they get no retry hint.
  const refusals = new WeakSet<object>()

  function refusal({ code, message }: ViewRefusal) {
    const failure = toolFailure(code, message)
    refusals.add(failure)
    return failure
  }

  // The initial render's tree and budget, with the compile's styles hook.
  function render(files: Omit<ViewSnapshot, "revision">) {
    const { view, styles } = compileView(files)
    const { tree, metrics } =
      view.initialState === undefined
        ? view.renderWithMetrics(data)
        : view.renderWithMetrics(data, view.initialState(data))
    return { tree, metrics, styles }
  }

  async function execute(
    name: string,
    input: unknown,
    target = document,
    signal?: AbortSignal
  ) {
    const key = byName.get(name)
    const result = await run(key, input, target, signal)
    return result.ok ||
      key === undefined ||
      !writeKeys.has(key) ||
      refusals.has(result)
      ? result
      : rejectedWrite(result)
  }

  async function run(
    key: ViewToolKey | undefined,
    input: unknown,
    target: ViewDocument | undefined,
    signal: AbortSignal | undefined
  ) {
    if (key === undefined) {
      return toolFailure("UNKNOWN_TOOL", "This tool is unavailable.")
    }
    if (key === "list_components") {
      const parsed = viewToolSchemas[key].inputSchema.safeParse(input)
      if (!parsed.success) {
        return toolFailure("INVALID_TOOL_INPUT", parsed.error.message)
      }
      return componentList(catalog, componentNotes, parsed.data.prefix)
    }
    if (!target) {
      return toolFailure("NO_DOCUMENT", "Supply the active view document.")
    }
    if (signal?.aborted) {
      return aborted()
    }
    try {
      const snapshot = await readSnapshot(target, signal)
      const { source, modules, revision } = snapshot

      function file(module: string | undefined) {
        return module === undefined ? source : ownModule(modules, module)
      }

      async function commit(next: Omit<ViewSnapshot, "revision">) {
        const { tree, metrics: budget, styles } = render(next)
        const css = styles && (await computeStyles(styles, tree))
        if (signal?.aborted) {
          return aborted()
        }
        if (css !== undefined && typeof css !== "string") {
          return refusal(css)
        }
        const saved = await target!.commit(revision, next, { signal })
        const refused = commitFailure(saved)
        if (refused) {
          return signal?.aborted
            ? aborted()
            : saved === false
              ? toolFailure(refused.code, refused.message)
              : refusal(refused)
        }
        return { ok: true as const, budget }
      }

      switch (key) {
        case "read_view": {
          const parsed = viewToolSchemas[key].inputSchema.safeParse(input)
          if (!parsed.success) {
            return toolFailure("INVALID_TOOL_INPUT", parsed.error.message)
          }
          const result = readFiles(
            snapshot,
            parsed.data,
            () => render(snapshot).metrics
          )
          if (
            result.ok &&
            parsed.data.full === true &&
            parsed.data.module === undefined
          ) {
            fullReads.set(target, revision)
          }
          return result
        }
        case "write_view": {
          const parsed = viewToolSchemas[key].inputSchema.safeParse(input)
          if (!parsed.success) {
            return toolFailure("INVALID_TOOL_INPUT", parsed.error.message)
          }
          if (fullReads.get(target) !== revision) {
            return toolFailure(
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
            return toolFailure("INVALID_TOOL_INPUT", parsed.error.message)
          }
          const { module, ...edit } = parsed.data
          const text = file(module)
          if (text === undefined) {
            return toolFailure(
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
              : toolFailure(match.code, match.message)
          }
          const action = parseElementEdit(edit)
          if (!action.ok) {
            return toolFailure(action.code, action.message)
          }
          const applied = applyElementEdit(text, action.edit)
          if (!applied.ok) {
            return toolFailure(applied.code, applied.message)
          }
          const next = applied.edit.source
          if (next === text) {
            return toolFailure(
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
      if (signal?.aborted) {
        return aborted()
      }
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
            execute: (
              input: unknown,
              execution?: { readonly abortSignal?: AbortSignal }
            ) => execute(name, input, document, execution?.abortSignal),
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
export type {
  Ts0ViewToolsOptions,
  ViewCommitResult,
  ViewDocument,
  ViewRefusal,
  ViewSnapshot,
}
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
