import { BrandText } from "./brand"
import { Cross } from "./chrome"
import { Highlight } from "./highlight"
import { syntaxLines } from "./syntax"
import { ArrowRight } from "pixelarticons/react/ArrowRight.js"
import { RuntimeDrawing, type RuntimeRoute } from "./runtime-drawing"
import { RuntimeTrace } from "./runtime-trace"

type RuntimeStage = RuntimeRoute & {
  id: string
  label: string
  heading: string
  description: string
  code: string
  panel: string
  link?: readonly [string, string]
}

const stages: RuntimeStage[] = [
  {
    id: "compile",
    label: "Compile",
    heading: "From source to a syntax tree",
    description:
      "The compiler scans and parses your guest source, then binds names against the host’s grants. The resulting program keeps its resolved syntax tree private.",
    path: "M76 139V48H240",
    back: "M240 48H76V139",
    code: "const program = compile(source)",
    panel: "group-has-[#runtime-compile:checked]/runtime:visible",
    visible:
      "group-has-[#runtime-compile:checked]/runtime:block group-has-[#runtime-compile:checked]/runtime:[--packet-name:runtime-packet]",
  },
  {
    id: "call",
    label: "Call",
    heading: "Run a named export",
    description:
      "The host calls an export. The boundary checks its arguments, the interpreter evaluates the tree under fuel, memory and stack limits, and the boundary checks the return value.",
    path: "M76 139H404",
    back: "M404 139H76",
    code: 'program.call("prioritize", [accounts])',
    panel: "group-has-[#runtime-call:checked]/runtime:visible",
    visible:
      "group-has-[#runtime-call:checked]/runtime:block group-has-[#runtime-call:checked]/runtime:[--packet-name:runtime-packet]",
  },
  {
    id: "await",
    label: "Await",
    heading: "Wait for a host reply",
    description:
      "With an async program, the interpreter yields at an awaited effect. The runner invokes the granted effect through the boundary, waits for its reply and resumes the interpreter.",
    path: "M404 139V230H240V139H76",
    back: "M76 139H240V230H404V139",
    code: 'const task = compileAsync(source, { effects })\nawait task.call("quote", [order])',
    link: ["#await", "Try an async effect"],
    panel: "group-has-[#runtime-await:checked]/runtime:visible",
    visible:
      "group-has-[#runtime-await:checked]/runtime:block group-has-[#runtime-await:checked]/runtime:[--packet-name:runtime-packet]",
  },
  {
    id: "replay",
    label: "Replay",
    heading: "Resume a suspended run",
    description:
      "The host reloads its persisted journal. A fresh activation replays committed replies into the interpreter, then invokes the pending effect again with the same stable key.",
    path: "M76 230H404V139",
    back: "M404 139V230H240V139H76",
    code: "await runDurable(task, {\n  journal, runId, scope, append\n})",
    link: ["#durable", "Inspect the journal"],
    panel: "group-has-[#runtime-replay:checked]/runtime:visible",
    visible:
      "group-has-[#runtime-replay:checked]/runtime:block group-has-[#runtime-replay:checked]/runtime:[--packet-name:runtime-packet]",
  },
]

const parts = [
  [
    "Compiler",
    "Scans, parses, and binds a deterministic TypeScript/TSX subset into a private syntax tree, with source spans for diagnostics and direct editing.",
  ],
  [
    "Boundary",
    "Validates every value crossing between host and guest. Your app explicitly grants every callable function and catalog component.",
  ],
  [
    "Interpreter",
    "Evaluates the syntax tree in pure JavaScript under deterministic fuel, memory, and call-depth budgets.",
  ],
  [
    "Runner",
    "Coordinates async host effects. Durable runs replay committed replies from a host-stored journal to resume suspended workflows.",
  ],
] as const

