# Review of "A discoverable contract for view authors"

**Reviewer:** Fable (independent design and product review).
**Reviewed:** `docs/view-contract-proposal.md`, including the later section on actions and commands, against the working tree on `validate-github-demo-plan`.
**Status:** Review only. No product code was changed.

Statements marked **Fact** were checked in the repository. Statements marked **Proposal** are my recommendations.

## Verdict

**Approve the catalog introspection. Do not ship the contract object, `scope`, or a packaged panel yet.**

The proposal finds a real gap and then wraps it in a larger concept than the evidence supports. The gap is that a catalog cannot describe its own actions and commands. That part is small, derivable, checkable, and independent of any data schema. I would build it first and alone.

The rest is weaker:

- A "contract" of `{ catalog, scope, dataSchema }` covers about half of what an author needs. Guest helpers, limits and the guest language rules live elsewhere, so the name overpromises.
- `dataSchema` is useful, but it is a host claim that ts0 does not check. It needs one line in `@ts0/ai`, not a renderer.
- `ViewContractPanel` has one prospective user, the demo. It belongs in the example until a second host copies it.
- `scope` is one sentence of prompt copy. As a typed field it reads like authorization.

## What the repository shows today

### Catalog introspection

- **Fact.** A `Catalog` exposes `module`, `imports`, `componentOf`, `propsOf` and `validateTree` (`packages/react/src/types.ts:308`). There is no accessor for commands. The command map is private to the `defineCatalog` closure (`packages/react/src/catalog.ts:1300`).
- **Fact.** `PropInfo` is flat. It reports `kind`, `optional`, `nullable`, and the values of an enum. An array reports `array` with no item type. An object reports `object` with no fields (`packages/react/src/types.ts:20`, `packages/react/src/catalog.ts:653`).
- **Fact.** `prop.action(valueSchema)` keeps only a compiled checker. The value schema is dropped at registration, so `describeProp` returns `{ kind: "action" }` (`packages/react/src/catalog.ts:582`, `:904`).
- **Fact.** `prop.command(allowed)` stores the allowlist in its rule, but `describeProp` returns `{ kind: "command" }` without it. I measured `Button.onCommand` in the demo: `{ kind: "command", optional: true, nullable: false }`.
- **Fact.** The allowed command names do reach an author today, but only inside the `UNKNOWN_COMMAND` error after a failed attempt (`packages/react/src/catalog.ts:871`).
- **Fact.** A command is admitted only if it is registered and, when the prop has an allowlist, also listed there. I found no check in `defineCatalog` that an allowlist names only registered commands.

### Three describers, three answers

- **Fact.** `list_components` in `@ts0/ai/react` returns `componentOf` for every name in `catalog.imports`, as raw JSON, with no filter (`packages/ai/src/react.ts:110`).
- **Fact.** The PR demo ignores that output for its prompt and formats the catalog itself in `describeCatalogForModel` (`examples/pr-review/src/runtime/catalog.ts:753`). It hides `Pending` and `SummaryRequest` by name.
- **Fact.** The story example does not use `createTs0ViewTools`. It has its own `list_components` with a `prefix` filter and also hides `Pending` by name (`examples/story/src/catalog.ts:405`).
- **Fact.** In the PR demo the model's `list_components` tool still returns `SummaryRequest` and `Pending`, while the prompt says never to render `SummaryRequest`. The tool and the prompt disagree.

### Measured sizes in the PR demo

I ran a temporary test against the real modules and deleted it afterwards.

| Item                                                   | Size         |
| ------------------------------------------------------ | ------------ |
| Catalog components (72 are native tags)                | 178          |
| System prompt                                          | 31,305 bytes |
| Catalog listing inside the prompt                      | 19,169 bytes |
| `list_components` result as JSON                       | 61,289 bytes |
| Data section of the prompt, including the file listing | 4,569 bytes  |
| The same data shape as compact JSON Schema from Zod    | 3,571 bytes  |
| The same schema pretty-printed                         | 8,573 bytes  |
| `instructions` returned by `createTs0ViewTools`        | 566 bytes    |
| Action props / command props                           | 34 / 1       |
| Props described as `custom` (opaque), of 794           | 90           |

