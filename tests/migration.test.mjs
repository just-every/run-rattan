import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyBook } from '../src/rattan/model.ts'
import { commands } from '../src/rattan/migration/index.ts'

const at = day => `2026-${day}T00:00:00Z`
const ctx = { role: 'owner', actor: 'owner@example.com', now: at('03-03'), origin: 'https://company.example' }
const run = (book, name, input, context = ctx) => commands[`migration.${name}`](book, input, context)
const canonical = (id, row) => ({ sourceId: `legacy-${id}`, id, evidence: `export/${id}`, ...row })
const sourceFields = {
  rewardful: ['campaign_version_id', 'affiliate_id', 'referral_id', 'payment_event_id', 'commission_id',
    'payout_allocation_id', 'route_id'],
  firstpromoter: ['campaign_version_id', 'promoter_id', 'referral_id', 'payment_event_id', 'reward_id',
    'payout_allocation_id', 'route_id'],
  partnerstack: ['offer_version_key', 'partner_key', 'customer_credit_key', 'transaction_event_key', 'commission_key',
    'payout_allocation_key', 'route_key'],
}
const partnerId = '__proto__'
const target = 'https://company.example/product'
const legacyLink = 'https://company.example/r?via=legacy'
const previousTarget = 'https://company.example/old-product'
function fixture(source = 'rewardful') {
  const termsId = 'terms-v1'
  const claimId = 'credit'
  const extent = { customer: 'customer', offering: 'product' }
  const claim = { ...extent, termsId, partnerId, kind: 'link', actor: 'original-recorder@example.com', occurredAt: at('01-04') }
  const fact = (id, row) => canonical(id, { ...extent, claimId, sourceMode: 'live', ...row })
  const entry = (id, cents, occurredAt, extra) => canonical(id, { partnerId, cents, occurredAt, status: 'due', ...extra })
  const records = {
    terms: [canonical(termsId, {
      programme: 'programme', track: 'affiliate', offering: 'product', effectiveAt: at('01-01'),
      windowDays: 30, holdDays: 7, renewalDays: 365, rateBps: 2000, bounty: 0, minimum: 0,
      disclosure: 'Disclose affiliate interest', precedence: 'code', bountyRefund: 'full',
    })],
    partners: [canonical(partnerId, {
      name: 'Example affiliate', termsId, acceptedAt: at('01-03'),
      contacts: [{ email: 'unverified@example.com', role: 'finance' }], accessToken: 'discard-me',
    })],
    claims: [
      canonical(claimId, { ...claim, status: 'approved' }),
      canonical('pending-credit', { ...claim, customer: 'pending-customer', status: 'pending' }),
    ],
    facts: [
      fact('first', { kind: 'sale', saleId: 'first', saleType: 'first', cents: 10_000, occurredAt: at('01-10') }),
      fact('renewal', {
        kind: 'sale', saleId: 'renewal', saleType: 'renewal', originalSaleId: 'first', cents: 10_000, occurredAt: at('02-10'),
      }),
      fact('refund', { kind: 'refund', saleId: 'renewal', cents: 2500, occurredAt: at('02-12') }),
    ],
    entries: [
      entry('commission-1', 2000, at('01-10'), { factId: 'first' }),
      entry('commission-2', 2000, at('02-10'), { factId: 'renewal' }),
      entry('correction', -500, at('02-12'), { factId: 'refund', adjustsEntryId: 'commission-2' }),
      entry('pending', 170, at('02-12'), { status: 'pending' }),
      entry('held', 260, at('02-12'), { status: 'provider-held' }),
    ],
    settlements: [canonical('allocation', { entryId: 'commission-1', status: 'settled', cents: 1200, occurredAt: at('01-31') })],
    routes: [
      canonical('link', { kind: 'company-link', key: legacyLink, target, partnerId, termsId, disposition: 'transfer' }),
      canonical('code', { kind: 'checkout-code', key: 'OLD-CODE', target, partnerId, termsId, disposition: 'transfer' }),
      canonical('vendor', {
        kind: 'vendor-link', key: 'https://vendor.example/r/link', target, partnerId, termsId,
        disposition: 'retain', reason: 'vendor-hosted',
      }),
    ],
  }
  const rows = Object.fromEntries(Object.entries(records).map(([table, list], i) =>
    [table, list.map(({ sourceId, ...record }) => ({ ...record, [sourceFields[source][i]]: sourceId }))]))
  return {
    migrationId: 'move', source, sourceAccount: 'billing-account', snapshotId: 'archive-1', currency: 'USD', environment: 'live',
    cutoff: at('02-28'), snapshotEvidence: 'exports/source-archive', authorityEvidence: 'case/right-to-carry',
    gaps: [{ kind: 'historic-click-gap', evidence: 'exports/coverage' }], rows,
  }
}

