import assert from 'node:assert/strict'
import test from 'node:test'
import { requestWords } from '../src/rattan/agent/request/index.ts'
import { commands as all } from '../src/rattan/commands.ts'
import { emptyBook } from '../src/rattan/model.ts'
import { refusedData } from '../src/rattan/agent/refusal.ts'
import { listDisputes } from '../src/rattan/decision/disputes.ts'
import { commands, decide } from '../src/rattan/decision/index.ts'

const date = day => `2026-01-${String(day).padStart(2, '0')}T00:00:00.000Z`
const owner = { role: 'owner', actor: 'owner@example.test', now: date(20), origin: 'test' }
const sales = { role: 'sales', actor: 'agency@example.test', partnerId: 'agency', now: date(21), origin: 'test' }
const resolve = commands['claim.resolve']
const explain = commands['claim.explain']
const dispute = commands['claim.record_dispute']

function fixture(precedence = 'introduction') {
  const book = emptyBook()
  const terms = {
    programme: 'programme', offering: 'product', effectiveAt: date(1), windowDays: 14,
    holdDays: 7, renewalDays: 90, rateBps: 2000, bounty: 0, minimum: 0,
    disclosure: 'Disclosure', precedence, bountyRefund: 'full',
  }
  const membership = { acceptedAt: date(1), evidence: 'acceptance-record' }
  const claim = { customer: 'customer#1', offering: 'product' }
  book.terms.push({ ...terms, id: 'agency-terms', track: 'agency' }, { ...terms, id: 'affiliate-terms', track: 'affiliate' })
  book.partners.push(
    { ...membership, id: 'agency', name: 'Agency', termsId: 'agency-terms', contacts: [{ email: sales.actor, role: 'sales' }] },
    { ...membership, id: 'affiliate', name: 'Affiliate', termsId: 'affiliate-terms', contacts: [{ email: 'affiliate@example.test', role: 'sales' }] },
  )
  book.claims.push(
    { ...claim, id: 'reg', partnerId: 'agency', kind: 'registration', occurredAt: date(4), evidence: 'registration-source', actor: sales.actor, termsId: 'agency-terms' },
    { ...claim, id: 'promo', partnerId: 'affiliate', kind: 'code', occurredAt: date(2), evidence: 'checkout-code-source', actor: 'affiliate@example.test', termsId: 'affiliate-terms' },
  )
  book.facts.push({
    ...claim, id: 'sale/1', saleId: 'sale/1', kind: 'sale', occurredAt: date(8),
    evidence: 'collected-payment-source', cents: 10000, mode: 'live',
  })
  return book
}

test('the applied terms select the effective claim and the pure decision considers both sources', () => {
  for (const [rule, winner] of [['introduction', 'reg'], ['code', 'promo'], ['first', 'promo']]) {
    const book = fixture(rule)
    book.claims.push({ ...book.claims[0], id: 'similar-customer', customer: 'customer#01' })
    book.claims.push({ ...book.claims[0], id: 'different-offering', offering: 'other-product' })
    const snapshot = structuredClone(book)
    const decision = decide(book, 'sale/1')
    assert.equal(decision.claimId, winner)
    assert.deepEqual(decision.considered, ['promo', 'reg'])
    assert.deepEqual(book, snapshot)
    assert.deepEqual(resolve(book, { saleId: 'sale/1' }, owner), decision)
    assert.deepEqual(explain(book, { saleId: 'sale/1' }, owner).candidates.map(({ claim }) => claim.evidence),
      ['checkout-code-source', 'registration-source'])
  }

  const book = fixture('code')
  book.claims[1].kind = 'link'
  assert.equal(decide(book, 'sale/1').claimId, 'promo')
})

test('a code used at checkout earns the customer over an earlier link when the terms put codes first', () => {
  const book = fixture('code'), [, promo] = book.claims
  book.partners.push({ ...book.partners[1], id: 'linker', name: 'Linker' })
  book.claims = [{ ...promo, id: 'click', partnerId: 'linker', kind: 'link', occurredAt: date(2) }, { ...promo, occurredAt: date(8) }]
  assert.equal(decide(book, 'sale/1').claimId, 'promo')
  resolve(book, { saleId: 'sale/1' }, owner)
  const [click] = explain(book, { saleId: 'sale/1' }, owner).candidates
  assert.match(click.reason, /^A code used at checkout ranks ahead of other claims under these terms\./)
  book.terms[1].precedence = 'first'
  assert.equal(decide(book, 'sale/1').claimId, 'click')
})

