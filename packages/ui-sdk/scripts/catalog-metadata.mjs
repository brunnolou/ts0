// Each entry lists its runtime exports so a new part or helper requires review.
const families = {
  accordion: {
    parts:
      "Accordion AccordionHeader AccordionItem AccordionPanel AccordionTrigger",
    helpers: "createAccordionController",
  },
  "alert-dialog": {
    parts:
      "AlertDialog AlertDialogBackdrop AlertDialogClose AlertDialogContent AlertDialogDescription AlertDialogShortcut AlertDialogTitle AlertDialogTrigger",
    helpers: "confirm createAlertDialogController createConfirm",
  },
  autocomplete: {
    parts:
      "Autocomplete AutocompleteArrow AutocompleteClear AutocompleteContent AutocompleteEmpty AutocompleteGroup AutocompleteGroupLabel AutocompleteInput AutocompleteItem AutocompleteItemIcon AutocompleteItems AutocompleteItemText AutocompleteLabel AutocompleteList AutocompleteSeparator AutocompleteStatus AutocompleteTrigger",
    helpers: "createAutocompleteController",
  },
  avatar: {
    parts: "Avatar AvatarFallback AvatarImage",
  },
  button: {
    parts: "Button",
  },
  calendar: {
    parts:
      "Calendar CalendarDay CalendarGrid CalendarHeading CalendarMonthSelect CalendarNext CalendarPrevious CalendarWeekday CalendarWeekdays CalendarWeeks CalendarYearSelect",
    helpers: "createCalendarController",
  },
  carousel: {
    parts:
      "Carousel CarouselContent CarouselIndicator CarouselIndicatorGroup CarouselItem CarouselNext CarouselPlayToggle CarouselPrevious CarouselViewport",
    helpers: "createCarouselController",
  },
  checkbox: {
    parts: "Checkbox CheckboxGroup CheckboxIndicator",
    helpers: "createCheckboxController createCheckboxGroupController",
  },
  collapsible: {
    parts: "Collapsible CollapsiblePanel CollapsibleTrigger",
    helpers: "createCollapsibleController",
  },
  "color-picker": {
    parts:
      "ColorPicker ColorPickerArea ColorPickerAreaCanvas ColorPickerAreaThumb ColorPickerChannelInput ColorPickerInput ColorPickerSlider ColorPickerSliderThumb ColorPickerSwatch ColorPickerSwatches ColorPickerSwatchItem",
    helpers: "createColorPickerController",
    excluded: {
      ColorPickerEyeDropper:
        "Samples pixels outside the guest view through the screen eyedropper.",
    },
  },
  combobox: {
    parts:
      "Combobox ComboboxArrow ComboboxChip ComboboxChipRemove ComboboxChips ComboboxChipsOverflow ComboboxClear ComboboxContent ComboboxCreate ComboboxEmpty ComboboxGroup ComboboxGroupLabel ComboboxInput ComboboxItem ComboboxItemIcon ComboboxItemIndicator ComboboxItems ComboboxItemText ComboboxLabel ComboboxList ComboboxSelectAll ComboboxSeparator ComboboxStatus ComboboxTrigger ComboboxValue ComboboxValueIcon",
    helpers: "createComboboxController",
  },
  command: {
    parts:
      "Command CommandEmpty CommandGroup CommandGroupLabel CommandInput CommandItem CommandItemIcon CommandItems CommandItemText CommandList CommandPage CommandSeparator CommandShortcut CommandStatus",
    helpers: "createCommandController",
  },
  "date-input": {
    parts: "DateInput DateInputSegment",
    helpers: "createDateInputController",
  },
  "date-picker": {
    parts:
      "DatePicker DatePickerClear DatePickerContent DatePickerHint DatePickerInput DatePickerPreset DatePickerTrigger",
    helpers: "createDatePickerController",
    aliases:
      "CalendarDay CalendarGrid CalendarHeading CalendarMonthSelect CalendarNext CalendarPrevious CalendarWeekday CalendarWeekdays CalendarWeeks CalendarYearSelect",
  },
  dialog: {
    parts:
      "Dialog DialogBackdrop DialogClose DialogContent DialogDescription DialogShortcut DialogTitle DialogTrigger",
    helpers: "createDialogController",
  },
  drawer: {
    parts:
      "Drawer DrawerBackdrop DrawerClose DrawerContent DrawerDescription DrawerHandle DrawerOutlet DrawerShortcut DrawerTitle DrawerTrigger",
    helpers: "createDrawerController sheetPhysics",
  },
  field: {
    parts:
      "Field FieldControl FieldDescription FieldError FieldGroup FieldLabel FieldLegend FieldSet",
    helpers: "useFieldControl",
  },
  "file-input": {
    parts:
      "FileInput FileInputDropzone FileInputItem FileInputItemRemove FileInputList FileInputTrigger",
    helpers: "createFileInputController formatFileSize relativePath",
  },
  "hover-card": {
    parts: "HoverCard HoverCardArrow HoverCardContent HoverCardTrigger",
    helpers: "createHoverCardController",
  },
  "image-cropper": {
    parts:
      "ImageCropper ImageCropperFlip ImageCropperGrid ImageCropperHandle ImageCropperImage ImageCropperRotate ImageCropperSelection ImageCropperViewport ImageCropperZoom",
    helpers: "createImageCropperController",
  },
  input: {
    parts: "Input InputClear InputGroup",
    helpers: "createInputController",
  },
  label: {
    parts: "Label",
  },
  listbox: {
    parts:
      "Listbox ListboxGroup ListboxGroupLabel ListboxItem ListboxItemIcon ListboxItemIndicator ListboxItems ListboxSeparator",
    helpers: "createListboxController",
  },
  menu: {
    parts:
      "Menu MenuCheckboxItem MenuContent MenuContextTrigger MenuGroup MenuGroupLabel MenuItem MenuItemIcon MenuItemIndicator MenuItems MenuRadioGroup MenuRadioItem MenuSeparator MenuShortcut MenuSub MenuSubContent MenuSubTrigger MenuTrigger",
    helpers: "createMenuController",
  },
  menubar: {
    parts: "Menubar",
    helpers: "createMenubarController",
  },
  meter: {
    parts: "Meter MeterIndicator MeterLabel MeterTrack MeterValue",
  },
  "navigation-menu": {
    parts:
      "NavigationMenu NavigationMenuContent NavigationMenuIndicator NavigationMenuItem NavigationMenuLink NavigationMenuLinkIcon NavigationMenuList NavigationMenuTrigger NavigationMenuViewport",
    helpers: "createNavigationMenuController",
  },
  "number-input": {
    parts:
      "NumberInput NumberInputControl NumberInputDecrement NumberInputGroup NumberInputIncrement NumberInputScrubArea NumberInputScrubAreaCursor",
    helpers: "createNumberInputController",
  },
  "otp-input": {
    parts: "OTPInput OTPInputGroup OTPInputSeparator OTPInputSlot",
    helpers: "createOTPInputController",
  },
  pagination: {
    parts:
      "Pagination PaginationEllipsis PaginationFirst PaginationItem PaginationLast PaginationLink PaginationList PaginationNext PaginationPrevious",
    helpers: "createPaginationController paginationRange",
  },
  "password-input": {
    parts: "PasswordInput PasswordInputControl PasswordInputToggle",
    helpers: "createPasswordInputController",
  },
  popover: {
    parts:
      "Popover PopoverArrow PopoverClose PopoverContent PopoverDescription PopoverShortcut PopoverTitle PopoverTrigger",
    helpers: "createPopoverController",
  },
  progress: {
    parts:
      "Progress ProgressIndicator ProgressLabel ProgressTrack ProgressValue",
  },
  radio: {
    parts: "Radio RadioGroup RadioIndicator",
    helpers: "createRadioGroupController",
  },
  rating: {
    parts: "Rating RatingItem",
    helpers: "createRatingController",
  },
  resizable: {
    parts: "Resizable ResizableHandle ResizablePanel",
    helpers: "createResizableController resizableStorageKey",
  },
  "scroll-area": {
    parts:
      "ScrollArea ScrollAreaContent ScrollAreaCorner ScrollAreaScrollbar ScrollAreaScrollToEnd ScrollAreaThumb ScrollAreaViewport",
    helpers: "createScrollAreaController",
  },
  "segmented-control": {
    parts: "SegmentedControl SegmentedControlIndicator SegmentedControlItem",
    helpers: "createSegmentedControlController",
  },
  select: {
    parts:
      "Select SelectArrow SelectClear SelectContent SelectEmpty SelectGroup SelectGroupLabel SelectInput SelectItem SelectItemIcon SelectItemIndicator SelectItems SelectItemText SelectLabel SelectList SelectSelectAll SelectSeparator SelectStatus SelectTrigger SelectValue SelectValueIcon",
    helpers: "createSelectController",
  },
  separator: {
    parts: "Separator",
  },
  slider: {
    parts:
      "Slider SliderControl SliderIndicator SliderThumb SliderTrack SliderValue",
    helpers: "createSliderController",
  },
  switch: {
    parts: "Switch SwitchThumb",
    helpers: "createSwitchController",
  },
  tabs: {
    parts: "Tabs TabsIndicator TabsList TabsPanel TabsTab TabsTabIcon",
    helpers: "createTabsController",
  },
  textarea: {
    parts: "Textarea",
    helpers: "createInputController",
  },
  "time-input": {
    parts: "TimeInput TimeInputSegment",
    helpers: "createTimeInputController",
  },
  timeline: {
    parts:
      "Timeline TimelineConnector TimelineDescription TimelineItem TimelineMarker TimelineTime TimelineTitle",
    helpers: "createTimelineController",
  },
  toast: {
    parts: "ToastRegion",
    helpers: "createToaster toast",
    excluded: {
      Toast:
        "Requires the per-toast context created by the host ToastRegion render callback.",
      ToastAction:
        "Requires the per-toast context created by the host ToastRegion render callback.",
      ToastClose:
        "Requires the per-toast context created by the host ToastRegion render callback.",
      ToastDescription:
        "Requires the per-toast context created by the host ToastRegion render callback.",
      ToastTitle:
        "Requires the per-toast context created by the host ToastRegion render callback.",
    },
  },
  toggle: {
    parts: "Toggle ToggleGroup ToggleIcon",
    helpers: "createToggleController createToggleGroupController",
  },
  "token-input": {
    parts: "TokenInput TokenInputEditor TokenInputToken TokenInputTokenRemove",
    helpers: "createTokenInputController defaultCodec fromText toLabel toText",
  },
  toolbar: {
    parts:
      "Toolbar ToolbarButton ToolbarGroup ToolbarInput ToolbarLink ToolbarSeparator",
    helpers: "createToolbarController",
  },
  tooltip: {
    parts: "Tooltip TooltipArrow TooltipContent TooltipShortcut TooltipTrigger",
    helpers: "createTooltipController",
  },
  tree: {
    parts:
      "Tree TreeGroup TreeItem TreeItemCheckbox TreeItemIndicator TreeItemLabel TreeItems",
    helpers:
      "createTreeController toggleTreeChecked treeCheckedStates treeFromPaths visibleTreeRows",
  },
  "trigger-menu": {
    parts:
      "TriggerMenu TriggerMenuContent TriggerMenuEmpty TriggerMenuGroup TriggerMenuGroupLabel TriggerMenuHint TriggerMenuInput TriggerMenuItem TriggerMenuItemIcon TriggerMenuItems TriggerMenuList TriggerMenuSeparator TriggerMenuStatus",
    helpers: "createTriggerMenuController textFieldAdapter",
  },
  waterfall: {
    parts:
      "Waterfall WaterfallAxis WaterfallBar WaterfallCell WaterfallColumnHeader WaterfallHeaderRow WaterfallIndicator WaterfallMark WaterfallRow WaterfallRowHeader WaterfallTick",
    helpers: "createWaterfallController visibleWaterfallRows",
  },
}

