# Malleable Ops Workbench

A client-side incident and customer-risk queue built with the public `@ts0/core`, `@ts0/react`, and `@ts0/dom` APIs. The 22 incidents and the telemetry feed are simulated.

```sh
pnpm install
pnpm --filter @ts0/example-workbench dev
```

- **Operate.** Select a scenario, filter the queue, or change the scoring weights. Incident actions update the queue and appear in the audit. Undo reverses operator changes while telemetry keeps moving.
- **Stream widgets.** Replay fenced TSX at a selectable speed. The Overview's TSX arrives first, then its view suspends while a host import loads a simulated SLA policy. The queue, regional breakdown, and incident detail appear before the Overview metrics.
- **Self-heal.** Watch four widget generators run concurrently. The Overview generator deliberately emits a numeric value where the catalog requires a string, then uses the validation feedback to recover.
- **Live feed.** Update SLA, latency, and error samples every 500 ms. The dashboard reuses its compiled formula and views. The runtime strip shows the ranker’s fuel and peak memory in engine units, alongside the configured ceilings.
- **DOM replay.** Drag the divider or use its arrow keys. In the triage pane, use `j` / `k` to navigate, `Enter` to inspect, `e` to escalate, or `c` to clear filters. Replay Headless compares the last 60 admitted turns, including measured geometry, against a fresh headless scope.
- **Code & sandbox.** Edit the risk formula, a widget, or the DOM controller. Rejected edits preserve the last accepted program. The sandbox fixtures exercise the interpreter quotas, catalog validation, and DOM patch policy.

```sh
pnpm --filter @ts0/example-workbench build
pnpm --filter @ts0/example-workbench preview
pnpm --filter @ts0/example-workbench test
```

Both Vite servers use the same strict CSP. The stylesheet is linked from HTML and development runs with React Fast Refresh and Vite HMR disabled. The scoped driver applies validated numeric CSS custom properties with CSSOM. The Node tests render the workbench, `Ts0View`, and `SectionStream` with `renderToString`. The Vite preview serves a client entry point.

[API feedback and adapter recommendations](./API_FEEDBACK.md)
