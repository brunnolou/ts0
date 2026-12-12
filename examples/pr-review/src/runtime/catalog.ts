import { prop } from "@ts0/react"
import type { ComponentSchema, PropInfo, PropShape } from "@ts0/react"
import type { Limits } from "@ts0/core"
import {
  compileUiSdkView,
  createUiSdkCatalog,
  semanticHtmlTags,
  semanticHtmlVoidTags,
} from "@ts0/ui-sdk"
import type { CompileUiSdkViewOptions, UiSdkComponentName } from "@ts0/ui-sdk"
import { Textarea as TextareaPrimitive } from "@ui-sdk/react/textarea"
import { createElement } from "react"
import { scopedComponent } from "./semantic-scope"
import type { ComponentProps, ComponentType, ReactNode } from "react"
import { DiffView } from "@/components/github/diff-view"
import { ICON_NAMES, Icon } from "@/components/github/icon"
import { SummaryRequest } from "@/components/github/summary-request"
import { Ts0Logo } from "@/components/github/ts0-logo"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import { Kbd } from "@/components/ui/kbd"
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup } from "@/components/ui/toggle-group"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { READS_MODULE_NAME, readsModuleSource } from "./reads-module.ts"

const text = prop.optional(prop.string())
const flag = prop.optional(prop.boolean())
const number = prop.optional(prop.number())
const styled = { className: text }

function variants<const T extends readonly string[]>(values: T) {
  return prop.optional(prop.enum(values))
}

/**
 * The shadcn `Button` with one host command prop. A guest binds
 * `onCommand={{ type: "copyText", payload: { text } }}`; the adapter turns
 * it into a function that this wrapper calls after any `onClick` action.
 */
function PrButton({
  onCommand,
  onClick,
  ...props
}: ComponentProps<typeof Button> & { readonly onCommand?: () => unknown }) {
  return createElement(Button, {
    ...props,
    type: "button",
    ...((onClick || onCommand) && {
      onClick: (...args: Parameters<NonNullable<typeof onClick>>) => {
        onClick?.(...args)
        onCommand?.()
      },
    }),
  })
}

/**
 * The shadcn `Textarea` is a native `<textarea>`, which has no
 * `onValueChange`. This keeps the UI SDK primitive, so the generated schema
 * holds, and applies the shadcn classes.
 */
function PrTextarea({
  className,
  ...props
}: ComponentProps<typeof TextareaPrimitive>) {
  return createElement(TextareaPrimitive, {
    className: cn(
      "flex field-sizing-content min-h-16 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm dark:bg-input/30",
      className
    ),
    ...props,
  })
}

type PrCodeBlockProps = {
  readonly code: string
  readonly title?: string
  readonly lineNumbers?: boolean
  readonly wrap?: boolean
  readonly size?: "default" | "sm"
  readonly className?: string
}

/** One code snippet with an optional title and a copy button. */
function PrCodeBlock({
  code,
  title,
  lineNumbers,
  wrap,
  size,
  className,
  ...attributes
}: PrCodeBlockProps) {
  return createElement(
    CodeBlock,
    { size, className, ...attributes },
    title === undefined
      ? null
      : createElement(
          CodeBlockHeader,
          null,
          createElement(CodeBlockTitle, null, title),
          createElement(
            CodeBlockActions,
            null,
            createElement(CodeBlockCopyButton, { value: code })
          )
        ),
    createElement(CodeBlockContent, { lineNumbers, wrap }, code)
  )
}

/** What a streamed preview draws for a component that has not arrived. */
function Pending(attributes: Record<string, unknown>) {
  return createElement(
    "div",
    {
      ...attributes,
      "aria-hidden": true,
      "data-slot": "pending",
      className:
        "flex w-full flex-col gap-2 rounded-md border border-gh-border-muted bg-gh-subtle p-3",
    },
    createElement(Skeleton, { className: "h-3 w-1/3" }),
    createElement(Skeleton, { className: "h-3 w-5/6" }),
    createElement(Skeleton, { className: "h-3 w-2/3" })
  )
}

const htmlTags = semanticHtmlTags

/** An intrinsic tag that receives only admitted props and host `data-*` marks. */
function tagComponent(tag: string): ComponentType<any> {
  function Tag({ children, ...props }: { readonly children?: ReactNode }) {
    return createElement(
      tag,
      { ...props, ...(tag === "button" && { type: "button" }) },
      ...(semanticHtmlVoidTags.includes(tag) ? [] : [children])
    )
  }
  Tag.displayName = tag
  return Tag
}

