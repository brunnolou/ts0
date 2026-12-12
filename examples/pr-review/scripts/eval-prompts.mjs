// Runs live OpenAI prompts against the real PR view tools and records every
// tool call, rejection and budget. Needs OPENAI_API_KEY in `.env.local`.
// Vite loads the runner so the `@/` alias, `.tsx` and `?raw` imports resolve
// as they do in the app.
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
// vitest re-exports Vite, which this example does not depend on directly.
import { createViteServer as createServer } from "vitest/node"

const root = fileURLToPath(new URL("../", import.meta.url))
const envFile = fileURLToPath(new URL("../.env.local", import.meta.url))
if (existsSync(envFile)) {
  process.loadEnvFile(envFile)
}

const server = await createServer({
  root,
  configFile: false,
  logLevel: "error",
  appType: "custom",
  envDir: false,
  resolve: {
    alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  },
  server: { middlewareMode: true, hmr: false, watch: null },
})

try {
  const { runPromptEval } = await server.ssrLoadModule(
    "/scripts/eval-prompts-runner.ts"
  )
  process.exitCode = await runPromptEval()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
} finally {
  await server.close()
}
