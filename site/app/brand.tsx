import { Fragment } from "react"

function renderBrandText(text: string, Tag: "span" | "tspan") {
  return text.split(/\b(ts0)\b/g).map((part, index) =>
    part === "ts0" ? (
      <Tag className="font-pixel" key={index}>
        {part}
      </Tag>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    )
  )
}

function BrandText({ children = "ts0" }: { children?: string }) {
  return renderBrandText(children, "span")
}

function BrandSvgText({ children = "ts0" }: { children?: string }) {
  return renderBrandText(children, "tspan")
}

function Logo({
  size = 40,
  x,
  y,
  className,
}: {
  size?: number
  x?: number
  y?: number
  className?: string
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 40 40"
      width={size}
      height={size}
      x={x}
      y={y}
      className={className}
    >
      <use href="/favicon.svg#ts0-mark" />
    </svg>
  )
}

export { BrandSvgText, BrandText, Logo }
