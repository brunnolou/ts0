import {
  getStaticToolName,
  isStaticToolUIPart,
  safeValidateUIMessages,
} from "ai"
import type { ToolSet, UIMessage } from "ai"
import { z } from "zod"
import { isChatImage } from "./chat-images.ts"
import { svgTags } from "./intrinsic-tags.ts"

const guestComponentGuidance = [
  "The functions in the story source after View are the report's own components. They are guest code like the view. Edit, replace or remove them, or add new ones with edit_story.",
  "list_components lists the host primitives: the allowed HTML and SVG tags and the host components that need browser behavior. A guest component composes them. Its name never needs registering.",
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
  "SVG geometry props such as x, cx, r and strokeWidth are numbers. d, points, transform, viewBox and strokeDasharray are strings of numbers and path or transform commands. Round with Math.round; there is no toFixed.",
  "fill and stroke take a colour value: none, currentColor, transparent, #hex, rgb(), hsl() or oklch(). Or set them with fill-* and stroke-* classes. SVG has no id, href, style, gradients, clip paths, images, links or animation.",
]

const guestStateGuidance = [
  "Datasets are arrays of flat JSON rows keyed by dataset name.",
  "Interactive stories export View({ datasets }, state), initialState({ datasets }) and reducer(state, action). Export the state functions together. Display-only stories export View({ datasets }).",
  "Keep the reducer pure and return the full next state as a plain JSON object (up to 16 KiB serialized). Modules can import only inert catalog tags.",
  'Bind a control with a descriptor such as onValueChange={{ type: "setYear" }}. Choose your own type and optional JSON payload. The reducer receives { type, payload?, value? }. The action.value comes from the control when it supplies one.',
  "Bind Select value, open and query to guest state through onValueChange, onOpenChange and onQueryChange. Use SelectLabel, SelectTrigger with SelectValue, and SelectContent with SelectItem children. For search, put SelectInput and a SelectList of items inside SelectContent. Select value may be null.",
  "Bind SegmentedControl value (string or null) through onValueChange and add SegmentedControlItem children. Bind Switch checked through onCheckedChange and add SwitchThumb. For visible switch text, put the Switch and a FieldLabel inside a Field. Otherwise name the Switch with aria-label.",
  "Bind the single-thumb Slider value through onValueChange. Put SliderTrack with SliderIndicator and a named SliderThumb inside SliderControl. SliderValue is optional.",
  "An accepted write or edit keeps each key of the new initialState whose previous value has the same JSON type. Other keys take the new initial value. Rename a key or change its type to reset it.",
]

const sourceText = z.string().max(100_000)
const toolDefinitions = {
  read_story: {
    description:
      "Read the current accepted TSX source and any shared guest modules.",
    inputSchema: z.strictObject({}),
  },
  write_story: {
    description:
      "Replace the TSX source. The preview renders it while you write, so follow the streaming order. An accepted write keeps compatible interaction state. On INVALID_CLASS, fix the proposal and retry. On STALE_SOURCE, read_story and adapt the change to the current source.",
    inputSchema: z.strictObject({ source: sourceText }),
  },
  edit_story: {
    description:
      "Replace one exact, unique span in View.ts0.tsx or a shared guest module. Pass the exact module specifier to edit a module. An accepted edit keeps compatible interaction state. On INVALID_CLASS, fix the proposal and retry. On STALE_SOURCE, read_story and adapt the change to the current source.",
    inputSchema: z.strictObject({
      find: sourceText.min(1),
      replace: sourceText,
      module: z.string().optional(),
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
  list_components: {
    description:
      "Read the host primitives with their props and required ancestors, how guest components compose them, and the guest state and action contract. The story's own components are in its source.",
    inputSchema: z.strictObject({}),
  },
} satisfies ToolSet

const conversationTools = {
  ...toolDefinitions,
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
              (isStaticToolUIPart(part) &&
                (part.providerExecuted
                  ? getStaticToolName(part) === "web_search"
                  : Object.hasOwn(toolDefinitions, getStaticToolName(part))) &&
                (part.state === "output-available" ||
                  part.state === "output-error"))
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
  guestComponentGuidance,
  guestStateGuidance,
  streamingGuidance,
  svgGuidance,
  toolDefinitions,
  validateConversation,
}
