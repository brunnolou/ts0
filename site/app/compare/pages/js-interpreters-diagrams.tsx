import { BrandSvgText } from "../../brand"

type PathRow = {
  engine: string
  from: string
  to: string
}

function InterpreterPaths({
  id,
  title,
  description,
  rows,
}: {
  id: string
  title: string
  description: string
  rows: readonly PathRow[]
}) {
  return (
    <svg
      role="img"
      aria-labelledby={`${id}-title ${id}-desc`}
      viewBox="0 0 348 220"
      className="w-full max-w-115"
    >
      <title id={`${id}-title`}>{title}</title>
      <desc id={`${id}-desc`}>{description}</desc>
      {rows.map(({ engine, from, to }, index) => {
        const y = 16 + index * 72
        const focal = engine === "ts0"
        return (
          <g key={engine}>
            <text x="8" y={y} className="fill-ink text-[14px] font-semibold">
              <BrandSvgText>{engine}</BrandSvgText>
            </text>
            <path
              d={`M149 ${y + 28}h43m-5 -4 5 4-5 4`}
              fill="none"
              className="stroke-muted"
            />
            <rect
              x="8"
              y={y + 10}
              width="140"
              height="36"
              rx="3"
              className="fill-paper stroke-muted"
            />
            <text
              x="78"
              y={y + 32}
              textAnchor="middle"
              className="fill-ink text-[14px]"
            >
              <BrandSvgText>{from}</BrandSvgText>
            </text>
            <rect
              x="193"
              y={y + 10}
              width="147"
              height="36"
              rx="3"
              className={
                focal ? "fill-brand stroke-brand" : "fill-paper stroke-muted"
              }
            />
            <text
              x="266.5"
              y={y + 32}
              textAnchor="middle"
              className={
                focal
                  ? "fill-brand-ink text-[14px] font-semibold"
                  : "fill-ink text-[14px]"
              }
            >
              <BrandSvgText>{to}</BrandSvgText>
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function ValuesDiagram() {
  return (
    <InterpreterPaths
      id="interpreter-values"
      title="What connects guest values to the host"
      description="ts0 values have no prototypes and guest capabilities enter through named imports. Sval guest objects inherit host prototypes. JS-Interpreter uses pseudo-objects and explicit host conversion."
      rows={[
        { engine: "ts0", from: "Prototype-free data", to: "Named imports" },
        { engine: "Sval", from: "Guest objects", to: "Host prototypes" },
        {
          engine: "JS-Interpreter",
          from: "Pseudo-objects",
          to: "Explicit conversion",
        },
      ]}
    />
  )
}

function LimitsDiagram() {
  return (
    <InterpreterPaths
      id="interpreter-limits"
      title="Who stops guest computation"
      description="ts0 enforces its own execution limits. With Sval the host can terminate a worker. JS-Interpreter lets the host count steps."
      rows={[
        { engine: "ts0", from: "Run a guest call", to: "Engine limits" },
        { engine: "Sval", from: "Run in a worker", to: "Host deadline" },
        {
          engine: "JS-Interpreter",
          from: "Execute by step",
          to: "Host step cap",
        },
      ]}
    />
  )
}

export { LimitsDiagram, ValuesDiagram }
