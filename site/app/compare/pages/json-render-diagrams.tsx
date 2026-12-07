import { BrandSvgText } from "../../brand"

const left = 9
const box = 150
const middle = left + box / 2

function Stage({
  y,
  label,
  focal = false,
}: {
  y: number
  label: string
  focal?: boolean
}) {
  return (
    <g>
      <rect
        x={left}
        y={y}
        width={box}
        height="31"
        rx="3"
        className={
          focal ? "fill-brand stroke-brand" : "fill-paper stroke-muted"
        }
      />
      <text
        x={middle}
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

function Down({ y }: { y: number }) {
  return (
    <path
      d={`M${middle} ${y}v17m-3 -4 3 4 3 -4`}
      fill="none"
      className="stroke-muted"
    />
  )
}

function JsonDiagram() {
  return (
    <svg
      role="img"
      aria-labelledby="json-flow-title json-flow-desc"
      viewBox="0 0 310 198"
      className="w-full max-w-115"
    >
      <title id="json-flow-title">JSON catalog render path</title>
      <desc id="json-flow-desc">
        The model emits a JSON spec. The renderer resolves it against registered
        host functions and renders host React components.
      </desc>
      <Stage y={8} label="Model" />
      <Down y={39} />
      <Stage y={57} label="JSON spec" />
      <Down y={88} />
      <Stage y={106} label="Catalog renderer" focal />
      <Down y={137} />
      <Stage y={155} label="Host React components" />
      <rect
        x="182"
        y="106"
        width="119"
        height="31"
        rx="3"
        className="fill-paper stroke-muted"
      />
      <text
        x="241.5"
        y="126"
        textAnchor="middle"
        className="fill-ink text-[11px]"
      >
        Host functions
      </text>
      <path
        d="M182 121.5h-22m4 -3 -4 3 4 3"
        fill="none"
        className="stroke-muted"
      />
    </svg>
  )
}

function Ts0Diagram() {
  return (
    <svg
      role="img"
      aria-labelledby="ts0-flow-title ts0-flow-desc"
      viewBox="0 0 310 198"
      className="w-full max-w-115"
    >
      <title id="ts0-flow-title">ts0 TSX render path</title>
      <desc id="ts0-flow-desc">
        The model emits TSX source with widget logic. ts0 compiles, evaluates
        and validates the tree against the catalog before rendering the host
        React components.
      </desc>
      <Stage y={8} label="Model" />
      <Down y={39} />
      <Stage y={57} label="TSX source" />
      <Down y={88} />
      <Stage y={106} label="Compile + validate" focal />
      <Down y={137} />
      <Stage y={155} label="Host React components" />
      <text x="180" y="77" className="fill-muted text-[11px]">
        View and logic
      </text>
    </svg>
  )
}

export { JsonDiagram, Ts0Diagram }
