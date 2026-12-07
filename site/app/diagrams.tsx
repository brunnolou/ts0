import { BrandSvgText, BrandText, Logo } from "./brand"
import type { ReactNode } from "react"

type PlateProps = {
  x: number
  y: number
  width: number
  depth: number
  height: number
  tone?: "accent" | "runtime"
  children?: ReactNode
}

function Plate({
  x,
  y,
  width: w,
  depth: d,
  height: h,
  tone,
  children,
}: PlateProps) {
  const corner = (a: number, b: number, z = 0) =>
    `${x + a - b},${y + (a + b) / 2 - z}`
  const a = corner(0, 0, h),
    b = corner(w, 0, h),
    c = corner(w, d, h),
    e = corner(0, d, h)
  const [left, right, face] =
    tone === "runtime"
      ? ["fill-brand-shade/55", "fill-brand-edge/55", "fill-brand/55"]
      : tone === "accent"
        ? ["fill-brand-shade", "fill-brand-edge", "fill-brand"]
        : ["fill-shade", "fill-edge", "fill-face"]
  return (
    <g
      strokeLinejoin="round"
      strokeWidth="1.25"
      className={tone ? "stroke-accent" : "stroke-ink"}
    >
      <polygon
        points={[e, c, corner(w, d), corner(0, d)].join(" ")}
        className={left}
      />
      <polygon
        points={[b, c, corner(w, d), corner(w, 0)].join(" ")}
        className={right}
      />
      <polygon points={[a, b, c, e].join(" ")} className={face} />
      <g
        transform={`matrix(1 .5 -1 .5 ${x} ${y - h})`}
        strokeWidth="1.25"
        className={
          tone ? "stroke-brand-ink text-brand-ink" : "stroke-ink text-ink"
        }
      >
        {children}
      </g>
    </g>
  )
}

const runtimeLogo = (
  <Logo
    x={29}
    y={23}
    size={98}
    className="[--logo-surface:color-mix(in_oklab,var(--brand)_15%,transparent)] [--logo-border:currentColor] [--logo-lettering:currentColor]"
  />
)

const layers = [
  {
    title: "Host services",
    detail: "Rules and workflows",
    delay: "[--step:480ms]",
    row: "[--layer-row:83]",
    face: (
      <g fill="none">
        <rect x="15" y="15" width="122" height="106" rx="2" />
        <path d="M15 31h122" />
        <path d="m28 49 6 5-6 5m10-1h12M28 72h60m5 0h19M28 82h25m5 0h39M28 92h50" />
        <rect x="103" y="43" width="24" height="20" fill="url(#plate-dots)" />
      </g>
    ),
  },
  {
    title: "Server & Edge (optional)",
    detail: "Same ts0 interpreter",
    delay: "[--step:320ms]",
    row: "[--layer-row:67]",
    gapBelow: 80,
    face: runtimeLogo,
    runtime: true,
  },
  {
    title: "React component catalog",
    detail: "Views and interactions",
    delay: "[--step:160ms]",
    row: "[--layer-row:33]",
    gapBelow: 170,
    face: (
      <g transform="translate(2 7) scale(.86)" fill="none">
        <rect x="14" y="13" width="148" height="123" rx="3" />
        <path d="M14 30h148M53 30v106M67 42h77M67 49h47M67 122h80" />
        {[42, 50, 58, 66].map((v) => (
          <path key={v} d={`M22 ${v}h20`} />
        ))}
        {[34, 19, 45, 32, 55, 43, 59].map((v, i) => (
          <rect
            key={i}
            x={68 + i * 11}
            y={116 - v}
            width="6"
            height={v}
            fill="currentColor"
            fillOpacity=".42"
            stroke="none"
          />
        ))}
      </g>
    ),
  },
  {
    title: "Your React app + ts0",
    detail: "In the browser",
    delay: "[--step:0ms]",
    row: "[--layer-row:17]",
    gapBelow: 80,
    face: runtimeLogo,
    runtime: true,
  },
]

