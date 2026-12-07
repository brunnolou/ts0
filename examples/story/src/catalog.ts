import { CatalogError, defineCatalog, prop } from "@ts0/react"
import type {
  CatalogComponentProps,
  ComponentSchema,
  PropSchema,
} from "@ts0/react"
import { svgChildTags, textAndLayoutTags, voidTags } from "./intrinsic-tags"

type Scalar = string | number | boolean | null
type Row = Readonly<Record<string, Scalar>>
const descriptions = new Map<PropSchema, string>()
const actionValues = new Map<PropSchema, string>()
const optionalProps = new WeakSet<PropSchema>()

function describe<T extends PropSchema>(schema: T, description: string): T {
  descriptions.set(schema, description)
  return schema
}

function optional<T extends PropSchema>(schema: T) {
  const result = describe(prop.optional(schema), `${descriptions.get(schema)}?`)
  optionalProps.add(result)
  return result
}

function action<T extends PropSchema | undefined>(
  value: T,
  description: string
) {
  const schema = describe(prop.action(value), "{ type, payload? }")
  actionValues.set(schema, description)
  return schema
}

function pattern(test: RegExp, maxLength: number, description: string) {
  return describe((value: unknown): string => {
    if (
      typeof value !== "string" ||
      value.length > maxLength ||
      !test.test(value)
    ) {
      throw new CatalogError("INVALID_PROP", `Expected ${description}.`)
    }
    return value
  }, description)
}

function oneOf<const T extends readonly string[]>(
  values: T,
  description = values.map((value) => JSON.stringify(value)).join(" | ")
) {
  return optional(describe(prop.enum(values), description))
}

function isField(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(value) &&
    value !== "constructor" &&
    value !== "prototype"
  )
}

function isScalar(value: unknown): value is Scalar {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
}

const scalar = describe((value: unknown): Scalar => {
  if (!isScalar(value)) {
    throw new CatalogError(
      "INVALID_PROP",
      "Expected a string, number, boolean or null."
    )
  }
  return value
}, "scalar")

const field = describe((value: unknown): string => {
  if (!isField(value)) {
    throw new CatalogError(
      "INVALID_PROP",
      "Expected a field name such as hotNights."
    )
  }
  return value
}, "field")

const row = (value: unknown): Row => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new CatalogError(
      "INVALID_PROP",
      "Expected a row of named scalar fields."
    )
  }
  for (const [key, cell] of Object.entries(value)) {
    field(key)
    scalar(cell)
  }
  return value as Row
}

const string = describe(prop.string(), "string")
const number = describe(prop.number(), "number")
const boolean = describe(prop.boolean(), "boolean")
const rows = describe(prop.array(row), "Record<string, scalar>[]")
const selection = describe(prop.nullable(string), "string | null")
const choice = {
  value: selection,
  onValueChange: action(selection, "passes the selected string or null"),
}
const optionalName = { "aria-label": optional(string) }
const selectPart = { children: true, within: ["Select"] } as const
const segmentedPart = { children: true, within: ["SegmentedControl"] } as const
const sliderPart = { children: true, within: ["Slider"] } as const
const plot = {
  rows,
  x: field,
  y: field,
  series: optional(describe(prop.array(field), "field[]")),
  highlight: optional(string),
  xLabel: optional(string),
  yLabel: optional(string),
  yMax: optional(number),
}

