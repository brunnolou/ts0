import { build, preview } from "vite"

// Serve the same opaque frame and CSP as production, including across rebuilds.
const watcher = await build({ build: { watch: {} } })
let server
watcher.on("event", async (event) => {
  if (event.code === "END" && !server) {
    server = await preview()
    server.printUrls()
  }
})
