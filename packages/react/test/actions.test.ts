import { createElement, isValidElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import {
  actionFor,
  CatalogError,
  defineCatalog,
  prop,
  renderTree,
  type CatalogComponentProps,
  type RenderTreeOptions,
  type ValidatedElementNode,
} from "../src/index.js"

const catalog = defineCatalog({
  components: {
    Control: {
      props: {
        onPress: prop.optional(prop.action()),
        onChange: prop.optional(prop.action(prop.string())),
        onApprove: prop.optional(prop.command(["approve"])),
        data: prop.optional(prop.object({ nested: prop.action() })),
      },
    },
  },
  commands: { approve: { payload: { id: prop.number() } } },
})

type Props = CatalogComponentProps<typeof catalog, "Control">
const components = {
  Control: ({ onPress }: Props) =>
    createElement("button", { onClick: onPress }, "Press"),
}
const raw = (props: object) => ({ type: "Control", props, children: [] })

function admitted<T extends ValidatedElementNode>(tree: T | string | null): T {
  if (tree === null || typeof tree === "string") {
    throw new Error("Expected an admitted node.")
  }
  return tree
}

function controls(
  tree: ReturnType<typeof catalog.validateTree>,
  options?: RenderTreeOptions
) {
  const element = renderTree(tree, components, options)
  if (!isValidElement<Props>(element)) {
    throw new Error("Expected a Control element.")
  }
  return element.props
}

it.each([
  [{ type: "" }, "INVALID_PROP"],
  [{ type: "press", value: 1 }, "INVALID_PROP"],
  [() => undefined, "UNSAFE_TREE"],
  [{ type: "press", payload: new Date() }, "UNSAFE_TREE"],
  [{ type: "press", payload: { key: undefined } }, "UNSAFE_TREE"],
  [{ type: "press", payload: "x".repeat(33) }, "TEXT_LIMIT"],
])("rejects an invalid or oversized descriptor %#", (onPress, code) => {
  expect(() =>
    catalog.validateTree(raw({ onPress }), { maxTextLength: 32 })
  ).toThrow(expect.objectContaining({ code }))
})

it.each([
  ["onPress", "go", 'An action is an object like { type: "save" }.'],
  ["onPress", { type: "" }, "An action needs a string type."],
  [
    "onPress",
    { type: "go", id: 3, zone: "North" },
    'An action has only type and payload. Move extra fields such as "id" into payload.',
  ],
  ["onApprove", { id: 3 }, "A command needs a string type."],
  [
    "onApprove",
    { type: "approve", payload: { id: 3 }, extra: true },
    'A command has only type and payload. Move extra fields such as "extra" into payload.',
  ],
])("names what is wrong with a %s descriptor %#", (name, value, message) => {
  expect(() => catalog.validateTree(raw({ [name]: value }))).toThrow(
    expect.objectContaining({
      code: "INVALID_PROP",
      message: expect.stringContaining(message),
    })
  )
})

it("routes by schema and leaves nested descriptors inert", () => {
  const payload = { choices: ["A", 2, null] }
  const nested = { type: "anotherGuestName", payload: false }
  const tree = catalog.validateTree(
    raw({
      onPress: { type: "approve" },
      onChange: { type: "choose", payload },
      onApprove: { type: "approve", payload: { id: 42 } },
      data: { nested },
    })
  )
  payload.choices[0] = "changed"
  const onAction = vi.fn()
  const onCommand = vi.fn()
  const element = renderTree(tree, components, { onAction, onCommand })
  expect(renderToStaticMarkup(element)).toBe("<button>Press</button>")
  expect(onAction).not.toHaveBeenCalled()
  expect(onCommand).not.toHaveBeenCalled()
  const props = controls(tree, { onAction, onCommand })
  expect(props.data).toEqual({ nested })

  // React can pass an event to a zero-argument handler.
  Reflect.apply(props.onPress!, undefined, [new Event("click")])
  props.onChange!("B")
  expect(onAction.mock.calls).toStrictEqual([
    [
      expect.objectContaining({ type: "approve" }),
      { node: tree, prop: "onPress" },
    ],
    [
      {
        type: "choose",
        payload: expect.objectContaining({ choices: ["A", 2, null] }),
        value: "B",
      },
      { node: tree, prop: "onChange" },
    ],
  ])
  expect(Object.keys(onAction.mock.calls[0][0])).toEqual(["type"])
  expect(onCommand).not.toHaveBeenCalled()
  props.onApprove!()
  expect(onCommand).toHaveBeenCalledExactlyOnceWith(
    { type: "approve", payload: { id: 42 } },
    { node: tree, prop: "onApprove" }
  )
  expect(onAction).toHaveBeenCalledTimes(2)
})

it("checks each value under the admission overrides and preserves host exceptions", () => {
  const tree = catalog.validateTree(raw({ onChange: { type: "choose" } }), {
    maxTextLength: 16,
  })
  const onAction = vi.fn()
  const { onChange } = controls(tree, { onAction })
  expect(() => Reflect.apply(onChange!, undefined, [new Date()])).toThrow(
    expect.objectContaining({
      name: "CatalogError",
      code: "INVALID_ACTION_INPUT",
      message: expect.stringContaining(
        '<Control>: invalid action input for prop "onChange"'
      ),
    })
  )
  expect(() => onChange!("x".repeat(17))).toThrow(
    expect.objectContaining({ code: "INVALID_ACTION_INPUT" })
  )
  expect(onAction).not.toHaveBeenCalled()
  onChange!("x".repeat(16))
  expect(onAction).toHaveBeenCalledExactlyOnceWith(
    { type: "choose", value: "x".repeat(16) },
    { node: tree, prop: "onChange" }
  )
  expect(Object.hasOwn(onAction.mock.calls[0][0], "payload")).toBe(false)

  const hostError = new CatalogError("INVALID_PROP", "From the host.")
  onAction.mockImplementationOnce(() => {
    throw hostError
  })
  let thrown: unknown
  try {
    onChange!("valid")
  } catch (error) {
    thrown = error
  }
  expect(thrown).toBe(hostError)
})

it("renders an admitted action only with its private admission metadata", () => {
  const tree = admitted(
    catalog.validateTree(raw({ onPress: { type: "press" } }))
  )
  const onAction = vi.fn()
  expect(() => renderTree({ ...tree }, components, { onAction })).toThrow(
    expect.objectContaining({ code: "UNSAFE_TREE" })
  )
  expect(onAction).not.toHaveBeenCalled()
})

it("identifies each occurrence when two controls dispatch the same descriptors", () => {
  const control = raw({
    onPress: { type: "shared" },
    onApprove: { type: "approve", payload: { id: 1 } },
  })
  const tree = admitted(catalog.validateTree([control, control]))
  const Control = vi.fn((_props: Props) => null)
  const onAction = vi.fn()
  const onCommand = vi.fn()
  renderToStaticMarkup(renderTree(tree, { Control }, { onAction, onCommand }))
  for (const [props] of Control.mock.calls) {
    props.onPress!()
    props.onApprove!()
  }
  const action = { type: "shared" }
  const command = { type: "approve", payload: { id: 1 } }
  for (const [index, node] of tree.children.entries()) {
    expect(onAction).toHaveBeenNthCalledWith(index + 1, action, {
      node,
      prop: "onPress",
    })
    expect(onCommand).toHaveBeenNthCalledWith(index + 1, command, {
      node,
      prop: "onApprove",
    })
    expect(onAction.mock.calls[index][1].node).toBe(node)
    expect(onCommand.mock.calls[index][1].node).toBe(node)
  }
  expect(onAction.mock.calls[0][1].node).not.toBe(
    onAction.mock.calls[1][1].node
  )
})

it("keeps retained action and command callbacks bound to their own render", () => {
  const tree = (id: number) =>
    catalog.validateTree(
      raw({
        onChange: { type: "choose", payload: id },
        onApprove: { type: "approve", payload: { id } },
      })
    )
  const first = tree(1)
  const second = tree(2)
  const onAction = vi.fn()
  const onCommand = vi.fn()
  const retained = controls(first, { onAction, onCommand })
  const later = { onAction: vi.fn(), onCommand: vi.fn() }
  const replacement = controls(second, later)
  controls(first, later)

  replacement.onChange!("current")
  replacement.onApprove!()
  retained.onChange!("retained")
  retained.onApprove!()
  expect(onAction).toHaveBeenCalledExactlyOnceWith(
    { type: "choose", payload: 1, value: "retained" },
    { node: first, prop: "onChange" }
  )
  expect(onCommand).toHaveBeenCalledExactlyOnceWith(
    { type: "approve", payload: { id: 1 } },
    { node: first, prop: "onApprove" }
  )
  expect(later.onAction).toHaveBeenCalledTimes(1)
  expect(later.onCommand).toHaveBeenCalledTimes(1)
})

it.each<[string, (() => unknown) | undefined, boolean]>([
  ["missing", undefined, false],
  ["void", () => undefined, true],
  ["false", () => false, false],
  ["zero", () => 0, true],
  ["async false", async () => false, true],
])("returns a synchronous verdict for %s sinks", (_, sink, accepted) => {
  const tree = catalog.validateTree(
    raw({
      onPress: { type: "press" },
      onChange: { type: "choose" },
      onApprove: { type: "approve", payload: { id: 1 } },
    })
  )
  const onAction = sink === undefined ? undefined : vi.fn<() => unknown>(sink)
  const onCommand = sink === undefined ? undefined : vi.fn<() => unknown>(sink)
  const { onPress, onChange, onApprove } = controls(tree, {
    onAction,
    onCommand,
  })
  expect(onPress!()).toBe(accepted)
  expect(onChange!("valid")).toBe(accepted)
  expect(onApprove!()).toBe(accepted)
  if (onAction !== undefined) {
    expect(onAction).toHaveBeenCalledTimes(2)
    expect(onCommand).toHaveBeenCalledTimes(1)
  }
})

it("reports invalid callback input and leaves exceptions from the observer alone", () => {
  const tree = catalog.validateTree(raw({ onChange: { type: "choose" } }))
  const onError = vi.fn()
  const onAction = vi.fn()
  const { onChange } = controls(tree, { onAction, onError })
  expect(Reflect.apply(onChange!, undefined, [false])).toBe(false)
  expect(onError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      code: "INVALID_ACTION_INPUT",
      category: "catalog",
    })
  )
  expect(onAction).not.toHaveBeenCalled()

  const observerError = new CatalogError(
    "INVALID_ACTION_INPUT",
    "Observer failed."
  )
  onAction.mockImplementationOnce(() => {
    throw observerError
  })
  expect(() => onChange!("valid")).toThrow(observerError)
  expect(onError).toHaveBeenCalledTimes(1)

  onError.mockImplementationOnce(() => {
    throw observerError
  })
  expect(() => Reflect.apply(onChange!, undefined, [false])).toThrow(
    observerError
  )
  expect(onError).toHaveBeenCalledTimes(2)
  expect(onAction).toHaveBeenCalledTimes(1)
  expect(() =>
    Reflect.apply(controls(tree).onChange!, undefined, [false])
  ).toThrow(expect.objectContaining({ code: "INVALID_ACTION_INPUT" }))
})

