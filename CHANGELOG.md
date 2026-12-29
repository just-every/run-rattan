# Rattan changes

## 0.1.43 · 2026-12-29

Two $30 refunds on a $200 sale leave $28 in posted commission at 20%. If the refunds were entered three days apart, the company’s report for that partner gave no timing warning. Now it shows the sale and both $6 deductions for review. If billing confirms just one return, the commission should be $34 once the mistaken entry is withdrawn and the difference posts.

In `rattan.report.run` with `partnerId`, look for `refundCheck.referenceReview`. It groups equal positive refunds on the same sale in the selected mode and activity period through `cutoff`. References stay withheld. The report shows posted commission only. A `null` means there is no visible posted line in that period.

- **Count each sale once.** A sale can appear under several amounts and in a timing notice. Two genuine returns can have the same amount. A repeated refund can also escape the check.
- **Check beyond the list.** `total` counts groups, with up to 10 shown and the rest counted in `omitted`. Each group shows up to five IDs. `refundCount` includes all refund records in that group. These counts cannot tell you how many returns actually happened.
- **Before ranking or paying partners**, read every page of unfiltered `rattan.source.inspect({})` and `rattan.commission.explain({saleId})` for every sale, even without a warning. Compare all IDs, references, UTC times and amounts with the original billing records. [Check posted and pending changes separately](https://github.com/just-every/run-rattan/blob/v0.1.43/docs/programme.md#check-refunds-that-may-be-one-return). Leave uncertain entries alone and **hold disputed payouts**.

The warning changes no accounting, attribution or payout eligibility. Partner finance and CSV exports are unchanged. Product facts in the partner kit now keep their paragraph breaks.

The local check used 107 refund records made by repeating a fictional example. It covered no real billing records or hosted installation.

### Update and undo

From v0.1.42 there is no new migration, tool or permission. Answer waiting requests, [back up the database](https://github.com/just-every/run-rattan/blob/v0.1.43/OPERATIONS.md#back-up-the-deployed-database) and follow [Update Rattan](https://github.com/just-every/run-rattan/blob/v0.1.43/docs/updating.md).

To go back, pause commission reporting and payouts, save the checks and drain writers. Run signed v0.1.42 on the current store with all records and settings intact. The new partner warnings disappear. [Repeat the checks by hand](https://github.com/just-every/run-rattan/blob/v0.1.43/docs/updating.md#go-back) and keep disputed payouts on hold.

## 0.1.42 · 2026-12-27

You read the report for one partner to see who earned more. One of its returns stood there under two IDs, dated three days apart, and lowered its commission twice. The report named no pair and did not say that it had left the references out of the check. Now the company’s report always says what its refund check covered, also when it names nothing.

This touches everybody at the company who ranks or pays partners from `rattan.report.run`.

- **What was checked.** `refundCheck` gives the number of refunds in the check, whether references were compared, the period and rule, and what to read next.
- **The check ends at the activity cutoff.** It counts refunds in the mode and period you chose, up to `cutoff`. With `outcomesThrough` the cohort can follow refunds for longer. Those later refunds are not in the check.
- **Timing only.** With `partnerId`, `outcomesThrough` or both, `references` reads `withheld`. Then only refunds less than 24 hours apart are named. A pair that shares its reference but lies further apart is not.

**No money changes.** Two IDs still count twice until you withdraw the mistaken one. What a partner’s finance sees and the CSV export are the same as before. Neither carries the check, and neither do cohort pages.

### Before you rank or pay partners

1. **Read every page of `rattan.source.inspect({})`**, without filters, even when the report names no pair.
2. **Read `rattan.commission.explain({saleId})` for each sale** behind the figures. `lines` is posted, `pending` is not. The report’s commission holds posted entries only.
3. **Compare both IDs with your billing tool**: references, UTC dates and amounts. [The guide](https://github.com/just-every/run-rattan/blob/v0.1.42/docs/programme.md#check-refunds-that-may-be-one-return) shows the steps and an example.
4. **Leave two real returns and unclear ones as they are**, and hold each disputed figure. Withdraw only a confirmed duplicate, then post the difference.

### Limits

- **No notice is no proof**, also with `references: "included"`. One return entered with two amounts, on two sales, or a day or more apart with different references is missed.
- **A notice can be wrong.** Two real returns can share a day and an amount, or one order number.

The trials ran the commands on one computer with invented records, without the app. v0.1.41 gave the same figures and notices. No hosted copy was tried.

### Update and undo

No new migration, tool or permission. Answer waiting requests, [back up the database](https://github.com/just-every/run-rattan/blob/v0.1.42/OPERATIONS.md#back-up-the-deployed-database) and update.

To go back, first pause commission figures and payouts and save the check results. Keep every record and run signed v0.1.41 on the same store. It still names pairs but no longer says what the report left out, so do the checks under [Go back](https://github.com/just-every/run-rattan/blob/v0.1.42/docs/updating.md#go-back) by hand.

## 0.1.41 · 2026-12-27

You ran a shadow close and then entered the same refund from your billing tool. Now it stands there under two IDs and lowers the partner’s commission twice. Until now nothing said so. Rattan now names refunds that may be one return, before and after they post.

This touches every company that records refunds, in live, test and shadow mode.

- **Where the agent sees it.** `rattan.source.inspect`, `rattan.commission.preview`, `rattan.commission.explain` for a sale and `rattan.report.run` carry `refundNotices`. It shows the sale, the amount, the refund IDs and their times.
- **What is named.** Refunds of the same amount on the same sale that lie less than 24 hours apart or carry exactly the same reference.
- **Posted or pending.** The two commission reads also show what each refund has already taken off and what the next posting would add.

**It is a hint, and no figure changes.** Two IDs still count twice until you withdraw the mistaken one. Rattan corrects nothing, blocks nothing and calculates and posts as before.

### Check when you update

1. **Read the notices** for each mode you use, before you pass on a commission figure or prepare a payout.
2. **Compare each pair with your billing tool**: both references, times and amounts. [The guide](https://github.com/just-every/run-rattan/blob/v0.1.41/docs/programme.md#check-refunds-that-may-be-one-return) shows the steps and an example.
3. **One return:** withdraw only the mistaken entry, then post the difference. **Two returns, or not sure:** leave both as they are.

### Limits

- **A notice can be wrong.** Two real returns of the same amount on one day look the same.
- **No notice is no proof.** Rattan misses one return entered with two amounts, on two sales, or a day or more apart with different references.
- **Lists are cut.** The preview and the report name the first 10 cases. A case names up to five refunds and counts them all.
- **Not on pages.** The partner’s statement, the owner’s shadow statement, the CSV export and the payout do not show the notice.
- **It goes when you withdraw**, before the correction is posted. Post the difference as well.

The trials ran the commands on one computer with invented records, without the app. v0.1.40 and this version were given the same steps and gave the same entries and totals. No hosted copy was tried.

### Update and undo

No new migration, tool or permission. Answer waiting requests, [back up the database](https://github.com/just-every/run-rattan/blob/v0.1.41/OPERATIONS.md#back-up-the-deployed-database) and update.

To go back, first stop using commission figures and save the notices. Keep every record and run signed v0.1.40 on the same store. It counts the same but no longer warns, so do the checks under [Go back](https://github.com/just-every/run-rattan/blob/v0.1.41/docs/updating.md#go-back) by hand.

## 0.1.40 · 2026-12-27

You corrected a refund in a shadow close, or withdrew one entered by mistake. Until the correction was posted, the partner’s statement still showed the old commission and said nothing about it. Now the owner sees the change on the shadow statement and in its preview before it posts.

This touches companies that compare past sales in shadow mode, and those that use the offline materials guide.

- **Refunds on file.** Under each credited shadow sale with a refund you read its date, reference and amount. A corrected refund shows the amount it replaced, such as `$31.20 (was $46.00)`. One corrected to zero reads `Withdrawn`.
- **Before posting.** The sale says `Sale basis needs reconciliation` and gives no basis figure. The balance holds posted entries only, so do not rely on it yet.
- **After posting.** The sale shows its `Reconciled sale basis`.
- **Payments that earn nothing.** If the payment came after the earning period, or after the partner left, the sale says so and that no commission applies. Nothing is due to be posted for it.
- **Offline materials guide.** [The exercise](https://github.com/just-every/run-rattan/blob/v0.1.40/MATERIALS.md) now checks text apart from files. Its checklist takes asset IDs only. A product fact listed there read as missing although it was present. The guide also says to find out first which saved list is complete, because an earlier copy can miss a withdrawal.

This is a change of display and guidance. Rattan calculates and posts commission as before, and no entry, balance or payment changes by the update. Live and test statements and the partner’s own page show what they showed before.

### Check when you update

1. **Shadow statements.** Open each one you rely on. Where a sale needs reconciliation, [check the refunds and post the difference](https://github.com/just-every/run-rattan/blob/v0.1.40/docs/programme.md#read-a-corrected-refund-before-it-posts) before you use or pass on a figure.
2. **Material packs.** If you checked a pack with the v0.1.39 exercise, compare its text again with your packing list and the complete list of materials.

### Limits

- **One refund under two IDs is still counted twice.** Both stand under **Refunds on file**, without a warning. A reconciled basis does not prove that each refund is there once. Compare references, dates and amounts with the billing tool.
- A corrected sale amount without any refund gets no notice before it posts.
- The notice shows on shadow statements only. For live sales the agent reads pending changes with `rattan.commission.preview`.

The trials used invented records and pages drawn on one computer. v0.1.39 and this version were given the same steps and posted the same entries. No hosted copy or sign-in was tried.

### Update and undo

No new migration, tool or permission. Answer waiting requests, [back up the database](https://github.com/just-every/run-rattan/blob/v0.1.40/OPERATIONS.md#back-up-the-deployed-database) and update.

To go back, first stop handing out shadow figures and material packs. Keep every record and run signed v0.1.39 on the same store. It no longer shows refund changes before they post, and it has the old materials guide. Before you hand anything out, do the checks under [Go back](https://github.com/just-every/run-rattan/blob/v0.1.40/docs/updating.md#go-back).

## 0.1.39 · 2026-12-27

You corrected a brochure for one partner and withdrew an insert. Which materials can still go into the pack? Rattan now goes by the date of each version, so an older or repeated row can no longer bring back a file you replaced or withdrew.

This touches companies that give partners materials: files, product facts and suggested copy.

- **Corrections and withdrawals.** For each item the newest version that applies at the time you check counts, whatever the order of the rows. If that version has expired, nothing older takes its place.
- **Old wording.** Expired or unsupported text now reads `null`, as a file’s address already did. Its title, version, source and the reason stay.
- **Dates.** Each material also shows `publishedAt`, the time its version was published.
- **Conflicts.** If one version of an item stands there with two different contents or dates, the kit it belongs to stops with an error. Other kits can still be read.
- **Try it offline.** [Compare two invented kits](https://github.com/just-every/run-rattan/blob/v0.1.39/MATERIALS.md) on your own computer without starting the app.

In an installation Rattan dates each version itself and refuses to use a version again. There the choice of version stays the same. What changes is the withheld text and the added date. The order of rows matters for a list you edit or merge by hand.

### Check when you update

1. **What reads the text.** An agent or script that takes `text` from `rattan.portal.read_partner_view` must expect `null`. Read `issues` first. The partner’s own page needs nothing: it already showed the reason instead of the text.
2. **What partners were given.** Before this version the agent could read expired wording and pass it on. [Compare your packs](https://github.com/just-every/run-rattan/blob/v0.1.39/docs/programme.md#check-which-materials-are-still-usable) with what the kit offers now.

### Limits

- **Same date.** If two versions carry exactly the same time, the later row counts. A withdrawal that stands above its original then has no effect. Give it a later time.
- **Conflicts.** A newer version does not clear one. Correct the saved copy. A row with a missing or invalid field stops every kit, not only its own.
- **Incomplete packs.** Rattan does not know what a pack needs and does not report a missing item. Keep a packing list.
- **Withdrawal.** It ends the offer in Rattan only. The file stays at its address, and copies that partners have saved stay with them. Take the file down and tell the partners yourself.

The trials used an invented inventory in local files, read by v0.1.38 and this version in turn. No installation, partner page or real material was used.

### Update and undo

No new migration, tool or permission. Answer waiting requests, [back up the database](https://github.com/just-every/run-rattan/blob/v0.1.39/OPERATIONS.md#back-up-the-deployed-database) and update.

To go back, pause the handing out of materials first, then run signed v0.1.38 on the same store. Everything recorded stays. v0.1.38 returns expired wording again, and from a hand-edited list it can offer replaced or withdrawn files as usable. Compare every item by hand [before anybody gets a pack](https://github.com/just-every/run-rattan/blob/v0.1.39/docs/updating.md#go-back).

## 0.1.38 · 2026-12-27

A customer gets money back after you paid the partner. If your terms say that the company looks at such refunds, Rattan now waits for you. Before, it took the amount off the partner’s next payout without asking.

This touches programmes whose terms set `adjustmentRule` to `manual-review`. Terms with `carry-forward` still take the refund off the next payout, as agreed.

- **Later refunds.** A partner got $20 for a $100 sale, and $25 of that sale is refunded. The $5 stands under review. The next $10 earned is offered in full, where v0.1.37 offered $5.
- **Past deductions.** The report now names each refund that an earlier payout already took off under such terms, and the payout that did it. It changes no payment and pays nothing back.
- **Two partners, one sale.** The advice before a posting or payout names the partner who has the credit now. Before, reversing a refund could also name the partner who had just lost the sale. It is advice only: it stops nothing and settles no claim.
- **Shadow close.** The guide shows [how to check which refund a close already counts](https://github.com/just-every/run-rattan/blob/v0.1.38/docs/programme.md#check-a-later-refund) before you record another.

### Check before the next payout

1. **Statements prepared on v0.1.37 and not paid.** One with such a deduction now offers nothing. Ask finance whether money left for it, then [close it or record the payment](https://github.com/just-every/run-rattan/blob/v0.1.38/docs/updating.md#from-v0137-to-v0138).
2. **Past deductions.** Go through each `refund_manual_review_offset` in the report [with the partner](https://github.com/just-every/run-rattan/blob/v0.1.38/docs/programme.md#review-a-refund-after-the-partner-was-paid) before you pay that partner again.
3. **Shadow closes.** Compare every refund with your billing tool, so that none stands under two IDs. If one does, withdraw only the second.

### Limits

- Rattan reconciles nothing with the partner for you. It cannot record what you agreed, take an agreed part or pay a past deduction back. The refund stays listed as under review, so keep the decision in your own records.
- The same refund under two IDs is counted twice, and nothing warns you.
- Only refunds wait. A corrected sale amount or a dispute after payment still comes off later payouts under every kind of terms.
- The Reports page and the partner’s own page take the whole refund off the outstanding amount, so they can show less than the statement offers. Tell the partner why.
- A renewal that earns from the first sale’s decision counts in the referral cohort, but not as a sale in the activity report until it is decided itself. The commission is the same.

The trials used invented records on a local store, with the released v0.1.37 and this version taking turns. No real bank, billing tool or hosted copy was tried. Rattan moves no money.

### Update and undo

No new migration, tool or permission. Answer waiting requests, [back up the database](https://github.com/just-every/run-rattan/blob/v0.1.38/OPERATIONS.md#back-up-the-deployed-database) and update.

To go back, freeze payouts first, then run signed v0.1.37 on the same store. Everything recorded stays. v0.1.37 shows no reviews and takes the open ones off the next payout, so prepare and pay nothing there. When you return, look at every open review, past deduction and decision [before you resume](https://github.com/just-every/run-rattan/blob/v0.1.38/docs/updating.md#go-back).

## 0.1.37 · 2026-12-25

When it is unclear whether a mail left or a record was saved, Rattan now says so. Before, it could say that the call was refused and ask to send it again.

This touches companies that give partners sign-in access, and those whose agents deliver offers and handoffs themselves. It was found in tests with invented data, and no live case is known.

- **Sign-in access.** Sending the same form again no longer mails the partner a second time. When the mail service gives no clear answer, the page says that arrival is not confirmed. When it refuses outright, you still get the link to pass on by hand.
- **Offers and handoffs.** After a save that may have worked, the agent reads `uncertain: true`: do not send again, check the record and the sending service, and tell the owner. A repeated call no longer returns a handoff the owner approved, or an offer already recorded as `unknown`.
- **Payments.** When the saving of a receipt is unclear, Rattan says that the money may have left. Ask finance before anybody pays again. Rattan itself moves no money.
- **Your yes.** When the result of an approved request is unclear, the page says that it may have taken effect, not that it was refused.

What an agent does. Before it delivers an offer, it records the delivery as `unknown`, then as `sent` or `failed`. Without that first step an offer can still be handed out twice.

Limits. Two people who press **make a new link** in the same instant can still cause two mails. A verified handoff still returns its packet when its key is repeated. No real mail service was used in the tests.

There is no migration or new permission. Answer waiting requests, back up and update. To go back, run v0.1.36 on the same store: it can again say refused after a save that worked.

## 0.1.36 · 2026-12-24

A partner who accepts terms for a second product keeps earning on the first. Links and codes still work when the rate changes. Earlier customers keep their terms. The partner still earns the old rate on new referrals until it accepts the new terms and they take effect. A change of level can still change earnings on existing customers.

A request to post commissions stays open when a ruling on a renewal confirms the same claim and amount. A payment that changes the posting ends that request. The owner can also see when a partner earns nothing on a payment after leaving and what excluding a self-referral or an existing opportunity will do.

### Check before the next payout

1. **Moving in.** Check `needsNewLink` for active affiliates losing their only links. Issue replacements at cutover. Never apply a later link to an earlier checkout. Without other qualifying evidence, leave the sale unattributed. If the old tool deducted a refund from a later transfer, include the refund’s full negative settlement once on that transfer. Compare the sum with finance.
2. **Already here.** Earlier decisions stay on file. [Check both products](https://github.com/just-every/run-rattan/blob/v0.1.36/docs/programme.md#check-earlier-credit-across-two-products), especially sales left without credit after a change of terms. Run `rattan.tracking.inspect` on each affected checkout, `rattan.claim.resolve` for each sale and renewal, then `rattan.commission.reconcile`. Compare the adjustments with past receipts. Keep settled money settled.
3. **Already back at the old tool on v0.1.35.** Repeat `rattan.migration.rollback` with the original `migrationId`, `rollbackCutoff`, `rollbackEvidence` and `fundingEvidence`, current revision and a fresh write key. This closes links and codes issued since the move and gives fresh [return lists](https://github.com/just-every/run-rattan/blob/v0.1.36/docs/move-in.md#go-back). The old key retrieves the old answer.

The owner’s return request shows current balances, transfers already sent, who left and who wants no mail. Wait for execution. Keep everyone in `ended` inactive, including those who left before the move (`leftBefore`). Suppress `noContact` before enabling mail. Hold `onTheWay` even though it counts in `owed`. Record verified outcomes with `rattan.payout.record_receipts` and refresh the lists. Match `corrected`, `newTerms`, `newLinks` and paid receipts in the old tool before it pays anyone. A returned link can still open the page but earns nothing here. Open offers for returned partners close.

### Update and undo

No new migration or grant. [Back up the database](https://github.com/just-every/run-rattan/blob/v0.1.36/OPERATIONS.md#back-up-the-deployed-database), note the restore point, answer waiting requests, close writes and drain old writers. Refresh the tool list after updating. Follow [Update Rattan](https://github.com/just-every/run-rattan/blob/v0.1.36/docs/updating.md) for each version crossed. From v0.1.33 or earlier also do the three checks under v0.1.34. See v0.1.35 for earlier limits on imports, corrections and settlement. The trials used invented records on a local store. Compare real exports before switching. Rattan sends no payment.

To undo, have the owner answer pending requests. Export statements and save the return lists. Withdraw every outstanding offer for returned programmes with `rattan.partner.invite` and `{id, withdraw: true, evidence}`, even if the return shows it as revoked. Otherwise it can reopen. Drain writers and restore signed v0.1.35 with matching source and keys on the same store. Returned links may give 404. Keep mail stops and transfer holds. Do not resolve multi-product or changed-terms claims or post or pay against them there. Repeat the checks above when back on v0.1.36.

## 0.1.35 · 2026-12-23

This version has every mend of 0.1.34 and the new work below. Coming from 0.1.33 or earlier, do the three checks under **Look once, after the update** in 0.1.34 too.

A company that leaves another partner tool can now pay every partner right, also the ones who left. When a partner goes, you choose whether customers who already paid keep earning for it. Money you paid by hand is recorded once and never paid again. When two partners claim one sale, you read the other name before anybody is paid. A request that waits for your yes stays open while other sales come in, and ends only when a yes would do something else than you read. On the Partners page you give several people sign-in access with one press.

For an agent:

- rattan.partner.set_membership takes laterPayments with endedAt. With "none", payments from that day on earn the partner nothing. Without it nothing changes, and "earn" undoes it.
- rattan.payout.prepare takes paid for a payment that already left, also for commission still in its waiting time, under the minimum or left at the old tool. Its answer names alsoClaimed, the other partners who claim a sale in it, and undecided, payments that point to this partner and are not in the sum.
- rattan.tracking.observe adds a code or link that was missed on a checkout, and corrects a wrong one with a reason.
- rattan.partner.invite takes back an offer nobody accepted, with withdraw. An approved application for it then closes too.
- Terms can put an introduction first, then a code, then a link, with precedence introduction-code-link.
- rattan.claim.resolve names nearClaims, where a customer is only written another way.
- The lists for going back to an old tool name each partner, those who joined here and what was paid by hand.

An introduction recorded under affiliate terms is now refused, because it would never earn. So is a checkout with a link nobody issued. See [Terms, membership and referrals](https://github.com/just-every/run-rattan/blob/v0.1.35/docs/programme.md#terms-membership-and-referrals).

A partner whose share was held because another was paid for the sale is now paid, once the wrong payment has come off that other partner's later payouts. Before, it was held for good.

Two rules of 0.1.34 reach further:

- An introduction that a partner enters itself earns nothing once a payment of that customer is on file, also when that payment is recorded again or an older one is added later. You can credit an earlier introduction with your own evidence, as before.
- rattan.payout.prepare and the request for your yes name payments that may be one payment recorded twice, also for a payment you made by hand.

Decisions made before the update stand. If report.run lists stale_credit_decision under exceptions, compare with rattan.claim.explain and decide again.

There is no new grant, and no existing grant reaches a new tool. The fields above belong to the grants for their tools, so check who holds rattan:partner:manage and rattan:payout:manage. Clients list the tools again, because descriptions and fields changed. The owner still answers each request, publishes the terms, gives partners sign-in access and makes every payment. Rattan records payments and moves no money.

No way in from another tool has been tried with a real export, so compare first. Whole moves from Rewardful and PartnerStack were tested with invented programmes. FirstPromoter was tested with invented rows only, and other tools not at all.

No known fault of this version loses a record or money. These cases need care:

- You correct a checkout after its commission was paid. The money stays out and comes off the first partner's later payouts. The right partner's share is held until that sum has come off, or the payment is recorded as failed or returned. If the first partner earns nothing more, that never happens, so settle it with both partners.
- An introduction that is older than one already credited is recorded later. Nothing warns you. Run rattan.claim.resolve for that sale again, then rattan.commission.reconcile.
- A request to post commissions still ends when another sale gets its credit first, and one to sync a case ends with any other entry of the company. A partner's first objection to a sale in a posting or a payout ends that request too, because you read it beside the sum. Today shows only that it ended. The agent repeats the call to read why, and asks again.
- A transfer larger than the statement cannot be recorded in full. Record the open amount with that bank line and keep the rest in your own list.
- A batch was paid in part, its remainder moved to a later batch, and then the bank sends the first part back. Rattan refuses that return. Pay the same amount again in finance and keep the bank’s line. The transfer already recorded then stands for that payment.
- The bank sends back a payment that also covered a balance left at the old tool. Rattan records the return for its own part only. Keep the bank’s line for the rest.
- rattan.migration.preview does not warn when two partners claim one customer. Compare the credited partner of such customers with the old tool before the move goes live.
- Before you go back to an old tool, record every payment you made by hand to a partner who moved. Afterwards it cannot be recorded.
- A request reaches Today only when the owner alone can answer it and the agent acts for the owner. If one rule names the sponsor and another the owner for the same call, it stays on the tool’s own page. Name the same person in both.
- The invitation mail names Rattan and not your company. Tell the partner to expect it.
- A saved copy of a deployed database holds every record, but a large one cannot be put back with one command. The runbook shows how to check. Note the restore point first.
- The cases listed under 0.1.34 below still apply. A payment you made by hand waits like any other payout while a refund or dispute of that partner is not counted, so clear that first and then record it.

No new migration. Before the update, [back up the database](https://github.com/just-every/run-rattan/blob/v0.1.35/OPERATIONS.md#back-up-the-deployed-database) and answer the requests that wait. Close writes and drain old writers while you update. [Update and go back](https://github.com/just-every/run-rattan/blob/v0.1.35/docs/updating.md) has the steps from any version.

To undo, first answer waiting requests, and export each payment you recorded with paid. Then restore signed v0.1.34 with matching source and keys on the same store. Nothing is converted, and v0.1.34 read the same programme on a local store. It does not know the new records, so there:

- It pays a partner who left for later payments, although you chose none. Do not run rattan.commission.reconcile or rattan.payout.prepare while such a partner has customers who pay.
- It can give a corrected checkout back to the wrong partner. Do not resolve those customers' sales.
- It credits nobody under introduction-code-link.
- It decides by the time of the one payment it looks at. Do not resolve a sale you recorded again or added later.
- It cannot export a payment that was recorded with paid before its waiting time was over.
- It cannot export a payout to the right partner of a corrected checkout, once you made it on v0.1.35 after the wrong payment had come off. The record stays, and v0.1.35 exports it again.
- An offer you took back can still be accepted there when it came from an approved application. Tell that person before the undo.

Any other offer you took back reads as expired there and cannot be accepted. After you return to v0.1.35, run rattan.tracking.inspect, rattan.claim.resolve and rattan.commission.reconcile for the sales recorded meanwhile. In our trial with a partner who left, a payment by hand and a corrected checkout that put every credit right. If the agent stands still after the undo, the owner sends the company policy again. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Never replay an approval or reset usage. Verify Pause, Stop, withdrawal and evidence before any separately authorised reopening.

## 0.1.34 · 2026-12-23

Update today. This version holds only mends and no new feature. It closes faults in who earns credit for a sale, in payouts after a refund or dispute, in payments recorded twice, in requests that wait for your yes and in how much a partner can store. Some of them could lead you to pay commission that was not earned. The review behind it looked at credit, refunds, payouts and billing messages. It did not cover the web pages, invitations, sign-in and access.

There is no migration and nothing new to grant. No existing grant gains anything. List the tools again, because some descriptions changed.

**Look once, after the update.** The update changes no record. A decision made before it stands until you make it again, so look at these three before the next payout:

1. **Credit given earlier.** Call rattan.report.run with mode live, or open Reports, and look in exceptions for stale_credit_decision. Compare current and evaluated in rattan.claim.explain. countsFrom shows when a partner entered its claim. If you hold your own evidence of the earlier introduction, first record it with rattan.claim.record under a new ID. Then call rattan.claim.resolve with that saleId, resolve the customer’s later sales and run rattan.commission.reconcile. Until you do, that customer’s next payment can earn nobody commission.
2. **Refunds and disputes.** Call rattan.commission.preview and read issues. Each names a sale, the refund or dispute that is not counted yet and how to clear it. Then read discrepancies in rattan.source.inspect. An event_id_conflict from before the update holds no payout, because its contents were not kept. Look that event up in your billing tool and record any refund it reported. Compare both lists, and any missing_individual_refund_evidence, adjustment_allocation_required and adjustment_sale_mismatch, with payouts already made. Once a refund is counted, the difference is carried to the partner’s next statement.
3. **Payments recorded twice.** Read possibleDuplicates in rattan.source.inspect. Each entry names two payments of one customer within a day and how to take one off if they are the same. Separate payments need nothing.

**What honest users notice.**

- An introduction that a partner enters itself counts from when it was entered, whatever date it gives. If the payment is already on record it earns nothing, and the decision says why. You can credit an earlier introduction by recording it yourself under a new ID with your own evidence.
- A partner’s payout waits while a refund or dispute of one of its sales is not counted. The reason names the sale, the ID and the call that clears it. A dispute you won holds nothing.
- rattan.commission.preview, rattan.commission.reconcile and the request for your yes name payments that may be one payment recorded twice. Nothing is blocked.
- A text that a partner enters can have 2,000 characters. One contact can enter 20 disputes about a sale until you decide it differently. The answer says so, and longer evidence can be kept elsewhere and named.
- A request that waits for your yes no longer ends when a partner enters an introduction, a draft or a dispute, as long as you would still read the same request. A new record of the company still ends it.

These cases need care:

- An introduction entered after the payment, but before you recorded that payment, still earns. The decision says that it came after the payment, so read the reason before you pay. rattan.report.pipeline shows when each introduction was entered.
- One open refund or dispute holds the whole payout of that partner, not only the sale.
- If you entered a refund total by hand and your billing tool later sends the single refund, both count. Correct the entry made by hand to 0.
- A payment that was moved in and arrives again from Stripe cannot be withdrawn. Take it off with a refund entry whose evidence names the other payment.
- If a claim ID is already in use, record the introduction under another ID.
- A name in a request can hold a character that looks like a space. If a name looks odd, compare the ID.
- The other cases listed under 0.1.33 below still apply.

Before upgrading, [back up the database](https://github.com/just-every/run-rattan/blob/v0.1.34/OPERATIONS.md#back-up-the-deployed-database) and answer the requests that wait. One left open can still be answered here, but if the request now says more than you read, a yes runs nothing and the agent has to ask again. Close writes and drain old writers while you update.

To undo, restore signed v0.1.33 with matching source and keys on the same store. Nothing is converted. In a trial with invented records v0.1.33 read the same programme and balances, and so did this version on return. v0.1.33 does not know these mends: it offers payouts that are held here, names no payment recorded twice and decides credit by the earlier rule. So prepare no payout and do not run rattan.claim.resolve there. If you did, resolve those sales again after returning, then run rattan.commission.reconcile. A billing message that conflicts there keeps no contents. A request asked here can be answered there. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Never replay an approval or reset usage. Verify Pause, Stop, withdrawal and evidence before any separately authorised reopening.

## 0.1.33 · 2026-12-23

A payout, a list of sales or any other call that needs your yes now reaches you. Before, your agent was only told to wait, and nothing told you. Its answer now carries business_request. Your agent passes that on once to your Business, which puts the request on your Today. You read a plain title, the partners, the sums in US dollars, each sale behind them and the day, and answer there or on the tool’s own page. A No reaches the agent with your reason. A yes runs the call once, also when it is pressed twice.

For an agent: when a held answer carries business_request, pass its arguments once, unchanged, to the tool it names at the company’s Business. Then repeat the same call to collect the answer. Without business_request, give the owner the approval address. A call with an old revision is now refused at once and reaches nobody. So are most calls that Rattan would refuse after the yes. One export may now be 8 MB, or 1.8 MB when the owner is asked first. Before, it was 1 MB. Rattan sends no message to a customer by a tool, so no tool asks about a first message. See [Bring a request to the owner](https://github.com/just-every/run-rattan/blob/v0.1.33/docs/programme.md#bring-a-request-to-the-owner).

There is no new grant, and no existing grant gains anything. List the tools again, because their descriptions changed. The owner still answers each request, publishes the terms, gives partners sign-in access and makes every payment. Rattan records payments and moves no money.

No way in from another tool has been tried with a real export, so compare first. Whole moves from Rewardful and PartnerStack were tested with invented programmes. FirstPromoter was tested with invented rows only, and other tools not at all.

No known fault loses a record or money. These cases need care:

- A request that waits for a yes ends when anything else is recorded first. Nothing runs and the agent has to ask again, so answer it before entering more.
- A request reaches Today only when the owner alone can answer it and the agent acts for the owner. If one rule names the sponsor and another the owner for the same call, it stays on the tool’s own page. Name the same person in both.
- The answer to the agent now names the amount your policy measures, which is every sale and commission on record. It did not before.
- A batch was paid in part, its remainder moved to a later batch, and then the bank sends the first part back. Rattan refuses that return. Pay the same amount again in finance and keep the bank’s line. The transfer already recorded then stands for that payment.
- Under introduction-first terms, a checkout with one partner’s code and another’s link credits nobody. For links and codes use terms with code or first.
- rattan.migration.preview does not warn when two partners claim one customer. Compare the credited partner of such customers with the old tool before the move goes live.
- A payment made outside Rattan to a partner who has left cannot be recorded. Keep the bank’s line. Rattan still does not pay the old balances of disabled partners.
- The invitation mail names Rattan and not your company. Tell the partner to expect it.
- A saved copy of a deployed database holds every record, but a large one cannot be put back with one command. The runbook shows how to check. Note the restore point first.

One new migration, 0053_agent_standing_approvals.sql, only adds a table. It must be applied before the new version answers, which rer deploy does. Before upgrading, [back up the database](https://github.com/just-every/run-rattan/blob/v0.1.33/OPERATIONS.md#back-up-the-deployed-database), then answer the requests that wait. After the update a No still closes one, but a yes to a change runs nothing and the agent has to ask again. Close writes and drain old writers while you update.

To undo, first answer waiting requests. Then restore signed v0.1.32 with matching source and keys on the same store and leave the new table in place. Nothing is converted, and v0.1.32 read the same programme. It replays what was approved here. A request asked here and still open can be refused there, but a yes there runs nothing and ends it. One left alone waits again after you return and then runs once. v0.1.32 tells nobody about a new request, so look at /agents yourself. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Never replay an approval or reset usage. Verify Pause, Stop, withdrawal and evidence before any separately authorised reopening.

## 0.1.32 · 2026-12-23

One yes from the owner can now cover a list of 1 to 100 sales. The request shows each sale with its customer, amount, date and the partner who gets the credit, and the total. A wrong sale is left out with its reason and the others go on. Sending the list again credits nothing twice. A partner is also paid what is due although a newer sale was refunded inside its hold. Before, that refund held back the whole balance.

If your terms put codes first, later payments follow the terms from this version on, and sales already decided stay as they are. Before, another partner’s earlier link could win over a code used at checkout. To find those sales, call rattan.report.run with mode live, or open Reports, and look in exceptions for stale_credit_decision. Another late change to a sale can give the same code, so compare current and evaluated in rattan.claim.explain. To credit the code, call rattan.claim.resolve with that saleId. To keep the link, add claimId and evidenceId, both the ID of the claim under current. Then resolve the customer’s later sales and run rattan.commission.reconcile. Until you do, the report leaves that sale’s amount out of its net totals, and the customer’s next payment earns nobody commission. rattan.commission.reconcile names that payment in issues.

For a list, send only data.saleIds to rattan.tracking.inspect or rattan.claim.resolve, and read sales and refused. A request to refuse a partner’s own purchase now names the partner and customer. A request to publish terms shows every rule in words. rattan.workspace.read shows the code each sale’s checkout used. A partner’s statement starts with its totals, and open invitations stand above the partner names. After a move, partners see their old link, which is the one that earns. Your website must pass the partner from that link on to checkout once the old tool’s script stops, or the sale earns nothing. If you go back to your old tool, one list names each partner, the payments every transfer covered and what is still owed. This was tested with invented programmes, not with a real account. See [Move an existing programme](https://github.com/just-every/run-rattan/blob/v0.1.32/docs/move-in.md).

There is no new grant, and no existing grant gains anything. List the tools again, because their descriptions and fields changed. The owner still publishes the terms, answers each request, stops the old tool, changes the website, enters the list in the old tool when going back, gives partners sign-in access and makes every payment.

No known fault loses a record or money. These cases need care:

- A batch was paid in part, its remainder moved to a later batch, and then the bank sends the first part back. Rattan refuses that return. Pay the same amount again in finance and keep the bank’s line. The transfer already recorded then stands for that payment.
- Under introduction-first terms, a checkout with one partner’s code and another’s link credits nobody. The order introduction, then code, then link cannot be set. For links and codes use terms with code or first.
- rattan.migration.preview does not warn when two partners claim one customer. Compare the credited partner of such customers with the old tool before the move goes live.
- A payment made outside Rattan to a partner who has left cannot be recorded. Keep the bank’s line, and cancel that balance in the old tool if you go back. Rattan still does not pay the old balances of disabled partners.
- A request that waits for a yes ends when anything else is recorded first. Nothing runs and the agent has to ask again, so answer it before entering more.
- The invitation mail names Rattan and not your company. Tell the partner to expect it.

No new migrations. Before upgrading, pause imports, isolate traffic, drain writers and reconcile each native hold. Answer waiting requests first, because one asked on v0.1.31 may be refused here and must then be asked again.

To undo, first answer waiting requests and export each statement prepared on v0.1.32. Then restore signed v0.1.31 with matching source and keys on the same store. Nothing is converted, and the same balances were read there and on return. v0.1.31 keeps sales credited to a code over a link, but its report flags them, and rattan.claim.resolve there would move them back to the link, so do not run it for those customers. Their next payment earns nobody commission there. v0.1.31 refuses data.saleIds, and a yes there to a request asked on v0.1.32 runs nothing. It records payment of a statement prepared while a newer refund was held, but cannot export it, and it holds back the whole balance for the next one. After returning, run rattan.claim.resolve for the sales recorded there, then rattan.commission.reconcile, which brought the trial to the right amounts. If you went back to your old tool on v0.1.31, repeat rattan.migration.rollback here for the full list. Money already sent stays sent, and the difference is carried. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Never replay an approval or reset usage. Verify Pause, Stop, withdrawal and evidence before any separately authorised reopening.

## 0.1.31 · 2026-12-23

An agent can now move in an agency programme whose partners change level, and go on running it. A partner who moves up keeps its customers, and each payment earns the level the partner had that day. It can record a transfer the bank sent back, so the partner is owed again, and one made before its statement was prepared. If you go back to your old tool, Rattan lists what each payment earned here, what was paid from here and who changed level.

To record a new level, call rattan.partner.set_membership with id, termsId, changedAt and evidence, then rattan.commission.reconcile. Check the date first, because a recorded change cannot be withdrawn, only followed by a later one. A change recorded late also reaches customers introduced since that date. Customers of another agreement or offering keep their own terms. In a move, list past changes in the new levels table. For a returned transfer, record status returned with returnEvidence. The company can record an introduction made by any contact of a partner. A new link under agency terms is refused, because it would earn nothing. After going back, pages say the old tool pays what is left, and a refused payout no longer advises sending it again. An invitation whose address works only on your own computer says not to deliver it. Partners read their offer in plain words. This was tested with invented Rewardful and PartnerStack programmes, not with a real account. See [Move an existing programme](https://github.com/just-every/run-rattan/blob/v0.1.31/docs/move-in.md).

There is no new grant. An existing grant for rattan.partner.set_membership now also covers a change of level, which changes what a partner earns, so check who holds it. List the tools again, because their descriptions and fields changed. The owner still publishes the terms, stops the old tool, restores its links when going back, gives partners sign-in access and makes every payment.

No known fault loses a record or money. One case needs a payment by hand: a batch was paid in part, its remainder moved to a later batch, and then the bank sends the first part back. Rattan refuses that return. Pay the same amount again in finance and keep the bank’s line. The transfer already recorded then stands for that payment. Rattan still does not pay the old balances of disabled partners.

No new migrations. Before upgrading, pause imports, isolate traffic, drain writers and reconcile each native hold.

To undo, first record on v0.1.31 the old tool’s last payments and the repeat of each returned transfer, and note each partner who changed level. Then restore signed v0.1.30 with matching source and keys on the same store. Nothing is converted, and the same balances were read on return to v0.1.31. v0.1.30 does not know changes of level. For those partners it would post the earlier rate again and give new payments on their customers no credit, so do not run rattan.claim.resolve, rattan.commission.reconcile or rattan.payout.prepare there while such a partner has customers. It shows a returned transfer as paid and refuses its repeat, refuses the old tool’s last payment where the balance is under the payout minimum, and cannot export a batch paid before its statement was prepared. Record those after returning. If claims were resolved there, run rattan.claim.resolve on v0.1.31 for those partners’ sales since the undo, then rattan.commission.reconcile, which brought the trial back to the right amounts. Money already sent stays sent, and the difference is carried. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Never replay an approval or reset usage. Verify Pause, Stop, withdrawal and evidence before any separately authorised reopening.

## 0.1.30 · 2026-12-22

When an agent asks for your yes, you now have 30 days to answer, or as long as your company's policy says. Before, the request ended with the agent's key after about five minutes. Your yes is checked against the policy and records in force when you give it, and it acts once. No, Pause, unpairing and a revoked key, agent or consent still end a request at once.

To collect a held request, call the same tool with the same arguments and idempotency_key, under a new key if the first has ended. You get the same request, then its one receipt. A wait your company chose still wins. If the programme changes before the yes, the act does not run and the agent asks again. A held page of the cohort report is also refused after any newer company policy, and a held further page after UTC midnight. Reading an approved page again is decided under the current policy, so a daily limit that is used up can refuse it. Company keys of up to 86,400 seconds are now accepted, and one longer than 900 seconds ends when a newer policy is adopted. Requests already waiting at the update keep their short deadline. Answered in time they run, and expired ones stay expired. See [company delegation](https://github.com/just-every/run-rattan/blob/v0.1.30/docs/programme.md#company-delegation).

No known money fault is recorded in Rattan's changelog or docs. Rattan records payments and moves no funds. It still does not pay the old balances of disabled partners, and only the amount of a source.reconcile record can be corrected.

No new migrations. Before upgrading, pause imports, isolate traffic, drain writers and reconcile each native hold.

To undo, restore signed v0.1.29 with matching source and keys on the same store. After that, do not answer requests made on v0.1.30. v0.1.29 still lists them, but a yes after the asking key has ended closes the request: nothing runs, and it stays closed when you return to v0.1.30. A request left unanswered there can still be approved after you return, until its own deadline. v0.1.29 refuses keys longer than 900 seconds, so the company must read the resource metadata again and issue short ones. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Never replay an approval or reset usage. Verify Pause, Stop, withdrawal and evidence before any separately authorised reopening.

## 0.1.29 · 2026-12-22

A partner programme is no longer limited to 2 MB. Each change is now saved as what changed instead of a new copy of the whole programme, so payments, refunds and payouts go on past the old limit. Nothing is converted. It was tested up to 20 MB, five years of an invented company, where calls took one to three seconds on a local machine. It has not been measured on a deployed database.

Take a backup before upgrading, because going back is not simply installing the old version. Existing programmes carry on from their last saved copy, and no call changes. rattan.migration.preview no longer shows storage, and no move is refused for its size. One export must still fit in one call of 1 MB. Calls get slower as a programme grows, so time a report before going far past 20 MB. A free Cloudflare D1 database holds 500 MB in total and a paid one 10 GB. Restore every row of rattan_revisions or none, with writes closed. Rattan refuses to work from a store with a missing revision. See [Programme size](https://github.com/just-every/run-rattan/blob/v0.1.29/OPERATIONS.md#programme-size).

No new migrations. Before upgrading, pause imports, isolate traffic, drain writers and reconcile each native hold.

To undo, close writes. Once v0.1.29 has changed a programme, v0.1.28 refuses to read it until scripts/whole-programme.mjs has been run with writes closed. Its first lines give the commands. Then restore signed v0.1.28 with matching source and keys on the same store. This works only while the whole programme is under 2,000,000 bytes. Past that, only a backup from before the upgrade goes back, without anything recorded since. With a moved programme, balances were equal on the way there and back. v0.1.28 records payments for batches prepared on v0.1.29, but cannot export their statements and reports one that pays nothing as not reconciled, so export those statements first. Returning to v0.1.29 needs no step. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Never replay an approval or reset usage. Verify Pause, Stop, withdrawal and evidence before any separately authorised reopening.

## 0.1.28 · 2026-12-22

An agent can move a running partner programme in from another tool. It previews the export, proves counts and balances against the old tool, and makes the programme live at an agreed cutoff. Partners keep their links, codes, customers, terms and unpaid balances. This was tested with one invented Rewardful programme. It has not been tried with a real account or with an export from FirstPromoter, PartnerStack or any other tool.

Start with rattan.migration.preview. The owner publishes the terms, stops the old tool and decides who pays each balance. Partners accept their own invitations. Rattan does not pay the old balances of disabled partners. It lists them in owedAtSource. Give an email with noContact, so no invitation can reach that person. An account that went live cannot be moved in a second time after a rollback. After a rollback, enter what sinceCutover lists in the old tool. One export must fit in one call of 1 MB. A moved programme is stored as one value and Cloudflare D1 refuses values over 2 MB, so watch the size preview shows. Each later payment adds about 2 KB. Write tools now refuse unknown fields in data and name them, so list the tools again. See [Move an existing programme](https://github.com/just-every/run-rattan/blob/v0.1.28/docs/move-in.md).

No new migrations. Before upgrading, pause imports, isolate traffic, drain writers and reconcile each native hold. A held approval for rattan.migration.activate opened on v0.1.27 may be refused. Ask again if it is.

To undo, restore signed v0.1.27 with matching source and keys on the same store. On v0.1.27 a moved programme keeps its partners, links, codes, balances and reserved payments, and renewals and receipts still work. That version refuses to prepare a payout for a partner moved in with an unpaid balance. It does not know who asked not to be contacted, so invite no moved partner there. It counts a payment or refund the move left out if a feed sends it again, so keep feeds paused. If one was counted, the next rattan.source.reconcile on v0.1.28 takes it out. It cannot list what the old tool missed, so return to v0.1.28 before any rattan.migration.rollback. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Never replay an approval or reset usage. Verify Pause, Stop, withdrawal and evidence before any separately authorised reopening.

## 0.1.27 · 2026-12-22

An agent can run a partner programme through its month end. It can refuse credit for a self-referral or an opportunity the company already had, and withdraw that refusal if the evidence was wrong. It can also carry payments from a billing tool, correct an amount recorded in error and match both tools’ totals.

Use rattan.claim.record with status declined, exclusion and since to refuse credit. The status alone leaves credit unchanged. To withdraw the refusal, send status acknowledged with reinstates. After either, run rattan.claim.resolve for every sale to that customer for the offering, renewals included, then rattan.commission.reconcile, and check issues. Rewards already posted are adjusted by new entries. Money already settled stays settled and the difference is carried. To fix an amount recorded in error, send data.corrections to rattan.source.reconcile. Only the amount of a source.reconcile record can be corrected. For any other mistake, withdraw the record at 0 cents and record it again under a new id. Corrected amounts count towards the company’s money limit. The possible_duplicate notice is information and blocks nothing, so check it before posting rewards. Compare totals and payment ids in rattan.source.inspect with the billing tool, without tax. See [refusing credit](https://github.com/just-every/run-rattan/blob/v0.1.27/docs/programme.md#refuse-credit-for-a-partners-own-business) and [carrying payments](https://github.com/just-every/run-rattan/blob/v0.1.27/docs/programme.md#carry-payments-from-a-billing-tool).

No new migrations. Before upgrading, pause imports, isolate traffic, drain writers and reconcile each native hold.

To undo, restore signed v0.1.26 with matching source and keys on the same store. On v0.1.26 corrected amounts are kept but their history is ignored, so reports flag corrected sales. Recorded exclusions still apply there but withdrawn exclusions are ignored, so check reinstated claims before resolving them there. Version 0.1.26 cannot record a correction, an exclusion or its withdrawal. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Never replay an approval or reset usage. Verify Pause, Stop, withdrawal and evidence before any separately authorised reopening.

## 0.1.26 · 2026-12-21

An agent can take a new programme to its first referral reward. Each invitation now says whether the partner can sign in and what to do next. Refusals name the missing step, and a sale whose claim arrived late is flagged for a new credit decision.

Get the first_referral prompt or follow First referral on a new installation in docs/programme.md. After rattan.partner.invite, read recipientSignIn beside the result. The owner still gives a partner sign-in access, with Give sign-in access on the open offer in Partners. The partner still accepts the terms in person. No agent can do either. Access from an offer never changes the role of an existing account or restores one that was turned off. The referral redirect adds nothing to the destination, so the company’s site needs its own way to recognise a partner, such as a separate product address for each partner or a checkout code. When rattan.commission.reconcile reports an eligible claim recorded after the decision, run rattan.claim.resolve and reconcile again. Rewards stay held for the agreed period, and the owner approves and makes any payment. See the [first referral steps](https://github.com/just-every/run-rattan/blob/v0.1.26/docs/programme.md#first-referral-on-a-new-installation).

No new migrations. Before upgrading, pause imports, isolate traffic, drain writers and reconcile each native hold.

To undo, restore signed v0.1.25 with matching source and keys on the same store. Partners already given sign-in access keep it after an undo until the owner turns it off. An unused sign-in link also works until it expires. Version 0.1.25 shows neither recipientSignIn nor the owner’s step, and does not flag late claims. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Never replay an approval or reset usage. Verify Pause, Stop, withdrawal and evidence before any separately authorised reopening.

## 0.1.25 · 2026-12-21

Company sellers can collect every page of an approved referral cohort, even when the approval used the last of the day’s allowance. Reviewed cohorts also continue when a page that counts no new partners falls under another review rule with the same reviewers.

Use the signed company report grant on rattan.report.run. When a page is held, wait for its decision and resume with the identical arguments and the original requestState. Collecting an approved page counts its execution once. Each page still needs its own decision, and a new report pays again. Copy nextOffset and continuation from the same reply into data.cohortPage as offset and continuation until nextOffset is null. Withhold partial results. Discard them and restart when UTC midnight passes or the report revision or policy changes. Feed completeness and settlement remain unknown. See the [signed page examples](https://github.com/just-every/run-rattan/blob/v0.1.25/docs/agent-surface.md#page-through-cohort-outcomes).

No new migrations. Before upgrading, pause imports, isolate traffic, drain writers and reconcile each native hold. Discard 0.1.24 continuations, partial reports and request states, including approved pages not yet collected. The refreshed shared agent door withholds Business agent access unless the signed settings and policy name the same installation, and refuses policy JSON with repeated keys or inexact limits. Check both before reopening.

Restore signed v0.1.24 only in isolation with matching source and keys on the retained store. First withdraw saved approvals and access while 0.1.25 is still running, because the older version cannot enforce fixed collection. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Never replay an approval or reset usage. Keep imports paused and writers closed. Verify Pause, Stop, withdrawal and evidence before any separately authorised reopening.

## 0.1.24 · 2026-12-21

Company sellers can finish a busy referral cohort on one partner roster allowance. Each verified continuation counts only new partner records. Every page still goes through access, rate, policy and audit checks.

Use the signed company report grant on rattan.report.run. Business signs for the owner. A separately signed eligible roster admin needs both grants together. Keep the reader, intake dates, fixed past outcomesThrough, filters, page size and numeric revision unchanged. Copy nextOffset and continuation from the same reply into data.cohortPage as offset and continuation until nextOffset is null. Count each item and the totals once. New reads pay again. Resume approvals with the original arguments and requestState under current policy. An exhausted cap can block a poll. Withhold partial results. Restart on changed evidence or UTC rollover. Feed completeness and settlement remain unknown. See the [signed page examples](https://github.com/just-every/run-rattan/blob/v0.1.24/docs/agent-surface.md#page-through-cohort-outcomes).

No new migrations. Pause imports, isolate traffic and drain writers. Reconcile each native hold before retiring access. Check uncertain effects against the journal without replay.

Restore signed v0.1.23 only in isolation with matching source and keys on the retained store. Keep schema, journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations. Discard continuations and partial reports. Do not resume old requests. Each .23 page costs the full roster. Keep imports paused and writers closed. Verify Pause, Stop, withdrawal and evidence on the supporting Worker before any separately authorised reopening.

## 0.1.23 · 2026-12-21

Sellers can follow a busy referral cohort through first payments, renewals and refunds in bounded pages on rattan.report.run. Each page carries whole-cohort totals and coverage counts. Full reports, CSV exports and partner access stay available under the same grants.

Use the signed company report grant with start, end, a fixed past outcomesThrough and cohortPage in data. Business signs for the owner. A separately signed eligible roster admin needs both report grants on one bearer. Each fresh page counts the full partner roster, at least one record. Continue with unchanged filters, the returned revision and nextOffset until null. Count totals once. Discard partial reads and restart on change. Check exclusions and late evidence. Feed completeness and settlement remain unknown. See the [signed page examples](https://github.com/just-every/run-rattan/blob/v0.1.23/docs/agent-surface.md#page-through-cohort-outcomes).

No new migrations. Keep imports paused, isolate traffic and drain writers. Reconcile every native hold before retiring access. Compare uncertain effects with the original journal without replay. The copy inventory records 193 inherited files at their original Base revision. Check local edits before any future refresh.

For an isolated return, restore the signed v0.1.22 Worker with matching source and keys on the retained store. Keep schema, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations intact. Leave imports paused and writers closed. Omit cohortPage on .22. Verify Pause, Stop, withdrawn access and retained evidence on the supporting version before reopening.

## 0.1.22 · 2026-12-21

Managers can inspect the scopes and sponsor roles for all 51 Rattan tools in agent-surface.json. The local walkthrough follows a referral through a partial refund. Approval now checks the original authority through execution. A fresh token cannot revive an expired hold. Pending and refused calls withhold private facts.

Check visibleTo, then confirm the signed tools/list and current policy. Discovery does not grant decision or sales authority. Business issues for the owner only. A separately signed eligible roster admin needs both grants from rattan_company_scopes on one bearer. Partner access stays scoped to the contact. Only the named recipient can assent. See the [manager walkthrough](https://github.com/just-every/run-rattan/blob/v0.1.22/docs/agent-surface.md).

Pause imports and writes. Drain old writers. Reconcile each native hold separately before revoking the agent. Check the retained schema and apply missing 0051_agent_review_version.sql then 0052_agent_saved_authority.sql once. Legacy unbound holds cannot execute. Reconcile uncertain work against native evidence without replay.

For an isolated return, keep writes and imports closed. Restore the signed v0.1.21 Worker with its matching source and keys against the forward store. Keep migrations, revisions, reservations, audit, approvals, evidence, replay records and revocations. The older Worker cannot enforce the new authority checks. Verify Pause, Stop and withdrawn access on the upgraded Worker before reopening writes.

## 0.1.21 · 2026-12-20

Returning company agents can find affiliate and agency disputes on live sales without saved IDs. Each submission links back to its original sale, even when the displayed IDs are masked. A later decision is evidence of activity and does not establish resolution, entitlement or payment.

Grant rattan:claim:disputes separately and call rattan.claim.disputes with empty data. Business signs for the owner today. Pass nextOffset as data.offset with the page revision. Restart and renew approval on change. Each returned submission costs one sensitive record. With separate rattan:claim:read permission, pass only data.disputeRef to rattan.claim.explain. Never use a masked ID for lookup. Check history before acting. Discovery excludes billing reversals and grants no correction, contact or payout authority.

Isolate traffic, reconcile holds on v0.1.21 and pause agents. Restore the complete signed v0.1.20 Worker against the latest store and current keys. Preserve the journal, reservations, claims, decisions, evidence, grants, approvals, reviews, policy, usage, receipts, audit, replay history and revocations. Check Pause, Stop and withdrawn access before reopening. Use original sale IDs on v0.1.20. Discovery and disputeRef are unavailable there. No migration, rewind or replay.

## 0.1.20 · 2026-12-20

Returning company agents can find their own prepared handoffs without saved IDs. The read shows overdue work, outstanding contributions, changed plans and verified completions. An uncertain attempt stays tied to the original reservation, even after a plan change.

Grant rattan:handoff:cases separately and call rattan.handoff.cases with empty data. Business signs for the owner today. Continue with revision and data.offset from nextOffset. Restart on change and renew any approval. Each returned case costs one sensitive record. Use ordinary case IDs only with separately authorised tools. References beginning with ~ are for comparison only. Verify the original attempt only. This read grants no dispatch, reassignment, contact or financial authority.

Isolate traffic, reconcile all case holds on v0.1.20 and pause agents. Restore the complete signed v0.1.19 Worker against the latest store with current keys. Keep the journal, reservations, evidence, grants, approvals, reviews, policy, usage, receipts, audit, replay history and revocations. Check Pause, Stop and revoked access before reopening. The case list is unavailable on v0.1.19. No migration, rewind or repeat action is needed.

## 0.1.19 · 2026-12-20

Company agents can find agency introductions by submission date and see which have no recorded follow-through. The report distinguishes milestones, disputes, conflicting evidence and corrected CRM links. A repeated win leaves one introduction.

Use rattan.report.pipeline with separate rattan:report:pipeline consent. Business signs for the owner today. Supply data.start and optional data.end in UTC. Pass revision and nextOffset as revision and data.offset to continue. Restart on change and seek fresh approval for a changed page. Each returned introduction costs one sensitive record. Missing evidence does not establish inactivity or permission to contact anyone. No change to attribution, payouts or migrations.

Isolate traffic and reconcile pending pipeline approvals on v0.1.19 before downgrade. Pause agents and restore the complete v0.1.18 Worker with current keys and the latest store. Preserve grants, revocations, policy, reviews, approvals, usage, audit, replay, receipts and the full journal. The earlier release lacks this read. Check Stop and revocations before reopening.

## 0.1.18 · 2026-12-20

A company manager can find partner invitations by date and see recorded delivery, recipient assent, current membership and the first retained introduction. Count repeat offers separately and count each partner once across pages. Invitation links and contact details stay private.

Use rattan.report.recruitment with separate rattan:report:recruitment consent and data.start in UTC. Business signs for the owner today. Pass the returned revision and nextOffset as revision and data.offset on the next call. Each offer costs one sensitive record. Restart on a revision conflict. Delivery and prior agreements do not establish assent or permission to contact anyone. No changes to invitation handling, attribution, payouts or migrations.

Pause agents and isolate traffic. Restore the complete v0.1.17 Worker with current keys and the latest store. Keep grants, policy, revocations, decisions, approvals, reviews, usage, replay, receipts, audit and the journal. The earlier Worker lacks the recruitment read. Leave pending recruitment requests on hold and reconcile them on a supporting version before reopening.

## 0.1.17 · 2026-12-20

Reading one saved private programme draft now uses one sensitive record, however many partners the programme has. With a one-record allowance, adding a second partner no longer blocks the manager’s lookup. Wider reads keep their own measurements.

Use rattan.draft.read with rattan:draft:read and only the saved ID in data.id. Extra data fields were already invalid and now fail before a policy decision. Remove count hints and partner filters. Per-call and cumulative limits still apply. Resume an approved call with the original arguments and request state. No change to grants, approval rules, payouts or migrations.

To roll back, pause agent access and isolate traffic. Restore the complete v0.1.16 Worker with the current keys and latest store. Keep proposals, reviews, usage, policy, grants, revocations, approvals, replay, audit and the journal intact. Fresh reads again count the partner roster. Check pending decisions and limits before reopening. Do not widen allowances or reset counters.

## 0.1.16 · 2026-12-20

Managers can count first paying customers across offerings, separate repeats from CRM wins and follow refunds beyond a referral period. After a USD 100 sale at 20% and a USD 25 refund, credit returned to the original agency now shows one sale, USD 75 basis and USD 15 commission. A full refund keeps the historical first buyer with zero basis and commission.

In Reports, set all three UTC dates. For rattan.report.run and rattan.report.export use rattan:report:read with mode, start, end and outcomesThrough. Check coverage and unresolved entries. Current decisions and late evidence can restate observed USD outcomes. Partner finance must supply its own partnerId and cannot see company firsts. Business signs for the owner today. Independent explanations require rattan:claim:read and rattan:commission:read respectively. No changes to authority, allocation, payouts or migrations.

Before rollback, isolate traffic and enable Business Stop. Restore the complete v0.1.15 Worker with current keys and the latest stores. Preserve decisions, revocations, grants, usage, replay, audit, receipts and the full journal. Omit outcomesThrough. Quarantine returning credit from reporting and settlement because the prior build can show zero basis beside valid commission. Recheck original decisions and signed lines on the corrected build before reopening. Never repost or repeat a payment.

## 0.1.15 · 2026-12-20

An agent with a separate rattan:payout:inspect grant can privately inspect one verified payout statement. Three inspections of a USD 15 batch use three sensitive records, even with sending and money movement blocked. Inspection sends nothing, moves no funds and leaves settlement unchanged. Approvals and reviews now show 1500 USD cents as USD 15.00.

Access change. Business signs for the owner today. Existing rattan:payout:manage grants still cover preparation and receipt recording but cannot export. Grant inspection explicitly only where authorised. Call rattan.payout.export with the original batch ID, current revision and a fresh key. Check mode, evidence revision and receipts. Replay the identical call only for a lost reply. Earlier decisions retain their policy facts and usage. Reconcile outstanding approvals and request fresh decisions. No migration.

Before reverting, pause exports, enable Business Stop and isolate agent traffic. Revoke inspection grants and reconcile old management grants and pending decisions. Restore the complete v0.1.14 Worker with current keys and the latest store. Preserve revisions, receipts, grants, revocations, policy, decisions, audit, replay and usage. Keep exports paused. Management grants again permit export under sensitive, external and full batch money rules. Old captions can show 1,500 USD for USD 15.00. Verify statements and attempts in finance before reopening on the corrected build. Never repeat a transfer.

## 0.1.14 · 2026-12-20

An authorised company agent can export instructions for one verified payout batch. A USD 15 batch counts as 1500 cents even after an unrelated USD 120 sale. Export sends nothing, moves no money and leaves paid status unchanged.

Business signs for the owner today. Use the original batch ID, current revision and a fresh key. Check the mode, USD cents, evidence revision and prior attempts. Sensitive and external rules still apply. Each fresh export counts the full batch even after partial settlement. Replay a lost response with the same arguments and key. Recheck held decisions after upgrade. No new migration.

Before returning to v0.1.13, enable Business Stop and isolate agent traffic. Keep exports paused on that version because unrelated sales affect its limits. Restore the complete previous Worker with the latest store and keys. Preserve revisions, receipts, decisions, grants, revocations, audit, replay and daily usage. Reconcile pending work before resuming on the corrected build. Never repeat a transfer.

## 0.1.13 · 2026-12-20

When the owner’s agent records an external payout receipt, policy measures the full prepared batch. A USD 15 batch counts as USD 15 even after unrelated live, test or shadow sales. Recording evidence never authorises or initiates payment.

Business signs for the owner today. Verify the original batch and transfer in finance. Record only newly settled gross USD cents and report any known fee separately. Each admitted update, including a partial or pending outcome, counts the whole batch toward the daily limit. Replay a lost response with the same arguments and key. If evidence changes, inspect the batch and obtain a fresh decision. No new migration.

Before returning to v0.1.12, enable Business Stop and isolate agent traffic. Restore the complete previous Worker on the latest store with the same keys. Retain approvals, audit history, grants, revocations, replay records, usage, revisions and receipts. Check pending work and reconcile balances. Keep receipt recording paused on v0.1.12 because its policy calculation includes unrelated sales. Never repeat a transfer.

## 0.1.12 · 2026-12-20

Agents can discover and run programme work under the sponsor’s current grants. Business signs for the owner today. A separately signed roster admin needs the primary and the exact operation scope on one fresh bearer. A computer identity or an extra scope alone grants no staff access.

Refresh the recorded agent door and Rattan together. Agents can follow tool-list changes and find older approvals and reviews. Shadow closes accept longer attribution windows, and price mappings accumulate across bounded batches. No new migration.

Keep recipient assent, partner disputes and the owner’s decisions separate. Verify CRM identity, account and offering independently. Re-read current links after a correction or lost acknowledgement. A replay is historical. Retiring a bearer leaves pending work in place. Withdraw consent or revoke the agent and check held decisions.

To return to 0.1.11, enable Business Stop and isolate agent traffic. Restore the complete previous build with the latest stores and keys. Keep grants, retirements, audit, approvals, receipts and settlement history. Check pending work before resuming. Earlier discovery can list unavailable tools and does not support delegation. Never repeat delivery or settlement.

## 0.1.11 · 2026-12-20

This maintenance release updates the app and mail dependencies, including Vite, Babel’s semver dependency, Hono, Seroval, Undici and Zod. It keeps rer 0.2.248 and the existing claim, commission and settlement rules.

Rebuild from the frozen lock. The mail copy now has a recorded Base source and its own refreshed lock. No new migration or delivery is required.

To return to 0.1.10, enable Business Stop, switch back with the current store intact and check claim history, current CRM links and settlement balances before resuming. Never redeliver or repeat a settlement.

## 0.1.10 · 2026-12-20

Owners can now inspect a referral’s current CRM link and history, withdraw a wrong link and record a verified replacement. The timeline distinguishes previous links and withdrawals from the current link. Qualification, credit, commission and settlement stay intact.

Use a fresh owner call to rattan.claim.read_crm with data.claimId before acting and after every write or lost acknowledgement. A replayed write is a historical receipt. Follow docs/programme.md for withdrawal and correction with rattan.claim.link_crm. The authorised host must approve delivery and independently verify the upstream record. Never infer contact permission or redeliver automatically.

No new migration. Before returning to 0.1.9, enable Business Stop and isolate old readers, including the UI and cached packets. Old lookups can replay obsolete links or contact details. Keep the latest store with all claims, withdrawal markers, revisions, history, grants and receipts. Resume only on a compatible build after checking current links and history. Never repeat settlement.

## 0.1.9 · 2026-12-20

Partner statements now link each credit correction to the entry it reverses, even when a refund came first. Reports and CSV exports check fully withheld batches against the ledger at preparation time. Later refunds leave valid holds intact. Missing or inconsistent evidence flags the batch for review, and unsupported receipts add nothing to settled balances.

No new migration. To undo, return to 0.1.8 on the same stores. Keep the programme book, retained revisions, migration ledger, grants and original settlement receipts. Earlier reports may flag valid holds. Never repeat a settlement.

## 0.1.8 · 2026-12-20

Partner finance contacts with detailed statements can find the sale behind their own unsuccessful claim and dispute it. After an owner corrects the decision, each partner can see how the correction affected their balance. A settled collection stays reserved and cannot fund another payout.

No new migration. To undo, return to 0.1.7 on the same stores. Keep the programme book, migration ledger, grants, correction history and settlement receipts. Do not repeat a settlement.

## 0.1.7 · 2026-12-20

Reports and CSV exports now count consented referral clicks and qualified claims for each partner. Agents can record verified clicks before checkout. Refusals explain what happened and how to proceed.

No new migration. Keep the programme book, grants and settlement history. To put back, return to 0.1.6 on the same stores. Earlier reports ignore the new click records. Never repeat an uncertain settlement.

## 0.1.6 · 2026-12-20

An agent can run an introduction against an affiliate code to a ruling that gives the losing claim's reason, with commission, refund, one batch and a partner statement showing settled and outstanding balances; owner refusals carry the reason.

## 0.1.5 · 2026-12-15

Trace each sale from the first claim through refunds and recorded settlements. Search statements, compare claims, preview the partner view and download a CSV. New guides cover shadow closes, payouts and moving a programme.

## 0.1.4 · 2026-12-14

In Statements, see which introduction earned a commission and whether refunds reduced it or offset it in full. Expand the sale to check each amount and reference.

## 0.1.3 · 2026-12-14

When partners share a name, choose the membership ID in Statements and check that the same ID appears in the heading. Partners with unique names still appear by name alone.

## Run site · Unreleased

The homepage explains why an introduction earned credit over a checkout code and how a $25 refund reduced commission from $20 to $15. A separate statement shows how held earnings count toward the outstanding balance. Use Run Rattan to open the installation choices.

## 0.1.2 · 2026-12-14

Open Programme drafts from Statements to compare hold periods and payment schedules. Each proposal shows its first unresolved term. Open its source to see every saved reason, including missing amounts behind a missing hold period.

A missing bounty or minimum is now distinct from a supplied zero. If the currency was rejected, the original inputs remain visible without a USD interpretation. Ask for a fresh preview and save changes under a new ID to keep the original proposal.

## 0.1.1

Save a private partner programme proposal before agreeing terms. Reopen it by ID or review assumptions and unresolved terms in Programme drafts. Agent writes recheck current authority when saving each revision.

## 0.1.0

Reconcile agency introductions and affiliate claims against collected USD sales. Open the partner statement to trace credit, partial refund adjustments and outstanding amounts. Prepare batches and record external evidence without initiating a transfer.
