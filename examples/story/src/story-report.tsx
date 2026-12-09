import type { SourceSpan } from "@ts0/core"
import type { JsxElementSpan } from "@ts0/react"
import { renderTree } from "@ts0/react"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type {
  ClipboardEvent,
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
} from "react"
import { loadGuestFonts } from "./guest-fonts"
import { errorText } from "./story"
import type { Story, StoryError, StorySnapshot } from "./story"
import { markStoryTree } from "./story-changes"
import type { StorySites } from "./story-changes"
import { literalText } from "@ts0/ai/react"
import { elementAt, inspectionSpans } from "./story-elements"
import type { SourceLine } from "./story-elements"
import type { StoryDraft } from "./story-preview"
import type { TextEdit } from "./text-edit"

type Inspector = {
  selected?: {
    readonly site?: string
    readonly origin: JsxElementSpan
    readonly active?: SourceSpan
    readonly layer: number
  }
  onEdit: (edit: TextEdit) => void
  onEditingChange: (editing: boolean) => void
  onHover: (position: JsxElementSpan | undefined) => void
  onPick: (position: JsxElementSpan, site: string, layer: number) => void
}

function sameSpan(a: SourceSpan, b: SourceSpan) {
  return a.line === b.line && a.column === b.column && a.module === b.module
}

function sameOrigin(a: JsxElementSpan, b: JsxElementSpan) {
  if (!sameSpan(a, b)) {
    return false
  }
  const left = a.callSites ?? []
  const right = b.callSites ?? []
  return (
    left.length === right.length &&
    left.every((site, index) => sameSpan(site, right[index]!))
  )
}

function storySite(
  sites: StorySites,
  selected: NonNullable<Inspector["selected"]>
) {
  // Edits can shift generated IDs, so confirm the ID still points to this origin.
  const exact =
    selected.site === undefined ? undefined : sites.get(selected.site)
  if (exact && sameOrigin(exact.position, selected.origin)) {
    return exact
  }
  for (const site of sites.values()) {
    if (sameOrigin(site.position, selected.origin)) {
      return site
    }
  }
}

function matchesTarget(span: JsxElementSpan, target: SourceSpan) {
  return (
    sameSpan(span, target) ||
    (span.callSites?.some((site) => sameSpan(site, target)) ?? false)
  )
}

function markedElement(event: MouseEvent) {
  const target = event.target
  return target instanceof Element
    ? target.closest<HTMLElement | SVGElement>("[data-story-site]")
    : null
}

// Keep React's original text nodes intact while the browser owns the edit.
function startTextEdit(
  element: HTMLElement,
  position: JsxElementSpan,
  revision: number,
  onEdit: Inspector["onEdit"]
) {
  const before = element.textContent
  const children = [...element.childNodes]
  element.replaceChildren(before)
  element.setAttribute("contenteditable", "plaintext-only")
  element.focus()
  window.getSelection()?.selectAllChildren(element)
  function restore() {
    element.removeEventListener("beforeinput", preventBreak)
    element.removeAttribute("contenteditable")
    element.replaceChildren(...children)
  }
  function preventBreak(event: InputEvent) {
    if (["insertParagraph", "insertLineBreak"].includes(event.inputType)) {
      event.preventDefault()
    }
  }
  element.addEventListener("beforeinput", preventBreak)
  return {
    element,
    restore,
    commit() {
      const after = element.textContent.replace(/\r\n|[\r\n]/g, " ")
      restore()
      onEdit({
        revision,
        module: position.module,
        line: position.line,
        column: position.column,
        before,
        after,
      })
    },
  }
}

