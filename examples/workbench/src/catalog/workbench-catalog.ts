import { defineCatalog, prop } from "@ts0/react"
import { owners } from "../state/incidents"
import { regions, severities, statuses, tiers } from "../state/workbench-store"

const text = prop.string()
const number = prop.number()
const flag = prop.boolean()
const id = { id: text }
const commandTypes = {
  selectIncident: { payload: id },
  escalateIncident: { payload: id },
  mitigateIncident: { payload: id },
  assignOwner: { payload: { ...id, owner: prop.enum(owners) } },
  togglePin: { payload: id },
  applyFilter: { payload: { region: prop.enum(regions) } },
  clearFilters: {},
  focusCritical: {},
}
const allCommands = Object.keys(commandTypes)

const catalog = defineCatalog({
  module: "@ops/ui",
  commands: commandTypes,
  components: {
    Panel: {
      props: {
        label: text,
        variant: prop.enum(["overview", "queue", "detail", "cohorts"]),
      },
      children: { max: 30 },
    },
    Heading: { props: { title: text, detail: prop.optional(text) } },
    Text: {
      props: { tone: prop.optional(prop.enum(["muted", "strong"])) },
      children: true,
    },
    Stack: {
      props: { flow: prop.enum(["row", "column", "wrap"]) },
      children: { max: 30 },
    },
    MetricGrid: { children: { allowed: ["MetricCard"], max: 4 } },
    MetricCard: {
      props: {
        label: text,
        value: text,
        detail: text,
        tone: prop.enum(["neutral", "danger", "warning", "accent"]),
        trend: prop.optional(prop.array(number)),
      },
    },
    Sparkline: { props: { values: prop.array(number), label: text } },
    BarMeter: { props: { value: number, label: text, detail: text } },
    QueueTable: { children: { allowed: ["IncidentRow"], max: 24 } },
    IncidentRow: {
      props: {
        id: text,
        title: text,
        account: text,
        tier: prop.enum(tiers),
        region: prop.enum(regions),
        severity: prop.enum(severities),
        status: prop.enum(statuses),
        risk: number,
        sla: number,
        selected: flag,
        pinned: flag,
        onSelect: prop.command(["selectIncident"]),
      },
    },
    StatusBadge: { props: { status: prop.enum(statuses) } },
    ActionButton: {
      props: {
        label: text,
        variant: prop.enum(["primary", "secondary"]),
        disabled: prop.optional(flag),
        onCommand: prop.command(allCommands),
      },
    },
    FilterChip: {
      props: {
        label: text,
        active: flag,
        onCommand: prop.command(["applyFilter", "clearFilters"]),
      },
    },
    Callout: {
      props: {
        title: text,
        detail: text,
        tone: prop.enum(["warning", "neutral"]),
      },
    },
    KeyValueList: {
      props: { rows: prop.array(prop.object({ label: text, value: text })) },
    },
    EmptyState: { props: { title: text, detail: text } },
    Link: {
      props: {
        label: text,
        href: (value) => {
          if (
            typeof value !== "string" ||
            (!value.startsWith("/") && !value.startsWith("https://")) ||
            value.startsWith("//") ||
            /[\\\u0000-\u0020\u007f]/.test(value)
          ) {
            throw new Error("Expected an HTTPS URL or a same-origin path.")
          }
          return value
        },
      },
    },
  },
})

export { catalog }
