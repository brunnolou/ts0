function thresholdHandlers(store) {
  return {
    raise: async () => {
      const threshold = store.get("/policy/threshold")
      const step = store.get("/policy/escalated") ? 2 : 1
      store.set("/policy/threshold", Math.min(5, threshold + step))
    },
  }
}

export { thresholdHandlers }
