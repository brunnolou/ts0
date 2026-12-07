function moduleFunction(vm, source, name) {
  const exports = vm.unwrapResult(
    vm.evalCode(source, `${name}.js`, { type: "module" })
  )
  return exports.consume((namespace) => vm.getProp(namespace, name))
}

function callNumbers(vm, fn, args) {
  const inputs = args.map((value) => vm.newNumber(value))
  try {
    return vm
      .unwrapResult(vm.callFunction(fn, vm.undefined, inputs))
      .consume(vm.getNumber)
  } finally {
    for (const input of inputs) {
      input.dispose()
    }
  }
}

function callJson(vm, fn, args) {
  const input = vm.newString(JSON.stringify(args))
  return input.consume((value) =>
    vm.unwrapResult(vm.callFunction(fn, vm.undefined, value)).consume(vm.dump)
  )
}

function callRowHandles(vm, fn, rows) {
  return vm.newArray().consume((array) => {
    rows.forEach(({ id, active, cents }, index) => {
      vm.newObject().consume((row) => {
        vm.newNumber(id).consume((value) => vm.setProp(row, "id", value))
        vm.setProp(row, "active", active ? vm.true : vm.false)
        vm.newNumber(cents).consume((value) => vm.setProp(row, "cents", value))
        vm.setProp(array, index, row)
      })
    })
    return vm
      .unwrapResult(vm.callFunction(fn, vm.undefined, array))
      .consume(vm.dump)
  })
}

export { callJson, callNumbers, callRowHandles, moduleFunction }
