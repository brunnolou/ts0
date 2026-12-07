import { startBenchmark } from "./bench-page.mjs"
import { createFrameBridge, frameDocument } from "./frame-host.mjs"
import source from "./view.tsx"

const bridge = createFrameBridge(frameDocument(location.origin), source)

startBenchmark(({ container, data, theme, onCommand }) => {
  const frames = data.map((record) =>
    bridge.mount(container, record, theme, onCommand)
  )
  return {
    update(data, theme) {
      frames.forEach((frame, i) => frame.update(data[i], theme))
    },
    focusApprove: () => frames[0].focusApprove(),
  }
})