type Extra = Readonly<
  Record<
    string,
    { readonly schema: ComponentSchema; readonly component: ComponentType<any> }
  >
>

function leaf(
  component: ComponentType<any>,
  props: PropShape = styled,
  within?: readonly string[]
) {
  return {
    component,
    schema: { props, children: false, ...(within && { within }) },
  }
}

function box(
  component: ComponentType<any>,
  props: PropShape = styled,
  within?: readonly string[]
) {
  return {
    component,
    schema: { props, children: true, ...(within && { within }) },
  }
}

const localId = prop.optional((value: unknown) => {
  if (
    typeof value !== "string" ||
    !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(value)
  ) {
    throw new TypeError(
      "Expected a local identifier (1–64 letters, digits, _ or -)."
    )
  }
  return value
})

function semanticProps(tag: string): PropShape {
  switch (tag) {
    case "button":
      return { type: variants(["button"]), disabled: flag }
    case "bdo":
      return { dir: variants(["ltr", "rtl"]) }
    case "col":
    case "colgroup":
      return { span: number }
    case "a":
      return {
        href: prop.optional((value: unknown) => {
          if (
            typeof value !== "string" ||
            !/^#[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(value)
          ) {
            throw new TypeError("Only same-view fragments are supported.")
          }
          return value
        }),
      }
    case "label":
      return { htmlFor: localId }
    case "time":
      return { dateTime: text }
    case "details":
      return { open: flag }
    case "fieldset":
      return { disabled: flag }
    case "td":
      return { colSpan: number, rowSpan: number }
    case "th":
      return {
        colSpan: number,
        rowSpan: number,
        scope: variants(["row", "col", "rowgroup", "colgroup"]),
      }
    case "ol":
      return { start: number, reversed: flag }
    case "li":
      return { value: number }
    default:
      return {}
  }
}

const htmlProps = {
  ...styled,
  id: localId,
  title: text,
  "aria-label": text,
  "aria-hidden": prop.optional((value: unknown) => {
    if (typeof value !== "boolean" && value !== "true" && value !== "false") {
      throw new TypeError("Expected an ARIA boolean.")
    }
    return value
  }),
}

const tags: Extra = Object.fromEntries(
  htmlTags.map((tag) => [
    tag,
    {
      component: scopedComponent(tagComponent(tag)),
      schema: {
        props: { ...htmlProps, ...semanticProps(tag) },
        children: !semanticHtmlVoidTags.includes(tag),
        documentProps: tag === "label" ? ["id", "htmlFor"] : ["id"],
      },
    },
  ])
)

const buttonVariants = [
  "default",
  "outline",
  "secondary",
  "ghost",
  "destructive",
  "link",
] as const
const buttonSizes = [
  "default",
  "xs",
  "sm",
  "lg",
  "icon",
  "icon-xs",
  "icon-sm",
  "icon-lg",
] as const

const allow = [
  "Accordion",
  "AccordionItem",
  "AccordionTrigger",
  "Avatar",
  "AvatarFallback",
  "AvatarImage",
  "Button",
  "Checkbox",
  "Collapsible",
  "CollapsibleTrigger",
  "Dialog",
  "DialogClose",
  "DialogContent",
  "DialogDescription",
  "DialogTitle",
  "DialogTrigger",
  "Input",
  "Menu",
  "MenuContent",
  "MenuGroup",
  "MenuGroupLabel",
  "MenuItem",
  "MenuSeparator",
  "MenuTrigger",
  "Popover",
  "PopoverContent",
  "PopoverDescription",
  "PopoverTitle",
  "PopoverTrigger",
  "Progress",
  "ProgressLabel",
  "ProgressValue",
  "ScrollArea",
  "Select",
  "SelectContent",
  "SelectGroup",
  "SelectGroupLabel",
  "SelectItem",
  "SelectSeparator",
  "SelectTrigger",
  "SelectValue",
  "Separator",
  "Switch",
  "Tabs",
  "TabsList",
  "Textarea",
  "Toggle",
  "ToggleGroup",
  "Tooltip",
  "TooltipContent",
  "TooltipTrigger",
] as const satisfies readonly UiSdkComponentName[]

