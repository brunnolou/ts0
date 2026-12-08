// Generated from @ui-sdk/react 0.1.0-beta.23. Run pnpm --filter @ts0/ui-sdk generate:catalog.
import { prop } from "@ts0/react"
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion"
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogShortcut,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@ui-sdk/react/alert-dialog"
import {
  Autocomplete,
  AutocompleteArrow,
  AutocompleteClear,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteGroup,
  AutocompleteGroupLabel,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteItemIcon,
  AutocompleteItems,
  AutocompleteItemText,
  AutocompleteLabel,
  AutocompleteList,
  AutocompleteSeparator,
  AutocompleteStatus,
  AutocompleteTrigger,
} from "@ui-sdk/react/autocomplete"
import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar"
import { Button } from "@ui-sdk/react/button"
import {
  Calendar,
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarMonthSelect,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  CalendarYearSelect,
} from "@ui-sdk/react/calendar"
import {
  Carousel,
  CarouselContent,
  CarouselIndicator,
  CarouselIndicatorGroup,
  CarouselItem,
  CarouselNext,
  CarouselPlayToggle,
  CarouselPrevious,
  CarouselViewport,
} from "@ui-sdk/react/carousel"
import {
  Checkbox,
  CheckboxGroup,
  CheckboxIndicator,
} from "@ui-sdk/react/checkbox"
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible"
import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerAreaCanvas,
  ColorPickerAreaThumb,
  ColorPickerChannelInput,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatch,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
} from "@ui-sdk/react/color-picker"
import {
  Combobox,
  ComboboxArrow,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxChipsOverflow,
  ComboboxClear,
  ComboboxContent,
  ComboboxCreate,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxGroupLabel,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIcon,
  ComboboxItemIndicator,
  ComboboxItems,
  ComboboxItemText,
  ComboboxLabel,
  ComboboxList,
  ComboboxSelectAll,
  ComboboxSeparator,
  ComboboxStatus,
  ComboboxTrigger,
  ComboboxValue,
  ComboboxValueIcon,
} from "@ui-sdk/react/combobox"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandItems,
  CommandItemText,
  CommandList,
  CommandPage,
  CommandSeparator,
  CommandShortcut,
  CommandStatus,
} from "@ui-sdk/react/command"
import { DateInput, DateInputSegment } from "@ui-sdk/react/date-input"
import {
  DatePicker,
  DatePickerClear,
  DatePickerContent,
  DatePickerHint,
  DatePickerInput,
  DatePickerPreset,
  DatePickerTrigger,
} from "@ui-sdk/react/date-picker"
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogShortcut,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog"
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHandle,
  DrawerOutlet,
  DrawerShortcut,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer"
