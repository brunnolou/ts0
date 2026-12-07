import { Catalog, createFunctionImplementation } from "@a2ui/web_core"
import {
  ActionSchema,
  childList,
  dynamicNumber,
  dynamicString,
} from "@a2ui/web_core/v1_0"
import { z } from "zod"
import { minutesOpen } from "./filtered-list-logic.mjs"

const components = Object.fromEntries(
  Object.entries({
    Panel: { children: childList() },
    List: { children: childList() },
    Summary: { count: dynamicNumber() },
    IncidentRow: {
      title: dynamicString(),
      severity: dynamicNumber(),
      minutes: dynamicNumber(),
    },
    Threshold: { value: dynamicNumber() },
    Button: { label: dynamicString(), onPress: ActionSchema },
  }).map(([name, shape]) => [name, { name, schema: z.object(shape).strict() }])
)
const minutes = createFunctionImplementation(
  {
    name: "minutesOpen",
    description:
      "Elapsed whole minutes between two Unix millisecond timestamps.",
    returnType: "number",
    schema: z.object({ now: dynamicNumber(), openedAt: dynamicNumber() }),
  },
  minutesOpen
)

const catalogUrl = "https://example.com/catalogs"
const catalogs = {
  list: new Catalog(
    `${catalogUrl}/list.json`,
    "1.0",
    [
      components.Panel,
      components.List,
      components.Summary,
      components.IncidentRow,
    ],
    [minutes],
    {
      instructions:
        "The app supplies /rows of open incidents sorted by severity, /openCount and /now. Bind the list template to /rows. Row fields include title, severity and openedAt. Use minutesOpen for the elapsed whole minutes.",
    }
  ),
  control: new Catalog(
    `${catalogUrl}/control.json`,
    "1.0",
    [components.Panel, components.Threshold, components.Button],
    [],
    {
      instructions:
        "Initialize /policy with numeric threshold and boolean escalated fields. Bind the threshold display to /policy/threshold. Emit raise, toggle and reset events from the three buttons. The app handles those events.",
    }
  ),
}

export { catalogs }
