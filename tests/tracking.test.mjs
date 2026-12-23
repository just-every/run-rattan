import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyBook } from '../src/rattan/model.ts'
import { commands, resolve } from '../src/rattan/tracking/index.ts'

const base = '2026-12-01T00:00:00Z'
const issuedAt = '2026-12-02T00:00:00Z'
const clickedAt = '2026-12-03T00:00:00Z'
const checkoutAt = '2026-12-05T00:00:00Z'
const collectedAt = '2026-12-06T00:00:00Z'
const expiresAt = '2026-12-31T00:00:00Z'
const target = 'https://shop.example/pricing?plan=base'
const owner = { role: 'owner', actor: 'owner@example.test', now: issuedAt, origin: 'https://shop.example' }
const later = { ...owner, now: collectedAt, actor: 'reviewer@example.test' }

function fixture(precedence = 'code', otherPrecedence = precedence) {
  const book = emptyBook()
  for (const [partnerId, rule] of [['a', precedence], ['b', otherPrecedence]]) {
    const termsId = 'terms-' + partnerId
    book.terms.push({
      id: termsId, programme: 'partner programme', track: 'affiliate', offering: 'base',
      effectiveAt: base, windowDays: 3, holdDays: 30, renewalDays: 0, rateBps: 0,
      bounty: 100, minimum: 100, disclosure: 'affiliate', precedence: rule, bountyRefund: 'full',
    })
    book.partners.push({
      id: partnerId, name: partnerId, termsId, acceptedAt: base, evidence: 'acceptance-' + partnerId,
      contacts: [{ email: 'partner@example.test', role: 'sales' }],
    })
  }
  book.extra['tracking.targets'] = [{ url: target }]
  book.extra['tracking.codes'] = [{ code: 'TYPED', evidence: 'provider:promotion-1' }]
  return book
}

function issue(book, partnerId = 'a', other = {}) {
  return commands['tracking.issue'](book, { partnerId, url: target, expiresAt, requestId: partnerId, ...other }, owner)
}

function map(book, link) {
  return commands['tracking.map_code'](book, { id: link.id, code: 'TYPED' }, owner)
}

function recordCheckout(book, identifiers = {}, factFields = {}, saleId = 'sale-1') {
  book.facts.push({
    id: saleId, saleId, customer: 'customer-1', offering: 'base', occurredAt: collectedAt,
    kind: 'sale', cents: 2500, evidence: 'provider:payment-1', mode: 'live', ...factFields,
  })
  const checkouts = book.extra['tracking.checkouts'] ??= []
  checkouts.push({
    id: 'checkout-' + saleId, saleId, occurredAt: checkoutAt, evidence: 'provider:checkout-' + saleId, ...identifiers,
  })
}

function inspect(book, saleId = 'sale-1', other = {}) {
  return commands['tracking.inspect'](book, { saleId, ...other }, later)
}

test('issues an idempotent first-party link and resolves only currently allowed HTTPS targets', () => {
  const book = fixture()
  const original = issue(book)
  assert.equal(original.href, owner.origin + '/r/' + original.id)
  assert.deepEqual(issue(book), original)
  assert.notEqual(issue(book, 'a', { requestId: 'another link' }).id, original.id)
  assert.throws(() => issue(book, 'b', { requestId: 'a' }), /requestId/)
  assert.equal(resolve(book, original.id, issuedAt), target)
  assert.throws(() => resolve(book, original.id, expiresAt), /expired/)
  assert.throws(() => resolve(book, 'unknown', issuedAt), /Unknown/)
  assert.throws(() => issue(book, 'b', { url: 'https://somewhere.example/pricing' }), /not configured/)
  assert.throws(() => issue(book, 'b', { url: 'https://user@shop.example/pricing' }), /Unsafe/)
  assert.throws(() => issue(book, 'b', { expiresAt: '2026-02-30T00:00:00Z' }), /Invalid expiresAt/)

  book.extra['tracking.targets'] = []
  assert.throws(() => resolve(book, original.id, issuedAt), /not configured/)
})

test('refuses a link under agency terms, where it would look attributed and earn nothing', () => {
  const book = fixture()
  book.terms[0].track = 'agency'
  assert.throws(() => issue(book), /Agency terms pay for introductions, so a link under them would earn nothing/)
  assert.ok(issue(book, 'b').id)
})

test('maps an observed code and produces one matching claim from verified code-only checkout', () => {
  const book = fixture()
  const link = issue(book)
  assert.throws(() => commands['tracking.map_code'](book, {
    id: link.id, code: 'UNOBSERVED', evidence: 'caller assertion',
  }, owner), /no eligible provider evidence/)
  const mapped = map(book, link)
  assert.equal(mapped.code, 'TYPED')
  assert.equal(mapped.codeEvidence, 'provider:promotion-1')
  assert.deepEqual(map(book, link), mapped)
  assert.throws(() => map(book, issue(book, 'b')), /already mapped/)
  assert.equal(resolve(book, mapped.id, checkoutAt), target)

  recordCheckout(book, { code: 'TYPED' })
  const result = inspect(book)
  assert.equal(result.status, 'attributed')
  assert.equal(result.candidates[0].source, 'checkout-code')
  assert.deepEqual(book.claims, [{
    id: result.claimId, partnerId: 'a', customer: 'customer-1', offering: 'base', kind: 'code',
    occurredAt: checkoutAt, evidence: 'provider:checkout-sale-1', actor: later.actor, termsId: 'terms-a',
  }])
  assert.deepEqual(inspect(book), result)
  assert.equal(book.extra['tracking.attributions'].length, 1)
})

