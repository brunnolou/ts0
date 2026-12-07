function updatePolicy({ name }, data) {
  const policy = data.get("/policy")
  if (name === "raise") {
    const step = policy.escalated ? 2 : 1
    data.set("/policy/threshold", Math.min(5, policy.threshold + step))
  }
  if (name === "toggle") {
    data.set("/policy/escalated", !policy.escalated)
  }
  if (name === "reset") {
    data.set("/policy", { threshold: 1, escalated: false })
  }
}

export { updatePolicy }
