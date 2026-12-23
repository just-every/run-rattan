# One month after Rewardful: the details

Not for merge. This folder keeps the record of one trial.

Tallymint is an invented company: 85 affiliates, 20 of them active, 25 percent of a customer's first year, payouts due on the 1st. It left Rewardful for Rattan on 1 January 2027 and ran on it until 5 February with its own agent, called the helper here. The helper started with company facts, old files, Rattan's public repository and the owner's plain sentences. The card processor, the bank, mail and Rewardful were replaced by local copies at the network edge. No real money moved and no real mail was sent.

**Result.** The company got from its old records to money in the bank. A separate count from the records alone found no sale missed, none paid twice and no balance lost. One partner, Ida, was paid $108.75 four days late because Rattan held back the whole balance. That is mended.

One company shows ways it can go, not a rate.

## What the trial ran on

The public address delivers v0.1.31, so the helper installed that. The cures sit on v0.1.30, where this branch starts. Every stop below is present in both. The cures were also tried on v0.1.31 with a copy of the company's own books.

## Facts for a page "Coming from Rewardful"

**The move in eight steps**
1. The agent reads affiliates, links, coupons, referrals, commissions and payouts through Rewardful's API.
2. The owner answers what no system knows: earlier rates, who was switched off, who must not be contacted, own purchases.
3. The agent runs `migration.preview` and compares every partner and month with `migration.reconcile`.
4. The owner says yes to the terms, one set for each rate the company has had.
5. The owner makes the last payment from Rewardful and disconnects the card processor there.
6. The company's website takes over remembering the partner link and passing it to checkout.
7. The agent runs `migration.apply` and `migration.activate`, then records the last payments from the bank statement.
8. The owner clicks one old partner link through to checkout and sees the partner's name arrive.

**What came along, to the cent:** 84 partners, 83 links, 4 codes, 83 customers, 528 payments, 278 partner-months, $1,938.00 still owed.

**What does not come along**
- Customers who pay in another currency than dollars.
- Visitor counts, and clicks that have not led to a sale. Rewardful's own list showed one open click, and the agent carried it by hand.
- Partners' sign-ins. Each partner needs an invitation.
- Automatic intake. Sales, refunds and disputes have to be entered from the card processor. Nothing wakes the agent by itself.
- Remembering a click. The website does that after the move.

**What only the owner can do**
- Answer the questions in step 2, and say yes to terms, to refusing a partner's own purchase and to going back.
- Give a partner sign-in access.
- Make every bank transfer.
- Close the Rewardful account. The helper advised keeping it for 60 days, until the last old clicks run out.

**Time**
- Agent: about ten minutes of work up to and including the move, about 35 for the whole month. These are measured running times of this one agent. One of its turns may be missing from the sum.
- Owner: not measured, because the owner was played. The owner's part was six answers and two approvals before the move, seven transfers on the day, one approval and one refusal later, and eight more transfers.

**The way back in six steps**
1. Reconnect the card processor in Rewardful and put its script back on the website.
2. Record and resolve the latest payments in Rattan.
3. The agent calls `migration.rollback` and the owner says yes. It is final: this account cannot be moved in again.
4. Mark in Rewardful what was paid from Rattan. `receipts` now names the commissions each transfer covers.
5. Enter the payments and refunds Rewardful missed. Connect new customers to their partners first.
6. Compare what is owed per partner, and pay nobody from Rewardful before that.

What a company loses by going back: clicks since the move without a sale, the partners' sign-ins, the record of who decided what, and the possibility to move in again. The trial wrote nine CSV files that hold everything else. They add up to $13,620.33 earned, $12,416.10 paid and $1,204.23 owed, the same as the books. No other service has read them.

## Where Rewardful is better, and who should stay

Seen in this trial:
- It takes sales and refunds from the card processor by itself. In Rattan somebody has to enter them.
- It remembers clicks with its own script. In Rattan the company's website must do it.
- It held a customer who pays in euros.
- Its partners had signed up there by themselves. In this set-up they come by invitation.

A company should stay with Rewardful when it has no agent that works for it regularly, cannot change its website, is paid in several currencies, or depends on many new partners signing up unattended. Prices and current features were not compared: Rewardful's own site could not be reached from the trial.

## The stops, worst first

Mended, one commit each:

| Stop | What happened | Place | Commit |
| --- | --- | --- | --- |
| A refund on a newer sale held back a partner's whole balance | Ida was owed $108.75 on 1 February and Rattan prepared $0.00. The refund was for $9.75 of commission that was not payable yet. | `src/rattan/payout/ledger.ts` | 017fd23 |
| Partners were shown links that earn nothing | The partner page of a moved partner offered `/r/` addresses, which lead to the website without the partner's name. | `src/rattan/view/kit.ts` | 437a911 |
| The guide did not say that the website must carry the partner to checkout | Before the website was changed, an old link reached checkout with no partner. Every old link would have stopped earning. | `docs/move-in.md`, `src/rattan/migration/guide.ts` | 01e33cd |
| The page that asks for a yes to the terms showed only an ID | The owner refused to press, rightly. | `src/rattan/programme/words.ts`, `src/rattan/agent/tools.ts` | 5ac3925 |
| Going back gave a total per transfer, not the commissions it paid | Rewardful marks commissions as paid one at a time. | `src/rattan/migration/index.ts` | 99aa5f4 |
| $75,792.18 stood on a request about $9.75 | It is the sum of every sale, refund and commission on record. The page now says so. | `src/rattan/agent/tools.ts` | a5d1528 |
| `pending-offset` was not explained anywhere | The helper had to read the source to explain a zero. | `docs/programme.md` | 3555ac9 |

