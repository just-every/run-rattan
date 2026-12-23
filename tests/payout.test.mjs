import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyBook } from '../src/rattan/model.ts'
import { commands, exportEvidence } from '../src/rattan/payout/index.ts'
import { commands as portal } from '../src/rattan/portal/index.ts'
import { commands as report } from '../src/rattan/report/index.ts'
import { payouts } from '../src/rattan/view/management.ts'

const cutoff = '2026-06-30T23:59:59Z'
const accrued = '2026-06-01T12:00:00Z'
const now = '2026-07-04T12:00:00Z'
const owner = { role: 'owner', actor: 'owner@example.com', now, origin: 'https://example.com' }
const finance = { ...owner, role: 'finance', partnerId: 'agency', actor: 'finance@example.com' }

function setup() {
  const book = emptyBook()
  book.terms.push({
    id: 'terms:1', programme: 'partner', track: 'agency', offering: 'software',
    effectiveAt: accrued, windowDays: 30, holdDays: 0, renewalDays: 0,
    rateBps: 2000, bounty: 0, minimum: 100, disclosure: 'Paid referral',
    precedence: 'introduction', bountyRefund: 'prorate',
  })
  book.partners.push({
    id: 'agency', name: 'Agency', termsId: 'terms:1', acceptedAt: accrued, evidence: 'agreement',
    contacts: [{ email: finance.actor, role: 'finance' }, { email: 'sales@example.com', role: 'sales' }],
  }, {
    id: 'other', name: 'Other agency', termsId: 'terms:1', acceptedAt: accrued, evidence: 'other-agreement',
    contacts: [{ email: 'other@example.com', role: 'finance' }],
  })
  return book
}

function line(book, id, cents, opts = {}) {
  const {
    mode = 'live', partnerId = 'agency', occurredAt = accrued,
    maturesAt = occurredAt, saleId = id, termsId = 'terms:1',
  } = opts
  const kind = saleId === id ? 'sale' : 'refund'
  book.facts.push({
    id, saleId, kind, mode, occurredAt, customer: 'customer', offering: 'software',
    cents: Math.abs(cents) * 5, evidence: `private:${id}`,
  })
  book.lines.push({
    id, saleId, factId: id, partnerId, claimId: 'claim', termsId, mode,
    occurredAt, maturesAt, cents, basis: cents * 5, reason: `internal notes on ${id}`,
  })
}

function prepare(book, id = '__proto__', options = {}, ctx = owner) {
  return commands['payout.prepare'](book, { id, partnerId: 'agency', mode: 'live', cutoff, ...options }, ctx)
}

function statement(book, id = '__proto__', ctx = owner) {
  return commands['payout.export'](book, { id }, ctx)
}

function event(id, cents, options = {}) {
  return { id, cents, batchId: '__proto__', status: 'settled', evidence: `finance:${id}`, occurredAt: now, ...options }
}

function record(book, input, ctx = owner) {
  return commands['payout.record_receipts'](book, input, ctx)
}

