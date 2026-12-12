# PR Review Example — Friction & Feedback Loop

Empirical log of **both** (1) author-agent friction building a full Next.js +
shadcn (`ui-sdk-nova`) + `@ts0/*` app, and (2) live LLM model-author friction
captured via automated traces and structured self-assessment.

Every verified upstream `@ts0/*` gap has a matching generic Change Request in
[`docs/change-requests/`](../../docs/change-requests/README.md).

---

## 1. Measured runtime budgets & browser performance

Configured bounds: `maxFuel = 250,000`, `maxMemory = 262,144` (raised from
196,608 after PR #58 began reserving result-tree memory before host conversion),
`maxNodes = 2,048`, `maxTextLength = 32,768` (largest diff patch in PR #418 is
`package-lock.json` at 4,759 chars, which exceeded the default 4,096-char text
limit).

| Preset (`.ts0.tsx`)                                 | LOC |    Fuel used | Peak memory (units) |   Nodes | Distinct TW classes | Warm compile |     Render | Stream frame errors |
| --------------------------------------------------- | --: | -----------: | ------------------: | ------: | ------------------: | -----------: | ---------: | ------------------: |
| `default.ts0.tsx` (Files tab, 14 diffs open)        | 746 | 8,829 (3.5%) |     100,352 (38.3%) |     491 |                  85 |      ~1–2 ms | 0.7–4.5 ms |                   0 |
| `default.ts0.tsx` (Conversation / Commits / Checks) | 746 |  1,270–2,318 |       31,995–39,474 | 122–171 |               69–81 |      ~1–2 ms |    <1.2 ms |                   0 |
| `product-design.ts0.tsx` (all sections open)        | 547 |  2,922–3,153 |       42,663–55,626 | 164–178 |               79–85 |      ~1–2 ms |    ~1.3 ms |                   0 |
| `security-audit.ts0.tsx` (hidden files open)        | 514 |  2,500–3,549 |       36,053–52,932 | 128–213 |               67–70 |      ~1–2 ms |    ~1.3 ms |                   0 |

### Browser smoke (`scripts/browser-smoke.mjs`, Chromium headless against `next start`)

- **9/9 checks passed**, 0 console errors, 0 uncaught page errors, 0 hydration
  warnings.
- Guest Tailwind v4 sheet attached dynamically (`max-w-[1280px]` resolved to
  `1280px`).
- Push layout verified: expanding the Host Side Panel narrowed the PR canvas
  from `1600px` to `1180px` with the `420px` host panel docked beside it.
- Credit & cache boundary verified: `Product & Design` charged 1 credit
  (`10 → 9`), switching to `Default` and back rendered `cached · 0 credits`
  with `9 / 10` credits unchanged.
- Click-to-Inspect verified: clicking the PR title rendered chip
  `Inspecting: h1 in PrHeader` with zero raw TSX code visible.
- Escape test verified: 4/4 in-process probes blocked (`UNKNOWN_IDENTIFIER` ×3
  for `fetch`, `window.document.cookie`, `globalThis.process.env`; `FUEL_EXCEEDED`
  for triple-nested loop bomb).
- **Real bug caught by browser smoke:** when switching back to a preset whose
  summary was already cached in store state, the carried entry still showed
  `"1 credit charged"`. Fixed in `src/runtime/view-store.ts` with a regression
  test in `test/catalog-runtime.test.ts`.

---

## 2. Live OpenAI model eval

### New views, 2026-12-12

Three tasks started from the default preset and requested a replacement view.
They covered a merge filter, a designer checklist and a table of all 14 files
with a summary of the three largest. The table prompt was in Portuguese for
the repeated runs. Each attempt used a fresh document and serial tool calls.

- On the first `gpt-6-luna` run, **0/3 first writes succeeded**. All three
  recovered after four rejections. Three came from semantic tags rejecting
  `aria-label` or `aria-hidden`. A button supplied `value` outside `payload`.
- On `gpt-5.4`, all three first writes saved, but only **1/3 worked**. An
  unsupported Tailwind grid template failed during styling. A summary callback
  read `summary.data` and failed once the host supplied the result. All three
  worked on the next run after the catalog, prompt and style checks changed.
- A later edit exposed another delayed error. Loading succeeded, then
  `reads` tried to call an array. The agent had placed fallback and error
  props inside the JSX body alongside the callback. The summary helper now
  takes a dedicated `render` prop.

Across three final runs with `gpt-6-luna`, **9/9 views worked on the first
write**. Eight took a single full read. One table request also read the
outline. The figures below count input tokens across all steps per task,
including cached tokens. The baseline is one run per task, so the numbers
describe these traces only.

| New view                 | Baseline input tokens | Mean input tokens after changes | Clean runs |
| ------------------------ | --------------------: | ------------------------------: | ---------: |
| Merge filter             |                77,153 |                          44,238 |        3/3 |
| Designer checklist       |                79,508 |                          44,347 |        3/3 |
| Ranked files and summary |                93,444 |                          48,177 |        3/3 |

A final `gpt-5.4` run also passed all three tasks on the first write.
In the broader `gpt-6-luna` run, all eight tasks passed. One edit retried
because the filter buttons used `aria-pressed`. After adding the boolean
prop, replaying the rejected edit succeeded. Selecting high risk switched
the pressed button and narrowed 14 diffs to billing and the SQL migration.

The eight-prompt evaluation records rejected calls separately from task
outcomes. It exercises controls with the guest reducer and replays ready and
error summaries with local fixtures. It does not evaluate generated summary
quality. Reports in `output/` include the complete tool inputs and saved TSX.

### Earlier five-prompt run (`gpt-5.4`, sequential tools, 5/5 passed)

Run via `pnpm --filter @ts0/example-pr-review eval:prompts` against the real
`buildSystemPrompt()`, `createPrViewTools()`, `compilePrView`, `renderWithMetrics`,
and `collectTreeClasses`.

| #   | Prompt summary                                                                             | Result |    Time | Steps | Tool sequence                      | Rejected calls |   Fuel | Peak memory | Nodes | Classes |
| --- | ------------------------------------------------------------------------------------------ | ------ | ------: | ----: | ---------------------------------- | -------------: | -----: | ----------: | ----: | ------: |
| 1   | Group tests, hide `package-lock.json`, add product & design AI summary                     | Pass   |  54.6 s |     9 | `read`, `list`, `edit`×7           |              2 |  9,277 |      62,963 |   664 |      90 |
| 2   | Show only billing & SQL schema changes + risk summary                                      | Pass   |  80.2 s |     3 | `read`, `edit`                     |              0 |    787 |      21,068 |    61 |      35 |
| 3   | Compact interactive checklist (frontend/backend/tests) + progress bar                      | Pass   |  57.2 s |    10 | `read`, `edit`×8                   |              3 | 11,528 |      69,324 |   756 |      92 |
| 4   | Click-to-Inspect targeted edit (`formatSelectionContext` on `Open` Badge)                  | Pass   |   3.3 s |     2 | `edit_view` (0 reads!)             |              0 |  8,829 |      64,385 |   686 |      85 |
| 5   | Custom interactive risk filter via `@ts0/ui-sdk/guest` (`definePrimitive` + `createParts`) | Pass   | 292.9 s |     7 | `read`, `write`, `edit`, `write`×3 |              4 |  9,629 |      66,325 |   703 |      90 |

### Objective rejection breakdown (9 total across 5 prompts)

1. **Edit-order `UNKNOWN_IDENTIFIER` (4/9 rejections — biggest friction source!):**
   - Prompt 1: `<ImpactSummary>` (`553:8`) and `<FileGroup>` (`696:35`) referenced
     before being declared in a later `edit_view`.
   - Prompt 3: `<ReviewChecklist>` (`568:8`) and `checklistGroups` (`566:18`)
     referenced before being declared.
   - Same exact friction also happened in browser smoke step `h` (`<ReviewTips>`).
   - At the time, `edit_view` compiled after every hunk. It now applies
     `edits[]` together, so a declaration and its first use can land atomically
     in one call (CR-009).
2. **Guest-primitive diagnostics (`@ts0/ui-sdk/guest`) (2/9 rejections in Prompt 5):**
   - `INVALID_PROP` on `RiskFilterParts$Item` (`onClick` disallowed) reported
     `2:168` — pointing at a **blank line** in the guest file because the span
     originated in the synthetic `@ts0/ui-sdk/view-parts` wrapper module.
   - `INVALID_INPUT` at `634:27` said only `"Expected distinct literal slot names and tags."` without naming which slot or tag failed.
   - **Tracked in:** `CR-011`.
3. **Catalog / subset slips (2/9 rejections):**
   - Prompt 3: `<label>` rejected with `UNKNOWN_COMPONENT` (HTML `<label>` was
     omitted from the catalog to avoid `htmlFor` document references).
   - Prompt 5: `Button` action carried extra fields outside `payload` (`INVALID_PROP`).
4. **Stale snippet edit after failed write (1/9 rejection):**
   - Prompt 5: `EDIT_MATCH` when the model tried to `edit_view` text from a
     previous `write_view` that had been rejected.
5. **Parallel tool-call race (caught in Eval Run 1 before setting `toolCallConcurrency: 1`):**
   - `generateText` executes tool calls in parallel by default; two `edit_view`
     calls in the same step read the same revision and triggered `STALE_VIEW`.
   - **Tracked in:** `CR-010` (per-document FIFO queue in `createTs0ViewTools`).
6. **Whole-file `edit_view` workaround (Prompt 2):**
   - Model replaced the entire 24 KB file via `edit_view` (echoing the whole
     file in `old_string`) to avoid `read_view({ full: true })` + `write_view`.
7. **Selection context `canSetText: false` on compound elements (Prompt 4):**
   - Clicking `<Badge><Icon ... /> Open</Badge>` produces `canSetText: false`
     because it contains a child element, so `edit_element` cannot update its
     text in one call. The model cleanly fell back to a zero-read `edit_view`
     in 3.3 s!

### Model self-assessment vs. objective trace

Asking `gpt-5.4` to self-assess at the end of the run highlighted why **objective
tool traces must always remain the source of truth**:

- The model under-counted retries (**reported 4 vs. 9 actual**).
- It misdiagnosed edit-order `UNKNOWN_IDENTIFIER` failures as `catalog-props`
  gaps instead of single-hunk `edit_view` ordering.
- Its **accurate** qualitative feedback reinforced our objective findings:
  documenting the `createParts` distinct-slot-tag rule clearly, fixing the
  guest-primitive prop error guidance, and surfacing valid HTML tag boundaries.

---

## 3. Author-agent friction log (building `examples/pr-review`)

### Upstream `@ts0/*` gaps (turned into Change Requests)

| Package                     | Friction encountered while building                                                                                                                                                                                                                                         | Resolution / CR                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `@ts0/ui-sdk`               | `createUiSdkCatalog` dropped `commands`, `treeLimits`, `module`, couldn't add design-system props (`variant`, `size`) to overridden parts, and rejected `extra` collisions against excluded `allow` parts.                                                                  | **Implemented in CR-001**                      |
| `@ts0/ai`                   | `createTs0ViewTools` hardcoded `compileTsxView`, preventing `@ts0/ui-sdk/guest` custom primitives via `compileUiSdkView`.                                                                                                                                                   | **Resolved by `compileView` (PR #52, CR-002)** |
| `@ts0/react`                | Every streaming tool-input host had to reimplement a growing-snapshot-to-chunks adapter, and pre-`View` `MISSING_EXPORT` frames spammed `frame-error`.                                                                                                                      | **Implemented in CR-003**                      |
| `@ts0/react`, `@ts0/ui-sdk` | Next.js App Router Route Handlers (RSC server layer) failed `next build` because `@ts0/react` root imports client hooks (`useState`, `useEffect`) and `@ts0/ui-sdk` bundles `@ui-sdk/react/*` with schemas. Forced `/api/chat` into Pages Router (`src/pages/api/chat.ts`). | **Proposed in CR-004**                         |
| `@ts0/react`                | `Ts0View` hides its admitted `ValidatedTreeNode` and `CallMetrics`, forcing a second VM render per guest state update just to collect Tailwind classes.                                                                                                                     | **Proposed in CR-005**                         |
| `@ts0/ui-sdk`               | shadcn (`ui-sdk-nova`) renames parts (`TabsTrigger`/`TabsContent`, `CollapsibleContent`, `AccordionContent`); schemas had to be hand-copied into `extra`.                                                                                                                   | **Proposed in CR-006**                         |
| `@ts0/react`, `@ts0/ui-sdk` | `streamTsxView` doesn't support `compileUiSdkView` lowering, so streamed views using `@ts0/ui-sdk/guest` primitives fail preview frames until final commit.                                                                                                                 | **Proposed in CR-007**                         |
| `@ts0/ai`                   | `createTs0ViewTools` takes static `data`, so budget measurements cannot reflect dynamically loaded summaries.                                                                                                                                                               | **Proposed in CR-008**                         |
| `@ts0/ai`                   | Single-hunk `edit_view` caused 44% of retries in the earlier five-prompt run.                                                                                                                                                                                               | **Resolved by atomic edits (CR-009)**          |
| `@ts0/ai`                   | Parallel AI SDK tool calls race into `STALE_VIEW` on the same `ViewDocument`.                                                                                                                                                                                               | **Proposed in CR-010**                         |
| `@ts0/ui-sdk`               | Guest-primitive `INVALID_PROP` spans point into synthetic `@ts0/ui-sdk/view-parts` (blank line in guest source) and `createParts` duplicate-slot error omits slot/tag names.                                                                                                | **Proposed in CR-011**                         |

### Ecosystem / DX friction (shadcn `ui-sdk-nova`, Next.js 16, Tailwind v4, AI SDK v7)

1. **`shadcn` CLI with `style: "ui-sdk-nova"`:** works out of the box and maps
   `IconPlaceholder` to Lucide icons, **but** all 36 installed components
   imported `cn` from the `cn` npm package instead of `@/lib/utils`, and
   running `add` without `init` omitted `shadcn/tailwind.css` (`data-open`,
   `scroll-fade`, `shimmer`). Rewrote imports to `@/lib/utils` and copied
   `shadcn-tailwind.css` locally to avoid pulling ~1,650 lockfile lines from
   the `shadcn` CLI package.
2. **Next.js 16 webpack + `?raw` imports:** Next runs its TSX loader on
   `*.ts0.tsx?raw` unless a webpack rule with `resourceQuery: /raw/, type: "asset/source"`
   runs first, and webpack rejects `?raw` on package export subpaths like
   `tailwindcss/theme.css?raw` (loaded via relative `node_modules` path).
3. **`lucide-react` 1.x renames:** `AlertTriangle` → `TriangleExclamationPoint`,
   `ShieldAlert` → `ShieldExclamationPoint`, `Filter` → `Funnel`, `GitCommit` →
   `GitCommitHorizontal` (wrapped behind stable kebab-case `ICON_NAMES`).
4. **AI SDK v7 (`ai@7.0.188`):** `streamText`/`generateText` prefer
   `instructions` over `system`, `isStepCount` replaces `stepCountIs`, and
   structured output uses `output: Output.object({ schema })`.
5. **Guest Tailwind bracket validator:** grid templates like
   `grid-cols-[296px_1fr]` are rejected by the conservative bracket regex
   (fixed by using flex + `w-[296px] shrink-0`).
6. **UI SDK catalog prompt verbosity:** generated UI SDK schemas include
   low-value accessibility/internal props (`onOpenChangeComplete`,
   `pendingAnnouncement`), inflating the model prompt to ~25 KB unless filtered
   in `describeCatalogForModel()`.