test('conflicting terms and simultaneous claims leave competing entitlements unresolved', () => {
  const book = fixture()
  book.terms[1].precedence = 'code'
  assert.match(decide(book, 'sale/1').reason, /rules disagree/)
  assert.equal(decide(book, 'sale/1').claimId, null)

  book.terms[0].precedence = book.terms[1].precedence = 'first'
  book.claims[1].occurredAt = date(4)
  assert.match(decide(book, 'sale/1').reason, /Equally ranked/)
  assert.equal(decide(book, 'sale/1').claimId, null)

  book.claims.pop()
  book.claims.push({ ...book.claims[0], id: 'repeat-registration' })
  assert.equal(decide(book, 'sale/1').claimId, 'reg')
  book.claims.reverse()
  assert.equal(decide(book, 'sale/1').claimId, 'reg')
})

test('eligibility uses claim-time terms, the window, membership end and matching verified flags', () => {
  const book = fixture()
  const agency = book.partners[0]
  agency.termsId = 'later-terms'
  agency.acceptedAt = date(10)
  assert.equal(decide(book, 'sale/1').claimId, 'reg')

  book.terms[0].windowDays = 3
  assert.equal(decide(book, 'sale/1').claimId, 'promo')
  book.terms[0].windowDays = 4
  assert.equal(decide(book, 'sale/1').claimId, 'reg')
  agency.endedAt = date(8)
  assert.equal(decide(book, 'sale/1').claimId, 'promo')
  delete agency.endedAt

  const flag = {
    id: 'crm-opportunity', kind: 'existing_opportunity', customer: 'customer#1',
    offering: 'product', occurredAt: date(3), evidence: 'crm-source',
  }
  book.extra['decision.eligibility'] = [flag]
  assert.equal(decide(book, 'sale/1').claimId, 'promo')
  assert.deepEqual(explain(book, { saleId: 'sale/1' }, owner).flags, [flag])
  book.extra['decision.eligibility'].push({
    ...flag, id: 'self-referral', kind: 'self_referral', partnerId: 'affiliate', occurredAt: date(8),
  })
  assert.equal(decide(book, 'sale/1').claimId, null)
})

test('re-resolution captures late evidence and reevaluates earlier collected sales by mode', () => {
  const book = fixture()
  const registration = book.claims.shift()
  const first = resolve(book, { saleId: 'sale/1' }, owner)
  assert.equal(first.claimId, 'promo')
  book.claims.push(registration)
  resolve(book, { saleId: 'sale/1' }, owner)
  resolve(book, { saleId: 'sale/1' }, owner)
  assert.equal(book.decisions.length, 1)
  assert.equal(book.decisions[0].claimId, 'reg')
  assert.deepEqual(book.extra.decision.map(row => row.claimId), ['promo', 'reg'])
  assert.equal(book.extra.decision[1].actor, owner.actor)

  const [sale] = book.facts
  book.facts.push(
    { ...sale, id: 'refund', kind: 'refund', occurredAt: date(1) },
    { ...sale, id: 'shadow', saleId: 'shadow', occurredAt: date(3), mode: 'shadow' },
    { ...sale, id: 'next', saleId: 'next', occurredAt: date(28) },
  )
  book.partners[0].endedAt = date(12)
  assert.equal(decide(book, 'next').claimId, 'reg')
  book.facts.push({ ...sale, id: 'earlier', saleId: 'earlier', occurredAt: date(3) })
  assert.equal(decide(book, 'sale/1').claimId, 'promo')
  assert.equal(decide(book, 'next').claimId, 'promo')
  assert.throws(() => resolve(book, { saleId: 'refund' }, owner), /Sale not found/)
})

function reconciliation() {
  const book = fixture()
  const sale = { ...book.facts.pop(), mode: 'test', cents: 16000 }
  const refund = { ...sale, id: 'refund/1', kind: 'refund', cents: 4000, occurredAt: date(9), evidence: 'refund-source' }
  const run = (name, data = {}) => all[name](book, data, owner)
  for (const terms of book.terms) terms.rateBps = 1500
  run('source.reconcile', { facts: [sale, refund] })
  return { book, sale, refund, run }
}

const advisories = result => (result.alsoClaimed ?? []).map(row =>
  [row.partnerId, row.saleIds, row.alsoClaimedBy.map(rival => rival.claimId)])

