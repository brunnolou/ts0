# A2UI comparison fixtures

These fixtures run through the official A2UI React renderer and Agent SDK. A separate workspace keeps the A2UI renderer’s Zod 3 peer alongside json-render’s Zod 4 dependency. Both examples share the same data, presentation components and measurement runner as the [JSON catalog comparison](../json-render/). Results are in [its results.json](../json-render/results.json).

```sh
pnpm build
pnpm exec playwright install chromium
pnpm --filter @ts0-spike/a2ui spike
```
