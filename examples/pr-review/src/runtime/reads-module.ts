import summaryKeySource from "./summary-key.ts?raw"

/**
 * The shared guest library behind on-demand summary reads. It follows the
 * `@ts0/react` pattern "On-demand reads without blocking siblings": a
 * `<Summarize>` that has no entry yet renders a `<SummaryRequest>` host
 * element, which asks the host for the summary once it mounts. The host
 * stores the result in `data.summaries` and renders the view again, so the
 * guest keeps its reducer state and owns every pixel of the result.
 */
const READS_MODULE_NAME = "reads"

const readsModuleSource = `import {
  Alert,
  AlertDescription,
  AlertTitle,
  Skeleton,
  SummaryRequest,
} from "@ui"

${summaryKeySource}

export function createSummarizer(summaries) {
  return ({ id, focus, files, input, fallback, error, children }) => {
    const entry = summaries[summaryKey(id, focus, files, input)]
    if (entry === undefined) {
      return (
        <SummaryRequest id={id} focus={focus} files={files} input={input}>
          {fallback ?? <Skeleton className="h-20 w-full" />}
        </SummaryRequest>
      )
    }
    if (entry.status === "error") {
      if (error) {
        return error(entry)
      }
      return (
        <Alert variant="warning">
          <AlertTitle>AI Summary unavailable ({entry.code})</AlertTitle>
          <AlertDescription>{entry.message}</AlertDescription>
        </Alert>
      )
    }
    return children(entry.data)
  }
}
`

export { READS_MODULE_NAME, readsModuleSource }