const selection = { migrationId: 'move', reconciliationId: 'close-1' }
const balances = [{
  partnerId, dueCents: 2300, pendingCents: 170, providerHeldCents: 260, settledCents: 1200, unresolvedReceipts: 0,
}]
const periods = [{
  partnerId, period: '2026-01', sales: 1, renewals: 0, refunds: 0, revenueCents: 10_000,
  entries: 1, commissionCents: 2000, settlements: 1, settledCents: 1200,
}, {
  partnerId, period: '2026-02', sales: 0, renewals: 1, refunds: 1, revenueCents: 7500,
  entries: 4, commissionCents: 1930, settlements: 0, settledCents: 0,
}]
const control = () => ({
  ...selection, closeEvidence: 'finance/independent-close', periods: structuredClone(periods), balances: structuredClone(balances),
  routeChecks: ['link', 'code'].map(routeId => ({
    routeId, checkedAt: at('03-01'), ownerEvidence: `control/${routeId}`,
    testEvidence: `sample/${routeId}`, observedKey: routeId === 'code' ? 'OLD-CODE' : legacyLink,
    observedPartnerId: partnerId, observedOffering: 'product', observedTarget: target,
    previousPartnerRef: 'old-affiliate', previousTarget, previousEvidence: `prior/${routeId}`,
  })),
})
const cutover = () => ({
  ...selection, cutoff: at('02-28'), observedAt: at('03-02'), cutoffEvidence: 'billing/cutoff',
  futureFundingEvidence: 'finance/post-cutoff-owner',
  funding: [{
    partnerId, dueCents: 2300, owner: 'rattan', evidence: 'finance/opening-owner',
    incumbentExclusionEvidence: 'finance/excluded-from-incumbent',
  }],
})

test('all named profiles map historical credit and settlement, dropping access fields', () => {
  for (const source of Object.keys(sourceFields)) {
    const book = emptyBook()
    const result = run(book, 'preview', fixture(source))
    assert.deepEqual(result.issues, [])
    assert.deepEqual(result.close, { periods, balances })
    assert.equal(result.rows.facts.find(row => row.id === 'renewal').mode, 'shadow')
    assert.equal(result.rows.claims.find(row => row.id === 'pending-credit').status, 'pending')
    assert.equal(result.rows.claims[0].actor, 'original-recorder@example.com')
    assert.deepEqual(result.portalClaimsRequired, [partnerId])
    assert.deepEqual(result.rows.partners[0].contacts, [])
    assert.equal(result.routeContinuity.find(row => row.routeId === 'vendor').reason, 'vendor-hosted')
    assert.doesNotMatch(JSON.stringify(book), /discard-me|unverified@example.com/)
    result.rows.partners[0].name = 'modified returned object'
    assert.equal(book.extra.migration[0].rows.partners[0].name, 'Example affiliate')
  }
})

