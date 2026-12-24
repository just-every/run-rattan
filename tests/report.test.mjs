import { cohortPage } from '../src/rattan/report/cohort-page.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { commands as billing } from '../src/rattan/billing/index.ts'
import { commands as payout } from '../src/rattan/payout/index.ts'
import { checkReport, contradict, contradictions } from './withheld.mjs'
import { emptyBook } from '../src/rattan/model.ts'
import { commands } from '../src/rattan/report/index.ts'

const owner = { actor: 'owner@example.test', role: 'owner', now: '2026-02-02T10:00:00Z' }
const finance = { ...owner, actor: 'FINANCE@example.test', role: 'finance', partnerId: '=Agency A' }
const jan = { start: '2026-01-01', end: '2026-01-31' }
const a = finance.partnerId
const b = 'private-agency-b'
const run = (book, input = {}, context = owner) => commands['report.run'](book, input, context)
const exportReport = (book, input = {}, context = owner) => commands['report.export'](book, input, context)

function bookWithHistory() {
  const book = emptyBook()
  const sale = (id, customer, occurredAt, cents, mode = 'live') =>
    ({ id, saleId: id, kind: 'sale', customer, offering: 'plan', occurredAt, cents, mode, evidence: 'billing:' + id })
  const sold = sale('sale-1', 'private prospect 1', '2026-01-05T00:00:00Z', 10_000)
  const held = sale('sale-2', 'private prospect 2', '2026-01-31T23:59:59.999Z', 4_000)
  const shadow = sale('sale-3', 'private prospect 2', '2026-01-31T00:00:00Z', 4_000, 'shadow')
  const refund = { ...sold, id: 'refund-1', kind: 'refund', cents: 2500,
    occurredAt: '2026-01-15T00:00:00Z', evidence: 'billing:refund-1' }
  const openDispute = { ...sold, id: 'unposted-dispute', kind: 'dispute', cents: 500,
    occurredAt: '2026-01-19T00:00:00Z' }
  book.facts.push(sold, refund, held, shadow, openDispute)
  book.terms.push({
    id: 'agency-terms', programme: 'programme', track: 'agency', offering: 'plan',
    effectiveAt: '2025-12-01', windowDays: 90, holdDays: 0, renewalDays: 365,
    rateBps: 2000, bounty: 0, minimum: 0, disclosure: 'Referral fee may apply',
    precedence: 'introduction', bountyRefund: 'prorate',
  }, {
    id: 'affiliate-terms', programme: 'programme', track: 'affiliate', offering: 'plan',
    effectiveAt: '2025-12-01', windowDays: 90, holdDays: 30, renewalDays: 365,
    rateBps: 2000, bounty: 0, minimum: 0, disclosure: 'Referral fee may apply',
    precedence: 'code', bountyRefund: 'prorate',
  })
  book.partners.push({
    id: a, name: 'Agency A', termsId: 'agency-terms',
    acceptedAt: '2025-12-01', evidence: 'acceptance:a',
    contacts: [{ email: 'finance@example.test', role: 'finance' }, { email: 'sales@example.test', role: 'sales' }],
  }, {
    id: b, name: 'Private Agency B', termsId: 'affiliate-terms',
    acceptedAt: '2025-12-01', evidence: 'acceptance:b', contacts: [],
  })
  const claim = (id, partnerId, { customer }, kind, termsId) => ({
    id, partnerId, customer, offering: 'plan', kind, termsId,
    occurredAt: '2025-12-20T00:00:00Z', evidence: 'Contact private@example.test', actor: 'submitter@example.test',
  })
  book.claims.push(
    claim('claim-a', a, sold, 'introduction', 'agency-terms'),
    claim('rival-claim', b, sold, 'link', 'affiliate-terms'),
    claim('claim-2', b, held, 'link', 'affiliate-terms'),
    { ...claim('stage-only', a, held, 'registration', 'agency-terms'), occurredAt: '2026-01-06T00:00:00Z' },
  )
  book.decisions.push(
    { saleId: sold.id, claimId: 'rival-claim', considered: ['rival-claim'], reason: 'Original link' },
    { saleId: sold.id, claimId: 'claim-a', considered: ['rival-claim', 'claim-a'], reason: 'Introduced before ' + b },
    { saleId: held.id, claimId: 'claim-2', considered: ['claim-2'], reason: 'Verified link' },
    { saleId: shadow.id, claimId: 'claim-2', considered: ['claim-2'], reason: 'Verified shadow link' },
  )
  const line = (id, fact, claimId, partnerId, termsId, basis, cents, maturesAt = fact.occurredAt) => ({
    id, saleId: fact.saleId, factId: fact.id, claimId, partnerId, termsId, basis, cents,
    occurredAt: fact.occurredAt, mode: fact.mode, maturesAt, reason: 'Ledger memo mentioning ' + b,
  })
  book.lines.push(
    line('original-rival-line', sold, 'rival-claim', b, 'affiliate-terms', 10_000, 2000),
    line('rival-correction', sold, 'rival-claim', b, 'affiliate-terms', -10_000, -2000),
    line('line-a', sold, 'claim-a', a, 'agency-terms', 10_000, 2000),
    line('refund-line', refund, 'claim-a', a, 'agency-terms', -2500, -500),
    line('held-line', held, 'claim-2', b, 'affiliate-terms', 4000, 800, '2026-03-02T00:00:00Z'),
    line('shadow-line', shadow, 'claim-2', b, 'affiliate-terms', 4000, 800),
  )
  book.batches.push({
    id: 'batch-a', partnerId: a, mode: 'live', lineIds: ['line-a', 'refund-line'],
    cents: 1500, cutoff: '2026-01-20T00:00:00Z',
  })
  book.receipts.push({
    id: 'receipt-a', batchId: 'batch-a', status: 'settled', cents: 600,
    evidence: 'transfer with finance@example.test on file', occurredAt: '2026-01-21T00:00:00Z',
  }, {
    id: 'pending-a', batchId: 'batch-a', status: 'unknown', cents: 900,
    evidence: 'provider reconciliation', occurredAt: '2026-01-22T00:00:00Z',
  })
  book.receipts.push({ ...book.receipts[0] })
  return book
}

