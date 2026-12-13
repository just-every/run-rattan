import { deepEqual, equal, match, throws } from 'node:assert/strict'
import { test } from 'node:test'
import { emptyBook } from '../src/rattan/model.ts'
import { commands } from '../src/rattan/programme/index.ts'

const read = commands['programme.read']
const preview = commands['programme.preview']
const publish = commands['programme.publish']

const owner = { actor: 'owner@example.com', now: '2027-01-01T12:00:00Z', origin: 'https://example.com', role: 'owner' }

function affiliate(overrides = {}) {
  return {
    id: 'a|1', programme: 'partners', track: 'affiliate', offering: 'pro', effectiveAt: '2027-01-01',
    windowDays: 30, holdDays: 14, renewalDays: 0, rateBps: 0, bounty: 2500, minimum: 5000,
    disclosure: 'I may earn a commission from this link.', precedence: 'code', bountyRefund: 'full',
    eligibleCustomers: 'new', qualification: 'paid-sale', payoutSchedule: 'monthly',
    adjustmentRule: 'carry-forward', promotion: 'Use the published product facts.',
    ...overrides,
  }
}

function agency(overrides = {}) {
  return affiliate({
    id: 'g|1', track: 'agency', renewalDays: 365, rateBps: 2000, bounty: 0,
    precedence: 'introduction', ...overrides,
  })
}

test('terms and calculation examples are readable before enrolment for both tracks', () => {
  const book = emptyBook()
  const bounty = publish(book, affiliate(), owner)
  const rate = publish(book, agency(), owner)

  equal(bounty.currency, 'USD')
  equal(bounty.publishedBy, owner.actor)
  equal(bounty.publishedAt, '2027-01-01T12:00:00.000Z')
  deepEqual(bounty.examples.map(example => example.commissionCents), [2500, 0])
  deepEqual(rate.examples.map(example => example.commissionCents), [2000, 1400, 2000])
  match(rate.examples[1].explanation, /USD 70\.00 × 20\.00% = USD 14\.00/)
  equal(book.terms[0].eligibleCustomers, 'new')
  equal(book.terms[1].payoutSchedule, 'monthly')
  equal(book.partners.length, 0)
  deepEqual(read(book, { programme: 'partners', asOf: owner.now }, owner).versions.map(version => version.id),
    ['a|1', 'g|1'])
  deepEqual(read(book, { id: 'g|1' }, owner), rate)
})

test('dated cohort preview preserves recorded assignments, accruals and prior versions', () => {
  const book = emptyBook()
  publish(book, agency(), owner)
  publish(book, agency({ id: 'g|3', effectiveAt: '2027-04-01', rateBps: 1000 }), owner)
  for (const id of ['selected', 'other']) {
    book.partners.push({ id, name: id, termsId: 'g|1', acceptedAt: owner.now, evidence: 'acceptance/' + id, contacts: [] })
    book.claims.push({
      id: 'claim/' + id, partnerId: id, termsId: 'g|1', customer: 'customer/' + id, offering: 'pro',
      occurredAt: '2027-01-10T12:00:00Z', kind: 'introduction', evidence: 'intro/' + id, actor: id + '@example.com',
    })
  }
  book.claims.push({ ...book.claims[0], id: 'legacy', termsId: 'missing' })
  book.facts.push({
    id: 'sale', saleId: 'sale', customer: 'customer/selected', offering: 'pro', kind: 'sale',
    occurredAt: '2027-01-10T12:00:00Z', cents: 10000, evidence: 'paid-invoice', mode: 'live',
  })
  book.lines.push({
    id: 'line', saleId: 'sale', factId: 'sale', partnerId: 'selected', claimId: 'claim/selected',
    termsId: 'g|1', mode: 'live', basis: 10000, cents: 2000, occurredAt: '2027-01-10T12:00:00Z',
    maturesAt: '2027-01-24T12:00:00Z', reason: '20% of eligible net collection',
  })

  const next = agency({ id: 'g|2', effectiveAt: '2027-03-01', rateBps: 1500 })
  const before = structuredClone(book)
  const proposal = preview(book, { ...next, cohort: 'First wave', partnerIds: ['selected'] }, owner)
  equal(proposal.impact.cohort, 'First wave')
  deepEqual(proposal.impact.previousVersionIds, ['g|1'])
  deepEqual(proposal.impact.recordedReferrals.map(({ claimId, status }) => [claimId, status]),
    [['claim/selected', 'retains-assigned-terms'], ['legacy', 'unresolved']])
  equal(proposal.impact.recordedReferrals[0].renewalDays, 365)
  equal(proposal.impact.futureSales.newAssignmentsFrom, '2027-03-01T00:00:00.000Z')
  equal(proposal.impact.futureSales.newAssignmentsBefore, '2027-04-01T00:00:00.000Z')
  equal(proposal.examples[0].commissionCents, 1500)
  deepEqual(book, before)

  publish(book, next, owner)
  deepEqual(book.claims, before.claims)
  deepEqual(book.partners, before.partners)
  deepEqual(book.facts, before.facts)
  deepEqual(book.lines, before.lines)
  equal(read(book, { id: 'g|1' }, owner).rateBps, 2000)
  equal(read(book, { asOf: '2027-02-01' }, owner).versions[0].id, 'g|1')
  equal(read(book, { asOf: '2027-03-01' }, owner).versions[0].id, 'g|2')
  equal(read(book, { asOf: '2027-04-01' }, owner).versions[0].id, 'g|3')
})

