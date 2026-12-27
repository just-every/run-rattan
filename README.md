# Rattan

Show every partner how they earned it. Trace competing referrals through a collection, refunds, commission and external settlement evidence. One installation belongs to one company. Rattan has no transfer button or payment credentials.

```sh
curl -fsSL https://runeditrun.com/install.sh | sh -s -- dev just-every/run-rattan
```

## Check material kits offline

With a checkout and Node 22.20.0, [compare two local kits](MATERIALS.md), replace a brochure in just one and spot missing or expired items. The exercise runs without starting the app.

## Open a statement

Use Node 22.20 and the pinned pnpm. In the project directory run `pnpm install --frozen-lockfile`, then `pnpm exec rer dev`. Open the private `RER_OPEN` link in the terminal. Keep that link out of messages and logs. When finished, run `pnpm exec rer dev --stop`.

Choose **Shadow close** to compare two historical claims under an introduction-first agreement. Use the accepted terms, a customer reference, the introducing agency and its evidence, the competing affiliate and checkout code. Enter the collected amount after discounts and without tax, then the refunded portion. Use references in place of private contact information.

For example, under a 20% agreement a $100 eligible sale earns $20. Refunding $25 reduces earnings by $5. The agency statement shows $15 outstanding, the affiliate earns zero, and the balance stays separate from live obligations. Expand the sale to inspect the evidence. An identical close leaves the same result. A conflicting source reference needs reconciliation.

The comparison covers a first sale, a single partial refund and agreed terms common to both tracks. Before recording a later refund, [check which refund the shadow close already deducted](docs/programme.md#check-a-later-refund). Use the programme tools for other terms. A staged batch or an exported file never proves settlement.

## Work through the agent

Read [agent-surface.json](agent-surface.json) offline to find a tool’s primary scope, conditional sponsor roles, classes and clauses. [Follow a referral to its outcome](docs/agent-surface.md) with the signed list, or reproduce the synthetic journey on the built Worker. Discovery grants no access.

The agent uses the signed `/mcp` interface under an active sponsor. People manage company policy and Pause at `/agents`. Business currently signs only for the owner. Use the primary scope for permitted work. [Company delegation](docs/programme.md#company-delegation) would require separate signed sponsors, a signed roster and an explicit pair per operation. For CRM work, read `rattan.claim.read_crm` afresh after every write or uncertain result. Owners can inspect the installed tool scopes and policy classes at `/docs/agents`. Use `rattan.workspace.revision` to check freshness. Tool arguments go in `data`. For writes, send the revision and a unique `idempotency_key` alongside it. Reuse that key only for the same operation. After a conflict, read the affected records again.

To [find partner disputes](docs/programme.md#find-partner-disputes-after-a-restart) without sale IDs, call `rattan.claim.disputes` with empty `data` and its own company grant. Use the returned `disputeRef` with separately authorised `rattan.claim.explain`. Check the decision history before acting again.

On a new installation, follow the [first referral](docs/programme.md#first-referral-on-a-new-installation) from agreed terms to a reward in the report.

Before agreeing terms, [save a private programme draft](docs/programme.md#draft-the-first-terms). An owner can open **Programme drafts** from Statements to review assumptions and missing terms.

Use original source IDs and UTC dates. Tool amounts are integer USD cents, and a rate of 2000 basis points means 20%. Use the [first invitation steps](docs/programme.md#prepare-the-first-invitation) to publish terms, prepare an offer and check the recipient's native assent through the existing Business pairing. The guide also covers the first recorded referral and migration. Never put credentials or provider identity files in arguments. A recipient can read their named offer before accepting. Partner records require an authenticated membership.

## Operate and recover

For a managed installation use `pnpm exec rer install`, `pnpm exec rer setup` and the [operating guide](OPERATIONS.md). Mail starts off. Preview the local plan with `MAIL_PROVIDER=none pnpm exec rer deploy --dry-run --json`. It reports `providerChecked: false` and leaves hosted verification to an authorised deployment. For source checks run `pnpm exec rer check --profile first-party`. The hosted Verify and Journeys workflows exercise the built Worker, native sign-in and the corrected balance.

Pause writes before recovery. Retain the original installation, release, private configuration and external finance records. Run `pnpm exec rer export`, store the archive privately, then use `pnpm exec rer import` against empty resources at the matching release. Compare the latest revision, claims, adjustments, open batches, external references and balances. Check current access and revocations before resuming. Keep one system responsible for each obligation. A restore never cancels a payment.

[Product contract](CONTRACT.md) · [Shared duties](BASELINE.md) · [MIT license](LICENSE)
