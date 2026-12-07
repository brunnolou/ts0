import { BrandText } from "./brand"
export default function NotFound() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <h1 className="mb-3 text-4xl font-semibold">Page not found</h1>
      <a className="underline" href="/">
        Back to <BrandText />
      </a>
    </main>
  )
}
