import type { ComponentProps } from "react"
import { BookOpen } from "pixelarticons/react/BookOpen.js"
import { Bug } from "pixelarticons/react/Bug.js"
import { Cancel } from "pixelarticons/react/Cancel.js"
import { Check } from "pixelarticons/react/Check.js"
import { CheckboxOn } from "pixelarticons/react/CheckboxOn.js"
import { ChevronDown } from "pixelarticons/react/ChevronDown.js"
import { ChevronRight } from "pixelarticons/react/ChevronRight.js"
import { CircleInfo } from "pixelarticons/react/CircleInfo.js"
import { CirclePile } from "pixelarticons/react/CirclePile.js"
import { Clock } from "pixelarticons/react/Clock.js"
import { Code } from "pixelarticons/react/Code.js"
import { Coins } from "pixelarticons/react/Coins.js"
import { Comment } from "pixelarticons/react/Comment.js"
import { Copy } from "pixelarticons/react/Copy.js"
import { Database } from "pixelarticons/react/Database.js"
import { ExternalLink } from "pixelarticons/react/ExternalLink.js"
import { Eye } from "pixelarticons/react/Eye.js"
import { EyeOff } from "pixelarticons/react/EyeOff.js"
import { FileText } from "pixelarticons/react/FileText.js"
import { Filter } from "pixelarticons/react/Filter.js"
import { Folder } from "pixelarticons/react/Folder.js"
import { GitBranch } from "pixelarticons/react/GitBranch.js"
import { GitCommit } from "pixelarticons/react/GitCommit.js"
import { GitMerge } from "pixelarticons/react/GitMerge.js"
import { GitPullRequest } from "pixelarticons/react/GitPullRequest.js"
import { ListBox } from "pixelarticons/react/ListBox.js"
import { Lock } from "pixelarticons/react/Lock.js"
import { Refresh } from "pixelarticons/react/Refresh.js"
import { Script } from "pixelarticons/react/Script.js"
import { Search } from "pixelarticons/react/Search.js"
import { Section } from "pixelarticons/react/Section.js"
import { SectionMinus } from "pixelarticons/react/SectionMinus.js"
import { SectionPlus } from "pixelarticons/react/SectionPlus.js"
import { Shield } from "pixelarticons/react/Shield.js"
import { Sparkles } from "pixelarticons/react/Sparkles.js"
import { Terminal } from "pixelarticons/react/Terminal.js"
import { TestTube } from "pixelarticons/react/TestTube.js"
import { WarningDiamond } from "pixelarticons/react/WarningDiamond.js"
import { cn } from "@/lib/utils"

const icons = {
  "git-pull-request": GitPullRequest,
  "git-commit": GitCommit,
  "git-branch": GitBranch,
  "file-code": Script,
  "file-diff": Section,
  "file-text": FileText,
  "file-plus": SectionPlus,
  "file-minus": SectionMinus,
  folder: Folder,
  "check-circle": CheckboxOn,
  "x-circle": Cancel,
  clock: Clock,
  "alert-triangle": WarningDiamond,
  "shield-alert": Shield,
  sparkles: Sparkles,
  eye: Eye,
  "eye-off": EyeOff,
  "chevron-down": ChevronDown,
  "chevron-right": ChevronRight,
  search: Search,
  filter: Filter,
  copy: Copy,
  check: Check,
  "message-square": Comment,
  terminal: Terminal,
  lock: Lock,
  coins: Coins,
  layers: CirclePile,
  "list-checks": ListBox,
  code: Code,
  info: CircleInfo,
  "refresh-cw": Refresh,
  "arrow-up-right": ExternalLink,
  "book-open": BookOpen,
  bug: Bug,
  "test-tube": TestTube,
  database: Database,
  "git-merge": GitMerge,
} as const

type IconName = keyof typeof icons
const ICON_NAMES = Object.keys(icons) as IconName[]

type IconProps = Omit<ComponentProps<"svg">, "ref" | "children"> & {
  readonly name: IconName
  readonly size?: number
}

function Icon({ name, size = 16, className, ...props }: IconProps) {
  if (!Object.hasOwn(icons, name)) {
    return null
  }
  const Glyph = icons[name]
  return (
    <Glyph
      aria-hidden="true"
      data-slot="icon"
      data-icon-name={name}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={cn("shrink-0", className)}
      {...props}
    />
  )
}

export { ICON_NAMES, Icon }
export type { IconName, IconProps }
