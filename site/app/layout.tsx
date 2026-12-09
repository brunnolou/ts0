import type { Metadata } from "next"
import type { ReactNode } from "react"
import { GeistSans } from "geist/font/sans"
import { GeistPixelSquare } from "geist/font/pixel/square"
import { Analytics } from "@vercel/analytics/next"
import { SpeedInsights } from "@vercel/speed-insights/next"
import "./globals.css"
import { socialImage } from "./social-image"

const metadata: Metadata = {
  metadataBase: new URL("https://ts0.dev"),
  title: {
    default: "ts0 · An embeddable TypeScript runtime",
    template: "%s · ts0",
  },
  description:
    "Run a bounded, deterministic subset of TypeScript and TSX on the server or in the browser. Build rules, durable workflows, streaming interfaces, and more.",
  icons: "/favicon.svg",
  openGraph: { images: [socialImage] },
  twitter: { card: "summary_large_image", images: [socialImage] },
}
export { metadata }
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={GeistPixelSquare.variable}
      suppressHydrationWarning
    >
      <head>
        <meta property="csp-nonce" />
        <script src="/theme.js"></script>
      </head>
      <body
        className={`${GeistSans.className} bg-paper text-ink antialiased [&_a:not(.underline)]:no-underline [&_code]:bg-transparent [&_code]:p-0 selection:bg-brand selection:text-brand-ink [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-accent`}
      >
        {children}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  )
}
