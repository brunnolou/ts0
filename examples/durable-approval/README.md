# Durable document approval

The guest reads a versioned document, drafts an edit with a model stub, waits for approval, and requests a version-checked write. Each command runs in a separate Node process.

The host compiles with `compileAsync` from `@ts0/core/async` and uses `createRun` and `runDurable` from `@ts0/core/durable` so approval survives a restart. In-memory applications use the same compiler and call `program.call` without a store.

```sh
pnpm --filter @ts0/core build
store_dir=$(mktemp -d)
node examples/durable-approval/cli.mjs init "$store_dir"
node examples/durable-approval/cli.mjs wake "$store_dir"
approval_key='<paste the key printed by wake>'
node examples/durable-approval/cli.mjs approve "$store_dir" "$approval_key"
node examples/durable-approval/cli.mjs wake "$store_dir"
pnpm --filter @ts0/example-durable-approval test
```

The first wake records the expensive model reply and persists the proposed edit in the approval inbox. It exits with a suspended outcome and a key. The second wake reuses the recorded reply and reads the saved decision. A late decision after expiry yields `{ status: "expired" }`. An intervening document edit yields `{ status: "stale" }`. The destination stores the first outcome under the effect key in the same file revision as the write, so the current run owner can recover the same request's outcome after edit permission is revoked. A new write still requires current edit authority and approval in the transaction. Apply current disclosure rules before returning a recovered outcome to an external caller.

The host owns storage, run ownership, authorization, timers, queues, and retries. This demo uses immutable local revisions published with atomic file links. A lease identifies the owner and the expected position fences journal appends. The inbox and destination also check the lease. The CLI trusts a fixed demo principal and wakes manually. A production adapter needs authenticated decisions, recoverable wake delivery, bounded retention, and a storage system with the required durability guarantees.

The manifest scope includes exact Node, V8, ICU and Unicode versions, platform,
architecture, and a fingerprint of the built durable entry and example
adapter. Pin the deployed runtime, including its Unicode tables for decisions
that use string casing. The CLI rejects a changed scope before dispatch.
Retain the original deployment and route each wake to it.

ts0 validates the manifest, meters guest execution, replays recorded replies, and dispatches the next effect with its stable key. The approval handler returns `ctx.pending` after saving the proposal. A nonterminal failure leaves retry, abandonment and reconciliation to the host. An uncommitted effect can run again after interruption. The process tests exercise the local destination's idempotency, including a process exit after the write and before its journal reply.
