import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyBook } from '../src/rattan/model.ts'
import { commands, partnerView } from '../src/rattan/portal/index.ts'
import { paper } from '../src/rattan/view/kit.ts'

const then = '2026-01-01T00:00:00Z'
const now = '2026-02-01T00:00:00Z'
const future = '2026-03-01T00:00:00Z'
const origin = 'https://portal.example'
const owner = { role: 'owner', actor: 'owner@example.com', now, origin }
const sales = { role: 'sales', actor: 'SALES@example.com', partnerId: 'agency-a', now, origin }
const finance = { ...sales, role: 'finance', actor: 'finance@example.com' }

const preview = commands['portal.preview']
const publish = commands['portal.publish_material']
const read = commands['portal.read_partner_view']

function fixture() {
  const book = emptyBook()
  book.terms.push({
    id: 'terms-a', programme: 'Programme', track: 'agency', offering: 'Product',
    effectiveAt: then, windowDays: 90, holdDays: 30, renewalDays: 365,
    rateBps: 2000, bounty: 0, minimum: 2000, disclosure: 'Disclose commission',
    precedence: 'introduction', bountyRefund: 'full',
  }, {
    id: 'terms-b', programme: 'Other programme', track: 'affiliate', offering: 'Other product',
    effectiveAt: then, windowDays: 30, holdDays: 30, renewalDays: 0,
    rateBps: 0, bounty: 2000, minimum: 0, disclosure: 'Other disclosure',
    precedence: 'code', bountyRefund: 'prorate',
  })
  book.partners.push({
    id: 'agency-a', name: 'Agency A', termsId: 'terms-a', acceptedAt: then,
    evidence: 'private acceptance record',
    contacts: [{ email: 'sales@example.com', role: 'sales' }, { email: 'finance@example.com', role: 'finance' }],
  }, {
    id: 'agency-b', name: 'Agency B', termsId: 'terms-b', acceptedAt: then,
    evidence: 'other acceptance', contacts: [{ email: 'second@example.com', role: 'finance' }],
  })
  return book
}

const brand = {
  kind: 'settings', version: 'branding-1', brandName: 'Company',
  logoUrl: 'https://portal.example/logo.png', disputeEmail: 'disputes@example.com',
  statementSharing: 'detail',
}
const asset = {
  kind: 'asset', id: 'kit:January / February', version: 'asset-1', title: 'Sales kit',
  source: 'Asset register', url: 'https://portal.example/january.zip',
  termsId: 'terms-a', expiresAt: now,
}

test('previews and publishes flat versioned kit material with source and usability flags', () => {
  const book = fixture()
  const before = structuredClone(book)
  const proposed = preview(book, asset, owner)
  assert.equal(proposed.id, asset.id)
  assert.deepEqual(proposed.issues, ['expired'])
  assert.deepEqual(book, before)
  assert.throws(() => publish(book, asset, finance), /Owner access required/)
  assert.throws(() => preview(book, asset, sales), /Owner access required/)
  assert.throws(() => publish(book, { ...asset, url: 'javascript:alert(1)' }, owner), /Invalid url/)
  assert.throws(() => publish(book, { ...asset, expiresAt: '2026-02-30T00:00:00Z' }, owner), /Invalid expiresAt/)
  assert.throws(() => publish(book, { ...asset, partnerId: 'unknown' }, owner), /Unknown material partner/)
  assert.throws(() => publish(book, { ...asset, actor: 'another@example.com' }, owner), /Unexpected/)
  assert.deepEqual(book, before)

  publish(book, brand, owner)
  publish(book, asset, owner)
  publish(book, {
    kind: 'product_fact', id: 'speed', version: 'fact-1', title: 'Speed', source: 'Benchmarks register',
    text: 'Unverified latency claim', supported: false, partnerId: 'agency-a',
  }, owner)
  publish(book, {
    kind: 'disclosure', id: 'disclosure', version: 'disclosure-1', title: 'Suggested copy',
    source: 'Disclosure policy', text: 'I may earn a commission on eligible sales.',
  }, owner)

  const view = read(book, {}, sales)
  assert.deepEqual(view.brand, { name: 'Company', logoUrl: brand.logoUrl })
  assert.deepEqual(view.dispute, { email: 'disputes@example.com' })
  assert.equal(view.terms.disclosure, 'Disclose commission')
  assert.deepEqual(view.materials.map(({ kind, source, issues }) => [kind, source, issues]), [
    ['asset', 'Asset register', ['expired']],
    ['product_fact', 'Benchmarks register', ['unsupported']],
    ['disclosure', 'Disclosure policy', []],
  ])
  assert.equal(view.materials[0].url, null)
  assert.equal('publishedBy' in view.materials[0], false)
  assert.deepEqual(read(book, { partnerId: 'agency-b', role: 'finance' }, owner).materials
    .map(item => item.kind), ['disclosure'])

  const replacement = { ...asset, version: 'asset-2', expectedVersion: 'asset-1',
    expiresAt: future, url: 'https://portal.example/february.zip' }
  assert.throws(() => publish(book, { ...replacement, expectedVersion: 'stale' }, owner), /current version "asset-1"/)
  assert.equal(publish(book, replacement, owner).publishedBy, owner.actor)
  assert.equal(publish(book, asset, owner).currentVersion, 'asset-2')
  assert.equal(publish(book, replacement, owner).action, 'replay')
  assert.throws(() => publish(book, { ...replacement, title: 'Changed' }, owner), /version already used/)

  const current = read(book, {}, sales).materials.find(item => item.id === asset.id)
  assert.equal(current.url, replacement.url)
  assert.equal(current.version, 'asset-2')
  assert.deepEqual(current.issues, [])
  assert.deepEqual(book.extra.portal.filter(item => item.id === asset.id).map(item => item.version),
    ['asset-1', 'asset-2'])
})

