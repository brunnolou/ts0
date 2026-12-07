import { mkdir, readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parseArgs } from "node:util"
import { connect, maxOutputTokens, providers } from "./providers.mjs"

const defaultLunaModel = "gpt-6-luna"
const defaultCodexModel = "gpt-6.2-sol"
const reasoningEfforts = new Set(["low", "medium", "high", "xhigh"])
const systemPrompt =
  "Write synchronous guest TypeScript or TSX for ts0. Follow the task's exports and host contract. Return the complete source only, without prose."
const usage = `Usage: node spikes/llm-eval/run.mjs [options]
  --preset            luna | codex | luna-and-codex (default: luna-and-codex when --model is omitted)
  --provider          openai | anthropic | gemini (default: openai)
  --model             Explicit model ID (overrides --preset)
  --luna-model        Luna model ID for presets (default: ${defaultLunaModel} or OPENAI_LUNA_MODEL)
  --codex-model       Codex model ID for presets (default: ${defaultCodexModel} or OPENAI_CODEX_MODEL)
  --reasoning-effort  OpenAI reasoning effort: low | medium | high | xhigh
  --env-file          Optional .env file to load missing API keys from
  --with-reference    Include the guest reference (default)
  --no-reference      Use only the task and system instructions
  --max-repairs       0 or 1 (default 1)
  --out               Output directory (default spikes/llm-eval/results)
  --help              Show this help`

function candidateSource(text) {
  const fence =
    /^[ \t\r\n]*```(?:ts|tsx|typescript|js|jsx|javascript)?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t\r\n]*$/i
  return text.match(fence)?.[1] ?? text
}

function repairPrompt(grade) {
  const location = grade.span
    ? ` at line ${grade.span.line}, column ${grade.span.column} (1-based)`
    : ""
  return `ts0 reported ${grade.errorCode}${location}.\n\n${grade.diagnosticMessage}\n\nFix the diagnostic and return the complete corrected source only. Keep the original task requirements.`
}

async function runTask(
  task,
  { generate, system, maxRepairs, evaluate, taskPrompt }
) {
  const prompt = taskPrompt(task)
  const messages = [{ role: "user", content: prompt }]
  async function attempt() {
    const response = await generate(system, messages)
    const source = candidateSource(response.text)
    return { ...response, source, grade: evaluate(task, source) }
  }
  const first = await attempt()
  let repair = null
  let feedback = null
  const { errorCategory } = first.grade
  if (
    maxRepairs === 1 &&
    errorCategory &&
    !["assertion", "response"].includes(errorCategory)
  ) {
    feedback = repairPrompt(first.grade)
    messages.push(
      { role: "assistant", content: first.text },
      { role: "user", content: feedback }
    )
    repair = await attempt()
  }
  return {
    id: task.id,
    category: task.category,
    prompt,
    first,
    feedback,
    repair,
  }
}

function ranked(attempts, key) {
  const counts = new Map()
  for (const { grade } of attempts) {
    const label = grade[key]
    if (label !== null) {
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
  }
  return Array.from(counts, ([label, count]) => ({ label, count })).sort(
    (a, b) =>
      b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)
  )
}

function summarize(results, maxRepairs) {
  const first = results.map((result) => result.first)
  const repairs = results.flatMap(({ repair }) =>
    repair === null ? [] : [repair]
  )
  const passedFirstTry = first.filter(
    ({ grade }) => grade.passedAssertions
  ).length
  return {
    tasks: results.length,
    compiledFirstTry: first.filter(({ grade }) => grade.compiledFirstTry)
      .length,
    passedFirstTry,
    passedWithRepair:
      maxRepairs === 1
        ? passedFirstTry +
          repairs.filter(({ grade }) => grade.passedAssertions).length
        : null,
    repairAttempts: repairs.length,
    firstTryErrorCodes: ranked(first, "errorCode"),
    firstTryPaperCuts: ranked(first, "paperCut"),
    repairErrorCodes: ranked(repairs, "errorCode"),
  }
}

function scorecard({ provider, model, referenceIncluded, summary, results }) {
  const cell = (value) =>
    String(value)
      .replace(/[\r\n]+/g, " ")
      .replaceAll("|", "&#124;")
  const rate = (count) =>
    count === null
      ? "Disabled"
      : `${count}/${summary.tasks} (${((100 * count) / summary.tasks).toFixed(1)}%)`
  const table = (heading, label, rows) =>
    [
      `## ${heading}`,
      "",
      `| ${label} | Tasks |`,
      "| --- | ---: |",
      ...(rows.length
        ? rows.map(({ label, count }) => `| ${cell(label)} | ${count} |`)
        : ["| None | 0 |"]),
    ].join("\n")
  return [
    "# ts0 first-try validity",
    "",
    `Provider **${cell(provider)}**, model **${cell(model)}**, guest reference **${referenceIncluded ? "included" : "omitted"}**.`,
    "",
    `- First-try compile rate **${rate(summary.compiledFirstTry)}**`,
    `- Pass@0-repair **${rate(summary.passedFirstTry)}**`,
    `- Pass@1-repair **${rate(summary.passedWithRepair)}**`,
    `- Repair attempts **${summary.repairAttempts}**`,
    "",
    table("First-try error codes", "Code", summary.firstTryErrorCodes),
    "",
    table(
      "First-try subset paper cuts",
      "Paper cut",
      summary.firstTryPaperCuts
    ),
    "",
    "## Task outcomes",
    "",
    "| Task | Category | First try | Repair |",
    "| --- | --- | --- | --- |",
    ...results.map(
      ({ id, category, first, repair }) =>
        `| ${id} | ${category} | ${first.grade.errorCode ?? "Pass"} | ${repair ? (repair.grade.errorCode ?? "Pass") : "—"} |`
    ),
    "",
  ].join("\n")
}

