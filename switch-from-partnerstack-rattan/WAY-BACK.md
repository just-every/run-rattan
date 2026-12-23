# Going back to PartnerStack, 31 January 2027 · message to the owner, word for word

From the second copy of the company. Its amounts differ from the first copy by $19.90, one December share that was not paid there.

Checked afterwards against the hand table: all 37 January payments and refunds are in the file, each with the right amount and share. Everly's share of the one refund was already taken off the payment of 29 January.

---

Femi, the return is done. Rattan stopped at 17:00 today and refuses to pay any agency from now on. From here PartnerStack owes the agencies **$11,224.25**. Nadia's file is ready, and step A in it has to be done before PartnerStack's next invoice on 7 February.

**Decide today: the contract.** It ends on 28 February, and it renews for a year only if no notice was given by today.
- **If you gave notice:** agree with PartnerStack in writing that you are staying. On its past invoices, a month's shares were charged on the 7th two months later. January's would therefore be charged on 7 March, after the contract ends.
- **If you gave no notice:** it renews for a year at $1,000 a month.

## What really happened with the payments
- All 12 payments from Friday are recorded with their bank times.
- Everly's shows all three steps: paid on the 29th, returned on the 30th, and sent again today at 15:40.
- I added the three new customer payments: Inverlea, Birling and Redfern.
- **One date is still wrong.** Larch's payment of 18 January shows as 29 January, with the true date in the note. I can't correct it without recording a return that never happened.

## What PartnerStack owes each agency

| Agency | Amount |
|---|---|
| Northgate Advisory | 9,699.60 |
| Halden Payroll Advisers | 733.05 |
| Marlow & Pike Accountants | 209.20 |
| Brightwater HR | 104.55 |
| Everly Finance Studio | 97.05 |
| Ivybridge Accounts | 92.40 |
| Larch & Lane | 89.70 |
| Dunmore People Ops | 49.70 |
| Greywell Partners | 44.80 |
| Castell Bookkeeping | 44.70 |
| Juniper Back Office | 29.80 |
| Mossfield Group | 19.90 |
| Kestrel HR | 9.80 |
| **Total** | **11,224.25** |

Only $24.80 of this is off hold now: Dunmore 19.90 and Kestrel 4.90. The rest comes free between 1 February and 1 March. Please don't pay any of it from the bank yourself.

## Nadia's file
It opens in Excel, and she should work from top to bottom:
- **A. Cancel 32 rewards you have already paid.** They include Juniper's $100 webinar and Larch's $89.70 from December. If they stay open, PartnerStack can pay $1,155.19 a second time.
- **B. Set six things right first.**
  - Move Halden to Silver.
  - Close Castell's Harbour & Vale deal and put that customer under Northgate.
  - Put Linden Dental under Halden.
  - Ask Larch and Everly to enter their new bank accounts.
- **C. Enter 29 payments,** each with its agency and share. She should first check that PartnerStack doesn't already have the payment's ID.
- **D. Enter one refund,** Underhill's $50. Everly's share of it has already been taken back.
- **E. Leave nine lines as they are.** Two are rewards PartnerStack still has to pay, and seven are payments that earn nobody anything.
- **F. Compare the totals** for each agency with the table above.

**Before she starts:**
- I worked from PartnerStack's export of 4 January, so some rewards may show a different status now.
- The last payment on my list is from 30 January, 10:30. Any later one made before 17:00 today must be added too.
- PartnerStack may e-mail agencies when rewards are cancelled. Warn them first, and remember that Tom Greywell wants no e-mail.
- Helen's original Harbour & Vale e-mail should still be found before the $9,600 is paid.

## What you lose by going back
- **The way back to Rattan.** This account cannot be moved in a second time.
- **Money.** You pay $1,000 a month plus 3% of what is paid out. On the amount owed now, that 3% is about $337, of which $288 is for Harbour & Vale.
- **Time for the agencies.** On PartnerStack's usual rhythm, January's shares arrive around 13 March. From your own bank you could have paid them as they came free.
- **The agencies' own pages.** Four have signed in: Northgate, Halden, Everly and Dunmore. Their pages stop being current, so tell them to use PartnerStack again. The other eight invitations stay open until 14 February.

You don't lose the agencies' links, because they never left PartnerStack. I can't tell whether PartnerStack counted clicks while it was switched off, so Nadia should ask them.

## What Rattan refused, or what surprised me

**1. Refused: a payment after the return.** I tried to prepare one for Kestrel, to test that nothing can be paid twice.
> "rattan.payout.prepare refused the data: This programme went back to its old tool, which pays this partner after the funding cutoff. Nothing more is payable here."
>
> "Correct data to rattan.payout.prepare's record format (its description and the operating guide) and send it again with the same idempotency_key."

The refusal is what I wanted. The advice to send it again is wrong here, so I didn't.

**2. Surprise: Rattan's own list for PartnerStack is not enough.** No message said so; I found it by comparing.
- It names an agency for five payments that earn nothing, because the twelve months are over. For example, for Mayfield Print: `"cents":9900 … "partnerId":"castell-bookkeeping"`. I put these under "do not enter".
- It leaves out the December rewards still open in PartnerStack, Juniper's webinar, Halden's new level and Castell's open Harbour & Vale deal. I added them from the export and the bank statement.
- It gives Harbour & Vale and Linden Dental by name only. I added their customer IDs.

**3. Surprise: `"restore":[]`.** Rattan had no links to give back. That is right, because they stayed at PartnerStack.

**4. Surprise: the new version now accepts a real payment date from before the statement was made.** Its description says:
> "If money went out before you prepared its statement, prepare it with a cutoff no later than the transfer and record the real date."

That was Friday's problem with Larch. It came too late for the entry already made, so I left that as it is.

**5. Expected: Everly's return is now listed as `receipt_returned`,** next to Larch's older `receipt_failed`. Both are history, and both agencies have their money.
