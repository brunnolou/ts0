import { BrandSvgText } from "./brand"

const parts = [
  { title: "Host app", x: 76, y: 139, host: true },
  { title: "Compiler", x: 240, y: 48 },
  { title: "Boundary", x: 240, y: 139 },
  { title: "VM", x: 404, y: 139 },
  { title: "Journal", x: 76, y: 230, host: true },
  { title: "Runner", x: 240, y: 230 },
]

const connections = [
  "M76 139V48H240",
  "M76 139H404",
  "M76 230H404V139",
  "M240 230V139",
]

type RuntimeRoute = {
  path: string
  back?: string
  visible: string
}

function RuntimeDrawing({ routes }: { routes: RuntimeRoute[] }) {
  return (
    <figure className="flex min-w-0 items-center justify-center border-b border-rule bg-[radial-gradient(var(--rule)_0.7px,transparent_0.85px)] bg-size-[14px_14px] p-2 sm:p-5 lg:border-r lg:border-b-0">
      <svg
        viewBox="0 0 480 288"
        role="img"
        aria-labelledby="runtime-graph-title runtime-graph-description"
        className="block w-full max-w-[42rem]"
      >
        <title id="runtime-graph-title">Components of a runtime call</title>
        <desc id="runtime-graph-description">
          The host supplies source and arguments. The compiler builds a program.
          The boundary checks values moving between the host and the VM. The
          runner handles effects and can replay replies saved in a host journal.
          The selected stage highlights the route through these components.
        </desc>
        <g fill="none" strokeWidth="1.25" className="stroke-muted/55">
          {connections.map((path) => (
            <path key={path} d={path} strokeDasharray="2 4" />
          ))}
        </g>
        {routes.map(({ path, back, visible }) => (
          <g key={path} className={`hidden ${visible}`} fill="none">
            <path d={path} className="stroke-accent/65" strokeWidth="1.5" />
            <path
              d={path}
              pathLength="1"
              data-runtime-packet=""
              strokeDasharray=".11 2"
              strokeDashoffset=".11"
              strokeWidth="3"
              strokeLinecap="round"
              className="stroke-accent group-data-[flow-ready]/runtime:motion-safe:animate-runtime-packet"
            />
            {back && (
              <path
                d={back}
                pathLength="1"
                data-runtime-packet=""
                strokeDasharray=".11 2"
                strokeDashoffset=".11"
                strokeWidth="3"
                strokeLinecap="round"
                className="stroke-accent [--packet-delay:850ms] group-data-[flow-ready]/runtime:motion-safe:animate-runtime-packet"
              />
            )}
          </g>
        ))}
        {parts.map(({ title, x, y, host }) => (
          <g key={title} transform={`translate(${x} ${y})`}>
            <g strokeWidth="1.2" strokeLinejoin="round">
              <path
                d="M-50 0 0 25 50 0v5L0 30-50 5Z"
                className={
                  host
                    ? "fill-shade stroke-muted"
                    : "fill-brand-edge/35 stroke-accent"
                }
              />
              <path
                d="M-50 0 0-25 50 0 0 25Z"
                className={
                  host
                    ? "fill-face stroke-muted"
                    : "fill-brand/45 stroke-accent"
                }
              />
            </g>
            <text
              textAnchor="middle"
              y="48"
              paintOrder="stroke"
              strokeWidth="5"
              className={`stroke-paper text-[21px] font-medium sm:text-[16px] ${host ? "fill-ink" : "fill-accent"}`}
            >
              <BrandSvgText>{title}</BrandSvgText>
            </text>
          </g>
        ))}
      </svg>
    </figure>
  )
}

export { RuntimeDrawing }
export type { RuntimeRoute }
