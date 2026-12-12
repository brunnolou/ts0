import type { PullRequest } from "../runtime/types.ts"

const mockPr: PullRequest = {
  number: 418,
  repo: "ts0-dev/checkout",
  title: "Checkout flow redesign and usage-based credit cap",
  state: "open",
  author: "example-checkout-author",
  baseBranch: "main",
  headBranch: "checkout/usage-credit-cap",
  createdAt: "2026-12-01T10:12:00Z",
  updatedAt: "2026-12-02T15:40:00Z",
  description: `## Why

The checkout drawer and pricing banner still describe a free trial. With the usage plan, each billable action spends credits against an account cap. Customers need to see their remaining balance and know when the cap will block activation. Billing needs to record the credits charged for each accepted usage event.

## What changed

- Checkout and pricing. Show the remaining credit balance in the drawer and explain usage-based pricing in the banner. The soft-cap warning leaves activation available. The hard-cap alert tells customers to raise the cap and disables activation. On narrow screens the drawer opens at the bottom with a full-width activation button.
- Billing. Calculate the credit charge from the reported units and the account's rate. Update the account balance and record the charge on the usage event in one transaction. Reject charges that would exceed the hard cap before recording an event. Return the remaining balance and a warning once usage reaches the soft cap.
- Database. Add per-account credit limits with defaults of 80 credits for the soft cap and 100 for the hard cap. Row-level policies let account members read their caps and billing admins update them.
- Test coverage. Cover both warning states in the drawer, the pricing banner copy, and billing at the soft cap and above the hard cap. The mobile checkout scenario checks the starting balance, activates the plan, and expects a confirmation.
- Dependencies and configuration. Update focus-trap to 7.6.5, Playwright to 1.58.0, and MSW to 2.8.0. Refresh the lockfile and enable verbatimModuleSyntax.

## Verification

- Typecheck passed in 32s. TypeScript reported zero diagnostics.
- Unit tests passed in 1m 16s. All 84 tests passed, including checkout warnings and billing thresholds.
- SQL migration lint passed in 19s. The migration applied to the CI database.
- E2E checkout is still running after 1m 42s. Mobile Chromium is running the usage plan activation scenario.
- Bundle budget failed in 49s. The checkout entry exceeded its 64 kB gzip budget by 1.2 kB.`,
  labels: [
    {
      name: "checkout",
      color: "1d76db",
    },
    {
      name: "billing",
      color: "a371f7",
    },
    {
      name: "needs review",
      color: "fbca04",
    },
  ],
  reviewers: [
    {
      handle: "example-product-review",
      status: "approved",
    },
    {
      handle: "example-billing-review",
      status: "changes_requested",
    },
    {
      handle: "example-qa-review",
      status: "pending",
    },
  ],
  additions: 190,
  deletions: 60,
  changedFiles: 14,
  commits: [
    {
      sha: "a34a3c95c1daabbcad253c0a3fe4ec99d59cd71b",
      message: "Redesign the usage-plan checkout drawer",
      author: "example-checkout-author",
      date: "2026-12-01T10:04:00Z",
    },
    {
      sha: "3ecd4625595369a82a3c5b10c4772fd0c536d36f",
      message: "Add account caps and charge credits for usage",
      author: "example-checkout-author",
      date: "2026-12-01T13:16:00Z",
    },
    {
      sha: "65d7487dc839bebc2050d03fea2e2f9658ccb70b",
      message: "Cover cap thresholds and mobile activation",
      author: "example-checkout-author",
      date: "2026-12-02T09:23:00Z",
    },
    {
      sha: "731e23235ef8b0f4be99b14dc99a1ef6d7dc0d03",
      message: "Refresh test dependencies and lockfile",
      author: "example-checkout-author",
      date: "2026-12-02T14:37:00Z",
    },
  ],
  checks: [
    {
      name: "Typecheck",
      status: "passed",
      duration: "32s",
      details: "TypeScript completed with no diagnostics.",
    },
    {
      name: "Unit tests",
      status: "passed",
      duration: "1m 16s",
      details:
        "84 tests passed, including checkout warnings and billing thresholds.",
    },
    {
      name: "E2E checkout",
      status: "running",
      duration: "1m 42s",
      details: "Mobile Chromium is running the usage plan activation scenario.",
    },
    {
      name: "SQL migration lint",
      status: "passed",
      duration: "19s",
      details: "The migration applied to the CI database.",
    },
    {
      name: "Bundle budget",
      status: "failed",
      duration: "49s",
      details: "The checkout entry exceeded its 64 kB gzip budget by 1.2 kB.",
    },
  ],
  comments: [
    {
      id: "review-1",
      author: "example-product-review",
      role: "Product design",
      timestamp: "2026-12-02T10:14:00Z",
      body: "The activation label reads well. Can we verify the hard-cap message stays visible above the button on a narrow screen?",
      filePath: "src/components/CheckoutDrawer.tsx",
      line: 20,
    },
    {
      id: "review-2",
      author: "example-billing-review",
      role: "Billing engineering",
      timestamp: "2026-12-02T11:28:00Z",
      body: "Please verify whether the cap read locks the account row and how usage events are deduplicated when a request retries.",
      filePath: "src/server/billing.ts",
      line: 10,
    },
    {
      id: "review-3",
      author: "example-qa-review",
      role: "QA",
      timestamp: "2026-12-02T15:40:00Z",
      body: "The unit tests cover both thresholds. I’m waiting on the mobile activation run before completing the review.",
    },
  ],
  files: [
    {
      path: "src/components/CheckoutDrawer.tsx",
      status: "modified",
      additions: 22,
      deletions: 5,
      category: "ui",
      language: "TypeScript",
      patch: `@@ -1,15 +1,32 @@
 import { Drawer } from "./Drawer"
+import { CreditBadge } from "./CreditBadge"
 import { useCheckout } from "../hooks/useCheckout"
 
 export function CheckoutDrawer() {
-  const { activate, pending } = useCheckout()
+  const { activate, pending, error, creditsRemaining, capState } = useCheckout()
 
   return (
     <Drawer title="Checkout">
-      <p>Try the plan for free.</p>
-      <button disabled={pending} onClick={activate}>
-        Start free trial
-      </button>
+      <section className="checkout-drawer">
+        <header className="checkout-drawer__heading">
+          <h2>Usage plan</h2>
+          <CreditBadge remaining={creditsRemaining} />
+        </header>
+        {capState === "soft" && (
+          <p className="checkout-drawer__warning" role="status">
+            You are nearing your credit cap.
+          </p>
+        )}
+        {capState === "hard" && (
+          <p className="checkout-drawer__warning" role="alert">
+            Credit cap reached. Raise the cap to activate your plan.
+          </p>
+        )}
+        {error && <p role="alert">{error.message}</p>}
+        <button disabled={pending || capState === "hard"} onClick={activate}>
+          Activate usage plan
+        </button>
+      </section>
     </Drawer>
   )
 }`,
    },
    {
      path: "src/components/PricingBanner.tsx",
      status: "modified",
      additions: 3,
      deletions: 2,
      category: "ui",
      language: "TypeScript",
      patch: `@@ -1,8 +1,9 @@
 export function PricingBanner() {
   return (
     <aside aria-label="Plan pricing">
-      <h2>Try it free</h2>
-      <p>Your free trial includes every feature.</p>
+      <h2>Pay for what you use</h2>
+      <p>Each billable action uses credits up to your account cap.</p>
+      <p>We alert you as you approach the cap and pause usage at the limit.</p>
     </aside>
   )
 }`,
    },
    {
      path: "src/components/CreditBadge.tsx",
      status: "added",
      additions: 9,
      deletions: 0,
      category: "ui",
      language: "TypeScript",
      patch: `@@ -0,0 +1,9 @@
+type CreditBadgeProps = { remaining: number }
+
+export function CreditBadge({ remaining }: CreditBadgeProps) {
+  return (
+    <span className="credit-badge" data-low={remaining <= 5}>
+      {remaining} credits left
+    </span>
+  )
+}`,
    },
    {
      path: "src/styles/checkout.css",
      status: "modified",
      additions: 37,
      deletions: 3,
      category: "ui",
      language: "CSS",
      patch: `@@ -1,7 +1,41 @@
 .checkout-drawer {
-  padding: 16px;
+  display: grid;
+  gap: var(--space-4);
+  padding: var(--space-5);
 }
 
-.checkout-drawer button {
-  margin-top: 8px;
+.checkout-drawer__heading {
+  display: flex;
+  align-items: center;
+  justify-content: space-between;
+  gap: var(--space-2);
 }
+
+.checkout-drawer__warning {
+  border: 1px solid var(--color-warning-border);
+  border-radius: var(--radius-md);
+  padding: var(--space-3);
+}
+
+.credit-badge {
+  border-radius: 999px;
+  padding: var(--space-1) var(--space-2);
+  background: var(--color-surface-raised);
+}
+
+.credit-badge[data-low="true"] {
+  background: var(--color-warning-surface);
+}
+
+@media (max-width: 600px) {
+  .drawer:has(.checkout-drawer) {
+    inset: auto 0 0;
+    width: 100%;
+    max-height: 85dvh;
+    overflow: auto;
+  }
+
+  .checkout-drawer button {
+    width: 100%;
+  }
+}`,
    },
    {
      path: "src/server/billing.ts",
      status: "modified",
      additions: 17,
      deletions: 1,
      category: "logic",
      language: "TypeScript",
      patch: `@@ -6,5 +6,21 @@
     throw new BillingError("INVALID_USAGE")
   }
 
-  await db.usageEvents.insert({ accountId, units })
+  return db.transaction(async (tx) => {
+    const cap = await tx.accountCreditCaps.findOrThrow(accountId)
+    const cost = units * cap.creditsPerUnit
+    const nextUsed = cap.creditsUsed + cost
+
+    if (nextUsed > cap.hardCap) {
+      throw new BillingError("CREDIT_CAP_REACHED")
+    }
+
+    await tx.accountCreditCaps.update(accountId, { creditsUsed: nextUsed })
+    await tx.usageEvents.insert({ accountId, units, creditsCharged: cost })
+
+    return {
+      creditsRemaining: cap.hardCap - nextUsed,
+      warning: nextUsed >= cap.softCap ? "CREDIT_CAP_NEAR" : null,
+    }
+  })
 }`,
    },
    {
      path: "supabase/migrations/20261201_credit_limits.sql",
      status: "added",
      additions: 24,
      deletions: 0,
      category: "logic",
      language: "SQL",
      patch: `@@ -0,0 +1,24 @@
+create table public.account_credit_caps (
+  account_id uuid primary key references public.accounts(id) on delete cascade,
+  credits_used integer not null default 0 check (credits_used >= 0),
+  credits_per_unit integer not null default 1 check (credits_per_unit > 0),
+  soft_cap integer not null default 80 check (soft_cap >= 0),
+  hard_cap integer not null default 100 check (hard_cap >= soft_cap)
+);
+
+alter table public.account_credit_caps enable row level security;
+
+create policy "account members can view their caps"
+  on public.account_credit_caps for select to authenticated
+  using (exists (
+    select 1 from public.account_members m
+    where m.account_id = account_credit_caps.account_id and m.user_id = auth.uid()
+  ));
+
+create policy "billing admins can edit caps"
+  on public.account_credit_caps for update to authenticated
+  using (exists (
+    select 1 from public.account_members m
+    where m.account_id = account_credit_caps.account_id
+      and m.user_id = auth.uid() and m.role = 'billing_admin'
+  ));`,
    },
    {
      path: "src/components/__tests__/CheckoutDrawer.test.tsx",
      status: "modified",
      additions: 11,
      deletions: 3,
      category: "tests",
      language: "TypeScript",
      patch: `@@ -2,8 +2,16 @@
 import { CheckoutDrawer } from "../CheckoutDrawer"
 import { mockCheckout } from "./checkout-fixture"
 
-it("starts a free trial", () => {
-  mockCheckout({ pending: false })
+it("warns at the soft cap and still allows activation", () => {
+  mockCheckout({ pending: false, creditsRemaining: 5, capState: "soft" })
   render(<CheckoutDrawer />)
-  expect(screen.getByRole("button", { name: "Start free trial" })).toBeEnabled()
+  expect(screen.getByRole("status")).toHaveTextContent("nearing your credit cap")
+  expect(screen.getByRole("button", { name: "Activate usage plan" })).toBeEnabled()
 })
+
+it("shows a hard-cap error and disables activation", () => {
+  mockCheckout({ pending: false, creditsRemaining: 0, capState: "hard" })
+  render(<CheckoutDrawer />)
+  expect(screen.getByRole("alert")).toHaveTextContent("Credit cap reached")
+  expect(screen.getByRole("button", { name: "Activate usage plan" })).toBeDisabled()
+})`,
    },
    {
      path: "src/server/__tests__/billing.test.ts",
      status: "modified",
      additions: 15,
      deletions: 4,
      category: "tests",
      language: "TypeScript",
      patch: `@@ -1,8 +1,19 @@
 import { recordUsage } from "../billing"
 import { createAccount, usageEvents } from "./fixture"
 
-it("records usage", async () => {
-  const account = await createAccount()
-  await recordUsage(account.id, 2)
-  expect(await usageEvents(account.id)).toHaveLength(1)
+it("deducts credits and returns a warning at the soft cap", async () => {
+  const account = await createAccount({ creditsUsed: 76, creditsPerUnit: 2 })
+  await expect(recordUsage(account.id, 2)).resolves.toEqual({
+    creditsRemaining: 20,
+    warning: "CREDIT_CAP_NEAR",
+  })
+  expect(await usageEvents(account.id)).toMatchObject([{ creditsCharged: 4 }])
 })
+
+it("rejects usage above the hard cap without recording an event", async () => {
+  const account = await createAccount({ creditsUsed: 99 })
+  await expect(recordUsage(account.id, 2)).rejects.toMatchObject({
+    code: "CREDIT_CAP_REACHED",
+  })
+  expect(await usageEvents(account.id)).toHaveLength(0)
+})`,
    },
    {
      path: "src/components/__tests__/PricingBanner.test.tsx",
      status: "modified",
      additions: 3,
      deletions: 2,
      category: "tests",
      language: "TypeScript",
      patch: `@@ -1,7 +1,8 @@
 import { render, screen } from "@testing-library/react"
 import { PricingBanner } from "../PricingBanner"
 
-it("mentions the free trial", () => {
+it("explains the usage cap and when customers are notified", () => {
   render(<PricingBanner />)
-  expect(screen.getByRole("heading")).toHaveTextContent("Try it free")
+  expect(screen.getByRole("heading")).toHaveTextContent("Pay for what you use")
+  expect(screen.getByText(/we alert you/i)).toHaveTextContent("pause usage")
 })`,
    },
    {
      path: "e2e/checkout.spec.ts",
      status: "modified",
      additions: 6,
      deletions: 3,
      category: "tests",
      language: "TypeScript",
      patch: `@@ -1,7 +1,10 @@
 import { test, expect } from "./fixtures"
 
-test("starts a trial from checkout", async ({ page }) => {
+test.use({ viewport: { width: 390, height: 844 } })
+
+test("activates a usage plan from the mobile checkout", async ({ page }) => {
   await page.goto("/checkout")
-  await page.getByRole("button", { name: "Start free trial" }).click()
-  await expect(page.getByText("Trial started")).toBeVisible()
+  await expect(page.getByText("20 credits left")).toBeVisible()
+  await page.getByRole("button", { name: "Activate usage plan" }).click()
+  await expect(page.getByText("Usage plan active")).toBeVisible()
 })`,
    },
    {
      path: "src/components/__tests__/__snapshots__/CheckoutDrawer.snap",
      status: "modified",
      additions: 7,
      deletions: 2,
      category: "tests",
      language: "JavaScript",
      patch: `@@ -2,7 +2,12 @@
 
 exports[\`CheckoutDrawer renders the drawer 1\`] = \`
   <div role="dialog" aria-label="Checkout">
-    <p>Try the plan for free.</p>
-    <button>Start free trial</button>
+    <section class="checkout-drawer">
+      <header class="checkout-drawer__heading">
+        <h2>Usage plan</h2>
+        <span class="credit-badge" data-low="false">20 credits left</span>
+      </header>
+      <button>Activate usage plan</button>
+    </section>
   </div>
 \`;`,
    },
    {
      path: "package-lock.json",
      status: "modified",
      additions: 31,
      deletions: 31,
      category: "noise",
      language: "JSON",
      patch: `@@ -8,51 +8,51 @@
       "name": "checkout",
       "version": "0.9.0",
       "dependencies": {
-        "focus-trap": "^7.6.4",
+        "focus-trap": "^7.6.5",
         "react": "^19.2.0"
       },
       "devDependencies": {
-        "@playwright/test": "~1.57.0",
-        "msw": "~2.7.0",
+        "@playwright/test": "~1.58.0",
+        "msw": "~2.8.0",
         "typescript": "~5.9.3"
       }
     },
     "node_modules/@inquirer/confirm": {
-      "version": "5.1.6",
-      "resolved": "https://registry.npmjs.org/@inquirer/confirm/-/confirm-5.1.6.tgz",
+      "version": "5.1.9",
+      "resolved": "https://registry.npmjs.org/@inquirer/confirm/-/confirm-5.1.9.tgz",
       "dev": true,
       "license": "MIT",
       "dependencies": {
-        "@inquirer/core": "^10.1.7",
-        "@inquirer/type": "^3.0.4"
+        "@inquirer/core": "^10.1.10",
+        "@inquirer/type": "^3.0.5"
       }
     },
     "node_modules/@inquirer/core": {
-      "version": "10.1.7",
-      "resolved": "https://registry.npmjs.org/@inquirer/core/-/core-10.1.7.tgz",
+      "version": "10.1.10",
+      "resolved": "https://registry.npmjs.org/@inquirer/core/-/core-10.1.10.tgz",
       "dev": true,
       "license": "MIT",
       "dependencies": {
-        "@inquirer/figures": "^1.0.10",
-        "@inquirer/type": "^3.0.4",
+        "@inquirer/figures": "^1.0.11",
+        "@inquirer/type": "^3.0.5",
         "ansi-escapes": "^4.3.2"
       }
     },
     "node_modules/@inquirer/figures": {
-      "version": "1.0.10",
-      "resolved": "https://registry.npmjs.org/@inquirer/figures/-/figures-1.0.10.tgz",
+      "version": "1.0.11",
+      "resolved": "https://registry.npmjs.org/@inquirer/figures/-/figures-1.0.11.tgz",
       "dev": true,
       "license": "MIT"
     },
     "node_modules/@inquirer/type": {
-      "version": "3.0.4",
-      "resolved": "https://registry.npmjs.org/@inquirer/type/-/type-3.0.4.tgz",
+      "version": "3.0.5",
+      "resolved": "https://registry.npmjs.org/@inquirer/type/-/type-3.0.5.tgz",
       "dev": true,
       "license": "MIT"
     },
     "node_modules/@mswjs/interceptors": {
-      "version": "0.37.5",
-      "resolved": "https://registry.npmjs.org/@mswjs/interceptors/-/interceptors-0.37.5.tgz",
+      "version": "0.38.0",
+      "resolved": "https://registry.npmjs.org/@mswjs/interceptors/-/interceptors-0.38.0.tgz",
       "dev": true,
       "license": "MIT",
       "dependencies": {
@@ -62,12 +62,12 @@
       }
     },
     "node_modules/@playwright/test": {
-      "version": "1.57.0",
-      "resolved": "https://registry.npmjs.org/@playwright/test/-/test-1.57.0.tgz",
+      "version": "1.58.0",
+      "resolved": "https://registry.npmjs.org/@playwright/test/-/test-1.58.0.tgz",
       "dev": true,
       "license": "Apache-2.0",
       "dependencies": {
-        "playwright": "1.57.0"
+        "playwright": "1.58.0"
       },
       "bin": {
         "playwright": "cli.js"
@@ -77,21 +77,21 @@
       }
     },
     "node_modules/focus-trap": {
-      "version": "7.6.4",
-      "resolved": "https://registry.npmjs.org/focus-trap/-/focus-trap-7.6.4.tgz",
+      "version": "7.6.5",
+      "resolved": "https://registry.npmjs.org/focus-trap/-/focus-trap-7.6.5.tgz",
       "license": "MIT",
       "dependencies": {
         "tabbable": "^6.2.0"
       }
     },
     "node_modules/msw": {
-      "version": "2.7.0",
-      "resolved": "https://registry.npmjs.org/msw/-/msw-2.7.0.tgz",
+      "version": "2.8.0",
+      "resolved": "https://registry.npmjs.org/msw/-/msw-2.8.0.tgz",
       "dev": true,
       "license": "MIT",
       "dependencies": {
-        "@inquirer/confirm": "^5.1.6",
-        "@mswjs/interceptors": "^0.37.5",
+        "@inquirer/confirm": "^5.1.9",
+        "@mswjs/interceptors": "^0.38.0",
         "headers-polyfill": "^4.0.3",
         "outvariant": "^1.4.3"
       },
@@ -103,12 +103,12 @@
       }
     },
     "node_modules/playwright": {
-      "version": "1.57.0",
-      "resolved": "https://registry.npmjs.org/playwright/-/playwright-1.57.0.tgz",
+      "version": "1.58.0",
+      "resolved": "https://registry.npmjs.org/playwright/-/playwright-1.58.0.tgz",
       "dev": true,
       "license": "Apache-2.0",
       "dependencies": {
-        "playwright-core": "1.57.0"
+        "playwright-core": "1.58.0"
       },
       "bin": {
         "playwright": "cli.js"
@@ -118,8 +118,8 @@
       }
     },
     "node_modules/playwright-core": {
-      "version": "1.57.0",
-      "resolved": "https://registry.npmjs.org/playwright-core/-/playwright-core-1.57.0.tgz",
+      "version": "1.58.0",
+      "resolved": "https://registry.npmjs.org/playwright-core/-/playwright-core-1.58.0.tgz",
       "dev": true,
       "license": "Apache-2.0",
       "bin": {`,
    },
    {
      path: "package.json",
      status: "modified",
      additions: 3,
      deletions: 3,
      category: "noise",
      language: "JSON",
      patch: `@@ -2,12 +2,12 @@
   "name": "checkout",
   "version": "0.9.0",
   "dependencies": {
-    "focus-trap": "^7.6.4",
+    "focus-trap": "^7.6.5",
     "react": "^19.2.0"
   },
   "devDependencies": {
-    "@playwright/test": "~1.57.0",
-    "msw": "~2.7.0",
+    "@playwright/test": "~1.58.0",
+    "msw": "~2.8.0",
     "typescript": "~5.9.3"
   }
 }`,
    },
    {
      path: "tsconfig.json",
      status: "modified",
      additions: 2,
      deletions: 1,
      category: "noise",
      language: "JSON",
      patch: `@@ -4,6 +4,7 @@
     "module": "ESNext",
     "moduleResolution": "bundler",
     "jsx": "react-jsx",
-    "strict": true
+    "strict": true,
+    "verbatimModuleSyntax": true
   }
 }`,
    },
  ],
}

export { mockPr }
