import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { commands } from '../src/rattan/commands.ts'
import { current, execute } from '../src/rattan/store.ts'
import { database } from './installation.mjs'
import { event } from './payout-policy.mjs'

const day = n => new Date(Date.UTC(2026, 0, n)).toISOString()
const partnerId = 'agency', mode = 'live', offering = 'Annual', customer = 'account-1'
const terms = {
  id: 'terms-1', programme: 'Agency', track: 'agency', offering, effectiveAt: day(1),
  windowDays: 90, holdDays: 0, renewalDays: 90, rateBps: 2000, bounty: 0, minimum: 0,
  disclosure: 'Referral commission.', precedence: 'introduction', bountyRefund: 'prorate',
  eligibleCustomers: 'any', qualification: 'paid-sale', payoutSchedule: 'monthly', promotion: 'Approved materials.',
}
const sale = { id: 'collection', saleId: 'collection', kind: 'sale', customer, offering, mode,
  cents: 10000, occurredAt: day(5), evidence: 'billing/1' }
const refund = { ...sale, id: 'refund', kind: 'refund', cents: 2500, occurredAt: day(15), evidence: 'billing/r1' }
const renewal = { ...sale, id: 'renewal', saleId: 'renewal', cents: 5000, occurredAt: day(20), evidence: 'billing/2' }
const receipt = event('journal-1', 2000, { batchId: 'original', occurredAt: day(11) })
const batch = (id, n) => ({ id, partnerId, mode, cutoff: day(n) })

