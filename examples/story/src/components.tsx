import { createElement } from "react"
import type { ReactNode } from "react"
import type { CatalogRegistry } from "@ts0/react"
import { Button } from "@ui-sdk/react/button"
import { Field, FieldLabel } from "@ui-sdk/react/field"
import {
  Select,
  SelectContent,
  SelectInput,
  SelectItem,
  SelectLabel,
  SelectList,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select"
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control"
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
  SliderValue,
} from "@ui-sdk/react/slider"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import type { catalog, Props } from "./catalog"
import { BarChart, LineChart, ScatterChart } from "./charts"
import { DataTable } from "./data-table"
import { prefixedClasses } from "./guest-css"
import { intrinsicTags } from "./intrinsic-tags"
import { Scrolly, Step } from "./scrolly"
import type { MarkProps } from "./story-changes"

// The catalog admits each prop first, so the registry forwards them all.
function intrinsic(tag: (typeof intrinsicTags)[number]) {
  return ({
    children,
    className,
    ...props
  }: {
    children?: ReactNode
    className?: string
  } & MarkProps &
    Record<string, unknown>) =>
    createElement(
      tag,
      { className: prefixedClasses(className), ...props },
      children
    )
}

const intrinsicComponents = Object.fromEntries(
  intrinsicTags.map((tag) => [tag, intrinsic(tag)])
) as Record<(typeof intrinsicTags)[number], ReturnType<typeof intrinsic>>

const components = {
  ...intrinsicComponents,
  Field: ({
    className,
    children,
    ...marks
  }: {
    className?: string
    children?: ReactNode
  } & MarkProps) => (
    <Field className={prefixedClasses(className)} {...marks}>
      {children}
    </Field>
  ),
  FieldLabel,
  Select,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectInput,
  SelectList,
  SelectItem,
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
  Switch,
  SwitchThumb,
  Slider,
  SliderValue,
  SliderControl,
  SliderTrack,
  SliderIndicator,
  SliderThumb,
  Button: ({
    children,
    disabled,
    onPress,
    ...marks
  }: Props<"Button"> & MarkProps) => (
    <Button
      className="story-button"
      disabled={disabled}
      onClick={onPress}
      {...marks}
    >
      {children}
    </Button>
  ),
  BarChart,
  LineChart,
  ScatterChart,
  DataTable,
  Scrolly,
  Step,
  Pending: () => <div className="story-pending" aria-hidden="true" />,
} satisfies CatalogRegistry<typeof catalog>

export { components }
