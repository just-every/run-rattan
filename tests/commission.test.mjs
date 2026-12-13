import assert from 'node:assert/strict'
import test from 'node:test'
import { commands } from '../src/rattan/commission/index.ts'
import { emptyBook } from '../src/rattan/model.ts'

const owner = { actor: 'owner@example.test', now: '2026-04-01T00:00:00Z', origin: 'test', role: 'owner' }
const baseline = '2026-01-01T00:00:00Z'

function sale(id, overrides = {}) {
  return {
    id, saleId: id, customer: 'account', offering: 'service', mode: 'live',
    occurredAt: baseline, kind: 'sale', cents: 10_000, evidence: 'collection-' + id,
    ...overrides,
  }
}

function adjustment(original, id, kind, cents, occurredAt) {
  return { ...original, id, kind, cents, occurredAt, evidence: 'adjustment-' + id }
}

function decide(book, saleId, claimId, reason = 'Matched collection evidence') {
  const decision = { saleId, claimId, considered: claimId === null ? [] : [claimId], reason }
  book.decisions = book.decisions.filter(record => record.saleId !== saleId)
  book.decisions.push(decision)
}

function setup(original = sale('sale-1'), overrides = {}) {
  const book = emptyBook()
  book.terms.push({
    id: 'terms-1', programme: 'programme', track: 'agency', offering: original.offering,
    effectiveAt: '2025-12-01T00:00:00Z', windowDays: 90, holdDays: 14, renewalDays: 30,
    rateBps: 2_000, bounty: 0, minimum: 0, disclosure: 'Terms disclosure',
    precedence: 'first', bountyRefund: 'prorate', ...overrides,
  })
  book.claims.push({
    id: 'claim-1', partnerId: 'partner-1', customer: original.customer, offering: original.offering,
    kind: 'introduction', occurredAt: '2025-12-10T00:00:00Z', actor: owner.actor,
    evidence: 'private-claim-evidence', termsId: book.terms[0].id,
  })
  book.facts.push(original)
  decide(book, original.id, 'claim-1')
  return book
}

function run(command, book, input = {}, ctx = owner) {
  return commands['commission.' + command](book, input, ctx)
}

function effects(lines) {
  return lines.map(({ factId, basis, cents }) => [factId, basis, cents])
}

function totals(lines) {
  return lines.reduce(({ basis, cents }, line) => ({
    basis: basis + line.basis, cents: cents + line.cents,
  }), { basis: 0, cents: 0 })
}

test('accrues eligible net collections and appends independent refunds after settlement', () => {
  const original = sale('sale-1')
  const book = setup(original)
  book.facts.push(sale('discounted', { cents: 7_000, occurredAt: '2026-01-10T00:00:00Z' }))
  const before = structuredClone(book)
  const preview = run('preview', book)
  assert.deepEqual(book, before)
  assert.deepEqual(effects(preview.lines), [['sale-1', 10_000, 2_000], ['discounted', 7_000, 1_400]])
  assert.deepEqual(run('reconcile', book), preview)

  const accrued = structuredClone(book.lines[0])
  assert.equal(accrued.maturesAt, '2026-01-15T00:00:00.000Z')
  book.batches.push({ id: 'batch', partnerId: accrued.partnerId, mode: 'live', lineIds: [accrued.id], cents: 2_000, cutoff: owner.now })
  book.receipts.push({ id: 'receipt', batchId: 'batch', status: 'settled', cents: 2_000, evidence: 'finance-reference', occurredAt: owner.now })
  const { batches, receipts } = structuredClone(book)

  book.facts.push(
    adjustment(original, 'refund-2', 'refund', 2_500, '2026-02-02T00:00:00Z'),
    adjustment(original, 'refund-1', 'refund', 2_500, '2026-02-01T00:00:00Z'),
  )
  const first = run('reconcile', book)
  assert.deepEqual(effects(first.lines), [['refund-1', -2_500, -500], ['refund-2', -2_500, -500]])
  assert.deepEqual(totals(book.lines.filter(line => line.saleId === original.id)), { basis: 5_000, cents: 1_000 })
  const explained = run('explain', book, { lineId: first.lines[0].id })
  assert.equal(explained.fact.evidence, 'adjustment-refund-1')
  assert.equal(explained.sale.evidence, 'collection-sale-1')
  assert.equal(explained.terms.id, 'terms-1')
  assert.equal(explained.calculation.accrualLineId, accrued.id)
  assert.equal(explained.line.maturesAt, '2026-02-01T00:00:00.000Z')

  book.facts.push(adjustment(original, 'refund-3', 'refund', 5_000, '2026-02-03T00:00:00Z'))
  assert.deepEqual(effects(run('reconcile', book).lines), [['refund-3', -5_000, -1_000]])
  assert.deepEqual(run('reconcile', book), { lines: [], issues: [] })
  assert.deepEqual(book.lines[0], accrued)
  assert.deepEqual(book.batches, batches)
  assert.deepEqual(book.receipts, receipts)
})

