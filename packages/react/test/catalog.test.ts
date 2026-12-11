import { describe, expect, it } from "vitest"
import { defineCatalog, prop, type CatalogConfig } from "../src/index.js"

const node = (
  type: string | null,
  props: unknown = {},
  children: unknown[] = []
) => ({ type, props, children })

const catalog = defineCatalog({
  components: {
    Panel: {
      props: { mode: prop.enum(["compact", "full"]) },
      children: { allowed: ["Item"], max: 2 },
    },
    Item: {
      props: {
        title: prop.string(),
        tags: prop.optional(prop.array(prop.string())),
        meta: prop.optional(prop.object({ count: prop.number() })),
        score: prop.optional({
          parse(value) {
            return Number(value)
          },
        }),
        flag: prop.optional((value) => value === true),
        onPress: prop.optional(prop.command(["approve"])),
      },
    },
    div: {
      props: { "aria-label": prop.optional(prop.string()) },
      children: true,
    },
    a: { props: { href: prop.string() }, children: true },
  },
  commands: { approve: { payload: { id: prop.number() } }, dismiss: {} },
})

function expectCode(run: () => unknown, code: string): void {
  expect(run).toThrow(expect.objectContaining({ code }))
}

describe("defineCatalog", () => {
  it.each(["actions", "unexpected"])("rejects the unknown option %s", (key) => {
    const config = {
      components: { Button: { props: { onPress: prop.action() } } },
      [key]: { apply: {} },
    }
    expect(() => defineCatalog(config as CatalogConfig)).toThrow(
      expect.objectContaining({
        code: "INVALID_CATALOG_INPUT",
        message: `Unknown catalog option "${key}".`,
      })
    )
  })

  it("explains allowed components, props, commands, and children", () => {
    const teaching = defineCatalog({
      components: {
        Badge: {},
        Button: { props: { onPress: prop.command(["approve"]) } },
        Card: {
          props: { title: prop.string(), count: prop.optional(prop.number()) },
        },
        Grid: { children: { allowed: ["Card"], max: 1 } },
        Text: { children: true },
      },
      commands: { approve: {}, delete: {} },
    })
    const card = node("Card", { title: "Hi" })
    for (const [descriptor, message] of [
      [
        node("Foo"),
        'Unknown component "Foo". Allowed components: Card, Grid, Text, Badge, Button.',
      ],
      [
        node("button"),
        'Unknown component "button". Allowed components: Button, Badge, Text, Card, Grid.',
      ],
      [
        node("Bad"),
        'Unknown component "Bad". Allowed components: Badge, Card, Grid, Text, Button.',
      ],
      [
        node("Card", { subtitle: "Hi" }),
        '<Card>: unknown prop "subtitle". Allowed props: title, count.',
      ],
      [
        node("Badge", { caption: "Hi" }),
        '<Badge>: unknown prop "caption". Allowed props: none.',
      ],
      [node("Card"), '<Card>: missing required prop "title".'],
      [
        node("Card", { title: "Hi", count: "one" }),
        '<Card>: invalid value for prop "count": Expected a finite number. Write {10}, not "10".',
      ],
      [
        node("Button", { onPress: { type: "delete" } }),
        '<Button>: unknown or disallowed command "delete". Allowed commands: "approve".',
      ],
      [node("Badge", {}, ["Hi"]), "<Badge>: does not accept children."],
      [node("Grid", {}, [card, card]), "<Grid>: accepts at most 1 child."],
      [
        node("Grid", {}, [node(null, {}, [node("Text")])]),
        '<Grid>: child "Text" is not allowed. Allowed children: Card.',
      ],
    ] as const) {
      expect(() => teaching.validateTree(descriptor)).toThrow(
        expect.objectContaining({ message, span: undefined })
      )
    }

    const names = Array.from({ length: 22 }, (_, i) => `Item${i}`)
    const many = defineCatalog({
      components: Object.fromEntries(names.map((name) => [name, {}])),
    })
    expect(() => many.validateTree(node("Missing"))).toThrow(
      `Allowed components: ${names.slice(0, 20).join(", ")}, ...`
    )
    expect(() => many.validateTree(node("item21"))).toThrow(
      "Allowed components: Item21, Item2, Item1,"
    )
  })

  it("checks custom component URLs and shares the intrinsic URL guard", () => {
    const urls = defineCatalog({
      components: {
        Link: { props: { href: prop.safeUrl() } },
        AbsoluteLink: {
          props: {
            href: prop.safeUrl({ schemes: ["HTTPS"], relative: false }),
          },
        },
        a: { props: { href: prop.string() } },
      },
    })
    for (const href of [
      "/docs",
      "#top",
      "https://example.test",
      "mailto:a@example.test",
      "tel:123",
    ]) {
      expect(urls.validateTree(node("Link", { href }))).toMatchObject({
        props: { href },
      })
    }
    for (const type of ["Link", "a"]) {
      for (const href of [
        "//example.test",
        "  //example.test",
        "\\" + "\\example.test",
        "javascript:alert(1)",
        "data:,bad",
        "vbscript:bad",
        "ht\ttps://example.test",
      ]) {
        expectCode(
          () => urls.validateTree(node(type, { href })),
          "INVALID_PROP"
        )
      }
    }
    expectCode(
      () => urls.validateTree(node("Link", { href: 0 })),
      "INVALID_PROP"
    )
    expectCode(
      () => urls.validateTree(node("Link", { href: "/bad\0path" })),
      "UNSAFE_TREE"
    )
    expectCode(
      () => urls.validateTree(node("AbsoluteLink", { href: "/docs" })),
      "INVALID_PROP"
    )
    expectCode(
      () =>
        urls.validateTree(
          node("AbsoluteLink", { href: "http://example.test" })
        ),
      "INVALID_PROP"
    )
    expect(
      urls.validateTree(node("AbsoluteLink", { href: "HTTPS://example.test" }))
    ).toMatchObject({ type: "AbsoluteLink" })
  })

  it("distinguishes schemeless paths from allowed scheme prefixes", () => {
    const links = defineCatalog({
      components: {
        Relative: { props: { href: prop.safeUrl() } },
        Https: {
          props: {
            href: prop.safeUrl({ schemes: ["https"], relative: false }),
          },
        },
      },
    })
    for (const url of [
      "docs",
      "./docs",
      "../docs",
      "/docs",
      "?q=docs",
      "#docs",
      "",
    ]) {
      expect(links.validateTree(node("Relative", { href: url }))).toMatchObject(
        { props: { href: url } }
      )
      expectCode(
        () => links.validateTree(node("Https", { href: url })),
        "INVALID_PROP"
      )
    }
    for (const url of [
      "https:docs",
      "HTTPS:/docs",
      "https://example.test/docs",
    ]) {
      expect(links.validateTree(node("Relative", { href: url }))).toMatchObject(
        { props: { href: url } }
      )
      expect(links.validateTree(node("Https", { href: url }))).toMatchObject({
        props: { href: url },
      })
    }
  })

  it("rejects malformed safeUrl settings when creating the schema", () => {
    for (const schemes of [
      "https",
      [""],
      ["https:"],
      [" https"],
      ["ht\ttps"],
      new Array(1),
      [42],
    ]) {
      expectCode(
        () => prop.safeUrl({ schemes: schemes as readonly string[] }),
        "INVALID_CATALOG_INPUT"
      )
    }
  })

  it("normalizes descriptors and freezes validated output", () => {
    expect(
      catalog.validateTree(node("div", {}, [null, true, [false, 0, "x"]]))
    ).toMatchObject({ type: "div", children: ["0", "x"] })
    const tree = catalog.validateTree(
      node("Panel", { mode: "compact" }, [
        [
          false,
          node(null, {}, [
            node("Item", {
              key: 1,
              title: "Hi",
              tags: ["A"],
              meta: { count: 2 },
              score: "10",
              flag: 1,
              onPress: { type: "approve", payload: { id: 4 } },
            }),
          ]),
        ],
        undefined,
      ])
    )
    expect(tree).toMatchObject({
      type: "Panel",
      children: [
        {
          type: null,
          children: [
            {
              type: "Item",
              props: {
                key: 1,
                title: "Hi",
                tags: ["A"],
                meta: { count: 2 },
                score: 10,
                flag: false,
              },
              commands: { onPress: { type: "approve", payload: { id: 4 } } },
            },
          ],
        },
      ],
    })
    expect(Object.isFrozen(tree)).toBe(true)
    if (tree && typeof tree !== "string") {
      expect(Object.isFrozen(tree.children)).toBe(true)
      expect(Object.isFrozen(tree.props)).toBe(true)
      const fragment = tree.children[0]
      if (fragment && typeof fragment !== "string") {
        expect(fragment.children[0]).toMatchObject({
          props: expect.not.objectContaining({ onPress: expect.anything() }),
          commands: { onPress: { type: "approve", payload: { id: 4 } } },
        })
      } else {
        expect.unreachable("Expected an Item wrapped in a fragment.")
      }
    }
  })

  it("fails closed on missing or unknown props, bad values, and child policy", () => {
    expectCode(() => catalog.validateTree(node("Item")), "INVALID_PROP")
    expectCode(
      () => catalog.validateTree(node("Item", { title: "Y", extra: 1 })),
      "INVALID_PROP"
    )
    expectCode(
      () => catalog.validateTree(node("Item", { title: "Y", tags: [1] })),
      "INVALID_PROP"
    )
    expectCode(
      () => catalog.validateTree(node("Item", { title: "Y", score: "bad" })),
      "UNSAFE_TREE"
    )
    expectCode(
      () => catalog.validateTree(node("Panel", { mode: "other" })),
      "INVALID_PROP"
    )
    expectCode(
      () => catalog.validateTree(node("Item", { title: "Y" }, ["x"])),
      "INVALID_PROP"
    )
    expectCode(
      () =>
        catalog.validateTree(
          node("Panel", { mode: "full" }, [node(null, {}, [node("div")])])
        ),
      "INVALID_PROP"
    )
  })

  it("requires cataloged commands and validates only their declared payload fields", () => {
    const item = (onPress: unknown) => node("Item", { title: "Y", onPress })
    expectCode(() => catalog.validateTree(item("approve()")), "INVALID_PROP")
    expectCode(
      () => catalog.validateTree(item({ type: "dismiss" })),
      "UNKNOWN_COMMAND"
    )
    expectCode(
      () => catalog.validateTree(item({ type: "forged" })),
      "UNKNOWN_COMMAND"
    )
    expectCode(
      () =>
        catalog.validateTree(item({ type: "approve", payload: { id: "4" } })),
      "INVALID_PROP"
    )
    expectCode(
      () =>
        catalog.validateTree(
          item({ type: "approve", payload: { id: 4, extra: true } })
        ),
      "INVALID_PROP"
    )
    expectCode(
      () => catalog.validateTree(item(() => "guest closure")),
      "UNSAFE_TREE"
    )
  })

  it("only allows registered intrinsics and blocks browser-sensitive props", () => {
    const empty = defineCatalog({ components: {} })
    for (const type of ["script", "iframe", "svg", "div"]) {
      expectCode(() => empty.validateTree(node(type)), "UNKNOWN_COMPONENT")
    }
    const intrinsic = defineCatalog({
      components: {
        div: {
          props: {
            onClick: prop.string(),
            dangerouslySetInnerHTML: prop.object({ __html: prop.string() }),
            style: prop.string(),
          },
        },
      },
    })
    expectCode(
      () => intrinsic.validateTree(node("div", { onClick: "x()" })),
      "INVALID_PROP"
    )
    expectCode(
      () =>
        intrinsic.validateTree(
          node("div", { dangerouslySetInnerHTML: { __html: "<b>" } })
        ),
      "INVALID_PROP"
    )
    const style = defineCatalog({
      components: { div: { props: { style: prop.string() } } },
    })
    expectCode(
      () => style.validateTree(node("div", { style: "color: red" })),
      "INVALID_PROP"
    )
    expectCode(
      () =>
        catalog.validateTree(node("a", { href: " \tjava\nscript:alert(1)" })),
      "INVALID_PROP"
    )
    expect(
      catalog.validateTree(node("a", { href: "/docs" }, ["Docs"]))
    ).toMatchObject({ type: "a" })
  })

  it("rejects forged records and accessors without reading them", () => {
    let read = false
    const getter = {
      get title() {
        read = true
        return "oops"
      },
    }
    const sparse = [, "hole"]
    const extraArrayField = Object.assign(["ok"], { x: 1 })
    const arrayGetter = ["safe"]
    Object.defineProperty(arrayGetter, "0", {
      get() {
        read = true
        return "oops"
      },
    })
    for (const raw of [
      node("Item", getter),
      node("Item", JSON.parse('{"__proto__":{},"title":"ok"}')),
      node("Item", { title: "ok", [Symbol()]: 1 }),
      node("Item", Object.create({ title: "inherited" })),
      node("div", {}, sparse),
      node("div", {}, extraArrayField),
      node("div", {}, arrayGetter),
      node("div", {}, [() => 1]),
      node("div", {}, [Infinity]),
      node("div", {}, ["bad\0text"]),
      { type: "div", props: {}, children: [], extra: true },
    ]) {
      expectCode(() => catalog.validateTree(raw), "UNSAFE_TREE")
    }
    expect(read).toBe(false)
  })

  it("enforces cycles and tree limits without rejecting shared acyclic children", () => {
    const cycle = node("div")
    cycle.children.push(cycle)
    expectCode(() => catalog.validateTree(cycle), "UNSAFE_TREE")
    const shared = node("div")
    expect(
      catalog.validateTree(node("div", {}, [shared, shared]))
    ).toMatchObject({
      children: [{ type: "div" }, { type: "div" }],
    })
    expectCode(
      () =>
        catalog.validateTree(node("div", {}, [shared, shared]), {
          maxNodes: 2,
        }),
      "NODE_LIMIT"
    )
    expectCode(
      () => catalog.validateTree(node("div", {}, [shared]), { maxDepth: 1 }),
      "DEPTH_LIMIT"
    )
    expectCode(
      () => catalog.validateTree("long text", { maxTextLength: 4 }),
      "TEXT_LIMIT"
    )

    const nestedActions = defineCatalog({
      components: {
        Button: { props: { onPress: prop.command(["chain"]) } },
      },
      commands: {
        chain: {
          payload: { next: prop.optional(prop.command(["chain"])) },
        },
      },
    })
    const deepActionTree = node("Button", {
      onPress: {
        type: "chain",
        payload: {
          next: { type: "chain", payload: { next: { type: "chain" } } },
        },
      },
    })
    expect(
      nestedActions.validateTree(deepActionTree, { maxDepth: 8 })
    ).toMatchObject({ type: "Button" })
    expectCode(
      () => nestedActions.validateTree(deepActionTree, { maxDepth: 6 }),
      "DEPTH_LIMIT"
    )
  })
})
