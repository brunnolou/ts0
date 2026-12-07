import { createElement as h } from "react"
import { createRoot } from "react-dom/client"
import { components } from "./components.mjs"

const { Card, Title, Value, Rows, Row } = components
const { port1, port2 } = new MessageChannel()
const send = (message) => port1.postMessage(message)

function Approve({ children, onPress }) {
  return h(components.Approve, { onPress: () => send(onPress) }, children)
}

async function loadView(code) {
  const bindings = `import { h, Card, Title, Value, Rows, Row, Approve } from ${JSON.stringify(import.meta.url)};\n`
  const url = URL.createObjectURL(
    new Blob([bindings, code], { type: "text/javascript" })
  )
  try {
    const { View } = await import(url)
    return View
  } finally {
    URL.revokeObjectURL(url)
  }
}

function startFrame() {
  const hostOrigin = new URL(import.meta.url).origin
  const container = document.getElementById("widget")
  const root = createRoot(container)
  let view

  port1.onmessage = async ({ data: message }) => {
    if (message?.type === "render") {
      const { data, theme, code } = message
      view ??= loadView(code)
      const render = await view
      document.documentElement.dataset.theme = theme
      root.render(render(data))
    }
    if (message?.type === "focus-approve") {
      container.querySelector("button.approve")?.focus()
    }
  }

  new ResizeObserver(([entry]) => {
    send({ type: "height", height: Math.ceil(entry.contentRect.height) })
  }).observe(container)
  parent.postMessage({ type: "ready" }, hostOrigin, [port2])
}

startFrame()

export { Approve, Card, h, Row, Rows, Title, Value }
