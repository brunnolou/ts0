// Runs an author eval session in Story Studio in Chromium against the dev chat
// server and the real model. The model gets run_view_script with the live
// preview. The driver acts as the user: it sends each turn's message and
// applies every change that waits for review.
//
//   node scripts/eval-browser.mjs --env-file <path> [--runs <n>] [--out <dir>]
//
// It writes the same session.json and story files as the Node runner.
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs, parseEnv } from "node:util"
import { chromium } from "playwright"
import { createServer } from "vite"

const root = fileURLToPath(new URL("../", import.meta.url))
const turnTimeoutMs = 15 * 60_000
// The chat sends a turn's follow-ups while it has under 16 tool calls.
const maxTurnToolCalls = 16

function parseStream(body) {
  const chunks = body
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)))
  const finish = chunks.findLast(({ type }) => type === "finish")
  const metadata = chunks.findLast(
    ({ type, messageMetadata }) =>
      messageMetadata?.usage &&
      (type === "finish" || type === "message-metadata")
  )
  return {
    finishReason: finish?.finishReason ?? "unknown",
    usage: metadata?.messageMetadata.usage ?? null,
    error: chunks.find(({ type }) => type === "error")?.errorText ?? null,
    clientTools: chunks.filter(
      ({ type, providerExecuted }) =>
        type === "tool-input-available" && !providerExecuted
    ).length,
  }
}

// Records each POST /api/chat with its timing and parsed stream.
function recordChat(page) {
  const log = []
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/chat")) {
      log.push({ request, start: Date.now(), done: false })
    }
  })
  const settle = async (request, failed) => {
    const entry = log.find((item) => item.request === request)
    if (!entry) {
      return
    }
    const response = failed ? null : await request.response()
    entry.status = response?.status() ?? 0
    Object.assign(
      entry,
      response && entry.status === 200
        ? parseStream(await response.text())
        : { error: failed ?? `HTTP ${entry.status}`, clientTools: 0 }
    )
    entry.end = Date.now()
    entry.done = true
  }
  page.on("requestfinished", (request) => void settle(request))
  page.on(
    "requestfailed",
    (request) =>
      void settle(request, request.failure()?.errorText ?? "request failed")
  )
  return log
}

async function waitForTurn(page, log, first) {
  const deadline = Date.now() + turnTimeoutMs
  let reviews = 0
  for (;;) {
    if (Date.now() > deadline) {
      throw new Error("The turn timed out.")
    }
    const apply = page.getByRole("button", { name: "Apply change" })
    if (await apply.isVisible().catch(() => false)) {
      await apply.click()
      reviews++
    }
    const turn = log.slice(first)
    const last = turn.at(-1)
    if (last && turn.every(({ done }) => done)) {
      if (last.error) {
        throw new Error(`The chat request failed: ${last.error}`)
      }
      const busy = await page
        .getByRole("button", { name: "Stop" })
        .isVisible()
        .catch(() => false)
      const toolCalls = turn.reduce(
        (sum, { clientTools }) => sum + clientTools,
        0
      )
      if (!busy && last.clientTools === 0) {
        return { stoppedBy: "assistant", reviews }
      }
      if (
        !busy &&
        toolCalls >= maxTurnToolCalls &&
        Date.now() - last.end > 10_000
      ) {
        return { stoppedBy: "max-steps", reviews }
      }
    }
    await page.waitForTimeout(300)
  }
}

async function savedStory(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("ts0-story")))
}

function partToolName(part) {
  return part.type === "dynamic-tool"
    ? part.toolName
    : part.type.startsWith("tool-")
      ? part.type.slice(5)
      : null
}

// Saves a run's screenshots and leaves their paths in the trace.
async function storeCaptures(output, prefix) {
  if (
    !output ||
    typeof output !== "object" ||
    !Array.isArray(output.captures)
  ) {
    return output
  }
  const captures = []
  for (const [index, image] of output.captures.entries()) {
    const path = `${prefix}-${index + 1}.${image.mediaType.split("/")[1]}`
    await writeFile(path, Buffer.from(image.data, "base64"))
    const { data: _data, ...meta } = image
    captures.push({ ...meta, path })
  }
  return { ...output, captures }
}

// One step per chat request: the assistant message splits at each step-start.
async function turnSteps(runner, messages, prompt, log, dir, turn) {
  const user = messages.findLastIndex(
    ({ role, parts }) =>
      role === "user" && parts.some((part) => part.text === prompt)
  )
  if (user < 0) {
    throw new Error("Story Studio did not save the turn's messages.")
  }
  const parts = messages.slice(user + 1).flatMap((message) => message.parts)
  const groups = []
  for (const part of parts) {
    if (part.type === "step-start" || groups.length === 0) {
      groups.push([])
    }
    if (part.type !== "step-start") {
      groups.at(-1).push(part)
    }
  }
  if (groups.length !== log.length) {
    throw new Error(
      `Turn ${turn} saved ${groups.length} steps for ${log.length} chat requests.`
    )
  }
  const steps = []
  let script = 0
  for (const [index, group] of groups.entries()) {
    const toolCalls = []
    for (const part of group) {
      const toolName = partToolName(part)
      if (!toolName) {
        continue
      }
      const failed = part.state === "output-error"
      let output = failed ? { error: part.errorText } : (part.output ?? null)
      if (toolName === "run_view_script") {
        script++
        output = await storeCaptures(
          output,
          resolve(dir, `turn-${turn}-script-${script}`)
        )
      }
      toolCalls.push({
        toolCallId: part.toolCallId,
        toolName,
        input: part.input ?? null,
        providerExecuted: part.providerExecuted ?? false,
        ...runner.summarizeOutput(toolName, part.input, output),
        ...(failed && {
          errorCode: part.providerExecuted ? null : "INVALID_TOOL_INPUT",
          errorMessage: part.errorText,
        }),
        durationMs: null,
      })
    }
    const { usage, finishReason, start, end } = log[index]
    steps.push({
      step: index + 1,
      durationMs: end - start,
      finishReason,
      usage: {
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        reasoningTokens: usage?.outputTokenDetails?.reasoningTokens ?? null,
        cachedInputTokens: usage?.inputTokenDetails?.cacheReadTokens ?? null,
      },
      text: group
        .filter(({ type }) => type === "text")
        .map(({ text }) => text)
        .join("\n"),
      reasoning: group
        .filter(({ type }) => type === "reasoning")
        .map(({ text }) => text)
        .join("\n"),
      toolCalls,
    })
  }
  return steps
}

