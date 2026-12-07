import { createElement as h } from "react"

/** @typedef {import("react").ReactNode} ReactNode */
/** @typedef {{ children?: ReactNode }} WidgetProps */
/**
 * @type {Record<"Card" | "Title" | "Value" | "Rows" | "Row", (props: WidgetProps) => ReactNode> & {
 *   Approve: (props: WidgetProps & { onPress: () => void }) => ReactNode
 * }}
 */
const components = {
  Card({ children }) {
    return h("article", { className: "card" }, children)
  },
  Title({ children }) {
    return h("h2", null, children)
  },
  Value({ children }) {
    return h("p", { className: "value" }, children)
  },
  Rows({ children }) {
    return h("ul", null, children)
  },
  Row({ children }) {
    return h("li", { elementtiming: "widget-row" }, children)
  },
  Approve({ children, onPress }) {
    return h(
      "button",
      { type: "button", className: "approve", onClick: () => onPress() },
      children
    )
  },
}

export { components }
