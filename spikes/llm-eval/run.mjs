import { mkdir, readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parseArgs } from "node:util"
import { connect, maxOutputTokens, providers } from "./providers.mjs"

const systemPrompt =
  "Write synchronous guest TypeScript or TSX for ts0. Follow the task's exports and host contract. Return the complete source only, without prose."
const usage = `Usage: node spikes/llm-eval/run.mjs --provider <anthropic|openai|gemini> --model <id>
  --with-reference  Include the guest reference (default)
  --no-reference    Use only the task and system instructions
  --max-repairs     0 or 1 (default 1)
  --out             Output directory (default spikes/llm-eval/results)
  --help            Show this help`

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

async function runCli() {
  const { values } = parseArgs({
    options: {
      provider: { type: "string" },
      model: { type: "string" },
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
  const { provider, model } = values
  if (!Object.hasOwn(providers, provider) || !model?.trim()) {
    throw new Error(
      "Specify a supported provider and a model ID. Use --help for usage."
    )
  }
  if (provider === "gemini" && !/^[\w.-]+$/.test(model)) {
    throw new Error("Pass the bare Gemini model ID without a models/ prefix.")
  }
  if (values["with-reference"] && values["no-reference"]) {
    throw new Error("Choose one reference mode.")
  }
  if (!["0", "1"].includes(values["max-repairs"])) {
    throw new Error("--max-repairs must be 0 or 1.")
  }
  const keyName = providers[provider].key
  const key = process.env[keyName]
  if (!key) {
    throw new Error(`Set ${keyName} for ${provider}.`)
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
  const startedAt = new Date().toISOString()
  const generate = connect(provider, model, key)
  const results = []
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
      `${task.id}: ${result.first.grade.errorCode ?? "pass"}${result.repair ? " → " + (result.repair.grade.errorCode ?? "pass") : ""}`
    )
  }
  const report = {
    provider,
    model,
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
  await mkdir(values.out, { recursive: true })
  await Promise.all([
    writeFile(
      resolve(values.out, "results.json"),
      JSON.stringify(report, null, 2) + "\n"
    ),
    writeFile(resolve(values.out, "scorecard.md"), scorecard(report)),
  ])
  console.log(`Wrote results.json and scorecard.md to ${resolve(values.out)}`)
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

export { runTask, scorecard, summarize }