test('prepares an itemized close and gives only the assigned finance contact its statement', () => {
  const book = setup()
  line(book, 'sale', 1000)
  line(book, 'offset', -250, { saleId: 'sale' })
  line(book, 'immature', 500, { maturesAt: '2026-07-01T00:00:00Z' })
  line(book, 'no terms', 90, { termsId: 'unmapped' })
  line(book, 'no proof', 120)
  book.facts.pop()
  line(book, 'shadow', 333, { mode: 'shadow' })
  line(book, 'other', 820, { partnerId: 'other' })

  const batch = prepare(book)
  assert.equal(batch.cents, 750)
  assert.equal(batch.currency, 'USD')
  assert.equal(batch.cutoff, '2026-06-30T23:59:59.000Z')
  assert.equal(batch.grossCents, 1000)
  assert.equal(batch.offsetCents, 250)
  assert.deepEqual(batch.withheld.map(row => [row.lineId, row.hold]), [
    ['immature', 'immature'], ['no proof', 'missing-source'], ['no terms', 'missing-terms'],
  ])
  assert.equal(batch.lines.find(row => row.lineId === 'offset').factKind, 'refund')
  assert.equal(batch.status, 'prepared')
  assert.deepEqual(prepare(book), batch)
  assert.throws(() => prepare(book, 'second'), /reserves/)
  assert.throws(() => prepare(book, batch.id, { mode: 'shadow' }), /different preparation fields/)

  const before = structuredClone(book)
  const own = statement(book, batch.id, finance)
  assert.equal(own.cents, 750)
  assert.equal(own.availableToSubmitCents, 0)
  assert.equal(own.lines.find(row => row.lineId === 'offset').factKind, 'refund')
  assert.equal(own.lines.some(row => 'reason' in row || 'sourceEvidence' in row), false)
  assert.throws(() => statement(book, batch.id, { ...finance, actor: 'sales@example.com' }), /denied/)
  assert.throws(() => statement(book, batch.id, { ...finance, role: 'sales' }), /denied/)
  assert.throws(() => statement(book, batch.id, {
    ...finance, partnerId: 'other', actor: 'other@example.com',
  }), /denied/)
  assert.throws(() => statement(book, 'missing', finance), /denied/)
  assert.throws(() => prepare(book, 'finance-batch', {}, finance), /owner/)
  assert.throws(() => record(book, event('finance-event', 50), finance), /owner/)
  assert.deepEqual(book, before)
  assert.equal(prepare(book, 'shadow-close', { mode: 'shadow' }).cents, 333)
})

test('a refund inside its hold does not stop the pay a partner earned on other sales', () => {
  const book = setup()
  const held = { occurredAt: '2026-06-20T00:00:00Z', maturesAt: '2026-07-20T00:00:00Z' }
  line(book, 'earned', 10875)
  line(book, 'held sale', 975, held)
  line(book, 'held refund', -975, { ...held, saleId: 'held sale' })
  const batch = prepare(book)
  assert.equal(batch.cents, 10875)
  assert.deepEqual(batch.withheld.map(row => [row.lineId, row.hold]), [['held refund', 'immature'], ['held sale', 'immature']])
  // A sale and its refund after the cutoff leave the prepared payout as it was.
  const later = { occurredAt: '2026-07-01T00:00:00Z', maturesAt: '2026-07-31T00:00:00Z' }
  line(book, 'later sale', 400, later)
  line(book, 'later refund', -400, { ...later, saleId: 'later sale' })
  assert.equal(statement(book).lines.some(row => row.hold), false)
  assert.equal(record(book, event('paid', 10875)).status, 'settled')

  // A refund of a commission that is already due still waits for its own date.
  const owed = setup()
  line(owed, 'earned', 1000)
  line(owed, 'refund', -250, { ...held, saleId: 'earned' })
  assert.deepEqual(prepare(owed).withheld.map(row => row.hold), ['pending-offset', 'immature'])
})

