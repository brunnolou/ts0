import { createElement } from "react"
import type { ComponentProps, ElementType, ReactNode } from "react"
import type { CatalogRegistry } from "@ts0/react"
import { Button } from "@ui-sdk/react/button"
import type { HostCatalog } from "./catalog"
import { BarChart, LineChart, ScatterChart } from "./charts"
import { DataTable } from "./data-table"
import { prefixedClasses } from "./guest-css"
import { intrinsicTags } from "./intrinsic-tags"
import { Scrolly, Step } from "./scrolly"

function withGuestClasses(component: ElementType) {
  return ({ className, ...props }: { className?: string }) =>
    createElement(component, {
      ...props,
      className: prefixedClasses(className),
    })
}

function intrinsic(tag: (typeof intrinsicTags)[number]) {
  return ({
    children,
    className,
    ...props
  }: {
    children?: ReactNode
    className?: string
  }) =>
    createElement(
      tag,
      { className: prefixedClasses(className), ...props },
      children
    )
}

const hostComponents = {
  ...(Object.fromEntries(
    intrinsicTags.map((tag) => [tag, intrinsic(tag)])
  ) as Record<(typeof intrinsicTags)[number], ReturnType<typeof intrinsic>>),
  BarChart,
  LineChart,
  ScatterChart,
  DataTable,
  Scrolly,
  Step,
  Pending: () => <div className="story-pending" aria-hidden="true" />,
} satisfies CatalogRegistry<HostCatalog>

function StoryButton({ className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      {...props}
      className={className ? `story-button ${className}` : "story-button"}
    />
  )
}

export { hostComponents, StoryButton, withGuestClasses }
