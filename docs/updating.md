# Update Rattan

One page for a jump over any number of versions, forward and back. Find the version you run in `package.json`. Take every row whose version is newer than yours, from the top of each table down. The [changelog](../CHANGELOG.md) holds the full text of each version.

Three things matter most:

- **Answer waiting requests before the update.** The update ends the ones left over or lets them run nothing, and nobody is told.
- **After going back, count on the agent standing still until the owner sends the company policy again**, by pressing Pause in the Business and lifting it, or by saving the policy. A return to v0.1.21 or earlier always needs it. From v0.1.35 to v0.1.34 the agent went on without it in our trial.
- **The way back is the older version on the same store.** It keeps what was recorded since. If the store itself has to go back, use the restore point, within the days Cloudflare keeps it. Everything recorded after that point is then gone. The saved copy is a way back only when none of its lines is too long, which [the runbook](../OPERATIONS.md#back-up-the-deployed-database) shows how to check.

The jump from v0.1.20 to v0.1.33 was tried in one step on a local store with a month of invented records, forward, back and forward again. Partners, balances, paid statements, links, open invitations and sign-ins came through. Going back was also tried to v0.1.29, v0.1.28 and v0.1.22, and from v0.1.35 to v0.1.34 and forward again. Local trials also went from v0.1.35 to v0.1.36, back and forward again with an active programme and one already returned. From v0.1.37 to v0.1.38, back and forward again, local trials covered refunds before and after a payment, open statements and a shadow close. From v0.1.38 to v0.1.39 and back, one invented list of materials was read from local files. v0.1.39 and v0.1.40 were given the same invented shadow records, each on a store of its own, and posted the same entries. v0.1.40 and v0.1.41 gave the same entries and totals for the same invented refunds, and one set of these records was read by v0.1.41, corrected on v0.1.40 and read again by v0.1.41. The same was done from v0.1.42 to v0.1.41 and forward again. Those trials ran the commands without the app. A hosted copy has not been tried.

## Before you start

1. **Ask the owner to answer the requests that wait** under **Agents**. Do it before you stop anything. On v0.1.34 or earlier a yes that records something ends the other requests, so the agent asks those again.
2. [Back up the deployed database](../OPERATIONS.md#back-up-the-deployed-database) and note the restore point. On your own computer run `rer export`.
3. Finish or note each payout that was sent to the bank and has no answer yet. It stays reserved.
4. Close writes. Stop imports and the agent, and let running calls end. Stripe sends a payment notice again when it gets no answer, and a repeated notice counts once.

## Update

Merge the newest release into your own branch, install with the frozen lockfile and deploy. No version in between has to run. `rer deploy` applies the missing migrations in order before the new version answers. On your own computer `rer preview` or `rer dev` does it.

| Came in | Migrations |
| --- | --- |
| v0.1.22 | `0051_agent_review_version.sql`, `0052_agent_saved_authority.sql` |
| v0.1.33 | `0053_agent_standing_approvals.sql` |

Then open a partner statement at `/app`, a partner’s link and one call of the agent. `/health` answers 200 even when the records cannot be read, so it proves nothing here. Have the agent list its tools again.

## What changes when you pass a version

| Came in | What is different afterwards | Who acts |
| --- | --- | --- |
| v0.1.21 | Finding disputes needs the new grant `rattan:claim:disputes`. Everything else runs on the grants you have. | Owner, only if wanted |
| v0.1.22 | Requests asked on v0.1.21 or earlier close as refused at the update. No yes and no No is possible. The agent repeats the same call and gets a new request. | Agent |
| v0.1.24, v0.1.25 | Half-read cohort reports and their continuations are void. Read them again. | Agent |
| v0.1.25 | The agent is locked out unless the settings and the policy signed by the Business name the same installation. | Agent checks one call |
| v0.1.26 | The owner can give a partner sign-in access from an open offer. Nobody gets it by the update. | Owner |
| v0.1.27 | Corrected amounts count towards the company’s money limit, so a rule with a limit can ask or refuse earlier. | Agent |
| v0.1.28 | Write tools refuse fields they do not know. Check saved calls against the tool list. | Agent |
| v0.1.28 | A move from another tool that you activated earlier recorded the cutover only, and stays that way. Its old unpaid balances are in no statement. They cannot be brought in for a partner that Rattan was to pay. | Owner pays them by hand and keeps the bank’s line |
| v0.1.29 | Each change is saved as what changed. This is the step that makes going back harder, see below. | Nobody |
| v0.1.30 | A request asked from here on waits up to 30 days, or as long as your policy says. Before, it ended with the agent’s key after about five minutes. | Owner |
| v0.1.31 | A grant for `rattan.partner.set_membership` now also covers a change of a partner’s level, which changes what the partner earns. | Owner checks who holds it |
| v0.1.32 | Under terms that put codes first, a code used at checkout now wins over another partner’s earlier link. Sales already decided stay. The report names those that would differ as `stale_credit_decision`. | Agent looks, owner decides |
| v0.1.33 | A request for the owner’s yes reaches the owner’s Today when the agent passes `business_request` on to the Business. | Agent |
| v0.1.34 | An introduction that a partner enters itself counts from when it was entered. Earlier decisions stand until they are made again. | Agent looks under **Look once, after the update** in the [changelog](../CHANGELOG.md#0134--2026-12-23), owner decides |
| v0.1.34 | A payout waits while a refund or dispute of that partner is not counted. The reason names the call that clears it. | Agent |
| v0.1.35 | A request stays open while other entries are made, and ends only when a yes would do something else. An introduction recorded under affiliate terms and a checkout with a link nobody issued are refused. An existing grant for `rattan.partner.set_membership` now also covers whether a partner who left earns on later payments. | Agent, and the owner checks who holds that grant |
| v0.1.36 | Links and codes follow accepted terms for each product. A programme returned on v0.1.35 needs another call to close later links and recover the lists. | Agent follows the checks below with the owner before paying |
| v0.1.37 | An unclear send or save reads as unclear, with `uncertain: true`. Sending the same sign-in form again mails nobody twice. | Agent records an offer’s delivery as `unknown` before it sends |
| v0.1.38 | Under `manual-review` terms a refund after payment waits for the company and no longer comes off the next payout. An unpaid statement that deducted one offers nothing. The report names deductions already made. | Agent follows the checks below, owner decides with the partner |
| v0.1.39 | Expired or unsupported wording in a partner’s kit reads `null`, and each material shows `publishedAt`. The newest version by date counts, also in a list edited by hand. | Agent checks what reads the text and compares the packs in use |
| v0.1.40 | The owner’s shadow statement and its preview show corrected and withdrawn refunds before they post, and say when the sale basis needs reconciliation. The offline materials guide checks text apart from files. | Agent reconciles before anybody uses a shadow figure |
| v0.1.41 | Four reads name refunds that may be one return under two IDs, in `refundNotices`. Both still count. | Agent compares each pair with billing before anybody uses a figure |
| v0.1.42 | The company’s `rattan.report.run` always says in `refundCheck` which refunds it compared and whether it compared references. Figures, partner finance and the CSV are the same. | Agent does the checks below before anybody ranks or pays partners |
| v0.1.43 | The company’s report for one partner shows posted commission on sales with repeated refund amounts. References stay withheld. Product facts in the partner kit keep their paragraph breaks. | Agent checks all refunds against billing and holds disputed payouts |

An update sends no message to partners or customers, pays nothing and posts no commission. Commission that comes out of its hold later does so on the agreed day, as before.

### From v0.1.35 to v0.1.36

There is no new migration or grant. Keep the pinned tools and lockfile. Have the owner decide outstanding requests before the switch, including a pending return. Save the four original return fields and the transfer references privately. After updating, refresh the tool list and do these checks before the next payment.

1. For a programme still here, check active affiliates whose only links were hosted by the old tool. [Issue any missing replacements](move-in.md#4-run-the-next-week) now. A later link cannot prove an earlier checkout. Compare refunds already deducted from a later transfer with its settlement rows before deducting anything.
2. [Check both products](programme.md#check-earlier-credit-across-two-products) for partners who changed terms. Publication alone leaves even new sales on the prior agreement. Look for missed credit, then run `rattan.tracking.inspect` on verified checkouts, `rattan.claim.resolve` for the affected sales and renewals and `rattan.commission.reconcile`. Check the amounts against earlier settlements.
3. For a programme **already returned** on v0.1.35, [repeat the return](move-in.md#go-back) with the same `migrationId`, `rollbackCutoff`, `rollbackEvidence` and `fundingEvidence`. Use the current `revision` and a new `idempotency_key`. This expires later links and codes at the original cutoff. Check the owner’s answer, then use the fresh `sinceCutover` lists. Keep leavers inactive, suppress mail and hold every unconfirmed transfer on both sides, even when included in `owed`. Check sales since the cutoff for credit recorded in both tools. Settle discrepancies with the owner before allowing one side to pay.

### From v0.1.37 to v0.1.38

There is no new migration, tool or grant. Do this before the next payout, for each mode you use.

1. **List the refunds.** Run `rattan.report.run({mode: "live"})`. Under `exceptions`, `refund_manual_review` names a refund that is held, and `refund_manual_review_offset` one that a settled batch already took off, with its `batchId`. Without an entry, Rattan knows of no such refund. That does not show that billing is complete.
2. **Close open statements that took one off.** `rattan.payout.export` shows such a v0.1.37 statement with `stale: true` and `availableToSubmitCents: 0`, and its reservation blocks a new one. Ask finance.
   - Money left: record the real outcome on that batch. Once settled, it is listed as a past deduction.
   - Nothing left and nothing will: record `failed` with zero cents, then call `rattan.payout.prepare` with a new ID. It offers the amount without the deduction.
   - Finance is unsure: leave it reserved.
3. **Review each refund with the partner**, as in [the guide](programme.md#review-a-refund-after-the-partner-was-paid). Past deductions stay as they are.
4. **Check shadow closes** for [a refund under two IDs](programme.md#check-a-later-refund).

### From v0.1.38 to v0.1.39

There is no new migration, tool or grant. Stored materials stay as they are.

1. **Check what reads the text.** `rattan.portal.read_partner_view` returns `text: null` for a material with `issues`, where v0.1.38 returned the old wording. A script that expects a string there can fail. `publishedAt` is new. The partner’s own page already showed the reason instead of the wording and looks the same.
2. **Compare the packs in use** with [the kit of each partner](programme.md#check-which-materials-are-still-usable). An agent could read expired wording before and may have passed it on.
3. **Check lists edited by hand** with [the offline exercise](../MATERIALS.md). One that v0.1.38 read can now stop because a version stands there twice with different contents.

### From v0.1.39 to v0.1.40

There is no new migration, tool or grant. No entry, balance or payment changes.

1. **Open the shadow statements in use.** Where a sale says `Sale basis needs reconciliation`, a refund was recorded, corrected or withdrawn and the commission is not posted yet. This was so before the update, but the statement on v0.1.39 did not say it. [Check the refunds and post](programme.md#read-a-corrected-refund-before-it-posts) before you use a figure.
2. **Look for one refund under two IDs.** Both now stand under **Refunds on file**. Rattan counts both, and v0.1.40 gives no warning.
3. **Check packs again** that were checked with the v0.1.39 [offline exercise](../MATERIALS.md). Compare facts and suggested wording by hand, on the list you know to be complete.

### From v0.1.40 to v0.1.41

There is no new migration, tool or grant. No entry, balance or payment changes. Do this before you pass on a commission figure or prepare a payout.

1. **Read `rattan.source.inspect({})`** without `sourceId`. If `refundNotices` is there, read on with `offset` until you have as many notices as `total` says. No `refundNotices` means that nothing looked alike, not that no refund stands there twice.
2. **[Compare each pair with billing](programme.md#check-refunds-that-may-be-one-return).** Some of these refunds may have lowered commission long ago. Leave two real returns and unclear ones as they are.
3. **After a withdrawal, post the difference.** The notice is gone before that.

### From v0.1.41 to v0.1.42

There is no new migration, tool or grant. No entry, balance or payment changes. A script that compares whole company reports finds one more field, `refundCheck`. Do this before you rank or pay partners.

1. **Look again at rankings made on v0.1.41** from reports with `partnerId` or `outcomesThrough`. Those reports compared refund times only and did not say so. Hold these figures until steps 2 to 4 are done.
2. **Read every page of `rattan.source.inspect({})`** without `sourceId`, `from` or `to`, using `offset`. It covers all modes and compares references too.
3. **Read `rattan.commission.explain({saleId})` for each sale behind the figures**, also without a notice. `lines` is posted, `pending` is not.
4. **[Compare both IDs with billing](programme.md#check-refunds-that-may-be-one-return)**: references, UTC dates and amounts. Leave two real returns and unclear ones as they are, and go on holding each disputed figure.

### From v0.1.42 to v0.1.43

There is no new migration, tool or grant. Accounting, attribution and payout eligibility are unchanged. Allow for an optional `refundCheck.referenceReview` in company reports filtered by `partnerId`. Recheck any rankings or payouts based on those reports.

1. **Recover the full list.** The report shows up to 10 groups and five IDs per group. Group all positive `refund` facts with `inPeriod: true` by `saleId` and `cents`. Count a sale only once, even if it appears in several groups or timing notices. No count proves that a return happened twice.
2. **Read every page of `rattan.source.inspect({})` without filters.** When `refundNotices` is present, advance `offset` by `refundNotices.items.length` until you reach `refundNotices.total`. Match the mode, sale and refund IDs. A source notice and a partner review use different rules, so their totals can differ.
3. **Read `rattan.commission.explain({saleId})` for every sale behind the figures**, including sales without a warning. Compare the refund facts with the original billing records by ID, reference, UTC time and amount. Check posted `lines` and `pending` separately. [Correct only a confirmed mistake](programme.md#check-refunds-that-may-be-one-return). Leave uncertain entries unchanged and hold disputed payouts.

## Go back

A version’s own undo note covers one step only. Over several versions do this, in this order. Putting a Worker of v0.1.28 or earlier back alone is **not enough** once v0.1.29 or later has recorded anything: every page, partner link and payment notice then fails until step 3 is done. Nothing is overwritten by that.

1. While the newer version still runs, have the owner answer every waiting request, and [export each statement](programme.md#export-one-prepared-batch) prepared since the update. A yes given after the return runs nothing.

   **Before restoring signed v0.1.35**, save the latest return lists and withdraw every outstanding offer for returned programmes, including offers to new partners and those shown as `revoked` only because of the return. Use `rattan.partner.invite` with `{id, withdraw: true, evidence}` for each, then verify `withdrawn` with `rattan.partner.read`. Otherwise v0.1.35 can reopen them. Keep transfers with unknown outcomes reserved. Undoing the software does not reverse a programme return.

   **Before restoring signed v0.1.37, freeze payouts.** Rattan has no switch for this. Press Pause in the Business or take `rattan:payout:manage` from every agent, and tell whoever pays in finance. Save `rattan.report.export` and [export each statement](programme.md#export-one-prepared-batch) with a refund under `withheld`, because v0.1.37 refuses to open one, paid or not. Keep the freeze until you are back on v0.1.38.

   **Before restoring signed v0.1.38, pause the handing out of materials.** Rattan has no switch for this and sends none itself. Tell everybody who gives partners packs, and take `rattan:portal:manage` from every agent. Save `rattan.portal.read_partner_view` for each partner while v0.1.39 still runs. Partners can go on opening their own page.

   **Before restoring signed v0.1.39, stop handing out shadow figures and material packs.** Rattan has no switch for this and sends neither. Tell everybody who passes them on. While v0.1.40 still runs, save each shadow statement in use and `rattan.commission.preview({})`, and keep a copy of `MATERIALS.md`.

   **Before restoring signed v0.1.40, pause commission figures.** Rattan has no switch for this. Tell everybody who passes them on, and prepare no payout. While v0.1.41 still runs, save every page of `refundNotices` from `rattan.source.inspect({})` and `rattan.commission.preview({})`, with what you found out about each pair.

   **Before restoring signed v0.1.41, pause commission figures and payouts.** Rattan has no switch for this. Tell everybody who passes figures on, and prepare no payout. While v0.1.42 still runs, save `refundCheck` and `refundNotices` from each company report in use, every page of `rattan.source.inspect({})` and `rattan.commission.preview({})`, with what you found out about each pair.

   **Before restoring signed v0.1.42, pause commission reporting and payouts.** Tell everyone who uses the figures. Save the filtered reports with their facts, reviews and notices, each source page and the commission explanations with your billing checks.
2. Close writes, drain old writers and note a restore point.
3. **Going to v0.1.28 or earlier:** run `scripts/whole-programme.mjs` from the newer checkout, before you leave it. Its first lines give the three commands. On your own computer use `--local` in place of `--remote`. It adds one revision that older versions can read and changes none. It works while the whole programme is under 2,000,000 bytes. Past that, only the backup from before the update goes back, without anything recorded since.
4. Install the signed old version with matching source and the same keys on the same store. Leave the schema, migration journal, revisions, policy, approvals, reviews, reservations, usage, audit, evidence, receipts, replay records and revocations in place. Never replay an approval or reset usage.
5. **Going to v0.1.21 or earlier:** the old version refuses to renew the policy that the newer one stored (`policy_stale`), and the agent stops within five minutes. The owner presses Pause in the Business and then lifts it, or saves the policy again. A newer signature works at once.
6. Check a statement, a working partner link, Pause, Stop, withdrawal and settlement evidence before any separately authorised reopening. A returned link can give **404** on v0.1.35. Check the old tool’s routes and keep its partners out of Rattan payouts.

| Going back past | What the old version cannot do with work done since |
| --- | --- |
| [v0.1.43](../CHANGELOG.md#0143--2026-12-29) | Show `referenceReview` in the company’s report for one partner. Timing notices remain. Product facts lose their displayed paragraph breaks. |
| [v0.1.42](../CHANGELOG.md#0142--2026-12-27) | Say in the company’s report which refunds were compared and that references were left out. It counts the same and still gives `refundNotices`. Rank and pay nobody until the check below is done. |
| [v0.1.41](../CHANGELOG.md#0141--2026-12-27) | Name refunds that may be one return under two IDs. It counts them the same and says nothing. Pass on no commission figure until the check below is done. |
| [v0.1.40](../CHANGELOG.md#0140--2026-12-27) | Show on a shadow statement, before it posts, that a refund was recorded, corrected or withdrawn. The balance is the posted one, as on v0.1.40. The materials guide is the old one, which calls a listed fact missing. Hand out nothing until the check below is done. |
| [v0.1.39](../CHANGELOG.md#0139--2026-12-27) | Withhold expired or unsupported wording: the agent reads it again beside its `issues`. In a list edited by hand the last row counts, whatever its date, so replaced or withdrawn items can look usable, and a version with two contents gives no error. Hand out nothing until the check below is done. |
| [v0.1.38](../CHANGELOG.md#0138--2026-12-27) | Hold a refund for review or name one already deducted. It takes open reviews off the next payout, and offers an unpaid statement with an old deduction again. Prepare no payout and start no transfer. Record only a transfer that already left. Do the checks below before you resume. |
| [v0.1.37](../CHANGELOG.md#0137--2026-12-25) | Say that a send or save is unclear. It can say refused after a save that worked, and the same sign-in form sent again mails the partner again. Check the record before repeating anything. |
| [v0.1.36](../CHANGELOG.md#0136--2026-12-24) | Keep accepted versions separate across products or close offers on return. Avoid issuing links or invitations for returned partners. Do not resolve multi-product or changed-terms claims there. Hold affected postings and payouts until back on v0.1.36, then repeat the credit and return checks above for activity in between. |
| [v0.1.35](../CHANGELOG.md#0135--2026-12-23) | Know that later payments earn a partner who left nothing, that a checkout was corrected, or the terms with an introduction, then a code, then a link. For those partners and sales, and for a payment recorded again or added later, do not run `rattan.claim.resolve`, `rattan.commission.reconcile` or `rattan.payout.prepare`. Export a payment that was recorded with `paid` before its waiting time was over. After you return to v0.1.35, run `rattan.tracking.inspect`, `rattan.claim.resolve` and `rattan.commission.reconcile` for the sales recorded meanwhile. |
| [v0.1.34](../CHANGELOG.md#0134--2026-12-23) | Hold a payout for a refund or dispute that is not counted, name a payment recorded twice, or count a partner’s own introduction from when it was entered. Prepare no payout and do not run `rattan.claim.resolve`. |
| [v0.1.33](../CHANGELOG.md#0133--2026-12-23) | Tell the owner about a new request. Look at **Agents** yourself. |
| [v0.1.32](../CHANGELOG.md#0132--2026-12-23) | Keep a sale credited to a code over a link. Do not run `rattan.claim.resolve` for those customers. |
| [v0.1.31](../CHANGELOG.md#0131--2026-12-23) | Know a partner’s change of level or a returned transfer. While such a partner has customers, do not resolve claims, reconcile commissions or prepare payouts. |
| [v0.1.30](../CHANGELOG.md#0130--2026-12-22) | Accept keys longer than 900 seconds, or keep a request open for longer than its key. |
| [v0.1.29](../CHANGELOG.md#0129--2026-12-22) | Read the records without step 3. Export a statement prepared since. It still records its payment. |
| [v0.1.28](../CHANGELOG.md#0128--2026-12-22) | Pay out a partner who moved in with an unpaid balance, or know who asked not to be contacted. Invite no moved partner. |
| [v0.1.27](../CHANGELOG.md#0127--2026-12-22) | Record or withdraw a refusal of credit, or explain a corrected amount. |
| [v0.1.26](../CHANGELOG.md#0126--2026-12-21) | Show who was given sign-in access. They keep it until the owner turns it off. |
| [v0.1.25](../CHANGELOG.md#0125--2026-12-21), [v0.1.22](../CHANGELOG.md#0122--2026-12-21) | Check a saved approval as strictly. Leave none open. |

**On signed v0.1.42 after v0.1.43**, keep the current store with every record and setting intact. Keep reporting and payouts paused while you repeat the three refund checks above by hand. Compare with the saved results. The new partner warnings disappear even when a second deduction remains. Never undo a correction or replay a payment to reverse this update. Keep disputed payouts on hold.

**On v0.1.41 after v0.1.42**, before anybody ranks or pays partners:

1. Keep every refund, correction and entry.
2. Treat every report with `partnerId` or `outcomesThrough` as checked for timing only, up to its `cutoff`. It no longer says so.
3. Read every page of `rattan.source.inspect({})` without filters and compare it with the results you saved. Read `rattan.commission.explain({saleId})` for each sale behind the figures and compare open pairs with the billing tool.
4. Run `rattan.commission.preview({})`. If a withdrawn refund still has a difference there, post it with `rattan.commission.reconcile({})`.
5. Hold the figures of every unclear pair. Lift the pause for the rest.

**On v0.1.40 after v0.1.41**, before anybody passes on a commission figure:

1. Keep every refund, correction and entry. The missing warning does not mean that a pair is settled.
2. Go through the notices you saved. Compare open pairs with the billing tool, using `rattan.commission.explain({saleId})`.
3. For refunds recorded since the return, compare the refunds on that sale by hand.
4. Run `rattan.commission.preview({})`. If a withdrawn refund still has a difference there, post it with `rattan.commission.reconcile({})`.
5. Hold the figures of every unclear pair. Lift the pause for the rest.

**On v0.1.39 after v0.1.40**, before anybody passes on a shadow figure or a pack:

1. Keep every refund, correction and entry. Do not enter a refund again because the statement does not show it, and do not reverse a correction.
2. Run `rattan.commission.preview({})`. If it lists a difference for a sale, the statement is not up to date. Read `rattan.commission.explain({saleId})`, compare the refunds with the billing tool and post with `rattan.commission.reconcile({})`.
3. Compare each statement with the one you saved. The posted entries from before the return may not differ.
4. Check packs with the copy of the v0.1.40 materials guide. The reader itself is the same.
5. Settle differences, then hand out again.

**On v0.1.38 after v0.1.39**, look through superseded copies by hand before anybody gets a pack:

1. Compare each item with the view you saved, by kind, `id` and version. v0.1.38 shows no dates.
2. Leave out everything with an entry in `issues`, even where v0.1.38 shows its text.
3. Set aside every copy with another version than the saved view. If you published something since, compare with that publication.
4. Do not rely on v0.1.38 for a list edited by hand. Check that list on v0.1.39.
5. Back on v0.1.39, read each view again and compare it with the packs handed out in between. Then lift the pause.

**Back on v0.1.38 after v0.1.37**, keep payouts frozen until this is done:

1. Compare sales, refunds, commission entries, receipts and batches with the report you saved. Nothing recorded before the return may differ.
2. Compare each `refund_manual_review` and `refund_manual_review_offset` with it. A refund that moved from the first to the second was deducted by a payout made in between.
3. Open every batch prepared in between, and check with finance whether money left for it.
4. Go through the owner’s decisions on refunds and the credit decisions made meanwhile. Rattan does not know what you agreed.
5. Settle differences with the partner, then lift the freeze. A held statement from before the return opens again and keeps its amount.

Payments, refunds, partners, paid statements and links recorded since the update stay. To go forward again, update as above. No conversion is needed, and the statements the old version could not export can be exported again.

## Only the owner

- Answers waiting requests, before the update and before going back.
- Sends the company policy again after going back, when the agent stands still.
- Gives a new grant, if the company wants the tool behind it.
- Pays old balances of an earlier move by hand, and makes every other payment. Rattan moves no money.