Two conclusions follow. The prompt-scale problem is the catalog, not the data schema. And the compact JSON Schema is already smaller than the handwritten data section.

### Client and server

- **Fact.** The demo builds schema-only tools and the system prompt on the server at module load (`examples/pr-review/src/pages/api/chat.ts:21`). The browser builds the same tools with the live document and executes them (`examples/pr-review/src/components/host/floating-chat-panel.tsx:447`).
- **Fact.** Both sides import the same `prCatalog`, including its React components. CR-004 (Proposed) would give the server a React-free catalog.
- **Fact.** `list_components` runs where the document lives, so it reflects the catalog of the bundle that will validate the view.

### Other ingredients

- **Fact.** Guest helper modules are compile options, not catalog entries. The demo adds `reads` inside `compilePrView` (`examples/pr-review/src/runtime/catalog.ts:795`). `createTs0ViewTools` never sees it.
- **Fact.** The demo has TypeScript types for its data (`examples/pr-review/src/runtime/types.ts`) and no Zod schema for them. Adopting `dataSchema` means writing one.
- **Fact.** The Runtime tab's grants are four fixed strings (`examples/pr-review/src/components/host/runtime-panel.tsx:28`). They are trust copy for the viewer, not an authoring reference.

## Challenges to the proposal

### 1. The contract is not one object in ts0

An author's real ingredients sit in four places: the catalog, the compile options (helper modules, limits), the data argument, and the AI adapter (tool names). The proposed object holds the first and a description of the third. A panel titled "contract" that omits helpers, tree limits and the guest language rules will be read as complete when it is not.

**Proposal.** Add no contract type. Let the catalog describe itself, and let each consumer take the plain options it needs.

### 2. Derived and declared facts need different trust

The catalog description can be derived from the same rules that validation runs, so it is true by construction. The data schema, the scope sentence and any notes are host claims. Nothing in ts0 checks that `data` matches `dataSchema`.

**Proposal.** Keep the two apart in the API and in the copy. Do not add a JSON Schema validator to ts0. The honest pattern is that the host derives its types from the Zod schema and parses data at its own boundary. The demo should test that its fixture parses.

### 3. The serializable descriptor solves a problem no call site has

Every place that builds prompts or renders views already holds the catalog. The browser must, because it renders. The server does today, and will under CR-004. Nothing needs a description shipped over the wire.

**Proposal.** Return plain frozen data, because that is the simplest shape. Design no wire format and no version field. State one rule: a description is output only. Nothing accepts one back as configuration or as input to validation.

### 4. The JSON Schema renderer is avoidable for the model

The proposal asks which JSON Schema subset can be rendered, how references and recursion end, and how unsupported keywords are reported. A model reads JSON Schema directly, including `$defs`. Inlining the compact schema needs none of that work, and at 3.6 KB it is smaller than what the demo sends now.

**Proposal.** `@ts0/ai` inlines the schema verbatim. Only the human panel needs a renderer, which is one more reason to keep the panel in the example.

### 5. Hiding a component is not denying it

Both examples filter host plumbing by name. A guest can still write `<Pending />` or `<SummaryRequest />`, and the story feedback notes this (`examples/story/API_FEEDBACK.md:107`). The proposal asks for a "consistent rule" without saying whether it is documentation or enforcement.

**Proposal.** One documentation flag on the component schema, named so it cannot be mistaken for a permission, and a limitation recorded in `docs/limitations.md`.

### 6. `scope` should not be a field

**Proposal.** Drop it. A host that wants the sentence puts it in the root `description` of its schema, which Zod writes with `.describe(...)`. It then travels with the data shape to both consumers at no API cost.

