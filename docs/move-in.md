# Move an existing programme

An agent can move a programme from Rewardful, FirstPromoter, PartnerStack or another tool with five signed tools. Their descriptions list every field. Partners keep their customers, terms, codes, unpaid balances and the links on your own domain. A link on the old tool’s domain stays behind. The owner decides two things, the terms and when the old tool stops, and may be asked for more than two yeses. `rattan.migration.preview` changes nothing live.

Where the company's rule asks the owner before anything about money is recorded, each such call waits for a yes of its own. Calls that do not build on each other can wait together, because [other entries leave a request alone](programme.md#bring-a-request-to-the-owner). A move then takes one yes for each rate, one for `rattan.migration.apply` and one for `rattan.migration.activate`. Afterwards each batch of sales takes up to four: `rattan.source.reconcile`, `rattan.tracking.inspect`, `rattan.claim.resolve` and `rattan.commission.reconcile`. Each partner on a payment list takes one for `rattan.payout.prepare` and one for its receipt. With an owner who looks once a day, each step that needs the one before it takes an evening of its own, so count them together before you agree on the cutoff. Only the owner can change the rule, in the Business. Say what they would no longer see before each record, and that Rattan itself moves no money.

No way in has been tried with a real export yet, so compare first. Step 2 does that, before anything goes live.

| Way in | Tried with |
| --- | --- |
| Rewardful | Invented programmes, through a whole move and the next week |
| PartnerStack | An invented programme, through a whole move |
| FirstPromoter | Invented rows only, not a whole move |
| Another tool | Nothing. Map its columns to the fields the tools list |
| Shadow close of one sale and refund, at `/app/import` | Invented rows only |

## 1. Look

Get the export and pick a cutoff, such as the end of a month in UTC. Rewardful sends its export on request, and its API lists the same records. Remove rows repeated across pages. Refund dates are often missing, so take them from the billing tool. Use the billing tool’s own payment and refund IDs as `id`.

Send everything to `rattan.migration.preview`. Fix each row in `issues`. `droppedColumns` lists columns nothing read. `carry` shows whether the move would work, what would arrive and each problem by record. `carry` appears once `issues` is empty. Correct the rows and send them again under the same IDs until you reconcile.

The export must fit in one call. A call can carry 8 MB, or 1.8 MB with the owner’s request when your policy asks the owner first. CSV strings take less room than lists of objects. The programme itself can go on growing after the move.