test('period and cutoff reconcile effective revenue, signed ledger entries and evidenced partial settlement', () => {
  const book = bookWithHistory()
  const original = structuredClone(book)
  const report = run(book, jan)
  assert.equal(report.cutoff, '2026-01-31T23:59:59.999Z')
  assert.equal(report.totals.saleCount, 2)
  assert.equal(report.totals.grossBasisCents, 14_000)
  assert.equal(report.totals.basisAdjustmentsCents, -2500)
  assert.equal(report.totals.netBasisCents, 11_500)
  assert.equal(report.totals.netCommissionCents, 2300)
  assert.equal(report.balances.heldCents, 800)
  assert.equal(report.balances.maturedCents, 1500)
  assert.equal(report.balances.settledCents, 600)
  assert.equal(report.balances.pendingCents, 1700)
  assert.equal(report.balances.maturedOutstandingCents, 900)
  assert.equal(report.byTrack.find(row => row.track === 'agency').netBasisCents, 7500)
  assert.equal(report.byClaimKind.find(row => row.kind === 'link').netBasisCents, 4000)
  assert.deepEqual(report.sales[0].basisLineIds, ['line-a', 'refund-line'])
  assert.ok(report.facts.some(row => row.id === 'refund-1' && row.lineIds.includes('refund-line')))
  assert.ok(report.exceptions.some(row => row.code === 'adjustment_without_line'))
  assert.ok(report.exceptions.some(row => row.code === 'receipt_unknown'))
  assert.equal(run(book, { ...jan, mode: 'shadow' }).totals.netCommissionCents, 800)
  const refundOnly = run(book, { start: '2026-01-15', end: '2026-01-15' })
  assert.equal(refundOnly.totals.saleCount, 0)
  assert.equal(refundOnly.totals.netBasisCents, -2500)
  assert.equal(refundOnly.totals.netCommissionCents, -500)

  const later = run(book, { start: '2026-01-22', end: '2026-02-28' })
  assert.equal(later.cutoff, '2026-02-02T10:00:00.000Z')
  assert.equal(later.totals.settledCents, 0)
  assert.equal(later.balances.settledCents, 600)
  assert.equal(later.receipts.find(row => row.id === 'receipt-a').inPeriod, false)
  assert.deepEqual(book, original)

  book.receipts.push({
    ...book.receipts[0], id: 'over-batch', cents: 1000,
  })
  const excess = run(book, jan)
  assert.equal(excess.totals.recordedSettledCents, 1600)
  assert.equal(excess.totals.settledCents, 0)
  assert.ok(excess.exceptions.some(row => row.code === 'settlement_exceeds_batch'))
})