test('unresolved policy and unsupported historical incentives remain visible without a new rate', () => {
  const book = emptyBook()
  const { eligibleCustomers, ...incomplete } = affiliate()
  const draft = { ...incomplete, incentiveRule: 'tiered' }
  const proposal = preview(book, draft, owner)
  equal(proposal.status, 'unresolved')
  deepEqual(proposal.unresolved.map(issue => issue.field), ['eligibleCustomers', 'incentiveRule'])
  deepEqual(proposal.examples, [])
  throws(() => publish(book, draft, owner), /Unresolved programme terms/)
  deepEqual(book.terms, [])

  publish(book, affiliate({ id: 'older', effectiveAt: '2026-12-01' }), owner)
  book.terms.push(draft)
  const historical = read(book, { id: 'a|1' }, owner)
  equal(historical.status, 'unresolved')
  equal(historical.incentiveRule, 'tiered')
  equal(historical.bounty, 2500)
  equal(read(book, { asOf: owner.now }, owner).versions[0].id, 'a|1')
  throws(() => publish(book, affiliate(), owner), /existing version id/)
  equal(book.terms[1], draft)

  book.claims.push({
    id: 'old-claim', partnerId: 'old-partner', termsId: 'missing-version', offering: 'pro', customer: 'customer',
    kind: 'code', occurredAt: owner.now, evidence: 'old-checkout', actor: owner.actor,
  })
  const fillsDanglingReference = affiliate({ id: 'missing-version', effectiveAt: '2027-03-01' })
  equal(preview(book, fillsDanglingReference, owner).status, 'unresolved')
  throws(() => publish(book, fillsDanglingReference, owner), /Historical records already refer/)
  equal(book.terms.length, 2)
})

test('publication is owner-only and idempotent without changing recorded provenance', () => {
  const book = emptyBook()
  for (const cmd of [read, preview, publish]) {
    throws(() => cmd(book, affiliate(), { ...owner, role: 'finance' }), /Owner access/)
    throws(() => cmd(book, affiliate(), { ...owner, partnerId: 'a-partner' }), /Owner access/)
  }
  const version = publish(book, affiliate(), owner)
  version.bounty = 1
  const laterOwner = { ...owner, actor: 'other-owner@example.com', now: '2027-01-03T12:00:00Z' }
  const replay = publish(book, affiliate({ effectiveAt: '2027-01-01T00:00:00Z', currency: 'USD' }), laterOwner)
  equal(replay.bounty, 2500)
  equal(replay.publishedBy, owner.actor)
  equal(book.terms.length, 1)
  throws(() => publish(book, affiliate({ bounty: 3000 }), owner), /existing version id/)
  throws(() => publish(book, affiliate({ id: 'a|2' }), owner), /same scope/)
  equal(book.terms.length, 1)
})

test('invalid dates and ambiguous rates are unresolved, and zero renewals means first sale only', () => {
  const book = emptyBook()
  for (const [input, field] of [
    [affiliate({ effectiveAt: '2027-02-29' }), 'effectiveAt'],
    [affiliate({ rateBps: 2000 }), 'rateBps/bounty'],
    [affiliate({ bounty: 0 }), 'rateBps/bounty'],
    [affiliate({ renewalDays: 1 }), 'renewalDays'],
    [agency({ rateBps: -1 }), 'rateBps'],
    [agency({ rateBps: '2000' }), 'rateBps'],
    [agency({ currency: 'EUR' }), 'currency'],
  ]) {
    const proposal = preview(book, input, owner)
    equal(proposal.status, 'unresolved')
    equal(proposal.unresolved.some(issue => issue.field === field), true)
  }

  const version = publish(book, agency({ renewalDays: 0, rateBps: 5 }), owner)
  deepEqual(version.examples.map(example => example.commissionCents), [5, 4, 0])
  match(version.examples[2].explanation, /first qualifying sale only/)
})
