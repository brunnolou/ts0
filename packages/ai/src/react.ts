import type { Arg, Limits } from "@ts0/core"
import { compileTsxView, formatRenderError } from "@ts0/react"
import type { Catalog, CompiledTsxView, ReactRegistry } from "@ts0/react"
import type { ToolSet } from "ai"
import { auditViewLayout, viewportList, viewportNames } from "./layout-audit.js"
import {
  applyElementEdit,
  commitFailure,
  componentList,
  computeStyles,
  editedLine,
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
import type { ViewportSize } from "./view-script-schema.js"
import type { PreviewAdapter } from "./view-script.js"
import { inputIssues, viewToolSchemas } from "./view-tool-schemas.js"
import type { ViewToolNames } from "./view-tool-schemas.js"

type Ts0ViewToolsOptions = {
  readonly catalog: Catalog
  readonly data?: Arg
  readonly limits?: Limits
  readonly document?: ViewDocument
  readonly toolNames?: ViewToolNames
  readonly componentNotes?: readonly string[]
  readonly guestReference?: string
  /** Audits the layout of each saved write. */
  readonly preview?: PreviewAdapter
  /**
   * Describes the layout audit for browser-owned runs without an adapter.
   * Defaults to `preview !== undefined`.
   */
  readonly hasPreview?: boolean
  /**
   * The viewports a saved write's layout audit runs at. Defaults to one
   * 1280×800 viewport.
   */
  readonly viewports?: readonly ViewportSize[]
  /**
   * Defaults to `compileTsxView` with the catalog, limits and modules. A write
   * fails with the `styles` hook's refusal of the initial render. The layout
   * audit mounts `components` in place of the preview adapter's.
   */
  readonly compileView?: (files: Omit<ViewSnapshot, "revision">) => {
    readonly view: CompiledTsxView
    readonly components?: ReactRegistry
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
  preview,
  hasPreview = preview !== undefined,
  viewports,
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
  const sizes = viewportList(viewports)
  const fullReads = new WeakMap<ViewDocument, ViewSnapshot["revision"]>()
  // Host refusals carry the host's own guidance, so they get no retry hint.
  const refusals = new WeakSet<object>()

  function refusal({ code, message }: ViewRefusal) {
    const failure = toolFailure(code, message)
    refusals.add(failure)
    return failure
  }

  // The initial render's tree and budget, with the compile.
  function render(files: Omit<ViewSnapshot, "revision">) {
    const compiled = compileView(files)
    const { view } = compiled
    const { tree, metrics } =
      view.initialState === undefined
        ? view.renderWithMetrics(data)
        : view.renderWithMetrics(data, view.initialState(data))
    return { ...compiled, tree, metrics }
  }

  async function execute(
    name: string,
    input: unknown,
    target = document,
    targetPreview = preview,
    signal?: AbortSignal
  ) {
    const key = byName.get(name)
    const result = await run(key, input, target, targetPreview, signal)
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
    targetPreview: PreviewAdapter | undefined,
    signal: AbortSignal | undefined
  ) {
    if (key === undefined) {
      return toolFailure("UNKNOWN_TOOL", "This tool is unavailable.")
    }
    if (key === "list_components") {
      const schema = viewToolSchemas[key].inputSchema
      const parsed = schema.safeParse(input)
      if (!parsed.success) {
        return toolFailure(
          "INVALID_TOOL_INPUT",
          inputIssues(schema, input, parsed.error)
        )
      }
      return componentList(catalog, componentNotes, parsed.data.prefix)
    }
    if (!target) {
      return toolFailure("NO_DOCUMENT", "Supply the active view document.")
    }
    if (signal?.aborted) {
      return aborted()
    }
    // The file an edit tool changed, to point at its own unknown names.
    let edited: { module?: string; before: string; after: string } | undefined
    try {
      const snapshot = await readSnapshot(target, signal)
      const { source, modules, revision } = snapshot

      function file(module: string | undefined) {
        return module === undefined ? source : ownModule(modules, module)
      }

      async function commit(next: Omit<ViewSnapshot, "revision">) {
        const { view, components, styles, tree, metrics: budget } = render(next)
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
        // The saved view's audit never turns the write into a failure.
        const layout =
          targetPreview &&
          (await auditViewLayout(targetPreview, {
            view,
            data,
            ...(components && { components }),
            ...(styles && { styles }),
            viewports: sizes,
            ...(signal && { signal }),
          }))
        return { ok: true as const, budget, ...(layout && { layout }) }
      }

      switch (key) {
        case "read_view": {
          const schema = viewToolSchemas[key].inputSchema
          const parsed = schema.safeParse(input)
          if (!parsed.success) {
            return toolFailure(
              "INVALID_TOOL_INPUT",
              inputIssues(schema, input, parsed.error)
            )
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
          const schema = viewToolSchemas[key].inputSchema
          const parsed = schema.safeParse(input)
          if (!parsed.success) {
            return toolFailure(
              "INVALID_TOOL_INPUT",
              inputIssues(schema, input, parsed.error)
            )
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
            return toolFailure(
              "INVALID_TOOL_INPUT",
              inputIssues(schema, input, parsed.error)
            )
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
            if (!match.ok) {
              return toolFailure(match.code, match.message)
            }
            edited = { module, before: text, after: match.source }
            return await commit(nextFile(match.source))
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
          edited = { module, before: text, after: next }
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
      const unknownEdit =
        code === "UNKNOWN_IDENTIFIER" &&
        edited !== undefined &&
        span !== undefined &&
        span.module === edited.module &&
        editedLine(edited.before, edited.after, span.line)
      return {
        ok: false as const,
        error: {
          code,
          message: unknownEdit
            ? `${message} Declare it in the same edit as its first use, or declare it first.`
            : message,
          ...span,
        },
      }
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
            ) =>
              execute(name, input, document, preview, execution?.abortSignal),
          }),
        },
      ]
    })
  )
  const instructions = [
    `Edit a ts0 view with ${names.get("edit_element")} for one JSX element or ${names.get("edit_view")} for exact source spans. Use a selection's line, column, module, and expected_tag.`,
    `Read the outline with ${names.get("read_view")}({}). Prefer declaration or line slices. Read with full: true before using ${names.get("write_view")}.`,
    `Call ${names.get("list_components")} for the catalog. Its guest import module is ${JSON.stringify(catalog.module)}.`,
    hasPreview &&
      `Each saved ${names.get("edit_element")}, ${names.get("edit_view")} or ${names.get("write_view")} returns layout, the layout audit of the saved view at ${viewportNames(sizes)}, with each issue's source line. Fix the issues it reports with another edit.`,
    guestReference,
  ]
    .filter((line): line is string => typeof line === "string")
    .join("\n\n")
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
