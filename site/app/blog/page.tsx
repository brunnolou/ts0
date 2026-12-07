import type { Metadata } from "next"
import { BrandText } from "../brand"
import { Footer, Header } from "../chrome"
import { linkClass, shell } from "../compare/shared"
import { securityReview as post } from "./post"

const metadata: Metadata = {
  title: "Blog",
  description: "Engineering notes from the ts0 project.",
  alternates: { canonical: "/blog/" },
}
export { metadata }

export default function Blog() {
  return (
    <>
      <Header />
      <main className={shell}>
        <h1 className="py-12 text-[clamp(3rem,6vw,6rem)] font-medium leading-none tracking-tight md:py-18">
          Blog
        </h1>
        <article className="grid gap-3 border-t border-rule py-10 md:grid-cols-[12rem_minmax(0,40rem)] md:py-14">
          <div className="space-y-1 text-sm text-muted">
            <time dateTime={post.date}>{post.displayDate}</time>
            <p>{post.tag}</p>
          </div>
          <div>
            <h2 className="text-3xl font-medium tracking-tight">
              <a className={linkClass} href={post.path}>
                {post.title}
              </a>
            </h2>
            <p className="mt-4 leading-relaxed text-muted">
              <BrandText>{post.description}</BrandText>
            </p>
          </div>
        </article>
      </main>
      <Footer />
    </>
  )
}
