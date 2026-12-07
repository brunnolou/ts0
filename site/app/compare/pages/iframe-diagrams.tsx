import { BrandSvgText } from "../../brand"

function Node({
  x,
  y,
  label,
  detail = [],
  focal = false,
  boundary = false,
}: {
  x: number
  y: number
  label: string
  detail?: readonly string[]
  focal?: boolean
  boundary?: boolean
}) {
  return (
    <g>
      <rect
        x={x}
        y={y}
        width="136"
        height="40"
        rx="3"
        strokeDasharray={boundary ? "4 3" : undefined}
        className={
          focal ? "fill-brand stroke-brand" : "fill-paper stroke-muted"
        }
      />
      <text
        x={x + 68}
        y={y + (detail.length === 0 ? 24 : 16 - (detail.length - 1) * 2)}
        textAnchor="middle"
        className={
          focal
            ? "fill-brand-ink text-[12px] font-semibold"
            : "fill-ink text-[12px] font-medium"
        }
      >
        <BrandSvgText>{label}</BrandSvgText>
      </text>
      {detail.map((line, index) => (
        <text
          key={line}
          x={x + 68}
          y={y + (detail.length === 1 ? 31 : 25 + index * 11)}
          textAnchor="middle"
          className="fill-muted text-[11px]"
        >
          <BrandSvgText>{line}</BrandSvgText>
        </text>
      ))}
    </g>
  )
}

function IframeArchitecture() {
  return (
    <svg
      role="img"
      aria-labelledby="iframe-paths-title iframe-paths-desc"
      viewBox="0 0 300 210"
      className="w-full max-w-115"
    >
      <title id="iframe-paths-title">ts0 and iframe render paths</title>
      <desc id="iframe-paths-desc">
        Ts0View renders the host’s existing React components. The iframe has its
        own React root and exchanges data, theme, focus, events and height with
        the host over postMessage.
      </desc>
      <g textAnchor="middle" className="fill-muted text-[11px] font-medium">
        <text x="74" y="13">
          <BrandSvgText />
        </text>
        <text x="226" y="13">
          iframe
        </text>
      </g>
      <path
        d="M74 64v28m-3 -4 3 4 3 -4 M74 132v28m-3 -4 3 4 3 -4"
        fill="none"
        className="stroke-muted"
      />
      <path
        d="M218 64v28m-3 -4 3 4 3 -4 M234 92V64m-3 4 3 -4 3 4 M218 132v28m-3 -4 3 4 3 -4 M234 160v-28m-3 4 3 -4 3 4"
        fill="none"
        className="stroke-muted"
      />
      <Node x={6} y={24} label="Host React" />
      <Node x={6} y={92} label="Ts0View" focal />
      <Node x={6} y={160} label="App components" />
      <Node x={158} y={24} label="Host React" />
      <Node
        x={158}
        y={92}
        label="postMessage"
        detail={["Data, events, height", "Theme and focus"]}
      />
      <Node
        x={158}
        y={160}
        label="Sandboxed frame"
        detail={["Own React and CSS"]}
        boundary
      />
    </svg>
  )
}

function ApproveSequence() {
  return (
    <svg
      role="img"
      aria-labelledby="iframe-approve-title iframe-approve-desc"
      viewBox="0 0 300 210"
      className="w-full max-w-115"
    >
      <title id="iframe-approve-title">How a click reaches the app</title>
      <desc id="iframe-approve-desc">
        The ts0 widget calls the host handler with a validated command. The
        iframe sends a message and the host checks its payload.
      </desc>
      <g className="fill-muted text-[11px] font-medium">
        <text x="6" y="13">
          <BrandSvgText />
        </text>
        <text x="6" y="117">
          iframe
        </text>
      </g>
      <g fill="none" strokeDasharray="3 3" className="stroke-muted">
        <path d="M74 64v37M226 64v37M74 168v37M226 168v37" />
        <path d="M74 195h152" />
      </g>
      <path d="m222 192 4 3-4 3" fill="none" className="stroke-muted" />
      <path
        d="M74 91h152m-4 -3 4 3-4 3"
        fill="none"
        className="stroke-accent"
      />
      <g textAnchor="middle" className="fill-ink text-[11px]">
        <text x="150" y="80">
          onCommand
        </text>
        <text x="150" y="184">
          postMessage
        </text>
      </g>
      <Node x={6} y={24} label="Widget button" />
      <Node x={158} y={24} label="Host handler" />
      <Node x={6} y={128} label="Frame button" />
      <Node x={158} y={128} label="Host handler" />
    </svg>
  )
}

export { ApproveSequence, IframeArchitecture }
