# Move an existing programme

Use the signed migration tools for a Rewardful, FirstPromoter or PartnerStack export. **Shadow close** compares only one sale. Keep the incumbent system responsible for live activity until an authorised cutover is verified.

## Compare the export

Retain the authorised USD snapshot, source account, cut-off and evidence of permission. Preserve stable IDs across terms, partners, claims, facts, commission entries, settlements and routes. Record missing coverage explicitly. Keep credentials and customer documents outside the export.

1. Run `rattan.migration.preview` with the source profile and [input mapping](../src/rattan/migration/index.ts). Resolve rejected rows at source.
2. Use `rattan.migration.reconcile` to compare independent period totals, partner balances and route evidence. Investigate every difference, including incumbent-held amounts.
3. Apply only a matching reconciliation with `rattan.migration.apply`. Compare **Statements** and **Reports** in shadow mode against the retained export. No funds transfer.

## Verify routing

For an authorised change, verify the served destinations and who remains responsible for every payable balance. Record that evidence with `rattan.migration.activate`. These calls do not change routing. For a rollback, restore and verify the former targets before recording `rattan.migration.rollback`. See [the operating guide](programme.md#move-an-existing-programme).