## Actions and commands

This is the strongest part of the proposal. I agree with its direction and its acceptance test. The details below tighten it.

### Local reducer actions

- **Fact.** A guest binds an action prop to a descriptor with only `type` and optional `payload`. The `type` must be a non-empty string (`packages/react/src/catalog.ts:834`).
- **Fact.** The host component supplies the value. The catalog validates it against the declared value schema at dispatch, and the action becomes `{ type, payload?, value }`. With `prop.action()` there is no value, and supplying one fails (`packages/react/src/catalog.ts:943`).
- **Fact.** The host's `onAction` also receives the action. A stateful `Ts0View` passes it to the guest reducer first (`packages/react/README.md:291`). So "local" is accurate for the names, not for visibility.

The contract therefore has exactly two halves, and the description must keep them apart:

| Half                                         | Owner        | In the description                      |
| -------------------------------------------- | ------------ | --------------------------------------- |
| Which prop fires, and with what `value` type | Host catalog | Yes, derived.                           |
| Action `type` and `payload`                  | Guest author | Never. State only the descriptor shape. |

**Proposal.**

1. Keep the value schema in the action rule and describe it. This is a one-line change at registration plus recursion in `describeProp`.
2. Make `PropInfo` recursive for arrays and objects, or array-valued actions and the `files` payload of `requestSummary` stay opaque.
3. Never list action names, even ones found in the current view's reducer. The proposal's test, that renaming a reducer action needs no host change, is the right guard.
4. Say in the generated text that the host can observe actions. An author should not put a secret in a payload believing it stays in the guest.
5. Accept that custom validators stay opaque. UI SDK declares several action values with `oneOf`, `arrayOf`, `tuple` and `sliderValue`, which are plain functions with no rule. Report them as `custom`. Do not guess. Record this as a limitation.

Today the demo prompt prints `onValueChange?: { type, payload? } action` for every action prop, so the model never learns whether `action.value` is a boolean, a string or an array. That is an accuracy gap with a cheap fix.

### Host commands

**Proposal.**

1. **Resolve allowlists at describe time.** Each command prop reports the concrete names it admits: the allowlist intersected with the registry, or the whole registry when the prop has no allowlist. Consumers never interpret "absent means all".
2. **Fail closed on a bad allowlist.** `defineCatalog` should reject a prop whose allowlist names an unregistered command. Today that name is silently unreachable.
3. **Describe payloads with the same recursive `PropInfo`.** Distinguish a command with no payload spec, which rejects any payload, from one with an empty shape.
4. **Derive binding sites as a reverse index.** Each command lists the `Component.prop` pairs that admit it. A registered command with no binding site is worth showing in a human panel as unreachable.
5. **Say "admitted", never "available".** The catalog proves a command passes validation. Whether a handler exists is decided when the host renders with `onCommand`. The description cannot know that.
6. **Add an optional `description` to `CommandSpec`.** What a command does, what it costs, and where its result arrives are the whole point of a command and cannot be derived. Commands are few and host-written, so this is where "declare once" pays. I would not add descriptions to components in the same step.

Actions and commands share the `{ type, payload }` shape, and a guest may legally name an action `copyText`. The formatter should make the difference visible on every line:

```text
Collapsible.onOpenChange?: action(value: boolean)
Button.onClick?: action()
Button.onCommand?: command("copyText" | "requestSummary")

Commands
copyText { text: string } on Button.onCommand
requestSummary { id: string; focus: string; files?: string[] } on Button.onCommand
```

### Behavior with no data schema

- **Fact.** `data` is optional in `createTs0ViewTools` and is used only to measure a candidate render. The returned `instructions` never mention data.

**Proposal.**

