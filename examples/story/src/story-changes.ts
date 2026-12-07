import type { JsxElementSpan } from "@ts0/react"
import { cloneElement, isValidElement } from "react"
import type { ReactNode } from "react"
import { intrinsicTags } from "./intrinsic-tags"
import type { StoryTree } from "./story"

type Node = Exclude<StoryTree, string | null>
type MarkProps = {
  "data-story-change"?: ""
  "data-story-line"?: number
  "data-story-column"?: number
  "data-story-site"?: string
}
type SourceOf = (node: Node) => JsxElementSpan | undefined
type StorySites = Map<string, { position: JsxElementSpan; node: Node }>

const catalogBlocks = new Set([
  "DataTable",
  "BarChart",
  "LineChart",
  "ScatterChart",
  "Step",
])
const markable = new Set<string>([...intrinsicTags, ...catalogBlocks])

function nodeOf(tree: StoryTree | undefined): Node | undefined {
  return tree !== null && typeof tree === "object" ? tree : undefined
}

function childEntries(node: Node | undefined) {
  const counts = new Map<string, number>()
  return (node?.children ?? []).map((child, index) => {
    if (typeof child === "string") {
      return [`text:${index}`, child] as const
    }
    const identity = JSON.stringify([child.type, child.props.key ?? null])
    const count = counts.get(identity) ?? 0
    counts.set(identity, count + 1)
    return [`${identity}:${count}`, child] as const
  })
}

function ownContent(node: Node) {
  return JSON.stringify([
    node.type,
    node.props,
    node.actions,
    node.commands,
    node.children.flatMap((child, index) =>
      typeof child === "string" ? [[index, child]] : []
    ),
  ])
}

function increasingDepth(positions: number[]) {
  const tails: number[] = []
  const depths = positions.map((position) => {
    let start = 0
    let end = tails.length
    while (start < end) {
      const middle = Math.floor((start + end) / 2)
      if (tails[middle] < position) {
        start = middle + 1
      } else {
        end = middle
      }
    }
    tails[start] = position
    return start + 1
  })
  return { depths, length: tails.length }
}

function movedSiblings(previous: string[], next: string[]) {
  if (next.every((key, index) => key === previous[index])) {
    return new Set<string>()
  }
  const ranks = new Map(previous.map((key, index) => [key, index]))
  const positions = next.map((key) => ranks.get(key)!)
  const { depths: forward, length } = increasingDepth(positions)
  const { depths: backward } = increasingDepth(
    positions.reverse().map((position) => -position)
  )
  backward.reverse()

  // Siblings present in every longest order-preserving sequence only shifted.
  // When either sibling could have caused a swap, highlight both.
  const onLongest = forward.map(
    (depth, index) => depth + backward[index] - 1 === length
  )
  const candidates = Array<number>(length + 1).fill(0)
  for (const [index, depth] of forward.entries()) {
    if (onLongest[index]) {
      candidates[depth]++
    }
  }
  return new Set(
    next.filter(
      (key, index) =>
        key !== previous[index] &&
        (!onLongest[index] || candidates[forward[index]] > 1)
    )
  )
}