function parseEnvKey(text, keyName) {
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) {
      continue
    }
    const prefix = `${keyName}=`
    if (!line.startsWith(prefix)) {
      continue
    }
    const raw = line.slice(prefix.length).trim()
    if (
      (raw.startsWith('"') && raw.endsWith('"')) ||
      (raw.startsWith("'") && raw.endsWith("'"))
    ) {
      return raw.slice(1, -1).trim()
    }
    return raw
  }
  return undefined
}

async function resolveApiKey(keyName, envFile) {
  const fromEnv = process.env[keyName]?.trim()
  if (fromEnv) {
    return fromEnv
  }
  const candidates = envFile
    ? [resolve(envFile)]
    : [
        fileURLToPath(new URL("../../.env.local", import.meta.url)),
        fileURLToPath(
          new URL("../../examples/story/.env.local", import.meta.url)
        ),
      ]
  for (const file of candidates) {
    try {
      const found = parseEnvKey(await readFile(file, "utf8"), keyName)
      if (found) {
        return found
      }
    } catch {
      // Ignore missing optional env files.
    }
  }
  return undefined
}

function resolveTargets(values, env = process.env) {
  const effort = values["reasoning-effort"]?.trim()
  if (effort && !reasoningEfforts.has(effort)) {
    throw new Error("--reasoning-effort must be low, medium, high, or xhigh.")
  }
  if (values.model?.trim()) {
    const provider = values.provider ?? "openai"
    if (!Object.hasOwn(providers, provider)) {
      throw new Error("Specify a supported provider. Use --help for usage.")
    }
    const model = values.model.trim()
    if (provider === "gemini" && !/^[\w.-]+$/.test(model)) {
      throw new Error("Pass the bare Gemini model ID without a models/ prefix.")
    }
    return [{ name: null, provider, model, reasoningEffort: effort }]
  }
  const preset = values.preset ?? "luna-and-codex"
  const lunaModel =
    values["luna-model"]?.trim() ||
    env.OPENAI_LUNA_MODEL?.trim() ||
    defaultLunaModel
  const codexModel =
    values["codex-model"]?.trim() ||
    env.OPENAI_CODEX_MODEL?.trim() ||
    defaultCodexModel
  if (preset === "luna") {
    return [
      {
        name: "luna",
        provider: "openai",
        model: lunaModel,
        reasoningEffort: effort ?? "low",
      },
    ]
  }
  if (preset === "codex") {
    return [
      {
        name: "codex",
        provider: "openai",
        model: codexModel,
        reasoningEffort: effort ?? "high",
      },
    ]
  }
  if (preset === "luna-and-codex") {
    return [
      {
        name: "luna",
        provider: "openai",
        model: lunaModel,
        reasoningEffort: effort ?? "low",
      },
      {
        name: "codex",
        provider: "openai",
        model: codexModel,
        reasoningEffort: effort ?? "high",
      },
    ]
  }
  throw new Error("--preset must be luna, codex, or luna-and-codex.")
}

function comparisonScorecard(reports) {
  const rate = (count, total) =>
    count === null
      ? "Disabled"
      : `${count}/${total} (${((100 * count) / total).toFixed(1)}%)`
  return [
    "# ts0 first-try validity comparison",
    "",
    "| Run | Model | Reasoning | Compile 1st try | Pass@0-repair | Pass@1-repair |",
    "| --- | --- | --- | --- | --- | --- |",
    ...reports.map(
      ({ label, model, reasoningEffort, summary }) =>
        `| ${label} | ${model} | ${reasoningEffort ?? "default"} | ${rate(summary.compiledFirstTry, summary.tasks)} | ${rate(summary.passedFirstTry, summary.tasks)} | ${rate(summary.passedWithRepair, summary.tasks)} |`
    ),
    "",
  ].join("\n")
}