const excludedEntries = {
  agent: {
    reason: "Host agent and tool registration.",
    exports: "agentTools createAgent registerTools",
  },
  "async-options": {
    reason: "Host hooks and asynchronous option stores.",
    exports: "createAsyncOptions useAsyncOptions",
  },
  color: {
    reason: "Color conversion helpers.",
    exports:
      "colorDistance contrastRatio convertColor formatColor isInGamut mixColor parseColor toGamut",
  },
  date: {
    reason: "Date arithmetic and formatting helpers.",
    exports:
      "addDays addMonths addYears clampDate dateFormatter dateParts datePattern daysBetween daysInMonth endOfMonth endOfWeek firstDayOfWeek formatDate formatDateRange formatDateToParts isISODate isSameMonth isoDate monthGrid monthNames parseDate startOfMonth startOfWeek toISODate todayDate weekday weekdayNames",
  },
  gesture: {
    reason: "Pointer and motion helpers.",
    exports:
      "createVelocityTracker projectDistance rubberBand sectorOf solveSpring",
  },
  history: {
    reason: "Host history stores.",
    exports: "createHistory describeEntry stageChanges",
  },
  image: {
    reason: "Canvas-based image processing helpers.",
    exports: "cropImage",
  },
  number: {
    reason: "Number formatting and arithmetic helpers.",
    exports:
      "clamp decimalsOf formatNumber formatNumberRange formatNumberToParts fractionOf isPartialNumber maxOnGrid numberFormatter parseNumber roundTo scrubTo stepBy stepFromKey stepValue valueAt wrap",
  },
  observe: {
    reason: "Host DOM inspection.",
    exports: "elementOf observe withSource",
  },
  overlays: {
    reason: "Page-wide overlay host and stores.",
    exports: "createOverlays overlays OverlayHost",
  },
  "package.json": { reason: "Package metadata.", exports: "" },
  preferences: {
    reason: "Host preference stores and provider.",
    exports: "Preferences usePreference",
  },
  primitive: {
    reason: "Host rendering and primitive hooks.",
    exports: "mergeProps renderElement createParts usePart usePrimitive",
  },
  shortcuts: {
    reason: "Host shortcut registration and hooks.",
    exports:
      "ariaKeyshortcuts formatShortcut registerShortcut shortcuts useShortcut useShortcutHint",
  },
  "text-match": {
    reason: "Text matching helpers.",
    exports: "fuzzyScore matchRanges matchSegments",
  },
}

