import { fileURLToPath } from "node:url"
import tailwind from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"
import type { PluginOption } from "vite"
import { storyChat } from "./server/chat.ts"

const root = fileURLToPath(new URL(".", import.meta.url))

export default defineConfig(({ command, mode, isPreview }) => {
  const plugins: PluginOption[] = [react(), tailwind()]
  if (command === "serve" && !isPreview) {
    const { OPENAI_API_KEY, OPENAI_MODEL } =
      mode === "story-smoke" || mode === "test"
        ? {}
        : loadEnv(mode, root, ["OPENAI_API_KEY", "OPENAI_MODEL"])
    plugins.push(
      storyChat(OPENAI_API_KEY?.trim(), OPENAI_MODEL?.trim() || undefined)
    )
  }
  return {
    base: "./",
    plugins,
    envDir: mode === "story-smoke" ? false : undefined,
  }
})
