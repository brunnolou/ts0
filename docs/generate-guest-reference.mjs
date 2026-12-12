import { deepEqual, ok } from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { posix } from "node:path"
import { format, resolveConfig } from "prettier"
import ts from "typescript"
import { compile } from "../packages/core/dist/index.js"

const root = new URL("../", import.meta.url)
const read = (file) => readFileSync(new URL(file, root), "utf8")
const core = (file) => read(`packages/core/${file}`)
const intrinsics = core("src/intrinsics.ts")
const errors = core("src/errors.ts")
const frontTests = core("test/front.test.ts")
const tsxTests = core("test/tsx.test.ts")
const ticks = (text) => `\`${text}\``
const inline = (values) => values.map(ticks).join(", ")
const strings = (source) =>
  [...source.matchAll(/"([^"]+)"/g)].map(([, value]) => value)

function list(name, constructor) {
  const match = intrinsics.match(
    new RegExp(`\\b${name}:.*?new ${constructor}\\(\\[([\\s\\S]*?)\\]\\)`)
  )
  ok(match, `Missing ${name} intrinsic table`)
  return strings(match[1])
}

function union(file, type) {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest)
  const declaration = source.statements.find(
    (node) => ts.isTypeAliasDeclaration(node) && node.name.text === type
  )
  ok(
    declaration && ts.isUnionTypeNode(declaration.type),
    `Missing union ${type}`
  )
  return declaration.type.types.map((member) => {
    ok(ts.isLiteralTypeNode(member) && ts.isStringLiteral(member.literal))
    return member.literal.text
  })
}

function diagnostics(title, codes, repairs) {
  const rows = Object.entries(repairs)
  deepEqual(
    rows.flatMap(([codes]) => codes.split(" ")).sort(),
    [...new Set(codes)].sort(),
    `${title} repairs must cover its codes`
  )
  return [
    `### ${title}`,
    "",
    ...rows.map(
      ([codes, repair]) => `- ${inline(codes.split(" "))} — ${repair}`
    ),
  ].join("\n")
}

const syntax = [
  [
    "parses a module with imports, consts, functions and aliases",
    "Modules use named imports, named function exports, exported const arrows, and local aliases. Module-level constants use earlier constants and arrows.",
  ],
  [
    "supports if/else, switch, for...of, break and continue",
    "Use local `const` / `let`, assignment to a local `let`, blocks, `if/else`, `switch`, `for…of`, `break`, `continue`, and `return`.",
  ],
  [
    "parses destructuring with computed keys, defaults and rest",
    "Use dense arrays, plain object literals, spread in literals, destructuring with defaults/rest, and shorthand or computed object keys.",
  ],
  [
    "parses templates, ternaries, logical and arrow expressions",
    "Use scalar literals, templates, arithmetic, comparisons, short-circuit logic, ternaries, optional chaining, and nullish coalescing. Use arrows for callbacks and pass them directly to supported methods.",
  ],
  [
    "TypeScript erasure parity with ts.transpileModule",
    "Types are erased. Use parameter / variable annotations, function and arrow return types, generics, type aliases, interfaces, type imports, `as`, `satisfies`, and postfix `!`.",
  ],
  [
    "allows let mutation inside the owning function only",
    "Declare a binding before writing a closure that reads it. Captured bindings are read-only.",
  ],
].map(([test, summary]) => {
  ok(frontTests.includes(`"${test}"`), `Missing parser coverage: ${test}`)
  return `- ${summary}`
})
ok(
  tsxTests.includes(
    "keeps comparisons, generics, casts, templates, and JSX in the same source"
  )
)
ok(tsxTests.includes('code: "UNSUPPORTED_TYPE"'))
const refusals = new Set()
function collectRefusals(node) {
  if (ts.isArrayLiteralExpression(node)) {
    const [label, , code] = node.elements
    if (
      label &&
      code &&
      ts.isStringLiteral(label) &&
      ts.isStringLiteral(code) &&
      code.text === "DISALLOWED_SYNTAX"
    ) {
      refusals.add(label.text)
    }
  }
  ts.forEachChild(node, collectRefusals)
}
collectRefusals(
  ts.createSourceFile("front.test.ts", frontTests, ts.ScriptTarget.Latest)
)
const shownRefusals = [
  "do-while",
  "for-in",
  "class",
  "try",
  "throw",
  "async fn",
  "generator",
  "dynamic import",
]
for (const name of shownRefusals) {
  ok(refusals.has(name), `Missing rejection fixture: ${name}`)
}