test('credits incremental verified settlements and keeps unknown fees visible', () => {
  const book = setup()
  line(book, 'sale', 1000)
  prepare(book)
  const submitted = event('submitted', 600, { status: 'submitted', evidence: 'wire:one' })
  const pending = record(book, submitted)
  assert.equal(pending.status, 'submitted')
  assert.equal(pending.settledCents, 0)
  assert.equal(pending.availableToSubmitCents, 0)

  assert.throws(() => record(book, event('other-wire', 400)), /pending transfer/)
  assert.throws(() => record(book, event('exceeds-attempt', 601, { evidence: 'wire:one' })), /conflicts/)
  const partial = event('part', 400, { evidence: 'wire:one', feeCents: 20 })
  const result = record(book, partial)
  assert.equal(result.status, 'submitted')
  assert.equal(result.settledCents, 400)
  assert.equal(result.outstandingCents, 600)
  assert.deepEqual(result.pendingTransfer, { evidence: 'wire:one', cents: 200 })
  assert.equal(result.availableToSubmitCents, 0)
  assert.equal(result.netSettledCents, 380)
  assert.equal(result.lines[0].settledCents, 400)
  assert.deepEqual(record(book, partial), result)
  assert.throws(() => record(book, { ...partial, cents: 401 }), /different evidence or fields/)
  assert.throws(() => record(book, { ...partial, id: 'duplicate evidence' }), /already recorded/)
  assert.throws(() => prepare(book, 'replacement'), /unresolved/)
  assert.throws(() => record(book, event('replacement-wire', 200)), /pending transfer/)

  const firstWire = record(book, event('rest of first wire', 200, { evidence: 'wire:one', feeCents: 0 }))
  assert.equal(firstWire.pendingTransfer, null)
  assert.equal(firstWire.outstandingCents, 400)
  assert.throws(() => record(book, { ...partial, id: 'duplicate evidence' }), /terminal receipt/)
  assert.throws(() => prepare(book, 'replacement'), /reserves/)
  assert.throws(() => record(book, event('too much', 401)), /outstanding/)

  const done = record(book, event('rest', 400))
  assert.equal(done.status, 'settled')
  assert.equal(done.settledCents, 1000)
  assert.equal(done.outstandingCents, 0)
  assert.equal(done.feesUnknown, true)
  assert.equal(done.recordedFeeCents, 20)
  assert.equal(done.netSettledCents, null)
  assert.equal(book.receipts.length, 4)
  assert.equal(prepare(book, 'next period').cents, 0)
})

test('a transfer the bank sent back is owed again and paid once more on the same batch', () => {
  const book = setup()
  line(book, 'sale', 7470)
  prepare(book, undefined, {}, { ...owner, now: '2026-07-01T10:00:00Z' })
  record(book, event('paid', 7470, { evidence: 'bank:29', occurredAt: '2026-07-01T11:00:00Z', feeCents: 0 }), { ...owner, now: '2026-07-01T12:00:00Z' })
  const back = event('back', 7470, { status: 'returned', evidence: 'bank:29', returnEvidence: 'bank:30 account closed', occurredAt: '2026-07-02T09:00:00Z' })
  assert.throws(() => record(book, { ...back, returnEvidence: ' ' }), /own record of a returned transfer/)
  assert.throws(() => record(book, { ...back, evidence: 'bank:30' }), /came back/)
  assert.throws(() => record(book, { ...back, cents: 7000 }), /whole settled amount/)
  const owed = record(book, back)
  assert.deepEqual([owed.status, owed.settledCents, owed.outstandingCents, owed.availableToSubmitCents], ['returned', 0, 7470, 7470])
  assert.deepEqual(record(book, back), owed)
  assert.throws(() => record(book, { ...back, id: 'again' }), /came back/)
  assert.throws(() => prepare(book, 'second'), /reserves/)
  const view = () => portal['portal.read_partner_view'](book, {}, finance).finance
  const recorded = () => report['report.run'](book, { mode: 'live' }, owner).balances.recordedSettledCents
  assert.deepEqual([view().balance.settledCents, view().balance.outstandingCents, recorded()], [0, 7470, 0])

  assert.match(payouts(book, owner, new URLSearchParams()), /\$74\.70 · returned</)
  assert.throws(() => record(book, event('same reference', 7470, { evidence: 'bank:29' })), /terminal/)
  assert.equal(record(book, event('repaid', 7470, { evidence: 'bank:31', occurredAt: '2026-07-03T09:00:00Z', feeCents: 0 })).netSettledCents, 7470)
  assert.deepEqual([view().balance.settledCents, view().balance.outstandingCents, recorded()], [7470, 0, 7470])
  assert.deepEqual(view().statements[0].receipts.map(row => row.status), ['settled', 'returned', 'settled'])
})