// A part may be separated from its context by other components.
const ancestry = {
  AccordionItem: "AccordionHeader AccordionPanel AccordionTrigger",
  Accordion: "AccordionItem",
  AlertDialog: "AlertDialogBackdrop AlertDialogContent AlertDialogTrigger",
  AlertDialogContent:
    "AlertDialogClose AlertDialogDescription AlertDialogShortcut AlertDialogTitle",
  AutocompleteContent:
    "AutocompleteArrow AutocompleteEmpty AutocompleteGroup AutocompleteItem AutocompleteItems AutocompleteList AutocompleteSeparator AutocompleteStatus",
  Autocomplete:
    "AutocompleteClear AutocompleteContent AutocompleteInput AutocompleteLabel AutocompleteTrigger",
  AutocompleteGroup: "AutocompleteGroupLabel",
  AutocompleteItem: "AutocompleteItemIcon AutocompleteItemText",
  Avatar: "AvatarFallback AvatarImage",
  CalendarGrid: "CalendarDay CalendarWeekday CalendarWeekdays CalendarWeeks",
  "Calendar DatePickerContent":
    "CalendarGrid CalendarHeading CalendarMonthSelect CalendarNext CalendarPrevious CalendarYearSelect",
  CarouselViewport: "CarouselContent",
  CarouselIndicatorGroup: "CarouselIndicator",
  Carousel:
    "CarouselIndicatorGroup CarouselNext CarouselPlayToggle CarouselPrevious CarouselViewport",
  CarouselContent: "CarouselItem",
  Checkbox: "CheckboxIndicator",
  Collapsible: "CollapsiblePanel CollapsibleTrigger",
  ColorPicker:
    "ColorPickerArea ColorPickerChannelInput ColorPickerInput ColorPickerSlider ColorPickerSwatch ColorPickerSwatches",
  ColorPickerArea: "ColorPickerAreaCanvas ColorPickerAreaThumb",
  ColorPickerSlider: "ColorPickerSliderThumb",
  ColorPickerSwatches: "ColorPickerSwatchItem",
  ComboboxContent:
    "ComboboxArrow ComboboxCreate ComboboxEmpty ComboboxGroup ComboboxItem ComboboxItems ComboboxList ComboboxSelectAll ComboboxSeparator ComboboxStatus",
  ComboboxChips: "ComboboxChip ComboboxChipsOverflow",
  ComboboxChip: "ComboboxChipRemove",
  Combobox:
    "ComboboxChips ComboboxClear ComboboxContent ComboboxInput ComboboxLabel ComboboxTrigger ComboboxValue",
  ComboboxGroup: "ComboboxGroupLabel",
  ComboboxItem: "ComboboxItemIcon ComboboxItemIndicator ComboboxItemText",
  ComboboxTrigger: "ComboboxValueIcon",
  Command:
    "CommandEmpty CommandGroup CommandInput CommandItem CommandItems CommandList CommandPage CommandSeparator CommandStatus",
  CommandGroup: "CommandGroupLabel",
  CommandItem: "CommandItemIcon CommandItemText CommandShortcut",
  DateInput: "DateInputSegment",
  DatePicker:
    "DatePickerClear DatePickerContent DatePickerHint DatePickerInput DatePickerPreset DatePickerTrigger",
  Dialog: "DialogBackdrop DialogContent DialogTrigger",
  DialogContent: "DialogClose DialogDescription DialogShortcut DialogTitle",
  Drawer: "DrawerBackdrop DrawerContent DrawerOutlet DrawerTrigger",
  DrawerContent:
    "DrawerClose DrawerDescription DrawerHandle DrawerShortcut DrawerTitle",
  Field: "FieldControl FieldError FieldLabel",
  "Field FieldSet": "FieldDescription",
  FieldSet: "FieldLegend",
  FileInput: "FileInputDropzone FileInputList FileInputTrigger",
  FileInputList: "FileInputItem",
  FileInputItem: "FileInputItemRemove",
  HoverCardContent: "HoverCardArrow",
  HoverCard: "HoverCardContent HoverCardTrigger",
  ImageCropper:
    "ImageCropperFlip ImageCropperRotate ImageCropperViewport ImageCropperZoom",
  ImageCropperSelection: "ImageCropperGrid",
  ImageCropperViewport:
    "ImageCropperHandle ImageCropperImage ImageCropperSelection",
  InputGroup: "InputClear",
  Listbox: "ListboxGroup ListboxItem ListboxItems ListboxSeparator",
  ListboxGroup: "ListboxGroupLabel",
  ListboxItem: "ListboxItemIcon ListboxItemIndicator",
  "MenuContent MenuSubContent":
    "MenuCheckboxItem MenuGroup MenuItem MenuItems MenuRadioGroup MenuSeparator MenuSub",
  Menu: "MenuContent MenuContextTrigger MenuTrigger",
  MenuGroup: "MenuGroupLabel",
  "MenuItem MenuCheckboxItem MenuRadioItem": "MenuItemIcon MenuShortcut",
  "MenuCheckboxItem MenuRadioItem": "MenuItemIndicator",
  MenuRadioGroup: "MenuRadioItem",
  MenuSub: "MenuSubContent MenuSubTrigger",
  MeterTrack: "MeterIndicator",
  Meter: "MeterLabel MeterTrack MeterValue",
  NavigationMenuItem: "NavigationMenuContent NavigationMenuTrigger",
  NavigationMenu:
    "NavigationMenuIndicator NavigationMenuList NavigationMenuViewport",
  NavigationMenuList: "NavigationMenuItem",
  NavigationMenuContent: "NavigationMenuLink",
  NavigationMenuLink: "NavigationMenuLinkIcon",
  NumberInput:
    "NumberInputControl NumberInputDecrement NumberInputGroup NumberInputIncrement NumberInputScrubArea",
  NumberInputScrubArea: "NumberInputScrubAreaCursor",
  OTPInput: "OTPInputGroup OTPInputSeparator OTPInputSlot",
  Pagination:
    "PaginationEllipsis PaginationFirst PaginationItem PaginationLast PaginationLink PaginationList PaginationNext PaginationPrevious",
  PasswordInput: "PasswordInputControl PasswordInputToggle",
  PopoverContent:
    "PopoverArrow PopoverClose PopoverDescription PopoverShortcut PopoverTitle",
  Popover: "PopoverContent PopoverTrigger",
  ProgressTrack: "ProgressIndicator",
  Progress: "ProgressLabel ProgressTrack ProgressValue",
  RadioGroup: "Radio",
  Radio: "RadioIndicator",
  Rating: "RatingItem",
  Resizable: "ResizableHandle ResizablePanel",
  ScrollAreaViewport: "ScrollAreaContent",
  ScrollArea:
    "ScrollAreaCorner ScrollAreaScrollToEnd ScrollAreaScrollbar ScrollAreaViewport",
  ScrollAreaScrollbar: "ScrollAreaThumb",
  SegmentedControl: "SegmentedControlIndicator SegmentedControlItem",
  SelectContent:
    "SelectArrow SelectEmpty SelectGroup SelectInput SelectItem SelectItems SelectList SelectSelectAll SelectSeparator SelectStatus",
  Select: "SelectClear SelectContent SelectLabel SelectTrigger",
  SelectGroup: "SelectGroupLabel",
  SelectItem: "SelectItemIcon SelectItemIndicator SelectItemText",
  SelectTrigger: "SelectValue SelectValueIcon",
  Slider: "SliderControl SliderValue",
  SliderTrack: "SliderIndicator SliderThumb",
  SliderControl: "SliderTrack",
  Switch: "SwitchThumb",
  TabsList: "TabsIndicator TabsTab",
  Tabs: "TabsList TabsPanel",
  TabsTab: "TabsTabIcon",
  TimeInput: "TimeInputSegment",
  TimelineItem:
    "TimelineConnector TimelineDescription TimelineMarker TimelineTime TimelineTitle",
  Timeline: "TimelineItem",
  Toggle: "ToggleIcon",
  TokenInput: "TokenInputEditor TokenInputToken",
  TokenInputToken: "TokenInputTokenRemove",
  Toolbar:
    "ToolbarButton ToolbarGroup ToolbarInput ToolbarLink ToolbarSeparator",
  TooltipContent: "TooltipArrow TooltipShortcut",
  Tooltip: "TooltipContent TooltipTrigger",
  TreeItem: "TreeGroup TreeItemCheckbox TreeItemIndicator TreeItemLabel",
  Tree: "TreeItem TreeItems",
  TriggerMenu:
    "TriggerMenuContent TriggerMenuHint TriggerMenuInput TriggerMenuStatus",
  TriggerMenuContent:
    "TriggerMenuEmpty TriggerMenuGroup TriggerMenuItem TriggerMenuItems TriggerMenuList TriggerMenuSeparator",
  TriggerMenuGroup: "TriggerMenuGroupLabel",
  TriggerMenuItem: "TriggerMenuItemIcon",
  Waterfall:
    "WaterfallAxis WaterfallHeaderRow WaterfallMark WaterfallRow WaterfallTick",
  WaterfallRow:
    "WaterfallBar WaterfallCell WaterfallIndicator WaterfallRowHeader",
  WaterfallHeaderRow: "WaterfallColumnHeader",
}

