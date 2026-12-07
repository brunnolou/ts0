function memoryJournal(identity, initial) {
  const records = JSON.parse(initial)
  return {
    text: () => JSON.stringify(records),
    async append({ runId, expectedPosition, record }) {
      if (runId !== identity.runId || expectedPosition !== records.length - 1) {
        return false
      }
      records.push(record)
      return true
    },
  }
}

export { memoryJournal }
