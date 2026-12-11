# @ts0/dom

Beta. Until v1 a release can break the previous one, with no migration path.

Zero-dependency, schema-allowlisted, deterministic scoped DOM driver for ts0 Malleable UI (`@ts0/core`).

## Features

- **Per-tenant scoped `SlotRef` handles:** Guests never see `HTMLElement`, `document`, `window`, or CSS selectors. Every mounted element is bound to a generation-tracked slot lease with explicit `read`, `write`, `focus`, and `scroll` grants.
- **Schema-allowlisted DOM patching:** Rejects `on*` event attributes, raw `style` strings/objects, URL attributes (`href`, `src`, `action`), `srcdoc`, `innerHTML`, `contenteditable`, and invalid `tabindex` values. CSS custom properties are typed and range-checked (`[min, max]` + host-supplied `unit`).
- **Atomic preflighted turns:** `DomScope.run()` validates reducer state, the full effect batch against `allowedIntents`, and the projected view before admitting a revision or calling `onPreventDefault()`. Apply the admitted revision with `flush(revision)`.
- **SSR/edge-safe & deterministic replay:** `createHeadlessDriver()` and `createBrowserDriver()` share the exact `DomScope` contract with zero top-level browser global reads.

Install with `pnpm add @ts0/dom @ts0/core` to compile and run a scoped guest.

## Grants and turn intents

`scope.attach(ref, node, grant)` requires a grant. Supply `{}` to deny every
capability, `{ read: true }` to enable measurement and resize observation, or
the exported `FULL_SLOT_GRANT` for all four capabilities. Omitted flags are
denied. Grant flags must be booleans. Unknown flags are rejected. Give each
writable slot an exclusive node. Two live writers on the same node can clear
fields the other writer still uses. Release the old lease before transferring
the node.

A turn that emits effects must list their intent kinds in
`TurnInput.allowedIntents`. Omitting the list denies every effect. A turn with
no effects may omit it.

Pass the raw guest result directly to `run`. It checks the `{ state, effects }`
envelope and calls `validateState` once and `validateEffect` once per effect.
The view callback receives the state returned by `validateState`.

<!-- consumer: dom.ts -->

```ts
import { compile } from "@ts0/core"
import { createDomScope, createHeadlessDriver } from "@ts0/dom"

const driver = createHeadlessDriver()
const pane = driver.createNode({ width: 640 })
const scope = createDomScope(driver, {
  slots: { pane: { attrs: { "data-compact": "boolean" } } },
  validateState(value) {
    if (typeof value !== "boolean") {
      throw new Error("Expected a compact-layout flag.")
    }
    return value
  },
  validateEffect() {
    throw new Error("This controller has no host effects.")
  },
  intentKind: () => "",
})
scope.attach("pane", pane, { read: true, write: true })

const program = compile(
  `
    import { measure } from "@ts0/dom/guest"
    export function step() {
      const box = measure("pane")
      return { state: box !== null && box.width < 700, effects: [] }
    }
    export function project(compact) {
      return { pane: { attrs: { "data-compact": compact } } }
    }
  `,
  { imports: { "@ts0/dom/guest": scope.imports } }
)

const revision = scope.run(
  { kind: "init" },
  () => program.call("step"),
  (state) => program.call("project", [state])
)
scope.flush(revision)
const snapshot = driver.readSnapshot(pane)
scope.dispose()

export { snapshot }
```

## Retrying a flush

If the driver fails during `flush`, the scope attempts to restore the previous
view. With an `onDriverError` callback, the scope calls it with phase
`"flush"` and returns `{ error }`. Without an error callback, or if the callback
throws, the scope throws the driver error. While the revision is current, a
retry reapplies the view and continues with the remaining commands. Each
command is attempted at most once per revision. If a command throws, its
delivery is indeterminate and the retry skips it. Flushing a fully applied
revision again is a no-op.

## Custom drivers

Custom `DomDriver` implementations must reject write grants for unsafe elements
such as `script` and `style` in `validateWritable`. Write text with `textContent`
and attributes with `setAttribute` and `removeAttribute`. Keep guest values out
of `innerHTML` and unescaped markup interpolation. Use `style.setProperty` and
`style.removeProperty` for CSS custom properties. Remove driver-owned fields
omitted by a patch and clear all driver-owned fields in `clearOwned`.
`createBrowserDriver()` is the reference implementation.

## Attribute constraints and tracing

Each `SlotSchema.attrs` entry accepts an `AttrSpec`. Use a scalar type like
`"string"`, `{ enum: ["compact", "wide"] }`, or
`{ type: "number", min: 0, max: 10, integer: true }`. Numeric bounds are inclusive.

