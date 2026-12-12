import {
  getToolName,
  isStaticToolUIPart,
  isToolUIPart,
  safeValidateUIMessages,
} from "ai"
import type { ToolSet, UIMessage } from "ai"
import { z } from "zod"
// Vercel rewrites relative TypeScript imports when emitting the Node function.
import { viewScriptSchema } from "../../../packages/ai/src/view-script-schema.ts"
import { viewToolSchemas } from "../../../packages/ai/src/view-tool-schemas.ts"
import { isChatImage } from "./chat-images.ts"
import { classRules } from "./guest-class-rules.ts"
import { svgTags } from "./intrinsic-tags.ts"

const guestComponentGuidance = [
  "The functions in the story source after View are the report's own components. They are guest code like the view. Edit, replace or remove them, or add new ones with edit_story.",
  'list_components lists the story components and intrinsic tags. All 54 UI SDK families (360 parts) are available, including Tabs, Accordion, Dialog, Menu, Tooltip and Switch. Call list_components({ prefix: "Tabs" }) for a family\'s parts, props and required ancestors.',
  'Define custom interactive parts in the main story file with import { definePrimitive, createParts } from "@ts0/ui-sdk/guest". Export a factory that returns definePrimitive({ name, state, api, slots }). In the view declare const Parts = createParts(factory, { root: "div" }) with literal slot tags, then render <Parts.Root>. These drafts preview after the full source arrives.',
  "A local function with the same name as a host primitive replaces that primitive for the whole story. Do not import a name that the story declares.",
]

// The report renders a write_story source while it streams, one completed
// top-level declaration at a time.
const streamingGuidance = [
  "The preview renders write_story while you write it, after each complete top-level declaration. Write in this order: types, export function initialState and export function reducer at their declarations, constants and the plain helper functions View calls, export function View, the shared components, then one named component per report section in reading order.",
  "Keep View short: compute shared rows, then compose the section components. Split a large section into named sub-components too. A component that is not written yet shows as a placeholder, but a call to a plain function that is not written yet blanks the preview, so declare each helper before its callers. Never collect exports in a final export { … }.",
]

const svgGuidance = [
  `Draw a chart the host does not ship as a guest component with the SVG tags ${svgTags.map((tag) => `<${tag}>`).join(", ")}. Compute coordinates from rows in viewBox units, and give the <svg> a viewBox, role="img" and an aria-label. Put a <title> inside a shape for its tooltip.`,
  "SVG geometry props such as x, cx, r and strokeWidth are numbers. d, points, transform, viewBox and strokeDasharray are strings of numbers and path or transform commands. Round with Math.round or format with toFixed.",
  "fill and stroke take a colour value: none, currentColor, transparent, #hex, rgb(), hsl() or oklch(). Or set them with fill-* and stroke-* classes. SVG has no id, href, style, gradients, clip paths, images, links or animation.",
]

const guestStateGuidance = [
  "Datasets are arrays of flat JSON rows keyed by dataset name.",
  "Interactive stories export View({ datasets }, state), initialState({ datasets }) and reducer(state, action). Export the state functions together. Display-only stories export View({ datasets }).",
  "Keep the reducer pure and return the full next state as a plain JSON object (up to 16 KiB serialized). Uppercase catalog parts are available directly or by import from @ui.",
  'Bind a control with a descriptor such as onValueChange={{ type: "setYear" }}. Choose your own type and optional JSON payload. The reducer receives { type, payload?, value? }. The action.value comes from the control when it supplies one.',
  "Bind Select value, open and query to guest state through onValueChange, onOpenChange and onQueryChange. Use SelectLabel, SelectTrigger with SelectValue, and SelectContent with SelectItem children. For search, put SelectInput and a SelectList of items inside SelectContent. Select value may be null.",
  "Bind SegmentedControl value (string or null) through onValueChange and add SegmentedControlItem children. Bind Switch checked through onCheckedChange and add SwitchThumb. For visible switch text, put the Switch and a FieldLabel inside a Field. Otherwise name the Switch with aria-label.",
  "Bind Slider value through onValueChange. Use a number for one thumb and an array for a range. Nest SliderIndicator and named SliderThumb parts inside SliderTrack, inside SliderControl. SliderValue is optional.",
  "Bind Button through onClick. It dispatches the action without a value.",
  "An accepted write or edit keeps each key of the new initialState whose previous value has the same JSON type. Other keys take the new initial value. Rename a key or change its type to reset it.",
]

// The notes beside the catalog in list_components and in a view script's
// listComponents().
const componentNotes = [
  ...guestComponentGuidance,
  "A ? suffix marks an optional prop. Use JSX key for mapped children.",
  "Keep existing JSX keys when editing report blocks so the preview can highlight changes.",
  ...guestStateGuidance,
  ...classRules,
  ...svgGuidance,
  "Charts take flat rows. Set x and y to field names. For multiple series pass y field names in series. highlight compares against String(row[x]).",
  "Put one figure and Step children inside Scrolly. Set value to the active Step id.",
  "DataTable expects already sorted rows. Set sort to a field:asc or field:desc string and choose the direction in the reducer.",
]

