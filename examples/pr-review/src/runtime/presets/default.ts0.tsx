// Classic GitHub view: the pull request body, Files changed first.

export function initialState(data) {
  return {
    tab: "files",
    query: "",
    treeOpen: true,
    collapsed: [],
    viewed: [],
    selected: "",
  }
}

export function reducer(state, action) {
  const path = action.payload?.path ?? ""
  const without = (list) => list.filter((item) => item !== path)
  switch (action.type) {
    case "setTab":
      return { ...state, tab: action.value }
    case "setQuery":
      return { ...state, query: action.value ?? "" }
    case "clearQuery":
      return { ...state, query: "" }
    case "toggleTree":
      return { ...state, treeOpen: !state.treeOpen }
    case "setFileOpen":
      return {
        ...state,
        collapsed: action.value
          ? without(state.collapsed)
          : [...without(state.collapsed), path],
      }
    case "setViewed":
      return action.value
        ? {
            ...state,
            viewed: [...without(state.viewed), path],
            collapsed: [...without(state.collapsed), path],
          }
        : {
            ...state,
            viewed: without(state.viewed),
            collapsed: without(state.collapsed),
          }
    case "selectFile":
      return {
        ...state,
        tab: "files",
        selected: path,
        collapsed: without(state.collapsed),
      }
    case "collapseAll":
      return { ...state, collapsed: action.payload?.paths ?? [] }
    case "expandAll":
      return { ...state, collapsed: [] }
    default:
      return state
  }
}

export function View(data, state) {
  const pr = data.pr
  return (
    <div className="mx-auto flex w-full max-w-[1280px] @container flex-col gap-5 px-4 py-6 sm:px-6">
      <PrHeader pr={pr} />
      <Tabs value={state.tab} onValueChange={{ type: "setTab" }}>
        <PrTabs pr={pr} />
        <TabsContent value="conversation" className="min-w-0 pt-3">
          {state.tab === "conversation" ? <ConversationTab pr={pr} /> : null}
        </TabsContent>
        <TabsContent value="commits" className="min-w-0 pt-3">
          {state.tab === "commits" ? <CommitsTab pr={pr} /> : null}
        </TabsContent>
        <TabsContent value="checks" className="min-w-0 pt-3">
          {state.tab === "checks" ? <ChecksTab pr={pr} /> : null}
        </TabsContent>
        <TabsContent value="files" className="min-w-0 pt-3">
          {state.tab === "files" ? <FilesTab pr={pr} state={state} /> : null}
        </TabsContent>
      </Tabs>
    </div>
  )
}

export function byPath(a, b) {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0
}

export function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`
}

export function initials(handle) {
  return (handle.split("-").at(1) ?? handle).slice(0, 2).toUpperCase()
}

export function shortSha(sha) {
  return sha.slice(0, 7)
}

export function dayOf(iso) {
  return iso.slice(0, 10)
}

export function statusVariant(status) {
  return status === "passed" || status === "approved"
    ? "success"
    : status === "failed" || status === "changes_requested"
      ? "destructive"
      : "attention"
}

export function fileIcon(status) {
  return status === "added"
    ? "file-plus"
    : status === "deleted"
      ? "file-minus"
      : "file-diff"
}

export function PrHeader({ pr }) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h1 className="text-[28px] leading-tight font-normal break-words sm:text-[30px]">
        {pr.title}{" "}
        <span className="font-light text-gh-fg-muted">#{pr.number}</span>
      </h1>
      <div className="flex flex-wrap items-center gap-2 text-xs text-gh-fg-muted">
        <Badge
          variant="success"
          className="h-7 rounded-full border-transparent bg-gh-success px-3 text-sm font-semibold text-white"
        >
          <Icon name="git-pull-request" size={14} />
          Open
        </Badge>
        <TimelineAvatar handle={pr.author} />
        <span>
          <strong className="text-gh-fg">{pr.author}</strong> opened on{" "}
          <time dateTime={pr.createdAt}>{dayOf(pr.createdAt)}</time>
        </span>
        <code className="max-w-full truncate rounded-md bg-gh-accent/15 px-1.5 py-1 text-gh-accent-fg">
          {pr.baseBranch}
        </code>
        <span>←</span>
        <code className="max-w-full truncate rounded-md bg-gh-accent/15 px-1.5 py-1 text-gh-accent-fg">
          {pr.headBranch}
        </code>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Copy head branch name"
          onCommand={{ type: "copyText", payload: { text: pr.headBranch } }}
        >
          <Icon name="copy" size={12} />
        </Button>
        <DiffStat additions={pr.additions} deletions={pr.deletions} />
      </div>
    </section>
  )
}

export function LabelList({ labels }) {
  return (
    <span className="flex flex-wrap gap-1">
      {labels.map((label) => (
        <Badge
          key={label.name}
          variant="outline"
          className={`rounded-full border-[#${label.color}] bg-[#${label.color}]/15 text-[#${label.color}]`}
        >
          {label.name}
        </Badge>
      ))}
    </span>
  )
}