let simpleJsxDepth = 0
for (let depth = 1; depth <= 48; depth++) {
  const source = `export const View = () => ${"<div>".repeat(depth)}text${"</div>".repeat(depth)}`
  try {
    compile(source, { jsx: true }).call("View")
    simpleJsxDepth = depth
  } catch (error) {
    if (error.code !== "DEPTH_LIMIT") {
      throw error
    }
    break
  }
}

const replacementsSource = errors.match(
  /\bARRAY_METHOD_HINTS:[\s\S]*?new Map\(\[([\s\S]*?)\]\)/
)
ok(replacementsSource)
const replacements = [
  ...replacementsSource[1].matchAll(/\["(\w+)", "Use (\w+)\(\)/g),
]
  .map(([, old, next]) => `${ticks(old + "()")} → ${ticks(next + "()")}`)
  .join(", ")

const coreDiagnostics = diagnostics(
  "Core",
  union("packages/core/src/errors.ts", "Ts0ErrorCode"),
  {
    INVALID_INPUT:
      "Pass source text, valid compile options, or decoded call arguments.",
    INVALID_LIMIT:
      "Use a supported option name and an integer within its documented range.",
    "SOURCE_LIMIT TOKEN_LIMIT":
      "Shorten the entry and its reachable guest sources, or move computation into a host-granted helper.",
    SLOT_LIMIT:
      "Use fewer local bindings per function or fewer module constant bindings.",
    SYNTAX_ERROR:
      "Fix the indicated token, quote, bracket or statement terminator.",
    DISALLOWED_SYNTAX:
      "Use the supported syntax above. Write `n += 1` or `i++` as its own statement, not inside an expression. Build a new record in place of `a.b += 1`. Remove side-effect imports and put needed setup inside a guest function.",
    ASI_HAZARD:
      "Add a semicolon at an ambiguous join or move a return value onto the return line.",
    TROJAN_SOURCE:
      "Remove bidirectional control characters and end line comments with LF or CR.",
    UNSUPPORTED_TYPE:
      "Simplify the annotation, omit generic call arguments in TS, and use `as` for casts.",
    DEPTH_LIMIT: "Flatten expressions, values or JSX.",
    UNKNOWN_IDENTIFIER:
      "Declare the binding earlier or use an available import or intrinsic.",
    DUPLICATE_BINDING: "Use a distinct local name in the current scope.",
    ARITY_MISMATCH:
      "Pass every required argument and no extra ones; mark a parameter optional with `?` or a default.",
    CONST_REASSIGN: "Use a local `let` if you need to reassign it.",
    CLOSURE_MUTATION:
      "Return an updated value and assign it in the owning function.",
    IMPORT_CYCLE:
      "Remove the circular import or move the shared helper into a third module.",
    UNKNOWN_IMPORT:
      "Ask the host to grant the named import or inline the helper in the current source.",
    IMPORT_NOT_VALUE:
      "Use `<Name />` for an element type. Call a host function directly and use its returned data.",
    NON_CONSTANT_INIT: "Move live initialization inside a function.",
    MISSING_EXPORT:
      "Declare a named function export. To export an existing top-level function under a different name, use `export { shared as initialState }`.",
    FUEL_EXCEEDED: "Process fewer items or eliminate repeated work.",
    MEMORY_LIMIT: "Reduce the size of intermediates and the returned data.",
    EFFECT_LIMIT: "Call fewer host effects or increase maxEffects.",
    STACK_OVERFLOW: "Use a shallow call chain or bounded iteration.",
    REENTRY_FORBIDDEN:
      "Avoid calling ts0 again from a synchronous host import.",
    TYPE_ERROR:
      "Check operand, receiver, argument and return shapes. `+`, templates and arithmetic take only strings, numbers and booleans: read a field, call `.join()` or `String()`, or give a default with `??`.",
    RANGE_ERROR: "Clamp numbers and size arguments to the allowed range.",
    DISALLOWED_CALL:
      "Call a local function, an available intrinsic or a host import directly.",
    DISALLOWED_METHOD:
      "Use an allowed method or the immutable replacement above.",
    UNSAFE_DATA:
      'Replace the function at the indicated prop, field or index with plain data. Where the catalog expects a handler descriptor, supply an object such as `{ type: "save" }` using the host’s declared type and payload.',
    NON_FINITE_NUMBER:
      "Replace NaN and infinities with finite numbers or null.",
    PROMISE_FORBIDDEN:
      "Resolve async data on the host before entering the guest.",
    CYCLE_DETECTED: "Pass acyclic data with IDs for links between records.",
    RESERVED_KEY: "Use ordinary data keys and avoid prototype-reserved names.",
    INTERNAL_ERROR:
      "Reduce the input to a reproducible engine error and report it.",
  }
)
const reactCodes = [
  ...union("packages/react/src/types.ts", "CatalogErrorCode"),
  ...["stream.ts", "types.ts", "resolver.ts", "compile-view.ts"].flatMap(
    (file) =>
      [
        ...read(`packages/react/src/${file}`).matchAll(
          /(?:new TsxSectionError\(\s*|code:\s*)"([A-Z_]+)"/g
        ),
      ].map(([, code]) => code)
  ),
]
const reactDiagnostics = diagnostics("React catalog and stream", reactCodes, {
  INVALID_CATALOG_INPUT: "Check catalog or resolver configuration.",
  UNKNOWN_COMPONENT: "Choose a registered tag.",
  MISPLACED_COMPONENT: "Move the part below an allowed catalog ancestor.",
  INVALID_PROP:
    "Match the declared prop type. The span identifies the original JSX element or its closest source-located parent when available. The message starts with the path to the failing element: one segment per element, its JSX key or else its index among the flattened, non-empty children.",
  INVALID_ACTION_INPUT: "Pass a value that the handler's schema accepts.",
  UNKNOWN_COMMAND: "Emit a catalog command allowed on that prop.",
  UNSAFE_TREE: "Return JSX or an inert descriptor accepted by the catalog.",
  "DEPTH_LIMIT NODE_LIMIT TEXT_LIMIT":
    "Flatten or split the widget and shorten its text.",
  INVALID_SLOT_LAYOUT: "Declare unique valid slot IDs.",
  INVALID_SECTION_LIMIT: "Give the stream a positive byte limit.",
  INVALID_CHUNK: "Yield strings from the producer.",
  UNCLOSED_SECTION: "Finish the section with a closing fence on its own line.",
  MALFORMED_SECTION: "Use a TSX or JSX opening fence with one valid slot ID.",
  UNKNOWN_SLOT: "Use an ID in the host layout.",
  SECTION_LIMIT: "Shorten the source to fit the section's UTF-8 byte limit.",
  MISSING_SLOT: "Emit a section for each declared slot.",
  STATEFUL_SECTION:
    "Keep guest reducer exports out of streamed or resolved sections.",
  SUSPENSION_LIMIT:
    "Load the data before rendering, or read many keys with one import call.",
  STREAM_ERROR: "Fix the producer error and restart delivery.",
  INVALID_PENDING: "Name a catalog component as the pending element.",
  SOURCE_LIMIT: "Shorten the streamed program to fit the source length limit.",
  ABORTED: "Start a new generation if the slot is still needed.",
  RENDER_ERROR:
    "Inspect the host or guest error message and correct its cause.",
})
const domDiagnostics = diagnostics(
  "DOM",
  union("packages/dom/src/types.ts", "DomErrorCode"),
  {
    DISPOSED: "Create a fresh scope before attaching nodes or running turns.",
    REENTRY_FORBIDDEN: "Finish the current turn before starting another.",
    INTENT_DENIED: "Emit only host-approved intents for the current turn.",
    INVALID_STATE:
      "Return a plain step envelope with the expected state and effects.",
    INVALID_EFFECT: "Use the expected effect shape and payload.",
    INVALID_VIEW: "Return a map of declared slots to patches.",
    INVALID_PATCH:
      "Match the named slot's attributes, variables, text and bounds.",
    STALE_REVISION:
      "Flush the latest admitted revision before the next turn supersedes it.",
    BUDGET_EXCEEDED:
      "Reduce the number or size of effects, commands, measurements or patches.",
    INVALID_INPUT: "Correct the host policy, grant, event or turn input.",
  }
)
const styleDiagnostics = diagnostics(
  "Style",
  union("packages/style/src/values.ts", "StyleErrorCode"),
  {
    INVALID_STYLE:
      "Use a plain declaration map or well-formed string with unique property names.",
    DISALLOWED_PROPERTY: "Pick a property in the host vocabulary.",
    UNSAFE_VALUE: "Use a self-contained value allowed by the property rules.",
    STYLE_LIMIT: "Shorten the style or remove declarations.",
  }
)

const result = `<!-- Generated by docs/generate-guest-reference.mjs after pnpm build. -->
# ts0 guest reference

Write synchronous, deterministic TypeScript source for ts0. Use the export
name and data shape requested by the host. Return plain data or a catalog view.

## Syntax

${syntax.join("\n")}
- \`+\`, template interpolation and arithmetic accept only strings, numbers and
  booleans. A record, array, function, \`undefined\` or \`null\` operand is a
  \`TYPE_ERROR\`; read a field, call \`.join()\` or \`String()\`, or give a
  default with \`??\`.
- Keep a return value on the return line. Use semicolons when the next statement
  starts with a parenthesis, bracket or template.
- Loops are \`for…of\`, \`while\` and \`for (;;)\`; there is no
  ${shownRefusals.slice(0, 2).map(ticks).join(" or ")}. Compound assignment, \`++\` and
  \`--\` are statements on a local variable, never expressions. Build new
  arrays or objects in place of property assignment. Classes, exceptions,
  async, generators, regex literals, bitwise operators and dynamic imports
  are unsupported.
- TSX is opt-in. In TSX, JSX elements, fragments, spreads and explicit call
  type arguments such as \`id<number>(1)\` are accepted. In TS, omit call type
  arguments. Use \`as T\` for assertions and named function declarations for
  generic functions.
- Lowercase JSX tags and imported element types produce descriptors.
  Uppercase tags can also call guest or host functions. React checks the
  catalog when it validates the returned tree. Keep JSX shallow.
  The core expression depth cap permits ${simpleJsxDepth} plain nested divs with
  a text child. Embedded expressions and spreads can reach the limit sooner.
- Between JSX tags, \`undefined\` becomes \`null\`, including inside nested child arrays.

## Calls

- Builtins — ${inline(list("BUILTIN_NAMES", "Set"))}.
- String methods — ${inline(list("STRING_METHOD_NAMES", "Set"))}.
- Array methods — ${inline(list("ARRAY_METHOD_NAMES", "Set"))}.
- Number methods — ${inline(list("NUMBER_METHOD_NAMES", "Set"))}. Booleans have \`toString\`.
- Constants — \`Math.PI\`, \`Math.E\`, \`Number.MAX_SAFE_INTEGER\`, \`Number.MIN_SAFE_INTEGER\`, \`Number.EPSILON\`.
- Immutable replacements — ${replacements}. Use \`[...items, value]\` for
  append and \`filter\` for removal. Use ES2023 library types when editing guests.

## Capabilities

- **Core** — the host grants named functions and, in TSX, element types.
  Call functions in place and use element types as \`<Name />\`. No browser
  globals, clock or randomness. Synchronous programs can also import named
  guest functions from libraries the host supplies as source. Specifiers match
  the host's keys exactly. Libraries can import other libraries in acyclic order.
- **React** — write \`export function View(data)\`. Default exports are not
  supported. Import catalog names from \`@ui\` or the host's configured
  module. Uppercase names can be implicit.
  For a stateful view, export \`initialState(data)\` and
  \`reducer(state, action)\` together and use \`View(data, state)\`.
  Return bounded JSON state. All host imports referenced by a stateful view or its libraries must be catalog elements. Sections
  require stateless views.
  When a view streams, write \`initialState\` and \`reducer\` first, then
  \`View\`, then the components it uses. Declare each plain helper before its
  callers: a component tag that has not arrived renders a placeholder, but a
  call to a missing function fails the preview.
  Use catalog names as JSX tags and avoid redundant nesting in child arrays.
  Bind handlers with \`{ type, payload? }\`. For a guest action, use a non-empty
  reducer action type such as \`{ type: "setCoverage" }\`. The control supplies any
  \`value\` when it calls the handler. For a host command, use a catalog-defined
  type and payload such as \`{ type: "approve", payload: { id: 42 } }\`.
- **DOM** — import ${inline([...read("packages/dom/guest.d.ts").matchAll(/^declare function (\w+)/gm)].map(([, name]) => name))} from
  \`@ts0/dom/guest\`. The host grants per-slot operations and turn intents.
  Return \`{ state, effects }\` from the step and a slot patch map from
  the projector. DOM view limits count UTF-16 code units. React section
  source limits count UTF-8 bytes.
- **Style** — supply inline declarations through the host or slot contract.
  See [style policy by package](style-policy.md).

## Diagnostic repairs

${[coreDiagnostics, reactDiagnostics, domDiagnostics, styleDiagnostics].join("\n\n")}
`
const target = new URL("docs/guest-reference.md", root)
const formatted = await format(result, {
  ...(await resolveConfig(target.pathname)),
  filepath: target.pathname,
})
const storyTarget = new URL("examples/story/server/guest-reference.ts", root)
const storyReference = formatted.split("## Diagnostic repairs")[0]
const storyFormatted = await format(
  `// Generated by docs/generate-guest-reference.mjs.
const guestReference = ${JSON.stringify(storyReference.split("\n"))}.join("\\n")

export { guestReference }
`,
  {
    ...(await resolveConfig(storyTarget.pathname)),
    filepath: storyTarget.pathname,
  }
)
// The agent skill ships inside @ts0/core, so it carries its own copies of the
// guest reference and limitations. Links to files outside the package point at
// the repository.
async function skillCopy(file, text) {
  const destination = new URL(
    `packages/core/skills/ts0/references/${file}`,
    root
  )
  const linked = text.replace(
    /\]\((?![a-z]+:|#)([^)]+)\)/g,
    (_, path) =>
      `](https://github.com/brunnolou/ts0/blob/main/${posix.join("docs", path)})`
  )
  return [
    destination,
    await format(linked, {
      ...(await resolveConfig(destination.pathname)),
      filepath: destination.pathname,
    }),
  ]
}
const skillCopies = [
  await skillCopy("guest-reference.md", formatted),
  await skillCopy(
    "limitations.md",
    `<!-- Generated from docs/limitations.md by docs/generate-guest-reference.mjs. -->\n\n${read("docs/limitations.md")}`
  ),
]
for (const [file, content] of [
  [target, formatted],
  [storyTarget, storyFormatted],
  ...skillCopies,
]) {
  if (process.argv.includes("--check")) {
    if (readFileSync(file, "utf8") !== content) {
      throw new Error(
        `${file.pathname} is stale. Run node docs/generate-guest-reference.mjs.`
      )
    }
  } else {
    writeFileSync(file, content)
  }
}