test('rounds the remaining amount before differencing and accepts safe large cents', () => {
  const original = sale('fractional', { cents: 30 })
  const book = setup(original, { rateBps: 500 })
  book.facts.push(
    adjustment(original, 'r1', 'refund', 10, '2026-01-02T00:00:00Z'),
    adjustment(original, 'r2', 'refund', 10, '2026-01-03T00:00:00Z'),
    adjustment(original, 'r3', 'refund', 10, '2026-01-04T00:00:00Z'),
  )
  assert.deepEqual(effects(run('reconcile', book).lines), [
    ['fractional', 30, 2], ['r1', -10, -1], ['r2', -10, 0], ['r3', -10, -1],
  ])

  const full = setup(sale('large', { cents: Number.MAX_SAFE_INTEGER }), { rateBps: 5_000 })
  assert.equal(run('reconcile', full).lines[0].cents, 4_503_599_627_370_496)
})

test('opens, wins and loses scoped dispute amounts without exceeding collected basis', () => {
  const original = sale('disputed')
  const book = setup(original)
  book.facts.push(
    adjustment(original, 'open', 'dispute', 7_500, '2026-01-02T00:00:00Z'),
    adjustment(original, 'refund', 'refund', 5_000, '2026-01-03T00:00:00Z'),
    adjustment(original, 'won', 'won', 5_000, '2026-01-04T00:00:00Z'),
    adjustment(original, 'lost', 'lost', 2_500, '2026-01-05T00:00:00Z'),
    adjustment(original, 'unsupported', 'won', 2_500, '2026-01-06T00:00:00Z'),
    { ...adjustment(original, 'wrong-mode', 'refund', 500, '2026-01-06T00:00:00Z'), mode: 'test' },
  )
  const preview = run('preview', book)
  const shuffled = structuredClone(book)
  shuffled.facts.reverse()
  assert.deepEqual(run('reconcile', shuffled), preview)
  assert.deepEqual(effects(run('reconcile', book).lines), [
    ['disputed', 10_000, 2_000], ['open', -7_500, -1_500], ['refund', -2_500, -500], ['won', 2_500, 500],
  ])
  assert.deepEqual(preview.issues.map(issue => issue.factId), ['unsupported', 'wrong-mode'])
  assert.deepEqual(totals(book.lines), { basis: 2_500, cents: 500 })
  assert.equal(run('reconcile', book).lines.length, 0)
})

test('reanchors late collections by occurrence and retains the original terms and mode', () => {
  const latest = sale('late', { occurredAt: '2026-02-10T00:00:00Z' })
  const book = setup(latest)
  run('reconcile', book)
  const first = sale('first')
  const renewal = sale('boundary', { occurredAt: '2026-01-31T00:00:00Z' })
  const sandbox = sale('test-first', { mode: 'test', occurredAt: '2026-02-10T00:00:00Z' })
  const orphanRefund = adjustment(renewal, 'early-arrival', 'refund', 2_500, '2026-02-02T00:00:00Z')
  book.terms.push({ ...book.terms[0], id: 'newly-published', rateBps: 4_000 })
  book.facts.push(orphanRefund)
  assert.equal(run('preview', book).issues[0].factId, 'early-arrival')
  book.facts.push(renewal, sandbox, first)
  decide(book, first.id, 'claim-1')
  decide(book, sandbox.id, 'claim-1')

  const preview = run('preview', book, { saleId: renewal.id })
  const result = run('reconcile', book)
  assert.deepEqual(preview.lines, result.lines.filter(line => line.saleId === renewal.id))
  assert.deepEqual(effects(result.lines), [
    ['late', -10_000, -2_000], ['first', 10_000, 2_000],
    ['boundary', 10_000, 2_000], ['early-arrival', -2_500, -500], ['test-first', 10_000, 2_000],
  ])
  assert.ok(result.lines.every(line => line.termsId === 'terms-1'))
  assert.equal(result.lines.at(-1).mode, 'test')
  assert.deepEqual(run('reconcile', book), { lines: [], issues: [] })
})

