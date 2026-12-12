# A discoverable contract for view authors

**Status:** Design proposal for review. The examples below illustrate a possible API.

## Product decision

A developer opening an unfamiliar ts0 integration should be able to answer three questions before writing TSX. What data reaches my view? What operations can my view request? Which components and helpers can I use? The host already makes most of these decisions when configuring ts0. The proposed packages turn those registrations into a searchable reference for a person and concise instructions for an authoring agent. The host supplies domain meaning, such as “the current pull request.”

In the PR demo, an author can build a billing review from `data.pr.files[].patch`. Loading every PR in the repository would require another host grant. The assistant's `read_view` tool reads the source of the editable view. Its name must never imply that the running view can fetch repository data.

## Current integration

`createTs0ViewTools({ catalog, data })` requires a catalog. Data is optional and is used to measure a candidate render. The helper already returns instructions and a `list_components` tool. The demo builds its prompt separately and repeats the `PullRequest` fields in a handwritten TypeScript string. Its Runtime tab also keeps a separate list of grants. An empty array at runtime says nothing about the shape of its elements.

## Proposed host API

```tsx
// Host code. PullRequestSchema and SummaryEntrySchema belong to the host.
const ViewDataSchema = z.object({
  pr: PullRequestSchema,
  summaries: z.record(z.string(), SummaryEntrySchema),
})

const contract = {
  catalog: prCatalog,
  scope: "Current pull request",
  dataSchema: z.toJSONSchema(ViewDataSchema),
}

const { tools, instructions } = createTs0ViewTools({ ...contract, data })
// The host supplies these instructions to its model.
// In its own UI, it can render:
<ViewContractPanel contract={contract} />
```

Keep the existing `catalog` option required and accept `scope` and `dataSchema` as optional additions. The contract is an ordinary object. A host without metadata continues to call `createTs0ViewTools({ catalog })`. A host using the panel alone should be able to omit the AI SDK entirely. A host using AI alone should incur no panel dependencies. A plain JSON Schema works directly; Zod conversion happens in host code. The optional data schema describes the view input. Actions and commands are discoverable from catalog registrations even when the host omits the data schema. Hosts that also want validation can parse their inputs at the host boundary.

## Where each ingredient comes from

| Ingredient                                 | Source of truth                                         | Consumer behavior                                                                                                                              |
| ------------------------------------------ | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Data fields, nested types and descriptions | Optional schema for the argument passed to `View`       | Browse paths, optional fields, arrays and unions. Missing schema is displayed as “Data shape not provided.”                                    |
| Scope                                      | Optional host description                               | Explain which resource the contract describes. Authorization stays with the host.                                                              |
| Components and native elements             | Resolved catalog for this integration                   | Use guest-facing names, admitted props and child rules. Respect the author's public surface.                                                   |
| View actions                               | Action props on catalog components                      | Show which event a view can bind and which value the component supplies to the guest reducer.                                                  |
| View commands                              | Registered command schemas in that catalog              | Show command name, payload and where the guest can dispatch it. Only the host binds a handler.                                                 |
| Guest helpers                              | Host's guest module registrations                       | Some helpers have no discoverable typed signature today. Decide whether v1 needs explicit export documentation or can show module names alone. |
| Editor tools                               | AI adapter's actual tool definitions, including renames | Identify tools the editor can invoke. A panel receiving only the view contract cannot promise that an editor or any of its tools is installed. |

Today the public catalog supports component lookup. A reusable descriptor needs a supported way to discover registered commands and public components; parsing the generated prompt would repeat the current problem. Helpers and editor tools are important tests of what the proposed object can truthfully describe. The demo also hides internal rendering components from its authoring prompt. A generic integration needs a consistent rule for this.

## Actions and commands in the authoring reference

The catalog already contains the declarations. The missing piece is introspection that preserves their meaning. The following entries illustrate what the panel and prompt should derive from the PR demo, including for a brand-new view with no reducer yet.

| Author question                                | Catalog-derived answer                                                                                                                                                      | The author supplies                                                                                                                                             |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How can my view react when a file panel opens? | `Collapsible.onOpenChange` dispatches to the guest reducer with a boolean `action.value`.                                                                                   | An action name and optional payload, then a reducer branch. The preset uses `setFileOpen` with `{ path: file.path }`. Another view can choose a different name. |
| How can I copy a path?                         | `Button.onCommand` accepts the registered host command `copyText` with payload `{ text: string }`.                                                                          | A command descriptor bound to that button. The host executes the operation.                                                                                     |
| How do I request a summary?                    | The same button prop also admits `requestSummary` with payload `{ id: string; focus: string; files?: string[] }`. In this host the result arrives through `data.summaries`. | A request payload, or the `reads` helper for the higher-level rendering pattern. The relationship to the result store is host documentation.                    |

For actions, preserve the declared value schema at registration. Today `prop.action(valueSchema)` compiles a checker, and the public prop description reports only the kind. For commands, expose the registered payload shape and the effective command names for each dispatch prop, including the case where the prop allows any registered command. Describe custom validators as opaque unless the host explicitly documents them. Consumer code should not inspect handlers, guess action names from a reducer, or ask the host to maintain a second registry.

Acceptance test: register a boolean action and two commands, permit only one command on a button, and omit the data schema. Both the panel and agent instructions (or their lookup results) must show the boolean value, the permitted command and payload, and the correct binding site. The second command must never appear as an option for that button. Renaming a local reducer action must require no change to the host contract.

## Package ownership and delivery

Candidate split: `@ts0/react` exposes a headless, serializable description derived from the configured catalog and optional metadata. `@ts0/ai/react` consumes it when generating `instructions`. `@ts0/ui-sdk` can offer an optional panel. The catalog object itself contains functions and stays on the side where it was constructed. Server/client crossings should carry only the plain description. Handler implementations, current data values and credentials stay outside the description. Hosts review descriptions, examples and defaults before making a schema visible to an agent.

For large integrations, send a short inventory in the initial prompt. Reuse component lookup for detailed component questions. Measure a realistic nested data schema before choosing inline expansion or adding a lookup tool for field paths. Define what subset of JSON Schema can be rendered accurately, how local references and recursion terminate, and how unsupported constructs are reported. External references should never trigger an implicit fetch.

## Pilot and review questions

1. Replace the demo's handwritten data-shape prompt and grants list. A newly added host field should appear in both consumers, and a removed command should disappear from both. Verify the panel reflects the effective contract when two views have different grants.
2. Try a second, small fixture with a different data shape, no AI tools and no PR terminology. Verify catalog-only use, a custom panel, and schema-first use all work through the same metadata path.
3. Check what happens when the live values or the effective grants change during a conversation. A fresh data value can keep the same schema; a permission change may require refreshing the description and authoring instructions. Execution must always use current grants.
4. Decide if the product should ship a stable descriptor and reference panel together, or pilot the renderer in the example first. Compare the host effort, prompt size, duplicated declarations, package size and authoring success. In the pilot, an author should be able to find a file patch and correctly explain whether repository-wide PR listing is available.

The proposed optional metadata is additive. A future change to how live data is supplied (CR-008) is an independent API decision. No runtime or public API change is part of this proposal document.
