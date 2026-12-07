import { memo, useEffect, useState } from "react"
import type { ReactNode } from "react"
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  ScatterChart as RechartsScatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import type { Props, Row } from "./catalog"
import type { MarkProps } from "./story-changes"

type PlotProps = Props<"ScatterChart"> & { bars?: boolean }

const palette = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
]
const zoneColors: Record<string, string> = {
  Harbor: palette[0],
  Canal: palette[1],
  Ridge: palette[2],
}
const axis = {
  tickLine: false,
  axisLine: false,
  tick: { fill: "var(--muted)", fontSize: 11 },
}
const tooltipStyle = {
  background: "var(--paper)",
  border: "1px solid var(--rule)",
  color: "var(--ink)",
}
const margin = { top: 10, right: 12, bottom: 4, left: 0 }

function color(field: string, index: number) {
  return Object.hasOwn(zoneColors, field)
    ? zoneColors[field]
    : palette[index % palette.length]
}

function useAnimate() {
  const [animate, setAnimate] = useState(false)
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setAnimate(!media.matches)
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])
  return animate
}

function ChartKey({ names }: { names: readonly string[] }) {
  return (
    names.length > 1 && (
      <ul className="chart-key" aria-label="Series">
        {names.map((name, i) => (
          <li key={name}>
            <span style={{ backgroundColor: color(name, i) }} />
            {name}
          </li>
        ))}
      </ul>
    )
  )
}

function category(key: string) {
  return (row: Row) => String(row[key] ?? "")
}

function measure(key: string) {
  return (row: Row) => (typeof row[key] === "number" ? row[key] : null)
}

function sameArray<T>(
  previous: readonly T[] | undefined,
  next: readonly T[] | undefined,
  equal: (a: T, b: T) => boolean
) {
  return (
    previous === next ||
    (previous !== undefined &&
      next !== undefined &&
      previous.length === next.length &&
      previous.every((item, index) => equal(item, next[index])))
  )
}

function sameRow(previous: Row, next: Row) {
  const keys = Object.keys(previous)
  return (
    keys.length === Object.keys(next).length &&
    keys.every((key) => Object.is(previous[key], next[key]))
  )
}

function samePlotProps(previous: PlotProps, next: PlotProps) {
  return (
    previous.bars === next.bars &&
    previous.x === next.x &&
    previous.y === next.y &&
    previous.highlight === next.highlight &&
    previous.xLabel === next.xLabel &&
    previous.yLabel === next.yLabel &&
    previous.yMax === next.yMax &&
    previous.pointLabel === next.pointLabel &&
    sameArray(previous.series, next.series, Object.is) &&
    sameArray(previous.rows, next.rows, sameRow)
  )
}

function chart(Plot: (props: PlotProps) => ReactNode) {
  const MemoizedPlot = memo(Plot, samePlotProps)
  return function Chart({
    "data-story-line": line,
    "data-story-column": column,
    "data-story-site": site,
    "data-story-change": change,
    ...props
  }: PlotProps & MarkProps) {
    return (
      <div
        className="chart"
        data-story-line={line}
        data-story-column={column}
        data-story-site={site}
        data-story-change={change}
      >
        <MemoizedPlot {...props} />
      </div>
    )
  }
}

