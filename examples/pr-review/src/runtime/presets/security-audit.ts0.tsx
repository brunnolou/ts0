// Logic & schema audit: the pull request page reshaped for a security review.
import { createSummarizer } from "reads"

export function initialState(data) {
  return {
    checked: [],
    closed: [],
    otherOpen: false,
    otherFiles: [],
    signedOff: false,
  }
}

export function reducer(state, action) {
  const id = action.payload?.id ?? action.payload?.path ?? ""
  const without = (list) => list.filter((item) => item !== id)
  switch (action.type) {
    case "setCheck":
      return {
        ...state,
        checked: action.value
          ? [...without(state.checked), id]
          : without(state.checked),
        signedOff: action.value ? state.signedOff : false,
      }
    case "setFileOpen":
      return {
        ...state,
        closed: action.value
          ? without(state.closed)
          : [...without(state.closed), id],
      }
    case "setOtherOpen":
      return { ...state, otherOpen: Boolean(action.value) }
    case "toggleOther":
      return { ...state, otherOpen: !state.otherOpen }
    case "setOtherFileOpen":
      return {
        ...state,
        otherFiles: action.value
          ? [...without(state.otherFiles), id]
          : without(state.otherFiles),
      }
    case "signOff":
      return {
        ...state,
        signedOff: state.checked.length >= (action.payload?.total ?? 1),
      }
    default:
      return state
  }
}

export const checklist = () => [
  {
    id: "rls",
    label: "RLS WITH CHECK policy verified",
    detail:
      "Billing admins can edit cap settings; usage counters stay writable only by the billing service.",
  },
  {
    id: "race",
    label: "Idempotency & concurrency race checked",
    detail:
      "Concurrent deductions lock the account row or use a conditional update; a retried request cannot charge twice.",
  },
  {
    id: "cap",
    label: "Credit cap enforcement verified",
    detail:
      "Usage above the hard cap is rejected on the server, not only by the disabled checkout button.",
  },
  {
    id: "admin",
    label: "Admin bypass audited",
    detail:
      "No role or service key skips the cap check outside the billing service.",
  },
]

export function View(data, state) {
  const pr = data.pr
  return (
    <div className="flex min-h-screen flex-col bg-gh-canvas text-gh-fg">
      <RepoBar pr={pr} />
      <main className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-6 py-6">
        <PrHeader pr={pr} />
        <RiskSummary data={data} />
        <div className="flex items-start gap-6">
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <CriticalFiles pr={pr} closed={state.closed} />
            <HiddenFiles pr={pr} state={state} />
          </div>
          <AuditSidebar pr={pr} state={state} />
        </div>
      </main>
    </div>
  )
}