test('reversing a refund does not credit the former partner in the reconciliation request', async () => {
  const { book, sale, run } = reconciliation()
  const agency = book.claims.shift(), input = { saleId: sale.id }
  assert.equal(run('claim.resolve', input).claimId, 'promo')
  const initial = run('commission.reconcile')
  assert.deepEqual(initial.lines.map(line => line.cents), [2400, -600])
  assert.equal(initial.alsoClaimed, undefined)

  run('claim.record', { ...agency, id: 'intro', kind: 'introduction', occurredAt: date(1), evidence: 'earlier-introduction' })
  run('claim.resolve', input)
  const { current, history } = run('claim.explain', input)
  assert.equal(current.claimId, 'intro')
  assert.deepEqual(history.map(row => row.claimId), ['promo', 'intro'])
  const request = () => requestWords('commission.reconcile', '', { book, data: {}, ctx: owner })
  const shown = await request()
  const preview = run('commission.preview', input)
  const posted = run('commission.reconcile')
  assert.deepEqual(posted, preview)
  assert.deepEqual(book.lines.map(line => [line.partnerId, line.cents]), [
    ['affiliate', 2400], ['affiliate', -600], ['affiliate', 600], ['affiliate', -2400],
    ['agency', 2400], ['agency', -600],
  ])
  assert.deepEqual(advisories(posted), [['agency', [sale.id], ['promo']]])
  assert.ok(shown.items.includes('Look first: Affiliate also claimed 1 sale in here'))
  assert.match(shown.text, /Also claimed: Affiliate, code .*Credited to Agency\. A named introduction ranks ahead/)
  assert.doesNotMatch(shown.text, /Credited to Affiliate/)
  assert.match(shown.text, /Affiliate: USD 6\.00, reversal/)

  const earned = partnerId => run('report.run', { mode: sale.mode, partnerId }).totals.netCommissionCents
  assert.deepEqual([earned('agency'), earned('affiliate')], [1800, 0])
  assert.ok((await request()).items.includes('Nothing new to post'))
  assert.deepEqual(run('commission.reconcile'), { lines: [], issues: [] })

  // The old entries remain on the affiliate's statement beside an unrelated sale.
  const other = { ...sale, id: 'other', saleId: 'other', customer: 'customer#2', evidence: 'other-payment' }
  book.claims.push({ ...book.claims[0], id: 'other-code', customer: other.customer, evidence: 'other-code-source' })
  run('source.reconcile', { facts: [other] })
  run('claim.resolve', { saleId: other.id })
  run('commission.reconcile')
  const statement = run('payout.prepare', { id: 'former', mode: 'test', partnerId: 'affiliate', cutoff: owner.now })
  assert.deepEqual([statement.cents, statement.availableToSubmitCents], [2400, 0])
  assert.equal(statement.alsoClaimed, undefined)
})

test('a renewal keeps recorded credit while only one of the rival claims leads on new evidence', () => {
  const { book, sale, refund, run } = reconciliation()
  const agency = book.claims.shift()
  run('claim.resolve', { saleId: sale.id })
  run('commission.reconcile')
  run('claim.record', agency)
  run('claim.record', { ...agency, id: 'intro', kind: 'introduction', occurredAt: date(1), evidence: 'earlier-introduction' })
  run('source.reconcile', {
    facts: [{ ...sale, id: 'renewal', saleId: 'renewal', occurredAt: date(11), evidence: 'renewal-source' }],
    corrections: [{ id: refund.id, cents: 0, reason: 'Recorded in error', evidence: 'refund-review' }],
  })
  const { current, evaluated } = run('claim.explain', { saleId: sale.id })
  assert.deepEqual([current.claimId, evaluated.claimId], ['promo', 'intro'])
  const preview = run('commission.preview')
  assert.deepEqual(preview.lines.map(line => [line.factId, line.cents]), [[refund.id, 600], ['renewal', 2400]])
  assert.deepEqual(advisories(preview), [['affiliate', [sale.id, 'renewal'], ['intro', 'reg']]])
  const [intro, registration] = preview.alsoClaimed[0].alsoClaimedBy
  assert.match(intro.reason, /With the evidence on file now, the terms would credit this claim/)
  assert.match(registration.reason, /An earlier eligible claim ranks ahead/)
  assert.deepEqual(run('commission.reconcile'), preview)
})

