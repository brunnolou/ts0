import { fileURLToPath } from "node:url"
import tailwind from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"
import type { PluginOption } from "vite"
import { storyChat } from "./server/chat.ts"

const root = fileURLToPath(new URL(".", import.meta.url))

// The client reads VITE_STORY_PREVIEW too, to skip the layout audit and
// script preview.
function enabled(
  name: string,
  value: string | undefined,
  fallback: "on" | "off"
) {
  const setting = value?.trim() || fallback
  if (setting !== "on" && setting !== "off") {
    throw new Error(`${name} must be on or off.`)
  }
  return setting === "on"
}

export default defineConfig(({ command, mode, isPreview }) => {
  const plugins: PluginOption[] = [react(), tailwind()]
  if (command === "serve" && !isPreview) {
    const {
      OPENAI_API_KEY,
      OPENAI_MODEL,
      VITE_STORY_VIEW_SCRIPT,
      VITE_STORY_PREVIEW,
    } =
      mode === "story-smoke" || mode === "test"
        ? {}
        : loadEnv(mode, root, [
            "OPENAI_API_KEY",
            "OPENAI_MODEL",
            "VITE_STORY_VIEW_SCRIPT",
            "VITE_STORY_PREVIEW",
          ])
    plugins.push(
      storyChat(OPENAI_API_KEY?.trim(), OPENAI_MODEL?.trim() || undefined, {
        script: enabled(
          "VITE_STORY_VIEW_SCRIPT",
          VITE_STORY_VIEW_SCRIPT,
          "off"
        ),
        preview: enabled("VITE_STORY_PREVIEW", VITE_STORY_PREVIEW, "on"),
      })
    )
  }
  return {
    base: "./",
    plugins,
    envDir: mode === "story-smoke" ? false : undefined,
  }
})
