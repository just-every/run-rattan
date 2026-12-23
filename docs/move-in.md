# Move an existing programme

An agent can move a programme from Rewardful, FirstPromoter, PartnerStack or another tool with five signed tools. Their descriptions list every field. Partners keep their links, codes, customers, terms and unpaid balances. The owner makes two decisions: publishing the terms and stopping the old tool. This was tested with one invented Rewardful programme, so rehearse with your own export first. `rattan.migration.preview` changes nothing live.

## 1. Look

Get the export and pick a cutoff, such as the end of a month in UTC. Rewardful sends its export on request, and its API lists the same records. Remove rows repeated across pages. Refund dates are often missing, so take them from the billing tool. Use the billing tool’s own payment and refund IDs as `id`.

Send everything to `rattan.migration.preview`. Fix each row in `issues`. `droppedColumns` lists columns nothing read. `carry` shows whether the move would work, what would arrive and each problem by record. `carry` appears once `issues` is empty. Correct the rows and send them again under the same IDs until you reconcile.

The export must fit in one call of 1 MB. CSV strings take less room than lists of objects. The programme itself can go on growing after the move.

- Set `noContact` and `email` on a partner who asked to be left alone. They keep earning, and `rattan.partner.invite` refuses that person under any ID.
- Set `endedAt` on a disabled partner and list their claims in `leave`. Set their links and codes to `retain`. `carry.endedButEarning` names ended partners whose customers would still earn. `owedAtSource` names money those claims already earned. Rattan will not pay it, so settle it with the partner before the old tool closes.
- What stays behind is listed in `left` with its reason and is absent from Rattan’s reports. Keep the old export. A payment that earned nothing under a first-payment plan needs no row.
- Add a rival partner’s claim as `pending` when a dispute is open. Date it when the buyer used that partner’s link or code. A date after the first payment earns no credit.

## 2. Prove

Give `rattan.migration.reconcile` totals from the old tool or finance, never from the preview. Use UTC months. Open every link and code yourself for `routeChecks`. Continue only when `matched` is true, then call `rattan.migration.apply`.

## 3. Agree the moment

**The owner** publishes the same terms with `rattan.programme.publish` under the same IDs, and stops the old tool at the cutoff. Publishing also asks for five answers no export holds: `eligibleCustomers`, `qualification`, `payoutSchedule`, `adjustmentRule` and `promotion`. Leave out the source ID and `evidence`.

**The company’s website** has to take over from the old tool’s script at the same moment. Rattan does not watch clicks there. An old link still opens the page, but once the old script stops nothing remembers who sent the visitor and the sale earns nothing. Have the site keep the partner’s name from the link and the time of the click, and pass both on to checkout, for example in Stripe’s `client_reference_id`. If the site can still read the old script’s cookie, pass that on too until the referral window ends, so earlier clicks count. Then follow one old link to the checkout and look at what arrives.

Decide who pays each balance:

| `owner` | What happens |
| --- | --- |
| `incumbent` | The old tool makes this last payment. Rattan reserves it, so it cannot be paid again. |
| `rattan` | The old tool will not pay it, for example because it is under the payout minimum. It waits here for `rattan.payout.prepare`. |

Call `rattan.migration.activate` with `carry` and the same `leave` list. If one commission would change by a cent, nothing goes live and the reply names it. No message is sent and no money moves. Without `carry` only the cutover is recorded.

## 4. Run the next week

- A row in `left` with `payment` true stays out if a billing feed sends it again. The old tool already dealt with it.
- Record each payment after the cutoff with `rattan.source.reconcile`, then `rattan.claim.resolve` and `rattan.commission.reconcile`. Renewals keep their partner and their original end date.
- For a checkout from an old link, call `rattan.tracking.observe` with `linkId` set to the route ID. For an old code, send the `code`. Clicks from before the move count.
- When the old tool has paid, record each `awaitingIncumbent` row with `rattan.payout.record_receipts` and its exact `evidence`. Use `settled`, or `failed` if the money came back. A failed payment is then payable here.
- Invite partners when the owner is ready. They accept once and see their history.

## Go back

Record and resolve the latest payments, restore the old routing, then call `rattan.migration.rollback`. If you resolve a payment later, repeat the same call for a fresh list. Moved links and codes stop earning here and payouts stop for the moved partners. The old tool then pays everything still owed. Enter what `sinceCutover` lists there:

- `payments`: each payment, refund and dispute it missed, with the partner credited here. That includes one dated before the cutoff that arrived late. `partnerId` is null where no credit was given. An export taken after the cutoff can already hold some of them, so check by payment ID before entering one.
- `receipts`: money paid to its partners from here, so it is not paid again. `covers` names each payment and refund on that statement with its commission. Mark those as paid there. If `cents` is less than their sum, the rest is still owed. When a bank returned the old tool's own transfer and it was paid again from here, the old tool may already show those commissions as paid.

An account that went live cannot be moved in a second time.