export function DiffStat({ additions, deletions }) {
  const total = additions + deletions
  const green = total === 0 ? 0 : Math.round((additions / total) * 5)
  const blocks = [0, 1, 2, 3, 4]
  return (
    <span className="flex items-center gap-2 text-xs font-semibold">
      <span className="text-gh-success-fg">+{additions}</span>
      <span className="text-gh-danger-fg">−{deletions}</span>
      <span className="flex gap-px">
        {blocks.map((block) => (
          <span
            key={block}
            className={
              block < green
                ? "size-2 rounded-[1px] bg-gh-success-fg"
                : "size-2 rounded-[1px] bg-gh-danger-fg"
            }
          />
        ))}
      </span>
    </span>
  )
}

export function PrTabs({ pr }) {
  return (
    <div className="min-w-0 overflow-x-auto border-b border-gh-border pb-1">
      <TabsList variant="line" className="h-10 gap-2 px-0">
        <TabsTrigger
          className="px-2.5 data-selected:font-semibold"
          value="conversation"
        >
          <Icon name="message-square" size={14} />
          Overview
          <Badge
            variant="secondary"
            className="h-5 border-transparent bg-gh-control px-1.5 text-gh-fg"
          >
            {pr.comments.length}
          </Badge>
        </TabsTrigger>
        <TabsTrigger
          className="px-2.5 data-selected:font-semibold"
          value="commits"
        >
          <Icon name="git-commit" size={14} />
          Commits
          <Badge
            variant="secondary"
            className="h-5 border-transparent bg-gh-control px-1.5 text-gh-fg"
          >
            {pr.commits.length}
          </Badge>
        </TabsTrigger>
        <TabsTrigger
          className="px-2.5 data-selected:font-semibold"
          value="checks"
        >
          <Icon name="list-checks" size={14} />
          Checks
          <Badge
            variant="secondary"
            className="h-5 border-transparent bg-gh-control px-1.5 text-gh-fg"
          >
            {pr.checks.length}
          </Badge>
        </TabsTrigger>
        <TabsTrigger
          className="px-2.5 data-selected:font-semibold"
          value="files"
        >
          <Icon name="file-diff" size={14} />
          Files changed
          <Badge
            variant="secondary"
            className="h-5 border-transparent bg-gh-control px-1.5 text-gh-fg"
          >
            {pr.changedFiles}
          </Badge>
        </TabsTrigger>
      </TabsList>
    </div>
  )
}

export function TimelineAvatar({ handle }) {
  return (
    <Avatar size="sm">
      <AvatarFallback className="bg-gh-control text-[10px] text-gh-fg">
        {initials(handle)}
      </AvatarFallback>
    </Avatar>
  )
}

export function ConversationTab({ pr }) {
  return (
    <div className="flex flex-col items-start gap-6 @xl:flex-row">
      <div className="flex w-full min-w-0 flex-1 flex-col gap-4">
        <div className="flex items-start gap-3">
          <div className="shrink-0 pt-1">
            <TimelineAvatar handle={pr.author} />
          </div>
          <Card
            size="sm"
            className="min-w-0 flex-1 gap-0 border-gh-border bg-gh-canvas py-0"
          >
            <CardHeader className="flex flex-row flex-wrap items-center gap-2 border-b border-gh-border bg-gh-subtle py-2">
              <strong className="text-sm">{pr.author}</strong>
              <span className="text-sm text-gh-fg-muted">
                commented on {dayOf(pr.createdAt)}
              </span>
              <Badge variant="outline" className="ml-auto">
                Author
              </Badge>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 py-3 text-sm leading-relaxed">
              <PrDescription description={pr.description} />
            </CardContent>
          </Card>
        </div>
        <CommitTimeline commits={pr.commits} />
        {pr.comments.map((comment) => (
          <ReviewComment key={comment.id} comment={comment} />
        ))}
        <MergeBox pr={pr} />
      </div>
      <ReviewSidebar pr={pr} />
    </div>
  )
}

