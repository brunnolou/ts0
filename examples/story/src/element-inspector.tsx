import { Button } from "@ui-sdk/react/button"
import { Field, FieldControl, FieldLabel } from "@ui-sdk/react/field"
import { Input } from "@ui-sdk/react/input"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import {
  removeElement,
  renameElement,
  replaceLiteral,
  setLiteralProp,
} from "@ts0/core/source"
import type { JsxEdit } from "@ts0/core/source"
import type { ValidatedElementNode } from "@ts0/react"
import { Close } from "pixelarticons/react/Close.js"
import { Minus } from "pixelarticons/react/Minus.js"
import { Plus } from "pixelarticons/react/Plus.js"
import { useId, useState } from "react"
import { canOmitCatalogProp, catalogPropInfo } from "./catalog"
import type { Row } from "./catalog"
import type { InspectionTarget } from "./story-elements"
import { entryName, inspectionRole } from "./story-elements"

type Edit = (update: () => JsxEdit) => void
type LiteralProp = InspectionTarget["literalProps"][number]

const proseTags = ["h1", "h2", "h3", "p"]

function rowFieldOptions(
  target: InspectionTarget,
  node?: ValidatedElementNode
) {
  const name = target.element.name
  if (target.usage || node?.type !== name) {
    return
  }
  const table = name === "DataTable"
  if (
    !table &&
    name !== "BarChart" &&
    name !== "LineChart" &&
    name !== "ScatterChart"
  ) {
    return
  }
  // The catalog has already validated each row of these components.
  const rows = node.props.rows as readonly Row[]
  const fields = new Set<string>()
  const numeric = new Set<string>()
  const text = new Set<string>()
  for (const row of rows) {
    for (const [key, value] of Object.entries(row)) {
      fields.add(key)
      if (typeof value === "number") {
        numeric.add(key)
      } else if (typeof value === "string") {
        text.add(key)
      }
    }
  }
  const all = [...fields]
  if (table) {
    return new Map([
      ["rowKey", all],
      ["sort", all],
    ])
  }
  const options = new Map([
    ["x", all],
    ["y", all.filter((key) => numeric.has(key))],
  ])
  if (name === "ScatterChart") {
    options.set(
      "pointLabel",
      all.filter((key) => text.has(key))
    )
  }
  return options
}