const leafParts = new Set(
  "AlertDialogBackdrop AutocompleteArrow AutocompleteInput AutocompleteSeparator AvatarImage CalendarMonthSelect CalendarYearSelect ColorPickerAreaCanvas ColorPickerChannelInput ColorPickerInput ComboboxArrow ComboboxInput ComboboxSeparator CommandInput CommandSeparator DatePickerInput DialogBackdrop DrawerBackdrop FieldControl HoverCardArrow ImageCropperImage ImageCropperZoom Input ListboxItems ListboxSeparator MenuSeparator MeterIndicator NavigationMenuIndicator NavigationMenuLinkIcon NumberInputControl OTPInputSlot PasswordInputControl PopoverArrow ProgressIndicator RatingItem ScrollAreaCorner SegmentedControlIndicator SelectArrow SelectInput SelectItems SelectSeparator SelectValueIcon Separator SliderIndicator TabsIndicator Textarea ToolbarInput ToolbarSeparator TooltipArrow TriggerMenuInput TriggerMenuSeparator".split(
    " "
  )
)
const partOverrides = {
  AvatarImage: {
    src: "prop.optional(prop.safeUrl({ schemes: [] }))",
    alt: "prop.optional(prop.string())",
    width: "prop.optional(prop.number())",
    height: "prop.optional(prop.number())",
    loading: 'prop.optional(prop.enum(["eager", "lazy"]))',
    decoding: 'prop.optional(prop.enum(["sync", "async", "auto"]))',
  },
  Button: {
    onClick: "prop.optional(prop.action())",
    type: 'prop.optional(prop.enum(["button", "reset", "submit"]))',
  },
  Calendar: { months: "prop.optional(integer(1, 12))" },
  Carousel: { interval: "prop.optional(integer(1, 2147483647))" },
  DatePicker: { months: "prop.optional(integer(1, 12))" },
  FieldControl: {
    type: "inputType",
    value: "prop.optional(prop.string())",
    defaultValue: "prop.optional(prop.string())",
  },
  ImageCropper: { src: "prop.optional(prop.safeUrl({ schemes: [] }))" },
  Input: { type: "inputType" },
  Menu: { onAction: "prop.optional(prop.action(prop.string()))" },
  MenuItem: { onSelect: "prop.optional(prop.action())" },
  Pagination: {
    boundaries: "prop.optional(integer(0, 100))",
    siblings: "prop.optional(integer(0, 100))",
  },
  OTPInput: { maxLength: "prop.optional(integer(1, 64))" },
  Rating: {
    max: "prop.optional(integer(1, 10))",
    step: "prop.optional(oneOf(literal(1), literal(0.5)))",
  },
  TooltipTrigger: { disabled: "prop.optional(prop.boolean())" },
  ToolbarInput: { defaultValue: "prop.optional(prop.string())" },
  TriggerMenuItems: { items: "prop.array(prop.string())" },
  Slider: {
    value: "prop.optional(sliderValue)",
    defaultValue: "prop.optional(sliderValue)",
    onValueChange: "prop.optional(prop.action(sliderValue))",
    onValueCommit: "prop.optional(prop.action(sliderValue))",
  },
}