test('finance scope is enforced for JSON and CSV, including old claims, decisions and invalid batch links', () => {
  const book = bookWithHistory()
  book.batches.push({
    ...book.batches[0], id: 'invalid-batch', lineIds: ['original-rival-line'], cents: 2000,
  })
  book.receipts.push({
    ...book.receipts[0], id: 'invalid-receipt', batchId: 'invalid-batch', cents: 1000,
  })
  const report = run(book, jan, finance)
  assert.equal(report.totals.netBasisCents, 7500)
  assert.equal(report.totals.netCommissionCents, 1500)
  assert.equal(report.totals.settledCents, 600)
  assert.equal(report.totals.recordedSettledCents, 600)
  assert.equal(report.batches.find(row => row.id === 'invalid-batch').reconciled, false)
  const { csv, contentType } = exportReport(book, jan, finance)
  assert.equal(contentType, 'text/csv; charset=utf-8')
  assert.ok(csv.includes('"\'=Agency A"'))
  assert.ok(csv.includes(',-2500,'))
  assert.ok(csv.endsWith('\r\n'))
  for (const privateText of [b, 'rival-claim', 'original-rival-line', 'private prospect',
    'private@example.test', 'finance@example.test', 'sale-2', 'invalid-receipt']) {
    assert.ok(!JSON.stringify(report).includes(privateText), privateText)
    assert.ok(!csv.includes(privateText), privateText)
  }
  for (const call of [run, exportReport]) {
    assert.throws(() => call(book, { partnerId: b }, finance), /access denied/)
    assert.throws(() => call(book, jan, { ...finance, actor: 'unrelated@example.test' }), /access denied/)
    assert.throws(() => call(book, jan, { ...finance, actor: 'sales@example.test', role: 'sales' }), /access denied/)
    assert.throws(() => call(book, jan, { ...finance, partnerId: undefined }), /access denied/)
  }
})

test('campaign observations require evidence and stay separate from collections and settlement', () => {
  const book = bookWithHistory()
  const base = { mode: 'live', partnerId: a, occurredAt: '2026-01-27T00:00:00Z', evidence: 'tracking:event' }
  book.extra.report = [
    { ...base, id: 'real-click', type: 'click' },
    { ...base, id: 'empty-click', type: 'click', evidence: '' },
    { ...base, id: 'recorded-stage', type: 'stage', claimId: 'stage-only', stage: 'won' },
    { ...base, id: 'influence-1', type: 'influence', claimId: 'stage-only', saleId: 'sale-2', cents: 999999 },
    { ...base, id: 'influence-2', type: 'influence', claimId: 'stage-only', saleId: 'sale-2' },
    { ...base, id: 'influence-3', type: 'influence', claimId: 'stage-only', saleId: 'missing-sale' },
    { ...base, id: 'click-coverage', type: 'coverage', source: 'clicks', start: '2026-01-10', end: '2026-01-25' },
    { ...base, id: 'rival-click', partnerId: b, type: 'click' },
  ]
  const report = run(book, jan)
  assert.equal(report.totals.clickCount, 2)
  assert.equal(report.totals.influencedSaleCount, 1)
  assert.equal(report.totals.influencedCollectedCents, 4000)
  assert.equal(report.totals.netBasisCents, 11_500)
  assert.equal(report.totals.settledCents, 600)
  assert.equal(report.claims.find(row => row.id === 'stage-only').paidAttributable, false)
  assert.deepEqual(report.byClaimStage, [{ stage: 'won', claimCount: 1 }])
  assert.equal(report.coverage.intervals[0].start, '2026-01-10T00:00:00.000Z')
  assert.equal(report.coverage.invalidObservationCount, 2)
  const scoped = run(book, jan, finance)
  assert.equal(scoped.totals.clickCount, 1)
  assert.equal(scoped.totals.netBasisCents, 7500)
})