function CartesianPlot({
  rows,
  x,
  y,
  series,
  highlight,
  xLabel,
  yLabel,
  yMax,
  bars,
}: PlotProps) {
  const animate = useAnimate()
  const fields = [...new Set(series?.length ? series : [y])]
  return (
    <>
      <div className="chart-meta">
        <span>{yLabel}</span>
        <ChartKey names={fields} />
      </div>
      <div className="chart-drawing">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={margin}>
            <CartesianGrid
              vertical={false}
              stroke="var(--rule)"
              strokeDasharray="3 4"
            />
            <XAxis {...axis} dataKey={category(x)} minTickGap={19} />
            <YAxis {...axis} width={34} domain={[0, yMax ?? "auto"]} />
            <Tooltip
              contentStyle={tooltipStyle}
              itemStyle={{ color: "var(--ink)" }}
              cursor={{ fill: "var(--chart-hover)", stroke: "var(--muted)" }}
            />
            {fields.map((field, index) =>
              bars ? (
                <Bar
                  key={field}
                  name={fields.length === 1 ? (yLabel ?? field) : field}
                  dataKey={measure(field)}
                  fill={color(field, index)}
                  maxBarSize={56}
                  radius={[3, 3, 0, 0]}
                  shape={(box) => {
                    const key = category(x)(box.payload)
                    const { x: left, y: top, width, height } = box
                    return (
                      <rect
                        x={left}
                        y={top}
                        width={width}
                        height={height}
                        rx={2}
                        fill={
                          fields.length === 1 && Object.hasOwn(zoneColors, key)
                            ? zoneColors[key]
                            : box.fill
                        }
                        opacity={!highlight || key === highlight ? 1 : 0.35}
                      />
                    )
                  }}
                  isAnimationActive={animate}
                  animationDuration={330}
                />
              ) : (
                <Line
                  key={field}
                  name={field}
                  dataKey={measure(field)}
                  stroke={color(field, index)}
                  strokeWidth={2.5}
                  dot={
                    highlight
                      ? (dot) =>
                          category(x)(dot.payload) === highlight &&
                          dot.cx !== undefined &&
                          dot.cy !== undefined ? (
                            <circle
                              key={dot.index}
                              cx={dot.cx}
                              cy={dot.cy}
                              r={4}
                              fill={dot.stroke}
                            />
                          ) : null
                      : false
                  }
                  activeDot={{ r: 5, stroke: "var(--paper)", strokeWidth: 2 }}
                  isAnimationActive={animate}
                  animationDuration={420}
                />
              )
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {xLabel && <p className="axis-label">{xLabel}</p>}
    </>
  )
}

const CartesianChart = chart(CartesianPlot)

function BarChart(props: Props<"BarChart"> & MarkProps) {
  return <CartesianChart {...props} bars />
}

function ScatterPlot({
  rows,
  x,
  y,
  series,
  highlight,
  xLabel,
  yLabel,
  yMax,
  pointLabel,
}: PlotProps) {
  const animate = useAnimate()
  const fields = [...new Set(series?.length ? series : [y])]
  return (
    <>
      <div className="chart-meta">
        <span>{yLabel}</span>
        <ChartKey names={fields} />
      </div>
      <div className="chart-drawing">
        <ResponsiveContainer width="100%" height="100%">
          <RechartsScatter margin={margin}>
            <CartesianGrid
              vertical={false}
              stroke="var(--rule)"
              strokeDasharray="3 4"
            />
            <XAxis
              {...axis}
              type="number"
              dataKey="xValue"
              name={xLabel ?? x}
            />
            <YAxis
              {...axis}
              type="number"
              dataKey="yValue"
              width={34}
              name={yLabel ?? y}
              domain={[0, yMax ?? "auto"]}
            />
            <Tooltip
              cursor={{ stroke: "var(--muted)", strokeDasharray: "4 4" }}
              content={({ active, payload }) => {
                const point = payload?.[0]?.payload
                if (!active || !point) {
                  return null
                }
                return (
                  <div className="chart-tooltip">
                    {point.label && <strong>{point.label}</strong>}
                    {payload.map((entry) => (
                      <p key={String(entry.name)}>
                        {entry.name} · {entry.value}
                      </p>
                    ))}
                  </div>
                )
              }}
            />
            {fields.map((field, index) => (
              <Scatter
                key={field}
                name={field}
                data={rows.flatMap((row) =>
                  typeof row[x] === "number" && typeof row[field] === "number"
                    ? [
                        {
                          xValue: row[x],
                          yValue: row[field],
                          label: pointLabel
                            ? String(row[pointLabel] ?? "")
                            : "",
                        },
                      ]
                    : []
                )}
                fill={color(field, index)}
                shape={(point) => (
                  <circle
                    cx={point.cx}
                    cy={point.cy}
                    r={highlight === String(point.payload.xValue) ? 7 : 4.5}
                    fill={color(field, index)}
                    opacity={0.88}
                  />
                )}
                isAnimationActive={animate}
                animationDuration={360}
              />
            ))}
          </RechartsScatter>
        </ResponsiveContainer>
      </div>
      {xLabel && <p className="axis-label">{xLabel}</p>}
    </>
  )
}

const ScatterChart = chart(ScatterPlot)

export { BarChart, CartesianChart as LineChart, ScatterChart }