test('a transfer that left before its statement was written keeps its real date', () => {
  const book = setup(), written = { ...owner, now: '2026-07-04T12:00:00Z' }
  line(book, 'sale', 8970)
  prepare(book, 'late', { cutoff: '2026-07-01T09:00:00Z' }, written)
  const posted = { book: structuredClone(book), preparedBy: owner.actor, preparedAt: '2026-07-04T12:00:00.000Z' }
  const paid = event('paid', 8970, { batchId: 'late', evidence: 'bank:18', occurredAt: '2026-07-01T09:10:00Z' })
  assert.throws(() => record(book, { ...paid, occurredAt: '2026-07-01T08:00:00Z' }, written), /before this payout’s cutoff/)
  assert.throws(() => record(book, { ...paid, status: 'submitted' }, written), /before the payout was prepared/)
  assert.deepEqual([record(book, paid, written).outstandingCents, book.receipts[0].occurredAt], [0, '2026-07-01T09:10:00.000Z'])
  exportEvidence(book, { id: 'late' }, written, posted)
})

test('a last payment by hand to a partner who left closes a small and a waiting balance, once and never for too much', () => {
  const book = setup(), left = '2026-07-02T10:00:00.000Z', utcNow = '2026-07-04T12:00:00.000Z'
  book.terms[0].minimum = 5000
  line(book, 'small', 3000)
  line(book, 'waiting', 1000, { maturesAt: '2026-07-30T00:00:00Z' })
  line(book, 'later', 700, { occurredAt: '2026-07-03T00:00:00Z' })
  book.partners[0].endedAt = '2026-07-01T00:00:00.000Z'
  const paid = { cents: 4000, evidence: 'bank/77', occurredAt: left }
  const byHand = (id, change) => prepare(book, id, { cutoff: undefined, paid: { ...paid, ...change } })
  assert.equal(prepare(book, 'usual', { cutoff: left }).cents, 0)
  assert.throws(() => byHand('much', { cents: 4001 }), /USD 40\.01 is more than this partner is owed\. USD 40\.00 was earned here/)
  // A part closes its own batch and leaves the rest to the next one.
  const part = byHand('part', { cents: 2500, evidence: 'bank/76' })
  assert.deepEqual([part.status, part.settledCents, part.outstandingCents, part.availableToSubmitCents], ['failed', 2500, 1500, 0])
  const whole = byHand('last', { cents: 1500 })
  assert.deepEqual([whole.status, whole.settledCents, whole.outstandingCents, whole.availableToSubmitCents, whole.stale], ['settled', 1500, 0, 0, false])
  assert.throws(() => byHand('again', { cents: 100 }), /already recorded/)
  assert.throws(() => byHand('more', { cents: 100, evidence: 'bank/78' }), /more than this partner is owed\. USD 0\.00/)
  assert.deepEqual(byHand('last', { cents: 1500 }).receipts, whole.receipts)
  assert.equal(statement(book, 'last', finance).settledCents, 1500)
  exportEvidence(book, { id: 'last' }, owner, { book: structuredClone(book), preparedBy: owner.actor, preparedAt: utcNow })
  // What was earned after the payment is still owed, under the usual rules.
  assert.deepEqual(prepare(book, 'next', { cutoff: now }).withheld.map(row => [row.saleId, row.hold]), [['later', 'below-minimum']])
})