test('a late refund follows the settled referral’s terms across restart, replay and the next earning', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'rattan-refund-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const scenario of ['manual-review', 'carry-forward', 'unpaid']) {
    const paid = scenario !== 'unpaid', review = scenario === 'manual-review'
    const adjustmentRule = paid ? scenario : 'manual-review'
    const store = database(t, join(dir, scenario))
    const call = async (n, name, data = {}, write = true) => {
      const ctx = { actor: 'owner@example.test', origin: 'https://rattan.test', role: 'owner', now: day(n) }
      return (await execute(store.db, commands, name, data, ctx, write)).result
    }
    const read = (name, data) => call(22, name, data, false)
    const actor = 'rep@example.test'
    await call(1, 'programme.publish', { ...terms, adjustmentRule })
    await call(2, 'partner.set_membership', { id: partnerId, name: 'Agency', termsId: terms.id,
      acceptedAt: day(2), contacts: [{ email: actor, role: 'sales' }], evidence: 'agreement' })
    await call(3, 'claim.record', { id: 'intro', partnerId, actor, customer, offering, kind: 'introduction',
      occurredAt: day(3), evidence: 'crm/1' })
    await call(5, 'source.reconcile', { facts: [sale] })
    await call(5, 'claim.resolve', { saleId: sale.id })
    const [earned] = (await call(5, 'commission.reconcile')).lines
    assert.equal(earned.cents, 2000)
    if (paid) {
      assert.equal((await call(10, 'payout.prepare', batch('original', 10))).cents, 2000)
      await call(11, 'payout.record_receipts', receipt) // lose the acknowledgement
      store.reopen()
      assert.equal((await call(12, 'payout.export', { id: 'original' }, false)).settledCents, 2000)
    }
    await call(15, 'source.reconcile', { facts: [refund] })
    await call(15, 'commission.reconcile')
    store.reopen()
    const before = (await current(store.db)).revision
    if (paid) await call(16, 'payout.record_receipts', receipt)
    assert.equal((await call(16, 'source.reconcile', { facts: [sale, refund] })).added, 0)
    assert.deepEqual((await call(16, 'commission.reconcile')).lines, [])
    assert.equal((await current(store.db)).revision, before)
    const next = await call(16, 'payout.prepare', batch('next', 16))
    assert.equal(next.availableToSubmitCents, paid ? 0 : 1500)
    if (paid) {
      assert.deepEqual(next.withheld.map(r => [r.factId, r.remainingCents, r.hold]),
        [['refund', -500, review ? 'manual-review' : 'nonpositive-balance']])
      await call(20, 'source.reconcile', { facts: [renewal] })
      await call(20, 'claim.resolve', { saleId: renewal.id })
      await call(20, 'commission.reconcile')
      const later = await call(21, 'payout.prepare', batch('later', 21))
      assert.deepEqual([later.availableToSubmitCents, later.offsetCents], review ? [1000, 0] : [500, 500])
    }
    store.reopen()
    const report = end => read('report.run', { end: day(end) })
    const original = await report(10)
    assert.deepEqual([original.totals.netCommissionCents, original.balances.owedCents], [2000, 2000])
    assert.equal((await report(11)).balances.owedCents, paid ? 0 : 2000)
    const { totals, balances, lines, exceptions, batches, byPartner } = await report(16)
    assert.deepEqual(balances, byPartner[0].balances)
    assert.equal(lines[1].adjustmentRule, adjustmentRule)
    assert.equal(balances.maturedOutstandingCents, balances.owedCents - balances.creditCents)
    assert.ok(batches.every(row => row.reconciled))
    assert.deepEqual([totals.netBasisCents, totals.netCommissionCents, balances.settledCents,
      balances.pendingCents, balances.owedCents, balances.creditCents, balances.manualReviewCents],
      paid ? [7500, 1500, 2000, -500, 0, review ? 0 : 500, review ? 500 : 0] : [7500, 1500, 0, 1500, 1500, 0, 0])
    assert.deepEqual(exceptions.map(row => [row.code, row.recordId]), review ? [['refund_manual_review', lines[1].id]] : [])
    const detail = await read('commission.explain', { lineId: lines[1].id })
    assert.deepEqual([detail.currency, detail.terms.rateBps, detail.terms.adjustmentRule, detail.calculation.accrualLineId,
      detail.line.basis, detail.line.cents], ['USD', 2000, adjustmentRule, earned.id, -2500, -500])
    const { csv } = await read('report.export', { partnerId, start: day(15), end: day(16) })
    const exported = csv.split('\r\n')
    assert.ok(exported.some(row => row.startsWith('"period_total",') && row.endsWith('"settledCents",0')))
    assert.ok(exported.some(row => row.startsWith('"period_total",') && row.endsWith('"netCommissionCents",-500')))
    for (const metric of ['settledCents', 'pendingCents', 'maturedOutstandingCents', 'owedCents', 'creditCents', 'manualReviewCents']) {
      const rows = exported.filter(row => /^"(cutoff|partner)_balance",/.test(row) && row.endsWith(`"${metric}",${balances[metric]}`))
      assert.deepEqual(rows.map(row => row.split(',')[0]), ['"cutoff_balance"', '"partner_balance"'])
    }
    assert.equal(csv.includes('"refund_manual_review"'), review)
    assert.deepEqual((await read('payout.export', { id: next.id })).withheld, next.withheld)
    if (!paid) continue
    const close = await read('payout.export', { id: 'original' })
    assert.deepEqual([close.status, close.settledCents, close.availableToSubmitCents, close.lineIds, close.receipts.map(r => r.id)],
      ['settled', 2000, 0, [earned.id], [receipt.id]])
    const prior = await report(21)
    const later = await read('payout.export', { id: 'later' })
    assert.equal(prior.balances.owedCents, review ? 1000 : 500)
    assert.equal(prior.balances.maturedOutstandingCents, later.availableToSubmitCents)
    // A recorded return undoes the settlement, leaving the refund in the ordinary unpaid balance.
    await call(22, 'payout.record_receipts', { ...receipt, id: 'return-1', status: 'returned',
      occurredAt: day(22), returnEvidence: 'finance/return-1' })
    const returned = (await report(22)).balances
    assert.deepEqual([returned.settledCents, returned.owedCents, returned.manualReviewCents], [0, 2500, 0])
    assert.deepEqual(await report(21), prior)
  }
})
