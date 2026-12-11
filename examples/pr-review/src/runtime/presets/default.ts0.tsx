// Classic GitHub view: the whole pull request page, Files changed first.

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
    <div className="flex min-h-screen flex-col bg-gh-canvas text-gh-fg">
      <RepoBar pr={pr} />
      <main className="mx-auto flex w-full max-w-[1280px] flex-col gap-4 px-6 py-6">
        <PrHeader pr={pr} />
        <Tabs value={state.tab} onValueChange={{ type: "setTab" }}>
          <PrTabs pr={pr} />
          <TabsContent value="conversation" className="pt-4">
            {state.tab === "conversation" ? <ConversationTab pr={pr} /> : null}
          </TabsContent>
          <TabsContent value="commits" className="pt-4">
            {state.tab === "commits" ? <CommitsTab pr={pr} /> : null}
          </TabsContent>
          <TabsContent value="checks" className="pt-4">
            {state.tab === "checks" ? <ChecksTab pr={pr} /> : null}
          </TabsContent>
          <TabsContent value="files" className="pt-4">
            {state.tab === "files" ? <FilesTab pr={pr} state={state} /> : null}
          </TabsContent>
        </Tabs>
      </main>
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

export function RepoBar({ pr }) {
  const [owner, repo] = pr.repo.split("/")
  return (
    <header className="border-b border-gh-border bg-gh-inset">
      <nav className="flex items-center gap-3 px-6 py-3">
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
          </BreadcrumbList>
        </Breadcrumb>
        <Badge variant="outline" className="text-gh-fg-muted">
          Public
        </Badge>
        <div className="ml-auto w-[280px]">
          <InputGroup className="h-8 border-gh-border bg-gh-canvas">
            <InputGroupAddon>
              <Icon name="search" size={14} />
            </InputGroupAddon>
            <InputGroupInput readOnly placeholder="Type / to search" />
            <InputGroupAddon align="inline-end">
              <Kbd>/</Kbd>
            </InputGroupAddon>
          </InputGroup>
        </div>
      </nav>
      <RepoNav />
    </header>
  )
}

export function RepoNav() {
  const items = [
    { name: "Code", icon: "code", active: false },
    { name: "Issues", icon: "info", active: false },
    { name: "Pull requests", icon: "git-pull-request", active: true },
    { name: "Actions", icon: "terminal", active: false },
    { name: "Security", icon: "shield-alert", active: false },
  ]
  return (
    <nav className="flex gap-1 px-6 text-sm">
      {items.map((item) => (
        <span
          key={item.name}
          className={
            item.active
              ? "flex items-center gap-2 border-b-2 border-gh-underline px-2 pb-2 font-semibold text-gh-fg"
              : "flex items-center gap-2 border-b-2 border-transparent px-2 pb-2 text-gh-fg-muted"
          }
        >
          <Icon name={item.icon} size={14} />
          {item.name}
        </span>
      ))}
    </nav>
  )
}

