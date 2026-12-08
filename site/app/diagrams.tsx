import { BrandSvgText, BrandText, Logo } from "./brand"
import {
  formatBundleSize,
  packageTreemap,
  type BundleSize,
} from "./package-treemap"
import type { ReactNode } from "react"

type PlateProps = {
  x: number
  y: number
  width: number
  depth: number
  height: number
  id?: string
  tone?: "accent" | "runtime"
  children?: ReactNode
}

function Plate({
  x,
  y,
  width: w,
  depth: d,
  height: h,
  id,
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
      id={id}
      strokeLinejoin="round"
      strokeWidth="1.25"
      className={`${tone ? "stroke-accent" : "stroke-ink"}${id ? " data-highlighted:package-tile-highlight" : ""}`}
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

function PackagePlan({ packages }: { packages: readonly BundleSize[] }) {
  const { width, depth, tiles } = packageTreemap(packages)
  const rim = 4
  const slab = 6
  const padding = 12
  const top = Math.min(-rim, ...tiles.map((t) => (t.x + t.y) / 2 - t.height))
  const frame = [
    -depth - 2 * rim - padding,
    top - padding,
    width + depth + 4 * rim + 2 * padding,
    (width + depth) / 2 + rim + slab - top + 2 * padding,
  ]
  return (
    <svg
      viewBox={frame.join(" ")}
      role="img"
      aria-labelledby="package-plan-title package-plan-desc"
      className="block h-auto w-full"
    >
      <title id="package-plan-title">ts0 package bundle sizes</title>
      <desc id="package-plan-desc">
        Each block shows its package name and incremental gzip-9 size in kB. Its
        volume is proportional to that size.
      </desc>
      <Plate
        x={0}
        y={slab - rim}
        width={width + 2 * rim}
        depth={depth + 2 * rim}
        height={slab}
      />
      {tiles.map(({ name, gzBytes, x, y, width, depth, height }) => {
        const inset = Math.min(3, width / 10, depth / 10)
        const size = formatBundleSize(gzBytes)
        const nameFontSize = Math.min(
          20,
          width / (name.length * 0.7 + 0.6),
          (depth - 2 * inset) * 0.45
        )
        const sizeFontSize = Math.min(
          nameFontSize * 0.55,
          (width - 4 * inset) / (size.length * 0.7)
        )
        return (
          <Plate
            key={name}
            id={`package-tile-${name}`}
            x={x - y}
            y={(x + y) / 2}
            width={width}
            depth={depth}
            height={height}
            tone={name === "core" ? "accent" : undefined}
          >
            <title>{`@ts0/${name} · ${size}`}</title>
            <rect
              x={inset}
              y={inset}
              width={width - inset * 2}
              height={depth - inset * 2}
              fill="none"
              strokeWidth="0.8"
            />
            <g
              textAnchor="middle"
              dominantBaseline="central"
              fill="currentColor"
              stroke="none"
              className="font-mono"
            >
              <text
                x={width / 2}
                y={depth / 2 - sizeFontSize * 0.72}
                fontSize={nameFontSize}
                className="font-bold"
              >
                {name}
              </text>
              <text
                x={width / 2}
                y={depth / 2 + nameFontSize * 0.62}
                fontSize={sizeFontSize}
              >
                {size}
              </text>
            </g>
          </Plate>
        )
      })}
    </svg>
  )
}

type PlanBox = {
  id: string
  x0: number
  y0: number
  x1: number
  y1: number
  z: number
  h: number
  tone?: "accent" | "wall" | "gate"
  face?: ReactNode | ((dotsId: string) => ReactNode)
}

function sortBoxes(boxes: readonly PlanBox[]) {
  const n = boxes.length
  const deps: number[][] = Array.from({ length: n }, () => [])
  const indeg = Array<number>(n).fill(0)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) {
        continue
      }
      const a = boxes[i]
      const b = boxes[j]
      const behindX = a.x1 <= b.x0
      const behindY = a.y1 <= b.y0
      const frontX = b.x1 <= a.x0
      const frontY = b.y1 <= a.y0
      if ((behindX && !frontY) || (behindY && !frontX)) {
        deps[i].push(j)
        indeg[j] += 1
      }
    }
  }
  const ready: number[] = []
  for (let i = 0; i < n; i++) {
    if (indeg[i] === 0) {
      ready.push(i)
    }
  }
  const ordered: PlanBox[] = []
  while (ready.length > 0) {
    ready.sort(
      (i, j) =>
        boxes[i].x0 + boxes[i].y0 - (boxes[j].x0 + boxes[j].y0) ||
        boxes[i].z - boxes[j].z
    )
    const idx = ready.shift()!
    ordered.push(boxes[idx])
    for (const next of deps[idx]) {
      indeg[next] -= 1
      if (indeg[next] === 0) {
        ready.push(next)
      }
    }
  }
  return ordered.length === n ? ordered : [...boxes]
}

