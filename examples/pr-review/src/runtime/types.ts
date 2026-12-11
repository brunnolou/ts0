type PrFileCategory = "ui" | "logic" | "tests" | "noise"

type PrFileStatus = "added" | "modified" | "deleted"

type PrFile = {
  readonly path: string
  readonly status: PrFileStatus
  readonly additions: number
  readonly deletions: number
  readonly category: PrFileCategory
  readonly language: string
  readonly patch: string
}

type PrCommit = {
  readonly sha: string
  readonly message: string
  readonly author: string
  readonly date: string
}

type PrCheck = {
  readonly name: string
  readonly status: "passed" | "failed" | "running"
  readonly duration: string
  readonly details: string
}

type PrComment = {
  readonly id: string
  readonly author: string
  readonly role: string
  readonly timestamp: string
  readonly body: string
  readonly filePath?: string
  readonly line?: number
}

type PullRequest = {
  readonly number: number
  readonly repo: string
  readonly title: string
  readonly state: "open" | "merged" | "closed"
  readonly author: string
  readonly baseBranch: string
  readonly headBranch: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly description: string
  readonly labels: readonly {
    readonly name: string
    readonly color: string
  }[]
  readonly reviewers: readonly {
    readonly handle: string
    readonly status: "approved" | "changes_requested" | "pending"
  }[]
  readonly additions: number
  readonly deletions: number
  readonly changedFiles: number
  readonly commits: readonly PrCommit[]
  readonly checks: readonly PrCheck[]
  readonly comments: readonly PrComment[]
  readonly files: readonly PrFile[]
}

type SummaryResult = {
  readonly summary: string
  readonly bullets: readonly string[]
  readonly cached: boolean
  readonly creditsCharged: number
  readonly focus: string
  readonly cacheKey: string
}

type SummaryEntry =
  | { readonly status: "ready"; readonly data: SummaryResult }
  | {
      readonly status: "error"
      readonly code: "CREDIT_LIMIT" | "VIEW_CALL_LIMIT" | "REQUEST_FAILED"
      readonly message: string
    }

type AiTelemetryEvent = {
  readonly timestamp: number
  readonly cacheKey: string
  readonly focus: string
  readonly cached: boolean
  readonly creditsCharged: number
  readonly durationMs: number
  readonly errorCode?: string
}

type SummarizeBoundaryState = {
  readonly creditsRemaining: number
  readonly initialCredits: number
  readonly maxCallsPerView: number
  readonly callsInCurrentView: number
  readonly cacheSize: number
}

type RuntimeMetrics = {
  readonly compileMs: number
  readonly renderMs: number
  readonly totalMs: number
  readonly loc: number
  readonly fuelUsed?: number
  readonly maxFuel?: number
  readonly peakMemory?: number
  readonly maxMemory?: number
  readonly localInteractions: number
  readonly llmStreamMs: number | null
  readonly vmRoundTrips: number
}

export type {
  AiTelemetryEvent,
  PrCheck,
  PrComment,
  PrCommit,
  PrFile,
  PrFileCategory,
  PrFileStatus,
  PullRequest,
  RuntimeMetrics,
  SummarizeBoundaryState,
  SummaryEntry,
  SummaryResult,
}
