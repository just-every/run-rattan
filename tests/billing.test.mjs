import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { emptyBook } from '../src/rattan/model.ts'
import {
  commands, ingestStripeWebhook, recordStripeLineRead, uncountedReturns, verifyStripeWebhook,
} from '../src/rattan/billing/index.ts'
import { plan } from '../src/rattan/commission/ledger.ts'
import { commands as all } from '../src/rattan/commands.ts'
import { requestWords } from '../src/rattan/agent/request/index.ts'

const now = '2026-02-01T00:00:00.000Z'
const time = Date.parse(now) / 1000
const owner = { actor: 'owner@example.test', now, origin: 'https://example.test', role: 'owner' }
const configure = (book, data) => commands['source.configure'](book, data, owner)
const inspect = (book, data = {}) => commands['source.inspect'](book, data, owner)
const reconcile = (book, data) => commands['source.reconcile'](book, data, owner)
const setup = { sourceId: 'billing-us', provider: 'stripe', account: 'acct_one', mode: 'test',
  prices: [{ priceId: 'price_eligible', offering: 'basic' }, { priceId: 'price_other', offering: null }] }
const signingFixture = 'synthetic-signature-key-for-billing-tests'

function event(id, type, object, created = time - 30, envelope = {}) {
  return { object: 'event', id, type, account: 'acct_one', livemode: false, created,
    data: { object }, ...envelope }
}

function signed(value, signedAt = time) {
  const body = JSON.stringify(value)
  const hex = createHmac('sha256', signingFixture).update(`${signedAt}.${body}`).digest('hex')
  return { sourceId: setup.sourceId, now, body: new TextEncoder().encode(body),
    secret: signingFixture, signature: `t=${signedAt},v1=${hex}` }
}

async function deliver(book, value) {
  const result = await ingestStripeWebhook(book, signed(value))
  assert.equal(result.ok, true, JSON.stringify(result))
  return result
}

const list = (...data) => ({ object: 'list', has_more: false, data })
const checkout = (payment, overrides = {}) => ({
  id: `session-${payment}`, object: 'checkout.session', payment_intent: payment,
  payment_status: 'paid', status: 'complete', currency: 'usd', customer: 'cus_one',
  amount_total: 10000, line_items: list({ price: { id: 'price_eligible' }, amount_total: 10000, amount_tax: 0 }),
  ...overrides,
})
const invoice = (id, payment, overrides = {}) => ({
  id, object: 'invoice', payment_intent: payment, status: 'paid', currency: 'usd',
  customer: 'cus_one', amount_paid: 10000, total: 10000, amount_due: 10000,
  status_transitions: { paid_at: time - 50 },
  lines: list({ price: { id: 'price_eligible' }, amount: 10000, currency: 'usd',
    discount_amounts: [], tax_amounts: [] }),
  ...overrides,
})
const payment = (id, charge, amount = 10000) => ({
  id, object: 'payment_intent', latest_charge: charge, status: 'succeeded', currency: 'usd', amount_received: amount,
})
const refund = (id, charge, amount, status = 'succeeded') => ({
  id, object: 'refund', charge, amount, status, currency: 'usd', created: time - 10,
})

test('Stripe price mappings accumulate across bounded requests without replacing earlier assignments', () => {
  const book = emptyBook()
  const prices = Array.from({length:1000}, (_,i) => ({ priceId:'sku-'+i, offering:'annual' }))
  assert.throws(() => configure(book, { ...setup, prices:[...prices,...setup.prices] }), /batch/)
  configure(book, { ...setup, prices })
  assert.equal(configure(book, setup).prices.length, 1002)
  assert.throws(() => configure(book, { ...setup, prices:[{priceId:'sku-0',offering:'other'}] }), /immutable/)
  assert.deepEqual(inspect(book).sources.items[0].prices, [...prices,...setup.prices])
})