async function runCli() {
  const { values } = parseArgs({
    options: {
      preset: { type: "string" },
      provider: { type: "string" },
      model: { type: "string" },
      "luna-model": { type: "string" },
      "codex-model": { type: "string" },
      "reasoning-effort": { type: "string" },
      "env-file": { type: "string" },
      "with-reference": { type: "boolean" },
      "no-reference": { type: "boolean" },
      "max-repairs": { type: "string", default: "1" },
      out: {
        type: "string",
        default: fileURLToPath(new URL("./results", import.meta.url)),
      },
      help: { type: "boolean" },
    },
  })
  if (values.help) {
    console.log(usage)
    return
  }
  if (values["with-reference"] && values["no-reference"]) {
    throw new Error("Choose one reference mode.")
  }
  if (!["0", "1"].includes(values["max-repairs"])) {
    throw new Error("--max-repairs must be 0 or 1.")
  }
  const targets = resolveTargets(values)
  const keys = new Map()
  for (const target of targets) {
    const keyName = providers[target.provider].key
    if (!keys.has(keyName)) {
      const key = await resolveApiKey(keyName, values["env-file"])
      if (!key) {
        throw new Error(
          `Set ${keyName} (or pass --env-file) for ${target.provider}.`
        )
      }
      keys.set(keyName, key)
    }
  }
  const maxRepairs = Number(values["max-repairs"])
  const referenceIncluded = !values["no-reference"]
  const system = referenceIncluded
    ? systemPrompt +
      "\n\n" +
      (await readFile(
        new URL("../../docs/guest-reference.md", import.meta.url),
        "utf8"
      ))
    : systemPrompt
  const [{ evaluate, taskPrompt }, { tasks }] = await Promise.all([
    import("./evaluate.mjs"),
    import("./tasks.mjs"),
  ])
  const engine = Object.fromEntries(
    await Promise.all(
      ["core", "react"].map(async (name) => {
        const file = new URL(
          `../../packages/${name}/package.json`,
          import.meta.url
        )
        return [
          `@ts0/${name}`,
          JSON.parse(await readFile(file, "utf8")).version,
        ]
      })
    )
  )
  const reports = []
  for (const target of targets) {
    const key = keys.get(providers[target.provider].key)
    const startedAt = new Date().toISOString()
    const generate = connect(target.provider, target.model, key, fetch, {
      reasoningEffort: target.reasoningEffort,
    })
    const results = []
    const label = target.name ?? target.model
    console.error(
      `Running ${label} (${target.provider}/${target.model}${target.reasoningEffort ? `, reasoning=${target.reasoningEffort}` : ""})...`
    )
    for (const task of tasks) {
      let result
      try {
        result = await runTask(task, {
          generate,
          system,
          maxRepairs,
          evaluate,
          taskPrompt,
        })
      } catch (error) {
        throw new Error(`Task ${task.id}: ${error.message}`, { cause: error })
      }
      results.push(result)
      console.error(
        `[${label}] ${task.id}: ${result.first.grade.errorCode ?? "pass"}${result.repair ? " → " + (result.repair.grade.errorCode ?? "pass") : ""}`
      )
    }
    const report = {
      label,
      provider: target.provider,
      model: target.model,
      reasoningEffort: target.reasoningEffort ?? null,
      referenceIncluded,
      maxRepairs,
      maxOutputTokens,
      startedAt,
      node: process.version,
      engine,
      system,
      summary: summarize(results, maxRepairs),
      results,
    }
    const outDir =
      targets.length > 1 && target.name
        ? resolve(values.out, target.name)
        : resolve(values.out)
    await mkdir(outDir, { recursive: true })
    await Promise.all([
      writeFile(
        resolve(outDir, "results.json"),
        JSON.stringify(report, null, 2) + "\n"
      ),
      writeFile(resolve(outDir, "scorecard.md"), scorecard(report)),
    ])
    console.log(`Wrote results.json and scorecard.md to ${outDir}`)
    reports.push(report)
  }
  if (reports.length > 1) {
    await mkdir(values.out, { recursive: true })
    await writeFile(
      resolve(values.out, "comparison.md"),
      comparisonScorecard(reports)
    )
    console.log(`Wrote comparison.md to ${resolve(values.out)}`)
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await runCli()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

export { comparisonScorecard, resolveTargets, runTask, scorecard, summarize }
