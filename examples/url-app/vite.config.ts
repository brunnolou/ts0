import tailwind from "@tailwindcss/vite"
import { defineConfig } from "vitest/config"
import vercel from "./vercel.json" with { type: "json" }

export default defineConfig({
  test: { css: { include: [/tailwindcss\/index\.css/] } },
  build: {
    rollupOptions: { input: ["index.html", "page.html", "story.html"] },
  },
  plugins: [
    tailwind(),
    {
      name: "production-headers",
      configurePreviewServer(server) {
        server.middlewares.use((request, response, next) => {
          const path = request.url?.split("?")[0]
          const rule =
            vercel.headers.find(({ source }) => source === path) ??
            vercel.headers[0]
          for (const { key, value } of rule.headers) {
            response.setHeader(key, value)
          }
          next()
        })
      },
    },
  ],
  // Only public build artifacts are served. The sandboxed frame fetches its
  // bundled ES module with an opaque origin.
  preview: { cors: true },
})