function useStoryReport(
  story: Story,
  snapshot: StorySnapshot,
  resetError?: StoryError,
  inspector?: Inspector,
  draft?: StoryDraft
) {
  const [failure, setFailure] = useState<{
    revision: number
    error: StoryError
  } | null>(null)
  const errorReports = useRef(0)
  const { revision } = snapshot
  const { tree, changes, sourceOf, components } = snapshot
  // A streamed frame is shown in place of the report, inert and unmarked.
  const frame = draft?.frame
  const drafting = frame !== undefined
  const hovered = useRef<HTMLElement | SVGElement | null>(null)
  const previewNode = useRef<HTMLDivElement | null>(null)
  const markedRevision = useRef<number>(undefined)
  const observeChanges = useCallback(
    (preview: HTMLDivElement | null) => {
      previewNode.current = preview
      if (!preview) {
        return
      }
      if (drafting || markedRevision.current !== revision) {
        for (const target of preview.querySelectorAll(
          "[data-story-change-active]"
        )) {
          target.removeAttribute("data-story-change-active")
        }
        markedRevision.current = drafting ? undefined : revision
      }
      if (drafting || !changes?.size) {
        return
      }
      const observer = new IntersectionObserver((entries) => {
        for (const { isIntersecting, target } of entries) {
          if (isIntersecting) {
            target.setAttribute("data-story-change-active", "")
            observer.unobserve(target)
          }
        }
      })
      for (const target of preview.querySelectorAll(
        "[data-story-change]:not([data-story-change-active])"
      )) {
        observer.observe(target)
      }
      return () => observer.disconnect()
    },
    [tree, changes, drafting, revision]
  )
  const error = failure?.revision === revision ? failure.error : null
  const [sheet] = useState(() => new CSSStyleSheet())
  useLayoutEffect(() => {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (active) => active !== sheet
      )
    }
  }, [sheet])
  const css = frame?.css ?? snapshot.css
  useLayoutEffect(() => {
    sheet.replaceSync(css)
  }, [sheet, css])
  const fonts = frame?.fonts ?? snapshot.fonts
  useEffect(() => {
    loadGuestFonts(fonts)
  }, [fonts])
  const report = useCallback(
    (error: StoryError | null) => {
      if (story.read().revision === revision) {
        if (error) {
          errorReports.current++
        }
        setFailure(error && { revision, error })
      }
    },
    [story, revision]
  )
  const { preview, sites } = useMemo(() => {
    const sites: StorySites = new Map()
    if (frame) {
      return { preview: renderTree(frame.tree, frame.components), sites }
    }
    const rendered = renderTree(tree, components, {
      onError: ({ code, message, span }) =>
        report({
          code,
          message,
          line: span?.line ?? null,
          column: span?.column ?? null,
          module: span?.module,
        }),
      onAction: (action) => {
        const reportsAtDispatch = errorReports.current
        void story.dispatch(revision, action).then((result) => {
          if (!result) {
            return
          }
          if (!result.ok) {
            report(result.error)
          } else if (errorReports.current === reportsAtDispatch) {
            report(null)
          }
        })
      },
    })
    return {
      preview: markStoryTree(tree, rendered, changes, sourceOf, sites),
      sites,
    }
  }, [frame, tree, components, changes, sourceOf, story, revision, report])

  const findSource = useCallback(
    (source: SourceLine, preferred?: string) => {
      const nodes = previewNode.current?.querySelectorAll<
        HTMLElement | SVGElement
      >("[data-story-site]")
      if (!nodes) {
        return
      }
      let first
      for (const node of nodes) {
        const site = node.dataset.storySite!
        const position = sites.get(site)?.position
        const layer = position
          ? inspectionSpans(position).findIndex(
              (span) =>
                span.module === source.module && span.line === source.line
            )
          : -1
        if (position && layer >= 0 && node.getClientRects().length > 0) {
          const match = { node, site, position, layer }
          if (preferred === undefined || preferred === site) {
            return match
          }
          first ??= match
        }
      }
      return first
    },
    [sites]
  )

  function hoverElement(element: HTMLElement | SVGElement | null) {
    if (hovered.current !== element) {
      hovered.current?.removeAttribute("data-story-hovered")
      element?.setAttribute("data-story-hovered", "")
      hovered.current = element
    }
    return element
      ? sites.get(element.dataset.storySite ?? "")?.position
      : undefined
  }
  const inspecting = inspector !== undefined && frame === undefined
  const selected = inspector?.selected
  const selectedSite = useMemo(
    () => selected && storySite(sites, selected),
    [sites, selected]
  )
  useLayoutEffect(() => {
    if (!inspecting) {
      hoverElement(null)
    }
  }, [inspecting])
  useLayoutEffect(() => {
    const container = previewNode.current
    if (!container || !inspecting || drafting || !selected) {
      return
    }
    const nodes = [
      ...container.querySelectorAll<HTMLElement | SVGElement>(
        "[data-story-site]"
      ),
    ]
    const inspectedNode =
      selectedSite &&
      nodes.find(
        (node) => sites.get(node.dataset.storySite ?? "") === selectedSite
      )
    inspectedNode?.setAttribute("data-story-inspected", "")
    const markedInstances: (HTMLElement | SVGElement)[] = []
    const target = selected.active
    if (target) {
      const matched = new Set<Element>()
      for (const node of nodes) {
        const span = sites.get(node.dataset.storySite ?? "")?.position
        if (!span || !matchesTarget(span, target)) {
          continue
        }
        let parent = node.parentElement
        let nested = false
        while (parent && parent !== container) {
          if (matched.has(parent)) {
            nested = true
            break
          }
          parent = parent.parentElement
        }
        if (nested) {
          continue
        }
        matched.add(node)
        if (node !== inspectedNode) {
          node.setAttribute("data-story-instance", "")
          markedInstances.push(node)
        }
      }
    }
    return () => {
      inspectedNode?.removeAttribute("data-story-inspected")
      for (const node of markedInstances) {
        node.removeAttribute("data-story-instance")
      }
    }
  }, [inspecting, drafting, sites, selected, selectedSite, revision])
  const editing = useRef<ReturnType<typeof startTextEdit> | null>(null)
  const onEditingChange = inspector?.onEditingChange
  useLayoutEffect(
    () => () => {
      if (editing.current) {
        editing.current.restore()
        editing.current = null
        onEditingChange?.(false)
      }
    },
    [inspecting, revision, drafting, onEditingChange]
  )
  function finishEdit(action: "commit" | "restore") {
    const edit = editing.current
    if (edit) {
      editing.current = null
      edit[action]()
      onEditingChange?.(false)
    }
  }
  function selectedLayer(site: string) {
    return selectedSite === sites.get(site) ? selected?.layer : undefined
  }
  const inspection = inspecting && {
    "data-inspecting": "",
    onMouseOver: (event: MouseEvent) =>
      inspector.onHover(hoverElement(markedElement(event))),
    onMouseLeave: () => inspector.onHover(hoverElement(null)),
    onDoubleClickCapture: (event: MouseEvent) => {
      const target = markedElement(event)
      const site = target?.dataset.storySite
      const position =
        site === undefined ? undefined : sites.get(site)?.position
      if (
        site === undefined ||
        !position ||
        !(target instanceof HTMLElement) ||
        target.childElementCount ||
        !target.textContent ||
        editing.current ||
        literalText(elementAt(snapshot, position))?.value !== target.textContent
      ) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      const definitionLayer = position.callSites?.length ?? 0
      if (selectedLayer(site) !== definitionLayer) {
        inspector.onPick(position, site, definitionLayer)
      }
      editing.current = startTextEdit(
        target,
        position,
        revision,
        inspector.onEdit
      )
      inspector.onEditingChange(true)
    },
    onBlurCapture: (event: FocusEvent) => {
      const edit = editing.current
      if (event.target === edit?.element) {
        // A blur from a draft or a remount discards the edit.
        const leftInPlace =
          edit.element.isConnected && !edit.element.closest("[inert]")
        finishEdit(leftInPlace ? "commit" : "restore")
      }
    },
    onPasteCapture: (event: ClipboardEvent) => {
      if (event.target === editing.current?.element) {
        event.preventDefault()
        const text = event.clipboardData
          .getData("text/plain")
          .replace(/\r\n|[\r\n]/g, " ")
        document.execCommand("insertText", false, text)
      }
    },
    // Tab still moves focus. Other keys would change controls behind the inspector.
    onKeyDownCapture: (event: KeyboardEvent) => {
      if (event.target === editing.current?.element) {
        event.stopPropagation()
        if (
          !event.nativeEvent.isComposing &&
          (event.key === "Enter" || event.key === "Escape")
        ) {
          event.preventDefault()
          finishEdit(event.key === "Enter" ? "commit" : "restore")
        }
        return
      }
      if (event.key !== "Tab") {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    onPointerDownCapture: (event: MouseEvent) => {
      event.stopPropagation()
      if (event.target !== editing.current?.element) {
        finishEdit("commit")
        event.preventDefault()
      }
    },
    onClickCapture: (event: MouseEvent) => {
      event.stopPropagation()
      // The caret moves on pointer down, so the click itself is never needed.
      event.preventDefault()
      if (event.target === editing.current?.element) {
        return
      }
      const target = markedElement(event)
      const position = hoverElement(target)
      const site = target?.dataset.storySite
      if (!position || site === undefined) {
        return
      }
      const layer = (selectedLayer(site) ?? -1) + 1
      if (layer <= (position.callSites?.length ?? 0)) {
        inspector.onPick(position, site, layer)
      }
    },
  }

  const diagnostic = frame ? undefined : (error ?? resetError)
  const reportElement = (
    <>
      {diagnostic && (
        <p className="inline-error" role="alert">
          {errorText(diagnostic)}
        </p>
      )}
      <div
        className="story-preview"
        ref={observeChanges}
        inert={frame !== undefined}
        data-draft={frame ? "" : undefined}
        {...inspection}
      >
        {preview}
      </div>
    </>
  )
  return {
    report: reportElement,
    inspectedNode: selectedSite?.node,
    sites,
    findSource,
  }
}

export { useStoryReport }
export type { Inspector }
