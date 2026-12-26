import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { commands } from '../src/rattan/commands.ts'
import { emptyBook } from '../src/rattan/model.ts'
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

test('a receipt for a .37 offset leaves the deduction visible for agreement without reopening the payout', async () => {
  const owner = { role: 'owner', actor: 'owner@example.test', origin: 'https://rattan.test' }
  const finance = { ...owner, role: 'finance', actor: 'fin@example.test', partnerId }
  const actor = 'rep@example.test'
  let book = emptyBook()
  const call = (n, name, data = {}, ctx = owner) => commands[name](book, data, { ...ctx, now: day(n) })
  await call(1, 'programme.publish', { ...terms, adjustmentRule: 'manual-review' })
  await call(2, 'partner.set_membership', { id: partnerId, name: 'Agency', termsId: terms.id,
    acceptedAt: day(2), contacts: [{ email: actor, role: 'sales' }, { email: finance.actor, role: 'finance' }], evidence: 'agreement' })
  await call(3, 'claim.record', { id: 'intro', partnerId, actor, customer, offering, kind: 'introduction',
    occurredAt: day(3), evidence: 'crm/1' })
  await call(5, 'source.reconcile', { facts: [sale] })
  await call(5, 'claim.resolve', { saleId: sale.id })
  await call(5, 'commission.reconcile')
  await call(10, 'payout.prepare', batch('original', 10))
  await call(11, 'payout.record_receipts', receipt)
  await call(20, 'source.reconcile', { facts: [refund, renewal] })
  await call(20, 'claim.resolve', { saleId: renewal.id })
  await call(20, 'commission.reconcile')

  // Retained preparation from 3c94bb51. Today's planner would withhold the refund.
  book.batches.push({ ...batch('later', 21), lineIds: ['commission:2', 'commission:3'], cents: 500 })
  book.extra['payout.batches'].push({
    batchId: 'later', preparedAt: day(21), preparedBy: owner.actor, supersededBy: null, rows: [
      { lineId: 'commission:2', saleId: sale.id, factId: refund.id, termsId: terms.id, basis: -2500, cents: -500,
        remainingCents: -500, occurredAt: day(15), maturesAt: day(15), reason: 'Succeeded refund', factKind: 'refund',
        sourceEvidence: refund.evidence, minimumCents: 0, hold: null, payableCents: 0 },
      { lineId: 'commission:3', saleId: renewal.id, factId: renewal.id, termsId: terms.id, basis: 5000, cents: 1000,
        remainingCents: 1000, occurredAt: day(20), maturesAt: day(20), reason: 'Collected revenue', factKind: 'sale',
        sourceEvidence: renewal.evidence, minimumCents: 0, hold: null, payableCents: 500 },
    ],
  })
  const paid = event('journal-2', 500, { batchId: 'later', occurredAt: day(22) })
  await call(22, 'payout.record_receipts', paid)
  book = JSON.parse(JSON.stringify(book))
  await call(23, 'payout.record_receipts', paid)
  const balances = async n => (await call(30, 'report.run', { end: day(n) })).balances
  const before = await balances(21)
  assert.deepEqual([before.owedCents, before.manualReviewCents, before.appliedManualReviewCents], [1000, 500, 0])
  for (const ctx of [owner, finance]) {
    const statement = await call(23, 'payout.export', { id: 'later' }, ctx)
    assert.deepEqual([statement.offsetCents, statement.settledCents, statement.receipts.length, statement.availableToSubmitCents],
      [500, 500, 1, 0])
    const { balances: b, lines, exceptions, byPartner } = await call(23, 'report.run', {}, ctx)
    assert.deepEqual(b, byPartner[0].balances)
    assert.deepEqual([b.settledCents, b.pendingCents, b.owedCents, b.manualReviewCents, b.appliedManualReviewCents],
      [2500, 0, 0, 0, 500])
    const line = lines.find(row => row.factId === refund.id)
    assert.equal(line.appliedManualReviewCents, 500)
    assert.deepEqual(exceptions, [{ code: 'refund_manual_review_offset', recordId: line.id, partnerId, batchId: 'later' }])
    const { csv } = await call(23, 'report.export', {}, ctx)
    assert.match(csv, /^"exception",.*"refund_manual_review_offset",.*"later","commission:2",/m)
    assert.match(csv, /^"commission_line","commission:2",.*"manual-review",,500,,/m)
    assert.equal(csv.match(/"appliedManualReviewCents",500\r\n/g)?.length, 2)
  }
  assert.equal((await call(23, 'payout.prepare', batch('next', 23))).availableToSubmitCents, 0)
  await call(24, 'payout.record_receipts', { ...paid, id: 'return-2', status: 'returned',
    occurredAt: day(24), returnEvidence: 'finance/return-2' })
  const back = await balances(24)
  assert.deepEqual([back.settledCents, back.owedCents, back.manualReviewCents, back.appliedManualReviewCents], [2000, 1000, 500, 0])
  assert.equal((await balances(22)).appliedManualReviewCents, 500)
  await call(25, 'payout.record_receipts', event('journal-3', 500, { batchId: 'later', occurredAt: day(25) }))
  const third = { ...renewal, id: 'third', saleId: 'third', cents: 4000, occurredAt: day(26), evidence: 'billing/3' }
  await call(26, 'source.reconcile', { facts: [third] })
  await call(26, 'claim.resolve', { saleId: third.id })
  await call(26, 'commission.reconcile')
  const later = await call(27, 'payout.prepare', batch('third-close', 27))
  assert.deepEqual([later.availableToSubmitCents, later.offsetCents, (await balances(27)).appliedManualReviewCents], [800, 0, 500])
})