function LiteralInput({
  label,
  value,
  numeric,
  onCommit,
}: {
  label: string
  value: string
  numeric?: boolean
  onCommit: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const [previous, setPrevious] = useState(value)
  if (previous !== value) {
    setPrevious(value)
    setDraft(value)
  }
  return (
    <Input
      aria-label={label}
      type={numeric ? "number" : "text"}
      step={numeric ? "any" : undefined}
      value={draft}
      onValueChange={setDraft}
      onBlur={() => {
        if (numeric && (!draft.trim() || !Number.isFinite(Number(draft)))) {
          setDraft(value)
        } else if (draft !== value) {
          onCommit(draft)
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
    />
  )
}

function PropEditor({
  target,
  prop,
  fields,
  onEdit,
}: {
  target: InspectionTarget
  prop: LiteralProp
  fields?: readonly string[]
  onEdit: Edit
}) {
  const { element, usage } = target
  const { key, value } = prop
  const editable = !element.propEditsBlocked
  const info = usage ? undefined : catalogPropInfo(element.name, key)
  const options = info?.kind === "enum" ? info.values : fields
  const removable = editable && (usage || info?.optional === true)
  const set = (next: LiteralProp["value"] | undefined) =>
    onEdit(() => setLiteralProp(element, key, next))
  return (
    <Field className="inspector-prop">
      <FieldLabel>{key}</FieldLabel>
      <div className="inspector-control">
        {!editable || value === null ? (
          <code>{JSON.stringify(value)}</code>
        ) : typeof value === "string" && options && options.length > 0 ? (
          <FieldControl
            render={
              <select
                aria-label={key}
                value={value}
                onChange={(event) => set(event.target.value)}
              />
            }
          >
            {!options.includes(value) && <option value={value}>{value}</option>}
            {options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </FieldControl>
        ) : typeof value === "boolean" ? (
          <Switch aria-label={key} checked={value} onCheckedChange={set}>
            <SwitchThumb />
          </Switch>
        ) : typeof value === "number" ? (
          <>
            <Button
              aria-label={`Decrease ${key}`}
              onClick={() => set(value - 1)}
            >
              <Minus aria-hidden="true" width={14} height={14} />
            </Button>
            <LiteralInput
              label={key}
              value={String(value)}
              numeric
              onCommit={(draft) => set(Number(draft))}
            />
            <Button
              aria-label={`Increase ${key}`}
              onClick={() => set(value + 1)}
            >
              <Plus aria-hidden="true" width={14} height={14} />
            </Button>
          </>
        ) : (
          <LiteralInput label={key} value={value} onCommit={set} />
        )}
        {removable && (
          <Button aria-label={`Remove ${key}`} onClick={() => set(undefined)}>
            <Close aria-hidden="true" width={14} height={14} />
          </Button>
        )}
      </div>
    </Field>
  )
}

function ElementInspector({
  targets,
  active,
  node,
  onSelect,
  onEdit,
  onAsk,
}: {
  targets: readonly InspectionTarget[]
  active: InspectionTarget
  node?: ValidatedElementNode
  onSelect: (index: number) => void
  onEdit: Edit
  onAsk: () => void
}) {
  const { element, text, literalProps, position, usage } = active
  const removeHint = useId()
  const fields = rowFieldOptions(active, node)
  const dynamicProps = [
    ...new Set(
      element.attributes
        .filter((attr) => attr.kind === "dynamic")
        .map((attr) => attr.key)
    ),
  ]
  const style = literalProps.find(({ key }) => key === "className")
  const tags = [...proseTags, "blockquote"].includes(element.name)
    ? proseTags
    : []
  const textValue = text?.value
  const hasEditableText = text !== undefined && typeof textValue === "string"
  const hasEditableProps =
    !element.propEditsBlocked &&
    literalProps.some(
      (prop) =>
        prop.value !== null ||
        usage ||
        canOmitCatalogProp(element.name, prop.key)
    )
  const hasDirectActions =
    hasEditableText ||
    hasEditableProps ||
    tags.length > 0 ||
    !element.removeBlocked
  return (
    <section className="element-inspector" aria-label="Selected element">
      <nav className="inspector-trail" aria-label="Element provenance">
        {targets.map((target, index) => {
          const { module, line } = target.position
          return (
            <Button
              key={index}
              aria-pressed={target === active}
              title={`${module ?? entryName}:${line}`}
              onMouseDown={(event) => {
                // Let the click select the layer before a blur edit redraws it.
                if (document.activeElement?.closest(".inspector-fields")) {
                  event.preventDefault()
                }
              }}
              onClick={(event) => {
                event.currentTarget.focus()
                onSelect(index)
              }}
            >
              <span>{inspectionRole(target)}</span>
              <code>&lt;{target.element.name}&gt;</code>
            </Button>
          )
        })}
      </nav>
      <div className="inspector-fields" key={targets.indexOf(active)}>
        {position.module !== undefined && (
          <p className="inspector-note">
            Edits sync everywhere this component is used.
          </p>
        )}
        {hasEditableText && (
          <Field className="inspector-prop">
            <FieldLabel>Text</FieldLabel>
            <LiteralInput
              label="Text"
              value={textValue}
              onCommit={(value) => onEdit(() => replaceLiteral(text, value))}
            />
          </Field>
        )}
        {element.propEditsBlocked && (
          <p className="inspector-note">
            {element.propEditsBlocked === "spread"
              ? "A spread prevents individual prop edits."
              : "Duplicate attribute names prevent individual prop edits."}
          </p>
        )}
        {(literalProps.length > 0 || dynamicProps.length > 0) && (
          <div className="inspector-props">
            <h3>Props</h3>
            {literalProps
              .filter(({ key }) => key !== "className")
              .map((prop, index) => (
                <PropEditor
                  key={index}
                  target={active}
                  prop={prop}
                  fields={fields?.get(prop.key)}
                  onEdit={onEdit}
                />
              ))}
            {dynamicProps.length > 0 && (
              <div className="inspector-dynamic">
                <span>Dynamic</span>
                {dynamicProps.map((key) => (
                  <code key={key}>
                    {key}
                    {"={…}"}
                  </code>
                ))}
              </div>
            )}
            {style && (
              <details className="inspector-style">
                <summary>Style (className)</summary>
                <PropEditor target={active} prop={style} onEdit={onEdit} />
              </details>
            )}
          </div>
        )}
        <div className="inspector-structure">
          {tags.length > 0 && (
            <div className="inspector-tags" role="group" aria-label="Text tag">
              {tags.map((tag) => (
                <Button
                  key={tag}
                  aria-pressed={element.name === tag}
                  onClick={() => onEdit(() => renameElement(element, tag))}
                >
                  {tag.toUpperCase()}
                </Button>
              ))}
            </div>
          )}
          <Button
            disabled={!!element.removeBlocked}
            aria-describedby={element.removeBlocked ? removeHint : undefined}
            onClick={() => onEdit(() => removeElement(element))}
          >
            Remove block
          </Button>
          {element.removeBlocked && (
            <p className="inspector-note" id={removeHint}>
              {element.removeBlocked === "adjacent-text"
                ? "Removing this block would change adjacent text."
                : "Only direct JSX children can be removed."}
            </p>
          )}
        </div>
      </div>
      {!hasDirectActions && (
        <footer>
          <Button onClick={onAsk}>
            Ask AI to edit &lt;{element.name}&gt; (line {position.line})
          </Button>
        </footer>
      )}
    </section>
  )
}

export { ElementInspector }