function storyChanges(
  before: StoryTree,
  after: StoryTree
): ReadonlySet<string> {
  const changes = new Set<string>()

  function compare(
    node: Node,
    previous: Node | undefined,
    path: string,
    parent?: string
  ) {
    const target = node.type !== null && markable.has(node.type) ? path : parent
    const block = node.type !== null && catalogBlocks.has(node.type)
    const content = block ? JSON.stringify : ownContent
    if (
      target !== undefined &&
      (!previous || content(previous) !== content(node))
    ) {
      changes.add(target)
      return
    }
    if (!block) {
      const previousEntries = childEntries(previous)
      const previousChildren = new Map<string, Node | string>(previousEntries)
      const unchanged = new Map<string, string[]>()
      for (const [key, child] of previousEntries.slice().reverse()) {
        if (typeof child !== "string" && child.props.key === undefined) {
          const signature = JSON.stringify(child)
          const occurrences = unchanged.get(signature) ?? []
          occurrences.push(key)
          unchanged.set(signature, occurrences)
        }
      }
      const children = childEntries(node).flatMap(([key, child]) => {
        if (typeof child === "string") {
          return []
        }
        const exact =
          child.props.key === undefined
            ? unchanged.get(JSON.stringify(child))?.pop()
            : undefined
        if (exact !== undefined) {
          previousChildren.delete(exact)
        }
        const match =
          exact ??
          (child.props.key !== undefined && previousChildren.has(key)
            ? key
            : undefined)
        return [{ key, child, exact, match }]
      })
      // Compare only surviving siblings so insertions and removals do not count as moves.
      const nextOrder = children.flatMap(({ match }) =>
        match === undefined ? [] : [match]
      )
      const surviving = new Set(nextOrder)
      const previousOrder = previousEntries
        .map(([key]) => key)
        .filter((key) => surviving.has(key))
      const moved = movedSiblings(previousOrder, nextOrder)
      for (const { key, child, exact, match } of children) {
        const reordered = match !== undefined && moved.has(match)
        if (reordered || exact === undefined) {
          compare(
            child,
            reordered ? undefined : nodeOf(previousChildren.get(key)),
            `${path}/${key}`,
            target
          )
        }
      }
    }
  }

  const node = nodeOf(after)
  if (node) {
    compare(node, nodeOf(before), "$")
  }
  return changes
}

function isMarkable(node: Node) {
  return node.type !== null && markable.has(node.type)
}

function changedSourceLines(
  tree: StoryTree,
  changes: ReadonlySet<string> | undefined,
  sourceOf: SourceOf
) {
  const files = new Map<string | undefined, Set<number>>()
  function visit(node: Node, path: string) {
    const position = changes?.has(path) ? sourceOf(node) : undefined
    if (position) {
      const lines = files.get(position.module) ?? new Set<number>()
      lines.add(position.line)
      files.set(position.module, lines)
    }
    for (const [key, child] of childEntries(node)) {
      if (typeof child !== "string") {
        visit(child, `${path}/${key}`)
      }
    }
  }
  const root = nodeOf(tree)
  if (root && changes?.size) {
    visit(root, "$")
  }
  return files
}

function changedLines(
  tree: StoryTree,
  changes: ReadonlySet<string> | undefined,
  sourceOf: SourceOf
): ReadonlySet<number> {
  return changedSourceLines(tree, changes, sourceOf).get(undefined) ?? new Set()
}

// Marks each rendered element with its source line and any change.
function markStoryTree(
  tree: StoryTree,
  rendered: ReactNode,
  changes: ReadonlySet<string> | undefined,
  sourceOf: SourceOf,
  sites?: StorySites
): ReactNode {
  function mark(node: Node, element: ReactNode, path: string): ReactNode {
    if (!isValidElement<MarkProps & { children?: ReactNode }>(element)) {
      return element
    }
    // Host components that forward unknown props show their line too.
    const position = node.type === null ? undefined : sourceOf(node)
    const changed = isMarkable(node) && changes?.has(path) === true
    // Keep the admitted descriptors intact. The React adapter already bound their actions.
    const children = element.props.children
    const current = Array.isArray(children) ? children : [children]
    const marked = node.children.length
      ? childEntries(node).map(([key, child], index) =>
          typeof child === "string"
            ? current[index]
            : mark(child, current[index], `${path}/${key}`)
        )
      : current
    const childrenChanged = marked.some(
      (child, index) => child !== current[index]
    )
    if (position === undefined && !changed && !childrenChanged) {
      return element
    }
    const marks: MarkProps = {
      ...(position && {
        "data-story-line": position.line,
        "data-story-column": position.column,
      }),
      ...(changed && { "data-story-change": "" }),
    }
    if (position && sites) {
      const id = sites.size.toString(36)
      sites.set(id, { position, node })
      marks["data-story-site"] = id
    }
    return childrenChanged
      ? cloneElement(
          element,
          marks,
          Array.isArray(children) ? marked : marked[0]
        )
      : cloneElement(element, marks)
  }

  const root = nodeOf(tree)
  return root ? mark(root, rendered, "$") : rendered
}

export { changedLines, changedSourceLines, markStoryTree, storyChanges }
export type { MarkProps, StorySites }