function ExplodedDiagram() {
  // All plates share a footprint. Paint each set of guides after its lower
  // plate and before its upper plate to preserve the overlap.
  const x = 244,
    w = 156,
    d = 144
  const inset = 7
  const guideCorners = [
    [inset, inset],
    [w - inset, inset],
    [inset, d - inset],
    [w - inset, d - inset],
  ]
  return (
    <div className="grid w-full grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-stretch py-3 sm:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]">
      <svg
        viewBox="72 0 360 500"
        aria-hidden="true"
        className="block h-auto w-full"
      >
        <defs>
          <pattern
            id="plate-dots"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="2" cy="2" r=".7" fill="currentColor" stroke="none" />
          </pattern>
        </defs>
        {layers.map(({ title, runtime, delay, face, row, gapBelow }) => {
          const top = -w / 2
          const height = runtime ? 3 : 8
          return (
            <g
              key={title}
              className={`${delay} ${row} translate-y-[calc(var(--layer-row)*5px)]`}
            >
              {gapBelow && (
                <g
                  className="fill-none stroke-muted diagram-motion:animate-guide-grow"
                  strokeDasharray="1 4"
                  strokeLinecap="round"
                >
                  {guideCorners.map(([a, b]) => {
                    const cx = x + a - b
                    const cy = top + (a + b) / 2
                    return (
                      <line
                        key={`${a}-${b}`}
                        x1={cx}
                        x2={cx}
                        y1={cy + gapBelow}
                        y2={cy + height}
                      />
                    )
                  })}
                </g>
              )}
              <g className="diagram-motion:animate-plate-rise">
                <Plate
                  x={x}
                  y={top + height}
                  width={w}
                  depth={d}
                  height={height}
                  tone={runtime ? "runtime" : undefined}
                >
                  {face}
                </Plate>
                <path
                  d={`M${x + w} 0H432`}
                  pathLength="1"
                  strokeDasharray="1"
                  className={`diagram-motion:animate-leader-draw ${runtime ? "stroke-accent" : "stroke-muted"}`}
                />
              </g>
            </g>
          )
        })}
      </svg>
      <div className="relative">
        <ol
          aria-label="Runtime layers from top to bottom"
          className="absolute inset-0 m-0 list-none p-0"
        >
          {[...layers].reverse().map(({ title, detail, delay, row }, index) => (
            <li
              key={title}
              className={`absolute inset-x-0 top-[calc(var(--layer-row)*1%)] -translate-y-1/2 pr-1 pl-2 sm:pl-3 ${delay} ${row} diagram-motion:animate-layer-label`}
            >
              <strong
                className={`block w-fit bg-paper text-xs leading-tight sm:text-sm ${index === 0 ? "text-accent" : ""}`}
              >
                <BrandText>{title}</BrandText>
              </strong>
              <span className="mt-0.5 block w-fit bg-paper text-[11px] leading-tight text-muted sm:mt-1">
                <BrandText>{detail}</BrandText>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

const buildings = [
  { name: "core", x: 12, y: 12, w: 104, d: 90, h: 50 },
  { name: "react", x: 135, y: 12, w: 96, d: 90, h: 32 },
  { name: "dom", x: 12, y: 121, w: 104, d: 84, h: 26 },
  { name: "style", x: 135, y: 121, w: 96, d: 84, h: 18 },
]

function PackagePlan() {
  const ox = 250,
    oy = 96
  return (
    <svg
      viewBox="0 0 540 358"
      role="img"
      aria-labelledby="package-plan-title package-plan-desc"
      className="h-auto w-full"
    >
      <title id="package-plan-title">Four ts0 packages</title>
      <desc id="package-plan-desc">
        Core runs guest source, React streams views, DOM scopes patches, and
        Style validates CSS.
      </desc>
      <Plate x={ox} y={oy} width={244} depth={218} height={8}>
        <path
          d="M0 111h244M125 0v218"
          className="stroke-muted"
          fill="none"
          strokeDasharray="3 3"
        />
      </Plate>
      {buildings.map(({ x, y, w, d, h, name }, i) => (
        <Plate
          key={name}
          x={ox + x - y}
          y={oy + (x + y) / 2 - 8}
          width={w}
          depth={d}
          height={h}
          tone={i === 0 ? "accent" : undefined}
        >
          <rect x="4" y="4" width={w - 8} height={d - 8} fill="none" />
          <text
            x={w / 2}
            y={d / 2 + 6}
            textAnchor="middle"
            stroke="none"
            fill="currentColor"
            className="font-mono text-[15px] font-bold"
          >
            <BrandSvgText>{name}</BrandSvgText>
          </text>
          {Array.from({ length: 6 }, (_, j) => (
            <path key={j} d={`M${9 + j * 4} ${d - 14}v5`} />
          ))}
        </Plate>
      ))}
    </svg>
  )
}

export { ExplodedDiagram, PackagePlan }