test('recomputes source deltas when an earlier refund changes later rounding', () => {
  const original = sale('out-of-order', { cents: 30 })
  const book = setup(original, { rateBps: 500 })
  book.facts.push(adjustment(original, 'later', 'refund', 10, '2026-01-03T00:00:00Z'))
  const existing = run('reconcile', book).lines
  assert.deepEqual(effects(existing), [['out-of-order', 30, 2], ['later', -10, -1]])
  book.facts.push(adjustment(original, 'earlier', 'refund', 10, '2026-01-02T00:00:00Z'))
  assert.deepEqual(effects(run('reconcile', book).lines), [['earlier', -10, -1], ['later', 0, 1]])
  assert.deepEqual(book.lines.slice(0, existing.length), existing)
  assert.deepEqual(totals(book.lines), { basis: 10, cents: 1 })
  assert.deepEqual(run('reconcile', book), { lines: [], issues: [] })
})

test('supports first-sale-only terms and both fixed bounty refund rules', () => {
  for (const [bountyRefund, reduction] of [['full', -1_000], ['prorate', -250]]) {
    const original = sale('initial')
    const book = setup(original, { rateBps: 0, bounty: 1_000, bountyRefund })
    book.facts.push(
      sale('second', { occurredAt: '2026-01-02T00:00:00Z' }),
      adjustment(original, 'partial', 'refund', 2_500, '2026-01-03T00:00:00Z'),
    )
    assert.deepEqual(effects(run('reconcile', book).lines), [['initial', 10_000, 1_000], ['partial', -2_500, reduction]])
  }

  const book = setup(sale('first'), { renewalDays: 0 })
  book.facts.push(sale('same-time'))
  assert.deepEqual(effects(run('reconcile', book).lines), [['first', 10_000, 2_000]])
})

test('corrects current decisions with append-only deltas and preserves the recorded explanation', () => {
  const original = sale('corrected')
  const book = setup(original)
  book.facts.push(adjustment(original, 'adjustment', 'refund', 2_500, '2026-01-05T00:00:00Z'))
  run('reconcile', book)
  const history = structuredClone(book.lines)
  book.terms.push({ ...book.terms[0], id: 'assigned', rateBps: 4_000 })
  book.claims.push({ ...book.claims[0], id: 'changed', termsId: 'assigned', partnerId: 'other-partner' })
  decide(book, original.id, 'changed', 'Corrected attribution')
  const corrected = run('reconcile', book)
  assert.deepEqual(totals(corrected.lines.filter(line => line.partnerId === 'partner-1')), { basis: -7_500, cents: -1_500 })
  assert.deepEqual(totals(corrected.lines.filter(line => line.partnerId === 'other-partner')), { basis: 7_500, cents: 3_000 })
  assert.deepEqual(book.lines.slice(0, history.length), history)
  assert.equal(run('explain', book, { lineId: history[0].id }).calculation.decision.reason, 'Matched collection evidence')
  assert.equal(run('explain', book, { saleId: original.id }).decision.reason, 'Corrected attribution')

  decide(book, original.id, null, 'Excluded by collected evidence')
  assert.deepEqual(totals(run('reconcile', book).lines), { basis: -7_500, cents: -3_000 })
  assert.deepEqual(totals(book.lines), { basis: 0, cents: 0 })
  assert.deepEqual(run('reconcile', book), { lines: [], issues: [] })
  assert.equal(new Set(book.lines.map(line => line.id)).size, book.lines.length)
})

test('surfaces missing assigned evidence and scopes finance explanation by line', () => {
  const original = sale('qualification')
  const book = setup(original)
  book.facts.push(sale('trial', { cents: 0, occurredAt: '2025-12-30T00:00:00Z' }))
  const accrued = run('reconcile', book).lines[0]
  book.claims[0].termsId = 'missing-terms'
  const deferred = run('reconcile', book)
  assert.deepEqual(deferred.lines, [])
  assert.equal(deferred.issues[0].saleId, original.id)
  assert.equal(book.lines.length, 1)

  const finance = { ...owner, role: 'finance', partnerId: 'partner-1' }
  const own = run('explain', book, { lineId: accrued.id }, finance)
  assert.equal(own.line.cents, 2_000)
  assert.equal(own.rule.rateBps, 2_000)
  assert.doesNotMatch(JSON.stringify(own), /private-claim-evidence|collection-qualification|Matched collection evidence/)
  assert.throws(() => run('explain', book, { lineId: accrued.id }, { ...finance, partnerId: 'other' }), /not found/)
  assert.throws(() => run('explain', book, { saleId: original.id }, finance))
  assert.throws(() => run('explain', book, { lineId: accrued.id }, { ...finance, role: 'sales' }))
  assert.throws(() => run('preview', book, {}, finance))
  assert.throws(() => run('reconcile', book, {}, finance))
  assert.throws(() => run('reconcile', book, { saleId: original.id }))
  assert.throws(() => run('preview', book, { filter: { saleId: original.id } }))
  assert.throws(() => run('explain', book, { lineId: 123 }))
})