test('uses current named contact grants and returns only active tracking links for that partner', () => {
  const book = fixture()
  book.extra.tracking = [
    { partnerId: 'agency-a', id: ' own/link ', url: 'https://portal.example/r/own',
      code: 'OWN', expiresAt: future, evidence: 'private tracking record' },
    { partnerId: 'agency-a', id: 'expired', url: 'https://portal.example/r/expired', expiresAt: now },
    { partnerId: 'agency-a', id: 'invalid', url: 'data:text/plain,invalid', expiresAt: future },
    { partnerId: 'agency-b', id: 'other', url: 'https://portal.example/r/other', expiresAt: future },
  ]
  const view = read(book, { role: 'sales', partnerId: 'agency-a' }, sales)
  assert.deepEqual(view, partnerView(book, 'agency-a', 'sales', now))
  assert.deepEqual(view.links, [
    { id: ' own/link ', url: 'https://portal.example/r/own', code: 'OWN', expiresAt: future },
  ])
  for (const request of [{ partnerId: 'agency-b' }, { role: 'finance' }]) {
    assert.throws(() => read(book, request, sales), /Partner view unavailable/)
  }
  assert.throws(() => read(book, {}, { ...sales, actor: 'finance@example.com' }), /Partner view unavailable/)

  book.partners[0].contacts[1].role = 'sales'
  assert.throws(() => read(book, {}, finance), /Partner view unavailable/)
  assert.equal(read(book, {}, { ...finance, role: 'sales' }).role, 'sales')
  book.partners[0].contacts.shift()
  assert.throws(() => read(book, {}, sales), /Partner view unavailable/)

  book.partners[0].endedAt = now
  const ended = partnerView(book, 'agency-a', 'sales', now)
  assert.deepEqual(ended.links, [])
  assert.equal(ended.terms.id, 'terms-a')
  assert.equal(ended.membership.endedAt, now)
})

