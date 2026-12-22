# Move an existing programme

An agent can move a programme from Rewardful, FirstPromoter, PartnerStack or another tool with five signed tools. Their descriptions list every field. Partners keep their links, codes, customers, terms and unpaid balances. The owner makes two decisions: publishing the terms and stopping the old tool.

## 1. Look

Get the export and pick a cutoff, such as the end of a month in UTC. Rewardful sends its export on request, and its API lists the same records. Remove rows repeated across pages. Refund dates are often missing, so take them from the billing tool. Use the billing tool’s own payment and refund IDs as `id`.

Send everything to `rattan.migration.preview`. Fix each row in `issues`. `droppedColumns` lists columns nothing read. `carry` shows whether the move would work, what would arrive, each problem by record and how much storage it takes. Correct the rows and send them again under the same IDs until you reconcile.

- Set `noContact` on a partner who asked to be left alone. They keep earning, and `rattan.partner.invite` refuses to write to them.
- Set `endedAt` on a disabled partner and list their claims in `leave`. `carry.endedButEarning` names ended partners whose customers would still earn. `owedAtSource` names money those claims already earned. Rattan will not pay it, so settle it with the partner before the old tool closes.
- What stays behind is listed in `left` with its reason and is absent from Rattan’s reports. Keep the old export. A payment that earned nothing under a first-payment plan needs no row.
- Add a rival partner’s claim as `pending` when a dispute is open.

## 2. Prove

Give `rattan.migration.reconcile` totals from the old tool or finance, never from the preview. Use UTC months. Open every link and code yourself for `routeChecks`. Continue only when `matched` is true, then call `rattan.migration.apply`.

## 3. Agree the moment

**The owner** publishes the same terms with `rattan.programme.publish` under the same IDs, and stops the old tool at the cutoff. Decide who pays each balance:

| `owner` | What happens |
| --- | --- |
| `incumbent` | The old tool makes this last payment. Rattan reserves it, so it cannot be paid again. |
| `rattan` | The old tool will not pay it. It waits here for `rattan.payout.prepare`. |

Call `rattan.migration.activate` with `carry`. If one commission would change by a cent, nothing goes live and the reply names it. No message is sent and no money moves. Without `carry` only the cutover is recorded.

## 4. Run the next week

- Record each payment after the cutoff with `rattan.source.reconcile`, then `rattan.claim.resolve` and `rattan.commission.reconcile`. Renewals keep their partner and their original end date.
- For a checkout from an old link, call `rattan.tracking.observe` with `linkId` set to the route ID. For an old code, send the `code`. Clicks from before the move count.
- When the old tool has paid, record each `awaitingIncumbent` row with `rattan.payout.record_receipts`. Use `settled`, or `failed` if the money came back. A failed payment is then payable here.
- Invite partners when the owner is ready. They accept once and see their history.

## Go back

Restore the old routing, then call `rattan.migration.rollback`. Moved links and codes stop earning here and payouts stop for the moved partners. `sinceCutover` lists every payment and receipt the old tool missed. An account that went live cannot be moved in a second time.