it("checks and transforms callback and replay inputs once per call", () => {
  const parse = vi.fn((input: unknown) => {
    if (typeof input !== "string" || !/^\d+\.\d+$/.test(input)) {
      throw new Error("Expected a decimal string.")
    }
    return Number(input)
  })
  const decimals = defineCatalog({
    components: { Input: { props: { onChange: prop.action({ parse }) } } },
  })
  const tree = admitted(
    decimals.validateTree(
      {
        type: "Input",
        props: { onChange: { type: "decimal", payload: "price" } },
        children: [],
      },
      { maxTextLength: 16 }
    )
  )
  const onAction = vi.fn()
  const element = renderTree(tree, { Input: () => null }, { onAction })
  type Input = CatalogComponentProps<typeof decimals, "Input">
  if (!isValidElement<Input>(element)) {
    throw new Error("Expected an Input element.")
  }
  expect(parse).not.toHaveBeenCalled()
  for (const invalid of [() => 4, "1".repeat(16) + ".0"]) {
    const error = expect.objectContaining({ code: "INVALID_ACTION_INPUT" })
    expect(() =>
      Reflect.apply(element.props.onChange, undefined, [invalid])
    ).toThrow(error)
    expect(() => actionFor(tree, "onChange", invalid)).toThrow(error)
  }
  expect(parse).not.toHaveBeenCalled()
  const badDecimal = expect.objectContaining({
    code: "INVALID_ACTION_INPUT",
    message: expect.stringContaining("The schema rejected the value."),
  })
  expect(() => element.props.onChange("invalid")).toThrow(badDecimal)
  expect(() => actionFor(tree, "onChange", "invalid")).toThrow(badDecimal)
  const action = actionFor(tree, "onChange", "4.25")
  expect(action).toEqual({ type: "decimal", payload: "price", value: 4.25 })
  expect(onAction).not.toHaveBeenCalled()
  element.props.onChange("4.25")
  expect(parse.mock.calls).toEqual([
    ["invalid"],
    ["invalid"],
    ["4.25"],
    ["4.25"],
  ])
  expect(onAction).toHaveBeenCalledExactlyOnceWith(action, {
    node: tree,
    prop: "onChange",
  })
})

it("completes only actions bound on the given admitted node", () => {
  const withChange = admitted(
    catalog.validateTree(raw({ onChange: { type: "change" } }))
  )
  const withPress = admitted(
    catalog.validateTree(
      raw({
        onPress: { type: "press" },
        onApprove: { type: "approve", payload: { id: 1 } },
      })
    )
  )
  const noActions = admitted(catalog.validateTree(raw({})))
  const invalid = expect.objectContaining({ code: "INVALID_ACTION_INPUT" })
  expect(actionFor(withPress, "onPress")).toEqual({ type: "press" })
  expect(() => actionFor(withPress, "onPress", null)).toThrow(invalid)
  expect(() => actionFor(withPress, "onChange", "valid")).toThrow(invalid)
  expect(() => actionFor(withPress, "onApprove")).toThrow(invalid)
  expect(() => actionFor(withChange, "__proto__")).toThrow(invalid)
  expect(() => actionFor(withChange, "onChange")).toThrow(invalid)
  expect(() => actionFor(noActions, "onPress")).toThrow(invalid)
  expect(() => actionFor({ ...withChange }, "onChange", "valid")).toThrow(
    invalid
  )
})
