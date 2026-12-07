type IconName =
  | "arrow"
  | "external"
  | "restart"
  | "pause"
  | "skip"
  | "sun"
  | "moon"
  | "terminal"
  | "copy"
  | "check"
  | "code"
  | "list"
const paths: Record<IconName, string> = {
  arrow: "M4 12h15m-6-6 6 6-6 6",
  external: "M5 19 18 6M6 6h12v12",
  restart: "M3 10a9 9 0 1 1 1.5 7M3 4v6h6",
  pause: "M9 5v14m6-14v14",
  skip: "m6 5 10 7-10 7Zm12 0v14",
  sun: "M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  moon: "M20 15.3A8.8 8.8 0 0 1 8.7 4a8.8 8.8 0 1 0 11.3 11.3Z",
  terminal: "m4 6 5 5-5 5m8 1h7",
  copy: "M8 8h11v13H8zM15 5V3H4v13h1",
  check: "m5 12 4 4L19 6",
  code: "m7 7-5 5 5 5m10-10 5 5-5 5m-4-12-3 14",
  list: "M7 6h13M7 12h13M7 18h13M3 6h.1M3 12h.1M3 18h.1",
}
function Icon({
  name,
  className = "size-4",
}: {
  name: IconName
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={paths[name]} />
    </svg>
  )
}

function GitHubIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className="size-4"
    >
      <path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" />
    </svg>
  )
}

export { GitHubIcon, Icon }
