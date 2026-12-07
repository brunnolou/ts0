import type { z } from "zod"
import { listComponents } from "./catalog"
import { describeDataset, listDatasets } from "./datasets"
import { classRules } from "./guest-class-rules"
import { storyFailure } from "./story"
import type { Story, StoryChange, StoryResult } from "./story"
import {
  guestComponentGuidance,
  guestStateGuidance,
  svgGuidance,
  toolDefinitions,
} from "./tool-definitions"

function reportEdit(outcome: StoryResult) {
  if (!outcome.ok) {
    return outcome
  }
  return {
    ok: true,
    message: outcome.kept
      ? "Accepted. Interaction state keys that kept their type kept their values."
      : "Accepted. Interaction state was reset.",
  }
}

type WriteTool = "edit_story" | "write_story"

function isWriteTool(name: string): name is WriteTool {
  return name === "edit_story" || name === "write_story"
}

function runWrite<T>(
  name: WriteTool,
  input: unknown,
  apply: (data: StoryChange) => T
) {
  const parsed = toolDefinitions[name].inputSchema.safeParse(input)
  return parsed.success
    ? apply(parsed.data)
    : storyFailure("INVALID_TOOL_INPUT", parsed.error.message)
}

async function proposeToolWrite(
  story: Story,
  name: WriteTool,
  input: unknown,
  message: string
) {
  return runWrite(name, input, (data) => story.propose(data, message))
}

// `message` identifies the assistant message that produces a revision.
function executeTool(
  story: Story,
  name: string,
  input: unknown,
  message?: string
): unknown {
  function run<T>(schema: z.ZodType<T>, apply: (data: T) => unknown) {
    const parsed = schema.safeParse(input)
    if (!parsed.success) {
      return storyFailure("INVALID_TOOL_INPUT", parsed.error.message)
    }
    return apply(parsed.data)
  }
  switch (name) {
    case "read_story":
      return run(toolDefinitions[name].inputSchema, () => {
        const { source, metrics, modules, moduleSources } = story.readForModel()
        return {
          source,
          budget: metrics,
          ...(modules.length > 0 && { modules: moduleSources }),
        }
      })
    case "write_story":
    case "edit_story":
      return runWrite(name, input, async (data) =>
        reportEdit(
          await ("source" in data
            ? story.writeFromAssistant(data.source, message)
            : story.edit(data.find, data.replace, message, data.module))
        )
      )
    case "list_datasets":
      return run(toolDefinitions[name].inputSchema, listDatasets)
    case "describe_dataset":
      return run(toolDefinitions[name].inputSchema, ({ name }) =>
        describeDataset(name)
      )
    case "list_components":
      return run(toolDefinitions[name].inputSchema, () => ({
        components: listComponents(),
        notes: [
          ...guestComponentGuidance,
          "A ? suffix marks an optional prop. Use JSX key for mapped children.",
          "Keep existing JSX keys when editing report blocks so the preview can highlight changes.",
          ...guestStateGuidance,
          ...classRules,
          ...svgGuidance,
          "Charts take flat rows. Set x and y to field names. For multiple series pass y field names in series. highlight compares against String(row[x]).",
          "Put one figure and Step children inside Scrolly. Set value to the active Step id.",
          "DataTable expects already sorted rows. Set sort to a field:asc or field:desc string and choose the direction in the reducer.",
        ],
      }))
    default:
      return storyFailure("UNKNOWN_TOOL", "This tool is unavailable.")
  }
}

export { executeTool, isWriteTool, proposeToolWrite, reportEdit }
export type { WriteTool }