const htmlProps = {
  className: optional(describe(prop.string(), "Tailwind classes")),
}
const html = { props: htmlProps, children: true } as const
const voidHtml = { props: htmlProps }
// SVG admits drawing only: no ids, references, links, scripts or styles.
const color = optional(
  pattern(
    /^(?:none|currentColor|transparent|#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:rgba?|hsla?|oklch)\([0-9.%, /deg+-]*\))$/,
    64,
    "colour"
  )
)
const coordinate = optional(number)
const pathData = pattern(
  /^[MmZzLlHhVvCcSsQqTtAa0-9.,eE+\- ]*$/,
  8192,
  "path data such as M0 10 L20 4 Z"
)
const pointList = optional(
  pattern(/^[0-9.,eE+\- ]*$/, 8192, "points such as 0,10 20,4")
)
const transform = optional(
  pattern(
    /^(?:(?:translate|scale|rotate|skewX|skewY|matrix)\([0-9.,eE+\- ]*\)[ ,]*)*$/,
    256,
    "transform such as translate(10 20)"
  )
)
const viewBox = optional(
  pattern(
    /^-?[0-9.]+(?:[ ,]+-?[0-9.]+){3}$/,
    64,
    "four numbers such as 0 0 320 120"
  )
)
const alignments = ["xMin", "xMid", "xMax"].flatMap((x) =>
  ["YMin", "YMid", "YMax"].map((y) => x + y)
)
const svgLabel = {
  className: htmlProps.className,
  role: oneOf(["img", "presentation", "none", "group"]),
  "aria-label": optional(string),
  "aria-hidden": optional(boolean),
}
const svgText = {
  textAnchor: oneOf(["start", "middle", "end"]),
  dominantBaseline: oneOf([
    "auto",
    "middle",
    "central",
    "hanging",
    "alphabetic",
    "ideographic",
    "mathematical",
    "text-top",
    "text-bottom",
  ]),
  fontSize: optional(number),
  fontWeight: oneOf(
    [
      "normal",
      "bold",
      "100",
      "200",
      "300",
      "400",
      "500",
      "600",
      "700",
      "800",
      "900",
    ],
    '"normal" | "bold" | "100" to "900"'
  ),
}
const svgPaint = {
  ...svgLabel,
  fill: color,
  stroke: color,
  strokeWidth: optional(number),
  strokeDasharray: optional(pattern(/^[0-9., ]*$/, 64, "dashes such as 4 2")),
  strokeDashoffset: optional(number),
  strokeLinecap: oneOf(["butt", "round", "square"]),
  strokeLinejoin: oneOf(["miter", "round", "bevel"]),
  fillRule: oneOf(["nonzero", "evenodd"]),
  opacity: optional(number),
  fillOpacity: optional(number),
  strokeOpacity: optional(number),
  vectorEffect: oneOf(["none", "non-scaling-stroke"]),
  shapeRendering: oneOf(["auto", "crispEdges", "geometricPrecision"]),
  transform,
}
const inSvg = ["svg"]
const svgGroup = { allowed: svgChildTags }
const shapeChildren = { allowed: ["title", "desc"] }
const shape = <const P extends Record<string, PropSchema>>(props: P) => ({
  props: { ...svgPaint, ...props },
  within: inSvg,
  children: shapeChildren,
})
const position = {
  x: coordinate,
  y: coordinate,
  dx: coordinate,
  dy: coordinate,
}
const svgComponents = {
  svg: {
    props: {
      ...svgPaint,
      ...svgText,
      viewBox,
      width: coordinate,
      height: coordinate,
      preserveAspectRatio: oneOf(
        [
          "none",
          ...alignments,
          ...alignments.map((align) => `${align} meet`),
          ...alignments.map((align) => `${align} slice`),
        ],
        '"none" or an alignment such as "xMidYMid meet"'
      ),
    },
    children: svgGroup,
  },
  g: { props: { ...svgPaint, ...svgText }, within: inSvg, children: svgGroup },
  path: shape({ d: pathData }),
  circle: shape({ cx: coordinate, cy: coordinate, r: coordinate }),
  ellipse: shape({
    cx: coordinate,
    cy: coordinate,
    rx: coordinate,
    ry: coordinate,
  }),
  rect: shape({
    x: coordinate,
    y: coordinate,
    width: coordinate,
    height: coordinate,
    rx: coordinate,
    ry: coordinate,
  }),
  line: shape({
    x1: coordinate,
    y1: coordinate,
    x2: coordinate,
    y2: coordinate,
  }),
  polyline: shape({ points: pointList }),
  polygon: shape({ points: pointList }),
  text: {
    props: { ...svgPaint, ...svgText, ...position },
    within: inSvg,
    children: true,
  },
  tspan: {
    props: { ...svgPaint, ...svgText, ...position },
    within: ["text"],
    children: true,
  },
  title: { within: inSvg, children: true },
  desc: { within: inSvg, children: true },
} as const satisfies Record<
  (typeof svgChildTags)[number] | "svg" | "tspan",
  ComponentSchema
>

const intrinsicComponents = Object.fromEntries([
  ...textAndLayoutTags.map((tag) => [tag, html] as const),
  ...voidTags.map((tag) => [tag, voidHtml] as const),
]) as Record<(typeof textAndLayoutTags)[number], typeof html> &
  Record<(typeof voidTags)[number], typeof voidHtml>

const components = {
  ...intrinsicComponents,
  ...svgComponents,
  Field: html,
  FieldLabel: { children: true, within: ["Field"] },
  Select: {
    children: true,
    props: {
      ...choice,
      open: boolean,
      onOpenChange: action(boolean, "passes whether the list is open"),
      query: string,
      onQueryChange: action(string, "passes the search text"),
    },
  },
  SelectLabel: selectPart,
  SelectTrigger: { ...selectPart, props: optionalName },
  SelectValue: { ...selectPart, props: { placeholder: optional(string) } },
  SelectContent: { ...selectPart, props: { keepMounted: optional(boolean) } },
  SelectInput: { within: ["Select"], props: { "aria-label": string } },
  SelectList: selectPart,
  SelectItem: { ...selectPart, props: { value: string } },
  SegmentedControl: {
    children: true,
    props: { ...choice, "aria-label": string },
  },
  SegmentedControlIndicator: { within: ["SegmentedControl"] },
  SegmentedControlItem: { ...segmentedPart, props: { value: string } },
  Switch: {
    children: true,
    props: {
      ...optionalName,
      checked: boolean,
      onCheckedChange: action(boolean, "passes the checked boolean"),
    },
  },
  SwitchThumb: { within: ["Switch"] },
  Slider: {
    children: true,
    props: {
      value: number,
      min: number,
      max: number,
      step: number,
      onValueChange: action(number, "passes the slider's numeric value"),
    },
  },
  SliderValue: { within: ["Slider"] },
  SliderControl: sliderPart,
  SliderTrack: sliderPart,
  SliderIndicator: { within: ["Slider"] },
  SliderThumb: { within: ["Slider"], props: { "aria-label": string } },
  Button: {
    props: {
      onPress: action(undefined, "passes no value"),
      disabled: optional(boolean),
    },
    children: true,
  },
  BarChart: { props: plot },
  LineChart: { props: plot },
  ScatterChart: { props: { ...plot, pointLabel: optional(field) } },
  DataTable: {
    props: {
      label: string,
      rows,
      columns: describe(
        prop.array(prop.object({ field, label: string })),
        "{ field: string, label: string }[]"
      ),
      rowKey: field,
      sort: string,
      onSort: action(string, "passes the clicked column's field name"),
    },
  },
  Scrolly: {
    props: {
      value: string,
      onStep: action(string, "passes the observed Step id as a string"),
    },
    children: { allowed: ["figure", "Step"], max: 12 },
  },
  Step: { props: { id: string, label: string, title: string }, children: true },
  // A streamed preview draws it for a component that is not written yet.
  Pending: {},
} as const

const catalog = defineCatalog({ components })
type Props<Name extends keyof typeof components> = CatalogComponentProps<
  typeof catalog,
  Name
>

function listComponents() {
  return Object.entries(components).flatMap(
    ([name, component]: [string, ComponentSchema]) => {
      if (name === "Pending") {
        return []
      }
      const props = Object.entries(component.props ?? {})
      const fields = props.map(
        ([key, schema]) => `${key}={${descriptions.get(schema) ?? "value"}}`
      )
      const callbacks = props
        .filter(([, schema]) => actionValues.has(schema))
        .map(([key, schema]) => ` ${key} ${actionValues.get(schema)}.`)
        .join("")
      const context = component.within?.length
        ? ` Use inside ${component.within.join(" or ")}.`
        : ""
      const notes = callbacks + context
      const opening = [name, ...fields].join(" ")
      if (!component.children) {
        return `<${opening} />${notes}`
      }
      const children = component.children
      const shape =
        children === true
          ? "children"
          : (children.allowed?.join(" and ") ?? "children")
      return `<${opening}>${shape}</${name}>${notes}`
    }
  )
}

function canOmitCatalogProp(name: string, key: string) {
  const component = Object.hasOwn(components, name)
    ? (components as Record<string, ComponentSchema>)[name]
    : undefined
  const schema = component?.props?.[key]
  return schema === undefined || optionalProps.has(schema)
}

export { canOmitCatalogProp, catalog, listComponents }
export type { Props, Row, Scalar }
