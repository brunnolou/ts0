# Reference identity at the core boundary

A call takes decoded data. Plain host records and arrays are copied on entry,
even if frozen. Two arguments referring to the same plain host record produce
two guest records. Records must have a null prototype or the host realm's
`Object.prototype`. Dense arrays can come from another realm.

<!-- consumer: boundary-identity.ts -->

```ts
import { compile } from "@ts0/core"

const program = compile(`
  export const same = (left, right) => left === right
  export const echo = (value) => value
`)
const record = Object.freeze({ count: 1 })

const hostIdentity = program.call("same", [record, record]) // false

const snapshot = program.call("echo", [record])
const engineIdentity = program.call("same", [snapshot, snapshot]) // true

export { hostIdentity, engineIdentity }
```

Eligible deeply frozen engine outputs reuse the engine's backing values when
passed back into core. Keep the output reference to retain this identity.
Serializing, cloning, or spreading an output into a fresh record creates a new
host value. Compare by stable IDs or by contents when data comes from separate
host inputs.
