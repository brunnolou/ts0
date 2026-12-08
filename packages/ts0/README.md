# ts0

`ts0` is the official unscoped entry point for the ts0 TypeScript runtime. It
reexports the root API of [`@ts0/core`](https://www.npmjs.com/package/@ts0/core)
and installs the matching version.

```sh
pnpm add ts0
```

<!-- consumer: runtime-entry.ts -->

```ts
import { compile } from "ts0"

const program = compile("export const run = () => 42")
export const result = program.call("run", [])
```

See [ts0.dev](https://ts0.dev/) for documentation and
[GitHub](https://github.com/brunnolou/ts0) for the source.
