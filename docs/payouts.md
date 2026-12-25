# Payouts and reports

Rattan records finance evidence. It never holds or transfers money. **Outstanding balance** is commission after adjustments less recorded settlements. A hold restricts when an amount is available. It does not reduce what is owed.

## Read a balance

For a different partner with $35.00 earned and $10.00 confirmed settled, $25.00 remains outstanding. If $20.00 is on hold, another $5.00 remains unconfirmed. Check pending attempts and the agreement minimum before assuming any amount can be submitted.

## Check an export

Grant `rattan:payout:inspect` separately for the owner’s agent to [inspect one prepared statement](programme.md#export-one-prepared-batch). The sensitive information rule governs each inspection, even with sending and money movement blocked. Check the batch ID, mode, amount and evidence revision in **Agents**. A 1500-cent batch shows **USD 15.00**. On older exports, **Financial actions** can show programme-wide exposure. Use the prepared statement to verify the batch total.

Inspection sends nothing and leaves the balance and payment status unchanged. If a failed attempt has a replacement, follow its reference and reconcile both statements before taking any action.

## Settlement states

Open **Payouts**, choose the batch and compare its commission entries with finance receipts.

- **Prepared** means eligible entries were grouped. A batch can reserve funds for reconciliation without proving payment.
- **Submitted** means an attempt was reported. Check the provider for its outcome.
- **Settled** reduces the balance by the confirmed amount. A partial receipt is evidence for the batch and does not identify individual paid sales.
- **Failed** records a confirmed failure. Keep any amount already settled.
- **Outcome unknown** means finance has not established the result. Reconcile the original attempt before considering another. The same holds when the outcome is known and saving it failed: the money may have left, so check the batch and finance before anybody pays, and tell the owner.

A late change can make the batch stale. Preserve the original reference. The [receipt guide](programme.md#record-an-external-payout-receipt) explains how the owner’s agent records the result. Policy checks the whole prepared batch on each new update, even when finance reports a partial settlement or an unknown outcome.

## Match the cut-off

Open **Reports** and choose the mode and date range. Select **Update**. The sales table can show one track. The balances and **Download CSV · All tracks** include both tracks. Earlier entries can contribute to the balance through the cut-off. Read source coverage before relying on totals. Missing coverage leaves completeness unknown.