test('invalid filters fail closed and CSV encodes text formulas, quotes and multiline fields', () => {
  const book = bookWithHistory()
  for (const input of [
    null, [], { actor: owner.actor }, { mode: 'production' }, { start: '2026-02-30' },
    { start: '2026-01-11', end: '2026-01-10' }, { end: '2026-01-01T24:00:00Z' },
    { start: '2030-01-01' }, { end: '2026-01-31\n' },
  ]) assert.throws(() => run(book, input), /Invalid report|starts after/)
  assert.throws(() => run(book, { data: { mode: 'live' } }), /Unexpected "data"\. The filters are partnerId, mode, start, end, outcomesThrough$/)
  book.facts[0].evidence = ' \t\u200B=HYPERLINK("example")\nnext'
  const { csv } = exportReport(book, jan)
  assert.ok(csv.includes('"\' \t\u200B=HYPERLINK(""example"")\nnext"'))
  assert.ok(csv.includes('"\'=Agency A"'))
})

function heldBook() {
  const book = bookWithHistory()
  book.batches = []
  book.receipts = []
  const later = book.lines.splice(1)
  const prepare = payout['payout.prepare']
  const scope = { mode: 'live', cutoff: '2026-01-20' }
  const earlier = { ...owner, now: '2026-01-20' }
  prepare(book, { ...scope, id: 'original', partnerId: b }, earlier)
  book.lines.push(...later)
  const batch = prepare(book, { ...scope, id: 'empty', partnerId: a }, earlier)
  assert.deepEqual([batch.lineIds, batch.cents, batch.availableToSubmitCents], [[], 0, 0])
  assert.deepEqual(batch.withheld.map(row => row.hold), ['collection-reserved', 'nonpositive-balance'])
  return book
}

test('An empty payout needs a matching nonpayable snapshot and no receipts', () => {
  const book = heldBook()
  const empty = book.batches.at(-1)
  const snapshot = book.extra['payout.batches'].pop()
  const flagged = () => run(book, jan, finance).exceptions.some(row =>
    row.code === 'batch_not_reconciled' && row.recordId === empty.id)
  assert.equal(flagged(), true)
  book.extra['payout.batches'].push(snapshot)
  const [row] = snapshot.rows
  assert.equal(flagged(), false)
  row.payableCents = 1
  assert.equal(flagged(), true)
  row.payableCents = 0
  row.lineId = 'original-rival-line'
  assert.equal(flagged(), true)
  row.lineId = 'line-a'
  book.receipts.push({ id: 'unsupported', batchId: empty.id, status: 'settled', cents: 1,
    occurredAt: '2026-01-21', evidence: 'unsupported' })
  assert.equal(flagged(), true)
  assert.equal(run(book, jan, finance).receipts.some(row => row.id === 'unsupported'), false)
})

test('owner and finance need complete, independently supported withheld rows', () => {
  const book = heldBook()
  const missed = []
  for (const [name, change] of Object.entries(contradictions)) {
    const altered = contradict(book, 'empty', change)
    const before = structuredClone(altered)
    for (const ctx of [owner, finance]) {
      const report = run(altered, jan, ctx)
      if (!checkReport(report, 'empty', 0, ctx === finance)) missed.push(ctx.role + ' ' + name)
      else assert.match(exportReport(altered, jan, ctx).csv, /batch_not_reconciled/)
    }
    assert.deepEqual(altered, before)
  }
  assert.deepEqual(missed, [])
})

test('later releases and backdated returns do not rewrite the evidence at preparation', () => {
  const book = heldBook()
  const valid = () => {
    for (const ctx of [owner, finance]) {
      const report = run(book, jan, ctx)
      assert.ok(report.batches.find(row => row.id === 'empty').reconciled)
      assert.ok(!report.exceptions.some(row => row.recordId === 'empty'))
    }
  }
  valid()
  payout['payout.record_receipts'](book, { id: 'failed', batchId: 'original', cents: 0,
    evidence: 'withdrawn', occurredAt: '2026-01-25', status: 'failed' }, owner)
  const rest = { ...book.facts.find(fact => fact.id === 'refund-1'), id: 'return',
    occurredAt: '2026-01-19T00:00:00Z', cents: 7500, evidence: 'billing:return' }
  billing['source.reconcile'](book, { facts: [rest] }, owner)
  book.lines.push({ ...book.lines.find(line => line.id === 'refund-line'), id: 'return-line',
    factId: rest.id, occurredAt: rest.occurredAt, maturesAt: rest.occurredAt, basis: -7500, cents: -1500 })
  valid()
  const next = payout['payout.prepare'](book, { id: 'next', partnerId: a, mode: 'live', cutoff: jan.end }, owner)
  assert.deepEqual(next.withheld.map(row => row.hold), Array(3).fill('nonpositive-balance'))
  valid()
  assert.ok(run(book, jan, finance).batches.every(row => row.reconciled))

  // Both records still need their own independent evidence.
  book.extra['payout.batches'][0].rows[0].saleId = 'unrelated'
  assert.ok(checkReport(run(book, jan, finance), 'empty', 0, true))
})

