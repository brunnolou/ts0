import { Logo } from "./brand"
import { ThemeToggle } from "./controls"
import { ArrowRight } from "pixelarticons/react/ArrowRight.js"
import { GithubSolid } from "pixelarticons/react/GithubSolid.js"

const logoClass =
  "shrink-0 [--logo-border:#272a30] [--logo-lettering:var(--brand)] dark:[--logo-border:#7b808b]"

function Header() {
  return (
    <header className="relative z-10 flex min-h-18 items-center gap-2 border-b border-rule bg-paper px-(--shell-gutter) py-3">
      <a
        href="/"
        aria-label="ts0 home"
        className="inline-flex items-center gap-3.5"
      >
        <Logo className={logoClass} />
        <span className="hidden text-[15px] font-medium tracking-tight lg:inline">
          Embeddable TypeScript runtime
        </span>
      </a>
      <nav
        aria-label="Main navigation"
        className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2 text-xs font-medium sm:text-[13px] md:gap-x-8"
      >
        <a className="hover:text-accent" href="/#examples">
          Examples
        </a>
        <a className="hover:text-accent" href="/#packages">
          Packages
        </a>
        <a className="hover:text-accent" href="/subset/">
          Subset
        </a>
        <a className="hover:text-accent" href="/compare/">
          Compare
        </a>
        <a className="hover:text-accent" href="/blog/">
          Blog
        </a>
        <a
          className="inline-flex items-center gap-1.5 hover:text-accent"
          href="/docs/"
        >
          Docs
          <ArrowRight
            aria-hidden="true"
            className="hidden size-3.5 min-[420px]:block"
          />
        </a>
        <div className="flex items-center gap-2">
          <a
            href="https://github.com/brunnolou/ts0"
            rel="nofollow"
            aria-label="GitHub repository"
            title="GitHub repository"
            className="grid size-10 place-items-center border border-rule bg-paper text-ink transition-colors hover:bg-shade"
          >
            <GithubSolid aria-hidden="true" className="size-4" />
          </a>
          <ThemeToggle />
        </div>
      </nav>
    </header>
  )
}
function Footer() {
  return (
    <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-rule px-[clamp(1.2rem,4vw,5rem)] py-7 text-xs text-muted">
      <a href="/" aria-label="ts0 home" className="flex items-center gap-3">
        <Logo className={logoClass} />
        <span>TypeScript runtime</span>
      </a>
      <span>Apache-2.0</span>
    </footer>
  )
}
function Cross({ side = "left" }: { side?: "left" | "right" }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute -top-[5px] z-[1] h-[9px] w-[9px] before:absolute before:left-1 before:h-full before:w-px before:bg-muted after:absolute after:top-1 after:h-px after:w-full after:bg-muted ${side === "left" ? "-left-[5px]" : "-right-[5px]"}`}
    />
  )
}
export { Cross, Footer, Header }