test('a withdrawn collection cannot hide the replacement and its renewal in a preview or statement', () => {
  const { book, sale, refund, run } = reconciliation()
  run('claim.resolve', { saleId: sale.id })
  run('commission.reconcile')
  run('source.reconcile', {
    corrections: [sale, refund].map(({ id }) => ({ id, cents: 0, reason: 'Imported in error', evidence: 'review/' + id })),
    facts: ['replacement', 'renewal'].map((id, i) => ({ ...sale, id, saleId: id, occurredAt: date(10 + i), evidence: 'source/' + id })),
  })
  run('claim.resolve', { saleId: 'replacement' })
  const expected = [['agency', ['replacement', 'renewal'], ['promo']]]
  const preview = run('commission.preview')
  assert.deepEqual(advisories(preview), expected)
  assert.equal(run('claim.resolve', { saleId: sale.id }).claimId, null)
  assert.deepEqual(run('commission.reconcile'), preview)
  const data = { id: 'draft', mode: 'test', partnerId: 'agency', cutoff: owner.now }
  const statement = run('payout.prepare', data)
  assert.deepEqual([statement.cents, statement.availableToSubmitCents], [4800, 0])
  assert.deepEqual(advisories(statement), expected)
  assert.deepEqual(advisories(run('payout.prepare', data)), expected)
  assert.deepEqual(book.receipts, [])
})

test('a backfilled first sale leaves an expired renewal out of the credit detail', () => {
  const { book, sale, run } = reconciliation()
  for (const terms of book.terms) terms.renewalDays = 2
  run('claim.resolve', { saleId: sale.id })
  run('commission.reconcile')
  run('source.reconcile', { facts: [{ ...sale, id: 'first', saleId: 'first', occurredAt: date(5), evidence: 'earlier-payment' }] })
  for (const saleId of ['first', sale.id]) assert.equal(run('claim.resolve', { saleId }).claimId, 'reg')
  const expired = run('commission.preview', { saleId: sale.id })
  assert.deepEqual(expired.lines.map(line => line.cents), [600, -2400])
  assert.equal(expired.alsoClaimed, undefined)
  assert.deepEqual(advisories(run('commission.reconcile')), [['agency', ['first'], ['promo']]])
})

test('a verified correction keeps previous decisions, is idempotent and follows the entitlement', () => {
  const book = fixture()
  const previous = decide(book, 'sale/1')
  book.decisions.push(previous)
  const input = { saleId: 'sale/1', claimId: 'promo', evidenceId: 'promo' }
  assert.throws(() => resolve(book, { ...input, evidenceId: 'invented' }, owner), /verified evidence/)
  assert.throws(() => resolve(book, { ...input, claimId: 'reg' }, owner), /verified evidence/)
  assert.equal(book.extra.decision, undefined)

  const corrected = resolve(book, input, owner)
  resolve(book, input, { ...owner, now: date(23) })
  assert.deepEqual(resolve(book, { saleId: 'sale/1' }, owner), corrected)
  const { history } = explain(book, { saleId: 'sale/1' }, owner)
  assert.deepEqual(history[0], previous)
  assert.equal(history[1].evidence, 'checkout-code-source')
  assert.equal(history[1].actor, owner.actor)
  assert.equal(history[1].occurredAt, owner.now)
  assert.equal(history.length, 2)

  book.facts.push({ ...book.facts[0], id: 'next', saleId: 'next', occurredAt: date(10) })
  assert.equal(resolve(book, { saleId: 'next' }, owner).claimId, 'promo')
  assert.throws(() => resolve(book, { ...input, saleId: 'next' }, owner), /first collected sale/)
  const revisedCollection = structuredClone(book)
  revisedCollection.facts[0].cents = 0
  assert.equal(decide(revisedCollection, 'next').claimId, 'reg')

  const withhold = { saleId: 'sale/1', claimId: null, evidenceId: 'review' }
  assert.throws(() => resolve(book, withhold, owner), /verified evidence/)
  book.extra['decision.correction_evidence'] = [{ ...withhold, id: 'review', evidence: 'verified-review' }]
  assert.equal(resolve(book, withhold, owner).claimId, null)
  assert.equal(decide(book, 'next').claimId, null)
  assert.deepEqual([book.lines, book.batches, book.receipts], [[], [], []])
})