1. The catalog reference, with actions and commands, is complete without a schema. This matches the proposal's acceptance test.
2. With no schema, the instructions say: the view receives one argument from the host, its shape is not declared, read the current view source for the fields in use. A panel says "Data shape not declared by this host", which differs from "this view receives no data".
3. **Never infer a shape from the `data` value.** Empty arrays, optional fields and union branches are invisible in a sample, as the proposal notes. Worse, it would move live user values into a prompt, where a reviewed schema moves only field names.
4. Add no mode flag for this. An absent option is the whole switch.

## Permission and version drift

- **Proposal.** Treat the prompt inventory as a hint and the tool that runs beside the document as the authority. This already holds: validation and `list_components` both use the executing side's catalog, and a stale prompt fails closed with an error that names the allowed commands.
- **Proposal.** When two views or two users have different grants, give them different catalogs. A shared catalog with a handler that refuses is invisible to any description and fails at click time instead of at compile time.
- **Proposal.** Add no revision or hash to the description now. If a host changes grants during a conversation, it rebuilds the tools and instructions for the next turn. Revisit only with a measured failure.

## Prompt scale

- **Proposal.** Fix `list_components` first. It returns 61 KB with no filter and includes hidden plumbing. Give it a name or prefix filter and a compact text form. The story example already proved the prefix pattern on 360 parts.
- **Proposal.** Send an inventory in the instructions: component names grouped by family, every command with its payload, and the action legend. Detailed props come from the lookup tool.
- **Proposal.** Inline the data schema while it is small. Add a field-path lookup tool only after a real schema exceeds a size the pilot sets. Do not build it speculatively.

## Guest helpers and author tools

- **Guest helpers.** They cannot be described truthfully today. They are untyped guest source handed to the compiler. For the first release, keep host-written notes, which `componentNotes` already carries. Later, the compiler could confirm that a documented export exists, which would make the note checkable.
- **Author tools.** Keep them out of any shared description. `createTs0ViewTools` owns their names and renames, and already writes them into its instructions. I agree with the proposal that a panel cannot promise an editor is installed.
- **Naming.** The concern that `read_view` could suggest the running view reads the repository is valid. One sentence in the generated instructions settles it: these tools edit the view's source, and the view itself can reach the host only through the listed commands.

## Alternatives considered

| Design                                                                           | For                                                                                           | Against                                                                                        |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| A. Proposal: contract object, descriptor in `@ts0/react`, panel in `@ts0/ui-sdk` | One named concept.                                                                            | Half-complete "contract". Three packages change at once. A renderer and a panel with one user. |
| B. `catalog.describe()` plus a plain `dataSchema` option. **Recommended.**       | Smallest surface. Every derived fact is true by construction. Works with no schema and no AI. | No packaged panel. Hosts pass `dataSchema` to two consumers themselves.                        |
| C. Add `commandOf` and `commands` beside `componentOf`                           | Smallest diff.                                                                                | A third lookup method, and consumers still assemble bindings and allowlists themselves.        |
| D. Host supplies TypeScript declaration text for data                            | Compact, no schema tooling.                                                                   | Not browsable, not checkable, and it is the handwritten string the proposal wants to remove.   |
| E. Infer everything from sample data and the reducer                             | No host effort.                                                                               | Inaccurate, leaks values, and breaks the rule that action names belong to the author.          |

## API sketch

All of this is **Proposal**.

Host code:

```ts
// Host. One declaration for commands and for hidden plumbing.
const ui = createUiSdkCatalog({
  extra: {
    SummaryRequest: {
      component: SummaryRequest,
      schema: { unlisted: true, props: summaryProps },
    },
  },
  commands: {
    copyText: {
      description: "Copy text to the clipboard.",
      payload: { text: prop.string() },
    },
    requestSummary: {
      description: "Request a summary. The result arrives in data.summaries.",
      payload: summaryPayload,
    },
  },
})

const reference = ui.catalog.describe() // plain, frozen, cached

const ViewData = z
  .object({ pr: PullRequest, summaries: z.record(z.string(), SummaryEntry) })
  .describe("The current pull request and its requested summaries.")

const { tools, instructions } = createTs0ViewTools({
  catalog: ui.catalog,
  dataSchema: z.toJSONSchema(ViewData), // optional, inlined verbatim
})
```