function Runtime() {
  return (
    <section
      id="runtime"
      aria-labelledby="runtime-overview-title"
      className="relative mx-[clamp(1.2rem,4vw,5rem)] scroll-mt-4 border-x border-b border-rule px-[clamp(1rem,2.4vw,2.8rem)] py-[clamp(2.8rem,5vw,6rem)]"
    >
      <Cross />
      <Cross side="right" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-12">
        <div>
          <h2
            id="runtime-overview-title"
            className="text-[clamp(2.15rem,4.2vw,4.6rem)] font-normal leading-[1.03] tracking-[-.04em]"
          >
            What is <BrandText />?
          </h2>
          <p className="mt-4 max-w-[48ch] text-base leading-relaxed text-muted">
            <BrandText /> is a pure-JavaScript TypeScript interpreter you embed
            directly in your app. It runs identically in browsers, Node.js, and
            Edge runtimes while keeping strict control over what guest code can
            touch.
          </p>
          <p className="mt-4 max-w-[48ch] text-sm leading-relaxed text-muted">
            Curious what’s allowed in the TypeScript subset?{" "}
            <a
              href="/subset/"
              className="text-accent underline underline-offset-4"
            >
              See the subset at a glance{" "}
              <ArrowRight
                aria-hidden="true"
                className="inline-block size-3.5 align-text-bottom"
              />
            </a>
          </p>
        </div>
        <dl className="border-y border-rule text-sm">
          {parts.map(([name, description]) => (
            <div
              key={name}
              className="grid grid-cols-[6rem_1fr] gap-3 border-b border-rule py-2.5 last:border-0 sm:gap-5"
            >
              <dt className="font-semibold text-accent">
                <BrandText>{name}</BrandText>
              </dt>
              <dd className="max-w-[52ch] leading-relaxed text-muted">
                <BrandText>{description}</BrandText>
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <RuntimeTrace>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <h2
            id="runtime-title"
            className="text-[clamp(1.6rem,2.8vw,2.7rem)] font-normal leading-tight tracking-[-.035em]"
          >
            Follow a runtime call
          </h2>
          <fieldset className="grid max-w-full grid-cols-4 border border-rule bg-face p-1">
            <legend className="sr-only">Runtime stage</legend>
            {stages.map(({ id, label }, i) => (
              <label
                key={id}
                className="relative grid min-h-9 cursor-pointer place-items-center px-[clamp(.4rem,1.3vw,1.35rem)] text-sm font-medium text-muted hover:text-ink has-checked:bg-brand has-checked:text-brand-ink has-focus-visible:z-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
              >
                <input
                  type="radio"
                  name="runtime-stage"
                  id={`runtime-${id}`}
                  aria-controls={`runtime-panel-${id}`}
                  className="sr-only"
                  defaultChecked={i === 0}
                />
                <BrandText>{label}</BrandText>
              </label>
            ))}
          </fieldset>
        </div>
        <div className="mt-5 grid border border-rule lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <RuntimeDrawing routes={stages} />
          <div className="grid min-w-0 bg-face">
            {stages.map(({ id, heading, description, code, link, panel }) => (
              <div
                key={id}
                id={`runtime-panel-${id}`}
                role="region"
                aria-label={heading}
                className={`col-start-1 row-start-1 p-4 sm:p-6 lg:p-8 ${panel} invisible`}
              >
                <h3 className="text-[clamp(1.2rem,2vw,1.8rem)] leading-tight font-medium tracking-tight">
                  <BrandText>{heading}</BrandText>
                </h3>
                <p className="mt-2 max-w-[54ch] text-[15px] leading-relaxed text-muted">
                  <BrandText>{description}</BrandText>
                </p>
                <div className="mt-4 bg-[#1d2027]">
                  <pre className="host-code border-l border-accent px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                    <code>
                      <Highlight code={code} lines={syntaxLines(code, true)} />
                    </code>
                  </pre>
                </div>
                {link && (
                  <a
                    className="mt-3 inline-flex w-fit items-center gap-1.5 text-sm font-medium underline decoration-rule underline-offset-4 hover:decoration-ink"
                    href={link[0]}
                  >
                    <BrandText>{link[1]}</BrandText>
                    <ArrowRight aria-hidden="true" className="size-3.5" />
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      </RuntimeTrace>
    </section>
  )
}

export { Runtime }