test('company mapped reconciliation is atomic, idempotent and stages unresolved evidence', () => {
  const book = emptyBook()
  const sale = { id: '__proto__', saleId: '__proto__', customer: 'c_1', offering: 'basic',
    mode: 'live', cents: 5000, kind: 'sale', occurredAt: now, evidence: 'finance ledger entry 1' }
  const refund = { ...sale, id: 'r_1', kind: 'refund', cents: 1100, evidence: 'finance ledger entry 2' }
  const partner = { ...owner, role: 'finance', partnerId: 'p1' }
  for (const name of Object.keys(commands)) assert.throws(() => commands[name](book, {}, partner), /owner/)
  assert.throws(() => configure(book, { ...setup, secret: signingFixture }), /fields/)

  const initial = structuredClone(book)
  assert.throws(() => reconcile(book, { facts: [sale, { ...refund, cents: 1.9 }] }), /amount/)
  assert.throws(() => reconcile(book, { facts: [sale, { ...sale, cents: 5100 }] }), /Conflicting/)
  assert.deepEqual(book, initial)

  assert.deepEqual(reconcile(book, { facts: [refund] }).pendingFactIds, [refund.id])
  assert.deepEqual(book.facts, [])
  const crm = { id: 'opportunity', kind: 'crm', mode: 'live', saleId: sale.id,
    occurredAt: now, evidence: 'crm record 7', customer: sale.customer, offering: sale.offering }
  const references = [crm, { ...crm, id: 'settle-1', kind: 'settlement', saleId: null },
    { ...crm, id: 'settle-2', kind: 'settlement', offering: 'other' }]
  reconcile(book, { facts: [sale], references })
  assert.deepEqual(book.facts, [sale, refund])
  const snapshot = structuredClone(book)
  assert.deepEqual(reconcile(book, { facts: [sale, refund], references }), {
    added: 0, referencesAdded: 0, pendingFactIds: [],
  })
  assert.deepEqual(book, snapshot)
  const result = inspect(book)
  assert.equal(result.references.total, 3)
  assert.deepEqual(result.discrepancies.items.map(row => row.reason),
    ['reference_sale_required', 'reference_sale_mismatch'])
})

test('Stripe verifies exact bytes, timestamp and scope without keeping secrets or advancing failure freshness', async () => {
  const book = emptyBook()
  configure(book, setup)
  const value = event('evt_auth', 'checkout.session.completed', checkout('pi_auth', {
    metadata: { offering: 'invented', evidence: signingFixture }, client_reference_id: 'private-reference',
  }))
  const request = signed(value)
  assert.equal((await verifyStripeWebhook(book, request)).id, value.id)
  assert.equal(inspect(book).stripeReceipts.total, 0)
  const bad = { ...request, body: new TextEncoder().encode(new TextDecoder().decode(request.body) + ' ') }
  assert.equal((await ingestStripeWebhook(book, bad)).reason, 'invalid_signature')
  assert.equal((await ingestStripeWebhook(book, signed(value, time - 301))).reason, 'stale_signature')
  assert.equal((await ingestStripeWebhook(book, signed({ ...value, account: 'acct_other' }))).reason, 'scope_mismatch')
  assert.equal((await ingestStripeWebhook(book, signed({ ...value, livemode: true }))).reason, 'scope_mismatch')
  assert.equal(inspect(book).sources.items[0].lastReceivedAt, null)
  assert.equal(inspect(book).webhookFailures.items.reduce((a, b) => a + b.count, 0), 4)

  await deliver(book, value)
  const snapshot = structuredClone(book)
  assert.equal((await deliver(book, value)).duplicate, true)
  assert.deepEqual(book, snapshot)
  assert.equal(book.facts.length, 1)
  assert.equal(book.facts[0].offering, 'basic')
  assert.equal(book.facts[0].id, book.facts[0].saleId)
  assert.ok(!JSON.stringify(book).includes(signingFixture))
  assert.ok(!JSON.stringify(book).includes('private-reference'))
  assert.deepEqual(inspect(book, { sourceId: setup.sourceId, expectedEventIds: [value.id, 'evt_missing'] }).coverage,
    { status: 'manifest_checked', missingEventIds: ['evt_missing'] })

  configure(book, { ...setup, sourceId: 'billing-live', mode: 'live' })
  const live = signed({ ...value, livemode: true })
  assert.equal((await ingestStripeWebhook(book, { ...live, sourceId: 'billing-live' })).ok, true)
  assert.equal(new Set(book.facts.map(fact => fact.id)).size, 2)
  assert.deepEqual(book.facts.map(fact => fact.mode).sort(), ['live', 'test'])
})

