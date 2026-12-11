function generateMockSummary(
  input: string,
  focus: string
): { summary: string; bullets: string[] } {
  const subject = focus.toLowerCase()

  if (/secur|billing|schema|risk|permission|audit|\brls\b/.test(subject)) {
    return {
      summary:
        "Billing warns at the soft cap and rejects usage above the hard cap. Review concurrent deductions, retries, and database permissions before approval.",
      bullets: [
        "billing.ts computes a new balance from a prior read. Verify that concurrent deductions lock the account row or use an atomic conditional update.",
        "Usage events have no visible idempotency key. Verify that a retried request cannot charge twice.",
        "20261201_credit_limits.sql omits an explicit WITH CHECK clause, so PostgreSQL reuses the UPDATE policy's USING condition. Verify that billing admins can edit cap settings while usage counters stay writable only by the billing service.",
      ],
    }
  }

  if (/test|coverage|checklist|\bqa\b/.test(subject)) {
    return {
      summary:
        "The tests cover cap thresholds, pricing copy, and activation from mobile checkout. The sample CI run still has a running E2E check and a failed bundle budget.",
      bullets: [
        "CheckoutDrawer.test.tsx covers the soft-cap warning and disabled CTA at the hard cap. The drawer snapshot records the new layout.",
        "billing.test.ts checks deductions at the soft cap and verifies that rejected usage records no event. Add coverage for retries and concurrent deductions.",
        "PricingBanner.test.tsx checks the overage notice. e2e/checkout.spec.ts covers activation at a mobile viewport.",
      ],
    }
  }

  if (/product|design|\bux\b|\bui\b|copy|accessib/.test(subject)) {
    return {
      summary:
        "CheckoutDrawer.tsx replaces “Start free trial” with “Activate usage plan” and explains how credit caps affect activation.",
      bullets: [
        "CheckoutDrawer.tsx warns as usage nears the cap and shows an error with a disabled CTA when the hard cap is reached.",
        "PricingBanner.tsx explains usage-based pricing, the advance overage alert, and the pause at the limit.",
        "CreditBadge.tsx displays remaining credits and highlights low balances. The drawer becomes a bottom sheet on mobile.",
      ],
    }
  }

  const bullets: string[] = []
  if (
    /(?:CheckoutDrawer|PricingBanner|CreditBadge)\.tsx|checkout\.css|checkout drawer/i.test(
      input
    )
  ) {
    bullets.push(
      "Checkout moves to usage-plan activation with clearer pricing copy and visible credit-cap states."
    )
  }
  if (
    /billing\.ts|20261201_credit_limits\.sql|account_credit_caps/i.test(input)
  ) {
    bullets.push(
      "Billing deducts credits per action, warns at the soft cap, and blocks usage above the hard cap."
    )
  }
  if (/\.test\.[jt]sx?|\.spec\.[jt]sx?|\.snap\b/i.test(input)) {
    bullets.push(
      "Test and snapshot changes cover the checkout and credit cap rollout."
    )
  }
  if (/package(?:-lock)?\.json|tsconfig\.json|\bdeps\b/i.test(input)) {
    bullets.push("Dependency and TypeScript configuration files are refreshed.")
  }

  return {
    summary:
      bullets[0] ?? "The supplied text does not identify any checkout changes.",
    bullets: bullets.slice(1),
  }
}

export { generateMockSummary }