- Set `noContact` and `email` on a partner who asked to be left alone. They keep earning, and `rattan.partner.invite` refuses that person under any ID.
- Set `endedAt` on a disabled partner and list their claims in `leave`. Set their links and codes to `retain`. `carry.endedButEarning` names ended partners whose customers would still earn. `owedAtSource` names money those claims already earned. Rattan never adds it to a payout of its own accord. Name `incumbent` as the owner of that balance. If the old tool does not pay it, the owner pays it by hand after the switch, and you [record that payment](programme.md#record-money-that-already-left) here. If the partner's customers come along and your agreement ends its earnings with the membership, add [`laterPayments`](programme.md#terms-membership-and-referrals) after the move.
- List a partner’s move from one level to another in `levels`. Past payments keep the rate they earned, and later ones earn the present level, also on customers the partner already had. After the move record a new change with `rattan.partner.set_membership`.
- Enter a link on the old tool’s own domain as `vendor-link`, retained as `vendor-hosted`. It stops when that account closes. Use `carry.needsNewLink` to plan [replacement links](#4-run-the-next-week). An agency under introduction terms reports customers with `rattan.claim.record` instead.
- Look for a refund after the partner was paid. If the old tool sent the next payment smaller, that payment also needs a settlement row for the refund’s own entry, with the same negative cents, status `settled` and the time of that later payment. Include it exactly once and in full. Without it Rattan takes the refund off a second time. The rows of one payment add up to the money the partner received.
- One person can hold two accounts in the old tool. Rattan cannot join two partners later, so ask before the move. To bring them as one, give the claims, entries, links and codes of both accounts the same `partnerId` and one partner row, and add the two balances together in your totals. Both links go on earning. If the old tool still pays each account, record both transfers on the one `awaitingIncumbent` row.
- What stays behind is listed in `left` with its reason and is absent from Rattan’s reports. Keep the old export. A payment that earned nothing under a first-payment plan needs no row.
- Add a rival partner’s claim as `pending` when a dispute is open. Date it when the buyer used that partner’s link or code. A date after the first payment earns no credit.

## 2. Prove

Give `rattan.migration.reconcile` totals from the old tool or finance, never from the preview. Use UTC months. Open every link and code yourself for `routeChecks`. Continue only when `matched` is true, then call `rattan.migration.apply`.

## 3. Agree the moment

**The owner** publishes the same terms with `rattan.programme.publish` under the same IDs, and stops the old tool at the cutoff. Publishing also asks for five answers no export holds: `eligibleCustomers`, `qualification`, `payoutSchedule`, `adjustmentRule` and `promotion`. Leave out the source ID and `evidence`.

**The company’s website** has to take over from the old tool’s script at the same moment. Rattan does not watch clicks there. An old link still opens the page, but once the old script stops nothing remembers who sent the visitor and the sale earns nothing. Have the site keep the partner’s name from the link and the time of the click, and pass both on to checkout, for example in Stripe’s `client_reference_id`. If the site can still read the old script’s cookie, pass that on too until the referral window ends, so earlier clicks count. Then follow one old link to the checkout and look at what arrives. Keep a copy of the old script and its key as long as you might go back.

Decide who pays each balance:

| `owner` | What happens |
| --- | --- |
| `incumbent` | The old tool makes this last payment, however small. Rattan reserves it, so it cannot be paid again. |
| `rattan` | The old tool will not pay it, for example because it is under the payout minimum. It waits here for `rattan.payout.prepare`. |

Call `rattan.migration.activate` with `carry` and the same `leave` list. If one commission would change by a cent, nothing goes live and the reply names it. No message is sent and no money moves. Without `carry` only the cutover is recorded.

## 4. Run the next week

At cutover, check `live.needsNewLink` in the activation reply. These active partners had a vendor link and no company link that transferred. For an earlier move without that list, compare the original routes with the active memberships. Issue each missing affiliate link immediately, before the first checkout, even if the partner also has a code. Record a permitted destination with `rattan.tracking.observe`, then use `rattan.tracking.issue` and keep its `href`. Respect every `noContact` stop even when issuing a replacement. Do not invite or write to that person.

A replacement earns only from its actual issue time. If a buyer comes through the old address, use `linkSource: "checkout"` only when the checkout verifies the referral and the link was already issued. For a consented click keep its actual time. Never backdate a link, substitute a later click or treat a redirect as evidence. With no eligible link, verified code or qualifying introduction, leave the sale unattributed and keep the reason from `rattan.tracking.inspect`.

- A row in `left` with `payment` true stays out if a billing feed sends it again. The old tool already dealt with it.
- Record each payment after the cutoff with `rattan.source.reconcile`. For a checkout, record its evidence with `rattan.tracking.observe` and run `rattan.tracking.inspect` before `rattan.claim.resolve` and `rattan.commission.reconcile`. Renewals keep their partner and their original end date. [Check both products](programme.md#check-earlier-credit-across-two-products) when terms change.
- An invoice typed by hand, for example after a card failed, carries no link or code. Look at each new customer who paid that way, ask how they found you, and record what you learn with `rattan.tracking.observe` before the partner has to ask.
- Before each payment, compare the names and addresses of new customers with those of the partners. Rattan refuses a partner’s own purchase only when you tell it, so check the evidence when two look alike. Respect mail stops.
- When an open lead from the move pays, send its payments with the `customer` its claim already has, not the new billing ID. Its introduction then earns. Recording the introduction again would show the partner one customer twice.
- For a checkout from a transferred company link, call `rattan.tracking.observe` with `linkId` set to the route ID. For an old code, send the `code`. A consented click before the move can count inside its window.
- When the old tool has paid, record each `awaitingIncumbent` row with `rattan.payout.record_receipts` and its exact `evidence`. If you no longer have that reply, the receipts with status `submitted` in `rattan.report.run` name both. Each payment is a call of its own. Use `settled`, or `failed` if the money came back. If it came back after you recorded `settled`, add `returned`. A failed payment is then payable here.
- Invite partners when the owner is ready. They accept once and see their history. The owner gives sign-in access on the Partners page, for one offer or for up to 25 waiting offers with one press. A link that is not used within seven days has to be made again.
- Tell partners what looks different. Their page shows dates and amounts, and no names of customers. With `rattan.portal.publish_material` it can also show the payment ID and what the customer paid. Rattan keeps no bank details or invoices of partners, so the company goes on keeping them where it does now.
- Partners arrive without contacts, and `rattan.claim.record` needs the person who introduced the customer to be one. Add them with `rattan.partner.set_membership` and only `id`, `contacts` and `evidence`, or let them accept an invitation first.

## Go back

**Returning a programme is final.** To undo a software update instead, follow [Update Rattan](updating.md#go-back). Confirm who can enter the missing transactions in the old tool. Freeze outgoing payments and mail on both sides. Record payments made by hand with `rattan.payout.prepare` and `paid` before the return. Resolve sales, post commissions and reconcile known receipts. Restore the old routing and call `rattan.migration.rollback` with the move’s `migrationId`, the exact UTC instant the old tool resumed as `rollbackCutoff`, and `rollbackEvidence` and `fundingEvidence` for that switch and who pays. Keep these four values. A refusal for an unknown ID lists the recorded moves.

If [the owner’s request](programme.md#bring-a-request-to-the-owner) is pending, the return has yet to run. Check the cutoff, each partner’s current balance, negative adjustments, amounts left behind, transfers in flight and who must stay inactive or receive no mail. The owner should also check who joined here and stays here. Resolve discrepancies before approval. Collect the decision with the original request key and verify execution before relying on the lists. A cutover recorded without `carry` shows the original funding split instead and has no live lists.

**Already returned on v0.1.35?** Repeat `rattan.migration.rollback` on v0.1.36 with exactly the same four data values, the current `revision` and a new `idempotency_key`. This closes links and codes issued here since the move at the original cutoff and recovers the current `sinceCutover` lists. Do the same after a late decision, refund or receipt. Reusing the old key retrieves a historical answer. Do not switch routing again or enter a payment twice.

For a carried move, every link and code of the moved partners stops earning here, also one issued since the move, and payouts stop for them. The old tool takes responsibility for unpaid balances after reconciliation. An offer still open closes, so nobody can accept the moved terms with it any more, and a moved partner gets no new offer or link here. `restore` names the partner of each old link and code to put back. Every list carries `partnerName` beside the ID.

Enter missed sales and refunds only for the time before `rollbackCutoff`. From that instant the old tool records its own sales. Reconcile transfers even when confirmation comes later. Before enabling any mail or payment there, use these three lists in `sinceCutover`.

- Turn off mail to everyone in `noContact`. They asked to be left alone, so tell them nothing about the return either.
- Keep everyone in `ended` inactive. With `leftBefore` true the partner had already left at the move, and the old tool must not bring it back. The others left here, and their account there is still open. `laterPayments` says what their customers' payments earn from `endedAt` on: at `none` nothing, so close the account or make sure it credits none of them, and at `earn` they go on as the terms say. It is null when no customer of theirs came here.
- Hold what `onTheWay` lists. Those transfers have left and nobody has recorded what became of them, the old tool's own last payments among them. Their sums still count in `owed`, so paying them there as well would pay them twice. Match the original `batchId`, amount and `evidence` to finance. Keep an unknown outcome reserved. Record each verified result with `rattan.payout.record_receipts`, then repeat the rollback call for a fresh list. A settlement reduces what is owed. Only a confirmed failure or return can release that transfer for replacement. Compare settled `receipts.covers`, `paidByHand` and the old tool’s own transfers before allowing one payer to pay the remaining balance once.

Then enter what the rest of `sinceCutover` lists:

- `payments`: each payment, refund and dispute it missed, with the partner credited here, also for another product a moved partner sold here. The customer of an open deal can stand under the name of the deal, so look up its billing ID by the payment ID. That includes one dated before the cutoff that arrived late. `partnerId` is null where no credit was given. `commissionCents` is what it earned here. A null amount means no credit or an amount still to check. At 0 it earned nothing, for example after the customer’s last month, so make sure the old tool pays nothing for it. An export taken after the cutoff can already hold some of them, so check by payment ID before entering one.
- `corrected`: payments it already had whose partner or commission came out differently here, each with both. Compare `previousPartnerId` and `previousCommissionCents` with `partnerId` and `commissionCents`. Update the existing record once. A customer that turned out to be the partner’s own purchase has `partnerId` null. Change the credit of that customer there too, or its next payments earn for the wrong partner again.
- `receipts`: money paid to its partners from here, so it is not paid again. A row with status `returned` cancels the payment on the same `batchId`, because the bank sent it back. `covers` on a `settled` row names each payment and refund that money was for, with the part of its commission it paid. The parts add up to `cents`. Mark those as paid there, also one from before the cutoff that the old tool still holds as open. If the bank returned the old tool’s own transfer and you paid it again from here, the old tool may already show them as paid.
- `levels`: changes of level recorded here, with the programme name of the level before and after. One can be dated before the move if you heard of it later.
- `newTerms`: partners who accepted another version of their terms here, or terms for another product, with the share or the fixed sum before and after. Match `termsId` to the product. A null `previousTermsId` can mean a second product. Use the new share only for customers referred on or after the date in `from`. If the old tool pays one share for all customers of a partner, agree with the owner how the two groups are kept apart.
- `newLinks`: links and codes the moved partners got here. The old tool does not know them, and from the return on they earn nobody anything. On v0.1.36 `address` still redirects to `url`. After a software downgrade to v0.1.35 it may give 404. Put each `code` back under its partner there, and have each partner share a link of the old tool again. Leave out whoever is in `noContact`.
- `owed`: what the old tool should show as unpaid for each partner once the rest is entered. Compare it before the old tool makes a payment list. `owedCents` leaves out payments whose `commissionCents` is null. `leftThereCents` is the balance that never moved here and is still unpaid, for example of a partner who had left.
- `paidByHand`: payments from such a balance that you recorded here with `rattan.payout.prepare` and `paid`. Mark them as paid there. Record them before you go back, because payouts for the moved partners stop then.
- `joinedHere`: partners who joined here, whom the old tool does not know, with their payments and `owedCents`. They are in none of the lists above. Their links go on earning here and `rattan.payout.prepare` still pays them. Decide with the owner whether they stay here or move too. To move one, pay what is due here, add the partner to the old tool with the payments still unpaid, and end the membership here with `laterPayments: "none"`, or both sides pay for the next payments.

A refund can leave a partner with a minus in `owed`. If the old tool takes no minus, tell the owner, keep that sum in a list of your own and take it off the partner's next payment there. Check too which of the programme's rules the old tool does not keep by itself, such as a code before a link or a refund after the payment, and agree with the owner who does that by hand.

The old tool may not know clicks made while it was off, and customers who first paid since the move are new to it. Pages here then show what is still due as left to the old tool, also when the owner pays it by hand, so tell the owner which sums those are.

An account that went live cannot be moved in a second time.