test('requires a paid sale and host evidence, and rejects partner access', () => {
  const book = fixture()
  const sales = { ...owner, role: 'sales', partnerId: 'a', actor: 'partner@example.test' }
  const link = issue(book)
  const forged = { code: 'TYPED', linkId: link.id, evidence: 'assertion', verified: true, consent: true }
  assert.equal(inspect(book, 'sale-1', forged).reason, 'no-evidenced-paid-sale')
  recordCheckout(book, forged, { cents: 0 }, 'trial')
  assert.equal(inspect(book, 'trial', forged).reason, 'no-evidenced-paid-sale')
  recordCheckout(book)
  book.extra['tracking.checkouts'].pop()
  assert.equal(inspect(book, 'sale-1', forged).reason, 'no-verified-checkout')
  assert.throws(() => commands['tracking.issue'](book, {}, sales), /Owner access required/)
  assert.throws(() => commands['tracking.map_code'](book, { id: link.id, code: 'TYPED' }, sales), /Owner access required/)
  assert.throws(() => commands['tracking.inspect'](book, { saleId: 'sale-1' }, sales), /Owner access required/)
  assert.equal(book.claims.length, 0)
  assert.equal(book.extra['tracking.attributions'], undefined)
})

test('attributes a verified checkout reference and explains unregistered, expired and unconsented evidence', () => {
  const book = fixture()
  const link = issue(book)
  const expiring = issue(book, 'b', { expiresAt: checkoutAt })
  recordCheckout(book, { linkId: link.id, linkSource: 'checkout' })
  recordCheckout(book, { code: 'OTHER', linkId: expiring.id, linkSource: 'checkout' }, {}, 'sale-2')
  recordCheckout(book, { linkId: link.id, linkSource: 'click', clickedAt, consent: false }, {}, 'sale-3')
  const linked = inspect(book)
  assert.equal(linked.status, 'attributed')
  assert.equal(book.claims[0].kind, 'link')
  assert.equal(book.claims[0].partnerId, 'a')
  const expired = inspect(book, 'sale-2')
  assert.equal(expired.status, 'unattributed')
  assert.deepEqual(expired.candidates.map(({ reason }) => reason), ['unregistered-code', 'expired-link'])
  assert.equal(inspect(book, 'sale-3').candidates[0].reason, 'click-consent-unverified')
  assert.equal(book.claims.length, 1)
})

test('shows both sources and applies shared code or first precedence', () => {
  for (const [rule, kind, partnerId] of [['code', 'code', 'a'], ['first', 'link', 'b']]) {
    const book = fixture(rule)
    map(book, issue(book))
    const link = issue(book, 'b')
    recordCheckout(book, {
      code: 'TYPED', linkId: link.id, linkSource: 'click', consent: true, clickedAt,
    })
    const result = inspect(book)
    assert.equal(result.reason, rule + '-precedence')
    assert.deepEqual(result.candidates.map(entry => entry.partnerId), ['a', 'b'])
    assert.deepEqual(result.candidates.map(entry => entry.identifier), ['TYPED', link.id])
    assert.equal(book.claims[0].kind, kind)
    assert.equal(book.claims[0].partnerId, partnerId)
  }
})

test('retains conflicting evidence and excludes clicks outside the effective window', () => {
  const book = fixture('code', 'first')
  map(book, issue(book))
  const link = issue(book, 'b')
  recordCheckout(book, { code: 'TYPED', linkId: link.id, linkSource: 'checkout' })
  const conflict = inspect(book)
  assert.equal(conflict.status, 'unresolved')
  assert.equal(conflict.reason, 'conflicting-precedence')
  assert.deepEqual(conflict.candidates.map(entry => entry.precedence), ['code', 'first'])
  assert.deepEqual(book.extra['tracking.attributions'][0], conflict)
  assert.equal(conflict.claimId, null)

  book.terms.find(terms => terms.id === 'terms-b').windowDays = 1
  recordCheckout(book, { linkId: link.id, linkSource: 'click', clickedAt, consent: true }, {}, 'sale-2')
  assert.equal(inspect(book, 'sale-2').candidates[0].reason, 'outside-attribution-window')
  assert.equal(book.claims.length, 0)
})

test('uses the checkout time for the membership cutoff and preserves an earlier recorded conversion', () => {
  const book = fixture()
  const link = issue(book)
  recordCheckout(book, { linkId: link.id, linkSource: 'checkout' })
  book.partners[0].endedAt = collectedAt
  assert.throws(() => resolve(book, link.id, collectedAt), /Inactive partner/)
  assert.equal(inspect(book).status, 'attributed')
  recordCheckout(book, { linkId: link.id, linkSource: 'checkout', occurredAt: collectedAt }, {}, 'sale-2')
  assert.equal(inspect(book, 'sale-2').candidates[0].reason, 'inactive-membership')
  assert.equal(book.claims.length, 1)
})
