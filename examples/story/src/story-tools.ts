import type { z } from "zod"
import { listComponents } from "./catalog"
import { describeDataset, listDatasets } from "./datasets"
import { classRules } from "./guest-class-rules"
import { storyFailure } from "./story"
import type { Story } from "./story"
import {
  guestComponentGuidance,
  guestStateGuidance,
  svgGuidance,
  toolDefinitions,
} from "./tool-definitions"

async function reportEdit(result: ReturnType<Story["write"]>) {
  const outcome = await result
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
        const { source, metrics } = story.readForModel()
        return { source, budget: metrics }
      })
    case "write_story":
      return run(toolDefinitions[name].inputSchema, ({ source }) =>
        reportEdit(story.writeFromAssistant(source, message))
      )
    case "edit_story":
      return run(toolDefinitions[name].inputSchema, ({ find, replace }) =>
        reportEdit(story.edit(find, replace, message))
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

export { executeTool }
