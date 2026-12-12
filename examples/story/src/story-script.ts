import { auditViewLayout, createTs0ViewScriptTools } from "@ts0/ai/view-script"
import type {
  LayoutAudit,
  PreviewAdapter,
  ViewDocument,
  ViewScriptOutput,
} from "@ts0/ai/view-script"
import { catalog } from "./catalog"
import { storyData, storyFailure } from "./story"
import type { Story, StoryProposal, StoryResult } from "./story"
import { componentNotes, viewScriptOptions } from "./tool-definitions"

// The user's answer to a proposed change: the applied result, a stale
// proposal, or `declinedChange`.
type StoryReview = (proposal: StoryProposal) => Promise<StoryResult>

const declinedChange = storyFailure(
  "DECLINED",
  "The user declined this change. Do not retry it."
)

/**
 * The story as a view script's document. A commit is stale only when the story
 * moved past the revision the script read. With `review`, the commit waits for
 * the user's answer.
 */
function storyDocument(
  story: Story,
  message?: string,
  review?: StoryReview
): ViewDocument {
  return {
    read() {
      const { revision, source, moduleSources } = story.read()
      return Object.keys(moduleSources).length > 0
        ? { revision, source, modules: moduleSources }
        : { revision, source }
    },
    async commit(revision, { source, modules = {} }) {
      if (typeof revision !== "number") {
        return false
      }
      const change = { revision, source, modules }
      let result: StoryResult
      if (review) {
        const proposal = await story.propose(change, message)
        result = proposal.ok ? await review(proposal) : proposal
      } else {
        result = await story.applyAssistant(change, message)
      }
      if (result.ok) {
        return true
      }
      const { code, message: reason } = result.error
      return code === "STALE_SOURCE" ? false : { code, message: reason }
    },
  }
}

/**
 * Runs `run_view_script` against the story. `preview` mounts drafts in the
 * browser; a runner without a DOM omits it.
 */
function runViewScript(
  story: Story,
  input: unknown,
  message?: string,
  preview?: PreviewAdapter,
  review?: StoryReview
): Promise<ViewScriptOutput> {
  // The tools keep no state between runs, so each run creates its own.
  const { execute } = createTs0ViewScriptTools({
    catalog,
    data: storyData,
    compileView: story.compileView,
    componentNotes,
    ...viewScriptOptions,
  })
  return execute(
    "run_view_script",
    input,
    storyDocument(story, message, review),
    preview
  )
}

/**
 * Adds the saved story's layout audit, at the viewports a committed script is
 * audited at, to the output of a direct write that was saved. Without
 * `preview`, the output stays as it is.
 */
async function withLayout(
  story: Story,
  output: unknown,
  preview: PreviewAdapter | undefined
): Promise<unknown> {
  if (
    preview === undefined ||
    typeof output !== "object" ||
    output === null ||
    (output as { ok?: unknown }).ok !== true
  ) {
    return output
  }
  const { source, moduleSources } = story.read()
  const { view, components, styles } = story.compileView({
    source,
    modules: moduleSources,
  })
  const layout: LayoutAudit[] = await auditViewLayout(preview, {
    view,
    data: storyData,
    components,
    styles,
    viewports: viewScriptOptions.viewports,
  })
  return { ...output, layout }
}

export { declinedChange, runViewScript, storyDocument, withLayout }
export type { StoryReview }
