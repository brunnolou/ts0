import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const policy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ")

const headers = { "Content-Security-Policy": policy }

export default defineConfig(({ command }) => ({
  // Relative asset URLs let the build run at / locally and at /workbench/ on the site.
  base: "./",
  plugins: command === "build" ? [react()] : [],
  server: { headers, hmr: false },
  preview: { headers },
}))