const slabW = 236
const slabD = 200
const slabH = 8
const wallH = 20

const planBoxes: readonly PlanBox[] = sortBoxes([
  // Four enclosing walls around the guest room (x: 12..120, y: 12..172)
  {
    id: "wall-top",
    x0: 12,
    y0: 12,
    x1: 120,
    y1: 19,
    z: slabH,
    h: wallH,
    tone: "wall",
  },
  {
    id: "wall-left",
    x0: 12,
    y0: 19,
    x1: 19,
    y1: 165,
    z: slabH,
    h: wallH,
    tone: "wall",
  },
  {
    id: "wall-mid-top",
    x0: 113,
    y0: 19,
    x1: 120,
    y1: 72,
    z: slabH,
    h: wallH,
    tone: "wall",
  },
  {
    id: "gate-top",
    x0: 112,
    y0: 72,
    x1: 121,
    y1: 77,
    z: slabH,
    h: 22,
    tone: "accent",
  },
  {
    id: "gate-door",
    x0: 115,
    y0: 77,
    x1: 118,
    y1: 111,
    z: slabH,
    h: 19,
    tone: "gate",
  },
  {
    id: "gate-bot",
    x0: 112,
    y0: 111,
    x1: 121,
    y1: 116,
    z: slabH,
    h: 22,
    tone: "accent",
  },
  {
    id: "wall-mid-bot",
    x0: 113,
    y0: 116,
    x1: 120,
    y1: 165,
    z: slabH,
    h: wallH,
    tone: "wall",
  },
  {
    id: "wall-bot",
    x0: 12,
    y0: 165,
    x1: 120,
    y1: 172,
    z: slabH,
    h: wallH,
    tone: "wall",
  },
  // Bounded VM standing inside the walled guest enclosure (h=13 < wallH=20)
  {
    id: "guest-vm",
    x0: 34,
    y0: 50,
    x1: 88,
    y1: 138,
    z: slabH,
    h: 13,
    face: (
      <g fill="none">
        <rect x="5" y="5" width="44" height="78" rx="1" />
        <path d="M12 18h30M12 27h20M12 36h25" />
        <rect x="12" y="48" width="30" height="5" rx="1" />
        <rect
          x="13"
          y="49"
          width="20"
          height="3"
          fill="currentColor"
          fillOpacity=".42"
          stroke="none"
        />
        <rect x="12" y="58" width="30" height="5" rx="1" />
        <rect
          x="13"
          y="59"
          width="15"
          height="3"
          fill="currentColor"
          fillOpacity=".42"
          stroke="none"
        />
        <rect x="12" y="68" width="30" height="5" rx="1" />
        <rect
          x="13"
          y="69"
          width="10"
          height="3"
          fill="currentColor"
          fillOpacity=".42"
          stroke="none"
        />
      </g>
    ),
  },
  // Host-side blocks outside the containment wall
  {
    id: "host-secrets",
    x0: 162,
    y0: 14,
    x1: 222,
    y1: 56,
    z: slabH,
    h: 24,
    face: (dotsId) => (
      <g fill="none">
        <rect
          x="5"
          y="5"
          width="50"
          height="32"
          rx="1"
          fill={`url(#${dotsId})`}
        />
        <path d="M13 17h26M13 25h16" />
      </g>
    ),
  },
  {
    id: "host-grants",
    x0: 166,
    y0: 74,
    x1: 222,
    y1: 114,
    z: slabH,
    h: 15,
    face: (
      <g fill="none">
        <rect x="5" y="5" width="46" height="30" rx="1" />
        <path d="M13 16h26M13 24h18" />
      </g>
    ),
  },
  {
    id: "host-dom",
    x0: 160,
    y0: 132,
    x1: 220,
    y1: 172,
    z: slabH,
    h: 20,
    face: (
      <g fill="none">
        <rect x="5" y="5" width="50" height="30" rx="1" />
        <path d="M5 14h50M22 14v21" />
      </g>
    ),
  },
])