// Captures stay small enough to send back within the hosted request limit.
// Each saved write is audited at phone and desktop widths, where stories
// render.
const viewScriptOptions = {
  maxCaptures: 2,
  maxCaptureBytes: 96 * 1024,
  viewports: [
    { width: 375, height: 800 },
    { width: 1280, height: 800 },
  ],
} as const

// The browser runs run_view_script with a live preview. A runner without a
// DOM offers it without one. "@ui" is the catalog's guest import module.
function viewScriptDefinitions(hasPreview: boolean) {
  return viewScriptSchema({ module: "@ui", hasPreview, ...viewScriptOptions })
}

const storyToolNames = {
  read_view: "read_story",
  edit_view: "edit_story",
  write_view: "write_story",
} as const

const toolDefinitions = {
  read_story: {
    ...viewToolSchemas.read_view,
    description:
      "Read the declaration outline and render budget with {}. Prefer declaration (e.g. initialState, reducer, View) or offset/limit for focused edits, or module to read a shared guest module. Only pass full: true when you need every file, such as before write_story.",
  },
  edit_element: viewToolSchemas.edit_element,
  edit_story: {
    ...viewToolSchemas.edit_view,
    description:
      "Replace exact spans in View.ts0.tsx or a shared guest module. Edits apply in order, each to the text the earlier ones left, and save together or not at all, so declare a component and use it in one call. Pass the exact module specifier for a shared module. Use a unique old_string or set replace_all to replace every occurrence. Omit line-number prefixes.",
  },
  write_story: {
    ...viewToolSchemas.write_view,
    description:
      "Replace View.ts0.tsx after a read_story({ full: true }). The preview renders it while you write, so follow the streaming order. Accepted edits keep compatible interaction state.",
  },
  list_components: {
    description:
      "Read the Story Studio catalog overview and guest action contract with {}. Pass a case-sensitive prefix such as Tabs to inspect matching component parts, props and required ancestors.",
    inputSchema: z.strictObject({
      prefix: z
        .string()
        .regex(/^[A-Za-z][A-Za-z0-9]*$/)
        .max(64)
        .optional(),
    }),
  },
  list_datasets: {
    description:
      "List available datasets with fields, row counts, units and sample rows.",
    inputSchema: z.strictObject({}),
  },
  describe_dataset: {
    description: "Describe one dataset by name.",
    inputSchema: z.strictObject({ name: z.string() }),
  },
} satisfies ToolSet

// The tools a browser conversation can hold.
const authorToolDefinitions = {
  ...toolDefinitions,
  run_view_script: viewScriptDefinitions(true).tools.run_view_script,
} satisfies ToolSet

const conversationTools = {
  ...authorToolDefinitions,
  web_search: { inputSchema: z.strictObject({}) },
} satisfies ToolSet

async function validateConversation(raw: unknown): Promise<UIMessage[] | null> {
  if (Array.isArray(raw) && raw.length === 0) {
    return []
  }
  const result = await safeValidateUIMessages({
    messages: raw,
    tools: conversationTools,
  })
  if (!result.success) {
    return null
  }
  const attachments = result.data.flatMap(({ parts }) =>
    parts.filter(({ type }) => type === "file")
  )
  const valid =
    attachments.length <= 1 &&
    result.data.every(({ role, parts }) =>
      role === "user"
        ? parts.every(
            (part) =>
              part.type === "text" ||
              (part.type === "file" && isChatImage(part))
          )
        : role === "assistant" &&
          parts.every(
            (part) =>
              part.type === "text" ||
              part.type === "reasoning" ||
              part.type === "step-start" ||
              part.type === "source-url" ||
              (isToolUIPart(part) &&
                // safeValidateUIMessages turns an errored call whose input
                // fails the tool's schema into a dynamic-tool part, so a
                // dynamic-tool part is admitted only in output-error.
                (isStaticToolUIPart(part)
                  ? part.state === "output-available" ||
                    part.state === "output-error"
                  : part.state === "output-error") &&
                (part.providerExecuted
                  ? getToolName(part) === "web_search"
                  : Object.hasOwn(authorToolDefinitions, getToolName(part))))
          )
    )
  if (!valid) {
    return null
  }
  return result.data.map((message) => ({
    ...message,
    parts: message.parts.map((part) =>
      part.type === "file"
        ? {
            type: part.type,
            mediaType: part.mediaType,
            url: part.url,
            filename: part.filename,
          }
        : part
    ),
  }))
}

export {
  authorToolDefinitions,
  componentNotes,
  guestComponentGuidance,
  guestStateGuidance,
  storyToolNames,
  streamingGuidance,
  svgGuidance,
  toolDefinitions,
  validateConversation,
  viewScriptDefinitions,
  viewScriptOptions,
}
