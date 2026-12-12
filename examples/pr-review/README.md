# Malleable GitHub PR Review (`@ts0/example-pr-review`)

A full Next.js (App Router) malleable UI demo built with `@ts0/core`,
`@ts0/react`, `@ts0/ui-sdk`, `@ts0/ai`, Vercel AI SDK (`@ai-sdk/openai`), and
`shadcn/ui` on the `@ui-sdk/react` base (`ui-sdk-nova`), styled to GitHub Dark
(Primer).

## What runs where

- **Guest surface:** The pull request content below the repository header
  (`#418 Checkout flow redesign and usage-based credit cap`, 14 files with
  realistic diffs including a 140-line `package-lock.json` diff, tabs, file
  tree, filters, review checklists, and AI summary cards) is compiled and
  executed in-process by `ts0`. Even the default view and presets are `.ts0.tsx`
  guest views.
- **Host repository header:** The repository breadcrumb, visibility badge,
  search and repository navigation stay the same across presets and edits.
  They sit outside the guest view and its element inspector.
- **Thin Host Shell (`.ts0-host-surface`):** A visually distinct floating
  launcher bubble that expands a docked right side panel pushing the PR canvas.
  It hosts the AI chat (`Message`, `MessageScroller`, `Bubble`, `Trace`,
  `Attachment`), 1-click presets, Click-to-Inspect (without exposing raw code),
  credits/cache controls, live runtime telemetry, in-process sandbox escape
  probes, and a live model friction log.

## Run locally

```sh
pnpm install
cp examples/pr-review/.env.example examples/pr-review/.env.local
# Optional: set OPENAI_API_KEY in examples/pr-review/.env.local
# Without a key, presets, local interactivity, escape tests, and /api/summarize
# still work using deterministic offline summaries.
pnpm --filter @ts0/example-pr-review dev
```

Live chat and summaries default to `gpt-6-luna`, with OpenAI reasoning effort
`medium` for chat and `low` for summaries. `OPENAI_MODEL` overrides the model
for chat, summaries, and self-assessment. `OPENAI_SUMMARY_MODEL` overrides only
summaries and takes precedence over `OPENAI_MODEL`. Self-assessment keeps its
`gpt-5.4` default and does not set reasoning effort. The prompt evaluation script
uses the same chat and self-assessment settings. `PR_REVIEW_OFFLINE=1` forces
offline summaries even with an API key; chat and self-assessment still need a key.

## Verification scripts

```sh
pnpm --filter @ts0/example-pr-review test           # Unit, boundary, preset, escape & friction tests
pnpm --filter @ts0/example-pr-review typecheck      # Next typegen + TypeScript
pnpm --filter @ts0/example-pr-review build          # Production webpack build
pnpm --filter @ts0/example-pr-review smoke:browser  # Headless Playwright E2E check
pnpm --filter @ts0/example-pr-review eval:prompts   # 8 live OpenAI prompts + friction trace + self-assessment
```

The evaluation starts each prompt from the default preset. Three prompts request
entirely new views. The checks exercise filters and progress through the guest
reducer and render ready and failed summaries with local fixtures. These summary
checks use no credits. The model calls use the configured OpenAI account.

The local `output/eval-prompts-*.json` report includes tool inputs, rejected
calls, final TSX, token counts and checks. `firstWriteAccepted` tracks the
first attempted change. `success` requires a saved view that passes the checks.
`clean` also requires zero rejected calls. Compare repeated runs of the same
model and prompts when assessing changes.

See [`FEEDBACK.md`](./FEEDBACK.md) for measured budgets, live OpenAI eval
traces, and the upstream `@ts0/*` Change Requests in
[`docs/change-requests/`](../../docs/change-requests/README.md).

### Local views

Use the Current view dropdown to switch between built-in presets and your saved
views. Each view keeps its source draft automatically in this browser, scoped to
the repository and PR. Switching never discards edits. Unsaved edits are measured
against the original preset or the saved view's last update. Save as new view
creates a named copy; Update view changes only the current saved view. Built-in
presets remain immutable. Undo and redo belong to each view during the session;
reload restores the latest draft, not its undo history. Reset restores the default
preset and clears the conversation after confirmation, keeping other drafts and
saved views. Browser storage must be available for persistence across reloads.
