# Malleable GitHub PR Review (`@ts0/example-pr-review`)

A full Next.js (App Router) malleable UI demo built with `@ts0/core`,
`@ts0/react`, `@ts0/ui-sdk`, `@ts0/ai`, Vercel AI SDK (`@ai-sdk/openai`), and
`shadcn/ui` on the `@ui-sdk/react` base (`ui-sdk-nova`), styled to GitHub Dark
(Primer).

## What runs where

- **Guest surface (100% inside `ts0`):** The entire GitHub Dark Pull Request
  page (`#418 Checkout flow redesign and usage-based credit cap`, 14 files with
  realistic diffs including a 140-line `package-lock.json` diff, tabs, file
  tree, filters, review checklists, and AI summary cards) is compiled and
  executed in-process by `ts0`. Even the default view and presets are `.ts0.tsx`
  guest views.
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

## Verification scripts

```sh
pnpm --filter @ts0/example-pr-review test           # Unit, boundary, preset, escape & friction tests
pnpm --filter @ts0/example-pr-review typecheck      # Next typegen + TypeScript
pnpm --filter @ts0/example-pr-review build          # Production webpack build
pnpm --filter @ts0/example-pr-review smoke:browser  # Headless Playwright E2E check
pnpm --filter @ts0/example-pr-review eval:prompts   # 5 live OpenAI prompts + friction trace + self-assessment
```

See [`FEEDBACK.md`](./FEEDBACK.md) for measured budgets, live OpenAI eval
traces, and the upstream `@ts0/*` Change Requests in
[`docs/change-requests/`](../../docs/change-requests/README.md).