test('scopes statements, reports sourced adjustments and excludes finance fields from sales', () => {
  const book = fixture()
  const saleId = 'sale / 1'
  const statementId = 'statement: A / 1'
  const claim = { id: 'claim-a', partnerId: 'agency-a', customer: 'private.customer@example.com',
    kind: 'introduction', offering: 'Product', occurredAt: then, evidence: 'private claim notes',
    actor: sales.actor, termsId: 'terms-a' }
  book.claims.push(claim, { ...claim, id: 'claim-b', partnerId: 'agency-b' })
  book.facts.push({
    id: saleId, saleId, customer: claim.customer, offering: claim.offering, kind: 'sale',
    occurredAt: then, cents: 10_000, evidence: 'internal sale evidence', mode: 'live',
  }, {
    id: 'refund-1', saleId, customer: claim.customer, offering: claim.offering, kind: 'refund',
    occurredAt: then, cents: 2_500, evidence: 'internal refund evidence', mode: 'live',
  })
  book.decisions.push({ saleId, claimId: claim.id, considered: [claim.id, 'claim-b'], reason: 'private adjudication' })
  const line = {
    id: 'line-a', saleId, factId: saleId, partnerId: 'agency-a', claimId: claim.id, termsId: 'terms-a',
    mode: 'live', basis: 10_000, cents: 2_000, occurredAt: then, maturesAt: now, reason: 'private line notes',
  }
  book.lines.push(line, { ...line, id: 'line-refund', factId: 'refund-1', basis: -2_500, cents: -500 },
    { ...line, id: 'line-b', partnerId: 'agency-b', claimId: 'claim-b' },
    { ...line, id: 'line-test', mode: 'test' },
    { ...line, id: 'line-held', maturesAt: future })
  const batch = { id: statementId, partnerId: 'agency-a', mode: 'live',
    lineIds: ['line-a', 'line-refund'], cents: 1_500, cutoff: now }
  book.batches.push(batch, { ...batch, id: 'statement-b', partnerId: 'agency-b', lineIds: ['line-b'] },
    { ...batch, id: 'mixed', lineIds: ['line-a', 'line-b'] },
    { ...batch, id: 'future-statement', cutoff: future })
  book.receipts.push({
    id: 'settlement-1', batchId: statementId, status: 'settled', cents: 1_000,
    evidence: 'private provider evidence', occurredAt: now,
  }, {
    id: 'settlement-2', batchId: statementId, status: 'unknown', cents: 500,
    evidence: 'private reconciliation notes', occurredAt: now,
  })

  const summary = read(book, { statementId }, finance)
  assert.equal('saleIds' in read(book, {}, finance).claims[0], false)
  assert.equal(summary.items[0].cents, 2_000)
  for (const field of ['saleId', 'basis', 'reason']) assert.equal(field in summary.items[0], false)

  publish(book, brand, owner)
  const view = read(book, {}, finance)
  assert.deepEqual(view.finance.earnings, { accruedCents: 3_500, maturedCents: 1_500, heldCents: 2_000 })
  assert.deepEqual(view.finance.statements.map(item => item.id), [statementId])
  const statement = view.finance.statements[0]
  assert.deepEqual(read(book, { statementId }, finance), statement)
  assert.deepEqual(statement.items.map(({ saleId, basis, reason }) => [saleId, basis, reason]),
    [[saleId, 10_000, 'sale'], [saleId, -2_500, 'refund']])
  // The partner knows this customer by the day it introduced it.
  assert.match(paper(view), new RegExp(`introduction of ${then.slice(0, 10)} · \\$100\\.00 sale · sale / 1`))
  assert.match(paper(view), /Earned<.*Outstanding · USD<.*Entries<.*sale \/ 1/s, 'the totals stand above a long list of entries')
  assert.match(paper(view), /Settlement history<.*Settled means the company recorded the payment\..*Prepared · /s, 'a partner reads what each state of a payment means')
  assert.deepEqual(statement.receipts.map(({ status, cents }) => [status, cents]),
    [['settled', 1_000], ['unknown', 500]])
  assert.deepEqual(view.claims.map(({ id, status }) => [id, status]), [['claim-a', 'credited']])
  for (const privateText of ['private', 'claim-b', 'line-b', 'line-test', claim.customer]) {
    assert.equal(JSON.stringify(view).includes(privateText), false)
  }

  const salesView = read(book, {}, sales)
  assert.equal('finance' in salesView, false)
  assert.equal('rateBps' in salesView.terms, false)
  assert.equal('saleIds' in salesView.claims[0], false)
  assert.equal(salesView.claims[0].status, 'credited')
  assert.throws(() => read(book, { statementId }, sales), /Partner view unavailable/)
  for (const inaccessible of ['statement-b', 'mixed', 'future-statement', 'missing']) {
    assert.throws(() => read(book, { statementId: inaccessible }, finance), /Partner view unavailable/)
  }

  const other = { ...finance, partnerId: 'agency-b', actor: 'second@example.com' }
  assert.throws(() => read(book, { statementId }, other), /Partner view unavailable/)
  assert.deepEqual(read(book, {}, other).claims.map(({ id, status }) => [id, status]), [['claim-b', 'not_credited']])

  book.decisions.push({ saleId, claimId: 'claim-b', considered: [claim.id, 'claim-b'], reason: 'conflicting decision' })
  assert.equal(read(book, {}, finance).claims[0].status, 'unresolved')
  assert.equal(read(book, {}, other).claims[0].status, 'unresolved')
})