export function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`
}

export function isCritical(file) {
  return file.category === "logic"
}

export function riskOf(file) {
  return file.path.endsWith(".sql")
    ? "Permissions · RLS"
    : "Billing · concurrency"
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
              Security review
            </BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <Badge variant="destructive" className="ml-2">
        <Icon name="shield-alert" size={12} />
        Logic & schema audit
      </Badge>
      <div className="ml-auto w-[260px]">
        <InputGroup className="h-8 border-gh-border bg-gh-canvas">
          <InputGroupAddon>
            <Icon name="search" size={14} />
          </InputGroupAddon>
          <InputGroupInput readOnly placeholder="Search code, policies…" />
          <InputGroupAddon align="inline-end">
            <Kbd>/</Kbd>
          </InputGroupAddon>
        </InputGroup>
      </div>
    </header>
  )
}

export function PrHeader({ pr }) {
  const billing = pr.reviewers.find(
    (reviewer) => reviewer.status === "changes_requested"
  )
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
        <span>wants to merge</span>
        <code className="rounded-md bg-gh-accent/15 px-1.5 py-0.5 text-xs text-gh-accent-fg">
          {pr.headBranch}
        </code>
        <span>into</span>
        <code className="rounded-md bg-gh-accent/15 px-1.5 py-0.5 text-xs text-gh-accent-fg">
          {pr.baseBranch}
        </code>
        <span className="text-gh-success-fg">+{pr.additions}</span>
        <span className="text-gh-danger-fg">−{pr.deletions}</span>
        <span>{plural(pr.changedFiles, "file")}</span>
        {billing ? (
          <Badge variant="destructive">
            <Icon name="x-circle" size={12} />
            {billing.handle} requested changes
          </Badge>
        ) : null}
      </div>
    </section>
  )
}

export function RiskError({ entry }) {
  return (
    <Alert variant="warning">
      <Icon name="coins" size={16} />
      <AlertTitle>
        {entry.code === "CREDIT_LIMIT"
          ? "No summary credits left: audit the diffs manually"
          : entry.code === "VIEW_CALL_LIMIT"
            ? "Summary limit for this view reached"
            : "AI risk summary unavailable"}
      </AlertTitle>
      <AlertDescription>{entry.message}</AlertDescription>
    </Alert>
  )
}

export function RiskSummary({ data }) {
  const Summarize = createSummarizer(data.summaries)
  const files = data.pr.files.filter(isCritical).map((file) => file.path)
  return (
    <Summarize
      id="security-audit"
      focus="security, permissions and billing risks"
      files={files}
      fallback={<Skeleton className="h-32 w-full rounded-md" />}
      error={(entry) => <RiskError entry={entry} />}
    >
      {(result) => (
        <Card className="border-gh-danger-fg/60 bg-gh-danger/10">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Icon
                name="shield-alert"
                size={16}
                className="text-gh-danger-fg"
              />
              {result.summary}
            </CardTitle>
            <CardAction>
              <Badge variant={result.cached ? "success" : "attention"}>
                <Icon name="coins" size={12} />
                {result.cached
                  ? "cached · 0 credits"
                  : `${plural(result.creditsCharged, "credit")} charged`}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2 text-sm">
              {result.bullets.map((bullet) => (
                <li key={bullet} className="flex gap-2">
                  <Icon
                    name="alert-triangle"
                    size={14}
                    className="mt-0.5 shrink-0 text-gh-attention-fg"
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

export function CriticalFiles({ pr, closed }) {
  const files = pr.files.filter(isCritical)
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Icon name="lock" size={16} className="text-gh-danger-fg" />
        <h2 className="text-base font-semibold">Critical logic & SQL schema</h2>
        <Badge variant="destructive">{plural(files.length, "file")}</Badge>
      </div>
      {files.map((file) => (
        <CriticalFile
          key={file.path}
          file={file}
          open={!closed.includes(file.path)}
          comments={pr.comments.filter(
            (comment) => comment.filePath === file.path
          )}
        />
      ))}
    </section>
  )
}

export function CriticalFile({ file, open, comments }) {
  return (
    <Collapsible
      open={open}
      onOpenChange={{ type: "setFileOpen", payload: { path: file.path } }}
      className="overflow-hidden rounded-md border border-gh-danger-fg/50"
    >
      <div className="flex items-center gap-2 bg-gh-subtle px-3 py-2 text-sm">
        <CollapsibleTrigger className="flex min-w-0 items-center gap-2 text-left">
          <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
          <code className="truncate font-semibold">{file.path}</code>
        </CollapsibleTrigger>
        <Badge variant="destructive">{riskOf(file)}</Badge>
        <span className="ml-auto text-xs">
          <span className="text-gh-success-fg">+{file.additions}</span>{" "}
          <span className="text-gh-danger-fg">−{file.deletions}</span>
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Copy file path"
          onCommand={{ type: "copyText", payload: { text: file.path } }}
        >
          <Icon name="copy" size={12} />
        </Button>
      </div>
      <CollapsibleContent>
        <DiffView
          path={file.path}
          patch={file.patch}
          language={file.language}
          maxLines={120}
        />
        {comments.map((comment) => (
          <div
            key={comment.id}
            className="flex gap-2 border-t border-gh-border bg-gh-attention/10 px-3 py-2 text-sm"
          >
            <Icon
              name="message-square"
              size={14}
              className="mt-0.5 text-gh-attention-fg"
            />
            <span>
              <strong>{comment.role}</strong>
              <span className="text-gh-fg-muted">
                {" "}
                on line {comment.line}:{" "}
              </span>
              {comment.body}
            </span>
          </div>
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function HiddenFiles({ pr, state }) {
  const others = pr.files.filter((file) => !isCritical(file))
  const count = (category) =>
    others.filter((file) => file.category === category).length
  return (
    <Collapsible
      open={state.otherOpen}
      onOpenChange={{ type: "setOtherOpen" }}
      className="rounded-md border border-dashed border-gh-border-muted"
    >
      <div className="flex items-center gap-2 px-3 py-2 text-xs text-gh-fg-muted">
        <Icon name={state.otherOpen ? "eye" : "eye-off"} size={14} />
        <span>
          {others.length} non-security files{" "}
          {state.otherOpen ? "shown" : "hidden"} ({count("ui")} UI,{" "}
          {count("tests")} tests, {count("noise")} config/lock)
        </span>
        <Button
          variant="link"
          size="xs"
          className="ml-auto"
          onClick={{ type: "toggleOther" }}
        >
          {state.otherOpen ? "Hide" : "Show"}
        </Button>
      </div>
      <CollapsibleContent className="flex flex-col border-t border-gh-border-muted">
        {state.otherOpen
          ? others.map((file) => (
              <OtherFile
                key={file.path}
                file={file}
                open={state.otherFiles.includes(file.path)}
              />
            ))
          : null}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function OtherFile({ file, open }) {
  return (
    <Collapsible
      open={open}
      onOpenChange={{ type: "setOtherFileOpen", payload: { path: file.path } }}
      className="border-b border-gh-border-muted last:border-b-0"
    >
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs">
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        <code className="truncate">{file.path}</code>
        <Badge variant="secondary" className="ml-auto">
          {file.category}
        </Badge>
        <span className="text-gh-fg-muted">
          +{file.additions} −{file.deletions}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {open ? (
          <DiffView
            path={file.path}
            patch={file.patch}
            language={file.language}
            maxLines={40}
            compact
          />
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function AuditSidebar({ pr, state }) {
  const items = checklist()
  const done = items.filter((item) => state.checked.includes(item.id)).length
  const percent = Math.round((done / items.length) * 100)
  const gates = pr.checks.filter(
    (check) =>
      check.name === "SQL migration lint" || check.name === "Unit tests"
  )
  return (
    <aside className="sticky top-4 flex w-[320px] shrink-0 flex-col gap-4">
      <Card size="sm" className="border-gh-border bg-gh-subtle">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Icon name="list-checks" size={14} />
            Security review checklist
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Progress value={percent}>
            <ProgressLabel className="text-xs text-gh-fg-muted">
              {done} of {items.length} verified · {percent}%
            </ProgressLabel>
          </Progress>
          {items.map((item) => (
            <ChecklistRow
              key={item.id}
              item={item}
              checked={state.checked.includes(item.id)}
            />
          ))}
        </CardContent>
        <CardFooter className="flex flex-col items-stretch gap-2">
          {state.signedOff ? (
            <Alert variant="success">
              <Icon name="check-circle" size={16} />
              <AlertTitle>Audit signed off</AlertTitle>
              <AlertDescription>
                All four checks verified for #{pr.number}.
              </AlertDescription>
            </Alert>
          ) : (
            <Button
              size="sm"
              disabled={done < items.length}
              onClick={{ type: "signOff", payload: { total: items.length } }}
            >
              <Icon name="lock" size={14} />
              Sign off audit
            </Button>
          )}
        </CardFooter>
      </Card>
      <Card size="sm" className="border-gh-border bg-gh-canvas">
        <CardHeader>
          <CardTitle className="text-sm">Relevant checks</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          {gates.map((check) => (
            <div key={check.name} className="flex items-center gap-2">
              <Icon
                name={check.status === "passed" ? "check-circle" : "x-circle"}
                size={14}
                className={
                  check.status === "passed"
                    ? "text-gh-success-fg"
                    : "text-gh-danger-fg"
                }
              />
              <span>{check.name}</span>
              <span className="ml-auto text-xs text-gh-fg-muted">
                {check.duration}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </aside>
  )
}

export function ChecklistRow({ item, checked }) {
  return (
    <div className="flex items-start gap-2 text-sm">
      <Checkbox
        className="mt-0.5"
        checked={checked}
        aria-label={item.label}
        onCheckedChange={{ type: "setCheck", payload: { id: item.id } }}
      />
      <div className="flex flex-col gap-0.5">
        <span className={checked ? "text-gh-success-fg" : "font-semibold"}>
          {item.label}
        </span>
        <span className="text-xs text-gh-fg-muted">{item.detail}</span>
      </div>
    </div>
  )
}