export function PrHeader({ pr }) {
  return (
    <section className="flex flex-col gap-3 border-b border-gh-border pb-4">
      <div className="flex items-start gap-3">
        <h1 className="text-[32px] leading-tight font-normal">
          {pr.title}{" "}
          <span className="font-light text-gh-fg-muted">#{pr.number}</span>
        </h1>
        <ButtonGroup className="ml-auto">
          <Button variant="outline" size="sm">
            Edit
          </Button>
          <Button size="sm" className="bg-gh-success text-white">
            <Icon name="code" size={14} />
            Code
          </Button>
        </ButtonGroup>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-gh-fg-muted">
        <Badge variant="success" className="rounded-full px-3 py-1">
          <Icon name="git-pull-request" size={14} />
          Open
        </Badge>
        <strong className="text-gh-fg">{pr.author}</strong>
        <span>wants to merge {plural(pr.commits.length, "commit")} into</span>
        <code className="rounded-md bg-gh-accent/15 px-1.5 py-0.5 text-xs text-gh-accent-fg">
          {pr.baseBranch}
        </code>
        <span>from</span>
        <code className="rounded-md bg-gh-accent/15 px-1.5 py-0.5 text-xs text-gh-accent-fg">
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
        <LabelList labels={pr.labels} />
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
    <div className="flex items-end border-b border-gh-border">
      <TabsList variant="line" className="gap-2">
        <TabsTrigger value="conversation">
          <Icon name="message-square" size={14} />
          Conversation
          <Badge variant="secondary">{pr.comments.length}</Badge>
        </TabsTrigger>
        <TabsTrigger value="commits">
          <Icon name="git-commit" size={14} />
          Commits
          <Badge variant="secondary">{pr.commits.length}</Badge>
        </TabsTrigger>
        <TabsTrigger value="checks">
          <Icon name="list-checks" size={14} />
          Checks
          <Badge variant="secondary">{pr.checks.length}</Badge>
        </TabsTrigger>
        <TabsTrigger value="files">
          <Icon name="file-diff" size={14} />
          Files changed
          <Badge variant="secondary">{pr.changedFiles}</Badge>
        </TabsTrigger>
      </TabsList>
      <div className="ml-auto pb-2">
        <DiffStat additions={pr.additions} deletions={pr.deletions} />
      </div>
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
    <div className="flex items-start gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <Card size="sm" className="border-gh-border bg-gh-canvas">
          <CardHeader className="flex flex-row items-center gap-2 border-b border-gh-border bg-gh-subtle py-2">
            <TimelineAvatar handle={pr.author} />
            <strong className="text-sm">{pr.author}</strong>
            <span className="text-sm text-gh-fg-muted">
              commented on {dayOf(pr.createdAt)}
            </span>
            <Badge variant="outline" className="ml-auto">
              Author
            </Badge>
          </CardHeader>
          <CardContent className="py-3 text-sm">{pr.description}</CardContent>
        </Card>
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

export function CommitTimeline({ commits }) {
  return (
    <ol className="ml-4 flex flex-col gap-2 border-l-2 border-gh-border pl-4 text-sm">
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
    <Card size="sm" className="border-gh-border bg-gh-canvas">
      <CardHeader className="flex flex-row items-center gap-2 border-b border-gh-border bg-gh-subtle py-2 text-sm">
        <TimelineAvatar handle={comment.author} />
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
    <aside className="flex w-[296px] shrink-0 flex-col gap-4 text-sm">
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
  return (
    <Card size="sm" className="border-gh-border bg-gh-canvas py-0">
      <Table>
        <TableHeader>
          <TableRow className="bg-gh-subtle">
            <TableHead>Commit</TableHead>
            <TableHead>Author</TableHead>
            <TableHead>Date</TableHead>
            <TableHead className="text-right">SHA</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pr.commits.map((commit) => (
            <TableRow key={commit.sha}>
              <TableCell className="font-semibold">{commit.message}</TableCell>
              <TableCell className="text-gh-fg-muted">
                {commit.author}
              </TableCell>
              <TableCell className="text-gh-fg-muted">
                <time dateTime={commit.date}>{dayOf(commit.date)}</time>
              </TableCell>
              <TableCell className="text-right">
                <Button
                  variant="outline"
                  size="xs"
                  onCommand={{
                    type: "copyText",
                    payload: { text: commit.sha },
                  }}
                >
                  <code>{shortSha(commit.sha)}</code>
                  <Icon name="copy" size={12} />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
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
          state.treeOpen ? "flex items-start gap-4" : "flex flex-col gap-4"
        }
      >
        {state.treeOpen ? <FileTree files={files} state={state} /> : null}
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
      <InputGroup className="h-8 w-[296px] border-gh-border bg-gh-canvas">
        <InputGroupAddon>
          <Icon name="filter" size={14} />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          placeholder="Filter changed files"
          value={state.query}
          onValueChange={{ type: "setQuery" }}
        />
      </InputGroup>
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

export function FileTree({ files, state }) {
  return (
    <aside className="sticky top-4 flex w-[296px] shrink-0 flex-col rounded-md border border-gh-border bg-gh-canvas py-2 text-sm">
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
    </aside>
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
    <div className="flex min-w-0 flex-1 flex-col gap-4">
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
      <div className="flex items-center gap-2 border-b border-gh-border bg-gh-subtle px-3 py-2 text-sm">
        <CollapsibleTrigger className="flex min-w-0 items-center gap-2 text-left">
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
        <Badge variant={file.status === "added" ? "success" : "secondary"}>
          {file.status}
        </Badge>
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
          path={file.path}
          patch={file.patch}
          language={file.language}
          maxLines={file.path === "package-lock.json" ? 90 : 50}
        />
      </CollapsibleContent>
    </Collapsible>
  )
}