test('a return noticed after the next batch leaves that batch intact and can go on the one after', () => {
  const book = setup(), at = day => ({ ...owner, now: `2026-${day}T12:00:00Z` })
  line(book, 'june', 1000)
  prepare(book, 'one', {}, at('07-01'))
  const posted = { book: structuredClone(book), preparedBy: owner.actor, preparedAt: '2026-07-01T12:00:00.000Z' }
  record(book, event('paid one', 1000, { batchId: 'one', evidence: 'bank:1', occurredAt: '2026-07-01T12:00:00Z' }), at('07-01'))
  line(book, 'july', 500, { occurredAt: '2026-07-10T00:00:00Z' })
  prepare(book, 'two', { cutoff: '2026-07-31T00:00:00Z' }, at('08-01'))
  const second = { book: structuredClone(book), preparedBy: owner.actor, preparedAt: '2026-08-01T12:00:00.000Z' }
  record(book, event('back', 1000, { batchId: 'one', status: 'returned', evidence: 'bank:1', returnEvidence: 'bank:3', occurredAt: '2026-07-03T12:00:00Z' }), at('08-02'))
  const paid = record(book, event('paid two', 500, { batchId: 'two', evidence: 'bank:2', occurredAt: '2026-08-02T12:00:00Z' }), at('08-02'))
  assert.deepEqual([paid.stale, paid.outstandingCents], [false, 0])
  exportEvidence(book, { id: 'one' }, at('08-03'), posted)
  exportEvidence(book, { id: 'two' }, at('08-03'), second)

  record(book, event('closed', 0, { batchId: 'one', status: 'failed', evidence: 'bank:1', occurredAt: '2026-08-03T12:00:00Z' }), at('08-03'))
  assert.equal(prepare(book, 'three', { cutoff: '2026-08-31T00:00:00Z' }, at('09-01')).cents, 1000)
  exportEvidence(book, { id: 'one' }, at('09-02'), posted)
  exportEvidence(book, { id: 'two' }, at('09-02'), second)
})

test('blocks stale and uncertain replacements and reconciles the original transfer before reuse', () => {
  const book = setup()
  line(book, 'sale', 1200)
  line(book, 'first refund', -200, { saleId: 'sale' })
  prepare(book)
  const partial = record(book, event('part', 400, { feeCents: 0 }))
  assert.equal(partial.lines.find(row => row.lineId === 'first refund').appliedOffsetCents, -200)

  record(book, event('submitted', 400, { status: 'submitted', evidence: 'wire:uncertain' }))
  record(book, event('unknown', 0, { status: 'unknown', evidence: 'wire:uncertain' }))
  line(book, 'later refund', -250, { saleId: 'sale', occurredAt: '2026-07-02T10:00:00Z' })
  const stale = statement(book)
  assert.equal(stale.stale, true)
  assert.equal(stale.status, 'unknown')
  assert.equal(stale.availableToSubmitCents, 0)
  assert.equal(stale.changes.find(change => change.lineId === 'later refund').after.hold, 'after-cutoff')
  assert.equal(stale.changes.find(change => change.lineId === 'sale').after.hold, 'pending-offset')
  assert.throws(() => prepare(book, 'replacement', { cutoff: now }), /unresolved/)
  assert.throws(() => record(book, event('assumed failure', 0, { status: 'failed' })), /pending transfer/)

  const late = record(book, event('verified partial', 100, { evidence: 'wire:uncertain' }))
  assert.equal(late.status, 'unknown')
  assert.equal(late.settledCents, 500)
  assert.equal(late.pendingTransfer.cents, 300)
  assert.throws(() => prepare(book, 'replacement', { cutoff: now }), /unresolved/)
  const failed = event('verified failure', 0, { status: 'failed', evidence: 'wire:uncertain' })
  assert.equal(record(book, failed).status, 'failed')
  const replacement = prepare(book, 'replacement', { cutoff: now })
  assert.equal(replacement.grossCents, 500)
  assert.equal(replacement.offsetCents, 250)
  assert.equal(replacement.cents, 250)
  assert.equal(statement(book).supersededBy, 'replacement')
  assert.equal(record(book, failed).settledCents, 500)
  assert.throws(() => record(book, event('reused transfer', 100, {
    batchId: 'replacement', evidence: 'wire:uncertain',
  })), /another payout/)
  assert.equal(record(book, event('fresh transfer', 250, { batchId: 'replacement' })).outstandingCents, 0)
  assert.equal(prepare(book, 'next period', { cutoff: now }).cents, 0)
})