const childOverrides = {
  Rating: '{ allowed: ["RatingItem"], max: 1 }',
}

// These field names can target the host DOM, persist state, or bypass a safe renderer.
const hostProps = new Set(
  "action anchor autoFocus autoSaveId container controller debug editor endName form id name onDismissAttempt paste pasteTarget persistentElements shortcutTarget startName storage target".split(
    " "
  )
)

const supportedBehaviors = {
  createGridFocus: "grid-focus",
  createReorder: "reorder",
  createRovingFocus: "roving-focus",
  createSelection: "selection",
}

const unbridgedBehaviors = {
  createArea: "Direct manipulation",
  createCellRange: "Spreadsheet range selection",
  createChange: "Change dispatch helper",
  createCommit: "Commit dispatch helper",
  createConnect: "Canvas connections",
  createInlineEdit: "Inline editing",
  createLasso: "Pointer region selection",
  createListbox: "Listbox behavior",
  createMove: "Direct manipulation",
  createPopup: "Popup lifecycle and placement",
  createPreview: "Direct manipulation preview",
  createResize: "Direct manipulation",
  createSpans: "Timeline span editing",
  createSwipeActions: "Swipe actions",
  createTransfer: "Cross-list drag and drop",
  createTreeReorder: "Tree drag and drop",
  createViewport: "Canvas pan and zoom",
}

export {
  ancestry,
  childOverrides,
  excludedEntries,
  families,
  hostProps,
  leafParts,
  partOverrides,
  supportedBehaviors,
  unbridgedBehaviors,
}
