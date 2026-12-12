import type { z } from "zod"
import { describeComponents, listComponents } from "./catalog"
import { describeDataset, listDatasets } from "./datasets"
import { sourceAt, storyFailure, unknownStoryModule } from "./story"
import type { Story, StoryChange, StoryResult } from "./story"
import {
  numberLines,
  parseElementEdit,
  readSourceSlice,
  rejectedWrite,
  sourceLines,
} from "@ts0/ai/react"
import { declinedChange, runViewScript } from "./story-script"
import { componentNotes, toolDefinitions } from "./tool-definitions"

function reportEdit(outcome: StoryResult) {
  if (!outcome.ok) {
    return rejectedWrite(outcome)
  }
  return {
    ok: true,
    message: outcome.kept
      ? "Accepted. Interaction state keys that kept their type kept their values."
      : "Accepted. Interaction state was reset.",
    ...outcome.elementFeedback,
  }
}

// A declined change keeps the output shape the model knows.
function reportReview(outcome: StoryResult) {
  return !outcome.ok && outcome.error.code === declinedChange.error.code
    ? { declined: true, error: outcome.error.message }
    : reportEdit(outcome)
}

type WriteTool = "edit_story" | "edit_element" | "write_story"
// The tools that change the story, and so wait for the chat to be ready.
type ChangeTool = WriteTool | "run_view_script"

function isWriteTool(name: string): name is WriteTool {
  return (
    name === "edit_story" || name === "edit_element" || name === "write_story"
  )
}

function isChangeTool(name: string): name is ChangeTool {
  return isWriteTool(name) || name === "run_view_script"
}

async function runWrite<T>(
  name: WriteTool,
  input: unknown,
  apply: (data: StoryChange) => Promise<T>
): Promise<T | Extract<StoryResult, { ok: false }>> {
  if (name === "edit_element") {
    const parsed = toolDefinitions[name].inputSchema.safeParse(input)
    if (!parsed.success) {
      return storyFailure("INVALID_TOOL_INPUT", parsed.error.message)
    }
    const { module, ...elementInput } = parsed.data
    const result = parseElementEdit(elementInput)
    return result.ok
      ? apply({ element: result.edit, module })
      : storyFailure(result.code, result.message)
  }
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
  const proposal = await runWrite(name, input, (data) =>
    story.propose(data, message)
  )
  return proposal.ok ? proposal : rejectedWrite(proposal)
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
      return run(toolDefinitions[name].inputSchema, (input) => {
        const { module } = input
        const snapshot = story.read()
        const source = sourceAt(snapshot, module)
        if (source === undefined) {
          return unknownStoryModule(snapshot, module!)
        }
        const { modules, moduleSources, metrics } = snapshot
        const slice = readSourceSlice(source, input)
        if (!slice.ok) {
          return storyFailure(slice.code, slice.message)
        }
        const { ok, ...lines } = slice
        const fullRead = input.full === true && module === undefined
        story.readForModel(fullRead)
        return {
          ...lines,
          budget: metrics,
          ...(modules.length > 0 && { availableModules: modules }),
          ...(fullRead &&
            modules.length > 0 && {
              modules: Object.fromEntries(
                modules.map((name) => [
                  name,
                  numberLines(sourceLines(moduleSources[name])),
                ])
              ),
            }),
        }
      })
    case "write_story":
    case "edit_story":
    case "edit_element":
      return runWrite(name, input, (data) =>
        "source" in data
          ? story.writeFromAssistant(data.source, message)
          : "element" in data
            ? story.editElement(data.element, message, data.module)
            : story.edit(data, message)
      ).then(reportEdit)
    case "run_view_script":
      return runViewScript(story, input, message)
    case "list_datasets":
      return run(toolDefinitions[name].inputSchema, listDatasets)
    case "describe_dataset":
      return run(toolDefinitions[name].inputSchema, ({ name }) =>
        describeDataset(name)
      )
    case "list_components":
      return run(toolDefinitions[name].inputSchema, ({ prefix }) =>
        prefix
          ? { components: describeComponents(prefix) }
          : { components: listComponents(), notes: componentNotes }
      )
    default:
      return storyFailure("UNKNOWN_TOOL", "This tool is unavailable.")
  }
}

export {
  executeTool,
  isChangeTool,
  isWriteTool,
  proposeToolWrite,
  reportEdit,
  reportReview,
}
export type { ChangeTool, WriteTool }
