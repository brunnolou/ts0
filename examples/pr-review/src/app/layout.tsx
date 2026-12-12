import type { Metadata, Viewport } from "next"
import type { ReactNode } from "react"
import "./globals.css"

const metadata: Metadata = {
  title: "ts0 · PR review",
  description:
    "A host shell that streams ts0 guest views to review a pull request.",
}

const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#0d1117",
}

export { metadata, viewport }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-dvh">{children}</body>
    </html>
  )
}
