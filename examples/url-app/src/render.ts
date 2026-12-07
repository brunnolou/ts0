import {
  compileTsxView,
  renderTree,
  type Action,
  type ValidatedTreeNode,
} from "@ts0/react"
import type { Arg, Data } from "@ts0/core"
import {
  createElement,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react"
import { createRoot } from "react-dom/client"
import { collectClasses, type GuestTailwind } from "./guest-tailwind"
import { catalog, layoutTags, maxPageText, voidTags } from "./page-catalog"

type ElementProps = {
  className?: string
  style?: { css: string }
  children?: ReactNode
  title?: string
  lang?: string
  dir?: string
  "aria-label"?: string
  "aria-hidden"?: boolean | "true" | "false"
}

function element(tag: string) {
  return ({ style, ...props }: ElementProps) =>
    createElement(tag, { ...props, ref: styleRef(style) })
}

function styleRef(style: ElementProps["style"]) {
  if (style?.css) {
    return (el: HTMLElement | null) => {
      if (el) {
        el.setAttribute("style", style.css)
        return () => el.removeAttribute("style")
      }
    }
  }
}

function Form({
  style,
  onSubmit,
  ...props
}: ElementProps & { onSubmit?: () => void }) {
  return createElement("form", {
    ...props,
    ref: styleRef(style),
    autoComplete: "off",
    onSubmit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault()
      onSubmit?.()
    },
  })
}

function Input({
  style,
  onChange,
  ...props
}: ElementProps & { value?: string; onChange?: (text: string) => void }) {
  return createElement("input", {
    ...props,
    ref: styleRef(style),
    type: "text",
    maxLength: 4096,
    autoComplete: "off",
    readOnly: props.value !== undefined && !onChange,
    onChange(event: ChangeEvent<HTMLInputElement>) {
      onChange?.(event.currentTarget.value)
    },
  })
}

function Button({
  style,
  type = "button",
  ...props
}: ElementProps & { type?: "button" | "submit"; onClick?: () => void }) {
  return createElement("button", { ...props, type, ref: styleRef(style) })
}

const components = {
  ...Object.fromEntries(
    [...layoutTags, ...voidTags].map((tag) => [tag, element(tag)])
  ),
  details: element("details"),
  form: Form,
  input: Input,
  button: Button,
}

function checkPage(tree: ValidatedTreeNode, stateful: boolean) {
  const classes = new Set<string>()
  let chars = 0
  function visit(node: ValidatedTreeNode) {
    if (typeof node === "string") {
      chars += node.length
    } else if (node !== null) {
      if (node.actions && !stateful) {
        throw new Error("Export initialState and reducer to handle actions.")
      }
      for (const [name, value] of Object.entries(node.props)) {
        if (typeof value === "string") {
          chars += value.length
          if (name === "className") {
            collectClasses(value, classes)
          }
        } else if (name === "style") {
          chars += (value as { css: string }).css.length
        }
      }
      node.children.forEach(visit)
    }
    if (chars > maxPageText) {
      throw new Error("The page exceeds the rendered text and style limit.")
    }
  }
  visit(tree)
  return classes
}

function mountProgram(
  container: HTMLElement,
  source: string,
  onError: (error: unknown) => void,
  data?: Arg,
  tailwind?: GuestTailwind
) {
  const view = compileTsxView(source, { catalog })
  let state: Data | undefined
  let active = true
  function render(tree: ValidatedTreeNode) {
    const classes = checkPage(tree, view.initialState !== undefined)
    const content = renderTree(tree, components, { onAction: dispatch })
    tailwind?.apply(classes)
    return content
  }
  function dispatch(action: Action) {
    if (!active || !view.reducer || state === undefined) {
      return
    }
    try {
      const next = view.reducer(state, action)
      const content = render(view.render(data, next))
      state = next
      root.render(content)
    } catch (error) {
      onError(error)
    }
  }
  let initialTree
  if (view.initialState) {
    state = view.initialState(data)
    initialTree = view.render(data, state)
  } else {
    initialTree = view.render(data)
  }
  const content = render(initialTree)
  const root = createRoot(container, { onUncaughtError: onError })
  root.render(content)
  return () => {
    active = false
    root.unmount()
    tailwind?.detach()
  }
}

export { mountProgram }