export function PrDescription({ description }) {
  return description.split("\n\n").map((block, index) => {
    if (block.startsWith("## ") && !block.includes("\n")) {
      return (
        <h2
          key={index}
          className="border-b border-gh-border pb-2 text-lg font-semibold"
        >
          {block.slice(3)}
        </h2>
      )
    }
    const lines = block.split("\n")
    if (lines.every((line) => line.startsWith("- "))) {
      return (
        <ul key={index} className="flex list-disc flex-col gap-1 pl-5">
          {lines.map((line, item) => (
            <li key={item}>{line.slice(2)}</li>
          ))}
        </ul>
      )
    }
    return (
      <p key={index} className="whitespace-pre-wrap">
        {block}
      </p>
    )
  })
}

export function CommitTimeline({ commits }) {
  return (
    <ol className="ml-7 flex flex-col gap-3 border-l-2 border-gh-border py-3 pl-5 text-xs">
      {commits.map((commit) => (
        <li key={commit.sha} className="flex items-center gap-2">
          <Icon name="git-commit" size={14} className="text-gh-fg-muted" />
          <span className="truncate">{commit.message}</span>
          <code className="ml-auto text-xs text-gh-fg-muted">
            {shortSha(commit.sha)}
          </code>
        </li>
      ))}
    </ol>
  )
}

export function ReviewComment({ comment }) {
  return (
    <div className="flex items-start gap-3">
      <div className="shrink-0 pt-1">
        <TimelineAvatar handle={comment.author} />
      </div>
      <Card
        size="sm"
        className="min-w-0 flex-1 gap-0 border-gh-border bg-gh-canvas py-0"
      >
        <CardHeader className="flex flex-row flex-wrap items-center gap-2 border-b border-gh-border bg-gh-subtle py-2 text-sm">
          <strong>{comment.author}</strong>
          <span className="text-gh-fg-muted">
            reviewed {dayOf(comment.timestamp)}
          </span>
          <Badge variant="outline" className="ml-auto">
            {comment.role}
          </Badge>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 py-3 text-sm">
          {comment.filePath ? (
            <code className="text-xs text-gh-accent-fg">
              {comment.filePath}:{comment.line}
            </code>
          ) : null}
          <p>{comment.body}</p>
        </CardContent>
      </Card>
    </div>
  )
}

export function MergeBox({ pr }) {
  const failed = pr.checks.filter((check) => check.status === "failed").length
  const running = pr.checks.filter((check) => check.status === "running").length
  const blocked = pr.reviewers.some(
    (reviewer) => reviewer.status === "changes_requested"
  )
  return (
    <Alert variant={blocked || failed > 0 ? "destructive" : "success"}>
      <Icon name={blocked ? "x-circle" : "check-circle"} size={16} />
      <AlertTitle>
        {blocked ? "Changes requested" : "Review approved"}
      </AlertTitle>
      <AlertDescription>
        {plural(failed, "failing check")}, {plural(running, "check")} in
        progress. Merging is blocked until checks pass and reviewers approve.
      </AlertDescription>
    </Alert>
  )
}