test('delayed Checkout, invoice and payment notices deduplicate and two renewals retain their net bases', async () => {
  const book = emptyBook()
  configure(book, { ...setup, endpoint: 'direct' })
  const direct = { account: undefined }
  const pending = checkout('pi_initial', { payment_status: 'unpaid', line_items: undefined })
  await deliver(book, event('pending', 'checkout.session.completed', pending, time - 90, direct))
  assert.deepEqual(book.facts, [])

  const successful = checkout('pi_initial', { line_items: undefined })
  await deliver(book, event('collected', 'checkout.session.async_payment_succeeded', successful, time - 45, direct))
  assert.deepEqual(book.facts, [])
  const lines = { sourceId: setup.sourceId, eventId: 'collected', objectId: successful.id,
    account: setup.account, mode: setup.mode, observedAt: now,
    lines: list({ price: { id: 'price_eligible' }, amount_total: 10000, amount_tax: 0 }) }
  assert.throws(() => recordStripeLineRead(book, { ...lines, objectId: 'different' }), /Matching/)
  assert.throws(() => recordStripeLineRead(book, { ...lines, lines: { ...lines.lines, has_more: true } }), /Invalid/)
  recordStripeLineRead(book, lines)
  assert.equal(recordStripeLineRead(book, lines).duplicate, true)
  await deliver(book, event('initial-pi', 'payment_intent.succeeded', payment('pi_initial', 'ch_initial')))
  await deliver(book, event('initial-invoice', 'invoice.paid', invoice('inv_initial', 'pi_initial')))
  assert.equal(book.facts.length, 1)

  await deliver(book, event('renewal-1', 'invoice.payment_succeeded', invoice('inv_1', 'pi_1', {
    lines: list(
      { price: { id: 'price_eligible' }, amount: 10000, discount_amounts: [{ amount: 3000 }],
        tax_amounts: [{ amount: 500, inclusive: false }] },
      { price: { id: 'price_other' }, amount: 2500, discount_amounts: [], tax_amounts: [] },
    ),
  })))
  await deliver(book, event('renewal-2', 'invoice.paid', invoice('inv_2', undefined, {
    lines: list({ pricing: { type: 'price_details', price_details: { price: 'price_eligible' } },
      amount: 10000, discount_amounts: [], taxes: [{ amount: 1000, tax_behavior: 'inclusive' }] }),
  })))
  assert.equal(book.facts.length, 2)
  await deliver(book, event('renewal-2-payment', 'invoice_payment.paid', {
    id: 'invpay_2', object: 'invoice_payment', invoice: 'inv_2', status: 'paid', currency: 'usd',
    amount_paid: 10000, payment: { type: 'payment_intent', payment_intent: 'pi_2' },
    status_transitions: { paid_at: time - 51 },
  }))
  assert.deepEqual(book.facts.map(row => row.cents).sort((a, b) => a - b), [7000, 9000, 10000])
  assert.equal(inspect(book, { from: '2026-01-31T23:59:25Z', limit: 1 }).stripeReceipts.items.length, 1)
})

