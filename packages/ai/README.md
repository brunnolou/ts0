# `@ts0/ai`

Ready-to-use [Vercel AI SDK](https://ai-sdk.dev/) tools for `@ts0/core` and `@ts0/react`.

`@ts0/core` and `@ts0/react` stay free of AI SDK dependencies. `@ts0/ai` wraps their boundary, catalog, and source-editing primitives into tools shaped like the ones coding agents already use well.

## Install

```sh
pnpm add @ts0/core @ts0/ai ai zod
```

Add `@ts0/react` if you use `@ts0/ai/react`.

## Entry points

| Entry           | Exports                                        | Use when                                                                                                                             |
| --------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `@ts0/ai`       | `createTs0Tools`                               | Let an agent compile and run bounded synchronous TypeScript with host-granted imports (`run_ts`).                                    |
| `@ts0/ai/async` | `createTs0AsyncTools`                          | Let an agent await host-registered async effects with `abortSignal` forwarding (`run_ts_async`).                                     |
| `@ts0/ai/react` | `createTs0ViewTools`, `formatSelectionContext` | Let an agent inspect and edit a catalog-backed TSX view (`read_view`, `edit_element`, `edit_view`, `write_view`, `list_components`). |

## Run TypeScript (`@ts0/ai`)

`createTs0Tools({ imports, limits })` returns `{ tools: { run_ts }, instructions }`.

- The host fixes `imports` and `limits` once; the model never chooses grants.
- Every call compiles, runs, and returns bounded JSON + budget metrics, or a structured diagnostic (`code`, `message`, `line`, `column`) so the model can repair and retry.
- `instructions` bundles the concise `ts0` subset reference so you do not have to hand-maintain guest syntax prompts.

Pass `exportName` to select a named export when the guest has more than one. Omit it for a guest with one named export. The async entry accepts one guest source and forwards the AI SDK's abort signal to host effects.

## Edit live React views (`@ts0/ai/react`)

`createTs0ViewTools({ catalog, data, limits, document? })` returns `{ tools, execute, instructions }`:

| Tool              | Purpose                                                                                                                                                                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read_view`       | `{}` returns the declaration outline and render budget. Pass `declaration`, `offset`/`limit`, or `module` for numbered source (`line\| code`), or `full: true` before `write_view`.                                                             |
| `edit_element`    | Direct `@ts0/core/source` JSX edits (`set_prop`, `remove_prop`, `set_text`, `rename`, `replace`, `remove`) addressed by `line`, optional `column`, optional `module`, and required `expected_tag`. Returns `lineDelta` and updated line bounds. |
| `edit_view`       | Exact string replacement (`old_string`, `new_string`, optional `replace_all`, optional `module`) with line-ending preservation for logic, state, helpers, or multi-element edits.                                                               |
| `write_view`      | Full entry-file replacement after `read_view({ full: true })`. Feed streamed `source` deltas into `streamTsxView()` for live preview frames.                                                                                                    |
| `list_components` | Catalog-generated component, prop, nesting, and action reference.                                                                                                                                                                               |

### Server vs. browser execution

- **Server-owned document:** pass `document: { read(), commit(expectedRevision, next) }` so each tool ships with `execute` attached. Return `{ revision, source, modules? }` from `read()`. In `commit()`, atomically compare the revision, save `next` (`{ source, modules? }`), and advance the revision. Return `true` for success or `false` for a stale revision.
- **Browser-owned document:** omit `document` on the server to pass schema-only `tools` to `streamText()`, and execute tool calls in the browser with `execute(name, input, document)` + `addToolOutput()`. Keep the tool factory and document adapter stable across calls within the session. Story Studio shares the schemas and source primitives with its own browser executor for history and review.

### Selection context without full-file reads

When a user clicks an element in an inspector, pass the `view.sourceOf()` target (and enclosing call site when `jsxCallSites: true`) as `target: { position: span }` alongside the source and any modules in `formatSelectionContext()`. The returned `context` includes the clicked element, its enclosing usage, literal/dynamic prop capabilities, and bounded line-numbered JSX snippets so the model calls `edit_element` directly with zero `read_view` calls.

## Non-goals

- No shell, virtual filesystem, or persistent REPL.
- No standalone DOM or CSS patch tools (`@ts0/dom` and `@ts0/style` stay behind host turns and catalog validation).
- No bundled scheduler for durable tasks — keep `start_task` / `task_status` host-owned so your app controls persistence, fencing, and authorization.
