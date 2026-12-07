import { Button } from "@ui-sdk/react/button"
import { Field, FieldLabel } from "@ui-sdk/react/field"
import { Input } from "@ui-sdk/react/input"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import {
  removeElement,
  renameElement,
  replaceLiteral,
  setLiteralProp,
} from "@ts0/core/source"
import { useId, useMemo, useState } from "react"
import { canOmitCatalogProp } from "./catalog"
import type { InspectionTarget } from "./story-elements"
import { entryName, inspectionRole } from "./story-elements"

type Edit = (update: () => string, removesTarget?: boolean) => void
type LiteralProp = InspectionTarget["literalProps"][number]

const proseTags = ["h1", "h2", "h3", "p"]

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
  onEdit,
}: {
  target: InspectionTarget
  prop: LiteralProp
  onEdit: Edit
}) {
  const { element, capabilities, usage } = target
  const { key, value } = prop
  const { editable, removable, canDecrease, canIncrease } = useMemo(
    () => ({
      editable: capabilities.canSetLiteralProp(
        key,
        typeof value === "boolean" ? !value : value
      ),
      removable:
        (usage || canOmitCatalogProp(element.name, key)) &&
        capabilities.canSetLiteralProp(key, undefined),
      canDecrease:
        typeof value === "number" &&
        capabilities.canSetLiteralProp(key, value - 1),
      canIncrease:
        typeof value === "number" &&
        capabilities.canSetLiteralProp(key, value + 1),
    }),
    [capabilities, element.name, key, usage, value]
  )
  const set = (next: LiteralProp["value"] | undefined) =>
    onEdit(() => setLiteralProp(element, key, next))
  return (
    <Field className="inspector-prop">
      <FieldLabel>{key}</FieldLabel>
      <div className="inspector-control">
        {!editable || value === null ? (
          <code>{JSON.stringify(value)}</code>
        ) : typeof value === "boolean" ? (
          <Switch aria-label={key} checked={value} onCheckedChange={set}>
            <SwitchThumb />
          </Switch>
        ) : typeof value === "number" ? (
          <>
            <Button
              aria-label={`Decrease ${key}`}
              disabled={!canDecrease}
              onClick={() => set(value - 1)}
            >
              −
            </Button>
            <LiteralInput
              label={key}
              value={String(value)}
              numeric
              onCommit={(draft) => set(Number(draft))}
            />
            <Button
              aria-label={`Increase ${key}`}
              disabled={!canIncrease}
              onClick={() => set(value + 1)}
            >
              +
            </Button>
          </>
        ) : (
          <LiteralInput label={key} value={value} onCommit={set} />
        )}
        {removable && (
          <Button aria-label={`Remove ${key}`} onClick={() => set(undefined)}>
            ×
          </Button>
        )}
      </div>
    </Field>
  )
}

function ElementInspector({
  targets,
  active,
  onSelect,
  onEdit,
  onAsk,
}: {
  targets: readonly InspectionTarget[]
  active: InspectionTarget
  onSelect: (index: number) => void
  onEdit: Edit
  onAsk: () => void
}) {
  const { element, capabilities, text, literalProps, position } = active
  const removeHint = useId()
  const canRemove = capabilities.canRemove
  const dynamicProps = Object.entries(capabilities.props ?? {})
    .filter(([, kind]) => kind === "dynamic")
    .map(([key]) => key)
  const style = literalProps.find(({ key }) => key === "className")
  const tags = useMemo(
    () =>
      [...proseTags, "blockquote"].includes(element.name)
        ? proseTags.map((tag) => ({
            tag,
            enabled: capabilities.canRenameElement(tag),
          }))
        : [],
    [capabilities, element.name]
  )
  return (
    <section className="element-inspector" aria-label="Selected element">
      <nav className="inspector-trail" aria-label="Element provenance">
        {targets.map((target, index) => {
          const { module, line } = target.position
          return (
            <Button
              key={index}
              aria-pressed={target === active}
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
              <code>
                {module ?? entryName}:{line} &lt;{target.element.name}&gt;
              </code>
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
        {text && typeof text.value === "string" && (
          <Field className="inspector-prop">
            <FieldLabel>Text</FieldLabel>
            <LiteralInput
              label="Text"
              value={text.value}
              onCommit={(value) => onEdit(() => replaceLiteral(text, value))}
            />
          </Field>
        )}
        {capabilities.props === null && (
          <p className="inspector-note">
            Props with spreads or duplicate names require a source edit.
          </p>
        )}
        {(literalProps.length > 0 || dynamicProps.length > 0) && (
          <div className="inspector-props">
            <h3>Props</h3>
            {literalProps
              .filter(({ key }) => key !== "className")
              .map((prop) => (
                <PropEditor
                  key={prop.key}
                  target={active}
                  prop={prop}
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
              {tags.map(({ tag, enabled }) => (
                <Button
                  key={tag}
                  aria-pressed={element.name === tag}
                  disabled={!enabled}
                  onClick={() => onEdit(() => renameElement(element, tag))}
                >
                  {tag.toUpperCase()}
                </Button>
              ))}
            </div>
          )}
          <Button
            disabled={!canRemove}
            aria-describedby={canRemove ? undefined : removeHint}
            onClick={() => onEdit(() => removeElement(element), true)}
          >
            Remove block
          </Button>
          {!canRemove && (
            <p className="inspector-note" id={removeHint}>
              Dynamic or required element — ask AI to change
            </p>
          )}
        </div>
      </div>
      <footer>
        <Button onClick={onAsk}>
          Ask AI to edit &lt;{element.name}&gt; (line {position.line})
        </Button>
      </footer>
    </section>
  )
}

export { ElementInspector }
