import { fileURLToPath } from "node:url"
import { createServer } from "vite"

const server = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)),
  mode: "test",
  logLevel: "error",
  appType: "custom",
  envDir: false,
  server: { middlewareMode: true, hmr: false, watch: null },
})

try {
  const { runAuthorEvalCli } = await server.ssrLoadModule(
    "/scripts/eval-author-runner.ts"
  )
  await runAuthorEvalCli(process.argv.slice(2))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
} finally {
  await server.close()
}
