# ts0.app

Run and share small TSX apps by putting their source in a link. The static host compiles the program in the visitor’s browser. Open [ts0.app](https://ts0.app) without a program to compare two links to the same Hello World reducer, one plain and one compressed. The corner logo opens [ts0.dev](https://ts0.dev) in a new tab.

## Share a page

For a short program, use a percent-encoded fragment.

```js
// source is the text of your TSX program.
const url = "https://ts0.app/$#=" + encodeURIComponent(source)
```

For longer programs, generate a gzip-compressed, base64url-encoded fragment from the repository root with Node 24.

```sh
node examples/url-app/scripts/link.mjs page.tsx
```

Both forms carry up to 64 KiB of uncompressed UTF-8. Browsers and messaging apps may impose smaller link limits. The browser omits the fragment from HTTP requests. Anyone who receives the full link can read the source.

Story Studio shares use `#=s1.` and a gzip-compressed snapshot of the accepted
TSX, including its guest components, and interaction state. The snapshot can hold up to
256 KiB of uncompressed UTF-8. `ts0.app` runs the report in an isolated frame
with the Story Studio catalog and sample datasets.

## Add local state

Export `initialState`, `reducer` and `View` for an interactive page. The host delivers actions to the reducer. Reloading or opening another program starts fresh.

```tsx
export function initialState() {
  return 0
}

export function reducer(count, action) {
  return action.type === "add" ? count + 1 : count
}

export function View(data, count) {
  return (
    <button
      className="rounded-lg bg-indigo-700 px-4 py-2 font-semibold text-white hover:bg-indigo-800"
      type="button"
      onClick={{ type: "add" }}
    >
      Count: {count}
    </button>
  )
}
```

A display-only page can export just `View()`. An input's `onChange` can deliver its text as `action.value`. A form's `onSubmit` can dispatch a local action. The host chooses the permitted tags, props and action values. Guest code runs with execution limits and receives no browser objects, storage or network capabilities. The host keeps the logo outside the sandboxed guest frame.

## Style a page

Use Tailwind CSS v4 utilities in `className` on any supported element. The host compiles the classes in the rendered view inside the visitor's browser, including classes computed from reducer state. For example, `className={expanded ? "grid gap-6 md:grid-cols-2" : "hidden"}` responds to both state and viewport changes. The static homepage ships its own build-time stylesheet.

Responsive and state variants include `md:`, `hover:`, `focus-visible:` and `dark:`. Bracket values accept a single number, dimension or hex color, such as `w-[37ch]` and `bg-[#234567]`. The host rejects arbitrary selectors, properties, functions and URLs.

Each element can have up to 64 classes in a 2,048-character `className`. Each class can use up to 96 characters and three variants. A program can generate up to 512 distinct classes across its renders, with a 256 KiB stylesheet limit.

Inline `style` records are also available and pass through `@ts0/style` validation.

## Development

```sh
pnpm install --frozen-lockfile
pnpm --filter @ts0/example-url-app dev
pnpm --filter @ts0/example-url-app test
pnpm --filter @ts0/example-url-app build
```

The Vercel project uses `examples/url-app` as its root and serves `dist`. Enable access to files outside the root directory for the ts0 workspace packages, lockfile and shared brand asset.
