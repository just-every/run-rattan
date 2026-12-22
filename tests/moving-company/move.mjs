// The sitting itself: look, prove, publish, agree the cutover and go live.
import assert from 'node:assert/strict'
import { company, cutoff, financeSheet, inbox } from './company.mjs'
import { billingRefunds, rewardfulExport } from './export.mjs'
import { mapExport } from './mapping.mjs'
import { session } from './session.mjs'

export const offering = 'quillnest', migrationId = 'quillnest-move'
export const byId = rows => new Map(rows.map(row => [row.id, row]))

export async function moveIn(t) {
  const world = company(), { rows, notBrought } = mapExport(rewardfulExport(world), billingRefunds(world))
  const named = name => world.affiliates.find(partner => partner.name === name)
  const customer = name => world.accounts.find(row => row.name === name)
  const { call, attempt, day, accept, store } = await session(t, '2031-11-01T09:00:00Z')

  // The rival claim behind the open dispute is in no export. It comes from the partner's email and Stripe's coupon.
  const priya = named('Priya Raman'), contested = customer('Alder & Voss')
  const termsId = byId(rows.partners).get(priya.id).termsId
  rows.claims.push({ referral_id: 'inbox-raman', id: 'rival-raman', evidence: inbox.dispute.evidence, partnerId: priya.id, customer: contested.id, offering,
    kind: 'code', occurredAt: contested.payments[0].at, actor: priya.email, termsId, status: 'pending' })

  // Look first. A disabled partner's customers must not go on earning, so their claims stay behind.
  const snapshot = { migrationId, source: 'rewardful', sourceAccount: 'quillnest', snapshotId: 'export-2031-11-01', cutoff, currency: 'USD', environment: 'live',
    snapshotEvidence: 'archive/rewardful-2031-11-01', authorityEvidence: 'owner/move-approved', gaps: [{ kind: 'historic-click-gap', evidence: 'rewardful/counts-only' }] }
  const stopped = new Set(rows.partners.filter(row => row.endedAt).map(row => row.id))
  const leave = rows.claims.filter(row => stopped.has(row.partnerId)).map(row => ({ id: row.id, reason: 'Partner disabled in Rewardful' }))
  const broken = await call('migration.preview', { ...snapshot, rows: { ...rows, partners: rows.partners.map((row, i) => i ? row : { ...row, acceptedAt: '2030-10-01 09:00', tier: 'gold' }) } })
  assert.match(broken.issues[0].reason, /acceptedAt/)
  const preview = await call('migration.preview', { ...snapshot, rows, leave, brief: true })
  assert.deepEqual([preview.issues, preview.carry.problems], [[], []])
  assert.deepEqual(preview.counts, { terms: 3, partners: 60, claims: 103, facts: 479, entries: 475, settlements: 275, routes: 69 })

  // Prove it against finance's own sheet. It uses New York dates, so one payment sits in another month until it is recut.
  const target = 'https://quillnest.example/'
  const routeChecks = rows.routes.filter(row => row.disposition === 'transfer').map(row => ({ routeId: row.id, checkedAt: '2031-11-01T09:00:00Z', ownerEvidence: 'dns/quillnest.example',
    testEvidence: 'site/check-' + row.id, observedKey: row.key, observedPartnerId: row.partnerId, observedOffering: offering, observedTarget: target,
    previousPartnerRef: row.partnerId, previousTarget: target, previousEvidence: 'rewardful/link-' + row.id }))
  const compare = (reconciliationId, sheet) => call('migration.reconcile', { migrationId, reconciliationId, closeEvidence: 'finance/' + reconciliationId, ...sheet, routeChecks })
  const newYork = await compare('new-york', financeSheet(world, true))
  assert.equal(newYork.matched, false)
  assert.ok(newYork.differences.every(row => row.group === 'period'))
  const sheet = financeSheet(world)
  assert.equal((await compare('utc', sheet)).matched, true)
  await call('migration.apply', { migrationId, reconciliationId: 'utc' })

  // OWNER. The same three commission plans, published under their own names.
  for (const { campaign_version_id: _, evidence: _evidence, ...terms } of rows.terms) {
    await call('programme.publish', { ...terms, eligibleCustomers: 'any', qualification: 'paid-sale', payoutSchedule: 'monthly', adjustmentRule: 'carry-forward', promotion: 'Use the published product facts.' })
  }
  // OWNER. Rewardful stops at midnight UTC on 31 October. It makes one last run, the October payouts it had already prepared.
  const lastRun = new Map(world.payouts.filter(payout => !payout.paidAt).map(payout => [payout.partner.id, payout.amount]))
  const leaves = new Set(rows.entries.filter(row => stopped.has(row.partnerId)).map(row => row.partnerId))
  const funding = sheet.balances.map(({ partnerId, dueCents }) => dueCents > 0 && !lastRun.has(partnerId) && !leaves.has(partnerId)
    ? { partnerId, dueCents, owner: 'rattan', evidence: 'finance/below-minimum', incumbentExclusionEvidence: 'rewardful/not-in-last-run' }
    : { partnerId, dueCents, owner: 'incumbent', evidence: 'rewardful/october-run' })
  const cutover = { migrationId, reconciliationId: 'utc', cutoff, observedAt: '2031-11-01T09:00:00Z', cutoffEvidence: 'rewardful/disconnected', futureFundingEvidence: 'owner/rattan-from-november', funding,
    carry: { evidence: 'owner/rewardful-pays-october-only', linksExpireAt: '2036-01-01T00:00:00Z', leave,
      disputes: [{ saleId: contested.payments[0].id, claimId: 'rival-raman', evidence: inbox.dispute.evidence, actor: priya.email, occurredAt: inbox.dispute.receivedAt }] } }
  const { live } = await call('migration.activate', cutover)
  const again = await call('migration.activate', cutover)
  assert.deepEqual(again.live, live)
  return { call, attempt, day, accept, store, world, rows, notBrought, named, customer, sheet, funding, leave, live, termsId, priya, stopped, routeChecks }
}