/**
 * Tree bounds for one page of a 14-file pull request. A full review page
 * with every file, its diff and a few summaries stays below 2048 elements.
 * Cards, tabs, collapsibles and tables nest about 30 deep. The largest patch,
 * `package-lock.json`, is about 6 KB and passes whole as one `DiffView` prop.
 */
const PR_TREE_LIMITS = {
  maxNodes: 2048,
  maxDepth: 48,
  maxTextLength: 32_768,
} as const

/**
 * Guest budget per call. The PR data with all 14 patches is about 20 KB, and
 * a full review page renders well below these limits (see the metrics test).
 * `maxSourceLength` matches the streaming limit, so a streamed view and its
 * final compile accept the same source.
 */
const PR_CORE_LIMITS = {
  maxFuel: 250_000,
  maxMemory: 262_144,
  maxSourceLength: 65_536,
} as const satisfies Limits

const prUi = createUiSdkCatalog({
  allow,
  components: {
    Accordion,
    AccordionItem,
    AccordionTrigger,
    Avatar,
    AvatarFallback,
    AvatarImage,
    Button: PrButton,
    Checkbox: scopedComponent(Checkbox),
    Collapsible,
    CollapsibleTrigger,
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
    DialogTrigger,
    Input: scopedComponent(Input),
    Menu: DropdownMenu,
    MenuContent: DropdownMenuContent,
    MenuGroup: DropdownMenuGroup,
    MenuGroupLabel: DropdownMenuLabel,
    MenuItem: DropdownMenuItem,
    MenuSeparator: DropdownMenuSeparator,
    MenuTrigger: DropdownMenuTrigger,
    Popover,
    PopoverContent,
    PopoverDescription,
    PopoverTitle,
    PopoverTrigger,
    Progress,
    ProgressLabel,
    ProgressValue,
    ScrollArea,
    Select,
    SelectContent,
    SelectGroup,
    SelectGroupLabel: SelectLabel,
    SelectItem,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
    Separator,
    Switch: scopedComponent(Switch),
    Tabs,
    TabsList,
    Textarea: scopedComponent(PrTextarea),
    Toggle,
    ToggleGroup,
    Tooltip,
    TooltipContent,
    TooltipTrigger,
  },
  extendProps: {
    Input: { id: localId },
    Checkbox: { id: localId },
    Textarea: { id: localId },
    Avatar: { size: variants(["default", "sm", "lg"]) },
    Button: {
      variant: variants(buttonVariants),
      size: variants(buttonSizes),
      "aria-pressed": flag,
      onCommand: prop.optional(prop.command(["copyText", "requestSummary"])),
    },
    DialogContent: { showCloseButton: flag },
    MenuItem: { variant: variants(["default", "destructive"]), inset: flag },
    SelectTrigger: { size: variants(["default", "sm"]) },
    Switch: { id: localId, size: variants(["default", "sm"]) },
    TabsList: { variant: variants(["default", "line"]) },
    Toggle: {
      variant: variants(["default", "outline"]),
      size: variants(["default", "sm", "lg"]),
    },
    ToggleGroup: {
      variant: variants(["default", "outline"]),
      size: variants(["default", "sm", "lg"]),
      spacing: number,
    },
  },
  extra: {
    // shadcn names for UI SDK parts whose shadcn composition differs.
    TabsTrigger: box(
      TabsTrigger,
      { ...styled, value: prop.string(), disabled: flag },
      ["TabsList"]
    ),
    TabsContent: box(
      TabsContent,
      {
        ...styled,
        value: prop.string(),
        keepMounted: flag,
        hiddenUntilFound: flag,
      },
      ["Tabs"]
    ),
    CollapsibleContent: box(
      CollapsibleContent,
      { ...styled, keepMounted: flag, hiddenUntilFound: flag },
      ["Collapsible"]
    ),
    AccordionContent: box(
      AccordionContent,
      { ...styled, keepMounted: flag, hiddenUntilFound: flag },
      ["AccordionItem"]
    ),

    // GitHub Dark design-system composites.
    Card: box(Card, { ...styled, size: variants(["default", "sm"]) }),
    CardHeader: box(CardHeader, styled, ["Card"]),
    CardTitle: box(CardTitle, styled, ["Card"]),
    CardDescription: box(CardDescription, styled, ["Card"]),
    CardAction: box(CardAction, styled, ["Card"]),
    CardContent: box(CardContent, styled, ["Card"]),
    CardFooter: box(CardFooter, styled, ["Card"]),
    Badge: box(Badge, {
      ...styled,
      variant: variants([
        "default",
        "secondary",
        "destructive",
        "outline",
        "ghost",
        "link",
        "accent",
        "success",
        "attention",
        "done",
      ]),
    }),
    Alert: box(Alert, {
      ...styled,
      variant: variants(["default", "destructive", "warning", "success"]),
    }),
    AlertTitle: box(AlertTitle, styled, ["Alert"]),
    AlertDescription: box(AlertDescription, styled, ["Alert"]),
    Table: box(Table),
    TableHeader: box(TableHeader, styled, ["Table"]),
    TableBody: box(TableBody, styled, ["Table"]),
    TableFooter: box(TableFooter, styled, ["Table"]),
    TableRow: box(TableRow, styled, ["Table"]),
    TableHead: box(TableHead, { ...styled, colSpan: number }, ["TableRow"]),
    TableCell: box(TableCell, { ...styled, colSpan: number }, ["TableRow"]),
    TableCaption: box(TableCaption, styled, ["Table"]),
    ButtonGroup: box(ButtonGroup, {
      ...styled,
      orientation: variants(["horizontal", "vertical"]),
    }),
    InputGroup: box(InputGroup),
    InputGroupAddon: box(
      InputGroupAddon,
      {
        ...styled,
        align: variants([
          "inline-start",
          "inline-end",
          "block-start",
          "block-end",
        ]),
      },
      ["InputGroup"]
    ),
    InputGroupInput: leaf(
      InputGroupInput,
      {
        ...styled,
        value: text,
        defaultValue: text,
        placeholder: text,
        disabled: flag,
        readOnly: flag,
        type: variants(["text", "search", "email", "url"]),
        onValueChange: prop.optional(prop.action(prop.string())),
      },
      ["InputGroup"]
    ),
    InputGroupText: box(InputGroupText, styled, ["InputGroup"]),
    Breadcrumb: box(Breadcrumb),
    BreadcrumbList: box(BreadcrumbList, styled, ["Breadcrumb"]),
    BreadcrumbItem: box(BreadcrumbItem, styled, ["BreadcrumbList"]),
    BreadcrumbLink: box(
      BreadcrumbLink,
      { ...styled, href: prop.optional(prop.safeUrl()) },
      ["BreadcrumbItem"]
    ),
    BreadcrumbPage: box(BreadcrumbPage, styled, ["BreadcrumbItem"]),
    BreadcrumbSeparator: box(BreadcrumbSeparator, styled, ["BreadcrumbList"]),
    Skeleton: leaf(Skeleton),
    Spinner: leaf(Spinner),
    Kbd: box(Kbd),
    Empty: box(Empty),
    EmptyHeader: box(EmptyHeader, styled, ["Empty"]),
    EmptyMedia: box(
      EmptyMedia,
      { ...styled, variant: variants(["default", "icon"]) },
      ["Empty"]
    ),
    EmptyTitle: box(EmptyTitle, styled, ["Empty"]),
    EmptyDescription: box(EmptyDescription, styled, ["Empty"]),
    EmptyContent: box(EmptyContent, styled, ["Empty"]),
    Item: box(Item, {
      ...styled,
      variant: variants(["default", "outline", "muted"]),
      size: variants(["default", "sm", "xs"]),
    }),
    ItemMedia: box(
      ItemMedia,
      { ...styled, variant: variants(["default", "icon", "image"]) },
      ["Item"]
    ),
    ItemContent: box(ItemContent, styled, ["Item"]),
    ItemTitle: box(ItemTitle, styled, ["Item"]),
    ItemDescription: box(ItemDescription, styled, ["Item"]),
    ItemActions: box(ItemActions, styled, ["Item"]),
    CodeBlock: leaf(PrCodeBlock, {
      ...styled,
      code: prop.string(),
      title: text,
      lineNumbers: flag,
      wrap: flag,
      size: variants(["default", "sm"]),
    }),

    // Domain leaves.
    Ts0Logo: leaf(Ts0Logo, { ...styled, size: number }),
    Icon: leaf(Icon, { ...styled, name: prop.enum(ICON_NAMES), size: number }),
    DiffView: leaf(DiffView, {
      ...styled,
      path: prop.string(),
      patch: prop.string(),
      language: text,
      maxLines: number,
      compact: flag,
    }),
    SummaryRequest: box(SummaryRequest, {
      id: prop.string(),
      focus: prop.string(),
      files: prop.optional(prop.array(prop.string())),
      input: text,
    }),
    Pending: leaf(Pending, {}),

    ...tags,
  },
  commands: {
    requestSummary: {
      payload: {
        id: prop.string(),
        focus: prop.string(),
        files: prop.optional(prop.array(prop.string())),
      },
    },
    copyText: { payload: { text: prop.string() } },
  },
  treeLimits: PR_TREE_LIMITS,
})

