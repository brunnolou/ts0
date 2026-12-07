import {
  compileTsxView,
  defineCatalog,
  prop,
  Ts0View,
  type CatalogRegistry,
} from "@ts0/react"

// 1. The components the model may use, and their props
const catalog = defineCatalog({
  components: {
    List: { children: true },
    Item: { props: { title: prop.string(), priority: prop.number() } },
  },
})

// 2. Your React components for them
const components = {
  List: "ul",
  Item: ({ title, priority }: { title: string; priority: number }) => (
    <li>
      {title} · P{priority}
    </li>
  ),
} satisfies CatalogRegistry<typeof catalog>

// 3. What the model wrote for "my open tasks, most urgent first"
const generated = `
type Task = { id: string; title: string; priority: number; done: boolean }

export const View = (tasks: Task[]) => (
  <List>
    {tasks
      .filter((task) => !task.done)
      .toSorted((a, b) => a.priority - b.priority)
      .map((task) => (
        <Item key={task.id} title={task.title} priority={task.priority} />
      ))}
  </List>
)
`

// 4. Compile once, then render it with your app's data
const view = compileTsxView(generated, { catalog })

type Task = { id: string; title: string; priority: number; done: boolean }

function OpenTasks({ tasks }: { tasks: Task[] }) {
  return <Ts0View view={view} data={tasks} components={components} />
}

export { OpenTasks }