function PlanPrism({
  box,
  ox,
  oy,
  dotsId,
}: {
  box: PlanBox
  ox: number
  oy: number
  dotsId: string
}) {
  const { x0, y0, x1, y1, z, h, tone, face } = box
  const w = x1 - x0
  const d = y1 - y0
  const px = ox + x0 - y0
  const py = oy + (x0 + y0) / 2 - z
  const corner = (a: number, b: number, dz = 0) =>
    `${px + a - b},${py + (a + b) / 2 - dz}`
  const a = corner(0, 0, h)
  const b = corner(w, 0, h)
  const c = corner(w, d, h)
  const e = corner(0, d, h)
  const [left, right, top] =
    tone === "accent"
      ? ["fill-brand-shade", "fill-brand-edge", "fill-brand"]
      : tone === "gate"
        ? ["fill-brand-ink/75", "fill-brand-ink/88", "fill-brand-ink/95"]
        : tone === "wall"
          ? ["fill-shade", "fill-edge", "fill-paper"]
          : ["fill-shade", "fill-edge", "fill-face"]
  return (
    <g
      strokeLinejoin="round"
      strokeWidth={tone === "wall" ? "1.15" : "1.2"}
      className={
        tone === "accent" || tone === "gate" ? "stroke-accent" : "stroke-ink"
      }
    >
      <polygon
        points={[e, c, corner(w, d), corner(0, d)].join(" ")}
        className={left}
      />
      <polygon
        points={[b, c, corner(w, d), corner(w, 0)].join(" ")}
        className={right}
      />
      <polygon points={[a, b, c, e].join(" ")} className={top} />
      {face && (
        <g
          transform={`matrix(1 .5 -1 .5 ${px} ${py - h})`}
          strokeWidth="1.15"
          className={
            tone === "accent"
              ? "stroke-brand-ink text-brand-ink"
              : "stroke-ink text-ink"
          }
        >
          {typeof face === "function" ? face(dotsId) : face}
        </g>
      )}
    </g>
  )
}

type PlanCallout = {
  title: string
  detail: string
  anchor: readonly [number, number, number]
  elbow: readonly [number, number]
  endX: number
  align: "left" | "right"
  focal?: boolean
}

const planCallouts = {
  guest: {
    title: "ts0 guest",
    detail: "Bounded VM · fuel, memory, stack",
    anchor: [52, 74, slabH + 13],
    elbow: [208, 54],
    endX: 186,
    align: "right",
    focal: true,
  },
  gate: {
    title: "Boundary",
    detail: "Single gate · frozen data",
    anchor: [116.5, 92, slabH + 19],
    elbow: [392, 54],
    endX: 416,
    align: "left",
    focal: true,
  },
  upper: {
    title: "Secrets",
    detail: "Blocked by wall",
    anchor: [204, 34, slabH + 24],
    elbow: [498, 128],
    endX: 520,
    align: "left",
  },
  host: {
    title: "Grants",
    detail: "Named host imports",
    anchor: [212, 94, slabH + 15],
    elbow: [478, 266],
    endX: 500,
    align: "left",
  },
  lower: {
    title: "DOM & Net",
    detail: "Blocked by wall",
    anchor: [198, 154, slabH + 20],
    elbow: [412, 344],
    endX: 434,
    align: "left",
  },
} satisfies Record<string, PlanCallout>

const uiSdkCallouts: readonly PlanCallout[] = [
  {
    ...planCallouts.guest,
    detail: "definePrimitive + View · VM",
  },
  {
    ...planCallouts.gate,
    title: "@ts0/ui-sdk gate",
    detail: "Tags, ARIA, --* CSS · staged",
  },
  { ...planCallouts.upper, title: "Raw DOM & Globals" },
  {
    ...planCallouts.host,
    title: "Host UI SDK",
    detail: "360 parts · behaviors · agent",
  },
  { ...planCallouts.lower, title: "Active tags & CSS" },
]

