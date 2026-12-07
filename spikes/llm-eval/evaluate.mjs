import { AssertionError, deepStrictEqual, ok } from "node:assert/strict"
import {
  actionFor,
  CatalogError,
  compile,
  compileTsxView,
  jsxElements,
  replaceLiteral,
  setLiteralProp,
  Ts0Error,
} from "./built-ts0.mjs"

function elements(tree, type) {
  if (tree === null || typeof tree !== "object") {
    return []
  }
  const children = tree.children.flatMap((child) => elements(child, type))
  return tree.type === type ? [tree, ...children] : children
}

function only(tree, type) {
  const matches = elements(tree, type)
  deepStrictEqual(matches.length, 1, `Expected one <${type}>.`)
  return matches[0]
}

function textOf(tree) {
  if (typeof tree === "string") {
    return tree
  }
  return tree?.children.map(textOf).join("") ?? ""
}

function editPosition(view, tree, edit) {
  const span = view.sourceOf(only(tree, edit.component))
  ok(span, "The selected element must be traceable to a JSX opening tag.")
  return span
}

function taskPrompt(task) {
  const sections = [task.prompt]
  if (task.catalog) {
    sections.push(
      "Catalog (import from @ui or use the names directly):\n" + task.catalogDoc
    )
  }
  sections.push("Sample input:\n" + JSON.stringify(task.data[0], null, 2))
  if (task.edit) {
    const view = compileTsxView(task.edit.source, { catalog: task.catalog })
    const { line, column } = editPosition(
      view,
      view.render(task.data[0]),
      task.edit
    )
    sections.push(
      `The selected opening tag starts at line ${line}, column ${column} (1-based, from view.sourceOf). The editable span is line ${line} only. Preserve every other line verbatim and return the entire updated source.\n\n` +
        task.edit.source
    )
  }
  return sections.join("\n\n")
}

function checkLiteralEdit(task, { source, view, cases }) {
  const { edit, catalog } = task
  const baseline = compileTsxView(edit.source, { catalog })
  const { line } = editPosition(baseline, baseline.render(task.data[0]), edit)
  const originalLines = edit.source.split("\n")
  const editedLines = source.replace(/\r?\n$/, "").split(/\r?\n/)
  deepStrictEqual(
    editedLines.length,
    originalLines.length,
    "Change only the selected line."
  )
  deepStrictEqual(
    editedLines.filter((_, index) => index !== line - 1),
    originalLines.filter((_, index) => index !== line - 1),
    "Source outside the selected line must stay the same."
  )

  const position = editPosition(view, cases[0].tree, edit)
  deepStrictEqual(
    position.line,
    line,
    "Keep the selected tag on the selected line."
  )
  const element = jsxElements(source, { jsx: true }).find(
    (tag) => tag.line === position.line && tag.column === position.column
  )
  ok(element, "The selected opening tag must exist in the source.")
  const propEdit = edit.kind === "prop"
  const literals = propEdit
    ? element.attributes.filter(
        (attr) => attr.kind === "literal" && attr.key === edit.key
      )
    : element.literalChildren
  deepStrictEqual(
    literals.length,
    1,
    "The edited field must be a directly editable JSX literal."
  )
  deepStrictEqual(
    literals[0].value,
    edit.expected,
    "The literal must contain the requested value."
  )
  const change = propEdit
    ? setLiteralProp(element, edit.key, edit.probe)
    : replaceLiteral(literals[0], edit.probe)
  const updated = compileTsxView(change.source, { catalog })
  for (const data of task.data) {
    const selected = only(updated.render(data), edit.component)
    const actual =
      edit.kind === "prop" ? selected.props[edit.key] : textOf(selected)
    deepStrictEqual(
      actual,
      edit.probe,
      "The host must be able to replace the literal and render the result."
    )
  }
}

