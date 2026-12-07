import { BrandSvgText } from "../../brand"

const left = 10
const width = 166
const center = left + width / 2
const height = 32
const steps = [8, 70, 124, 185, 245]

function Step({
  y,
  label,
  focal,
}: {
  y: number
  label: string
  focal: boolean
}) {
  return (
    <g>
      <rect
        x={left}
        y={y}
        width={width}
        height={height}
        rx="3"
        className={
          focal ? "fill-brand stroke-brand" : "fill-paper stroke-muted"
        }
      />
      <text
        x={center}
        y={y + 20}
        textAnchor="middle"
        className={
          focal
            ? "fill-brand-ink text-[12px] font-semibold"
            : "fill-ink text-[12px] font-medium"
        }
      >
        <BrandSvgText>{label}</BrandSvgText>
      </text>
    </g>
  )
}

function ExecutionFlow({
  id,
  title,
  description,
  labels,
  pendingLabel,
  bridge = false,
}: {
  id: string
  title: string
  description: string
  labels: readonly [string, string, string, string, string]
  pendingLabel: string
  bridge?: boolean
}) {
  return (
    <svg
      role="img"
      aria-labelledby={`${id}-title ${id}-desc`}
      viewBox="0 0 310 286"
      className="w-full max-w-115"
    >
      <title id={`${id}-title`}>{title}</title>
      <desc id={`${id}-desc`}>{description}</desc>
      {steps.slice(1).map((y, index) => (
        <path
          key={y}
          d={`M${center} ${steps[index] + height}V${y - 2}m-3 -4 3 4 3 -4`}
          fill="none"
          className="stroke-muted"
        />
      ))}
      {bridge && (
        <>
          <path
            d="M177 140H273Q281 140 281 132V32Q281 24 273 24H177"
            fill="none"
            strokeDasharray="4 3"
            className="stroke-muted"
          />
          <path
            d="M181 20l-4 4 4 4m0 108-4 4 4 4"
            fill="none"
            className="stroke-muted"
          />
          <text
            x="228"
            y="76"
            textAnchor="middle"
            className="fill-muted text-[11px]"
          >
            Serialized
            <tspan x="228" dy="14">
              host calls
            </tspan>
          </text>
        </>
      )}
      {labels.map((label, index) => (
        <Step key={label} y={steps[index]} label={label} focal={index === 2} />
      ))}
      <text x="108" y="174" className="fill-muted text-[11px]">
        {pendingLabel}
      </text>
      <text x="108" y="235" className="fill-muted text-[11px]">
        Decision received
      </text>
    </svg>
  )
}

function RunDiagram() {
  return (
    <ExecutionFlow
      id="run-execution"
      title="Vercel Run worker and approval path"
      description="The host submits source to a worker pool. A fresh QuickJS context calls serialized host functions across the thread boundary. An interrupt produces a signed continuation token. Run verifies the token and replays the saved replies on resume."
      labels={[
        "Host",
        "Worker pool",
        "Fresh QuickJS context",
        "Signed continuation",
        "Resume by replay",
      ]}
      pendingLabel="Interrupt"
      bridge
    />
  )
}

function Ts0RunDiagram() {
  return (
    <ExecutionFlow
      id="ts0-run-execution"
      title="ts0 in-process effects and approval path"
      description="The host compiles the program in its own process. Effects call only the functions the host imports. A pending effect leaves a journal. The host passes it to runDurable to replay replies and resume."
      labels={[
        "Host process",
        "Compiled ts0 program",
        "In-process host effects",
        "Persisted journal",
        "Resume with runDurable",
      ]}
      pendingLabel="Pending effect"
    />
  )
}

export { RunDiagram, Ts0RunDiagram }