test('native timing, minimum, offset and settled-balance holds reconcile to their own cutoff', () => {
  const book = bookWithHistory()
  book.batches = []
  book.receipts = []
  book.terms[0].minimum = 1600
  const prepare = (id, partnerId, cutoff) =>
    payout['payout.prepare'](book, { id, partnerId, mode: 'live', cutoff }, owner)
  assert.deepEqual(prepare('minimum', a, jan.end).withheld.map(row => row.hold),
    ['below-minimum', 'below-minimum'])
  assert.deepEqual(prepare('offset', a, '2026-01-10').withheld.map(row => row.hold),
    ['pending-offset', 'after-cutoff'])
  assert.deepEqual(prepare('held', b, '2026-01-31T23:59:59.999Z').withheld.map(row => row.hold),
    ['nonpositive-balance', 'nonpositive-balance', 'immature'])
  assert.ok(run(book, jan).batches.every(row => row.reconciled))
  assert.ok(run(book, jan, finance).batches.every(row => row.reconciled))
  assert.equal(run(book, jan, finance).batches.length, 2)

  const paid = bookWithHistory()
  paid.batches = []
  paid.receipts = []
  const refund = paid.lines.splice(3, 1)[0]
  const scope = { partnerId: a, mode: 'live', cutoff: '2026-01-10' }
  payout['payout.prepare'](paid, { ...scope, id: 'paid' }, { ...owner, now: scope.cutoff })
  payout['payout.record_receipts'](paid, { id: 'journal', batchId: 'paid', status: 'settled',
    occurredAt: '2026-01-11', cents: 2000, evidence: 'paid-in-full' }, { ...owner, now: '2026-01-11' })
  paid.lines.push(refund)
  const carry = payout['payout.prepare'](paid, { ...scope, id: 'carry', cutoff: jan.end }, owner)
  assert.deepEqual(carry.withheld.map(row => row.remainingCents), [-500])
  for (const ctx of [owner, finance]) {
    const report = run(paid, jan, ctx)
    assert.ok(report.batches.find(row => row.id === 'carry').reconciled)
    assert.equal(report.balances.settledCents, 2000)
  }
  paid.extra['payout.receipts'] = []
  assert.ok(checkReport(run(paid, jan, finance), 'carry', 2000, true))
})

test('cohort pages keep exceptions and exclusions visible and refuse oversized individual records', () => {
  const book = bookWithHistory()
  const filters = { start: '2025-12-01', end: jan.end, outcomesThrough: jan.end }
  const input = { ...filters, cohortPage: {} }
  book.facts.push({ ...book.facts[0] })
  book.claims.push({ ...book.claims[0], id: 'invalid-referral', termsId: 'unknown' })
  const full = run(book, filters).cohort
  const page = cohortPage(book, input, owner)
  assert.deepEqual(page.totals, full.totals)
  assert.equal(page.coverage.completeness, 'unknown')
  assert.equal(page.coverage.exceptionCount, 1)
  assert.equal(page.coverage.excludedReferralCount, 1)
  assert.deepEqual(page.items.filter(r => r.type === 'exception').map(({ type, ...r }) => r), full.coverage.exceptions)
  assert.deepEqual(page.items.filter(r => r.type === 'excludedReferral').map(({ type, ...r }) => r), full.coverage.excludedReferrals)
  assert.equal(page.nextOffset, null)
  assert.throws(() => cohortPage(book, input, finance), /Owner access/)
  book.terms[0].programme = '界'.repeat(9000)
  assert.throws(() => cohortPage(book, input, owner), /exceeds page size/)
})