test('custom CSV maps only declared columns and reports an unmapped row', () => {
  const book = emptyBook()
  const request = fixture()
  const cols = Object.keys(request.rows.terms[0])
  const header = cols.join(',')
  const values = cols.map(key => JSON.stringify(request.rows.terms[0][key])).join(',')
  const result = run(book, 'preview', {
    ...request, source: 'custom', rows: { terms: `${header}\r\n${values}\r\nonly-one-cell\r\n` },
    mapping: { terms: Object.fromEntries(cols.map(key => [key === 'campaign_version_id' ? 'sourceId' : key, key])) },
  })
  assert.equal(result.rows.terms[0].rateBps, 2000)
  assert.equal(result.issues[0].row, 2)
  assert.equal(result.close, null)
  assert.throws(() => run(book, 'reconcile', control()), /preview validation/)
  const unnamed = run(emptyBook(), 'preview', { ...request, source: 'custom', rows: { terms: request.rows.terms }, mapping: { terms: { sourceId: 'campaign_version_id' } } })
  assert.match(unnamed.issues[0].reason, /^mapping does not name a column for \w+\. With source custom/)
})

test('shadow discrepancies and route mismatches block apply until a fresh reconciliation matches', () => {
  const book = emptyBook()
  const request = fixture()
  run(book, 'preview', request)
  const wrong = control()
  wrong.periods[0].settledCents = 0
  wrong.routeChecks[0].observedPartnerId = 'different-affiliate'
  wrong.routeChecks.pop()
  const failed = run(book, 'reconcile', wrong)
  assert.equal(failed.matched, false)
  assert.deepEqual(failed.differences.map(row => row.actual.settledCents), [1200])
  assert.deepEqual(failed.continuity.unchecked, ['code'])
  assert.equal(failed.continuity.checks[0].matched, false)
  assert.throws(() => run(book, 'apply', selection), /matching reconciliation/)
  assert.throws(() => run(book, 'reconcile', control()), /identity already used/)
  const fresh = { ...control(), reconciliationId: 'close-2' }
  assert.equal(run(book, 'reconcile', fresh).matched, true)
  assert.equal(run(book, 'apply', fresh).applied.reconciliationId, 'close-2')
  assert.throws(() => run(book, 'apply', selection), /matching reconciliation/)
})

test('cutover and rollback preserve provenance, remain idempotent and create no native liability', () => {
  const book = emptyBook()
  book.extra.tracking = [{ id: 'separate' }]
  const request = fixture()
  assert.throws(() => run(book, 'activate', cutover()), /unknown migrationId/)
  const preview = run(book, 'preview', request)
  assert.deepEqual(run(book, 'preview', request), preview)
  assert.throws(() => run(book, 'preview', { ...request, currency: 'EUR' }), /currency/)
  assert.throws(() => run(book, 'preview', { ...request, migrationId: 'alias' }), /snapshot identity/)
  assert.equal(run(book, 'reconcile', control()).matched, true)
  assert.throws(() => run(book, 'activate', cutover()), /apply before activation/)
  const applied = run(book, 'apply', selection)
  assert.deepEqual(run(book, 'apply', selection), applied)
  const missingExclusion = cutover()
  delete missingExclusion.funding[0].incumbentExclusionEvidence
  assert.throws(() => run(book, 'activate', missingExclusion), /incumbentExclusionEvidence/)
  const active = run(book, 'activate', cutover())
  assert.deepEqual(active.activation.plan.routing.map(route => route.routeId), ['code', 'link'])
  assert.deepEqual(run(book, 'activate', cutover()), active)
  const input = {
    migrationId: 'move', rollbackCutoff: at('03-03'), rollbackEvidence: 'owner/restore-record',
    fundingEvidence: 'finance/interim-owner',
  }
  assert.throws(() => run(book, 'rollback', { ...input, rollbackCutoff: at('03-01') }), /invalid rollback cutoff/)
  // An agent that took the programme over later reads the ID in the refusal.
  assert.throws(() => run(book, 'rollback', { ...input, migrationId: 'guess' }), /^Error: unknown migrationId\. Recorded here: "move" \(switched over\)$/)
  const rolledBack = run(book, 'rollback', input)
  assert.deepEqual(run(book, 'rollback', input), rolledBack)
  assert.deepEqual(rolledBack.restore.map(route => route.target), [previousTarget, previousTarget])
  assert.equal(rolledBack.restore.find(route => route.routeId === 'link').key, legacyLink)
  assert.equal(rolledBack.funding[0].owner, 'rattan')
  assert.throws(() => run(book, 'activate', cutover()), /already rolled back/)
  assert.equal(book.extra.migration.length, 1)
  assert.equal(book.extra.migration[0].rows.settlements.length, 1)
  assert.deepEqual(book.extra.tracking, [{ id: 'separate' }])
  for (const [key, value] of Object.entries(book)) if (key !== 'extra') assert.deepEqual(value, [])
})

