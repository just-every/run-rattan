# Coming from PartnerStack: one company, one month

Not for merge. An invented payroll-software firm, Pennyfold Payroll, left PartnerStack for Rattan on 4 January 2027 and lived on it until 31 January. It has 14 reseller agencies and three reward levels. All people, companies and amounts are invented.

**Outcome.** The company got from its old records to money in its agencies' bank accounts. No sale or payment was missed, doubled or lost in a way that changes what an agency is owed. At month-end Rattan said $11,204.35, and so did the table worked out by hand beforehand.

This is one company. It shows ways a move can go, not a rate.

## What was real and what was not

- **Real:** Rattan itself, built from this branch and run on its own local store, its signed agent tools, its public guides, and its pages in a real browser at phone and desktop width.
- **Stand-ins at the network edge:** mail, bank, billing tool, PartnerStack, the calendar and the signer that a hosted connection to an agent would be.
- **The company's agent** had never seen Rattan. It got the company's facts, the old files, the public repository address and the owner's sentences.
- **Connecting it** needed a local step that the guides do not offer (see "Still open", 1).

### PartnerStack's shapes: read and assumed

PartnerStack's own site refused to load from here, so its pages were read only as search extracts, together with the public connector definition of Airbyte for its API.

- **Read:** base address and list endpoints of API v2, the `starting_after` cursor, times in epoch milliseconds, amounts in cents, reward statuses, CSV exports sent as a link by e-mail, seven days to review an invoice, charge on the 7th, payment around the 13th, $5 as the smallest withdrawal, prices not published.
- **Assumed:** the level that applies is the one on the day the customer pays; refunds arrive as negative transactions and rewards; the lists hold no links and no history of levels; the exact shape of nested records and of the invoice; what happens to a payout that fails; the price of $1,000 a month plus 3%.

## Facts for a page "Coming from PartnerStack"

### Steps of the move

1. Export customers, partnerships, groups, deals, transactions, rewards and invoices. Type the links from the dashboard. Get the payments from your billing tool as well.
2. Write down what the lists do not hold: who changed level and when, who left, who wants no e-mail, refunds PartnerStack never heard of, rewards promised outside a sale.
3. Ask your agent for a trial move. It shows what matches, what stays out and why. Nothing goes live.
4. Agree the last day PartnerStack covers. Let it make its last run, and switch off every later one.
5. Publish the terms, one version per level. Then the agent goes live and compares every total with PartnerStack.
6. When PartnerStack confirms its last run, record each payment, including any that failed.
7. Invite partners once Rattan has its own web address. Until then, send statements by e-mail.
8. Each week: enter the billing list, settle new introductions. Each month: get the list, pay at the bank, record what the bank shows, send statements.

### What does not come along

- Links on PartnerStack's own address, and the people who clicked but have not bought yet.
- Partners' sign-ins and bank details.
- Partners who left, with their customers and what they were paid. They stay in the old files.
- Rewards without a customer payment, such as a thank-you or a webinar fee.
- Deals that were already lost.
- PartnerStack's own fees.

### What only the owner can do

- Give PartnerStack notice in time, and stop its later runs.
- Publish the terms and give partners access.
- Decide disputed introductions, and exceptions such as a refund a partner may keep.
- Send the money. Rattan never moves any.
- Look at the bank after paying. In this month it held a payment with two digits swapped and a transfer that came back.

### Minutes

- **Agent:** about 7 minutes for the trial move and the real one, about 27 minutes for the whole month, letters included. A second agent moved the same company in 5 minutes.
- **Owner:** not measured, because the owner was played. In the month the owner sent about ten short messages, published three sets of terms, gave access to 12 agencies and made 15 transfers. My estimate is one to two hours.

### The way back

1. Record and settle the latest payments. Record what the bank paid and what came back.
2. Switch PartnerStack's programme on again, with its old links.
3. Ask the agent to go back. Rattan then refuses every further payout.
4. In PartnerStack, first cancel the open rewards you have already paid yourself, or they are paid twice.
5. Enter what it missed: payments, refunds and changes of level. Each payment comes with the partner and what it earned.
6. Compare what is owed per partner. The same account cannot move into Rattan again.

This was done on the second copy. All 37 January payments and refunds were in the list with the right amount, and the owed total of $11,224.25 fits the hand table. It is $19.90 higher than in the first copy because one share was paid there and not here.

## Where PartnerStack is better

- It **pays partners itself**. In Rattan the owner makes every transfer, 15 in this month, and a slip is only found on the bank statement.
- Partners have a **page to sign in to from day one**. Rattan needs its own web address first.
- **Links and deal forms** work without any setup, and partners enter deals themselves.
- It **keeps small balances and failed payouts** waiting without anyone having to remember them.
- It **handles rewards without a sale**.

**Stay with PartnerStack** if you pay many partners in several countries, if most customers come through links, or if nobody will look at the bank after each payday. **Moving fits** a company with a few dozen partners it knows, deals introduced by mail or phone, and a monthly fee that is large next to the shares. Pennyfold paid $1,000 a month to pay out about $700.

## The stops, worst first

"Mended" names the commit on this branch. Each was reproduced first and shown again afterwards.