test('partner explanations and evidenced disputes stay within their authenticated claim scope', () => {
  const book = fixture('code')
  const sale = { saleId: 'sale/1' }
  const input = { ...sale, claimId: 'reg', evidence: 'partner-submitted-source' }
  resolve(book, sale, owner)
  assert.throws(() => resolve(book, sale, sales), /Owner access required/)
  assert.throws(() => dispute(book, input, owner), /Claim outcome not found/)
  assert.throws(() => dispute(book, { ...input, claimId: 'promo' }, sales), /Claim outcome not found/)
  assert.throws(() => dispute(book, { ...input, evidence: ' ' }, sales), /evidence is required/)
  assert.throws(() => dispute(book, { ...input, actor: 'other@example.test' }, sales), /Invalid command fields/)
  assert.throws(() => explain(book, sale, { ...sales, actor: 'other@example.test' }), /Claim outcome not found/)
  assert.throws(() => explain(book, { saleId: 'missing' }, sales), /Claim outcome not found/)

  const recorded = dispute(book, input, sales)
  assert.equal(recorded.actor, sales.actor)
  assert.deepEqual(dispute(book, input, { ...sales, now: date(22) }), recorded)
  const response = explain(book, sale, sales)
  assert.equal(response.claims[0].claimId, 'reg')
  assert.equal(response.claims[0].outcome, 'not_credited')
  assert.deepEqual(response.disputes, [recorded])
  assert.doesNotMatch(JSON.stringify(response), /promo|affiliate|checkout-code-source|customer#1|collected-payment-source/)
  assert.deepEqual(explain(book, sale, owner).disputes, [recorded])

  // A partner's entries have a size and a number. The limit names only its own text, so it can be read at every door.
  assert.throws(() => dispute(book, { ...input, evidence: 'x'.repeat(2001) }, sales), /evidence has 2001 characters and at most 2000 fit/)
  for (let i = 1; i < 20; i++) dispute(book, { ...input, evidence: 'source-' + i }, sales)
  let full
  try { dispute(book, { ...input, evidence: 'one more' }, sales) } catch (error) { full = refusedData('claim.record_dispute', false, error) }
  assert.match(full.message, /You entered 20 disputes about this sale/)
  assert.deepEqual(dispute(book, input, sales), recorded, 'An entry sent again is still answered')
  resolve(book, { ...sale, claimId: 'reg', evidenceId: 'reg' }, { ...owner, now: date(23) })
  assert.equal(dispute(book, { ...input, evidence: 'after the new decision' }, { ...sales, now: date(24) }).evidence, 'after the new decision')
})

test('an unpaid or unsupported collection cannot establish credit', () => {
  const book = fixture()
  book.facts[0].cents = 0
  assert.equal(resolve(book, { saleId: 'sale/1' }, owner).claimId, null)
  book.facts[0].cents = 10000
  book.claims[0].termsId = 'unsupported-terms'
  assert.equal(resolve(book, { saleId: 'sale/1' }, owner).claimId, null)
})

test('Undated history and a simultaneous ruling cannot establish a later decision for tied challenges', async () => {
  const book = fixture('code')
  const saleId = 'sale/1'
  book.decisions.push(decide(book, saleId))
  const claimId = 'reg'
  for (const evidence of ['first', 'second']) dispute(book, { saleId, claimId, evidence }, sales)
  resolve(book, { saleId, claimId, evidenceId: claimId }, { ...owner, now: sales.now })
  assert.deepEqual(book.extra.decision.map(row => row.occurredAt), [undefined, sales.now])
  const now = date(23)
  const list = async (book, input = {}) => (await listDisputes(book, input, { ...owner, now })).disputes
  const rows = await list(book)
  assert.deepEqual(rows.map(row => row.laterDecisionAt), [null, null])
  assert.notEqual(rows[0].disputeRef, rows[1].disputeRef)
  assert.deepEqual(await list(book, { limit: 1, offset: 1 }), [rows[1]])
  resolve(book, { saleId, claimId: 'promo', evidenceId: 'promo' }, { ...owner, now: date(22) })
  assert.deepEqual(await list(book), rows.map(row => ({ ...row, laterDecisionAt: date(22) })))
})

test('A challenge needs an unambiguous original sale and claim for discovery and for opening its link', async () => {
  const book = fixture('code')
  const saleId = 'sale/1'
  resolve(book, { saleId }, owner)
  dispute(book, { saleId, claimId: 'reg', evidence: 'submission' }, sales)
  const ctx = { ...owner, now: date(22) }
  const { disputes: [row] } = await listDisputes(book, {}, ctx)
  assert.equal((await explain(book, { disputeRef: row.disputeRef }, ctx)).sale.id, saleId)
  for (const change of [
    b => b.facts.unshift({ ...b.facts[0], mode: 'shadow' }),
    b => b.claims.push({ ...b.claims[0], partnerId: 'affiliate' }),
    b => { b.extra['decision.disputes'][0].evidence = ' ' },
    b => { b.extra['decision.disputes'][0].partnerId = 'other' },
    b => { b.extra['decision.disputes'][0].occurredAt = 'invalid' },
  ]) {
    const changed = structuredClone(book)
    change(changed)
    assert.deepEqual((await listDisputes(changed, {}, ctx)).disputes, [])
    await assert.rejects(explain(changed, { disputeRef: row.disputeRef }, ctx), /Dispute not found/)
  }
})
