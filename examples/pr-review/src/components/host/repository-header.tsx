import { GithubSolid } from "pixelarticons/react/GithubSolid.js"
import { Icon } from "@/components/github/icon"
import { Badge } from "@/components/ui/badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { cn } from "@/lib/utils"
import { SimulatedAffordance } from "./simulated-affordance"

const sections = [
  { name: "Code", icon: "code" },
  { name: "Issues", icon: "info" },
  { name: "Pull requests", icon: "git-pull-request" },
  { name: "Actions", icon: "terminal" },
  { name: "Security", icon: "shield-alert" },
] as const

function RepositoryHeader({ repository }: { repository: string }) {
  const [owner, repo] = repository.split("/")
  return (
    <header
      aria-label="Repository"
      className="@container/repository relative z-10 border-b border-gh-border bg-gh-inset"
    >
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 @2xl/repository:px-6">
        <SimulatedAffordance message="GitHub navigation is simulated in this demo.">
          <GithubSolid
            role="img"
            aria-label="GitHub"
            shapeRendering="crispEdges"
            className="shrink-0 text-primary"
          />
        </SimulatedAffordance>
        <Breadcrumb aria-label="Repository path" className="min-w-0">
          <BreadcrumbList className="text-sm">
            <BreadcrumbItem className="text-gh-fg">
              <SimulatedAffordance message="Profile navigation is simulated in this demo.">
                {owner}
              </SimulatedAffordance>
            </BreadcrumbItem>
            <BreadcrumbSeparator>/</BreadcrumbSeparator>
            <BreadcrumbItem>
              <SimulatedAffordance message="Repository navigation is simulated in this demo.">
                <span className="font-semibold text-gh-fg">{repo}</span>
              </SimulatedAffordance>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <Badge variant="outline" className="text-gh-fg-muted">
          Public
        </Badge>
        <div className="ml-auto w-full @2xl/repository:max-w-70">
          <SimulatedAffordance
            role="group"
            message="Repository search is simulated in this demo."
            className="w-full"
          >
            <InputGroup className="h-8 border-gh-border bg-gh-canvas">
              <InputGroupAddon>
                <Icon name="search" size={14} />
              </InputGroupAddon>
              <InputGroupInput
                aria-label="Search repository"
                className="pointer-events-none"
                disabled
                placeholder="Search unavailable"
              />
            </InputGroup>
          </SimulatedAffordance>
        </div>
      </div>
      <nav
        aria-label="Repository sections"
        className="flex gap-1 overflow-x-auto px-4 text-sm @2xl/repository:px-6"
      >
        {sections.map(({ name, icon }) => {
          const active = name === "Pull requests"
          return (
            <SimulatedAffordance
              key={name}
              message={`${name} navigation is simulated in this demo.`}
            >
              <span
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-2 border-b-2 px-2 pb-2",
                  active
                    ? "border-gh-underline font-semibold text-gh-fg"
                    : "border-transparent text-gh-fg-muted"
                )}
              >
                <Icon name={icon} size={14} />
                {name}
              </span>
            </SimulatedAffordance>
          )
        })}
      </nav>
    </header>
  )
}

export { RepositoryHeader }