| # | What stopped the company | Mended |
|---|---|---|
| 1 | An agency that had moved up a level could not come in as one agency, and its present customers stayed on the old share | `188aad2`, `864f4f3` |
| 2 | A transfer the bank sent back could not be recorded once it was marked paid. The books said paid, the agency had nothing | `dd6a19e` |
| 3 | A link made for an agency under introduction terms was accepted and then earned nothing, silently | `99ff69d` |
| 4 | A balance under $5 in PartnerStack's last run showed as owed here too, so it could be paid twice | `69040e9` |
| 5 | "Twelve months" entered as 365 days paid a thirteenth month | `9ee5150` |
| 6 | The list for going back named an agency for payments that no longer earn, and left out changes of level | `7445698` |
| 7 | An introduction could only be recorded for a contact with the sales role | `3717336` |
| 8 | A transfer made before its statement existed had to be given a false date | `6bc4483` |
| 9 | The offer page showed partners field names instead of terms they could agree to | `7eed32b` |
| 10 | A partner could not see which introduction earned which amount | `6fdefb8` |
| 11 | An open deal from the move was entered a second time when it paid | `6582ce9` |
| 12 | A refund still inside its hold blocked the move | `c303193` |
| 13 | Messages and guide: which date keeps an introduction out, which columns were read, which links stay behind, how to name a contact | `e390d7a`, `d2a4d7c`, `dfeeadb`, `516c9aa` |
| 14 | The owner's list of payouts did not say what became of each | `9433011` |

A second agent, equally new to Rattan, repeated 1, 2, 4, 5, 7, 11, 12 and 13 with success. It found 8 and part of 6. Those two were then mended and shown again on its copy (6) and by a test (8). 3 is shown by tests; 9, 10 and 14 by tests and in the browser.

### Still open: what a real owner would stumble over

1. **No local way to connect the company's own agent.** The guides lead to an outside service. The shortest honest step here was a small local signer. Smallest cure: a documented local pairing for `rer dev`.
2. **Partners cannot open anything while Rattan runs on one computer.** Invitations are made with `http://127.0.0.1` in them and nothing says that they will not work elsewhere (`src/rattan/membership/index.ts:190`). Smallest cure: say so when the invitation is prepared.
3. **After going back, pages still show "Outstanding"** without saying that the old tool pays it (`src/rattan/view/index-view.ts:60` and the partner's statement). Payouts are refused, so nothing is paid twice from here. Smallest cure: one line on both pages.
4. **The refusal after going back ends with "correct data and send it again"**, which is wrong there.
5. **An agency whose claim lost sees "not credited"** but not why (`src/rattan/view/statement.ts:32`).
6. **A payment after the twelfth month** is confirmed in words that sound like earning, and stays in the report as an exception (`src/rattan/report/credit.ts:23`).
7. **A return on a payout that was already replaced is refused** (`src/rattan/payout/index.ts:384`).
8. **Rewards without a payment** have no place, so the owner has to remember them.
9. **A small refund netted on an old invoice** can only be recorded as if it had been paid (seen once, $9.90 up and down).
10. **The owner's first page** shows totals for all partners next to "Selected for preview" and one partner's name (`src/rattan/view/index-view.ts:60`). The partners page does not show that a level changed.
11. **Moving the same account in twice** is refused, also after going back (`src/rattan/migration/index.ts:172`).

## What was told to the owner and was not true

- "PartnerStack pays Kestrel's $4.90" could not be recorded at first, so the page said it was still owed until the 13th. The agent said so itself. Cured by `69040e9`.
- On 4 January the agent offered sign-ins for the agencies. On 8 January it took this back: the links open only on the owner's computer.
- On 29 January Rattan showed Everly as paid. The bank returned the transfer on the 30th. Until the cure, the page kept saying paid.
- The files for leaving say that PartnerStack knew of the $50 Kelso refund. It did not. The owner had said so.
- Larch & Lane's statement said $59.85 on hold. It was $89.70, because a payment made that morning was not on the list yet.
- The record of Larch & Lane's failed payment carries the words "paid 13 January" in its evidence.
- Marsh Lane Garage is still called open although its 180 days were over.
- On the second copy, Larch & Lane's payment of 18 January stands as 29 January, with the true date in the note. The cure came after the entry.

All ten messages to the owner were compared with the hand table. Every amount in them was right on its day.

## What an agent can now do that it could not

- Move in agencies with their history of levels, and change a level without losing customers.
- Record a transfer that came back, with the bank's own line as evidence, and pay it again.
- Record the real day of a transfer made before its statement.
- Hand the old tool a list with what each payment earned.
- Record an introduction by any contact of a partner.

## Undo

Each commit can be reverted on its own, newest first where they touch the same file. There is no migration. Records written with the new version need it: an older one would not know a change of level or a returned payment, and would refuse to export a payout whose transfer predates its statement.

## Not tried

- The real PartnerStack, a real bank, real mail, and a hosted copy with a web address.
- Several currencies in one programme. One customer paid in pounds, already converted by the billing tool.
- The February payday with the $9,600 share.
- Typing the January list into a real PartnerStack.
- More than 14 partners or about 300 payments.

## The other files here

- `TABLE.txt`: the hand table, written before the month began.
- `COUNT.md`: the last count, made by someone who saw only the records.
- `MESSAGES.md`: all messages to the owner, word for word.
- `WAY-BACK.md`: the message to the owner after going back, on the second copy.
- `SENT.md`: everything that was sent.