function BoundaryPlan({
  id,
  title,
  description,
  callouts,
}: {
  id: string
  title: string
  description: string
  callouts: readonly PlanCallout[]
}) {
  const ox = 286
  const oy = 96
  const isoXY = (x: number, y: number, z = slabH) =>
    [ox + x - y, oy + (x + y) / 2 - z] as const

  return (
    <svg
      viewBox="-8 16 668 368"
      role="img"
      aria-labelledby={`${id}-title ${id}-desc`}
      className="block h-auto w-full"
    >
      <title id={`${id}-title`}>{title}</title>
      <desc id={`${id}-desc`}>{description}</desc>
      <defs>
        <pattern
          id={`${id}-dots`}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="2" cy="2" r=".7" fill="currentColor" stroke="none" />
        </pattern>
      </defs>

      <Plate x={ox} y={oy} width={slabW} depth={slabD} height={slabH}>
        <rect
          x="19"
          y="19"
          width="94"
          height="146"
          className="fill-brand/35 stroke-none"
        />
        <rect
          x="109"
          y="77"
          width="14"
          height="34"
          className="fill-brand stroke-accent"
          strokeWidth="1"
        />
        <path
          d="M138 65h90M138 123h90"
          fill="none"
          className="stroke-muted/45"
          strokeDasharray="3 4"
          strokeWidth="1"
        />
        <path
          d="M88 94h74"
          fill="none"
          className="stroke-accent"
          strokeWidth="1.8"
          strokeDasharray="4 3"
        />
        <path
          d="m155 89.5 6 4.5-6 4.5"
          fill="none"
          className="stroke-accent"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <g
          fill="none"
          className="stroke-muted"
          strokeWidth="1.25"
          strokeLinecap="round"
        >
          <path d="M88 72h12V46h9" strokeDasharray="3 3" />
          <path d="M109 41v10" strokeWidth="1.8" />
          <path d="M88 122h12v18h9" strokeDasharray="3 3" />
          <path d="M109 135v10" strokeWidth="1.8" />
        </g>
        <text
          x="14"
          y="191"
          stroke="none"
          className="fill-muted font-mono text-[8.5px] tracking-[.16em] uppercase"
        >
          HOST PROCESS
        </text>
      </Plate>

      {planBoxes.map((box) => (
        <PlanPrism
          key={box.id}
          box={box}
          ox={ox}
          oy={oy}
          dotsId={`${id}-dots`}
        />
      ))}

      {callouts.map(({ title, detail, anchor, elbow, endX, align, focal }) => {
        const [ax, ay] = isoXY(anchor[0], anchor[1], anchor[2])
        const [ex, ey] = elbow
        const textX = align === "left" ? endX + 8 : endX - 8
        const textAnchor = align === "left" ? "start" : "end"
        return (
          <g key={title}>
            <path
              d={`M${ax} ${ay}L${ex} ${ey}H${endX}`}
              fill="none"
              strokeWidth="1"
              className={focal ? "stroke-accent" : "stroke-muted/75"}
            />
            <circle
              cx={ax}
              cy={ay}
              r="2.4"
              strokeWidth="1.2"
              className={`fill-paper ${focal ? "stroke-accent" : "stroke-ink"}`}
            />
            <text
              x={textX}
              y={ey - 2}
              textAnchor={textAnchor}
              paintOrder="stroke"
              strokeWidth="4"
              strokeLinejoin="round"
              className="fill-ink stroke-paper text-[12px] font-semibold"
            >
              <BrandSvgText>{title}</BrandSvgText>
            </text>
            <text
              x={textX}
              y={ey + 12}
              textAnchor={textAnchor}
              paintOrder="stroke"
              strokeWidth="4"
              strokeLinejoin="round"
              className={`stroke-paper text-[10.5px] ${focal ? "fill-accent" : "fill-muted"}`}
            >
              {detail}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function SafetyDiagram() {
  return (
    <BoundaryPlan
      id="safety-diagram"
      title="ts0 in-process containment plan"
      description="Inside one host process, the ts0 guest VM stands inside four solid walls. Secrets, DOM, and network remain walled off on the host floor. Only one narrow boundary gate allows frozen data and named host grants to cross."
      callouts={Object.values(planCallouts)}
    />
  )
}

function UiSdkBoundaryDiagram() {
  return (
    <BoundaryPlan
      id="ui-sdk-boundary-diagram"
      title="UI SDK boundary plan"
      description="The guest VM compiles primitives and views inside the chamber. The gate validates outputs before the host UI SDK handles focus, behavior commands, and catalog rendering."
      callouts={uiSdkCallouts}
    />
  )
}

export { ExplodedDiagram, PackagePlan, SafetyDiagram, UiSdkBoundaryDiagram }