function paperCut(error, source) {
  const { message, code, span } = error
  if (code === "DISALLOWED_METHOD") {
    return (
      message.match(/^(?:Array method|String method|Method) "([^"]+)"/)?.[1] ??
      code
    )
  }
  if (code === "DISALLOWED_SYNTAX") {
    if (message.startsWith("Regular expression literals")) {
      return "regex literal"
    }
    if (span && message.startsWith("For let n, use")) {
      const line = source.split(/\r?\n/)[span.line - 1]
      return (
        line
          ?.slice(span.column - 1)
          .match(/^(?:[+*/%&|^-]|&&|\|\||\?\?)=/)?.[0] ?? code
      )
    }
    return message.match(/^"([^"]+)"/)?.[1] ?? code
  }
  if (
    code === "DISALLOWED_CALL" ||
    (code === "UNKNOWN_IDENTIFIER" &&
      message.endsWith("not an available builtin."))
  ) {
    return message.match(/^"([^"]+)"/)?.[1] ?? code
  }
  return code
}

function evaluate(task, source) {
  const grade = {
    compiledFirstTry: false,
    passedAssertions: false,
    errorCode: null,
    errorCategory: null,
    diagnosticMessage: null,
    span: null,
    paperCut: null,
    phase: "compile",
    fuelUsed: null,
    peakMemory: null,
    compileMs: null,
  }
  if (source.trim() === "") {
    return {
      ...grade,
      errorCode: "NO_SOURCE",
      errorCategory: "response",
      diagnosticMessage: "The model returned no source text.",
      phase: "response",
    }
  }

  function record({ fuelUsed, peakMemory }) {
    grade.fuelUsed = (grade.fuelUsed ?? 0) + fuelUsed
    grade.peakMemory = Math.max(grade.peakMemory ?? 0, peakMemory)
  }

  try {
    let program, view
    const started = performance.now()
    try {
      if (task.catalog) {
        view = compileTsxView(source, { catalog: task.catalog })
      } else {
        program = compile(source, { imports: task.imports })
        if (!program.exports.includes("solve")) {
          // Ask core for its normal missing-export diagnostic.
          program.call("solve")
        }
      }
      grade.compiledFirstTry = true
    } finally {
      grade.compileMs = performance.now() - started
    }

    grade.phase = "assertions"
    if (view) {
      deepStrictEqual(
        view.initialState !== undefined,
        task.category === "stateful-view",
        task.category === "stateful-view"
          ? "Export both initialState and reducer for the interactive view."
          : "This view must be stateless."
      )
    }

    function run(operation) {
      grade.phase = "execute"
      const result = operation()
      grade.phase = "assertions"
      return result
    }
    const cases = task.data.map((data) => {
      if (program) {
        const { value, metrics } = run(() =>
          program.callWithMetrics("solve", [data])
        )
        record(metrics)
        return value
      }
      let state = run(() => view.initialState?.(data))
      function render() {
        const { tree, metrics } = run(() => view.renderWithMetrics(data, state))
        record(metrics)
        return tree
      }
      let tree = render()
      return {
        tree,
        dispatch(type, name, input) {
          const node = only(tree, type)
          ok(
            node.actions?.[name],
            `<${type}> must provide an action on ${name}.`
          )
          state = run(() => view.reducer(state, actionFor(node, name, input)))
          tree = render()
          return tree
        },
      }
    })
    const result = { source, view, cases }
    task.assertions(result)
    if (task.edit) {
      checkLiteralEdit(task, result)
    }
    grade.passedAssertions = true
    grade.phase = null
  } catch (error) {
    if (error instanceof Ts0Error || error instanceof CatalogError) {
      grade.errorCode = error.code
      grade.errorCategory =
        error instanceof CatalogError ? "catalog" : error.category
      grade.diagnosticMessage = error.message
      grade.span = error.span ?? null
      grade.paperCut = paperCut(error, source)
    } else if (error instanceof AssertionError) {
      grade.errorCode = "ASSERTION_FAILED"
      grade.errorCategory = "assertion"
      grade.diagnosticMessage = error.message
    } else {
      throw error
    }
  }
  return grade
}

export { elements, evaluate, only, taskPrompt, textOf }