export function ReviewSidebar({ pr }) {
  return (
    <aside className="flex w-full shrink-0 flex-col gap-4 text-xs @xl:w-[240px]">
      <div className="flex flex-col gap-2 border-b border-gh-border pb-4">
        <h3 className="text-xs font-semibold text-gh-fg-muted">Reviewers</h3>
        {pr.reviewers.map((reviewer) => (
          <div key={reviewer.handle} className="flex items-center gap-2">
            <TimelineAvatar handle={reviewer.handle} />
            <span className="truncate">{reviewer.handle}</span>
            <Badge variant={statusVariant(reviewer.status)} className="ml-auto">
              {reviewer.status === "changes_requested"
                ? "changes"
                : reviewer.status}
            </Badge>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2 border-b border-gh-border pb-4">
        <h3 className="text-xs font-semibold text-gh-fg-muted">Labels</h3>
        <LabelList labels={pr.labels} />
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold text-gh-fg-muted">Branch</h3>
        <Button
          variant="outline"
          size="sm"
          className="justify-start"
          onCommand={{ type: "copyText", payload: { text: pr.headBranch } }}
        >
          <Icon name="git-branch" size={14} />
          <span className="truncate">{pr.headBranch}</span>
        </Button>
      </div>
    </aside>
  )
}

export function CommitsTab({ pr }) {
  const days = pr.commits
    .map((commit) => dayOf(commit.date))
    .filter((day, index, days) => days.indexOf(day) === index)
  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 py-1">
      {days.map((day) => (
        <section
          key={day}
          className="ml-2 border-l-2 border-gh-border pl-5 sm:ml-4"
        >
          <h2 className="mb-3 flex items-center gap-2 text-sm text-gh-fg-muted">
            <Icon name="git-commit" size={16} />
            Commits on <time dateTime={day}>{day}</time>
          </h2>
          <ol className="overflow-hidden rounded-md border border-gh-border">
            {pr.commits
              .filter((commit) => dayOf(commit.date) === day)
              .map((commit) => (
                <li
                  key={commit.sha}
                  className="flex flex-wrap items-center gap-3 border-b border-gh-border px-4 py-3 last:border-b-0"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <strong className="text-sm break-words">
                      {commit.message}
                    </strong>
                    <div className="flex items-center gap-2 text-xs text-gh-fg-muted">
                      <TimelineAvatar handle={commit.author} />
                      <span className="min-w-0 break-words">
                        {commit.author} committed on {day}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto text-gh-fg-muted"
                    aria-label={`Copy commit ${shortSha(commit.sha)}`}
                    onCommand={{
                      type: "copyText",
                      payload: { text: commit.sha },
                    }}
                  >
                    <code className="text-xs">{shortSha(commit.sha)}</code>
                    <Icon name="copy" size={14} />
                  </Button>
                </li>
              ))}
          </ol>
        </section>
      ))}
    </div>
  )
}

export function ChecksTab({ pr }) {
  const count = (status) =>
    pr.checks.filter((check) => check.status === status).length
  return (
    <Card size="sm" className="border-gh-border bg-gh-canvas">
      <CardHeader className="border-b border-gh-border">
        <CardTitle>Some checks were not successful</CardTitle>
        <CardDescription>
          {count("failed")} failing, {count("running")} in progress,{" "}
          {count("passed")} successful checks
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col divide-y divide-gh-border px-0">
        {pr.checks.map((check) => (
          <CheckRow key={check.name} check={check} />
        ))}
      </CardContent>
    </Card>
  )
}

export function CheckRow({ check }) {
  return (
    <div className="flex items-start gap-3 px-4 py-3 text-sm">
      <Icon
        name={
          check.status === "passed"
            ? "check-circle"
            : check.status === "failed"
              ? "x-circle"
              : "clock"
        }
        size={16}
        className={
          check.status === "passed"
            ? "text-gh-success-fg"
            : check.status === "failed"
              ? "text-gh-danger-fg"
              : "text-gh-attention-fg"
        }
      />
      <div className="flex flex-col gap-1">
        <strong>{check.name}</strong>
        <span className="text-gh-fg-muted">{check.details}</span>
      </div>
      <span className="ml-auto text-xs text-gh-fg-muted">{check.duration}</span>
      <Badge variant={statusVariant(check.status)}>{check.status}</Badge>
    </div>
  )
}

export function FilesTab({ pr, state }) {
  const query = state.query.trim().toLowerCase()
  const sorted = pr.files.toSorted(byPath)
  const files =
    query === ""
      ? sorted
      : sorted.filter((file) => file.path.toLowerCase().includes(query))
  return (
    <div className="flex flex-col gap-3">
      <FilesToolbar pr={pr} state={state} shown={files.length} />
      <div
        className={
          state.treeOpen
            ? "flex flex-col items-start gap-4 @xl:flex-row"
            : "flex flex-col gap-4"
        }
      >
        {state.treeOpen ? (
          <aside className="flex w-full shrink-0 flex-col gap-3 @xl:sticky @xl:top-4 @xl:w-[232px]">
            <FileFilter state={state} />
            <FileTree files={files} state={state} />
          </aside>
        ) : null}
        <FileStack files={files} state={state} />
      </div>
    </div>
  )
}

export function FilesToolbar({ pr, state, shown }) {
  const paths = pr.files.map((file) => file.path)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={state.treeOpen ? "Hide file tree" : "Show file tree"}
        onClick={{ type: "toggleTree" }}
      >
        <Icon
          name={state.treeOpen ? "chevron-down" : "chevron-right"}
          size={14}
        />
      </Button>
      {!state.treeOpen ? <FileFilter state={state} /> : null}
      <span className="text-sm text-gh-fg-muted">
        {shown} of {pr.changedFiles} files · {state.viewed.length} viewed
      </span>
      <ButtonGroup className="ml-auto">
        <Button variant="outline" size="sm" onClick={{ type: "expandAll" }}>
          Expand all
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={{ type: "collapseAll", payload: { paths } }}
        >
          Collapse all
        </Button>
      </ButtonGroup>
    </div>
  )
}

export function FileFilter({ state }) {
  return (
    <label className="w-full @xl:max-w-[296px]">
      <span className="sr-only">Filter changed files</span>
      <InputGroup className="h-8 w-full border-gh-border bg-gh-canvas @xl:max-w-[296px]">
        <InputGroupAddon>
          <Icon name="search" size={14} />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          placeholder="Filter files…"
          value={state.query}
          onValueChange={{ type: "setQuery" }}
        />
      </InputGroup>
    </label>
  )
}

export function FileTree({ files, state }) {
  return (
    <div className="flex max-h-[360px] w-full flex-col overflow-y-auto text-sm @xl:max-h-[640px]">
      {files.map((file, index) => (
        <FileTreeRow
          key={file.path}
          file={file}
          dirChanged={
            index === 0 ||
            files[index - 1].path.slice(
              0,
              files[index - 1].path.lastIndexOf("/")
            ) !== file.path.slice(0, file.path.lastIndexOf("/"))
          }
          selected={state.selected === file.path}
          viewed={state.viewed.includes(file.path)}
        />
      ))}
    </div>
  )
}

export function FileTreeRow({ file, dirChanged, selected, viewed }) {
  const slash = file.path.lastIndexOf("/")
  const dir = slash < 0 ? "" : file.path.slice(0, slash)
  return (
    <div className="flex flex-col">
      {dirChanged && dir !== "" ? (
        <span className="flex items-center gap-1 px-3 pt-2 pb-1 text-xs text-gh-fg-muted">
          <Icon name="folder" size={12} />
          {dir}
        </span>
      ) : null}
      <Button
        variant="ghost"
        size="sm"
        className={
          selected
            ? "justify-start gap-2 rounded-none bg-gh-control pl-6 text-gh-fg"
            : "justify-start gap-2 rounded-none pl-6 text-gh-fg-muted"
        }
        onClick={{ type: "selectFile", payload: { path: file.path } }}
      >
        <Icon name={fileIcon(file.status)} size={14} />
        <span className={viewed ? "truncate line-through" : "truncate"}>
          {file.path.slice(slash + 1)}
        </span>
        <span className="ml-auto text-[11px] text-gh-success-fg">
          +{file.additions}
        </span>
      </Button>
    </div>
  )
}

export function FileStack({ files, state }) {
  if (files.length === 0) {
    return (
      <Empty className="border border-dashed border-gh-border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon name="search" />
          </EmptyMedia>
          <EmptyTitle>No changed files match “{state.query}”</EmptyTitle>
          <EmptyDescription>Try a shorter path or file name.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={{ type: "clearQuery" }}>
            Clear filter
          </Button>
        </EmptyContent>
      </Empty>
    )
  }
  return (
    <div className="flex w-full min-w-0 flex-1 flex-col gap-4">
      {files.map((file) => (
        <FileCard
          key={file.path}
          file={file}
          open={!state.collapsed.includes(file.path)}
          viewed={state.viewed.includes(file.path)}
          selected={state.selected === file.path}
        />
      ))}
    </div>
  )
}

export function FileCard({ file, open, viewed, selected }) {
  return (
    <Collapsible
      open={open}
      onOpenChange={{ type: "setFileOpen", payload: { path: file.path } }}
      className={
        selected
          ? "overflow-hidden rounded-md border border-gh-accent-fg ring-1 ring-gh-accent-fg"
          : "overflow-hidden rounded-md border border-gh-border"
      }
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-gh-border bg-gh-subtle px-3 py-2 text-xs">
        <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
          <code className="truncate font-semibold">{file.path}</code>
        </CollapsibleTrigger>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Copy file path"
          onCommand={{ type: "copyText", payload: { text: file.path } }}
        >
          <Icon name="copy" size={12} />
        </Button>
        <span className="ml-auto">
          <DiffStat additions={file.additions} deletions={file.deletions} />
        </span>
        <span className="flex items-center gap-1.5 rounded-md border border-gh-border px-2 py-0.5 text-xs text-gh-fg-muted">
          <Checkbox
            checked={viewed}
            aria-label={`Mark ${file.path} as viewed`}
            onCheckedChange={{
              type: "setViewed",
              payload: { path: file.path },
            }}
          />
          Viewed
        </span>
      </div>
      <CollapsibleContent>
        <DiffView
          compact={true}
          className="rounded-none border-0 text-xs"
          path={file.path}
          patch={file.patch}
          language={file.language}
          maxLines={file.path === "package-lock.json" ? 90 : 50}
        />
      </CollapsibleContent>
    </Collapsible>
  )
}
