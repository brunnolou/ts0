import { compile } from "@ts0/core"
import type { Arg, CompileOptions, Data } from "@ts0/core"
import { requireValue, record } from "./bridge-validation.js"
import { guestSdkModule, guestSdkSource } from "./guest-sdk.js"

const commandModule = "@ts0/ui-sdk/bridge-command"
const maxPatches = 32
const maxActionArgs = 8

type GuestState = Record<string, Data>
type VmOptions = Pick<
  CompileOptions,
  "imports" | "modules" | "implicitImports" | "jsx" | "limits"
> & {
  exportName?: string
  moduleName?: string
}

// The VM stages data and requests. The bridge validates the turn before applying them.
type Turn = {
  state: GuestState
  patches: GuestState[]
  command?: Arg
  mutable: boolean
}

function guestEntry(moduleName: string, exportName: string) {
  return `
import { ${exportName} as guestDefinition } from ${JSON.stringify(moduleName)}
import { readState, request, setState } from ${JSON.stringify(commandModule)}

const identity = definition => definition

function shape(record) {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [
    key, typeof value === "function" ? { callback: true } : value
  ]))
}

function slotShape(slot) {
  const { on, ...fields } = slot
  return { ...shape(fields), on: on === undefined ? undefined : shape(on) }
}

function configShape(definition) {
  const { slots, agent, ...fields } = definition
  return {
    ...shape(fields),
    slots: Object.fromEntries(Object.entries(slots(identity)).map(([key, slot]) => [
      key, slotShape(slot)
    ])),
    agent: agent === undefined ? undefined : shape(agent),
  }
}

function apiShape(api) {
  return Object.fromEntries(Object.entries(api).map(([key, value]) => [
    key, typeof value === "object" && value !== null
      ? { kind: value.kind, options: shape(value.options) }
      : typeof value === "function" ? { callback: true } : value
  ]))
}

export function inspect() {
  return configShape(guestDefinition())
}

export function initialize(options) {
  return guestDefinition().state(options)
}

function call(fn, args) {
  switch (args.length) {
    case 0: return fn()
    case 1: return fn(args[0])
    case 2: return fn(args[0], args[1])
    case 3: return fn(args[0], args[1], args[2])
    case 4: return fn(args[0], args[1], args[2], args[3])
    case 5: return fn(args[0], args[1], args[2], args[3], args[4])
    case 6: return fn(args[0], args[1], args[2], args[3], args[4], args[5])
    case 7: return fn(args[0], args[1], args[2], args[3], args[4], args[5], args[6])
    default: return fn(args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7])
  }
}

export function invoke(mode, name, args) {
  const definition = guestDefinition()
  const context = { store: { get: () => readState(), set: patch => setState(patch) }, request: command => request(command) }
  const api = definition.api(context)
  if (mode === "api") {
    return apiShape(api)
  }
  if (mode === "action") {
    return call(api[name], args)
  }
  if (mode === "items") {
    return definition.agent.items(api)
  }
  if (mode === "shown") {
    return definition.agent.shown(args[0])
  }
  if (mode === "predicate") {
    return call(api[name].options[args[0]], args[1])
  }
  const slot = definition.slots(identity)[name]
  const part = { ...args[1], api }
  if (mode === "attrs") {
    return slot.attrs(args[0], part)
  }
  if (mode === "present") {
    return slot.present(args[0], part)
  }
  if (mode === "press") {
    return slot.press(part, args[0])
  }
  if (mode === "navigate") {
    return slot.navigate(args[0], part)
  }
  const keydown = slot.on?.keydown ?? slot.keydown
  return keydown(args[0], part)
}
`
}

function createGuestVm(
  source: string,
  {
    exportName = "primitive",
    moduleName = "guest-primitive",
    imports,
    modules,
    implicitImports,
    jsx,
    limits,
  }: VmOptions
) {
  requireValue(/^[A-Za-z_$][\w$]*$/.test(exportName), "export name")
  requireValue(
    moduleName !== guestSdkModule &&
      moduleName !== commandModule &&
      !Object.hasOwn(modules ?? {}, moduleName) &&
      !Object.hasOwn(modules ?? {}, guestSdkModule) &&
      !Object.hasOwn(imports ?? {}, commandModule),
    "module name collision"
  )
  for (const spec of Object.values(imports ?? {})) {
    requireValue(
      Object.values(spec).every((value) => typeof value === "string"),
      "only inert JSX imports are supported"
    )
  }
  let active: Turn | undefined
  function turn(mutable: boolean) {
    requireValue(
      active && (!mutable || active.mutable),
      "effect outside an event or action"
    )
    return active
  }
  const program = compile(guestEntry(moduleName, exportName), {
    jsx,
    limits,
    implicitImports,
    modules: {
      ...modules,
      [guestSdkModule]: guestSdkSource,
      [moduleName]: source,
    },
    imports: {
      ...imports,
      [commandModule]: {
        readState: () => turn(false).state,
        setState: (raw) => {
          const current = turn(true)
          const patch = record(raw, "state patch")
          requireValue(
            current.patches.length < maxPatches,
            "too many state patches"
          )
          current.patches.push(patch)
          current.state = { ...current.state, ...patch }
        },
        request: (command) => {
          const current = turn(true)
          requireValue(
            current.command === undefined,
            "one behavior command per event or action"
          )
          current.command = record(command, "command")
          return true
        },
      },
    },
  })

  let calls = 0
  function call(name: string, args?: readonly Arg[]) {
    calls = Math.min(Number.MAX_SAFE_INTEGER, calls + 1)
    return program.call(name, args)
  }
  return {
    metrics: {
      get calls() {
        return calls
      },
    },
    inspect: () => call("inspect"),
    initialize: (options: GuestState) => call("initialize", [options]),
    invoke(
      mode: string,
      name: string,
      state: GuestState,
      args: readonly Data[] = [],
      mutable = false
    ) {
      requireValue(!active, "nested guest invocation")
      requireValue(
        mode !== "action" || args.length <= maxActionArgs,
        "too many action arguments"
      )
      const current: Turn = { state, patches: [], mutable }
      active = current
      try {
        const value = call("invoke", [mode, name, args])
        return { value, patches: current.patches, command: current.command }
      } finally {
        active = undefined
      }
    },
  }
}

export { createGuestVm }
export type { VmOptions }
