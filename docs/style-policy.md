# Style policy by package

| Package                              | Host decision                                                                                          | Guest input                                                                                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| [DOM](../packages/dom/README.md)     | Declare each writable attribute and CSS variable, with enums, numeric bounds, and units.               | Project schema-listed `attrs`, `vars`, and text by slot. For example, emit `{ vars: { "--progress": 0.5 } }` when the host declares that variable. |
| [React](../packages/react/README.md) | Select and decode style props in the catalog, then map them in the host component.                     | Supply only the fields in the component schema. A registry entry that is a tag name refuses `style`; a component receives the admitted record.     |
| [Style](../packages/style/README.md) | Apply the default property vocabulary or supply a policy that filters or rewrites the declaration map. | Pass a style map or a declaration string with one value per canonical property.                                                                    |

For a React catalog, define a specific prop shape such as
`prop.object({ width: prop.number(), color: prop.enum(["tomato", "navy"]) })`.
Map those properties to the component's React `style` field. The Style guide
shows how to narrow values when accepting a declaration string.

Style allows self-contained values such as `background-color:rgb(10, 0, 0)`
and `transform:translateX(10px)` on permitted properties. Resource-capable
properties and custom properties use plain values. For example, move
`filter:blur(4px)` into a trusted stylesheet. Use a single declaration such
as `color:red` in place of duplicate fallback or priority declarations.
The [generated vocabulary](../packages/style/src/style-properties.ts) lists
the recognized standard properties and the restricted subset.
