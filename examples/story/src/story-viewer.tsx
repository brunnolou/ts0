import "./configure-zod"
import { useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"
import { createStory } from "./story"
import type { Story } from "./story"
import { useStoryReport } from "./story-report"
import { readStoryFragment } from "./story-share"
import "./story.css"

function SharedStory({ story }: { story: Story }) {
  const snapshot = useSyncExternalStore(story.subscribe, story.read)
  const { report } = useStoryReport(story, snapshot)
  return <main className="shared-story">{report}</main>
}

async function openSharedStory(container: HTMLElement, fragment: string) {
  const root = createRoot(container)
  try {
    const snapshot = await readStoryFragment(fragment)
    const story = await createStory(
      snapshot.source,
      snapshot.state,
      undefined,
      snapshot.modules
    )
    root.render(<SharedStory story={story} />)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    root.render(
      <main className="shared-story-error">
        <h1>This story couldn’t open</h1>
        <p>{message.slice(0, 1000)}</p>
      </main>
    )
  }
}

export { openSharedStory }
