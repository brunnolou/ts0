import { BrandSvgText } from "../../brand"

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
        x="40"
        y={y}
        width="240"
        height="32"
        rx="4"
        className={
          focal ? "fill-brand stroke-brand" : "fill-paper stroke-muted"
        }
      />
      <text
        x="160"
        y={y + 21}
        textAnchor="middle"
        className={
          focal
            ? "fill-brand-ink text-[14px] font-semibold"
            : "fill-ink text-[14px] font-medium"
        }
      >
        <BrandSvgText>{label}</BrandSvgText>
      </text>
    </g>
  )
}

function Arrow({ x, from, to }: { x: number; from: number; to: number }) {
  const direction = Math.sign(to - from)
  return (
    <path
      d={`M${x} ${from}V${to}m-4 ${-4 * direction} 4 ${4 * direction} 4 ${-4 * direction}`}
      fill="none"
      className="stroke-muted"
    />
  )
}

function QuickJsDiagram() {
  return (
    <svg
      role="img"
      aria-labelledby="quickjs-flow-title quickjs-flow-desc"
      viewBox="0 0 320 232"
      className="w-full max-w-115"
    >
      <title id="quickjs-flow-title">QuickJS WebAssembly boundary</title>
      <desc id="quickjs-flow-desc">
        Host JavaScript marshals input into the QuickJS heap and decodes its
        result. The browser CSP must allow compiling the WebAssembly module.
      </desc>
      <rect
        x="16"
        y="112"
        width="288"
        height="92"
        rx="4"
        className="fill-shade stroke-muted"
      />
      <Arrow x={56} from={48} to={156} />
      <Arrow x={264} from={156} to={48} />
      <Stage y={16} label="Host JavaScript" />
      <text x="68" y="82" className="fill-muted text-[12px]">
        JSON or handles
      </text>
      <text x="252" y="82" textAnchor="end" className="fill-muted text-[12px]">
        Decoded result
      </text>
      <text
        x="160"
        y="138"
        textAnchor="middle"
        className="fill-ink text-[13px]"
      >
        WebAssembly linear memory
      </text>
      <Stage y={156} label="QuickJS heap" focal />
      <text
        x="160"
        y="224"
        textAnchor="middle"
        className="fill-muted text-[12px]"
      >
        WASM compile · {"\u0027wasm-unsafe-eval\u0027"}
      </text>
    </svg>
  )
}

function Ts0Diagram() {
  return (
    <svg
      role="img"
      aria-labelledby="quickjs-ts0-title quickjs-ts0-desc"
      viewBox="0 0 320 232"
      className="w-full max-w-115"
    >
      <title id="quickjs-ts0-title">ts0 in the host JavaScript heap</title>
      <desc id="quickjs-ts0-desc">
        Host values pass through ts0 validation before the guest evaluates them.
        The guest can call only the host capabilities it receives as imports.
      </desc>
      <rect
        x="16"
        y="8"
        width="288"
        height="216"
        rx="4"
        className="fill-shade stroke-muted"
      />
      <text x="160" y="32" textAnchor="middle" className="fill-ink text-[13px]">
        Host JavaScript heap
      </text>
      <Arrow x={56} from={80} to={128} />
      <Arrow x={264} from={128} to={80} />
      <Arrow x={160} from={160} to={184} />
      <Stage y={48} label="Host values" />
      <text x="68" y="108" className="fill-muted text-[12px]">
        Checked input
      </text>
      <text x="252" y="108" textAnchor="end" className="fill-muted text-[12px]">
        Checked result
      </text>
      <Stage y={128} label="Compiled ts0 program" focal />
      <text
        x="160"
        y="204"
        textAnchor="middle"
        className="fill-ink text-[13px]"
      >
        Calls to allowed host imports
      </text>
    </svg>
  )
}

export { QuickJsDiagram, Ts0Diagram }