test('charge aliases, refund identity and won disputes converge when delivered in reverse order', async () => {
  const book = emptyBook()
  const reversed = emptyBook()
  configure(book, setup)
  configure(reversed, setup)
  const dispute = (status) => ({ ...refund('dp_one', 'ch_one', 3500), object: 'dispute', status })
  const events = [
    event('checkout', 'checkout.session.completed', checkout('pi_one'), time - 80),
    event('ref-1-old', 'refund.created', refund('re_1', 'ch_one', 1000, 'pending'), time - 9),
    event('ref-1', 'refund.updated', refund('re_1', 'ch_one', 1000), time - 8),
    event('ref-2', 'refund.created', refund('re_2', 'ch_one', 1000), time - 7),
    event('failed-ref', 'refund.failed', refund('re_failed', 'ch_one', 700, 'failed'), time - 6),
    event('dispute-open', 'charge.dispute.created', dispute('needs_response'), time - 5),
    event('dispute-won', 'charge.dispute.closed', dispute('won'), time - 3),
    event('pi', 'payment_intent.succeeded', payment('pi_one', 'ch_one')),
  ]
  await deliver(reversed, events[6])
  assert.deepEqual(reversed.facts, [])
  for (const notice of events) await deliver(book, notice)
  for (const notice of events.toReversed()) await deliver(reversed, notice)
  assert.deepEqual(reversed.facts, book.facts)
  assert.equal(new Set(book.facts.map(row => row.id)).size, 5)
  assert.equal(new Set(book.facts.map(row => row.saleId)).size, 1)
  assert.deepEqual(book.facts.map(row => row.kind).sort(), ['dispute', 'refund', 'refund', 'sale', 'won'])
  assert.ok(!inspect(book).discrepancies.total)
})

test('uncertain allocations and conflicting authenticated evidence stay visible', async () => {
  const book = emptyBook()
  configure(book, setup)
  await deliver(book, event('external', 'invoice.paid', invoice('inv_external', null, { paid_out_of_band: true })))
  await deliver(book, event('trial', 'invoice.paid', invoice('inv_trial', null, { amount_paid: 0, total: 0 })))
  await deliver(book, event('external-modern', 'invoice.paid', invoice('inv_external2', 'pi_external', {
    amount_paid_off_stripe: 10000,
  })))
  const mixed = checkout('pi_mixed', { line_items: list(
    { price: { id: 'price_unmapped' }, amount_total: 8000, amount_tax: 1000 },
    { price: { id: 'price_other' }, amount_total: 2000, amount_tax: 0 },
  ) })
  await deliver(book, event('mixed', 'checkout.session.completed', mixed))
  assert.deepEqual(book.facts, [])
  configure(book, { ...setup, prices: [{ priceId: 'price_unmapped', offering: 'basic' }] })
  assert.equal(book.facts[0].cents, 7000)
  await deliver(book, event('partial', 'refund.created', {
    ...refund('re_partial', 'ch_mixed', 1000), payment_intent: 'pi_mixed',
  }, time - 9))
  assert.equal(book.facts.length, 1)
  assert.ok(inspect(book).discrepancies.items.some(row => row.reason === 'adjustment_allocation_required'))
  assert.ok(inspect(book).discrepancies.items.some(row => row.reason === 'external_payment_evidence_required'))

  const conflict = event('mixed', 'checkout.session.completed', { ...mixed, customer: 'different' })
  assert.equal((await ingestStripeWebhook(book, signed(conflict))).reason, 'event_id_conflict')
  assert.deepEqual(book.facts, [])
  assert.ok(inspect(book).discrepancies.items.some(row => row.reason === 'event_id_conflict'))
})

