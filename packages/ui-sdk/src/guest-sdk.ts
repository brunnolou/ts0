const guestSdkModule = "@ts0/ui-sdk/guest"

const guestSdkSource = `
function definePrimitive(config) {
  return config
}

function createParts(primitive, tags) {
  return Object.fromEntries(Object.keys(tags).map(name => [
    name.split("-").map(word => word.slice(0, 1).toUpperCase() + word.slice(1)).join(""),
    "ts0-guest-part:" + name
  ]))
}

function css(declarations) {
  return declarations
}

function createChange(context) {
  return (key, value, details) => context.request({
    kind: "change", key, value, reason: details?.reason,
  })
}

function createRovingFocus(context, options) {
  return { kind: "roving", options }
}

function createGridFocus(context, options) {
  return { kind: "grid", options }
}

function createSelection(context, options) {
  return {
    kind: "selection",
    options,
    toggle: (key, details) => context.request({ kind: "toggle", key, reason: details?.reason }),
    select: (key, details) => context.request({ kind: "select", key, reason: details?.reason }),
    clear: (details) => context.request({ kind: "clear", reason: details?.reason }),
  }
}

function createReorder(context, options) {
  return {
    kind: "reorder",
    options,
    move: (key, index) => context.request({ kind: "move", key, index }),
    grab: (key) => context.request({ kind: "grab", key }),
  }
}

export {
  createChange, createGridFocus, createParts, createReorder, createRovingFocus,
  createSelection, css, definePrimitive
}
`

export { guestSdkModule, guestSdkSource }
