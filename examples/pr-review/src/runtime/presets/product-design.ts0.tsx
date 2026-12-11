// Product & design brief: the pull request page reshaped for a PM or designer.
import { createSummarizer } from "reads"

export function initialState(data) {
  return {
    closed: [],
    reviewed: [],
    testsOpen: false,
    logicOpen: false,
    noiseOpen: false,
  }
}

export function reducer(state, action) {
  const path = action.payload?.path ?? ""
  const without = (list) => list.filter((item) => item !== path)
  switch (action.type) {
    case "setUiOpen":
      return {
        ...state,
        closed: action.value
          ? without(state.closed)
          : [...without(state.closed), path],
      }
    case "setReviewed":
      return {
        ...state,
        reviewed: action.value
          ? [...without(state.reviewed), path]
          : without(state.reviewed),
      }
    case "setTestsOpen":
      return { ...state, testsOpen: Boolean(action.value) }
    case "setLogicOpen":
      return { ...state, logicOpen: Boolean(action.value) }
    case "setNoiseOpen":
      return { ...state, noiseOpen: Boolean(action.value) }
    case "toggleNoise":
      return { ...state, noiseOpen: !state.noiseOpen }
    default:
      return state
  }
}

export function View(data, state) {
  const pr = data.pr
  return (
    <div className="flex min-h-screen flex-col bg-gh-canvas text-gh-fg">
      <RepoBar pr={pr} />
      <main className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-6 py-6">
        <PrHeader pr={pr} />
        <DesignSummary data={data} />
        <div className="flex items-start gap-6">
          <div className="flex min-w-0 flex-1 flex-col gap-5">
            <UiChanges pr={pr} state={state} />
            <TestsSection pr={pr} open={state.testsOpen} />
            <LogicReference pr={pr} open={state.logicOpen} />
            <NoiseBar pr={pr} open={state.noiseOpen} />
          </div>
          <BriefSidebar pr={pr} state={state} />
        </div>
      </main>
    </div>
  )
}

export function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`
}

export function initials(handle) {
  return (handle.split("-").at(1) ?? handle).slice(0, 2).toUpperCase()
}

export function baseName(path) {
  return path.slice(path.lastIndexOf("/") + 1)
}

export function filesIn(pr, category) {
  return pr.files.filter((file) => file.category === category)
}

export function creditLabel(result) {
  return result.cached
    ? "cached · 0 credits"
    : `${plural(result.creditsCharged, "credit")} charged`
}

export function RepoBar({ pr }) {
  const [owner, repo] = pr.repo.split("/")
  return (
    <header className="flex items-center gap-3 border-b border-gh-border bg-gh-inset px-6 py-3">
      <Ts0Logo size={28} />
      <Breadcrumb>
        <BreadcrumbList className="text-sm">
          <BreadcrumbItem>
            <BreadcrumbLink className="text-gh-fg">{owner}</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator>/</BreadcrumbSeparator>
          <BreadcrumbItem>
            <BreadcrumbPage className="font-semibold text-gh-fg">
              {repo}
            </BreadcrumbPage>
          </BreadcrumbItem>
          <BreadcrumbSeparator>/</BreadcrumbSeparator>
          <BreadcrumbItem>
            <BreadcrumbPage className="text-gh-fg-muted">
              Pull requests
            </BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <Badge variant="done" className="ml-2">
        <Icon name="sparkles" size={12} />
        Product & design view
      </Badge>
      <div className="ml-auto w-[260px]">
        <InputGroup className="h-8 border-gh-border bg-gh-canvas">
          <InputGroupAddon>
            <Icon name="search" size={14} />
          </InputGroupAddon>
          <InputGroupInput readOnly placeholder="Search or jump to…" />
          <InputGroupAddon align="inline-end">
            <Kbd>/</Kbd>
          </InputGroupAddon>
        </InputGroup>
      </div>
    </header>
  )
}

export function PrHeader({ pr }) {
  return (
    <section className="flex flex-col gap-3 border-b border-gh-border pb-4">
      <h1 className="text-[28px] leading-tight font-normal">
        {pr.title}{" "}
        <span className="font-light text-gh-fg-muted">#{pr.number}</span>
      </h1>
      <div className="flex flex-wrap items-center gap-2 text-sm text-gh-fg-muted">
        <Badge variant="success" className="rounded-full px-3 py-1">
          <Icon name="git-pull-request" size={14} />
          Open
        </Badge>
        <strong className="text-gh-fg">{pr.author}</strong>
        <span>wants to merge into</span>
        <code className="rounded-md bg-gh-accent/15 px-1.5 py-0.5 text-xs text-gh-accent-fg">
          {pr.baseBranch}
        </code>
        <span>from</span>
        <code className="rounded-md bg-gh-accent/15 px-1.5 py-0.5 text-xs text-gh-accent-fg">
          {pr.headBranch}
        </code>
        <span className="text-gh-success-fg">+{pr.additions}</span>
        <span className="text-gh-danger-fg">−{pr.deletions}</span>
        <span>{plural(pr.changedFiles, "file")}</span>
        {pr.labels.map((label) => (
          <Badge
            key={label.name}
            variant="outline"
            className={`rounded-full border-[#${label.color}] text-[#${label.color}]`}
          >
            {label.name}
          </Badge>
        ))}
      </div>
    </section>
  )
}