test('duplicate or mismatched facts, overpayments and non-owners are rejected', () => {
  const book = emptyBook()
  const request = fixture()
  request.rows.facts.push({ ...request.rows.facts[0], payment_event_id: 'duplicate-economic-event' })
  request.rows.facts[1].saleId = 'wrong-sale-id'
  request.rows.settlements[0].cents = 2100
  const result = run(book, 'preview', request)
  assert.deepEqual(new Set(result.issues.map(row => row.reason)), new Set([
    'sale and fact IDs do not agree', 'duplicate source or canonical ID', 'refund lacks matching earlier sale',
    'entry lacks matching revenue evidence', 'receipt lacks matching payable entry and dates',
  ]))
  assert.equal(result.close, null)
  const before = structuredClone(book)
  for (const command of Object.values(commands)) {
    assert.throws(() => command(book, request, { ...ctx, role: 'finance', partnerId }), /owner required/)
  }
  assert.deepEqual(book, before)
})

test('later snapshots keep prior paid evidence and cannot be reapplied under a different source', () => {
  const book = emptyBook()
  run(book, 'preview', fixture())
  run(book, 'reconcile', control())
  run(book, 'apply', selection)

  const later = { ...fixture(), migrationId: 'move-2', snapshotId: 'archive-2', cutoff: at('03-01') }
  later.rows.settlements[0].status = 'failed'
  const preview = run(book, 'preview', later)
  assert.equal(preview.previousMigrationId, 'move')
  assert.deepEqual(preview.changes, [{ table: 'settlements', sourceId: 'legacy-allocation', kind: 'changed' }])
  const next = { ...control(), migrationId: 'move-2', ...preview.close }
  assert.equal(run(book, 'reconcile', next).matched, true)
  assert.throws(() => run(book, 'apply', next), /historical receipt changed/)

  const duplicate = { ...fixture('firstpromoter'), migrationId: 'move-other' }
  const other = { ...control(), migrationId: 'move-other' }
  run(book, 'preview', duplicate)
  run(book, 'reconcile', other)
  assert.throws(() => run(book, 'apply', other), /overlap with another source account/)
})

test('unresolved payout attempts and native live lines fence off opening funding', () => {
  const book = emptyBook()
  const request = fixture()
  request.rows.settlements.push({
    payout_allocation_id: 'legacy-unknown', id: 'unknown', entryId: 'commission-1', status: 'unknown',
    cents: 100, occurredAt: at('02-01'), evidence: 'finance/unknown-result',
  })
  run(book, 'preview', request)
  const reconciliation = control()
  reconciliation.balances[0].unresolvedReceipts = 1
  assert.equal(run(book, 'reconcile', reconciliation).matched, true)
  run(book, 'apply', selection)
  assert.throws(() => run(book, 'activate', cutover()), /resolved receipts/)
  const incumbent = cutover()
  incumbent.funding = [{ partnerId, dueCents: 2300, owner: 'incumbent', evidence: 'finance/retained' }]
  assert.equal(run(book, 'activate', incumbent).activation.plan.funding[0].owner, 'incumbent')

  const other = emptyBook()
  run(other, 'preview', fixture())
  run(other, 'reconcile', control())
  run(other, 'apply', selection)
  other.lines.push({
    id: 'live-line', saleId: 'first', factId: 'first', partnerId, claimId: 'credit',
    termsId: 'terms-v1', mode: 'live', basis: 10_000, cents: 2000, occurredAt: at('01-10'),
    maturesAt: at('01-17'), reason: 'recorded live commission',
  })
  assert.throws(() => run(other, 'activate', cutover()), /live commission overlap/)
})
