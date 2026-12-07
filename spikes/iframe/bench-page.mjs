import { createElement as h } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { makeData } from "./workload.mjs"

function App({ widgets }) {
  return h(
    "main",
    null,
    h("button", { type: "button", id: "before" }, "Before widget"),
    h("div", { id: "widgets" }, widgets),
    h("button", { type: "button", id: "after" }, "After widget"),
    h(
      "dialog",
      { "aria-label": "Approve review" },
      h("form", { method: "dialog" }, h("button", null, "Close review"))
    )
  )
}

function afterLayout() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
}

function startBenchmark(mountWidgets) {
  const root = createRoot(document.getElementById("app"))
  const render = (widgets) => root.render(h(App, { widgets }))
  flushSync(() => render(null))
  const container = document.getElementById("widgets")
  const dialog = document.querySelector("dialog")
  let widgets
  let data
  let theme = "light"
  let openDialog = false
  let lastCommand
  let mountedAt

  dialog.addEventListener("close", () => widgets.focusApprove())

  function onCommand(command) {
    performance.mark("approval-received")
    lastCommand = command
    if (openDialog) {
      dialog.showModal()
    }
  }

  function mount(count) {
    data = makeData(count)
    return new Promise((resolve) => {
      const observer = new MutationObserver(async () => {
        const cards = container.querySelectorAll(".card")
        const frames = container.querySelectorAll("iframe")
        const rendered =
          cards.length === count ||
          (frames.length === count &&
            [...frames].every((frame) => +frame.height > 0))
        if (rendered) {
          observer.disconnect()
          await afterLayout()
          resolve({ elapsed: performance.now() - mountedAt, mountedAt })
        }
      })
      observer.observe(container, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["height"],
      })
      mountedAt = performance.now()
      widgets = mountWidgets({ container, data, theme, onCommand, render })
    })
  }

  function update(value) {
    return new Promise((resolve) => {
      const initialHeight = container.clientHeight
      const observer = new ResizeObserver(async () => {
        if (container.clientHeight !== initialHeight) {
          observer.disconnect()
          await afterLayout()
          resolve(performance.now() - started)
        }
      })
      observer.observe(container)
      const started = performance.now()
      data = [{ ...data[0], value }]
      widgets.update(data, theme)
    })
  }

  function setTheme(next) {
    theme = next
    document.documentElement.dataset.theme = theme
    widgets.update(data, theme)
  }

  window.benchmark = {
    mount,
    update,
    setTheme,
    command: () => lastCommand,
    clearCommand: () => {
      lastCommand = undefined
    },
    enableDialog: () => {
      openDialog = true
    },
  }
}

export { startBenchmark }