async function runSession(
  browser,
  url,
  { runner, seedSource },
  session,
  run,
  dir
) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  })
  const page = await context.newPage()
  page.setDefaultTimeout(60_000)
  const pageErrors = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  const log = recordChat(page)
  try {
    await page.goto(url)
    const prompt = page.getByRole("textbox", { name: "Ask for a story edit" })
    await prompt.waitFor()
    for (let tries = 0; await prompt.isDisabled(); tries++) {
      if (tries > 200) {
        throw new Error("Story chat stayed disabled. Check the API key.")
      }
      await page.waitForTimeout(100)
    }
    const turns = []
    for (const [index, turn] of session.turns.entries()) {
      const saved = await savedStory(page)
      const before = saved
        ? {
            source: saved.history[saved.at].source,
            modules: saved.history[saved.at].modules ?? {},
          }
        : { source: seedSource, modules: {} }
      const first = log.length
      const started = Date.now()
      await prompt.fill(turn.prompt)
      await prompt.press("Enter")
      const { stoppedBy, reviews } = await waitForTurn(page, log, first)
      const durationMs = Date.now() - started
      // Story Studio saves the turn once the chat is idle.
      await page.waitForTimeout(1_000)
      const after = await savedStory(page)
      const steps = await turnSteps(
        runner,
        after.messages,
        turn.prompt,
        log.slice(first),
        dir,
        index + 1
      )
      const trace = await runner.traceSessionTurn({
        session: session.id,
        turn: index + 1,
        steps,
        durationMs,
        stoppedBy,
        before,
        after: {
          source: after.history[after.at].source,
          modules: after.history[after.at].modules ?? {},
        },
      })
      turns.push({ ...trace, reviews })
      const passed = trace.checks.details.filter(({ passed }) => passed).length
      console.log(
        `run ${run} turn ${index + 1}: ${trace.metrics.totalSteps} steps, ${trace.metrics.totalToolCalls} tools, ${passed}/${trace.checks.details.length} checks, ${Math.round(durationMs / 1000)} s`
      )
    }
    return {
      ...(await runner.traceSession(session.id, run, turns)),
      pageErrors,
    }
  } finally {
    await context.close()
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      "env-file": { type: "string" },
      runs: { type: "string", default: "1" },
      session: { type: "string", default: "view-edits" },
      out: {
        type: "string",
        default: fileURLToPath(
          new URL("../output/author-eval/script-preview", import.meta.url)
        ),
      },
    },
  })
  const runs = Number(values.runs)
  if (!Number.isSafeInteger(runs) || runs < 1) {
    throw new Error("--runs must be a positive integer.")
  }
  if (!process.env.OPENAI_API_KEY && values["env-file"]) {
    const key = parseEnv(
      await readFile(values["env-file"], "utf8")
    ).OPENAI_API_KEY
    if (key?.trim()) {
      process.env.OPENAI_API_KEY = key.trim()
    }
  }
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("Set OPENAI_API_KEY or pass --env-file.")
  }
  const server = await createServer({
    root,
    cacheDir: fileURLToPath(new URL("../output/vite-cache/", import.meta.url)),
    logLevel: "error",
    optimizeDeps: { include: ["@ui-sdk/react/agent"] },
    server: { host: "127.0.0.1", port: 0 },
  })
  await server.listen()
  const url = server.resolvedUrls.local[0]
  const runner = await server.ssrLoadModule("/scripts/eval-author-runner.ts")
  const { defaultModel, storyAuthor } = await server.ssrLoadModule(
    "/server/story-model.ts"
  )
  const { seedSource } = await server.ssrLoadModule("/src/story.ts")
  const session = runner.sessions.find(({ id }) => id === values.session)
  if (!session) {
    throw new Error(`Unknown author eval session: ${values.session}.`)
  }
  const model = process.env.OPENAI_MODEL?.trim() || defaultModel
  const dir = resolve(values.out)
  const browser = await chromium.launch()
  try {
    const timestamp = new Date().toISOString()
    const results = []
    for (let run = 1; run <= runs; run++) {
      const runDir = resolve(dir, `run-${run}`)
      await mkdir(runDir, { recursive: true })
      results.push(
        await runSession(
          browser,
          url,
          { runner, seedSource },
          session,
          run,
          runDir
        )
      )
    }
    await runner.writeSessionReport(dir, {
      model,
      reasoningEffort: model === defaultModel ? "low" : null,
      timestamp,
      arm: "script-preview",
      toolset: "script",
      session: session.id,
      system: storyAuthor({ hasPreview: true }).instructions,
      runs,
      maxSteps: maxTurnToolCalls,
      results,
    })
    console.log(`Wrote session.json and story files to ${dir}`)
  } finally {
    await browser.close()
    await server.close()
  }
}

await main()