test('a stale batch reserves the original balance until the observed outcome is reconciled', () => {
  const book = setup()
  line(book, 'sale', 1000)
  prepare(book)
  line(book, 'backdated sale', 150)
  const stale = statement(book)
  assert.equal(stale.availableToSubmitCents, 0)
  assert.equal(stale.changes.find(change => change.lineId === 'backdated sale').before, null)
  assert.throws(() => prepare(book, 'replacement'), /reserves/)
  assert.throws(() => record(book, event('new submission', 1000, {status: 'submitted'})), /stale/)
  const paid = event('observed partial', 700)
  assert.equal(record(book, paid).settledCents, 700)
  assert.equal(record(book, paid).settledCents, 700)
  assert.throws(() => record(book, { ...paid, id: 'duplicate event' }), /terminal receipt/)
  assert.throws(() => prepare(book, 'replacement'), /reserves/)
  const closed = record(book, event('returned remainder', 0, {status:'failed', evidence:paid.evidence}))
  assert.equal(closed.settledCents, 700)
  assert.equal(prepare(book, 'replacement').cents, 450)
  assert.equal(record(book, paid).settledCents, 700)
  assert.equal(statement(book).supersededBy, 'replacement')
  // The bank sends the first part back too late. The refusal says how to put it right without a second debt.
  assert.throws(() => record(book, event('came back', 700, { status: 'returned', evidence: paid.evidence, returnEvidence: 'bank:line' })),
    error => /cannot take a return/.test(error.message) && /Pay the same amount again in finance/.test(error.next))
})

test('holds balances below the terms minimum and rejects malformed or untracked financial records', () => {
  const book = setup()
  line(book, 'sale', 99)
  const batch = prepare(book)
  assert.equal(batch.cents, 0)
  assert.equal(batch.withheld[0].hold, 'below-minimum')
  assert.throws(() => record(book, event('unsafe', Number.MAX_SAFE_INTEGER + 1)), /safe integer/)
  assert.throws(() => record(book, event('bad-date', 99, { occurredAt: '2026-06-31' })), /ISO UTC/)
  assert.throws(() => record(book, { receipt: event('wrapped', 99) }), /flat payout fields/)
  assert.throws(() => record(book, event('zero', 0)), /receipt amount/)
  assert.throws(() => record(book, event('above-balance', 99)), /closed/)
  assert.equal(book.receipts.length, 0)
  book.batches.push({ id: 'externally imported', partnerId: 'agency', mode: 'live', lineIds: ['sale'], cutoff, cents: 99 })
  assert.throws(() => prepare(book, 'new'), /requires reconciliation/)
})

test('receipt recording refuses ambiguous allocations and contradictory retained attempts without changing the book', () => {
  const book = setup()
  line(book, 'sale', 1500)
  prepare(book)
  const evidence = 'finance:attempt'
  record(book, event('pending', 1200, { status: 'submitted', evidence }))
  record(book, event('part', 300, { evidence, feeCents: 10 }))
  const next = event('rest', 900, { evidence })
  for (const [reason, change] of Object.entries({
    'batch collision': b => b.batches.push({ ...b.batches[0], mode: 'test' }),
    'mixed currency': b => b.receipts[0].currency = 'EUR',
    'missing source': b => b.facts.length = 0,
    'wrong allocation': b => b.extra['payout.batches'][0].rows[0].remainingCents--,
    'missing recorder': b => b.extra['payout.receipts'].pop(),
    'ambiguous recorder': b => b.extra['payout.receipts'].push(b.extra['payout.receipts'][1]),
    'wrong fee': b => b.extra['payout.receipts'][1].feeCents = 301,
    'duplicate receipt': b => b.receipts.push({ ...b.receipts[1] }),
    'duplicate evidence': b => b.receipts.push({ ...b.receipts[1], batchId: 'other', id: 'foreign' }),
    'contradictory attempt': b => b.receipts[0].cents = 200,
    'negative settlement': b => b.receipts[1].cents = -1,
  })) {
    const altered = structuredClone(book)
    change(altered)
    const before = structuredClone(altered)
    assert.throws(() => record(altered, next), Error, reason)
    assert.deepEqual(altered, before)
  }
  assert.equal(record(book, next).settledCents, 1200)
})