export function SummaryFallback() {
  return (
    <Card className="border-gh-border bg-gh-subtle">
      <CardHeader>
        <Skeleton className="h-5 w-2/3" />
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-5/6" />
        <Skeleton className="h-3 w-3/4" />
      </CardContent>
    </Card>
  )
}

export function SummaryError({ entry }) {
  return (
    <Alert variant="warning">
      <Icon name="coins" size={16} />
      <AlertTitle>
        {entry.code === "CREDIT_LIMIT"
          ? "No summary credits left"
          : entry.code === "VIEW_CALL_LIMIT"
            ? "Summary limit for this view reached"
            : "AI summary unavailable"}
      </AlertTitle>
      <AlertDescription>
        {entry.message} The UI diffs below are still complete.
      </AlertDescription>
    </Alert>
  )
}

export function DesignSummary({ data }) {
  const Summarize = createSummarizer(data.summaries)
  const files = filesIn(data.pr, "ui").map((file) => file.path)
  const focus = "product and design impact"
  return (
    <Summarize
      id="product-design"
      focus={focus}
      files={files}
      fallback={<SummaryFallback />}
      error={(entry) => <SummaryError entry={entry} />}
    >
      {(result) => (
        <Card className="border-gh-done-fg/50 bg-gh-done/10">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Icon name="sparkles" size={16} className="text-gh-done-fg" />
              {result.summary}
            </CardTitle>
            <CardDescription>
              What a customer sees change in checkout
            </CardDescription>
            <CardAction className="flex items-center gap-2">
              <Badge variant={result.cached ? "success" : "attention"}>
                <Icon name="coins" size={12} />
                {creditLabel(result)}
              </Badge>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Refresh summary"
                onCommand={{
                  type: "requestSummary",
                  payload: { id: "product-design", focus, files },
                }}
              >
                <Icon name="refresh-cw" size={14} />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2 text-sm">
              {result.bullets.map((bullet) => (
                <li key={bullet} className="flex gap-2">
                  <Icon
                    name="check"
                    size={14}
                    className="mt-0.5 text-gh-done-fg"
                  />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </Summarize>
  )
}

export function SectionTitle({ icon, title, detail }) {
  return (
    <div className="flex items-center gap-2">
      <Icon name={icon} size={16} className="text-gh-fg-muted" />
      <h2 className="text-base font-semibold">{title}</h2>
      <span className="text-sm text-gh-fg-muted">{detail}</span>
    </div>
  )
}

export function UiChanges({ pr, state }) {
  const files = filesIn(pr, "ui")
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle
        icon="eye"
        title="User-facing & copy changes"
        detail={plural(files.length, "file")}
      />
      <CopyCallout />
      {files.map((file) => (
        <UiFileCard
          key={file.path}
          file={file}
          open={!state.closed.includes(file.path)}
          reviewed={state.reviewed.includes(file.path)}
        />
      ))}
    </section>
  )
}

export function CopyCallout() {
  return (
    <Alert className="border-gh-accent/60 bg-gh-accent/10">
      <Icon name="message-square" size={16} className="text-gh-accent-fg" />
      <AlertTitle>Primary CTA copy changed</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-2">
        <code className="rounded-md bg-gh-diff-del px-2 py-0.5 text-gh-diff-del-fg line-through">
          Start free trial
        </code>
        <Icon name="chevron-right" size={14} />
        <code className="rounded-md bg-gh-diff-add px-2 py-0.5 text-gh-diff-add-fg">
          Activate usage plan
        </code>
        <span className="text-gh-fg-muted">
          in CheckoutDrawer.tsx, tests and e2e
        </span>
      </AlertDescription>
    </Alert>
  )
}

export function UiFileCard({ file, open, reviewed }) {
  return (
    <Collapsible
      open={open}
      onOpenChange={{ type: "setUiOpen", payload: { path: file.path } }}
      className={
        reviewed
          ? "overflow-hidden rounded-md border border-gh-success/60"
          : "overflow-hidden rounded-md border border-gh-border"
      }
    >
      <div className="flex items-center gap-2 bg-gh-subtle px-3 py-2 text-sm">
        <CollapsibleTrigger className="flex min-w-0 items-center gap-2 text-left">
          <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
          <Icon name="file-code" size={14} className="text-gh-fg-muted" />
          <code className="truncate font-semibold">{file.path}</code>
        </CollapsibleTrigger>
        <Badge variant={file.status === "added" ? "success" : "secondary"}>
          {file.status}
        </Badge>
        <span className="ml-auto text-xs">
          <span className="text-gh-success-fg">+{file.additions}</span>{" "}
          <span className="text-gh-danger-fg">−{file.deletions}</span>
        </span>
        <span className="flex items-center gap-1.5 text-xs text-gh-fg-muted">
          <Checkbox
            checked={reviewed}
            aria-label={`Mark ${file.path} as reviewed`}
            onCheckedChange={{
              type: "setReviewed",
              payload: { path: file.path },
            }}
          />
          Reviewed
        </span>
      </div>
      <CollapsibleContent>
        <DiffView
          path={file.path}
          patch={file.patch}
          language={file.language}
          maxLines={60}
        />
      </CollapsibleContent>
    </Collapsible>
  )
}

export function TestsSection({ pr, open }) {
  const files = filesIn(pr, "tests")
  return (
    <Collapsible
      open={open}
      onOpenChange={{ type: "setTestsOpen" }}
      className="rounded-md border border-gh-border"
    >
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm">
        <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
        <Icon name="list-checks" size={14} className="text-gh-fg-muted" />
        <span className="font-semibold">
          {files.length} test & snapshot files
        </span>
        <span className="ml-auto text-xs text-gh-fg-muted">
          Copy and threshold coverage
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-3 border-t border-gh-border p-3">
        {open
          ? files.map((file) => (
              <DiffView
                key={file.path}
                path={file.path}
                patch={file.patch}
                language={file.language}
                maxLines={30}
                compact
              />
            ))
          : null}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function LogicReference({ pr, open }) {
  const files = filesIn(pr, "logic")
  return (
    <Card size="sm" className="border-gh-border bg-gh-subtle">
      <Collapsible open={open} onOpenChange={{ type: "setLogicOpen" }}>
        <CardHeader>
          <CollapsibleTrigger className="flex w-full items-center gap-2 text-left text-sm">
            <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
            <Icon name="layers" size={14} className="text-gh-fg-muted" />
            <span className="font-semibold">Backend & schema reference</span>
            <span className="ml-auto text-xs text-gh-fg-muted">
              {files.map((file) => baseName(file.path)).join(", ")}
            </span>
          </CollapsibleTrigger>
        </CardHeader>
        <CollapsibleContent>
          <CardContent className="flex flex-col gap-3">
            {open
              ? files.map((file) => (
                  <DiffView
                    key={file.path}
                    path={file.path}
                    patch={file.patch}
                    language={file.language}
                    maxLines={30}
                    compact
                  />
                ))
              : null}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  )
}

export function NoiseBar({ pr, open }) {
  const files = filesIn(pr, "noise")
  const names = files.map((file) => baseName(file.path)).join(", ")
  return (
    <Collapsible
      open={open}
      onOpenChange={{ type: "setNoiseOpen" }}
      className="rounded-md border border-dashed border-gh-border-muted"
    >
      <div className="flex items-center gap-2 px-3 py-2 text-xs text-gh-fg-muted">
        <Icon name={open ? "eye" : "eye-off"} size={14} />
        <span>
          {files.length} noise files {open ? "shown" : "hidden"} ({names})
        </span>
        <Button
          variant="link"
          size="xs"
          className="ml-auto"
          onClick={{ type: "toggleNoise" }}
        >
          {open ? "Hide" : "Show anyway"}
        </Button>
      </div>
      <CollapsibleContent className="flex flex-col gap-3 border-t border-gh-border-muted p-3">
        {open
          ? files.map((file) => (
              <DiffView
                key={file.path}
                path={file.path}
                patch={file.patch}
                language={file.language}
                maxLines={file.path === "package-lock.json" ? 90 : 30}
                compact
              />
            ))
          : null}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function BriefSidebar({ pr, state }) {
  const ui = filesIn(pr, "ui")
  const done = ui.filter((file) => state.reviewed.includes(file.path)).length
  const percent = ui.length === 0 ? 0 : Math.round((done / ui.length) * 100)
  const notes = pr.comments.filter(
    (comment) =>
      comment.role === "Product design" ||
      ui.some((file) => file.path === comment.filePath)
  )
  return (
    <aside className="sticky top-4 flex w-[296px] shrink-0 flex-col gap-4">
      <Card size="sm" className="border-gh-border bg-gh-subtle">
        <CardHeader>
          <CardTitle className="text-sm">Design review progress</CardTitle>
        </CardHeader>
        <CardContent>
          <Progress value={percent}>
            <ProgressLabel className="text-xs text-gh-fg-muted">
              {done} of {ui.length} UI files reviewed
            </ProgressLabel>
          </Progress>
        </CardContent>
      </Card>
      {notes.map((comment) => (
        <Card
          key={comment.id}
          size="sm"
          className="border-gh-border bg-gh-canvas"
        >
          <CardHeader className="flex flex-row items-center gap-2">
            <Avatar size="sm">
              <AvatarFallback className="text-[10px]">
                {initials(comment.author)}
              </AvatarFallback>
            </Avatar>
            <CardTitle className="text-xs">{comment.role}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-gh-fg-muted">
            {comment.body}
          </CardContent>
        </Card>
      ))}
      <Card size="sm" className="border-gh-border bg-gh-canvas">
        <CardHeader>
          <CardTitle className="text-sm">Reviewers</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          {pr.reviewers.map((reviewer) => (
            <div key={reviewer.handle} className="flex items-center gap-2">
              <span className="truncate">{reviewer.handle}</span>
              <Badge
                className="ml-auto"
                variant={
                  reviewer.status === "approved"
                    ? "success"
                    : reviewer.status === "changes_requested"
                      ? "destructive"
                      : "attention"
                }
              >
                {reviewer.status === "changes_requested"
                  ? "changes"
                  : reviewer.status}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </aside>
  )
}
