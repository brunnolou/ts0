import { transform } from "sucrase"

function frameDocument(origin) {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${origin} blob:; style-src ${origin}; base-uri 'none'; form-action 'none'">
<link rel="stylesheet" href="${origin}/frame.css">
<div id="widget"></div>
<script type="module" src="${origin}/frame-runtime.js"></script>
</html>`
}

function createFrameBridge(srcdoc, source) {
  const frames = new Map()
  let code
  function receive(frame, message) {
    if (
      message?.type === "height" &&
      Number.isInteger(message.height) &&
      message.height > 0 &&
      message.height <= 1200
    ) {
      frame.element.height = String(message.height)
    }
    if (message?.type === "approve" && message.payload?.id === frame.id) {
      frame.onCommand({ type: "approve", payload: { id: frame.id } })
    }
  }

  function connect(event) {
    const frame = frames.get(event.source)
    if (
      event.origin !== "null" ||
      event.data?.type !== "ready" ||
      event.ports.length !== 1 ||
      frame === undefined ||
      frame.port
    ) {
      return
    }
    // The port stays bound to the document that transferred it.
    frame.port = event.ports[0]
    frame.port.onmessage = ({ data }) => receive(frame, data)
    frame.render(code)
  }
  window.addEventListener("message", connect)

  function mount(container, data, theme, onCommand) {
    code ??= transform(source, {
      transforms: ["typescript", "jsx"],
      jsxPragma: "h",
      production: true,
    }).code
    const element = document.createElement("iframe")
    element.title = data.title
    element.sandbox.add("allow-scripts")
    element.referrerPolicy = "no-referrer"
    element.className = "widget-frame"
    element.height = "0"
    element.srcdoc = srcdoc
    container.append(element)

    const target = element.contentWindow
    const send = (message) => frame.port?.postMessage(message)
    const render = (code) => send({ type: "render", data, theme, code })
    const frame = { element, id: data.id, render, onCommand, port: undefined }
    frames.set(target, frame)
    return {
      update(nextData, nextTheme) {
        data = nextData
        theme = nextTheme
        render()
      },
      focusApprove() {
        send({ type: "focus-approve" })
      },
      dispose() {
        frame.port?.close()
        frames.delete(target)
        element.remove()
      },
    }
  }

  return {
    mount,
    dispose() {
      window.removeEventListener("message", connect)
    },
  }
}

export { createFrameBridge, frameDocument }
