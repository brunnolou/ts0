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
export { Icon }