import {
  Field,
  FieldControl,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@ui-sdk/react/field"
import {
  FileInput,
  FileInputDropzone,
  FileInputItem,
  FileInputItemRemove,
  FileInputList,
  FileInputTrigger,
} from "@ui-sdk/react/file-input"
import {
  HoverCard,
  HoverCardArrow,
  HoverCardContent,
  HoverCardTrigger,
} from "@ui-sdk/react/hover-card"
import {
  ImageCropper,
  ImageCropperFlip,
  ImageCropperGrid,
  ImageCropperHandle,
  ImageCropperImage,
  ImageCropperRotate,
  ImageCropperSelection,
  ImageCropperViewport,
  ImageCropperZoom,
} from "@ui-sdk/react/image-cropper"
import { Input, InputClear, InputGroup } from "@ui-sdk/react/input"
import { Label } from "@ui-sdk/react/label"
import {
  Listbox,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxItemIcon,
  ListboxItemIndicator,
  ListboxItems,
  ListboxSeparator,
} from "@ui-sdk/react/listbox"
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuItemIndicator,
  MenuItems,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "@ui-sdk/react/menu"
import { Menubar } from "@ui-sdk/react/menubar"
import {
  Meter,
  MeterIndicator,
  MeterLabel,
  MeterTrack,
  MeterValue,
} from "@ui-sdk/react/meter"
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuIndicator,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuLinkIcon,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
} from "@ui-sdk/react/navigation-menu"
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputScrubArea,
  NumberInputScrubAreaCursor,
} from "@ui-sdk/react/number-input"
import {
  OTPInput,
  OTPInputGroup,
  OTPInputSeparator,
  OTPInputSlot,
} from "@ui-sdk/react/otp-input"
import {
  Pagination,
  PaginationEllipsis,
  PaginationFirst,
  PaginationItem,
  PaginationLast,
  PaginationLink,
  PaginationList,
  PaginationNext,
  PaginationPrevious,
} from "@ui-sdk/react/pagination"
import {
  PasswordInput,
  PasswordInputControl,
  PasswordInputToggle,
} from "@ui-sdk/react/password-input"
import {
  Popover,
  PopoverArrow,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverShortcut,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover"
import {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
} from "@ui-sdk/react/progress"
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio"
import { Rating, RatingItem } from "@ui-sdk/react/rating"
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/react/resizable"
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaCorner,
  ScrollAreaScrollbar,
  ScrollAreaScrollToEnd,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area"
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control"
import {
  Select,
  SelectArrow,
  SelectClear,
  SelectContent,
  SelectEmpty,
  SelectGroup,
  SelectGroupLabel,
  SelectInput,
  SelectItem,
  SelectItemIcon,
  SelectItemIndicator,
  SelectItems,
  SelectItemText,
  SelectLabel,
  SelectList,
  SelectSelectAll,
  SelectSeparator,
  SelectStatus,
  SelectTrigger,
  SelectValue,
  SelectValueIcon,
} from "@ui-sdk/react/select"
import { Separator } from "@ui-sdk/react/separator"
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
  SliderValue,
} from "@ui-sdk/react/slider"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import {
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
  TabsTabIcon,
} from "@ui-sdk/react/tabs"
import { Textarea } from "@ui-sdk/react/textarea"
import { TimeInput, TimeInputSegment } from "@ui-sdk/react/time-input"
import {
  Timeline,
  TimelineConnector,
  TimelineDescription,
  TimelineItem,
  TimelineMarker,
  TimelineTime,
  TimelineTitle,
} from "@ui-sdk/react/timeline"
import { ToastRegion } from "@ui-sdk/react/toast"
import { Toggle, ToggleGroup, ToggleIcon } from "@ui-sdk/react/toggle"
import {
  TokenInput,
  TokenInputEditor,
  TokenInputToken,
  TokenInputTokenRemove,
} from "@ui-sdk/react/token-input"
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarInput,
  ToolbarLink,
  ToolbarSeparator,
} from "@ui-sdk/react/toolbar"
import {
  Tooltip,
  TooltipArrow,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "@ui-sdk/react/tooltip"
import {
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemCheckbox,
  TreeItemIndicator,
  TreeItemLabel,
  TreeItems,
} from "@ui-sdk/react/tree"
import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuGroup,
  TriggerMenuGroupLabel,
  TriggerMenuHint,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuItemIcon,
  TriggerMenuItems,
  TriggerMenuList,
  TriggerMenuSeparator,
  TriggerMenuStatus,
} from "@ui-sdk/react/trigger-menu"
import {
  Waterfall,
  WaterfallAxis,
  WaterfallBar,
  WaterfallCell,
  WaterfallColumnHeader,
  WaterfallHeaderRow,
  WaterfallIndicator,
  WaterfallMark,
  WaterfallRow,
  WaterfallRowHeader,
  WaterfallTick,
} from "@ui-sdk/react/waterfall"
import {
  arrayOf,
  inputType,
  integer,
  literal,
  oneOf,
  part,
  recordOf,
  sliderValue,
  tuple,
} from "./catalog-part.js"
const parseCommandDataItem: (value: unknown) => unknown = recordOf(
  { value: prop.string(), label: prop.string() },
  {
    keywords: arrayOf(prop.string()),
    disabled: prop.boolean(),
    shortcut: prop.string(),
    items: arrayOf(
      oneOf(
        prop.string(),
        recordOf({ type: literal("separator") }, {}),
        (value: unknown) => parseCommandDataItem(value),
        recordOf(
          {
            type: literal("group"),
            items: arrayOf(
              oneOf(prop.string(), (value: unknown) =>
                parseCommandDataItem(value)
              )
            ),
          },
          { label: prop.string() }
        )
      )
    ),
  }
)
const parseRecord2: (value: unknown) => unknown = recordOf(
  {
    type: literal("submenu"),
    label: prop.string(),
    items: arrayOf(
      oneOf(
        prop.string(),
        recordOf({ type: literal("separator") }, {}),
        recordOf(
          { value: prop.string(), label: prop.string() },
          {
            keywords: arrayOf(prop.string()),
            disabled: prop.boolean(),
            type: prop.enum(["item"]),
            closeOnSelect: prop.boolean(),
            shortcut: prop.string(),
            destructive: prop.boolean(),
          }
        ),
        (value: unknown) => parseRecord(value),
        recordOf(
          {
            type: literal("checkbox"),
            value: prop.string(),
            label: prop.string(),
          },
          {
            closeOnSelect: prop.boolean(),
            checked: prop.boolean(),
            defaultChecked: prop.boolean(),
            disabled: prop.boolean(),
          }
        ),
        recordOf(
          {
            type: literal("radio-group"),
            name: prop.string(),
            items: arrayOf(
              recordOf(
                { value: prop.string(), label: prop.string() },
                { disabled: prop.boolean() }
              )
            ),
          },
          {
            label: prop.string(),
            value: oneOf(literal(null), prop.string()),
            defaultValue: oneOf(literal(null), prop.string()),
          }
        ),
        (value: unknown) => parseRecord2(value)
      )
    ),
  },
  { disabled: prop.boolean() }
)
const parseRecord: (value: unknown) => unknown = recordOf(
  {
    type: literal("group"),
    items: arrayOf(
      oneOf(
        prop.string(),
        recordOf({ type: literal("separator") }, {}),
        recordOf(
          { value: prop.string(), label: prop.string() },
          {
            keywords: arrayOf(prop.string()),
            disabled: prop.boolean(),
            type: prop.enum(["item"]),
            closeOnSelect: prop.boolean(),
            shortcut: prop.string(),
            destructive: prop.boolean(),
          }
        ),
        (value: unknown) => parseRecord(value),
        recordOf(
          {
            type: literal("checkbox"),
            value: prop.string(),
            label: prop.string(),
          },
          {
            closeOnSelect: prop.boolean(),
            checked: prop.boolean(),
            defaultChecked: prop.boolean(),
            disabled: prop.boolean(),
          }
        ),
        recordOf(
          {
            type: literal("radio-group"),
            name: prop.string(),
            items: arrayOf(
              recordOf(
                { value: prop.string(), label: prop.string() },
                { disabled: prop.boolean() }
              )
            ),
          },
          {
            label: prop.string(),
            value: oneOf(literal(null), prop.string()),
            defaultValue: oneOf(literal(null), prop.string()),
          }
        ),
        (value: unknown) => parseRecord2(value)
      )
    ),
  },
  { label: prop.string() }
)
const parseTreeItemData: (value: unknown) => unknown = recordOf(
  { value: prop.string(), label: prop.string() },
  {
    children: arrayOf((value: unknown) => parseTreeItemData(value)),
    disabled: prop.boolean(),
    href: prop.safeUrl(),
  }
)
const parseTriggerArgument: (value: unknown) => unknown = recordOf(
  { name: prop.string() },
  {
    hint: prop.string(),
    required: prop.boolean(),
    items: arrayOf(
      oneOf(
        prop.string(),
        recordOf({ type: literal("separator") }, {}),
        recordOf(
          { value: prop.string(), label: prop.string() },
          {
            keywords: arrayOf(prop.string()),
            disabled: prop.boolean(),
            after: prop.enum(["compose", "continue", "submit"]),
            arguments: arrayOf((value: unknown) => parseTriggerArgument(value)),
          }
        ),
        recordOf(
          {
            type: literal("group"),
            items: arrayOf(
              oneOf(
                prop.string(),
                recordOf(
                  { value: prop.string(), label: prop.string() },
                  {
                    keywords: arrayOf(prop.string()),
                    disabled: prop.boolean(),
                    after: prop.enum(["compose", "continue", "submit"]),
                    arguments: arrayOf((value: unknown) =>
                      parseTriggerArgument(value)
                    ),
                  }
                )
              )
            ),
          },
          { label: prop.string() }
        )
      )
    ),
    allowCustomValue: prop.boolean(),
  }
)
const parseWaterfallDataItem: (value: unknown) => unknown = recordOf(
  {
    value: prop.string(),
    label: prop.string(),
    start: prop.number(),
    duration: prop.number(),
  },
  { children: arrayOf((value: unknown) => parseWaterfallDataItem(value)) }
)
const text = prop.optional(prop.string())
const number = prop.optional(prop.number())
const flag = prop.optional(prop.boolean())
const strings = prop.optional(prop.array(prop.string()))
const direction = prop.optional(prop.enum(["ltr", "rtl", "auto"]))
const onValueChangeSchema = prop.optional(
  prop.action(prop.array(prop.string()))
)
const onOpenChangeSchema = prop.optional(prop.action(prop.boolean()))
const onValueChangeSchema2 = prop.optional(prop.action(prop.string()))
const statusSchema = prop.optional(prop.enum(["error", "idle", "loading"]))
const onHighlightSchema = prop.optional(
  prop.action(prop.nullable(prop.string()))
)
const onLoadMoreSchema = prop.optional(prop.action())
const modalSchema = prop.optional(oneOf(prop.enum(["pointer"]), prop.boolean()))
const presentationSchema = prop.optional(
  prop.enum(["auto", "popover", "sheet"])
)
const sideSchema = prop.optional(
  prop.enum(["bottom", "end", "left", "right", "start", "top"])
)
const alignSchema = prop.optional(prop.enum(["center", "end", "start"]))
const spellCheckSchema = prop.optional(
  oneOf(prop.enum(["false", "true"]), prop.boolean())
)
const inputModeSchema = prop.optional(
  prop.enum([
    "decimal",
    "email",
    "none",
    "numeric",
    "search",
    "tel",
    "text",
    "url",
  ])
)
const valueSchema = prop.string()
const weekdayFormatSchema = prop.optional(
  prop.enum(["long", "narrow", "short"])
)
const indexSchema = prop.number()
const orientationSchema = prop.optional(prop.enum(["horizontal", "vertical"]))
const xSchema = prop.optional(
  prop.enum([
    "alpha",
    "blue",
    "brightness",
    "chroma",
    "green",
    "hue",
    "lightness",
    "red",
    "saturation",
  ])
)
const itemsSchema = prop.optional(
  prop.array(
    oneOf(
      recordOf({ type: literal("separator") }, {}),
      recordOf(
        { value: prop.string(), label: prop.string() },
        { keywords: arrayOf(prop.string()), disabled: prop.boolean() }
      ),
      recordOf(
        {
          type: literal("group"),
          items: arrayOf(
            oneOf(
              recordOf(
                { value: prop.string(), label: prop.string() },
                { keywords: arrayOf(prop.string()), disabled: prop.boolean() }
              ),
              prop.string()
            )
          ),
        },
        { label: prop.string() }
      ),
      prop.string()
    )
  )
)
const valueSchema2 = prop.optional(
  prop.nullable(oneOf(prop.string(), arrayOf(prop.string())))
)
const valueSchema3 = prop.optional(prop.nullable(prop.string()))
const hrefSchema = prop.optional(prop.safeUrl())
const valueSchema4 = prop.optional(prop.nullable(prop.number()))
const statusSchema2 = prop.optional(
  prop.enum(["complete", "current", "upcoming"])
)
const common = {
  "aria-description": text,
  "aria-label": text,
  className: text,
  dir: direction,
  lang: text,
  title: text,
}
const catalogParts = {
  Accordion: part(Accordion, {
    children: true,
    props: {
      ...common,
      collapsible: flag,
      defaultValue: strings,
      disabled: flag,
      hiddenUntilFound: flag,
      keepMounted: flag,
      multiple: flag,
      onValueChange: onValueChangeSchema,
      value: strings,
    },
  }),
  AccordionHeader: part(AccordionHeader, {
    children: true,
    within: ["AccordionItem"],
    props: { ...common, value: text },
  }),
  AccordionItem: part(AccordionItem, {
    children: true,
    within: ["Accordion"],
    props: {
      ...common,
      disabled: flag,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      value: text,
    },
  }),
  AccordionPanel: part(AccordionPanel, {
    children: true,
    within: ["AccordionItem"],
    props: {
      ...common,
      hiddenUntilFound: flag,
      keepMounted: flag,
      value: text,
    },
  }),
  AccordionTrigger: part(AccordionTrigger, {
    children: true,
    within: ["AccordionItem"],
    props: { ...common, disabled: flag, value: text },
  }),
  AlertDialog: part(AlertDialog, {
    children: true,
    props: {
      defaultOpen: flag,
      dismissible: flag,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      open: flag,
      pendingAnnouncement: text,
    },
  }),
  AlertDialogBackdrop: part(AlertDialogBackdrop, {
    children: false,
    within: ["AlertDialog"],
    props: common,
  }),
  AlertDialogClose: part(AlertDialogClose, {
    children: true,
    within: ["AlertDialogContent"],
    props: { ...common, value: text },
  }),
  AlertDialogContent: part(AlertDialogContent, {
    children: true,
    within: ["AlertDialog"],
    props: { ...common, inline: flag, keepMounted: flag },
  }),
  AlertDialogDescription: part(AlertDialogDescription, {
    children: true,
    within: ["AlertDialogContent"],
    props: common,
  }),
  AlertDialogShortcut: part(AlertDialogShortcut, {
    children: true,
    within: ["AlertDialogContent"],
    props: { ...common, shortcut: text },
  }),
  AlertDialogTitle: part(AlertDialogTitle, {
    children: true,
    within: ["AlertDialogContent"],
    props: common,
  }),
  AlertDialogTrigger: part(AlertDialogTrigger, {
    children: true,
    within: ["AlertDialog"],
    props: {
      ...common,
      disabled: flag,
      focusableWhenDisabled: flag,
      shortcut: text,
    },
  }),
  Autocomplete: part(Autocomplete, {
    children: true,
    props: {
      autoHighlight: flag,
      defaultOpen: flag,
      defaultValue: text,
      disabled: flag,
      dismissible: flag,
      emptyItems: prop.optional(
        prop.array(
          oneOf(
            prop.string(),
            recordOf(
              { value: prop.string(), label: prop.string() },
              { keywords: arrayOf(prop.string()), disabled: prop.boolean() }
            ),
            recordOf({ type: literal("separator") }, {}),
            recordOf(
              {
                type: literal("group"),
                items: arrayOf(
                  oneOf(
                    prop.string(),
                    recordOf(
                      { value: prop.string(), label: prop.string() },
                      {
                        keywords: arrayOf(prop.string()),
                        disabled: prop.boolean(),
                      }
                    )
                  )
                ),
              },
              { label: prop.string() }
            )
          )
        )
      ),
      filter: prop.optional(
        oneOf(prop.enum(["contains", "fuzzy", "startsWith"]), literal(false))
      ),
      inlineComplete: flag,
      items: prop.optional(
        prop.array(
          oneOf(
            prop.string(),
            recordOf(
              { value: prop.string(), label: prop.string() },
              { keywords: arrayOf(prop.string()), disabled: prop.boolean() }
            ),
            recordOf({ type: literal("separator") }, {}),
            recordOf(
              {
                type: literal("group"),
                items: arrayOf(
                  oneOf(
                    prop.string(),
                    recordOf(
                      { value: prop.string(), label: prop.string() },
                      {
                        keywords: arrayOf(prop.string()),
                        disabled: prop.boolean(),
                      }
                    )
                  )
                ),
              },
              { label: prop.string() }
            )
          )
        )
      ),
      loop: flag,
      modal: modalSchema,
      onHighlight: onHighlightSchema,
      onLoadMore: onLoadMoreSchema,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      onSubmit: onValueChangeSchema2,
      onValueChange: onValueChangeSchema2,
      open: flag,
      openOnFocus: flag,
      presentation: presentationSchema,
      readOnly: flag,
      required: flag,
      status: statusSchema,
      submitOnSelect: flag,
      value: text,
    },
  }),
  AutocompleteArrow: part(AutocompleteArrow, {
    children: false,
    within: ["AutocompleteContent"],
    props: common,
  }),
  AutocompleteClear: part(AutocompleteClear, {
    children: true,
    within: ["Autocomplete"],
    props: { ...common, keepMounted: flag },
  }),
  AutocompleteContent: part(AutocompleteContent, {
    children: true,
    within: ["Autocomplete"],
    props: {
      ...common,
      align: alignSchema,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      keepMounted: flag,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  AutocompleteEmpty: part(AutocompleteEmpty, {
    children: true,
    within: ["AutocompleteContent"],
    props: common,
  }),
  AutocompleteGroup: part(AutocompleteGroup, {
    children: true,
    within: ["AutocompleteContent"],
    props: common,
  }),
  AutocompleteGroupLabel: part(AutocompleteGroupLabel, {
    children: true,
    within: ["AutocompleteGroup"],
    props: { ...common, group: text },
  }),
  AutocompleteInput: part(AutocompleteInput, {
    children: false,
    within: ["Autocomplete"],
    props: {
      ...common,
      autoComplete: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      required: flag,
      spellCheck: spellCheckSchema,
    },
  }),
  AutocompleteItem: part(AutocompleteItem, {
    children: true,
    within: ["AutocompleteContent"],
    props: {
      ...common,
      disabled: flag,
      index: number,
      keywords: strings,
      label: text,
      value: valueSchema,
    },
  }),
  AutocompleteItemIcon: part(AutocompleteItemIcon, {
    children: true,
    within: ["AutocompleteItem"],
    props: { ...common, item: text, mirror: flag },
  }),
  AutocompleteItemText: part(AutocompleteItemText, {
    children: true,
    within: ["AutocompleteItem"],
    props: common,
  }),
  AutocompleteItems: part(AutocompleteItems, {
    children: false,
    within: ["AutocompleteContent"],
    props: {
      items: prop.array(
        oneOf(
          prop.string(),
          recordOf(
            { value: prop.string(), label: prop.string() },
            { keywords: arrayOf(prop.string()), disabled: prop.boolean() }
          ),
          recordOf({ type: literal("separator") }, {}),
          recordOf(
            {
              type: literal("group"),
              items: arrayOf(
                oneOf(
                  prop.string(),
                  recordOf(
                    { value: prop.string(), label: prop.string() },
                    {
                      keywords: arrayOf(prop.string()),
                      disabled: prop.boolean(),
                    }
                  )
                )
              ),
            },
            { label: prop.string() }
          )
        )
      ),
    },
  }),
  AutocompleteLabel: part(AutocompleteLabel, {
    children: true,
    within: ["Autocomplete"],
    props: common,
  }),
  AutocompleteList: part(AutocompleteList, {
    children: true,
    within: ["AutocompleteContent"],
    props: common,
  }),
  AutocompleteSeparator: part(AutocompleteSeparator, {
    children: false,
    within: ["AutocompleteContent"],
    props: common,
  }),
  AutocompleteStatus: part(AutocompleteStatus, {
    children: true,
    within: ["AutocompleteContent"],
    props: common,
  }),
  AutocompleteTrigger: part(AutocompleteTrigger, {
    children: true,
    within: ["Autocomplete"],
    props: common,
  }),
  Avatar: part(Avatar, {
    children: true,
    props: {
      ...common,
      fallbackDelay: number,
      onLoadingStatusChange: prop.optional(
        prop.action(prop.enum(["error", "idle", "loaded", "loading"]))
      ),
    },
  }),
  AvatarFallback: part(AvatarFallback, {
    children: true,
    within: ["Avatar"],
    props: { ...common, delay: number },
  }),
  AvatarImage: part(AvatarImage, {
    children: false,
    within: ["Avatar"],
    props: {
      ...common,
      alt: text,
      decoding: prop.optional(prop.enum(["sync", "async", "auto"])),
      height: number,
      loading: prop.optional(prop.enum(["eager", "lazy"])),
      src: prop.optional(prop.safeUrl({ schemes: [] })),
      width: number,
    },
  }),
  Button: part(Button, {
    children: true,
    props: {
      ...common,
      disabled: flag,
      focusableWhenDisabled: flag,
      onClick: onLoadMoreSchema,
      pendingAnnouncement: text,
      type: prop.optional(prop.enum(["button", "reset", "submit"])),
    },
  }),
  Calendar: part(Calendar, {
    children: true,
    props: {
      ...common,
      allowUnavailable: flag,
      defaultMonth: text,
      defaultValue: prop.optional(
        prop.nullable(
          oneOf(
            prop.string(),
            arrayOf(prop.string()),
            tuple(prop.string(), prop.string())
          )
        )
      ),
      deselectable: flag,
      disabled: flag,
      fixedWeeks: flag,
      locale: text,
      max: text,
      maxDays: number,
      min: text,
      minDays: number,
      mode: prop.optional(prop.enum(["multiple", "range", "single"])),
      month: text,
      monthFormat: weekdayFormatSchema,
      months: prop.optional(integer(1, 12)),
      onAnchorChange: onHighlightSchema,
      onFocusedChange: onValueChangeSchema2,
      onMonthChange: onValueChangeSchema2,
      onValueChange: prop.optional(
        prop.action(
          prop.nullable(
            oneOf(
              prop.string(),
              arrayOf(prop.string()),
              tuple(prop.string(), prop.string())
            )
          )
        )
      ),
      pageBy: prop.optional(prop.enum(["month", "page"])),
      readOnly: flag,
      showOutsideDays: flag,
      timeZone: text,
      today: text,
      unavailable: prop.optional(
        oneOf(
          prop.string(),
          recordOf({ from: prop.string(), to: prop.string() }, {}),
          recordOf({ weekday: arrayOf(prop.number()) }, {}),
          recordOf({ before: prop.string() }, {}),
          recordOf({ after: prop.string() }, {}),
          arrayOf(
            oneOf(
              prop.string(),
              recordOf({ from: prop.string(), to: prop.string() }, {}),
              recordOf({ weekday: arrayOf(prop.number()) }, {}),
              recordOf({ before: prop.string() }, {}),
              recordOf({ after: prop.string() }, {})
            )
          )
        )
      ),
      value: prop.optional(
        prop.nullable(
          oneOf(
            prop.string(),
            arrayOf(prop.string()),
            tuple(prop.string(), prop.string())
          )
        )
      ),
      weekStartsOn: number,
      weekdayFormat: weekdayFormatSchema,
    },
  }),
  CalendarDay: part(CalendarDay, {
    children: true,
    within: ["CalendarGrid"],
    props: { ...common, value: valueSchema },
  }),
  CalendarGrid: part(CalendarGrid, {
    children: true,
    within: ["Calendar", "DatePickerContent"],
    props: { ...common, offset: number },
  }),
  CalendarHeading: part(CalendarHeading, {
    children: true,
    within: ["Calendar", "DatePickerContent"],
    props: common,
  }),
  CalendarMonthSelect: part(CalendarMonthSelect, {
    children: false,
    within: ["Calendar", "DatePickerContent"],
    props: common,
  }),
  CalendarNext: part(CalendarNext, {
    children: true,
    within: ["Calendar", "DatePickerContent"],
    props: common,
  }),
  CalendarPrevious: part(CalendarPrevious, {
    children: true,
    within: ["Calendar", "DatePickerContent"],
    props: common,
  }),
  CalendarWeekday: part(CalendarWeekday, {
    children: true,
    within: ["CalendarGrid"],
    props: { ...common, index: indexSchema },
  }),
  CalendarWeekdays: part(CalendarWeekdays, {
    children: false,
    within: ["CalendarGrid"],
    props: common,
  }),
  CalendarWeeks: part(CalendarWeeks, {
    children: false,
    within: ["CalendarGrid"],
    props: common,
  }),
  CalendarYearSelect: part(CalendarYearSelect, {
    children: false,
    within: ["Calendar", "DatePickerContent"],
    props: common,
  }),
  Carousel: part(Carousel, {
    children: true,
    props: {
      ...common,
      align: alignSchema,
      defaultPage: number,
      defaultPlaying: flag,
      disabled: flag,
      drag: flag,
      dragFree: flag,
      interval: prop.optional(integer(1, 2147483647)),
      loop: flag,
      onPageChange: prop.optional(prop.action(prop.number())),
      onPageChangeComplete: prop.optional(prop.action(prop.number())),
      onPlayingChange: onOpenChangeSchema,
      orientation: orientationSchema,
      page: number,
      playing: flag,
      skipSnaps: flag,
      slidesPerPage: prop.optional(oneOf(prop.number(), prop.enum(["auto"]))),
    },
  }),
  CarouselContent: part(CarouselContent, {
    children: true,
    within: ["CarouselViewport"],
    props: common,
  }),
  CarouselIndicator: part(CarouselIndicator, {
    children: true,
    within: ["CarouselIndicatorGroup"],
    props: { ...common, page: number },
  }),
  CarouselIndicatorGroup: part(CarouselIndicatorGroup, {
    children: true,
    within: ["Carousel"],
    props: common,
  }),
  CarouselItem: part(CarouselItem, {
    children: true,
    within: ["CarouselContent"],
    props: common,
  }),
  CarouselNext: part(CarouselNext, {
    children: true,
    within: ["Carousel"],
    props: common,
  }),
  CarouselPlayToggle: part(CarouselPlayToggle, {
    children: true,
    within: ["Carousel"],
    props: common,
  }),
  CarouselPrevious: part(CarouselPrevious, {
    children: true,
    within: ["Carousel"],
    props: common,
  }),
  CarouselViewport: part(CarouselViewport, {
    children: true,
    within: ["Carousel"],
    props: common,
  }),
  Checkbox: part(Checkbox, {
    children: true,
    props: {
      ...common,
      checked: prop.optional(
        oneOf(prop.enum(["indeterminate"]), prop.boolean())
      ),
      defaultChecked: prop.optional(
        oneOf(prop.enum(["indeterminate"]), prop.boolean())
      ),
      disabled: flag,
      onCheckedChange: prop.optional(
        prop.action(oneOf(prop.boolean(), prop.enum(["indeterminate"])))
      ),
      parent: flag,
      readOnly: flag,
      required: flag,
      value: text,
    },
  }),
  CheckboxGroup: part(CheckboxGroup, {
    children: true,
    props: {
      ...common,
      allValues: strings,
      defaultValue: strings,
      disabled: flag,
      onValueChange: onValueChangeSchema,
      readOnly: flag,
      required: flag,
      value: strings,
    },
  }),
  CheckboxIndicator: part(CheckboxIndicator, {
    children: true,
    within: ["Checkbox"],
    props: { ...common, keepMounted: flag },
  }),
  Collapsible: part(Collapsible, {
    children: true,
    props: {
      ...common,
      defaultOpen: flag,
      disabled: flag,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      open: flag,
    },
  }),
  CollapsiblePanel: part(CollapsiblePanel, {
    children: true,
    within: ["Collapsible"],
    props: { ...common, hiddenUntilFound: flag, keepMounted: flag },
  }),
  CollapsibleTrigger: part(CollapsibleTrigger, {
    children: true,
    within: ["Collapsible"],
    props: common,
  }),
  ColorPicker: part(ColorPicker, {
    children: true,
    props: {
      ...common,
      defaultValue: text,
      disabled: flag,
      format: prop.optional(
        prop.enum([
          "display-p3",
          "hex",
          "hsl",
          "hwb",
          "lab",
          "lch",
          "oklab",
          "oklch",
          "srgb",
          "srgb-linear",
          "xyz-d50",
          "xyz-d65",
        ])
      ),
      gamut: prop.optional(oneOf(prop.enum(["p3", "srgb"]), literal(false))),
      onValueChange: onValueChangeSchema2,
      onValueCommit: onValueChangeSchema2,
      readOnly: flag,
      required: flag,
      space: prop.optional(prop.enum(["hsl", "hsv", "oklch", "srgb"])),
      value: text,
    },
  }),
  ColorPickerArea: part(ColorPickerArea, {
    children: true,
    within: ["ColorPicker"],
    props: { ...common, x: xSchema, y: xSchema },
  }),
  ColorPickerAreaCanvas: part(ColorPickerAreaCanvas, {
    children: false,
    within: ["ColorPickerArea"],
    props: { ...common, x: xSchema, y: xSchema },
  }),
  ColorPickerAreaThumb: part(ColorPickerAreaThumb, {
    children: true,
    within: ["ColorPickerArea"],
    props: { ...common, x: xSchema, y: xSchema },
  }),
  ColorPickerChannelInput: part(ColorPickerChannelInput, {
    children: false,
    within: ["ColorPicker"],
    props: {
      ...common,
      autoComplete: text,
      channel: xSchema,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      required: flag,
      spellCheck: spellCheckSchema,
    },
  }),
  ColorPickerInput: part(ColorPickerInput, {
    children: false,
    within: ["ColorPicker"],
    props: {
      ...common,
      autoComplete: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      required: flag,
      spellCheck: spellCheckSchema,
    },
  }),
  ColorPickerSlider: part(ColorPickerSlider, {
    children: true,
    within: ["ColorPicker"],
    props: { ...common, channel: xSchema, orientation: orientationSchema },
  }),
  ColorPickerSliderThumb: part(ColorPickerSliderThumb, {
    children: true,
    within: ["ColorPickerSlider"],
    props: { ...common, channel: xSchema, orientation: orientationSchema },
  }),
  ColorPickerSwatch: part(ColorPickerSwatch, {
    children: true,
    within: ["ColorPicker"],
    props: common,
  }),
  ColorPickerSwatchItem: part(ColorPickerSwatchItem, {
    children: true,
    within: ["ColorPickerSwatches"],
    props: { ...common, value: valueSchema },
  }),
  ColorPickerSwatches: part(ColorPickerSwatches, {
    children: true,
    within: ["ColorPicker"],
    props: common,
  }),
  Combobox: part(Combobox<string, boolean>, {
    children: true,
    props: {
      allowCustomValue: flag,
      autoHighlight: prop.optional(
        oneOf(prop.enum(["always", "selected"]), prop.boolean())
      ),
      defaultOpen: flag,
      defaultQuery: text,
      defaultValue: valueSchema2,
      disabled: flag,
      dismissible: flag,
      emptyItems: itemsSchema,
      filter: prop.optional(
        oneOf(prop.enum(["contains", "startsWith"]), literal(false))
      ),
      items: itemsSchema,
      keepQuery: flag,
      loop: flag,
      maxSelected: number,
      modal: modalSchema,
      multiple: flag,
      onHighlight: onHighlightSchema,
      onLoadMore: onLoadMoreSchema,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      onQueryChange: onValueChangeSchema2,
      onValueChange: prop.optional(
        prop.action(prop.nullable(oneOf(arrayOf(prop.string()), prop.string())))
      ),
      open: flag,
      pendingAnnouncement: text,
      presentation: presentationSchema,
      query: text,
      readOnly: flag,
      required: flag,
      status: statusSchema,
      value: valueSchema2,
    },
  }),
  ComboboxArrow: part(ComboboxArrow, {
    children: false,
    within: ["ComboboxContent"],
    props: common,
  }),
  ComboboxChip: part(ComboboxChip, {
    children: true,
    within: ["ComboboxChips"],
    props: { ...common, value: valueSchema },
  }),
  ComboboxChipRemove: part(ComboboxChipRemove, {
    children: true,
    within: ["ComboboxChip"],
    props: common,
  }),
  ComboboxChips: part(ComboboxChips, {
    children: true,
    within: ["Combobox"],
    props: common,
  }),
  ComboboxChipsOverflow: part(ComboboxChipsOverflow, {
    children: true,
    within: ["ComboboxChips"],
    props: common,
  }),
  ComboboxClear: part(ComboboxClear, {
    children: true,
    within: ["Combobox"],
    props: { ...common, keepMounted: flag },
  }),
  ComboboxContent: part(ComboboxContent, {
    children: true,
    within: ["Combobox"],
    props: {
      ...common,
      align: alignSchema,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      keepMounted: flag,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  ComboboxCreate: part(ComboboxCreate, {
    children: true,
    within: ["ComboboxContent"],
    props: { ...common, minLength: number },
  }),
  ComboboxEmpty: part(ComboboxEmpty, {
    children: true,
    within: ["ComboboxContent"],
    props: common,
  }),
  ComboboxGroup: part(ComboboxGroup, {
    children: true,
    within: ["ComboboxContent"],
    props: common,
  }),
  ComboboxGroupLabel: part(ComboboxGroupLabel, {
    children: true,
    within: ["ComboboxGroup"],
    props: { ...common, group: text },
  }),
  ComboboxInput: part(ComboboxInput, {
    children: false,
    within: ["Combobox"],
    props: {
      ...common,
      autoComplete: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      required: flag,
      spellCheck: spellCheckSchema,
    },
  }),
  ComboboxItem: part(ComboboxItem, {
    children: true,
    within: ["ComboboxContent"],
    props: {
      ...common,
      disabled: flag,
      index: number,
      keywords: strings,
      label: text,
      value: valueSchema,
    },
  }),
  ComboboxItemIcon: part(ComboboxItemIcon, {
    children: true,
    within: ["ComboboxItem"],
    props: { ...common, mirror: flag },
  }),
  ComboboxItemIndicator: part(ComboboxItemIndicator, {
    children: true,
    within: ["ComboboxItem"],
    props: { ...common, item: text, keepMounted: flag },
  }),
  ComboboxItemText: part(ComboboxItemText, {
    children: true,
    within: ["ComboboxItem"],
    props: common,
  }),
  ComboboxItems: part(ComboboxItems, {
    children: false,
    within: ["ComboboxContent"],
    props: {
      items: prop.array(
        oneOf(
          prop.string(),
          recordOf({ type: literal("separator") }, {}),
          recordOf(
            { value: prop.string(), label: prop.string() },
            { keywords: arrayOf(prop.string()), disabled: prop.boolean() }
          ),
          recordOf(
            {
              type: literal("group"),
              items: arrayOf(
                oneOf(
                  prop.string(),
                  recordOf(
                    { value: prop.string(), label: prop.string() },
                    {
                      keywords: arrayOf(prop.string()),
                      disabled: prop.boolean(),
                    }
                  )
                )
              ),
            },
            { label: prop.string() }
          )
        )
      ),
    },
  }),
  ComboboxLabel: part(ComboboxLabel, {
    children: true,
    within: ["Combobox"],
    props: common,
  }),
  ComboboxList: part(ComboboxList, {
    children: true,
    within: ["ComboboxContent"],
    props: common,
  }),
  ComboboxSelectAll: part(ComboboxSelectAll, {
    children: true,
    within: ["ComboboxContent"],
    props: common,
  }),
  ComboboxSeparator: part(ComboboxSeparator, {
    children: false,
    within: ["ComboboxContent"],
    props: common,
  }),
  ComboboxStatus: part(ComboboxStatus, {
    children: true,
    within: ["ComboboxContent"],
    props: common,
  }),
  ComboboxTrigger: part(ComboboxTrigger, {
    children: true,
    within: ["Combobox"],
    props: common,
  }),
  ComboboxValue: part(ComboboxValue, {
    children: true,
    within: ["Combobox"],
    props: { maxLabels: number },
  }),
  ComboboxValueIcon: part(ComboboxValueIcon, {
    children: false,
    within: ["ComboboxTrigger"],
    props: common,
  }),
  Command: part(Command, {
    children: true,
    props: {
      ...common,
      autoHighlight: flag,
      defaultPages: strings,
      defaultQuery: text,
      defaultValue: valueSchema3,
      emptyItems: prop.optional(
        prop.array(
          oneOf(
            prop.string(),
            recordOf({ type: literal("separator") }, {}),
            (value: unknown) => parseCommandDataItem(value),
            recordOf(
              {
                type: literal("group"),
                items: arrayOf(
                  oneOf(prop.string(), (value: unknown) =>
                    parseCommandDataItem(value)
                  )
                ),
              },
              { label: prop.string() }
            )
          )
        )
      ),
      filter: prop.optional(
        oneOf(prop.enum(["contains", "fuzzy", "startsWith"]), literal(false))
      ),
      items: prop.optional(
        prop.array(
          oneOf(
            prop.string(),
            recordOf({ type: literal("separator") }, {}),
            (value: unknown) => parseCommandDataItem(value),
            recordOf(
              {
                type: literal("group"),
                items: arrayOf(
                  oneOf(prop.string(), (value: unknown) =>
                    parseCommandDataItem(value)
                  )
                ),
              },
              { label: prop.string() }
            )
          )
        )
      ),
      loop: flag,
      onLoadMore: onLoadMoreSchema,
      onPagesChange: onValueChangeSchema,
      onQueryChange: onValueChangeSchema2,
      onValueChange: onHighlightSchema,
      pages: strings,
      pendingAnnouncement: text,
      query: text,
      status: statusSchema,
      value: valueSchema3,
    },
  }),
  CommandEmpty: part(CommandEmpty, {
    children: true,
    within: ["Command"],
    props: common,
  }),
  CommandGroup: part(CommandGroup, {
    children: true,
    within: ["Command"],
    props: common,
  }),
  CommandGroupLabel: part(CommandGroupLabel, {
    children: true,
    within: ["CommandGroup"],
    props: { ...common, group: text },
  }),
  CommandInput: part(CommandInput, {
    children: false,
    within: ["Command"],
    props: {
      ...common,
      autoComplete: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      readOnly: flag,
      required: flag,
      spellCheck: spellCheckSchema,
    },
  }),
  CommandItem: part(CommandItem, {
    children: true,
    within: ["Command"],
    props: {
      ...common,
      disabled: flag,
      index: number,
      keywords: strings,
      label: text,
      page: text,
      shortcut: text,
      value: text,
    },
  }),
  CommandItemIcon: part(CommandItemIcon, {
    children: true,
    within: ["CommandItem"],
    props: { ...common, item: text, mirror: flag },
  }),
  CommandItemText: part(CommandItemText, {
    children: true,
    within: ["CommandItem"],
    props: common,
  }),
  CommandItems: part(CommandItems, {
    children: false,
    within: ["Command"],
    props: {
      items: prop.array(
        oneOf(
          prop.string(),
          recordOf({ type: literal("separator") }, {}),
          (value: unknown) => parseCommandDataItem(value),
          recordOf(
            {
              type: literal("group"),
              items: arrayOf(
                oneOf(prop.string(), (value: unknown) =>
                  parseCommandDataItem(value)
                )
              ),
            },
            { label: prop.string() }
          )
        )
      ),
    },
  }),
  CommandList: part(CommandList, {
    children: true,
    within: ["Command"],
    props: common,
  }),
  CommandPage: part(CommandPage, {
    children: true,
    within: ["Command"],
    props: { value: text },
  }),
  CommandSeparator: part(CommandSeparator, {
    children: false,
    within: ["Command"],
    props: common,
  }),
  CommandShortcut: part(CommandShortcut, {
    children: true,
    within: ["CommandItem"],
    props: { ...common, shortcut: text },
  }),
  CommandStatus: part(CommandStatus, {
    children: true,
    within: ["Command"],
    props: common,
  }),
  DateInput: part(DateInput, {
    children: true,
    props: {
      ...common,
      defaultValue: valueSchema3,
      disabled: flag,
      granularity: prop.optional(
        prop.enum(["day", "hour", "minute", "second"])
      ),
      hourCycle: prop.optional(oneOf(literal(12), literal(24))),
      locale: text,
      max: text,
      min: text,
      onValueChange: onHighlightSchema,
      readOnly: flag,
      required: flag,
      unavailable: prop.optional(
        oneOf(
          prop.string(),
          recordOf({ from: prop.string(), to: prop.string() }, {}),
          recordOf({ weekday: arrayOf(prop.number()) }, {}),
          recordOf({ before: prop.string() }, {}),
          recordOf({ after: prop.string() }, {}),
          arrayOf(
            oneOf(
              prop.string(),
              recordOf({ from: prop.string(), to: prop.string() }, {}),
              recordOf({ weekday: arrayOf(prop.number()) }, {}),
              recordOf({ before: prop.string() }, {}),
              recordOf({ after: prop.string() }, {})
            )
          )
        )
      ),
      value: valueSchema3,
    },
  }),
  DateInputSegment: part(DateInputSegment, {
    children: true,
    within: ["DateInput"],
    props: {
      ...common,
      autoComplete: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      readOnly: flag,
      required: flag,
      segment: prop.object({
        key: prop.string(),
        type: prop.enum([
          "day",
          "dayPeriod",
          "hour",
          "literal",
          "minute",
          "month",
          "second",
          "year",
        ]),
        text: prop.string(),
        value: prop.nullable(prop.number()),
        min: prop.number(),
        max: prop.number(),
        empty: prop.boolean(),
        editable: prop.boolean(),
        label: prop.string(),
      }),
      spellCheck: spellCheckSchema,
    },
  }),
  DatePicker: part(DatePicker, {
    children: true,
    props: {
      ...common,
      allowUnavailable: flag,
      closeOnSelect: flag,
      defaultMonth: text,
      defaultOpen: flag,
      defaultValue: prop.optional(
        prop.nullable(oneOf(prop.string(), tuple(prop.string(), prop.string())))
      ),
      disabled: flag,
      dismissible: flag,
      endName: text,
      fixedWeeks: flag,
      locale: text,
      max: text,
      maxDays: number,
      min: text,
      minDays: number,
      mode: prop.optional(prop.enum(["range", "single"])),
      month: text,
      monthFormat: weekdayFormatSchema,
      months: number,
      onMonthChange: onValueChangeSchema2,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      onValueChange: prop.optional(
        prop.action(
          prop.nullable(
            oneOf(prop.string(), tuple(prop.string(), prop.string()))
          )
        )
      ),
      open: flag,
      pageBy: prop.optional(prop.enum(["month", "page"])),
      presentation: presentationSchema,
      readOnly: flag,
      required: flag,
      showOutsideDays: flag,
      startName: text,
      timeZone: text,
      today: text,
      unavailable: prop.optional(
        oneOf(
          prop.string(),
          recordOf({ from: prop.string(), to: prop.string() }, {}),
          recordOf({ weekday: arrayOf(prop.number()) }, {}),
          recordOf({ before: prop.string() }, {}),
          recordOf({ after: prop.string() }, {}),
          arrayOf(
            oneOf(
              prop.string(),
              recordOf({ from: prop.string(), to: prop.string() }, {}),
              recordOf({ weekday: arrayOf(prop.number()) }, {}),
              recordOf({ before: prop.string() }, {}),
              recordOf({ after: prop.string() }, {})
            )
          )
        )
      ),
      value: prop.optional(
        prop.nullable(oneOf(prop.string(), tuple(prop.string(), prop.string())))
      ),
      weekStartsOn: number,
      weekdayFormat: weekdayFormatSchema,
    },
  }),
  DatePickerClear: part(DatePickerClear, {
    children: true,
    within: ["DatePicker"],
    props: common,
  }),
  DatePickerContent: part(DatePickerContent, {
    children: true,
    within: ["DatePicker"],
    props: {
      ...common,
      align: alignSchema,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      keepMounted: flag,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  DatePickerHint: part(DatePickerHint, {
    children: true,
    within: ["DatePicker"],
    props: common,
  }),
  DatePickerInput: part(DatePickerInput, {
    children: false,
    within: ["DatePicker"],
    props: {
      ...common,
      autoComplete: text,
      disabled: flag,
      end: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      required: flag,
      spellCheck: spellCheckSchema,
    },
  }),
  DatePickerPreset: part(DatePickerPreset, {
    children: true,
    within: ["DatePicker"],
    props: {
      ...common,
      value: prop.nullable(
        oneOf(prop.string(), tuple(prop.string(), prop.string()))
      ),
    },
  }),
  DatePickerTrigger: part(DatePickerTrigger, {
    children: true,
    within: ["DatePicker"],
    props: common,
  }),
  Dialog: part(Dialog, {
    children: true,
    props: {
      closeOnOutsidePress: flag,
      defaultOpen: flag,
      dismissible: flag,
      modal: prop.optional(oneOf(prop.enum(["trap-focus"]), prop.boolean())),
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      open: flag,
      pendingAnnouncement: text,
      presentation: prop.optional(prop.enum(["auto", "dialog", "sheet"])),
    },
  }),
  DialogBackdrop: part(DialogBackdrop, {
    children: false,
    within: ["Dialog"],
    props: common,
  }),
  DialogClose: part(DialogClose, {
    children: true,
    within: ["DialogContent"],
    props: { ...common, value: text },
  }),
  DialogContent: part(DialogContent, {
    children: true,
    within: ["Dialog"],
    props: { ...common, inline: flag, keepMounted: flag },
  }),
  DialogDescription: part(DialogDescription, {
    children: true,
    within: ["DialogContent"],
    props: common,
  }),
  DialogShortcut: part(DialogShortcut, {
    children: true,
    within: ["DialogContent"],
    props: { ...common, shortcut: text },
  }),
  DialogTitle: part(DialogTitle, {
    children: true,
    within: ["DialogContent"],
    props: common,
  }),
  DialogTrigger: part(DialogTrigger, {
    children: true,
    within: ["Dialog"],
    props: {
      ...common,
      disabled: flag,
      focusableWhenDisabled: flag,
      shortcut: text,
    },
  }),
  Drawer: part(Drawer, {
    children: true,
    props: {
      closeOnOutsidePress: flag,
      defaultOpen: flag,
      defaultSnapPoint: prop.optional(
        oneOf(prop.number(), prop.enum(["content"]))
      ),
      dismissible: flag,
      driver: prop.optional(prop.enum(["auto", "pointer", "scroll-snap"])),
      expandOnScroll: flag,
      modal: prop.optional(oneOf(prop.enum(["trap-focus"]), prop.boolean())),
      modalAbove: prop.optional(oneOf(prop.number(), prop.enum(["content"]))),
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      onSnapPointChange: prop.optional(
        prop.action(oneOf(prop.number(), prop.enum(["content"])))
      ),
      open: flag,
      pendingAnnouncement: text,
      physics: prop.optional(
        prop.object({
          response: prop.optional(prop.number()),
          dampingRatio: prop.optional(prop.number()),
          momentumDampingRatio: prop.optional(prop.number()),
          projectionRate: prop.optional(prop.number()),
          minFlingVelocity: prop.optional(prop.number()),
          skipSnapPoints: prop.optional(prop.boolean()),
          rubberBand: prop.optional(prop.number()),
          rubberBandDimension: prop.optional(prop.nullable(prop.number())),
          touchSlop: prop.optional(prop.number()),
          mouseSlop: prop.optional(prop.number()),
          dim: prop.optional(prop.number()),
          velocityHorizon: prop.optional(prop.number()),
        })
      ),
      preventEdgeSwipe: flag,
      side: sideSchema,
      snapPoint: prop.optional(
        prop.nullable(oneOf(prop.number(), prop.enum(["content"])))
      ),
      snapPoints: prop.optional(
        prop.array(oneOf(prop.number(), prop.enum(["content"])))
      ),
      themeColor: flag,
    },
  }),
  DrawerBackdrop: part(DrawerBackdrop, {
    children: false,
    within: ["Drawer"],
    props: common,
  }),
  DrawerClose: part(DrawerClose, {
    children: true,
    within: ["DrawerContent"],
    props: { ...common, value: text },
  }),
  DrawerContent: part(DrawerContent, {
    children: true,
    within: ["Drawer"],
    props: { ...common, keepMounted: flag },
  }),
  DrawerDescription: part(DrawerDescription, {
    children: true,
    within: ["DrawerContent"],
    props: common,
  }),
  DrawerHandle: part(DrawerHandle, {
    children: true,
    within: ["DrawerContent"],
    props: common,
  }),
  DrawerOutlet: part(DrawerOutlet, {
    children: true,
    within: ["Drawer"],
    props: common,
  }),
  DrawerShortcut: part(DrawerShortcut, {
    children: true,
    within: ["DrawerContent"],
    props: { ...common, shortcut: text },
  }),
  DrawerTitle: part(DrawerTitle, {
    children: true,
    within: ["DrawerContent"],
    props: common,
  }),
  DrawerTrigger: part(DrawerTrigger, {
    children: true,
    within: ["Drawer"],
    props: {
      ...common,
      disabled: flag,
      focusableWhenDisabled: flag,
      shortcut: text,
    },
  }),
  Field: part(Field, {
    children: true,
    props: { ...common, disabled: flag, invalid: flag },
  }),
  FieldControl: part(FieldControl, {
    children: false,
    within: ["Field"],
    props: {
      ...common,
      autoComplete: text,
      defaultValue: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      readOnly: flag,
      required: flag,
      spellCheck: spellCheckSchema,
      type: inputType,
      value: text,
    },
  }),
  FieldDescription: part(FieldDescription, {
    children: true,
    within: ["Field", "FieldSet"],
    props: common,
  }),
  FieldError: part(FieldError, {
    children: true,
    within: ["Field"],
    props: {
      ...common,
      match: prop.optional(
        oneOf(
          prop.enum([
            "badInput",
            "customError",
            "patternMismatch",
            "rangeOverflow",
            "rangeUnderflow",
            "stepMismatch",
            "tooLong",
            "tooShort",
            "typeMismatch",
            "valueMissing",
          ]),
          prop.boolean()
        )
      ),
    },
  }),
  FieldGroup: part(FieldGroup, { children: true, props: common }),
  FieldLabel: part(FieldLabel, {
    children: true,
    within: ["Field"],
    props: common,
  }),
  FieldLegend: part(FieldLegend, {
    children: true,
    within: ["FieldSet"],
    props: common,
  }),
  FieldSet: part(FieldSet, {
    children: true,
    props: { ...common, disabled: flag },
  }),
  FileInput: part(FileInput, {
    children: true,
    props: {
      ...common,
      accept: prop.optional(oneOf(prop.string(), arrayOf(prop.string()))),
      directory: flag,
      disabled: flag,
      maxFiles: number,
      maxSize: number,
      minSize: number,
      multiple: flag,
      required: flag,
    },
  }),
  FileInputDropzone: part(FileInputDropzone, {
    children: true,
    within: ["FileInput"],
    props: common,
  }),
  FileInputItem: part(FileInputItem, {
    children: true,
    within: ["FileInputList"],
    props: common,
  }),
  FileInputItemRemove: part(FileInputItemRemove, {
    children: true,
    within: ["FileInputItem"],
    props: common,
  }),
  FileInputList: part(FileInputList, {
    children: true,
    within: ["FileInput"],
    props: common,
  }),
  FileInputTrigger: part(FileInputTrigger, {
    children: true,
    within: ["FileInput"],
    props: common,
  }),
  HoverCard: part(HoverCard, {
    children: true,
    props: {
      closeDelay: number,
      defaultOpen: flag,
      delay: number,
      disabled: flag,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      open: flag,
    },
  }),
  HoverCardArrow: part(HoverCardArrow, {
    children: false,
    within: ["HoverCardContent"],
    props: common,
  }),
  HoverCardContent: part(HoverCardContent, {
    children: true,
    within: ["HoverCard"],
    props: {
      ...common,
      align: alignSchema,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      keepMounted: flag,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  HoverCardTrigger: part(HoverCardTrigger, {
    children: true,
    within: ["HoverCard"],
    props: { ...common, href: hrefSchema },
  }),
  ImageCropper: part(ImageCropper, {
    children: true,
    props: {
      ...common,
      aspectRatio: number,
      crop: prop.optional(
        prop.object({
          x: prop.number(),
          y: prop.number(),
          width: prop.number(),
          height: prop.number(),
          rotation: prop.optional(
            oneOf(literal(0), literal(90), literal(180), literal(270))
          ),
          flipX: prop.optional(prop.boolean()),
          flipY: prop.optional(prop.boolean()),
        })
      ),
      defaultCrop: prop.optional(
        prop.object({
          x: prop.number(),
          y: prop.number(),
          width: prop.number(),
          height: prop.number(),
          rotation: prop.optional(
            oneOf(literal(0), literal(90), literal(180), literal(270))
          ),
          flipX: prop.optional(prop.boolean()),
          flipY: prop.optional(prop.boolean()),
        })
      ),
      disabled: flag,
      maxZoom: number,
      minHeight: number,
      minWidth: number,
      mode: prop.optional(prop.enum(["box", "frame"])),
      onCropChange: prop.optional(
        prop.action(
          prop.object({
            x: prop.number(),
            y: prop.number(),
            width: prop.number(),
            height: prop.number(),
            rotation: oneOf(
              literal(0),
              literal(90),
              literal(180),
              literal(270)
            ),
            flipX: prop.boolean(),
            flipY: prop.boolean(),
          })
        )
      ),
      onCropCommit: prop.optional(
        prop.action(
          prop.object({
            x: prop.number(),
            y: prop.number(),
            width: prop.number(),
            height: prop.number(),
            rotation: oneOf(
              literal(0),
              literal(90),
              literal(180),
              literal(270)
            ),
            flipX: prop.boolean(),
            flipY: prop.boolean(),
          })
        )
      ),
      shape: prop.optional(prop.enum(["circle", "rectangle"])),
      src: prop.optional(prop.safeUrl({ schemes: [] })),
    },
  }),
  ImageCropperFlip: part(ImageCropperFlip, {
    children: true,
    within: ["ImageCropper"],
    props: { ...common, direction: orientationSchema },
  }),
  ImageCropperGrid: part(ImageCropperGrid, {
    children: true,
    within: ["ImageCropperSelection"],
    props: common,
  }),
  ImageCropperHandle: part(ImageCropperHandle, {
    children: true,
    within: ["ImageCropperViewport"],
    props: {
      ...common,
      position: prop.enum(["e", "n", "ne", "nw", "s", "se", "sw", "w"]),
    },
  }),
  ImageCropperImage: part(ImageCropperImage, {
    children: false,
    within: ["ImageCropperViewport"],
    props: common,
  }),
  ImageCropperRotate: part(ImageCropperRotate, {
    children: true,
    within: ["ImageCropper"],
    props: common,
  }),
  ImageCropperSelection: part(ImageCropperSelection, {
    children: true,
    within: ["ImageCropperViewport"],
    props: common,
  }),
  ImageCropperViewport: part(ImageCropperViewport, {
    children: true,
    within: ["ImageCropper"],
    props: common,
  }),
  ImageCropperZoom: part(ImageCropperZoom, {
    children: false,
    within: ["ImageCropper"],
    props: {
      ...common,
      autoComplete: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      readOnly: flag,
      required: flag,
      spellCheck: spellCheckSchema,
    },
  }),
  Input: part(Input, {
    children: false,
    props: {
      ...common,
      autoComplete: text,
      defaultValue: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      onValueChange: onValueChangeSchema2,
      placeholder: text,
      readOnly: flag,
      required: flag,
      spellCheck: spellCheckSchema,
      type: inputType,
      value: text,
    },
  }),
  InputClear: part(InputClear, {
    children: true,
    within: ["InputGroup"],
    props: common,
  }),
  InputGroup: part(InputGroup, { children: true, props: common }),
  Label: part(Label, { children: true, props: common }),
  Listbox: part(Listbox<string, boolean>, {
    children: true,
    props: {
      ...common,
      activation: prop.optional(prop.enum(["automatic", "manual"])),
      defaultValue: valueSchema2,
      deselectable: flag,
      disabled: flag,
      items: itemsSchema,
      keepInView: flag,
      loop: flag,
      multiple: flag,
      onHighlight: onHighlightSchema,
      onValueChange: prop.optional(
        prop.action(prop.nullable(oneOf(arrayOf(prop.string()), prop.string())))
      ),
      orientation: orientationSchema,
      readOnly: flag,
      required: flag,
      value: valueSchema2,
      virtualFocus: flag,
    },
  }),
  ListboxGroup: part(ListboxGroup, {
    children: true,
    within: ["Listbox"],
    props: common,
  }),
  ListboxGroupLabel: part(ListboxGroupLabel, {
    children: true,
    within: ["ListboxGroup"],
    props: { ...common, group: text },
  }),
  ListboxItem: part(ListboxItem, {
    children: true,
    within: ["Listbox"],
    props: {
      ...common,
      disabled: flag,
      index: number,
      label: text,
      value: valueSchema,
    },
  }),
  ListboxItemIcon: part(ListboxItemIcon, {
    children: true,
    within: ["ListboxItem"],
    props: { ...common, item: text, mirror: flag },
  }),
  ListboxItemIndicator: part(ListboxItemIndicator, {
    children: true,
    within: ["ListboxItem"],
    props: { ...common, item: text, keepMounted: flag },
  }),
  ListboxItems: part(ListboxItems, {
    children: false,
    within: ["Listbox"],
    props: {
      items: prop.array(
        oneOf(
          prop.string(),
          recordOf({ type: literal("separator") }, {}),
          recordOf(
            { value: prop.string(), label: prop.string() },
            { keywords: arrayOf(prop.string()), disabled: prop.boolean() }
          ),
          recordOf(
            {
              type: literal("group"),
              items: arrayOf(
                oneOf(
                  prop.string(),
                  recordOf(
                    { value: prop.string(), label: prop.string() },
                    {
                      keywords: arrayOf(prop.string()),
                      disabled: prop.boolean(),
                    }
                  )
                )
              ),
            },
            { label: prop.string() }
          )
        )
      ),
    },
  }),
  ListboxSeparator: part(ListboxSeparator, {
    children: false,
    within: ["Listbox"],
    props: common,
  }),
  Menu: part(Menu, {
    children: true,
    props: {
      defaultOpen: flag,
      delay: number,
      dismissible: flag,
      itemShortcuts: flag,
      items: prop.optional(
        prop.array(
          oneOf(
            prop.string(),
            recordOf({ type: literal("separator") }, {}),
            recordOf(
              { value: prop.string(), label: prop.string() },
              {
                keywords: arrayOf(prop.string()),
                disabled: prop.boolean(),
                type: prop.enum(["item"]),
                closeOnSelect: prop.boolean(),
                shortcut: prop.string(),
                destructive: prop.boolean(),
              }
            ),
            (value: unknown) => parseRecord(value),
            recordOf(
              {
                type: literal("checkbox"),
                value: prop.string(),
                label: prop.string(),
              },
              {
                closeOnSelect: prop.boolean(),
                checked: prop.boolean(),
                defaultChecked: prop.boolean(),
                disabled: prop.boolean(),
              }
            ),
            recordOf(
              {
                type: literal("radio-group"),
                name: prop.string(),
                items: arrayOf(
                  recordOf(
                    { value: prop.string(), label: prop.string() },
                    { disabled: prop.boolean() }
                  )
                ),
              },
              {
                label: prop.string(),
                value: oneOf(literal(null), prop.string()),
                defaultValue: oneOf(literal(null), prop.string()),
              }
            ),
            (value: unknown) => parseRecord2(value)
          )
        )
      ),
      loop: flag,
      modal: modalSchema,
      onAction: onValueChangeSchema2,
      onCheckedChange: onOpenChangeSchema,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      onValueChange: onValueChangeSchema2,
      open: flag,
      pendingAnnouncement: text,
      presentation: presentationSchema,
    },
  }),
  MenuCheckboxItem: part(MenuCheckboxItem, {
    children: true,
    within: ["MenuContent", "MenuSubContent"],
    props: {
      ...common,
      checked: flag,
      closeOnSelect: flag,
      defaultChecked: flag,
      disabled: flag,
      label: text,
      onCheckedChange: onOpenChangeSchema,
      value: valueSchema,
    },
  }),
  MenuContent: part(MenuContent, {
    children: true,
    within: ["Menu"],
    props: {
      ...common,
      align: alignSchema,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      keepMounted: flag,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  MenuContextTrigger: part(MenuContextTrigger, {
    children: true,
    within: ["Menu"],
    props: { ...common, disabled: flag },
  }),
  MenuGroup: part(MenuGroup, {
    children: true,
    within: ["MenuContent", "MenuSubContent"],
    props: common,
  }),
  MenuGroupLabel: part(MenuGroupLabel, {
    children: true,
    within: ["MenuGroup"],
    props: common,
  }),
  MenuItem: part(MenuItem, {
    children: true,
    within: ["MenuContent", "MenuSubContent"],
    props: {
      ...common,
      closeOnSelect: flag,
      destructive: flag,
      disabled: flag,
      label: text,
      onSelect: onLoadMoreSchema,
      shortcut: text,
      value: text,
    },
  }),
  MenuItemIcon: part(MenuItemIcon, {
    children: true,
    within: ["MenuItem", "MenuCheckboxItem", "MenuRadioItem"],
    props: { ...common, mirror: flag },
  }),
  MenuItemIndicator: part(MenuItemIndicator, {
    children: true,
    within: ["MenuCheckboxItem", "MenuRadioItem"],
    props: { ...common, keepMounted: flag },
  }),
  MenuItems: part(MenuItems, {
    children: false,
    within: ["MenuContent", "MenuSubContent"],
    props: {
      items: prop.array(
        oneOf(
          prop.string(),
          recordOf({ type: literal("separator") }, {}),
          recordOf(
            { value: prop.string(), label: prop.string() },
            {
              keywords: arrayOf(prop.string()),
              disabled: prop.boolean(),
              type: prop.enum(["item"]),
              closeOnSelect: prop.boolean(),
              shortcut: prop.string(),
              destructive: prop.boolean(),
            }
          ),
          (value: unknown) => parseRecord(value),
          recordOf(
            {
              type: literal("checkbox"),
              value: prop.string(),
              label: prop.string(),
            },
            {
              closeOnSelect: prop.boolean(),
              checked: prop.boolean(),
              defaultChecked: prop.boolean(),
              disabled: prop.boolean(),
            }
          ),
          recordOf(
            {
              type: literal("radio-group"),
              name: prop.string(),
              items: arrayOf(
                recordOf(
                  { value: prop.string(), label: prop.string() },
                  { disabled: prop.boolean() }
                )
              ),
            },
            {
              label: prop.string(),
              value: oneOf(literal(null), prop.string()),
              defaultValue: oneOf(literal(null), prop.string()),
            }
          ),
          (value: unknown) => parseRecord2(value)
        )
      ),
    },
  }),
  MenuRadioGroup: part(MenuRadioGroup, {
    children: true,
    within: ["MenuContent", "MenuSubContent"],
    props: {
      ...common,
      defaultValue: valueSchema3,
      onValueChange: onValueChangeSchema2,
      value: valueSchema3,
    },
  }),
  MenuRadioItem: part(MenuRadioItem, {
    children: true,
    within: ["MenuRadioGroup"],
    props: {
      ...common,
      closeOnSelect: flag,
      disabled: flag,
      label: text,
      value: valueSchema,
    },
  }),
  MenuSeparator: part(MenuSeparator, {
    children: false,
    within: ["MenuContent", "MenuSubContent"],
    props: common,
  }),
  MenuShortcut: part(MenuShortcut, {
    children: true,
    within: ["MenuItem", "MenuCheckboxItem", "MenuRadioItem"],
    props: common,
  }),
  MenuSub: part(MenuSub, {
    children: true,
    within: ["MenuContent", "MenuSubContent"],
    props: {
      defaultOpen: flag,
      delay: number,
      loop: flag,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      open: flag,
    },
  }),
  MenuSubContent: part(MenuSubContent, {
    children: true,
    within: ["MenuSub"],
    props: {
      ...common,
      align: alignSchema,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      keepMounted: flag,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  MenuSubTrigger: part(MenuSubTrigger, {
    children: true,
    within: ["MenuSub"],
    props: { ...common, disabled: flag },
  }),
  MenuTrigger: part(MenuTrigger, {
    children: true,
    within: ["Menu"],
    props: {
      ...common,
      disabled: flag,
      focusableWhenDisabled: flag,
      shortcut: text,
    },
  }),
  Menubar: part(Menubar, {
    children: true,
    props: {
      ...common,
      disabled: flag,
      loop: flag,
      modal: modalSchema,
      orientation: orientationSchema,
    },
  }),
  Meter: part(Meter, {
    children: true,
    props: {
      ...common,
      locale: text,
      max: number,
      min: number,
      value: indexSchema,
    },
  }),
  MeterIndicator: part(MeterIndicator, {
    children: false,
    within: ["MeterTrack"],
    props: common,
  }),
  MeterLabel: part(MeterLabel, {
    children: true,
    within: ["Meter"],
    props: common,
  }),
  MeterTrack: part(MeterTrack, {
    children: true,
    within: ["Meter"],
    props: common,
  }),
  MeterValue: part(MeterValue, {
    children: true,
    within: ["Meter"],
    props: common,
  }),
  NavigationMenu: part(NavigationMenu, {
    children: true,
    props: {
      ...common,
      closeDelay: number,
      closeOnSelect: flag,
      defaultValue: valueSchema3,
      delay: number,
      onOpenChangeComplete: onOpenChangeSchema,
      onValueChange: onHighlightSchema,
      openOnHover: flag,
      orientation: orientationSchema,
      value: valueSchema3,
    },
  }),
  NavigationMenuContent: part(NavigationMenuContent, {
    children: true,
    within: ["NavigationMenuItem"],
    props: {
      ...common,
      align: alignSchema,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      hiddenUntilFound: flag,
      keepMounted: flag,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  NavigationMenuIndicator: part(NavigationMenuIndicator, {
    children: false,
    within: ["NavigationMenu"],
    props: { ...common, followHover: flag },
  }),
  NavigationMenuItem: part(NavigationMenuItem, {
    children: true,
    within: ["NavigationMenuList"],
    props: { ...common, value: text },
  }),
  NavigationMenuLink: part(NavigationMenuLink, {
    children: true,
    within: ["NavigationMenuContent"],
    props: { ...common, closeOnSelect: flag, current: flag, href: hrefSchema },
  }),
  NavigationMenuLinkIcon: part(NavigationMenuLinkIcon, {
    children: false,
    within: ["NavigationMenuLink"],
    props: { ...common, item: text, mirror: flag },
  }),
  NavigationMenuList: part(NavigationMenuList, {
    children: true,
    within: ["NavigationMenu"],
    props: common,
  }),
  NavigationMenuTrigger: part(NavigationMenuTrigger, {
    children: true,
    within: ["NavigationMenuItem"],
    props: { ...common, disabled: flag, value: text },
  }),
  NavigationMenuViewport: part(NavigationMenuViewport, {
    children: true,
    within: ["NavigationMenu"],
    props: {
      ...common,
      align: alignSchema,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  NumberInput: part(NumberInput, {
    children: true,
    props: {
      ...common,
      defaultValue: valueSchema4,
      disabled: flag,
      largeStep: number,
      locale: text,
      max: number,
      min: number,
      onValueChange: prop.optional(prop.action(prop.nullable(prop.number()))),
      onValueCommit: prop.optional(prop.action(prop.nullable(prop.number()))),
      readOnly: flag,
      required: flag,
      smallStep: number,
      step: number,
      value: valueSchema4,
      wheel: flag,
    },
  }),
  NumberInputControl: part(NumberInputControl, {
    children: false,
    within: ["NumberInput"],
    props: {
      ...common,
      autoComplete: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      required: flag,
      spellCheck: spellCheckSchema,
    },
  }),
  NumberInputDecrement: part(NumberInputDecrement, {
    children: true,
    within: ["NumberInput"],
    props: { ...common, disabled: flag },
  }),
  NumberInputGroup: part(NumberInputGroup, {
    children: true,
    within: ["NumberInput"],
    props: common,
  }),
  NumberInputIncrement: part(NumberInputIncrement, {
    children: true,
    within: ["NumberInput"],
    props: { ...common, disabled: flag },
  }),
  NumberInputScrubArea: part(NumberInputScrubArea, {
    children: true,
    within: ["NumberInput"],
    props: { ...common, orientation: orientationSchema, pixelsPerStep: number },
  }),
  NumberInputScrubAreaCursor: part(NumberInputScrubAreaCursor, {
    children: true,
    within: ["NumberInputScrubArea"],
    props: common,
  }),
  OTPInput: part(OTPInput, {
    children: true,
    props: {
      ...common,
      autoComplete: text,
      defaultValue: text,
      disabled: flag,
      inputMode: prop.optional(
        prop.enum(["decimal", "none", "numeric", "tel", "text"])
      ),
      maxLength: prop.optional(integer(1, 64)),
      onValueChange: onValueChangeSchema2,
      onValueCommit: onValueChangeSchema2,
      pattern: prop.optional(prop.enum(["alphanumeric", "digits", "letters"])),
      readOnly: flag,
      required: flag,
      textAlign: alignSchema,
      value: text,
    },
  }),
  OTPInputGroup: part(OTPInputGroup, {
    children: true,
    within: ["OTPInput"],
    props: common,
  }),
  OTPInputSeparator: part(OTPInputSeparator, {
    children: true,
    within: ["OTPInput"],
    props: common,
  }),
  OTPInputSlot: part(OTPInputSlot, {
    children: false,
    within: ["OTPInput"],
    props: { ...common, index: indexSchema },
  }),
  Pagination: part(Pagination, {
    children: true,
    props: {
      ...common,
      boundaries: prop.optional(integer(0, 100)),
      defaultPage: number,
      disabled: flag,
      onPageChange: prop.optional(prop.action(prop.number())),
      page: number,
      pageCount: number,
      pageSize: number,
      siblings: prop.optional(integer(0, 100)),
      total: number,
    },
  }),
  PaginationEllipsis: part(PaginationEllipsis, {
    children: true,
    within: ["Pagination"],
    props: common,
  }),
  PaginationFirst: part(PaginationFirst, {
    children: true,
    within: ["Pagination"],
    props: { ...common, href: hrefSchema },
  }),
  PaginationItem: part(PaginationItem, {
    children: true,
    within: ["Pagination"],
    props: common,
  }),
  PaginationLast: part(PaginationLast, {
    children: true,
    within: ["Pagination"],
    props: { ...common, href: hrefSchema },
  }),
  PaginationLink: part(PaginationLink, {
    children: true,
    within: ["Pagination"],
    props: { ...common, href: hrefSchema, page: indexSchema },
  }),
  PaginationList: part(PaginationList, {
    children: true,
    within: ["Pagination"],
    props: common,
  }),
  PaginationNext: part(PaginationNext, {
    children: true,
    within: ["Pagination"],
    props: { ...common, href: hrefSchema },
  }),
  PaginationPrevious: part(PaginationPrevious, {
    children: true,
    within: ["Pagination"],
    props: { ...common, href: hrefSchema },
  }),
  PasswordInput: part(PasswordInput, {
    children: true,
    props: {
      ...common,
      autoComplete: text,
      defaultValue: text,
      defaultVisible: flag,
      disabled: flag,
      onValueChange: onValueChangeSchema2,
      onVisibleChange: onOpenChangeSchema,
      readOnly: flag,
      required: flag,
      value: text,
      visible: flag,
    },
  }),
  PasswordInputControl: part(PasswordInputControl, {
    children: false,
    within: ["PasswordInput"],
    props: {
      ...common,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      spellCheck: spellCheckSchema,
    },
  }),
  PasswordInputToggle: part(PasswordInputToggle, {
    children: true,
    within: ["PasswordInput"],
    props: common,
  }),
  Popover: part(Popover, {
    children: true,
    props: {
      closeDelay: number,
      defaultOpen: flag,
      delay: number,
      dismissible: flag,
      modal: prop.optional(oneOf(prop.enum(["trap-focus"]), prop.boolean())),
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      open: flag,
      openOnHover: flag,
      presentation: presentationSchema,
    },
  }),
  PopoverArrow: part(PopoverArrow, {
    children: false,
    within: ["PopoverContent"],
    props: common,
  }),
  PopoverClose: part(PopoverClose, {
    children: true,
    within: ["PopoverContent"],
    props: common,
  }),
  PopoverContent: part(PopoverContent, {
    children: true,
    within: ["Popover"],
    props: {
      ...common,
      align: alignSchema,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      inline: flag,
      keepMounted: flag,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  PopoverDescription: part(PopoverDescription, {
    children: true,
    within: ["PopoverContent"],
    props: common,
  }),
  PopoverShortcut: part(PopoverShortcut, {
    children: true,
    within: ["PopoverContent"],
    props: { ...common, shortcut: text },
  }),
  PopoverTitle: part(PopoverTitle, {
    children: true,
    within: ["PopoverContent"],
    props: common,
  }),
  PopoverTrigger: part(PopoverTrigger, {
    children: true,
    within: ["Popover"],
    props: {
      ...common,
      disabled: flag,
      focusableWhenDisabled: flag,
      shortcut: text,
    },
  }),
  Progress: part(Progress, {
    children: true,
    props: {
      ...common,
      locale: text,
      max: number,
      min: number,
      value: valueSchema4,
    },
  }),
  ProgressIndicator: part(ProgressIndicator, {
    children: false,
    within: ["ProgressTrack"],
    props: common,
  }),
  ProgressLabel: part(ProgressLabel, {
    children: true,
    within: ["Progress"],
    props: common,
  }),
  ProgressTrack: part(ProgressTrack, {
    children: true,
    within: ["Progress"],
    props: common,
  }),
  ProgressValue: part(ProgressValue, {
    children: true,
    within: ["Progress"],
    props: common,
  }),
  Radio: part(Radio, {
    children: true,
    within: ["RadioGroup"],
    props: { ...common, disabled: flag, value: valueSchema },
  }),
  RadioGroup: part(RadioGroup, {
    children: true,
    props: {
      ...common,
      defaultValue: valueSchema3,
      disabled: flag,
      loop: flag,
      onValueChange: onHighlightSchema,
      readOnly: flag,
      required: flag,
      value: valueSchema3,
    },
  }),
  RadioIndicator: part(RadioIndicator, {
    children: true,
    within: ["Radio"],
    props: { ...common, keepMounted: flag, value: text },
  }),
  Rating: part(Rating, {
    children: { allowed: ["RatingItem"], max: 1 },
    props: {
      ...common,
      defaultValue: valueSchema4,
      deselectable: flag,
      disabled: flag,
      loop: flag,
      max: prop.optional(integer(1, 10)),
      onValueChange: prop.optional(prop.action(prop.nullable(prop.number()))),
      readOnly: flag,
      required: flag,
      step: prop.optional(oneOf(literal(1), literal(0.5))),
      value: valueSchema4,
    },
  }),
  RatingItem: part(RatingItem, {
    children: false,
    within: ["Rating"],
    props: common,
  }),
  Resizable: part(Resizable, {
    children: true,
    props: {
      ...common,
      defaultLayout: prop.optional(prop.array(prop.number())),
      disabled: flag,
      largeStep: number,
      layout: prop.optional(prop.array(prop.number())),
      onLayoutChange: prop.optional(prop.action(prop.array(prop.number()))),
      onLayoutCommit: prop.optional(prop.action(prop.array(prop.number()))),
      orientation: orientationSchema,
      step: number,
    },
  }),
  ResizableHandle: part(ResizableHandle, {
    children: true,
    within: ["Resizable"],
    props: { ...common, disabled: flag },
  }),
  ResizablePanel: part(ResizablePanel, {
    children: true,
    within: ["Resizable"],
    props: {
      ...common,
      collapsedSize: number,
      collapsible: flag,
      defaultSize: number,
      maxSize: number,
      minSize: number,
    },
  }),
  ScrollArea: part(ScrollArea, {
    children: true,
    props: {
      ...common,
      scrollHideDelay: number,
      stickToEnd: flag,
      type: prop.optional(prop.enum(["always", "auto", "hover", "scroll"])),
    },
  }),
  ScrollAreaContent: part(ScrollAreaContent, {
    children: true,
    within: ["ScrollAreaViewport"],
    props: common,
  }),
  ScrollAreaCorner: part(ScrollAreaCorner, {
    children: false,
    within: ["ScrollArea"],
    props: common,
  }),
  ScrollAreaScrollToEnd: part(ScrollAreaScrollToEnd, {
    children: true,
    within: ["ScrollArea"],
    props: common,
  }),
  ScrollAreaScrollbar: part(ScrollAreaScrollbar, {
    children: true,
    within: ["ScrollArea"],
    props: { ...common, orientation: orientationSchema },
  }),
  ScrollAreaThumb: part(ScrollAreaThumb, {
    children: true,
    within: ["ScrollAreaScrollbar"],
    props: common,
  }),
  ScrollAreaViewport: part(ScrollAreaViewport, {
    children: true,
    within: ["ScrollArea"],
    props: common,
  }),
  SegmentedControl: part(SegmentedControl, {
    children: true,
    props: {
      ...common,
      defaultValue: valueSchema3,
      disabled: flag,
      loop: flag,
      onValueChange: onHighlightSchema,
      orientation: orientationSchema,
      readOnly: flag,
      required: flag,
      value: valueSchema3,
    },
  }),
  SegmentedControlIndicator: part(SegmentedControlIndicator, {
    children: false,
    within: ["SegmentedControl"],
    props: { ...common, followHover: flag },
  }),
  SegmentedControlItem: part(SegmentedControlItem, {
    children: true,
    within: ["SegmentedControl"],
    props: { ...common, disabled: flag, value: valueSchema },
  }),
  Select: part(Select<string, boolean>, {
    children: true,
    props: {
      autoComplete: text,
      defaultOpen: flag,
      defaultQuery: text,
      defaultValue: valueSchema2,
      disabled: flag,
      dismissible: flag,
      emptyItems: itemsSchema,
      filter: prop.optional(
        oneOf(prop.enum(["contains", "startsWith"]), literal(false))
      ),
      items: itemsSchema,
      loop: flag,
      modal: modalSchema,
      multiple: flag,
      onHighlight: onHighlightSchema,
      onLoadMore: onLoadMoreSchema,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      onQueryChange: onValueChangeSchema2,
      onValueChange: prop.optional(
        prop.action(prop.nullable(oneOf(arrayOf(prop.string()), prop.string())))
      ),
      open: flag,
      placeholder: text,
      presentation: presentationSchema,
      query: text,
      readOnly: flag,
      required: flag,
      status: statusSchema,
      value: valueSchema2,
      virtualFocus: flag,
    },
  }),
  SelectArrow: part(SelectArrow, {
    children: false,
    within: ["SelectContent"],
    props: common,
  }),
  SelectClear: part(SelectClear, {
    children: true,
    within: ["Select"],
    props: { ...common, keepMounted: flag },
  }),
  SelectContent: part(SelectContent, {
    children: true,
    within: ["Select"],
    props: {
      ...common,
      align: alignSchema,
      alignItemWithTrigger: flag,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      keepMounted: flag,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  SelectEmpty: part(SelectEmpty, {
    children: true,
    within: ["SelectContent"],
    props: common,
  }),
  SelectGroup: part(SelectGroup, {
    children: true,
    within: ["SelectContent"],
    props: common,
  }),
  SelectGroupLabel: part(SelectGroupLabel, {
    children: true,
    within: ["SelectGroup"],
    props: { ...common, group: text },
  }),
  SelectInput: part(SelectInput, {
    children: false,
    within: ["SelectContent"],
    props: {
      ...common,
      autoComplete: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      readOnly: flag,
      required: flag,
      spellCheck: spellCheckSchema,
    },
  }),
  SelectItem: part(SelectItem, {
    children: true,
    within: ["SelectContent"],
    props: {
      ...common,
      disabled: flag,
      index: number,
      label: text,
      value: valueSchema,
    },
  }),
  SelectItemIcon: part(SelectItemIcon, {
    children: true,
    within: ["SelectItem"],
    props: { ...common, mirror: flag },
  }),
  SelectItemIndicator: part(SelectItemIndicator, {
    children: true,
    within: ["SelectItem"],
    props: { ...common, item: text, keepMounted: flag },
  }),
  SelectItemText: part(SelectItemText, {
    children: true,
    within: ["SelectItem"],
    props: common,
  }),
  SelectItems: part(SelectItems, {
    children: false,
    within: ["SelectContent"],
    props: {
      items: prop.array(
        oneOf(
          prop.string(),
          recordOf({ type: literal("separator") }, {}),
          recordOf(
            { value: prop.string(), label: prop.string() },
            { keywords: arrayOf(prop.string()), disabled: prop.boolean() }
          ),
          recordOf(
            {
              type: literal("group"),
              items: arrayOf(
                oneOf(
                  prop.string(),
                  recordOf(
                    { value: prop.string(), label: prop.string() },
                    {
                      keywords: arrayOf(prop.string()),
                      disabled: prop.boolean(),
                    }
                  )
                )
              ),
            },
            { label: prop.string() }
          )
        )
      ),
    },
  }),
  SelectLabel: part(SelectLabel, {
    children: true,
    within: ["Select"],
    props: common,
  }),
  SelectList: part(SelectList, {
    children: true,
    within: ["SelectContent"],
    props: common,
  }),
  SelectSelectAll: part(SelectSelectAll, {
    children: true,
    within: ["SelectContent"],
    props: common,
  }),
  SelectSeparator: part(SelectSeparator, {
    children: false,
    within: ["SelectContent"],
    props: common,
  }),
  SelectStatus: part(SelectStatus, {
    children: true,
    within: ["SelectContent"],
    props: common,
  }),
  SelectTrigger: part(SelectTrigger, {
    children: true,
    within: ["Select"],
    props: { ...common, disabled: flag },
  }),
  SelectValue: part(SelectValue, {
    children: true,
    within: ["SelectTrigger"],
    props: {
      ...common,
      inputMode: inputModeSchema,
      maxLabels: number,
      placeholder: text,
      spellCheck: spellCheckSchema,
    },
  }),
  SelectValueIcon: part(SelectValueIcon, {
    children: false,
    within: ["SelectTrigger"],
    props: common,
  }),
  Separator: part(Separator, {
    children: false,
    props: { ...common, decorative: flag, orientation: orientationSchema },
  }),
  Slider: part(Slider, {
    children: true,
    props: {
      ...common,
      defaultValue: prop.optional(sliderValue),
      disabled: flag,
      largeStep: number,
      locale: text,
      max: number,
      min: number,
      minStepsBetweenThumbs: number,
      onValueChange: prop.optional(prop.action(sliderValue)),
      onValueCommit: prop.optional(prop.action(sliderValue)),
      orientation: orientationSchema,
      readOnly: flag,
      required: flag,
      step: number,
      value: prop.optional(sliderValue),
    },
  }),
  SliderControl: part(SliderControl, {
    children: true,
    within: ["Slider"],
    props: common,
  }),
  SliderIndicator: part(SliderIndicator, {
    children: false,
    within: ["SliderTrack"],
    props: common,
  }),
  SliderThumb: part(SliderThumb, {
    children: true,
    within: ["SliderTrack"],
    props: { ...common, index: number },
  }),
  SliderTrack: part(SliderTrack, {
    children: true,
    within: ["SliderControl"],
    props: common,
  }),
  SliderValue: part(SliderValue, {
    children: true,
    within: ["Slider"],
    props: common,
  }),
  Switch: part(Switch, {
    children: true,
    props: {
      ...common,
      checked: flag,
      defaultChecked: flag,
      disabled: flag,
      onCheckedChange: onOpenChangeSchema,
      readOnly: flag,
      required: flag,
      value: text,
    },
  }),
  SwitchThumb: part(SwitchThumb, {
    children: true,
    within: ["Switch"],
    props: common,
  }),
  Tabs: part(Tabs, {
    children: true,
    props: {
      ...common,
      activation: prop.optional(prop.enum(["automatic", "manual"])),
      defaultValue: valueSchema3,
      hiddenUntilFound: flag,
      loop: flag,
      onValueChange: onHighlightSchema,
      orientation: orientationSchema,
      value: valueSchema3,
    },
  }),
  TabsIndicator: part(TabsIndicator, {
    children: false,
    within: ["TabsList"],
    props: { ...common, followHover: flag },
  }),
  TabsList: part(TabsList, { children: true, within: ["Tabs"], props: common }),
  TabsPanel: part(TabsPanel, {
    children: true,
    within: ["Tabs"],
    props: {
      ...common,
      hiddenUntilFound: flag,
      keepMounted: flag,
      value: valueSchema,
    },
  }),
  TabsTab: part(TabsTab, {
    children: true,
    within: ["TabsList"],
    props: { ...common, disabled: flag, value: valueSchema },
  }),
  TabsTabIcon: part(TabsTabIcon, {
    children: true,
    within: ["TabsTab"],
    props: { ...common, item: text, mirror: flag },
  }),
  Textarea: part(Textarea, {
    children: false,
    props: {
      ...common,
      autoComplete: text,
      autoResize: flag,
      cols: number,
      defaultValue: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      onSubmit: onValueChangeSchema2,
      onValueChange: onValueChangeSchema2,
      placeholder: text,
      readOnly: flag,
      required: flag,
      rows: number,
      spellCheck: spellCheckSchema,
      submitShortcut: prop.optional(prop.enum(["enter", "mod+enter"])),
      value: text,
    },
  }),
  TimeInput: part(TimeInput, {
    children: true,
    props: {
      ...common,
      defaultValue: valueSchema3,
      disabled: flag,
      granularity: prop.optional(prop.enum(["hour", "minute", "second"])),
      hourCycle: prop.optional(oneOf(literal(12), literal(24))),
      locale: text,
      max: text,
      min: text,
      onValueChange: onHighlightSchema,
      readOnly: flag,
      required: flag,
      value: valueSchema3,
    },
  }),
  TimeInputSegment: part(TimeInputSegment, {
    children: true,
    within: ["TimeInput"],
    props: {
      ...common,
      autoComplete: text,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      readOnly: flag,
      required: flag,
      segment: prop.object({
        key: prop.string(),
        type: prop.enum([
          "day",
          "dayPeriod",
          "hour",
          "literal",
          "minute",
          "month",
          "second",
          "year",
        ]),
        text: prop.string(),
        value: prop.nullable(prop.number()),
        min: prop.number(),
        max: prop.number(),
        empty: prop.boolean(),
        editable: prop.boolean(),
        label: prop.string(),
      }),
      spellCheck: spellCheckSchema,
    },
  }),
  Timeline: part(Timeline, {
    children: true,
    props: {
      ...common,
      busy: flag,
      feed: flag,
      loop: flag,
      orientation: orientationSchema,
    },
  }),
  TimelineConnector: part(TimelineConnector, {
    children: true,
    within: ["TimelineItem"],
    props: { ...common, status: statusSchema2, value: text },
  }),
  TimelineDescription: part(TimelineDescription, {
    children: true,
    within: ["TimelineItem"],
    props: { ...common, status: statusSchema2, value: text },
  }),
  TimelineItem: part(TimelineItem, {
    children: true,
    within: ["Timeline"],
    props: { ...common, status: statusSchema2, value: text },
  }),
  TimelineMarker: part(TimelineMarker, {
    children: true,
    within: ["TimelineItem"],
    props: { ...common, status: statusSchema2, value: text },
  }),
  TimelineTime: part(TimelineTime, {
    children: true,
    within: ["TimelineItem"],
    props: { ...common, status: statusSchema2, value: text },
  }),
  TimelineTitle: part(TimelineTitle, {
    children: true,
    within: ["TimelineItem"],
    props: { ...common, status: statusSchema2, value: text },
  }),
  ToastRegion: part(ToastRegion, {
    children: false,
    props: {
      ...common,
      align: alignSchema,
      expanded: flag,
      maxVisible: number,
      pendingAnnouncement: text,
      shortcut: valueSchema3,
      side: prop.optional(prop.enum(["bottom", "top"])),
    },
  }),
  Toggle: part(Toggle, {
    children: true,
    props: {
      ...common,
      defaultPressed: flag,
      disabled: flag,
      focusableWhenDisabled: flag,
      onPressedChange: onOpenChangeSchema,
      pressed: flag,
      value: text,
    },
  }),
  ToggleGroup: part(ToggleGroup, {
    children: true,
    props: {
      ...common,
      defaultValue: strings,
      deselectable: flag,
      disabled: flag,
      loop: flag,
      multiple: flag,
      onValueChange: onValueChangeSchema,
      orientation: orientationSchema,
      value: strings,
    },
  }),
  ToggleIcon: part(ToggleIcon, {
    children: true,
    within: ["Toggle"],
    props: { ...common, item: text, mirror: flag },
  }),
  TokenInput: part(TokenInput, {
    children: true,
    props: {
      copy: prop.optional(prop.enum(["codec", "label"])),
      defaultValue: prop.optional(
        prop.array(
          oneOf(
            prop.string(),
            recordOf(
              {
                type: prop.string(),
                value: prop.string(),
                label: prop.string(),
              },
              { status: prop.enum(["pending", "unresolved"]) }
            )
          )
        )
      ),
      disabled: flag,
      history: prop.optional(
        prop.object({
          limit: prop.optional(prop.number()),
          groupDelay: prop.optional(prop.number()),
        })
      ),
      onSubmit: prop.optional(
        prop.action(
          prop.array(
            oneOf(
              prop.string(),
              recordOf(
                {
                  type: prop.string(),
                  value: prop.string(),
                  label: prop.string(),
                },
                { status: prop.enum(["pending", "unresolved"]) }
              )
            )
          )
        )
      ),
      onValueChange: prop.optional(
        prop.action(
          prop.array(
            oneOf(
              prop.string(),
              recordOf(
                {
                  type: prop.string(),
                  value: prop.string(),
                  label: prop.string(),
                },
                { status: prop.enum(["pending", "unresolved"]) }
              )
            )
          )
        )
      ),
      readOnly: flag,
      required: flag,
      submitShortcut: prop.optional(prop.enum(["enter", "mod+enter"])),
      tokenDeletion: prop.optional(prop.enum(["revert", "select", "whole"])),
      value: prop.optional(
        prop.array(
          oneOf(
            prop.string(),
            recordOf(
              {
                type: prop.string(),
                value: prop.string(),
                label: prop.string(),
              },
              { status: prop.enum(["pending", "unresolved"]) }
            )
          )
        )
      ),
    },
  }),
  TokenInputEditor: part(TokenInputEditor, {
    children: false,
    within: ["TokenInput"],
    props: {
      ...common,
      inputMode: inputModeSchema,
      placeholder: text,
      spellCheck: spellCheckSchema,
    },
  }),
  TokenInputToken: part(TokenInputToken, {
    children: true,
    within: ["TokenInput"],
    props: common,
  }),
  TokenInputTokenRemove: part(TokenInputTokenRemove, {
    children: true,
    within: ["TokenInputToken"],
    props: common,
  }),
  Toolbar: part(Toolbar, {
    children: true,
    props: {
      ...common,
      disabled: flag,
      loop: flag,
      orientation: orientationSchema,
    },
  }),
  ToolbarButton: part(ToolbarButton, {
    children: true,
    within: ["Toolbar"],
    props: {
      ...common,
      disabled: flag,
      focusableWhenDisabled: flag,
      groupDisabled: flag,
    },
  }),
  ToolbarGroup: part(ToolbarGroup, {
    children: true,
    within: ["Toolbar"],
    props: { ...common, disabled: flag },
  }),
  ToolbarInput: part(ToolbarInput, {
    children: false,
    within: ["Toolbar"],
    props: {
      ...common,
      autoComplete: text,
      defaultValue: text,
      disabled: flag,
      focusableWhenDisabled: flag,
      groupDisabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      readOnly: flag,
      required: flag,
      spellCheck: spellCheckSchema,
    },
  }),
  ToolbarLink: part(ToolbarLink, {
    children: true,
    within: ["Toolbar"],
    props: { ...common, groupDisabled: flag, href: hrefSchema },
  }),
  ToolbarSeparator: part(ToolbarSeparator, {
    children: false,
    within: ["Toolbar"],
    props: common,
  }),
  Tooltip: part(Tooltip, {
    children: true,
    props: {
      closeDelay: number,
      closeOnPress: flag,
      defaultOpen: flag,
      delay: number,
      disabled: flag,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      open: flag,
      shortcut: text,
      toggleable: flag,
      type: prop.optional(prop.enum(["description", "label"])),
    },
  }),
  TooltipArrow: part(TooltipArrow, {
    children: false,
    within: ["TooltipContent"],
    props: common,
  }),
  TooltipContent: part(TooltipContent, {
    children: true,
    within: ["Tooltip"],
    props: {
      ...common,
      align: alignSchema,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  TooltipShortcut: part(TooltipShortcut, {
    children: true,
    within: ["TooltipContent"],
    props: { ...common, shortcut: text },
  }),
  TooltipTrigger: part(TooltipTrigger, {
    children: true,
    within: ["Tooltip"],
    props: { ...common, disabled: flag },
  }),
  Tree: part(Tree, {
    children: true,
    props: {
      ...common,
      activation: prop.optional(prop.enum(["automatic", "manual"])),
      checkStrategy: prop.optional(
        prop.enum(["branch", "independent", "leaf", "trunk"])
      ),
      checkable: flag,
      checked: strings,
      current: valueSchema3,
      defaultChecked: strings,
      defaultExpanded: strings,
      disabled: flag,
      expandOnPress: flag,
      expanded: strings,
      focusableWhenDisabled: flag,
      hiddenUntilFound: flag,
      items: prop.optional(
        prop.array((value: unknown) => parseTreeItemData(value))
      ),
      keepMounted: flag,
      mode: prop.optional(prop.enum(["single"])),
      onCheckedChange: onValueChangeSchema,
      onExpandedChange: onValueChangeSchema,
      onHighlight: onValueChangeSchema2,
      paths: strings,
      pendingAnnouncement: text,
    },
  }),
  TreeGroup: part(TreeGroup, {
    children: true,
    within: ["TreeItem"],
    props: {
      ...common,
      hiddenUntilFound: flag,
      keepMounted: flag,
      value: text,
    },
  }),
  TreeItem: part(TreeItem, {
    children: true,
    within: ["Tree"],
    props: {
      ...common,
      branch: flag,
      disabled: flag,
      label: text,
      value: valueSchema,
    },
  }),
  TreeItemCheckbox: part(TreeItemCheckbox, {
    children: true,
    within: ["TreeItem"],
    props: { ...common, value: text },
  }),
  TreeItemIndicator: part(TreeItemIndicator, {
    children: true,
    within: ["TreeItem"],
    props: { ...common, value: text },
  }),
  TreeItemLabel: part(TreeItemLabel, {
    children: true,
    within: ["TreeItem"],
    props: { ...common, value: text },
  }),
  TreeItems: part(TreeItems, {
    children: false,
    within: ["Tree"],
    props: { items: prop.array((value: unknown) => parseTreeItemData(value)) },
  }),
  TriggerMenu: part(TriggerMenu, {
    children: true,
    props: {
      autoHighlight: flag,
      dismissible: flag,
      loop: flag,
      onOpenChange: onOpenChangeSchema,
      onOpenChangeComplete: onOpenChangeSchema,
      onQueryChange: onValueChangeSchema2,
      open: flag,
      pendingAnnouncement: text,
      shortcut: text,
      status: statusSchema,
      triggers: prop.array(
        prop.object({
          char: prop.string(),
          boundary: prop.optional(
            prop.enum(["anywhere", "line", "start", "word"])
          ),
          spaces: prop.optional(oneOf(prop.number(), prop.boolean())),
          maxLength: prop.optional(prop.number()),
          type: prop.optional(prop.string()),
          items: prop.optional(
            prop.array(
              oneOf(
                recordOf({ type: literal("separator") }, {}),
                recordOf(
                  { value: prop.string(), label: prop.string() },
                  {
                    keywords: arrayOf(prop.string()),
                    disabled: prop.boolean(),
                    after: prop.enum(["compose", "continue", "submit"]),
                    arguments: arrayOf((value: unknown) =>
                      parseTriggerArgument(value)
                    ),
                  }
                ),
                recordOf(
                  {
                    type: literal("group"),
                    items: arrayOf(
                      oneOf(
                        recordOf(
                          { value: prop.string(), label: prop.string() },
                          {
                            keywords: arrayOf(prop.string()),
                            disabled: prop.boolean(),
                            after: prop.enum(["compose", "continue", "submit"]),
                            arguments: arrayOf((value: unknown) =>
                              parseTriggerArgument(value)
                            ),
                          }
                        ),
                        prop.string()
                      )
                    ),
                  },
                  { label: prop.string() }
                ),
                prop.string()
              )
            )
          ),
          filter: prop.optional(
            oneOf(prop.enum(["contains", "startsWith"]), literal(false))
          ),
        })
      ),
    },
  }),
  TriggerMenuContent: part(TriggerMenuContent, {
    children: true,
    within: ["TriggerMenu"],
    props: {
      ...common,
      align: alignSchema,
      alignOffset: number,
      arrowPadding: number,
      collisionPadding: number,
      keepMounted: flag,
      side: sideSchema,
      sideOffset: number,
    },
  }),
  TriggerMenuEmpty: part(TriggerMenuEmpty, {
    children: true,
    within: ["TriggerMenuContent"],
    props: common,
  }),
  TriggerMenuGroup: part(TriggerMenuGroup, {
    children: true,
    within: ["TriggerMenuContent"],
    props: common,
  }),
  TriggerMenuGroupLabel: part(TriggerMenuGroupLabel, {
    children: true,
    within: ["TriggerMenuGroup"],
    props: { ...common, group: text },
  }),
  TriggerMenuHint: part(TriggerMenuHint, {
    children: true,
    within: ["TriggerMenu"],
    props: common,
  }),
  TriggerMenuInput: part(TriggerMenuInput, {
    children: false,
    within: ["TriggerMenu"],
    props: {
      ...common,
      autoComplete: text,
      cols: number,
      disabled: flag,
      inputMode: inputModeSchema,
      maxLength: number,
      minLength: number,
      placeholder: text,
      readOnly: flag,
      required: flag,
      rows: number,
      spellCheck: spellCheckSchema,
    },
  }),
  TriggerMenuItem: part(TriggerMenuItem, {
    children: true,
    within: ["TriggerMenuContent"],
    props: {
      ...common,
      disabled: flag,
      keywords: strings,
      label: text,
      value: valueSchema,
    },
  }),
  TriggerMenuItemIcon: part(TriggerMenuItemIcon, {
    children: true,
    within: ["TriggerMenuItem"],
    props: { ...common, item: text, mirror: flag },
  }),
  TriggerMenuItems: part(TriggerMenuItems, {
    children: false,
    within: ["TriggerMenuContent"],
    props: { items: prop.array(prop.string()) },
  }),
  TriggerMenuList: part(TriggerMenuList, {
    children: true,
    within: ["TriggerMenuContent"],
    props: common,
  }),
  TriggerMenuSeparator: part(TriggerMenuSeparator, {
    children: false,
    within: ["TriggerMenuContent"],
    props: common,
  }),
  TriggerMenuStatus: part(TriggerMenuStatus, {
    children: true,
    within: ["TriggerMenu"],
    props: common,
  }),
  Waterfall: part(Waterfall, {
    children: true,
    props: {
      ...common,
      defaultExpanded: strings,
      defaultValue: valueSchema3,
      expanded: strings,
      items: prop.array((value: unknown) => parseWaterfallDataItem(value)),
      locale: text,
      onExpandedChange: onValueChangeSchema,
      onHighlight: onValueChangeSchema2,
      onValueChange: onHighlightSchema,
      range: prop.optional(tuple(prop.number(), prop.number())),
      value: valueSchema3,
    },
  }),
  WaterfallAxis: part(WaterfallAxis, {
    children: true,
    within: ["Waterfall"],
    props: { ...common, maxTicks: number },
  }),
  WaterfallBar: part(WaterfallBar, {
    children: true,
    within: ["WaterfallRow"],
    props: { ...common, value: text },
  }),
  WaterfallCell: part(WaterfallCell, {
    children: true,
    within: ["WaterfallRow"],
    props: { ...common, value: text },
  }),
  WaterfallColumnHeader: part(WaterfallColumnHeader, {
    children: true,
    within: ["WaterfallHeaderRow"],
    props: common,
  }),
  WaterfallHeaderRow: part(WaterfallHeaderRow, {
    children: true,
    within: ["Waterfall"],
    props: common,
  }),
  WaterfallIndicator: part(WaterfallIndicator, {
    children: true,
    within: ["WaterfallRow"],
    props: { ...common, value: text },
  }),
  WaterfallMark: part(WaterfallMark, {
    children: true,
    within: ["Waterfall"],
    props: { ...common, time: indexSchema },
  }),
  WaterfallRow: part(WaterfallRow, {
    children: true,
    within: ["Waterfall"],
    props: { ...common, value: valueSchema },
  }),
  WaterfallRowHeader: part(WaterfallRowHeader, {
    children: true,
    within: ["WaterfallRow"],
    props: { ...common, value: text },
  }),
  WaterfallTick: part(WaterfallTick, {
    children: true,
    within: ["Waterfall"],
    props: { ...common, time: indexSchema },
  }),
}
export { catalogParts }
