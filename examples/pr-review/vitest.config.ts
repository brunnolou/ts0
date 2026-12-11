import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

const config = defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    environment: "node",
  },
})

export default config