Only a few attributes take a free `"string"`: `data-*`, `aria-*` attributes
that do not reference another element, `alt`, `label`, `placeholder`, `role`,
`title`, and `value`. Names match without regard to case. Any other attribute
needs an enum, a number spec, `"boolean"`, or `"tabindex"`, so the host owns
every ID, reference, class, and paint value. A schema that gives a free string
to another attribute fails with `INVALID_INPUT`. This covers `id`, `name`,
`for`, `popovertarget`, `class`, SVG paint attributes such as `fill`, and ARIA
references such as `aria-controls`.

Some attributes are refused even when a schema lists them: event handlers
(`on*`), `style`, attributes that load or navigate to a URL (such as `src`,
`href`, `data`, `poster`, and `background`), and markup sinks such as `srcdoc`.
A patch that sets one fails with `INVALID_PATCH`.

Policy budgets are finite non-negative integers. Zero is a valid cap.
`maxAttrLength`, `maxTextLength`, and a slot's text `maxLength` count UTF-16
code units. `maxTotalViewBytes` and the `bytes` returned by
`validateSlotPatch` also count UTF-16 code units. The total includes slot refs,
normalized attribute and CSS variable names and values, and text. A present
boolean attribute uses one unit for its value.

For untrusted data passed to `validateView` or `validateSlotPatch`, cap
serialized bytes before decoding and bound record members before constructing
objects when the decoder supports it. The view slot cap checks enumerable
slot keys before walking descriptors. Native enumeration can still allocate
key lists before the policy rejects a record.

Policy errors expose `phase` and `path`, plus `slot` when a slot is known.
For example, an invalid enum attribute may have phase `"view"`, slot `"root"`
and path `["root", "attrs", "data-layout"]`. An effect rejection has phase
`"step"` and a path such as `["effects", 0]`.

`DomPolicy.onTrace` receives frozen `DomTraceEntry` objects from either driver,
including slot references, measured boxes, validated patches, and revision IDs
for flushed operations. Trace callback errors go to `onDriverError` with phase
`"trace"`.

Pass `onAnnounce` to `createBrowserDriver` to send announcements to your own
live region. The browser driver creates its built-in region when the callback
is omitted.

## Event projection

`normalizeDomEvent(raw, { boundNode })` projects `type`, `isSelf` and
`cancelable`. Keyboard events can supply `key`. Pointer events can supply
`button`, `clientX` and `clientY`. Both can supply `shiftKey`, `ctrlKey`,
`metaKey` and `altKey`. For targets outside the bound node, these payload
fields are empty, zero or false. Descendant events can carry their payload,
except that a form field's characters and value reach the guest only on a self
event, because the host owns every control. `isSelf` is true only on an exact
target match. Without a bound node, as in a headless or unbound projection, the
payload follows the event type and `selfRef` only sets `isSelf`.

For `input` and `change`, a bound input, textarea or select supplies its
value on a self event. A host supplying a headless snapshot can bind
`selfRef` and opt in to forwarding `raw.value` with `allowValue: true`. The
value is forwarded only on a self event, so a delegated or mismatched target
never carries one.

Pass the projection as `TurnInput.event`. A cancelable `user-event` whose
target is not self requires `allowDelegatedCancellation: true` to admit the
turn. Use it for a delegated shortcut only after checking that its target is
guest-owned. Keep host-only descendants out of the forwarding path when a
region mixes host and guest controls.

## Resize observation

`scope.observeResize(ref, onResize)` reports sanitized geometry for a
read-granted slot and returns a cleanup function. Geometry reports do not
identify the cause. If the callback triggers a turn that can change the
observed size, guest layout changes can feed back into the next browser
frame. The host must settle or gate the response. Observe a host-sized
container or coalesce reports and enforce a limit on resize-driven turns.

## Headless history and replay

`createHeadlessDriver({ maxHistory: 100 })` keeps the latest 100 entries in each
of `trace` and `announcements`. Use `maxHistory: 0` to skip recording or omit
it for unbounded history. Headless measurements use the geometry provided by
the host. Compare normalized inputs, accepted revisions, and the measurements
and operations recorded by the scope's `onTrace` hook. Use browser assertions
for native outcomes such as actual focus, scroll position and resize observer
delivery.

## Guest virtual module

Use the declarations-only `@ts0/dom/guest` import in ts0 guest code.

```ts
import {
  measure,
  focus,
  scrollIntoView,
  preventDefault,
  announce,
} from "@ts0/dom/guest"
```

Bind the virtual module to your scope when compiling the guest.

```ts
const program = compile(source, {
  imports: { "@ts0/dom/guest": scope.imports },
})
```

Host code imports drivers and scopes from `@ts0/dom`. Headless hosts can
type-check with an ES2022 library and without installing `@ts0/core`.
