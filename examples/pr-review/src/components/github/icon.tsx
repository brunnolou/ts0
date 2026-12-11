import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock,
  Code,
  Coins,
  Copy,
  Eye,
  EyeOff,
  FileCode,
  FileDiff,
  FileMinus,
  FilePlus,
  FileText,
  Folder,
  Funnel,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Info,
  Layers,
  ListChecks,
  Lock,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldExclamationPoint,
  Sparkles,
  Terminal,
  TriangleExclamationPoint,
} from "lucide-react"
import type { LucideIcon, LucideProps } from "lucide-react"
import { cn } from "@/lib/utils"

/** Every icon a guest view may name. The catalog derives its enum from this. */
const ICON_NAMES = [
  "git-pull-request",
  "git-commit",
  "git-branch",
  "file-code",
  "file-diff",
  "file-text",
  "file-plus",
  "file-minus",
  "folder",
  "check-circle",
  "x-circle",
  "clock",
  "alert-triangle",
  "shield-alert",
  "sparkles",
  "eye",
  "eye-off",
  "chevron-down",
  "chevron-right",
  "search",
  "filter",
  "copy",
  "check",
  "message-square",
  "terminal",
  "lock",
  "coins",
  "layers",
  "list-checks",
  "code",
  "info",
  "refresh-cw",
  "arrow-up-right",
  "book-open",
] as const

type IconName = (typeof ICON_NAMES)[number]

const icons: ReadonlyMap<string, LucideIcon> = new Map<IconName, LucideIcon>([
  ["git-pull-request", GitPullRequest],
  ["git-commit", GitCommitHorizontal],
  ["git-branch", GitBranch],
  ["file-code", FileCode],
  ["file-diff", FileDiff],
  ["file-text", FileText],
  ["file-plus", FilePlus],
  ["file-minus", FileMinus],
  ["folder", Folder],
  ["check-circle", CircleCheck],
  ["x-circle", CircleX],
  ["clock", Clock],
  ["alert-triangle", TriangleExclamationPoint],
  ["shield-alert", ShieldExclamationPoint],
  ["sparkles", Sparkles],
  ["eye", Eye],
  ["eye-off", EyeOff],
  ["chevron-down", ChevronDown],
  ["chevron-right", ChevronRight],
  ["search", Search],
  ["filter", Funnel],
  ["copy", Copy],
  ["check", Check],
  ["message-square", MessageSquare],
  ["terminal", Terminal],
  ["lock", Lock],
  ["coins", Coins],
  ["layers", Layers],
  ["list-checks", ListChecks],
  ["code", Code],
  ["info", Info],
  ["refresh-cw", RefreshCw],
  ["arrow-up-right", ArrowUpRight],
  ["book-open", BookOpen],
])

type IconProps = Omit<LucideProps, "ref" | "size" | "children"> & {
  readonly name: IconName
  /** Rendered width and height in pixels. */
  readonly size?: number
}

/** An allowlisted Lucide icon. An unknown name renders nothing. */
function Icon({ name, size = 16, className, ...props }: IconProps) {
  const Glyph = icons.get(name)
  if (!Glyph) {
    return null
  }
  return (
    <Glyph
      aria-hidden="true"
      data-slot="icon"
      data-icon-name={name}
      size={size}
      className={cn("shrink-0", className)}
      {...props}
    />
  )
}

export { ICON_NAMES, Icon }
export type { IconName, IconProps }