const prCatalog = prUi.catalog
const prComponents = prUi.components

// Props every UI SDK part shares that a model never needs to see listed.
const quietProps = new Set(["aria-description", "dir", "lang", "title"])
// Host plumbing: the reads module renders SummaryRequest, a stream Pending.
const unlisted = new Set(["Pending", "SummaryRequest"])
const sdkParts: ReadonlySet<string> = new Set(allow)

function describeType(info: PropInfo): string {
  switch (info.kind) {
    case "enum":
      return info.values.map((value) => JSON.stringify(value)).join(" | ")
    case "action":
      if (!info.value) {
        return "action (no action.value)"
      }
      return info.value.kind === "custom"
        ? "action (control supplies action.value)"
        : `action (control supplies ${describeProp("action.value", info.value)})`
    case "command":
      return "{ type, payload } command"
    case "custom":
      return "value"
    default:
      return info.kind
  }
}

function describeProp(name: string, info: PropInfo): string {
  return `${name}${info.optional ? "?" : ""}: ${describeType(info)}${info.nullable ? " | null" : ""}`
}

/**
 * One line per catalog component, generated from the catalog so the prompt
 * never drifts from what the host admits. Intrinsic tags share one line, and
 * host plumbing is left out.
 */
function describeCatalogForModel(): string {
  const lines: string[] = []
  for (const name of Object.keys(prComponents)) {
    const component = prCatalog.componentOf(name)
    if (!component || unlisted.has(name) || /^[a-z]/.test(name)) {
      continue
    }
    const props = Object.entries(component.props)
      .filter(([key]) => !(sdkParts.has(name) && quietProps.has(key)))
      .map(([key, info]) => describeProp(key, info))
    const { max, allowed } = component.children
    const children =
      max === 0
        ? ""
        : allowed
          ? ` children: ${allowed.join(" | ")}`
          : " children"
    const within = component.within
      ? ` inside ${component.within.join(" | ")}`
      : ""
    lines.push(`- ${name}(${props.join(", ")})${children}${within}`)
  }
  const tags = htmlTags.map((tag) => {
    const schema = prCatalog.componentOf(tag)!
    const extra = Object.entries(schema.props)
      .filter(([name]) => !Object.hasOwn(htmlProps, name))
      .map(([name, info]) => describeProp(name, info))
    return `<${tag}>${extra.length ? `(${extra.join(", ")})` : ""}${schema.children.max === 0 ? " void" : ""}`
  })
  lines.push(
    'HTML tags share className?: string, id?: string, title?: string, aria-label?: string and aria-hidden?: boolean | "true" | "false". Additional props appear beside each tag.',
    tags.join(", "),
    "Local id/htmlFor values use 1–64 letters, digits, underscore or hyphen, starting with a letter. Links accept only same-view fragments (#local-id); targets and labels resolve inside this mounted view. Buttons never submit forms."
  )
  return lines.join("\n")
}

type CompilePrViewOptions = Pick<CompileUiSdkViewOptions, "limits" | "modules">

/** Compile a guest PR view against the shared catalog and `reads` module. */
function compilePrView(source: string, options: CompilePrViewOptions = {}) {
  return compileUiSdkView(source, {
    ui: prUi,
    jsxCallSites: true,
    limits: options.limits ?? PR_CORE_LIMITS,
    modules: { ...options.modules, [READS_MODULE_NAME]: readsModuleSource },
  })
}

export {
  compilePrView,
  describeCatalogForModel,
  PR_CORE_LIMITS,
  PR_TREE_LIMITS,
  prCatalog,
  prComponents,
  prUi,
}
export type { CompilePrViewOptions }