Description shape:

```ts
type PropInfo = { readonly optional: boolean; readonly nullable: boolean } & (
  | { readonly kind: "string" | "number" | "boolean" | "safeUrl" | "custom" }
  | { readonly kind: "enum"; readonly values: readonly string[] }
  | { readonly kind: "array"; readonly item: PropInfo }
  | {
      readonly kind: "object"
      readonly fields: Readonly<Record<string, PropInfo>>
    }
  | { readonly kind: "action"; readonly value?: PropInfo }
  | { readonly kind: "command"; readonly commands: readonly string[] }
)

type CatalogDescription = {
  readonly module: string
  readonly components: Readonly<Record<string, ComponentInfo>> // unlisted ones omitted
  readonly commands: Readonly<
    Record<
      string,
      {
        readonly description?: string
        readonly payload?: Readonly<Record<string, PropInfo>>
        readonly props: readonly string[] // "Button.onCommand"
      }
    >
  >
}
```

Trade-offs of this sketch:

- `describe()` should replace `componentOf` and `propsOf` in the same change, since the project keeps one way to do a thing. That touches `@ts0/ai`, the story example and tests.
- `unlisted` puts a documentation flag on an object whose other fields are enforcement. The name and a limitation entry must make that plain.
- `dataSchema` stays an unverified claim. That is a limitation to record, not a gap to close inside ts0.
- Hosts without Zod pass a JSON Schema object they wrote. Hosts with neither lose nothing.

## Leaner release sequence

Estimates are lines of code, source and tests separately.

| Step  | Change                                                                                                                                                                              | Source           | Tests         |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------------- |
| 1     | `@ts0/react`: recursive `PropInfo`, action value kept, command allowlist resolved, `describe()` with commands and binding sites, `unlisted`, command `description`, allowlist check | ~110             | ~180          |
| 2     | `@ts0/ai/react`: compact reference formatter, filter on `list_components`, inventory in `instructions`, optional `dataSchema` inlined                                               | ~120             | ~170          |
| 3     | `examples/pr-review`: delete `describeCatalogForModel`, the `dataShape` string and the fixed grants list; add the Zod schema with inferred types; build the reference panel locally | about −140, +220 | ~90           |
| 4     | Story example adopts steps 1 and 2 as the second fixture, with a different data shape and its own tools                                                                             | about −60, +30   | ~40           |
| Later | Promote the panel, describe guest helpers, add a field-path lookup. Each only with evidence from steps 3 and 4.                                                                     | not estimated    | not estimated |

Step 1 alone passes the proposal's acceptance test for actions and commands. It also needs entries in `docs/limitations.md` for opaque custom validators, unlisted components that remain admitted, and the unverified data schema, plus an update to `scripts/api-snapshot.json`.

## Answers to the proposal's review questions

1. **Replace the handwritten shape and grants list.** Yes, in step 3. The grants list should become counts and names derived from `describe()`, not a schema browser. Two views with different grants need two catalogs.
2. **Second fixture.** Use the story example. It already has a different data shape, its own tools and no PR terms, and it reimplements the same listing by hand.
3. **Changes during a conversation.** New data values need nothing. New grants mean a new catalog and rebuilt tools. Execution is already authoritative.
4. **Ship descriptor and panel together?** No. Ship the descriptor. Pilot the panel in the example.

## Open decisions for the maintainer

- Whether `describe()` replaces `componentOf` and `propsOf` now or in a follow-up.
- Whether `unlisted` lives on the component schema, as recommended, or as an option to `describe()`.
- Whether command `description` belongs in step 1 or waits for the pilot.