test('money that went back holds its sale until the amount is counted', async () => {
  const taxed = { line_items: list({ price: { id: 'price_eligible' }, amount_total: 10800, amount_tax: 800 }), amount_total: 10800 }
  const back = (id, amount) => ({ ...refund(id, 'ch_one', amount), payment_intent: 'pi_one' })
  const total = { id: 'ch_one', object: 'charge', payment_intent: 'pi_one', amount_refunded: 10000, currency: 'usd', refunds: null }
  const dispute = status => ({ ...back('dp_one', 5400), object: 'dispute', status })
  const cases = [
    [taxed, 5000, ['refund.created', back('re_one', 5400)]],
    [taxed, 0, ['refund.created', back('re_one', 800)]],
    [{}, 10000, ['charge.refunded', total]],
    [{}, 10000, ['refund.created', back('re_one', 10000)], ['refund.created', back('re_one', 100)]],
    [taxed, 5000, ['charge.dispute.created', dispute('needs_response')]],
    [taxed, undefined, ['charge.dispute.created', dispute('needs_response')], ['charge.dispute.closed', dispute('won')]],
  ]
  for (const [bought, cents, ...deliveries] of cases) {
    const book = emptyBook()
    book.terms.push({ id: 'terms', programme: 'main', track: 'agency', offering: 'basic', effectiveAt: '2026-01-01T00:00:00Z',
      windowDays: 90, holdDays: 0, renewalDays: 0, rateBps: 2000, bounty: 0, minimum: 0, disclosure: 'Paid.', precedence: 'first', bountyRefund: 'full' })
    book.claims.push({ id: 'intro', partnerId: 'partner', customer: 'cus_one', offering: 'basic', kind: 'introduction',
      occurredAt: '2026-01-10T00:00:00Z', actor: 'partner@example.test', evidence: 'crm-1', termsId: 'terms' })
    configure(book, setup)
    await deliver(book, event('paid', 'checkout.session.completed', checkout('pi_one', bought)))
    const [sale] = book.facts
    book.decisions.push({ saleId: sale.id, claimId: 'intro', considered: ['intro'], reason: 'Introduced' })
    for (const [i, [type, object]] of deliveries.entries()) {
      await ingestStripeWebhook(book, signed(event(type === 'refund.created' ? 'back' : 'back-' + i, type, object, time - 9)))
    }
    const { lines, issues } = plan(book)
    assert.equal(lines.reduce((sum, line) => sum + line.cents, 0), 2000)
    if (cents === undefined) { assert.deepEqual(issues, []); continue }
    assert.equal(issues.length, 1)
    assert.equal(issues[0].saleId, sale.id)
    const [, kind, id] = /a (refund|dispute) that is not counted yet, (.+?)\. Record/.exec(issues[0].reason)
    reconcile(book, { facts: [{ ...sale, id, kind, cents, occurredAt: now, evidence: 'credit note' }] })
    const after = plan(book)
    assert.deepEqual(after.issues, [])
    assert.equal(after.lines.reduce((sum, line) => sum + line.cents, 0), 2000 - cents / 5)
  }

  const book = emptyBook()
  const sale = { id: 'pi_hand', saleId: 'pi_hand', customer: 'cus_one', offering: 'basic', occurredAt: '2026-01-20T00:00:00Z',
    kind: 'sale', cents: 10000, evidence: 'bank', mode: 'test' }
  const wrong = { ...sale, id: 'refund-1', kind: 'refund', customer: 'cus_two' }
  configure(book, setup)
  reconcile(book, { facts: [sale, wrong] })
  assert.match(uncountedReturns(book)[0].reason, /refund-1 does not fit this sale/)
  reconcile(book, { corrections: [{ id: 'refund-1', cents: 0, reason: 'Other customer', evidence: 'note' }] })
  assert.deepEqual(uncountedReturns(book), [])
  await deliver(book, event('hand', 'refund.created', { ...refund('re_hand', 'ch_hand', 2500), payment_intent: 'pi_hand' }, time - 9))
  assert.deepEqual(uncountedReturns(book).map(row => row.saleId), ['pi_hand'])

  // Stripe delivers a payment that was recorded by hand. Following the notice leaves one of them.
  await deliver(book, event('twin', 'checkout.session.completed', checkout('pi_twin'), Date.parse(sale.occurredAt) / 1000 + 60))
  const named = () => inspect(book).possibleDuplicates.items.map(row => row.saleIds)
  assert.deepEqual(named(), [['pi_hand']])
  // Both are posted. The payout names the pair too, and so does the owner's request.
  reconcile(book, { facts: [{ ...sale, id: 're_hand', kind: 'refund', cents: 0, evidence: 'credit note' }] })
  book.terms.push({ id: 'terms', programme: 'main', track: 'agency', offering: 'basic', effectiveAt: '2026-01-01T00:00:00Z',
    windowDays: 90, holdDays: 0, renewalDays: 90, rateBps: 2000, bounty: 0, minimum: 0, disclosure: 'Paid.', precedence: 'first', bountyRefund: 'full' })
  book.partners.push({ id: 'partner', name: 'Agency', termsId: 'terms', acceptedAt: '2026-01-02T00:00:00Z', evidence: 'agreement', contacts: [{ email: 'partner@example.test', role: 'sales' }] })
  book.claims.push({ id: 'intro', partnerId: 'partner', customer: 'cus_one', offering: 'basic', kind: 'introduction',
    occurredAt: '2026-01-10T00:00:00Z', actor: 'partner@example.test', evidence: 'crm-1', termsId: 'terms' })
  for (const { saleId } of book.facts.filter(fact => fact.kind === 'sale')) all['claim.resolve'](book, { saleId }, owner)
  all['commission.reconcile'](book, {}, owner)
  const payout = { id: 'last', partnerId: 'partner', mode: 'test', cutoff: now }
  const { cents, notices } = all['payout.prepare'](structuredClone(book), payout, owner)
  assert.deepEqual([cents, notices.map(row => row.saleIds)], [4000, [['pi_hand']]])
  const { items, text } = await requestWords('payout.prepare', '', { book, data: payout, ctx: owner })
  assert.ok(items.includes('May be one payment recorded twice: 1 sale'), items.join('\n'))
  assert.match(text, /Check first: sale .*pi_twin.* and pi_hand are from the same customer within a day/)
  reconcile(book, { corrections: [{ id: 'pi_hand', cents: 0, reason: 'Same payment as pi_twin', evidence: 'note' }] })
  assert.deepEqual(named(), [])
})

