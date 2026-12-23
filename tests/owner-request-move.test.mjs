// Leaving another tool: the owner reads who is owed what, and who pays it, before each yes.
import assert from 'node:assert/strict'
import test from 'node:test'
import { asking, failure } from './owner-request.mjs'

const at = day => `2026-${day}T00:00:00Z`
const extent = { offering: 'product', termsId: 'plan' }
const people = [{ id: 'stella', name: 'Stella Media', customer: 'Birch Labs', cents: 10_000, owner: 'rattan' },
  { id: 'dana', name: 'Dana Whitlock', customer: 'Alder & Voss', cents: 5000, owner: 'incumbent' },
  { id: 'ravi', name: 'Ravi Moss', customer: 'Cedar Row', cents: 2500, owner: 'incumbent', endedAt: at('02-01') }]
const rows = {
  terms: [{ campaign_version_id: 'c1', id: 'plan', evidence: 'old/plan', programme: 'Affiliates', track: 'affiliate', offering: 'product', effectiveAt: at('01-01'),
    windowDays: 30, holdDays: 7, renewalDays: 365, rateBps: 2000, bounty: 0, minimum: 0, disclosure: 'We may earn a commission.', precedence: 'code', bountyRefund: 'full' }],
  partners: people.map(({ id, name, endedAt }) => ({ affiliate_id: 'a-' + id, id, evidence: 'old/' + id, name, termsId: 'plan', acceptedAt: at('01-03'), ...endedAt && { endedAt }, contacts: [{ email: id + '@example.test', role: 'finance' }] })),
  claims: people.map(({ id, customer }) => ({ ...extent, referral_id: 'r-' + id, id: 'credit-' + id, evidence: 'old/credit', partnerId: id, customer, kind: 'link', actor: id + '@example.test', occurredAt: at('01-04'), status: 'approved' })),
  facts: people.map(({ id, customer, cents }) => ({ payment_event_id: 'p-' + id, id: 'sale-' + id, saleId: 'sale-' + id, evidence: 'old/sale', customer, offering: 'product', claimId: 'credit-' + id,
    sourceMode: 'live', kind: 'sale', saleType: 'first', cents, occurredAt: at('01-10') })),
  entries: people.map(({ id, cents }) => ({ commission_id: 'e-' + id, id: 'earned-' + id, evidence: 'old/earned', partnerId: id, factId: 'sale-' + id, cents: cents / 5, occurredAt: at('01-10'), status: 'due' })),
  settlements: [], routes: [],
}
const selection = { migrationId: 'move', reconciliationId: 'close' }

test('the owner reads what each partner is owed and who pays it before a move, a switch and the way back', async t => {
  const lab = await asking(t), { agreed } = lab
  const preview = await agreed('migration.preview', { migrationId: 'move', source: 'rewardful', sourceAccount: 'acme', snapshotId: 'export-1', cutoff: at('02-28'), currency: 'USD',
    environment: 'live', snapshotEvidence: 'archive/1', authorityEvidence: 'owner/agreed', gaps: [{ kind: 'historic-click-gap', evidence: 'old/none' }], rows })
  assert.deepEqual([preview.shown.title, preview.result.issues], ['Load an export from the old tool to compare it', []])
  const early = await lab.s.tool('migration.apply', { data: selection, revision: lab.revision, idempotency_key: 'too-early' })
  assert.match(failure(early).reason, /matching reconciliation required/, 'Records nobody compared never reach the owner')
  const compared = await agreed('migration.reconcile', { ...selection, closeEvidence: 'finance/close', routeChecks: [],
    balances: people.map(({ id, cents }) => ({ partnerId: id, dueCents: cents / 5, pendingCents: 0, providerHeldCents: 0, settledCents: 0, unresolvedReceipts: 0 })),
    periods: people.map(({ id, cents }) => ({ partnerId: id, period: '2026-01', sales: 1, renewals: 0, refunds: 0, revenueCents: cents, entries: 1, commissionCents: cents / 5, settlements: 0, settledCents: 0 })) })
  assert.equal(compared.result.matched, true)

  const from = 'From rewardful, account acme, up to Feb 28, 2026'
  const { lines: accepted, ...apply } = (await agreed('migration.apply', selection)).shown
  assert.deepEqual([apply, accepted.slice(0, 6)], [{ title: 'Accept the compared records from the old tool',
    text: 'Dana Whitlock: USD 10.00 due, USD 0.00 still waiting, USD 0.00 already paid\nRavi Moss: USD 5.00 due, USD 0.00 still waiting, USD 0.00 already paid\nStella Media: USD 20.00 due, USD 0.00 still waiting, USD 0.00 already paid' }, [
    'Accept these records as compared with the old tool. Nothing goes live, nobody gains access and no money moves.', from, '3 partners, 3 sales',
    'Due to partners: USD 35.00', 'Earned, still in its waiting time: USD 0.00', 'Already paid to partners: USD 0.00']])

  // An old tool makes no payment to a partner it switched off, so the owner reads that this one is theirs to settle.
  const text = 'Stella Media: USD 20.00, to be paid from here\nDana Whitlock: USD 10.00, still paid by the old tool\n' +
    'Ravi Moss: USD 5.00, not paid from here. This partner has ended, so settle it by hand if the old tool does not pay'
  const shares = ['To be paid from here: USD 20.00 to 1 partner', 'Still paid by the old tool: USD 10.00 to 1 partner',
    'Not paid from here, because the partner has ended. Settle it by hand if the old tool does not pay: USD 5.00 to 1 partner']
  const { lines: switched, ...activate } = (await agreed('migration.activate', { ...selection, cutoff: at('02-28'), observedAt: at('03-02'), cutoffEvidence: 'old/stopped', futureFundingEvidence: 'finance/from-march',
    funding: people.map(({ id, cents, owner }) => ({ partnerId: id, dueCents: cents / 5, owner, evidence: 'finance/' + id, ...owner === 'rattan' ? { incumbentExclusionEvidence: 'old/not-paying' } : {} })) })).shown
  assert.deepEqual([activate, switched.slice(0, 6)], [{ title: 'Switch the partner programme over from the old tool', text },
    ['Record the cutover only.', from, 'Old tool stops at Feb 28, 2026', ...shares]])

  const { lines: returned, ...rollback } = (await agreed('migration.rollback', { migrationId: 'move', rollbackCutoff: at('03-03'), rollbackEvidence: 'owner/back', fundingEvidence: 'finance/back' })).shown
  assert.deepEqual([rollback, returned.slice(0, 6)], [{ title: 'Go back to the old partner tool', text: text.split('\n').sort().join('\n') }, [
    'Go back to the old tool. Moved links and codes stop earning here and payouts stop for the moved partners. This account cannot be moved in again.',
    'From Mar 3, 2026', 'At the switch on Feb 28, 2026 this was agreed. It is history, and a yes pays none of it again:', ...shares]])
})
