import { createElement as h } from "react"
import { startBenchmark } from "./bench-page.mjs"
import { createWidget } from "./ts0-host.tsx"
import source from "./view.tsx"

startBenchmark(({ container, data, onCommand, render }) => {
  const Widget = createWidget(source, onCommand)
  function update(data) {
    render(data.map((record) => h(Widget, { key: record.id, data: record })))
  }
  update(data)
  return {
    update,
    focusApprove: () => container.querySelector("button.approve").focus(),
  }
})