test('The installed billing route scopes and authenticates a collection before saving it once', async t => {
  const { installation } = await import('./installation.mjs')
  const { autonomousPolicy } = await import('./agent-signing.mjs')
  const { env, adopt, tool, request, sql } = await installation(t)
  await adopt(autonomousPolicy())
  const configured = await tool('source.configure', { data: setup, revision: 0, idempotency_key: 'billing-test' })
  assert.equal(configured.structuredContent?.revision, 1)
  const now = Math.floor(Date.now() / 1000)
  const value = signed(event('evt-1', 'checkout.session.completed', checkout('pi-1'), now - 5), now)
  const post = (signature = value.signature) => request(new Request(env.AUTH_ORIGIN + '/api/rattan/stripe', {
    method: 'POST', body: value.body, headers: {
      'Stripe-Signature': signature, 'Content-Length': String(value.body.length),
    },
  }))
  assert.equal((await post()).status, 404)
  const binding = { sourceId: setup.sourceId, account: setup.account, mode: 'test', secret: signingFixture }
  env.RATTAN_STRIPE_WEBHOOK = JSON.stringify({ ...binding, mode: 'live' })
  assert.equal((await post()).status, 409)
  env.RATTAN_STRIPE_WEBHOOK = JSON.stringify(binding)
  assert.equal((await post('invalid')).status, 400)
  assert.equal((await post()).status, 204)
  assert.equal((await post()).status, 204)
  const workspace = (await tool('workspace.read')).structuredContent
  assert.equal(workspace.revision, 2)
  assert.equal(workspace.result.sales.length, 1)
  assert.equal(workspace.result.sales[0].mode, 'test')
  assert.ok(sql.prepare('SELECT body FROM rattan_revisions').all().every(row => !row.body.includes(signingFixture)))
})