A second helper, which had seen none of this, repeated payday, a change of terms and the website question on the mended version. It prepared Ida's $108.75 for the same day, told the owner what the rules page would show, which matched the page, and told a friend's company that its website had to change. A third one went back on a copy.

Not mended, with the smallest cure:

| Stop | Place | Smallest cure |
| --- | --- | --- |
| The invitation says "You're invited to Rattan" and never names the company. One partner took it for junk. | `src/modules/operator-auth/identity/email-link/message.mjs:22` (shared code) | Let the edition pass the company's name for the subject and first line. |
| A waiting yes is lost as soon as anything else is entered. The agent must stop all bookkeeping until the owner has pressed. | `src/modules/agent-door/approval-execution.ts:57` (shared code) | Compare the records the request reads, not the revision of the whole book. |
| Sales have to be entered one by one, and nothing wakes the agent. | No intake from the card processor in this set-up | A read-only import of payments and refunds. Large. |
| The measure behind the $75,792.18 is still used for company limits. | `companyExposure` in `src/rattan/agent/catalogue.ts:62` | Measure what the action itself touches. This changes how limits work, so it is a decision, not a repair. |
| The partner page lists about 75 rows before the totals. | `paper` in `src/rattan/view/kit.ts` | Totals first, newest first. v0.1.31 rewrites the same lines. |
| The request to refuse a partner's own purchase shows IDs instead of the customer and partner. | `src/rattan/agent/tools.ts`, summary of `claim.record` | Name both, as the terms page now does with its rules. |
| The report export has no customer for a payment, so the way-out files needed one question per payment. | `activityColumns` in `src/rattan/report/csv.ts` | Add the customer for the company only. Partners read the same format. |
| Invitations stand at the bottom of the partners page, under 84 names. | Partners page | List open invitations first. |
| Installing as root refuses the downloaded Node copy. | `cli/node-runtime-cache.mjs:35` in the installer package (shared code) | Say which file has the wrong owner. |

**What a real owner would still stumble over:** an invitation from a name nobody knows, a yes that has expired because the agent carried on working, and having to wake the agent.

## What the owner was told that was not true

- That the approval pages would show the partner rules. They showed an ID. The helper apologised and wrote the rules out.
- That Ida would get $108.75 on 1 February. The helper corrected it that morning. The cause is mended.
- That partners would not be able to sign in. True on the first day, corrected in the next message.
- That an own list still showed one open click. That visitor had bought on 4 January. The sale itself was credited correctly.
- One claim in the books gives 4 January as the click date for Fernway Books. The click was on 28 December. No money depends on it.
- By the owner in turn: Bramble Farm was described to the counter as won by Oskar's code. It was his link. He is still the right partner.

## What an agent can do now that it could not

- Prepare the full amount a partner is owed when a newer sale was refunded.
- Send the owner to a page where the rules can be read before saying yes.
- Know from the guide that the website has to change, and what to test.
- Explain why a balance waits.
- Hand the old tool a list of the exact commissions already paid.

## How the helper was connected

No simple key for an owner's own agent was available, so the shortest local step was used: a small command that signs each message with a test identity for the company and passes it to `/mcp`. The owner's policy listed the helper and what it may do. The tool's own checks, approvals and limits stayed on.

## Undo

Each cure is a commit of its own and can be reverted alone. After reverting one, run `node scripts/agent-surface.mjs write` and refresh the source lock. There is no migration, and no stored record changes shape. A payout prepared with the cured rule stays valid afterwards.

## Faults of the trial itself

- For part of the second week the copy of the card processor answered with errors, because rows made for the trial lacked a currency. The helper refused to guess the sales and said so. The fault was corrected.
- The copy of the mail and sign-in route once dropped a header, which made "Give sign-in access" fail. This was not a fault in Rattan.
- The form of Rewardful's cookie follows its developer pages. How it is encoded in a real browser was not checked.
- The table written beforehand gave Dario $74.25 for 1 February. One of those payments cleared only during that day. The count agrees with the helper that it belongs to March.

## Not tried

- Real Rewardful, a real card processor, a real bank, real mail.
- Partners in more than one currency inside Rattan, disputes, and tax forms.
- More than one agent working in the books at once.
- Entering the return lists into Rewardful.
- A hosted installation. Everything ran locally.
- The second month.
