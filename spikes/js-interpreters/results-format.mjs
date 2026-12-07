function formatComparisonResults(input) {
  const metrics = []
  const probes = []
  for (const metric of input.metrics) {
    if (metric.id.startsWith("transpile-")) {
      const [sucrase] = metric.values
      probes.push({
        id: metric.id,
        label: metric.label,
        ts0: "Direct input. No separate transpile step.",
        alternative: `Sucrase: ${sucrase.value} ms median, ${sucrase.p95} ms p95, n=${sucrase.samples}. ${metric.method}`,
      })
      continue
    }

    if (metric.id === "bundle-gzip") {
      const combined = ({ label }) => label.endsWith(" + Sucrase")
      metrics.push(
        {
          ...metric,
          id: "bundle-typescript-gzip",
          label: "Browser bundle with TypeScript support, gzip",
          method: `${metric.method} Sval and JS-Interpreter include Sucrase for TypeScript input.`,
          values: metric.values
            .filter((entry) => entry.subject === "ts0" || combined(entry))
            .map((entry) => ({
              ...entry,
              label: entry.label.replace(/ \+ Sucrase$/, ""),
            })),
        },
        { ...metric, values: metric.values.filter((entry) => !combined(entry)) }
      )
      continue
    }

    metrics.push(
      metric.id === "call-throughput"
        ? { ...metric, unit: "per-second" }
        : metric
    )
  }
  return { ...input, metrics, probes: [...input.probes, ...probes] }
}

export { formatComparisonResults }
